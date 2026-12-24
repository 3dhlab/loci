"""One editable object format shared by the CLI, editor, database and reader."""
from __future__ import annotations

import hashlib
import json
import math
from datetime import date
from typing import Annotated, Literal
from uuid import UUID
from urllib.parse import urlparse
from pydantic import BaseModel, ConfigDict, Field, field_validator

Slug = Annotated[str, Field(pattern=r'^[a-z0-9][a-z0-9_-]{0,99}$')]
Asset = Annotated[str, Field(pattern=r'^[0-9a-f]{64}\.(glb|mp4|jpg|png)$')]
Label = Annotated[str, Field(max_length=255)]
Vector = Annotated[list[float], Field(min_length=3, max_length=3)]


class Record(BaseModel):
    model_config = ConfigDict(extra='forbid', allow_inf_nan=False, strict=True)


class Range(Record):
    start_ms: int = Field(ge=0, le=2147483647)
    end_ms: int = Field(ge=0, le=2147483647)


class Cue(Range):
    text: str = Field(max_length=20000)


class Credit(Range):
    speaker: Label
    date: str = ''


class Recording(Record):
    id: Slug
    title: Label
    media: Asset
    duration_ms: int = Field(gt=0, le=2147483647)
    language: str = Field(max_length=32)
    kind: Literal['translation', 'transcript']
    credits: list[Credit]
    cues: list[Cue]
    reviewed: bool = False


class Clip(Range):
    id: Slug
    title: Label
    video_id: Slug


class Camera(Record):
    position: Vector
    target: Vector


class Pin(Record):
    id: Slug
    title: Label
    description: str = ''
    point: Vector
    normal: Vector | None = None
    clips: list[Clip]
    # Omission keeps the fingerprint of existing v1 drafts stable.
    camera: Camera | None = Field(default=None, exclude_if=lambda view: view is None)


class Document(Record):
    format: Literal['loci.object/v1']
    id: Slug
    title: Label
    accession: Label
    project_id: str
    collection: Label
    summary: str
    source_url: str
    model: Asset | None = None
    poster: Asset | None = None
    camera: Camera | None = None
    light: float = Field(default=1.0, ge=0.5, le=4)
    rights_reviewed: bool = False
    recordings: list[Recording]
    annotations: list[Pin]

    @field_validator("id")
    @classmethod
    def route(cls, value):
        if value == 'new':
            raise ValueError('Choose an object ID other than the new-object route.')
        return value


def digest(data):
    return hashlib.sha256(json.dumps(data, sort_keys=True, ensure_ascii=False,
                                    allow_nan=False, separators=(',', ':')).encode()).hexdigest()


def clips(doc):
    return [c for a in doc.annotations for c in a.clips]


def overlap(a, b):
    return a.start_ms < b.end_ms and b.start_ms < a.end_ms


def credit(video, c):
    rows = [b for b in video.credits if overlap(b, c)]
    if len(rows) == 1 and rows[0].start_ms <= c.start_ms and c.end_ms <= rows[0].end_ms:
        return rows[0]


