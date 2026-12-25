"""Standalone preview. Never mounts the production router or a publication command."""
from threading import Lock
from urllib.parse import urlencode

from fastapi import FastAPI, Request, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles

from app.schemas.public import PublicEvidencePageResponse
from .document import Document, clips, credit, overlap, import_cues
from .media import register, source
from .store import Conflict


def evidence(row, clip_id=None, annotation_id=None, video_id=None, seek_ms=None):
    doc = Document.model_validate(row['body'])
    videos = {v.id: v for v in doc.recordings}
    index = {c.id: c for c in clips(doc)}
    annotations = {}
    for a in doc.annotations:
        first = a.clips[0]
        annotations[a.id] = dict(id=a.id, title=a.title, description=a.description,
            camera=a.camera.model_dump() if a.camera else None,
            video_id=first.video_id, start_ms=first.start_ms, end_ms=first.end_ms,
            related_clip_ids=[c.id for c in a.clips],
            **{'point_' + k: value for k, value in zip('xyz', a.point)},
            **{'normal_' + k: value for k, value in zip('xyz', a.normal or [None]*3)})
    selected = annotations[annotation_id] if annotation_id else None
    clip = index[clip_id] if clip_id else None
    target = clip or (index[selected['related_clip_ids'][0]] if selected else None)
    video = videos[target.video_id if target else video_id or next(iter(index.values())).video_id]
    seek = target.start_ms if target else max(0, min(seek_ms or 0, video.duration_ms))
    end = target.end_ms if target else None
    mode = 'clip' if clip else 'annotation' if selected else 't' if seek_ms is not None else 'video' if video_id else 'default'
    def url(c):
        return f"/preview/{doc.id}/{row['rev']}/{c.id}/"
    detail = dict(**clip.model_dump(), stream_url=url(clip)+'clip.mp4', poster_url=url(clip)+'poster.jpg',
                  transcript_excerpt=' '.join(t.text for t in video.cues if overlap(t, clip))) if clip else None
    who = next((b for b in video.credits if b.start_ms <= seek < b.end_ms), None)
    frame = dict(title=doc.title, summary=doc.summary)
    camera = row['body']['camera']
    # Resolve “latest” once. Reloads and other recordings must use this same snapshot.
    query = {'preview': row['rev']}
    if clip:
        query['clip'] = clip.id
    elif selected:
        query['annotation'] = selected['id']
    elif video_id or seek_ms is not None:
        query['video'] = video.id
        if seek_ms is not None:
            query['t'] = seek
    data = PublicEvidencePageResponse(
        canonical_url=f'/evidence/objects/{doc.id}?{urlencode(query)}', page=frame,
        object=dict(id=doc.id, **frame, project_name=doc.collection, external_url=doc.source_url or None,
                    poster_url='/media/'+doc.poster),
        model=dict(model_url='/media/'+doc.model, default_camera=camera, selected_camera=camera),
        playback=dict(video_id=video.id, video_title=video.title, video_stream_url='/media/'+video.media,
                      seek_ms=seek, window_start_ms=seek, window_end_ms=end, duration_ms=video.duration_ms),
        focus=dict(source=mode, object_id=doc.id, annotation_id=annotation_id, clip_id=clip_id,
                   video_id=video.id, seek_ms=seek, start_ms=seek, end_ms=end),
        selected_annotation=selected, selected_clip=detail, annotations=list(annotations.values()),
        clips=[c.model_dump() for c in index.values()],
        transcript=dict(video_id=video.id, segments=[dict(position=i, **s.model_dump()) for i,s in enumerate(video.cues)]),
        citation_attribution=dict(speaker_label=who.speaker, session_date=who.date or None,
            session_date_precision='day' if who.date else 'unknown', attribution_mode='named') if who else None,
        citation_attribution_timeline=[dict(video_id=video.id, start_ms=b.start_ms, end_ms=b.end_ms,
              speaker_label=b.speaker, session_date=b.date or None) for b in video.credits]
    ).model_dump(mode='json')
    data['model']['light_scale'] = doc.light
    for pin in [*data['annotations'], data['selected_annotation']]:
        if pin and pin['camera']:
            pin['use_authored_angle'] = True
    for item in data['clips']:
        c = index[item['id']]
        item.update(poster_url=url(c)+'poster.jpg', speaker_label=credit(videos[c.video_id], c).speaker)
    return data


