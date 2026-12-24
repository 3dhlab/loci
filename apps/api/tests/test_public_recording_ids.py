"""Admit only public, correctly bound recording IDs in the reader."""
from types import SimpleNamespace
from uuid import uuid4

import pytest

from app.services.public_evidence import PublicEvidenceNotFoundError, _annotation_response, _clip_summary_response, _resolve_focus
from app.services.publication_manifest import _default_focus


def test_recording_binding_requires_matching_clip_and_video():
    clip = SimpleNamespace(website_clip_id="demo-clip", id=uuid4(), video_id=uuid4(), start_ms=0, end_ms=4000)
    entry = SimpleNamespace(internal_id=clip.id, video_public_id="demo-video")
    source = SimpleNamespace(internal_id=clip.video_id)
    manifest = SimpleNamespace(videos_by_public_id={"demo-video": source}, clips_by_public_id={"demo-clip": entry})
    assert _clip_summary_response("Demo", clip, manifest).video_id is None
    manifest.videos_by_public_id["other"] = SimpleNamespace(internal_id=uuid4())
    assert _clip_summary_response("Demo", clip, manifest).video_id == "demo-video"
    entry.video_public_id = "other"
    with pytest.raises(PublicEvidenceNotFoundError):
        _clip_summary_response("Demo", clip, manifest)
    entry.video_public_id = "demo-video"
    entry.internal_id = uuid4()
    with pytest.raises(PublicEvidenceNotFoundError):
        _clip_summary_response("Demo", clip, manifest)


@pytest.mark.parametrize("second_range", [None, (9500, 11000), (2000, 4100), (1900, 4000), (2000, 4000)])
@pytest.mark.parametrize("annotation_id", [None, "pin"])
def test_annotation_range_keeps_its_recording_and_related_choices(annotation_id, second_range):
    a = SimpleNamespace(id=uuid4(), stable_video_id="a")
    b = SimpleNamespace(id=uuid4(), stable_video_id="b")
    videos = {v.id: v for v in (a, b)}
    b1 = SimpleNamespace(id=uuid4(), video_id=b.id, website_clip_id="b1", start_ms=6000, end_ms=9000)
    clips = [b1]
    if second_range:
        clips.append(SimpleNamespace(
            id=uuid4(), video_id=a.id, website_clip_id="a2", start_ms=second_range[0], end_ms=second_range[1],
        ))
    matching = clips[-1] if second_range == (2000, 4000) else None
    by_id = {c.id: c for c in clips}
    pin = SimpleNamespace(
        id=uuid4(), website_annotation_id="pin", video_id=a.id, clip_id=None, start_ms=2000, end_ms=4000,
        playlist_json=[{"video_id": str(a.id), "start_ms": 2000, "end_ms": 4000},
                       *[{"clip_id": str(c.id), "video_id": str(c.video_id)} for c in clips]],
        title="Rim", description=None, point_x=0, point_y=0, point_z=1,
        normal_x=None, normal_y=None, normal_z=None, camera_json=None,
    )
    entries = {pin.id: SimpleNamespace(public_id="pin", video_public_id="a")}
    public_clips = {c.website_clip_id: c for c in clips}
    default = _default_focus(
        annotations=[pin], annotation_entries_by_internal_id=entries, clip_entries=public_clips,
        clips_by_uuid=by_id, videos_by_uuid=videos,
    )
    assert (default.video_id, default.seek_ms, default.clip_id) == ("a", 2000, "a2" if matching else None)
    inputs = dict(
        annotations=[pin], annotations_by_website_id={"pin": pin}, clips=clips, clips_by_uuid=by_id,
        clips_by_website_id=public_clips, videos=[a, b], videos_by_uuid=videos,
        videos_by_stable_id={"a": a, "b": b}, seek_ms=None, video_id=None,
    )
    focus = _resolve_focus(annotation_id=annotation_id, clip_id=None, **inputs)
    assert focus.source == ("annotation" if annotation_id else "default")
    assert focus.selected_clip is matching
    assert (focus.selected_video, focus.seek_ms, focus.start_ms, focus.end_ms) == (a, 2000, 2000, 4000)
    for clip in clips:
        explicit = _resolve_focus(annotation_id=None, clip_id=clip.website_clip_id, **inputs)
        assert explicit.selected_video is videos[clip.video_id]
        assert explicit.selected_clip is clip
        assert (explicit.seek_ms, explicit.start_ms, explicit.end_ms) == (clip.start_ms, clip.start_ms, clip.end_ms)
    manifest = SimpleNamespace(
        annotations_by_internal_id=entries,
        videos_by_public_id={"a": SimpleNamespace(internal_id=a.id), "b": SimpleNamespace(internal_id=b.id)},
    )
    response = _annotation_response(pin, by_id, manifest)
    assert response.video_id == "a"
    assert response.related_clip_ids == list(public_clips)
    entries[pin.id].video_public_id = "b"
    with pytest.raises(PublicEvidenceNotFoundError):
        _annotation_response(pin, by_id, manifest)
