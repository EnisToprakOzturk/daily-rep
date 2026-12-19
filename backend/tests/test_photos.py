import uuid

from tests.test_sync import exercise, sync

JPEG = b"\xff\xd8\xff\xe0" + b"x" * 100


def put(client, id, body=JPEG, ctype="image/jpeg"):
    return client.put(f"/api/exercises/{id}/photo", content=body, headers={"Content-Type": ctype})


def test_put_then_get_round_trips_bytes(client):
    id = str(uuid.uuid4())
    assert put(client, id).status_code == 204
    res = client.get(f"/api/exercises/{id}/photo")
    assert res.status_code == 200
    assert res.headers["content-type"] == "image/jpeg"
    assert res.content == JPEG


def test_get_unknown_is_404(client):
    res = client.get(f"/api/exercises/{uuid.uuid4()}/photo")
    assert res.status_code == 404
    assert res.json() == {"detail": "No photo"}


def test_has_photo_false_removes_file(client, settings):
    id = str(uuid.uuid4())
    assert put(client, id).status_code == 204
    assert (settings.photos_dir / f"{id}.jpg").exists()
    sync(client, {"exercises": [exercise(id, has_photo=False)]})
    assert not (settings.photos_dir / f"{id}.jpg").exists()
    assert client.get(f"/api/exercises/{id}/photo").status_code == 404


def test_older_has_photo_false_keeps_file(client, settings):
    # A stale row that loses last-writer-wins must not delete the photo of the newer row.
    id = str(uuid.uuid4())
    sync(client, {"exercises": [exercise(id, has_photo=True, updated_at="2026-11-12T00:00:00.000Z")]})
    put(client, id)
    sync(client, {"exercises": [exercise(id, has_photo=False, updated_at="2026-11-11T00:00:00.000Z")]})
    assert (settings.photos_dir / f"{id}.jpg").exists()


def test_too_large_is_413(client):
    res = put(client, str(uuid.uuid4()), body=b"x" * (2 * 1024 * 1024 + 1))
    assert res.status_code == 413
    assert res.json() == {"detail": "Photo is larger than 2 MB"}


def test_wrong_content_type_is_415(client):
    assert put(client, str(uuid.uuid4()), ctype="text/plain").status_code == 415


def test_non_uuid_id_is_422(client):
    assert put(client, "..%2F..%2Fevil").status_code in (404, 422)
    assert put(client, "not-a-uuid").status_code == 422