def build(store, web, port):
    app = FastAPI(openapi_url=None, docs_url=None, redoc_url=None)
    host = f'127.0.0.1:{port}'
    progress = {}
    lock = Lock()

    @app.middleware('http')
    async def private(request: Request, call_next):
        headers = request.headers
        if headers.get('host') != host or headers.get('origin', 'http://'+host) != 'http://'+host or (
                headers.get('sec-fetch-site') not in (None, 'none', 'same-origin')) or (
                request.method not in ('GET','HEAD') and headers.get('x-loci-local') != '1'):
            return JSONResponse({'detail':'Local access only.'}, status_code=403)
        response = await call_next(request)
        response.headers.update({
            'Cache-Control': 'private, no-store',
            'Referrer-Policy': 'no-referrer',
            'X-Content-Type-Options': 'nosniff',
            'Content-Security-Policy': "default-src 'self'; connect-src 'self' blob: data:; img-src 'self' blob: data:; "
                "worker-src 'self' blob:; media-src 'self' blob:; script-src 'self' 'wasm-unsafe-eval'; "
                "style-src 'self' 'unsafe-inline'; font-src 'self' data:; frame-ancestors 'none'; "
                "object-src 'none'; base-uri 'none'; form-action 'self'"
        })
        return response

    @app.exception_handler(Conflict)
    @app.exception_handler(KeyError)
    @app.exception_handler(ValueError)
    async def problem(_, exc):
        return JSONResponse({'detail':str(exc)}, status_code=409 if isinstance(exc, Conflict)
                            else 404 if isinstance(exc, KeyError) else 422)

    @app.get('/local')
    def index():
        return store.index()

    @app.post('/local/upload')
    def upload(file: UploadFile):
        return store.register(register(store.root, file.file, file.filename or ''))

    @app.post('/local/cues')
    def cues(file: UploadFile):
        return import_cues(file.filename or '', file.file.read(8000001))

    @app.post('/local/save')
    def save(doc: Document, expected: int):
        return store.save(doc, expected, True)

    @app.post('/local/plan')
    def plan(doc: Document, expected: int):
        return store.save(doc, expected)

    @app.get('/local/{key}')
    def read(key: str, rev: int | None = None):
        return dict(**store.read(key, rev), history=store.history(key))

    @app.get('/local/{key}/progress')
    def poll(key: str):
        return progress.get(key, {})

    @app.post('/local/{key}/prepare')
    def prepare(key: str, expected: int):
        if not lock.acquire(blocking=False):
            raise Conflict('A preview is being built. Try again after it finishes.')
        try:
            def report(done, total):
                progress[key] = dict(done=done, total=total)
            return store.prepare(key, expected, report)
        finally:
            progress.pop(key, None)
            lock.release()

    @app.api_route('/media/{asset}', methods=['GET','HEAD'])
    def media(asset: str):
        return FileResponse(source(store.root, asset))

    @app.api_route('/preview/{key}/{rev}/{clip}/{name}', methods=['GET','HEAD'])
    def rendition(key: str, rev: int, clip: str, name: str):
        item = store.read(key, rev, preview=True)['receipt']['clips'][clip]
        if name not in item['sha256']:
            raise HTTPException(404)
        return FileResponse(store.root / 'renditions' / item['folder'] / name)

    @app.get('/api/v1/public/evidence/objects/{key}')
    def page(key: str, clip_id: str | None = None, annotation_id: str | None = None,
             video_id: str | None = None, seek_ms: int | None = None,
             revision: int | None = Query(default=None, ge=1, le=2147483647)):
        return evidence(store.read(key, revision, preview=True), clip_id, annotation_id, video_id, seek_ms)

    @app.get('/')
    @app.get('/public')
    def home():
        return RedirectResponse('/author')

    @app.get('/author')
    @app.get('/author/{key}')
    @app.get('/evidence/objects/{key}')
    def editor():
        return FileResponse(web / 'index.html')

    app.mount('/', StaticFiles(directory=web))
    return app
