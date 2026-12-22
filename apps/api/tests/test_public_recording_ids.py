"""Admit only public, correctly bound recording IDs in the reader."""
from types import SimpleNamespace
from uuid import uuid4

import pytest

from app.services.public_evidence import PublicEvidenceNotFoundError, _clip_summary_response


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
