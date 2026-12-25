"""Append-only revision history, atomic preview promotion and native private Loci rows."""
import json
import os
from pathlib import Path
from uuid import UUID, uuid5, NAMESPACE_URL
from sqlalchemy import create_engine, text
from sqlalchemy.engine import URL
from sqlalchemy.orm import Session

from app.db.base import Base
from app.models.entities import (User, Object, Project, Video, VideoStatus, ObjectModel, Transcript,
                                TranscriptSource, TranscriptFormat, Segment, ObjectModelAnnotation, Clip, ClipStatus)
from .document import Document, digest, checks, diff, clips, credit, overlap, vtt
from .media import source, verify_sources, prepare_clip


class Conflict(Exception):
    pass


def uid(*parts):
    return uuid5(NAMESPACE_URL, 'loci.local/' + '/'.join(parts))


def materialize(conn, doc, root, outputs, revision):
    # Isolate each snapshot from every other project and revision.
    schema = 'draft_' + digest([doc.id, revision])[:32]
    conn.exec_driver_sql(f'CREATE SCHEMA "{schema}"')
    conn.exec_driver_sql(f'SET LOCAL search_path = "{schema}",public')
    Base.metadata.create_all(conn)
    db = Session(bind=conn, join_transaction_mode='rollback_only')
    pid = UUID(doc.project_id)
    owner = uid('author')
    oid, mid = uid(doc.id), uid(doc.id, 'model')
    db.add(User(id=owner, email='local@example.invalid', password_hash='!', is_active=False))
    db.flush()
    db.add(Project(id=pid, owner_id=owner, name=doc.collection))
    db.flush()
    db.add(Object(id=oid, project_id=pid, name=doc.title, description=doc.summary, website_object_id=doc.id,
                  is_published=False, is_embed_ready=False, metadata_json={'accession': doc.accession,
                  'source_url': doc.source_url, 'rights_reviewed': doc.rights_reviewed}))
    db.flush()
    model = source(root, doc.model)
    db.add(ObjectModel(id=mid, object_id=oid, storage_path=str(model), original_filename=doc.id + '.glb',
                       mime_type='model/gltf-binary', sha256_checksum=doc.model[:64], revision_number=revision,
                       file_size_bytes=model.stat().st_size, public_poster_path=str(source(root, doc.poster)),
                       default_camera_json=doc.camera.model_dump() if doc.camera else None,
                       uploaded_by=owner, is_published=False))
    links = {}
    for video in doc.recordings:
        vid, tid = uid(doc.id, 'video', video.id), uid(doc.id, 'text', video.id)
        path = source(root, video.media)
        db.add(Video(id=vid, object_id=oid, project_id=pid, stable_video_id=video.id, title=video.title,
                     original_filename=video.id + '.mp4', source_path=str(path), sha256_checksum=video.media[:64],
                     playback_sha256_checksum=video.media[:64], playback_file_size_bytes=path.stat().st_size,
                     duration_ms=video.duration_ms, status=VideoStatus.READY, is_published=False))
        db.flush()
        db.add(Transcript(id=tid, video_id=vid, title=video.title, language=video.language, source=TranscriptSource.MANUAL,
                          format=TranscriptFormat.VTT, raw_text=vtt(video), is_published=False))
        db.flush()
        for i, cue in enumerate(video.cues):
            db.add(Segment(id=uid(str(tid), str(i)), transcript_id=tid, position=i, **cue.model_dump()))
        for clip in clips(doc):
            if clip.video_id != video.id:
                continue
            cid = uid(doc.id, 'clip', clip.id)
            rows = [(i, t) for i, t in enumerate(video.cues) if overlap(t, clip)]
            author = credit(video, clip)
            mp4 = root / 'renditions' / outputs[clip.id]['folder'] / 'clip.mp4'
            db.add(Clip(id=cid, project_id=pid, video_id=vid, website_clip_id=clip.id, start_ms=clip.start_ms,
                        end_ms=clip.end_ms, output_mp4_path=str(mp4), status=ClipStatus.COMPLETE,
                        transcript_excerpt=' '.join(t.text for _, t in rows), citation_text=author.speaker))
            links[clip.id] = dict(video_id=str(vid), clip_id=str(cid), label=clip.title, speaker_label=author.speaker,
                                  caption_language=video.language, transcript_segment_id=str(uid(str(tid), str(rows[0][0]))),
                                  start_ms=clip.start_ms, end_ms=clip.end_ms)
    db.flush()
    for pin in doc.annotations:
        playlist = [links[c.id] for c in pin.clips]
        first = playlist[0]
        db.add(ObjectModelAnnotation(
            id=uid(doc.id, 'pin', pin.id), object_id=oid, object_model_id=mid, title=pin.title,
            description=pin.description, website_annotation_id=pin.id, created_by=owner, is_published=False,
            video_id=UUID(first['video_id']), clip_id=UUID(first['clip_id']),
            transcript_segment_id=UUID(first['transcript_segment_id']), model_revision_created_against=revision,
            camera_json=pin.camera.model_dump() if pin.camera else None,
            playlist_json=playlist, start_ms=first['start_ms'], end_ms=first['end_ms'],
            **{'point_' + k: x for k, x in zip('xyz', pin.point)},
            **{'normal_' + k: x for k, x in zip('xyz', pin.normal or [None]*3)}))
    db.flush()
    result = {}
    for entity, n in [(Object, 1), (ObjectModel, 1), (Video, len(doc.recordings)), (Transcript, len(doc.recordings)),
                      (ObjectModelAnnotation, len(doc.annotations)), (Clip, len(clips(doc))),
                      (Segment, sum(len(v.cues) for v in doc.recordings))]:
        count = db.query(entity).count()
        if count != n or (hasattr(entity, 'is_published') and db.query(entity).filter(entity.is_published).count()):
            raise Conflict('Native private record verification failed.')
        result[entity.__tablename__] = count
    db.commit()
    conn.exec_driver_sql('SET LOCAL search_path = public')
    return dict(schema=schema, counts=result)


