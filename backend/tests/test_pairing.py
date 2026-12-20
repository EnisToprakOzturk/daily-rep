import re
import uuid

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.pairing import ensure_token, new_token, normalize

SYNC_BODY = {"last_synced_at": None, "changes": {}}


@pytest.fixture
def anon(settings):
    # A client with no pairing code: what someone else on the Wi-Fi would be.
    with TestClient(create_app(settings)) as c:
        yield c


def test_first_start_creates_a_128_bit_token(anon, settings):
    token = settings.token_path.read_text().strip()
    assert re.fullmatch(r"[0-9a-f]{32}", token)


def test_existing_token_is_kept_across_restarts(settings):
    first = ensure_token(settings.token_path)
    assert ensure_token(settings.token_path) == first


def test_new_token_replaces_the_old_one(settings):
    old = ensure_token(settings.token_path)
    new = new_token(settings.token_path)
    assert new != old
    assert settings.token_path.read_text().strip() == new


@pytest.mark.parametrize("call", [
    lambda c: c.post("/api/sync", json=SYNC_BODY),
    lambda c: c.get(f"/api/exercises/{uuid.uuid4()}/photo"),
    lambda c: c.put(f"/api/exercises/{uuid.uuid4()}/photo", content=b"\xff\xd8", headers={"Content-Type": "image/jpeg"}),
])
def test_data_routes_refuse_a_request_without_the_code(anon, call):
    res = call(anon)
    assert res.status_code == 401
    assert "isn't paired" in res.json()["detail"]


def test_wrong_code_is_refused(anon):
    res = anon.post("/api/sync", json=SYNC_BODY, headers={"Authorization": "Bearer " + "0" * 32})
    assert res.status_code == 401
    assert "wrong" in res.json()["detail"]


def test_right_code_is_accepted(anon, settings):
    token = settings.token_path.read_text().strip()
    res = anon.post("/api/sync", json=SYNC_BODY, headers={"Authorization": f"Bearer {token}"})
    assert res.status_code == 200


def test_new_code_takes_effect_without_a_restart(anon, settings):
    old = settings.token_path.read_text().strip()
    new = new_token(settings.token_path)
    assert anon.post("/api/sync", json=SYNC_BODY, headers={"Authorization": f"Bearer {old}"}).status_code == 401
    assert anon.post("/api/sync", json=SYNC_BODY, headers={"Authorization": f"Bearer {new}"}).status_code == 200


def test_health_stays_open_for_status_script(anon):
    assert anon.get("/api/health").json() == {"status": "ok"}


def test_normalize_accepts_grouped_and_uppercase_input():
    assert normalize("ABCD-ef01 2345") == "abcdef012345"
