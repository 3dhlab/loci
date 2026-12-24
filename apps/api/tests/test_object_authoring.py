"""Synthetic examples only. No production app, database, media or network needed."""
from io import BytesIO
import pytest
from pydantic import ValidationError

from app.authoring.document import Document, checks, digest, diff, vtt
from app.authoring.media import register, source
from app.authoring.server import evidence


@pytest.fixture
def sample():
    return Document.model_validate(dict(
        format='loci.object/v1', id='vessel', title='Vessel', collection='Workshop',
        project_id='00000000-0000-4000-8000-000000000003', accession='V1', summary='A test object.',
        source_url='', model='a'*64+'.glb', poster='b'*64+'.png', rights_reviewed=True,
        recordings=[dict(id=k, title='Recording '+k, duration_ms=8000, kind='translation',
            language='en', reviewed=True, media=k*64+'.mp4',
            credits=[dict(speaker=k, start_ms=0, end_ms=4000), dict(speaker='other', start_ms=4000, end_ms=8000)],
            cues=[dict(start_ms=900, end_ms=1700, text='A < B'),dict(start_ms=1800,end_ms=6000,text='C & D')])
            for k in ['c','d']],
        annotations=[dict(id='rim', title='Rim', point=[0,1,0], clips=[
            dict(id='part-'+k,title='Passage '+k,video_id=k,start_ms=1100,end_ms=2000) for k in ['c','d']])]))


def test_preserve_order_and_rebase(sample):
    assert checks(sample)==[]
    text = vtt(sample.recordings[0],1100,2000)
    assert '00:00:00.000 --> 00:00:00.600\nA &lt; B' in text
    assert '00:00:00.700 --> 00:00:00.900\nC &amp; D' in text
    old = sample.model_dump()
    sample.annotations[0].clips.reverse()
    assert diff(old,sample.model_dump()) == ['/annotations/rim/clips/order']
    assert digest(old)!=digest(sample.model_dump())


def test_two_recordings_one_annotation(sample):
    row={'rev':5,'body':sample.model_dump()}
    first=evidence(row,annotation_id='rim')
    second=evidence(row,clip_id='part-d')
    assert first['playback']['video_id']=='c'
    assert first['selected_annotation']['video_id'] == 'c'
    assert second['annotations'][0]['video_id'] == 'c'
    assert second['focus']['video_id']==second['transcript']['video_id']=='d'
    assert second['citation_attribution']['speaker_label']=='d'
    assert second['selected_clip']['stream_url']=='/preview/vessel/5/part-d/clip.mp4'
    assert second['annotations']==first['annotations']
    assert first['canonical_url'] == '/evidence/objects/vessel?preview=5&annotation=rim'
    assert second['canonical_url'] == '/evidence/objects/vessel?preview=5&clip=part-d'
    assert evidence(row)['canonical_url'] == '/evidence/objects/vessel?preview=5'
    timed = evidence(row, video_id='d', seek_ms=1200)
    assert timed['canonical_url'] == '/evidence/objects/vessel?preview=5&video=d&t=1200'
    with pytest.raises(KeyError):
        evidence(row,clip_id='missing')


@pytest.mark.parametrize('field,value,issue', [
    ('end_ms',4001,'crosses speakers'), ('start_ms',2000,'valid recording'),
    ('end_ms',8001,'valid recording'), ('video_id','missing','valid recording'),
    ('id','part-d','unique ID'),('title','','clip title')])
def test_unsafe_ranges(sample,field,value,issue):
    setattr(sample.annotations[0].clips[0],field,value)
    assert any(issue in e for e in checks(sample))


def test_fail_closed(sample):
    sample.rights_reviewed=False
    sample.recordings[0].reviewed=False
    sample.recordings[0].cues[1].start_ms=1200
    assert len(checks(sample))==3
    with pytest.raises(ValidationError):
        Document.model_validate(dict(sample.model_dump(),publish=True))
    with pytest.raises(ValidationError):
        Document.model_validate(dict(sample.model_dump(),model='../m.glb'))


def test_invalid_media_and_checksum(tmp_path):
    with pytest.raises(ValueError):
        register(tmp_path,BytesIO(b'bad'),'a.glb')
    key='0'*64+'.glb'
    (tmp_path/'sources'/key).write_bytes(b'bad')
    with pytest.raises(ValueError,match='bytes changed'):
        source(tmp_path,key,True)
    with pytest.raises(ValueError):
        source(tmp_path,'../secret')


def test_cue_import_all_or_nothing():
    from app.authoring.document import import_cues
    raw = b'WEBVTT\n\n00:00:01.100 --> 00:00:02.500\nHello\n'
    assert import_cues('a.vtt', raw) == [dict(start_ms=1100, end_ms=2500, text='Hello')]
    assert import_cues('a.srt', raw.replace(b'WEBVTT\n\n', b'1\n').replace(b'.', b','))[0]['end_ms']==2500
    with pytest.raises(ValueError):
        import_cues('a.vtt', raw + b'\n00:00:08.000 --> 00:00:04.000\nBad\n')


def test_recording_identity(sample):
    sample.recordings[1].media = sample.recordings[0].media
    assert any('media file' in e for e in checks(sample))
    with pytest.raises(ValidationError):
        Document.model_validate(dict(sample.model_dump(),id='new'))


def test_pin_camera_round_trip_and_default_compatibility(sample):
    old = sample.model_dump()
    assert 'camera' not in old['annotations'][0]
    revised = sample.model_dump()
    pose = dict(position=[1.25, 0.5, 1.5], target=[0, 0.1, 0])
    revised['annotations'][0]['camera'] = pose
    doc = Document.model_validate(revised)
    assert not checks(doc)
    assert diff(old, doc.model_dump()) == ['/annotations/rim/camera']
    page = evidence({'rev': 7, 'body': doc.model_dump()}, annotation_id='rim')
    assert page['model']['default_camera'] is None
    assert page['selected_annotation']['camera'] == pose
    assert page['annotations'][0]['use_authored_angle']
    doc.annotations[0].camera.position = doc.annotations[0].camera.target
    assert any('viewing angle' in error for error in checks(doc))
    doc.annotations[0].camera = None
    assert digest(doc.model_dump()) == digest(old)


@pytest.mark.parametrize("char", ["A", "ẹ", "𐐀"])
def test_object_pin_title_matches_annotation_exchange_limit(sample, char):
    body = sample.model_dump()
    pin = body["annotations"][0]
    pin["title"] = char * 255
    assert Document.model_validate(body).annotations[0].title == pin["title"]
    pin["title"] += char
    with pytest.raises(ValidationError, match="255 characters"):
        Document.model_validate(body)