class Store:
    def __init__(self, root):
        self.root = Path(root).resolve()
        socket = Path((self.root / 'socket').read_text().strip())
        if not socket.is_absolute() or len(str(socket)) > 88:
            raise ValueError('Use an absolute, short Unix socket directory.')
        for p in [self.root, socket]:
            if p.is_symlink() or p.stat().st_uid != os.getuid() or p.stat().st_mode & 0o077:
                raise ValueError('Use a private, owner-only workspace and socket directory.')
        self.engine = create_engine(URL.create('postgresql+psycopg', database='loci_authoring',
                                    query={'host': str(socket), 'port': '5432'}), pool_pre_ping=True)
        with self.engine.begin() as c:
            if c.exec_driver_sql('show listen_addresses').scalar() or Path(c.exec_driver_sql(
                    'show data_directory').scalar()).resolve() != self.root / 'postgres':
                raise ValueError('This command requires a dedicated local authoring cluster.')
            c.exec_driver_sql('''CREATE TABLE IF NOT EXISTS object_revisions (
                id text, rev integer, body jsonb NOT NULL, fingerprint text NOT NULL, created timestamptz
                DEFAULT now(), primary key(id,rev))''')
            c.exec_driver_sql('''CREATE TABLE IF NOT EXISTS object_previews (
                id text, rev integer, receipt jsonb NOT NULL, primary key(id,rev),
                foreign key (id,rev) references object_revisions(id,rev))''')
            c.exec_driver_sql('''CREATE TABLE IF NOT EXISTS object_sources (
                key text primary key, info jsonb NOT NULL)''')

    def register(self, info):
        with self.engine.begin() as c:
            c.execute(text('insert into object_sources values (:k,cast(:m as jsonb)) on conflict do nothing'),
                      {'k': info['key'], 'm': json.dumps(info)})
        return info

    def index(self):
        with self.engine.connect() as c:
            objects = [dict(r) for r in c.execute(text("""
                select distinct on(id) id,rev,body->>'title' as title,body->>'collection' as collection,
                body->>'project_id' as project_id from object_revisions order by id,rev desc""")).mappings()]
            return dict(objects=objects, sources=c.exec_driver_sql('select info from object_sources order by key').scalars().all())

    @staticmethod
    def lock(c, key):
        c.execute(text('select pg_advisory_xact_lock(hashtext(:k))'), {'k': key})

    @staticmethod
    def latest(c, key):
        return c.execute(text('select coalesce(max(rev),0) from object_revisions where id=:k'), {'k': key}).scalar()

    def read(self, key, rev=None, preview=False):
        with self.engine.connect() as c:
            row = c.execute(text('''select r.rev,r.body,r.fingerprint,p.receipt from object_revisions r
                left join object_previews p using(id,rev) where r.id=:k and (:r=0 or r.rev=:r)
                and (:all_rows or p.receipt is not null) order by r.rev desc limit 1'''),
                dict(k=key, r=rev or 0, all_rows=not preview)).mappings().first()
            if not row:
                raise KeyError('Revision not found.')
            return {**row, 'issues': checks(Document.model_validate(row['body']))}

    def history(self, key):
        with self.engine.connect() as c:
            return [dict(row) for row in c.execute(text("""select rev,body->>'title' as title, created,
                    fingerprint, receipt is not null as prepared from object_revisions left join
                    object_previews using(id,rev) where id=:k order by rev desc"""), dict(k=key)).mappings()]

    def save(self, doc, expected, write=False):
        try:
            UUID(doc.project_id)
        except ValueError as error:
            raise ValueError('Choose a valid project ID before saving.') from error
        if not doc.collection.strip():
            raise ValueError('Name the collection before saving.')
        for rows in [doc.recordings, doc.annotations, clips(doc)]:
            if len({item.id for item in rows}) != len(rows):
                raise ValueError('Choose unique IDs before saving or importing.')
        body = doc.model_dump()
        finger = digest(body)
        verify_sources(self.root, doc)
        with self.engine.begin() as c:
            self.lock(c, doc.id)
            rev = self.latest(c, doc.id)
            old = c.execute(text('select body from object_revisions where id=:k and rev=:r'),
                            dict(k=doc.id, r=rev)).scalar()
            if old != body and rev != expected:
                raise Conflict('A newer revision exists. Export your edits, then reopen the current revision.')
            if old and (old['project_id'] != doc.project_id or old['collection'] != doc.collection):
                raise Conflict('The object already belongs to another collection.')
            if not old:
                self.lock(c, 'project/' + doc.project_id)
                prior = c.execute(text("select 1 from object_revisions where body->>'project_id'=:project "
                                       "and body->>'collection' != :name limit 1"),
                                  dict(project=doc.project_id, name=doc.collection)).scalar()
                if prior:
                    raise Conflict('This project ID belongs to a different collection name.')
            changes = diff(old, body)
            if changes and write:
                rev += 1
                c.execute(text('insert into object_revisions(id,rev,body,fingerprint) values (:k,:r,cast(:b as jsonb),:f)'),
                          dict(k=doc.id, r=rev, b=json.dumps(body), f=finger))
            return dict(rev=rev, fingerprint=finger, changed=changes, issues=checks(doc))

    def prepare(self, key, rev, progress=lambda i, n: None):
        current = self.read(key, rev)
        if not rev or current['issues']:
            raise ValueError(' '.join(current['issues']) or 'Select a saved revision.')
        doc = Document.model_validate(current['body'])
        if digest(current['body']) != current['fingerprint']:
            raise Conflict('Saved document checksum failed. Keep the previous preview and check the backup.')
        verify_sources(self.root, doc)
        outputs = {}
        videos = {v.id: v for v in doc.recordings}
        rows = clips(doc)
        for i, clip in enumerate(rows):
            progress(i, len(rows))
            outputs[clip.id] = prepare_clip(self.root, videos[clip.video_id], clip)
        verify_sources(self.root, doc)
        with self.engine.begin() as c:
            self.lock(c, key)
            if rev != self.latest(c, key):
                raise Conflict('A newer revision was saved. Your previous preview is unchanged.')
            ready = c.execute(text('select receipt from object_previews where id=:k and rev=:r'),
                              dict(k=key, r=rev)).scalar()
            if ready:
                if ready['clips'] != outputs:
                    raise Conflict('Existing renditions differ from the verified preview.')
                return ready
            receipt = materialize(c, doc, self.root, outputs, rev)
            receipt.update(clips=outputs, fingerprint=current['fingerprint'], rev=rev)
            c.execute(text('insert into object_previews values (:k,:r,cast(:data as jsonb))'),
                      dict(k=key, r=rev, data=json.dumps(receipt)))
        return receipt
