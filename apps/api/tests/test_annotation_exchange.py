from uuid import uuid4

from app.api.v1.endpoints.object_models import _normalized_annotation_playlist
from app.schemas.object_model import AuthoringPlaylistEntry, ObjectModelAnnotationPlaylistEntry


def test_private_clip_review_notes_roundtrip_outside_public_payload():
    video_id = uuid4()
    entry = AuthoringPlaylistEntry(
        video_id=video_id, label="A square", start_ms=0, end_ms=4000,
        speaker_label="Sam Example", caption_language="en",
    )
    rows = _normalized_annotation_playlist(
        video_id=video_id, clip_id=None, transcript_segment_id=None, start_ms=0, end_ms=4000, playlist=[entry],
    )
    assert AuthoringPlaylistEntry.model_validate(rows[0]) == entry
    public = ObjectModelAnnotationPlaylistEntry.model_validate(rows[0]).model_dump()
    assert public["label"] == "A square"
    assert "speaker_label" not in public
    assert "caption_language" not in public


def test_legacy_edit_cannot_silently_remove_private_review_notes(monkeypatch):
    from types import SimpleNamespace
    import pytest
    from fastapi import HTTPException
    from app.api.v1.endpoints import object_models
    from app.schemas.object_model import ObjectModelAnnotationUpdate

    source = uuid4()
    row = dict(video_id=source, label="A square", start_ms=0, end_ms=4000)
    annotation = SimpleNamespace(
        **row, clip_id=None, transcript_segment_id=None, title="Demo", description="",
        point_x=0, point_y=0, point_z=0.5, normal_x=0, normal_y=0, normal_z=1,
        camera_json=None, playlist_json=[dict(row, speaker_label="Sam Example")],
        review_status=None, is_published=False, object_id=uuid4(),
    )
    monkeypatch.setattr(object_models, "_owned_annotation", lambda *args: annotation)
    monkeypatch.setattr(object_models, "_validate_annotation_links", lambda *args, **kwargs: None)
    db = SimpleNamespace(execute=lambda query: SimpleNamespace(scalar_one=lambda: SimpleNamespace()))
    with pytest.raises(HTTPException) as exc:
        object_models.update_object_model_annotation(
            uuid4(), ObjectModelAnnotationUpdate(playlist=[row]), db, SimpleNamespace(id=uuid4())
        )
    assert exc.value.status_code == 409
    assert annotation.playlist_json[0]["speaker_label"] == "Sam Example"


def test_annotation_title_limit_on_create_and_update():
    import pytest
    from pydantic import ValidationError
    from app.schemas.object_model import ObjectModelAnnotationCreate, ObjectModelAnnotationUpdate

    required = dict(video_id=uuid4(), point_x=0, point_y=0, point_z=1, start_ms=0, end_ms=4000)
    for schema, fields in [(ObjectModelAnnotationCreate, required), (ObjectModelAnnotationUpdate, {})]:
        for char in ("A", "ẹ", "𐐀"):
            title = char * 255
            assert schema(title=title, **fields).title == title
            with pytest.raises(ValidationError, match="255 characters"):
                schema(title=title + char, **fields)