def checks(doc):
    errors = []
    if not doc.title.strip() or not doc.collection.strip():
        errors.append('Enter an object title and collection.')
    try:
        UUID(doc.project_id)
    except ValueError:
        errors.append('Choose a collection with a valid project ID.')
    if doc.source_url:
        url = urlparse(doc.source_url)
        if url.scheme != 'https' or not url.hostname or url.username or url.password:
            errors.append('Use an HTTPS source link without credentials.')
    if not doc.model or not doc.model.endswith('.glb'):
        errors.append('Choose a GLB model.')
    if not doc.poster or not doc.poster.endswith(('.jpg', '.png')):
        errors.append('Choose a JPG or PNG cover.')
    if not doc.rights_reviewed:
        errors.append('Confirm the rights and source details.')
    if not doc.recordings:
        errors.append('Add a recording.')
    if not doc.annotations:
        errors.append('Place a point on the model.')
    if doc.camera and doc.camera.position == doc.camera.target:
        errors.append('Move the camera away from the target.')
    sources = {v.id: v for v in doc.recordings}
    for label, rows in [('recording', doc.recordings), ('annotation', doc.annotations), ('clip', clips(doc))]:
        if len({x.id for x in rows}) != len(rows):
            errors.append('Each ' + label + ' needs a unique ID.')
    if len({v.media for v in doc.recordings}) != len(doc.recordings):
        errors.append('Use one recording per media file. Add separate credit ranges within it.')
    for v in doc.recordings:
        if len(v.id) > 64:
            errors.append(f'{v.id} needs a recording ID of at most 64 characters.')
        if not v.title.strip() or not v.media.endswith('.mp4') or not v.language.strip():
            errors.append(f'{v.id} needs a title, MP4 and caption language.')
        if not v.reviewed:
            errors.append(f'Review the recording, credits and timed text for {v.title}.')
        for label, rows in [('credit', v.credits), ('cue', v.cues)]:
            if not rows:
                errors.append(f'{v.id} needs at least one {label}.')
            last = 0
            for i, row in enumerate(rows, 1):
                if not last <= row.start_ms < row.end_ms <= v.duration_ms:
                    errors.append(f'{v.id} {label} {i} overlaps or falls outside the recording.')
                last = row.end_ms
                if isinstance(row, Credit):
                    if not row.speaker.strip():
                        errors.append(f'{v.id} credit {i} needs a speaker.')
                    if row.date:
                        try:
                            date.fromisoformat(row.date)
                        except ValueError:
                            errors.append(f'{v.id} credit {i} needs a valid date.')
                elif not row.text.strip():
                    errors.append(f'{v.id} cue {i} is empty.')
    for a in doc.annotations:
        if a.camera and math.dist(a.camera.position, a.camera.target) < 1e-8:
            errors.append(f'{a.id} needs a viewing angle with a distinct position and target.')
        if not a.title.strip() or not a.clips:
            errors.append(f'{a.id} needs a title and at least one clip.')
        if any(abs(x) >= 999999.9999995 for x in [*a.point, *(a.normal or [])]):
            errors.append(f'{a.id} coordinates exceed the supported model precision.')
        if a.normal and math.hypot(*a.normal) < 1e-9:
            errors.append(f'{a.id} needs a valid surface normal.')
        for c in a.clips:
            v = sources.get(c.video_id)
            if not c.title.strip():
                errors.append(f'Give {c.id} a clip title.')
            if not v or not c.start_ms < c.end_ms <= v.duration_ms:
                errors.append(f'{c.id} needs a valid recording and range.')
                continue
            if not credit(v, c):
                errors.append(f'{c.id} crosses speakers or has a gap in the credits. Split it or trim its range.')
            if not any(overlap(t, c) for t in v.cues):
                errors.append(f'{c.id} has no timed text in its range.')
    return errors


def diff(a, b, path=''):
    if a == b:
        return []
    if isinstance(a, dict) and isinstance(b, dict):
        return [s for k in sorted(set(a) | set(b)) for s in diff(a.get(k), b.get(k), path + '/' + k)]
    if isinstance(a, list) and isinstance(b, list):
        if all(isinstance(v, dict) and 'id' in v for v in a + b):
            order = [path + '/order'] if [v['id'] for v in a] != [v['id'] for v in b] else []
            return order + diff({v['id']: v for v in a}, {v['id']: v for v in b}, path)
        if len(a) == len(b):
            return [s for i, (x, y) in enumerate(zip(a, b), 1) for s in diff(x, y, path + '/' + str(i))]
    return [path or '/']


def clock(n):
    return f'{n//3600000:02}:{n//60000%60:02}:{n//1000%60:02}.{n%1000:03}'


def vtt(video, start=0, end=None):
    rows = []
    for cue in video.cues:
        lo, hi = max(start, cue.start_ms), min(end or video.duration_ms, cue.end_ms)
        if lo < hi:
            text = ' '.join(cue.text.splitlines()).replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')
            rows.append(f'{clock(lo-start)} --> {clock(hi-start)}\n{text}\n')
    return 'WEBVTT\n\n' + '\n'.join(rows)


def import_cues(filename, raw):
    from app.services.transcript_parser import parse_transcript, TranscriptFormat
    kind = filename.lower().rsplit('.', 1)[-1]
    if kind not in ('vtt', 'srt') or len(raw) > 8000000:
        raise ValueError('Choose a VTT or SRT file under 8 MB.')
    content = raw.decode('utf-8-sig')
    rows = parse_transcript(content, TranscriptFormat[kind.upper()])
    if len(rows) != content.count('-->'):
        raise ValueError('Some cues could not be read. Correct the timing file and try again.')
    return [dict(start_ms=t.start_ms, end_ms=t.end_ms, text=t.text) for t in rows]
