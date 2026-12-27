import uuid
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from app.clock import ServerClock
from app.main import create_app

T1 = "2026-11-11T17:42:10.000Z"
T2 = "2026-11-11T18:00:00.000Z"


def uid():
    return str(uuid.uuid4())


def exercise(id=None, updated_at=T1, **kw):
    row = {"id": id or uid(), "name": "Pull-up", "kind": "reps", "notes": "", "has_photo": False,
           "weight_kg": None, "updated_at": updated_at, "deleted_at": None}
    row.update(kw)
    return row


def set_log(id=None, **kw):
    row = {"id": id or uid(), "session_id": uid(), "exercise_id": uid(), "routine_exercise_id": None,
           "set_number": 1, "target_reps": 10, "target_seconds": None, "reps": 8, "duration_seconds": None,
           "rest_taken_seconds": 95, "completed_at": T1, "weight_kg": 12.5, "updated_at": T1, "deleted_at": None}
    row.update(kw)
    return row


def routine_exercise(id=None, updated_at=T1, **kw):
    row = {"id": id or uid(), "routine_id": uid(), "exercise_id": uid(), "position": 0, "target_sets": 3,
           "target_reps": 8, "target_seconds": None, "rest_seconds": 90, "superset_group": None,
           "updated_at": updated_at, "deleted_at": None}
    row.update(kw)
    return row


def sync(client, changes=None, last=None, status=200):
    res = client.post("/api/sync", json={"last_synced_at": last, "changes": changes or {}})
    assert res.status_code == status, res.text
    return res.json()


def test_first_sync_null_returns_all_rows(client):
    ex = exercise()
    sync(client, {"exercises": [ex]})
    body = sync(client)
    assert [r["id"] for r in body["changes"]["exercises"]] == [ex["id"]]


def test_push_twice_is_idempotent(client):
    ex = exercise()
    sync(client, {"exercises": [ex]})
    sync(client, {"exercises": [ex]})
    assert len(sync(client)["changes"]["exercises"]) == 1


def test_older_updated_at_does_not_overwrite(client):
    id = uid()
    sync(client, {"exercises": [exercise(id, updated_at=T2, name="New")]})
    sync(client, {"exercises": [exercise(id, updated_at=T1, name="Old")]})
    assert sync(client)["changes"]["exercises"][0]["name"] == "New"


def test_newer_updated_at_overwrites(client):
    id = uid()
    sync(client, {"exercises": [exercise(id, updated_at=T1, name="Old")]})
    sync(client, {"exercises": [exercise(id, updated_at=T2, name="New")]})
    assert sync(client)["changes"]["exercises"][0]["name"] == "New"


def test_pushed_rows_not_echoed(client):
    other = exercise(name="Other device")
    first = sync(client, {"exercises": [other]})
    mine = exercise(name="Mine")
    body = sync(client, {"exercises": [mine]}, last=first["server_time"])
    assert body["changes"].get("exercises", []) == []


def test_pulls_only_rows_newer_than_last_sync(client):
    a = sync(client, {"exercises": [exercise(name="A")]})
    sync(client, {"exercises": [exercise(name="B")]})
    names = [r["name"] for r in sync(client, last=a["server_time"])["changes"]["exercises"]]
    assert names == ["B"]


def test_invalid_row_rejects_whole_batch(client):
    good = exercise()
    bad = exercise(kind="nope")
    sync(client, {"exercises": [good, bad]}, status=422)
    assert sync(client)["changes"].get("exercises", []) == []


def test_db_constraint_failure_rolls_back_batch(client):
    hid = uid()
    log = lambda: {"id": uid(), "habit_id": hid, "date": "2026-11-11", "done": True, "note": "",
                   "duration_minutes": None, "distance_m": None, "distance_unit": None,
                   "updated_at": T1, "deleted_at": None}
    ex = exercise()
    body = sync(client, {"exercises": [ex], "habit_logs": [log(), log()]}, status=400)
    assert "habit_logs" in body["detail"]
    assert sync(client)["changes"].get("exercises", []) == []


def test_unknown_table_is_422(client):
    sync(client, {"nope": []}, status=422)


def test_unknown_column_is_422(client):
    sync(client, {"exercises": [exercise(color="red")]}, status=422)


def test_set_log_before_session_accepted(client):
    s = set_log()
    sync(client, {"set_logs": [s]})
    assert sync(client)["changes"]["set_logs"][0]["id"] == s["id"]


def test_soft_deleted_row_returned(client):
    ex = exercise(deleted_at=T2, updated_at=T2)
    sync(client, {"exercises": [ex]})
    assert sync(client)["changes"]["exercises"][0]["deleted_at"] == T2


def test_weight_is_json_number(client):
    sync(client, {"set_logs": [set_log()]})
    w = sync(client)["changes"]["set_logs"][0]["weight_kg"]
    assert w == 12.5 and isinstance(w, float)


def test_booleans_come_back_as_booleans(client):
    sync(client, {"exercises": [exercise(has_photo=True)]})
    assert sync(client)["changes"]["exercises"][0]["has_photo"] is True


def test_timestamps_out_have_z(client):
    sync(client, {"exercises": [exercise(updated_at="2026-11-11T20:42:10.5+03:00")]})
    body = sync(client)
    assert body["server_time"].endswith("Z")
    row = body["changes"]["exercises"][0]
    assert row["updated_at"] == "2026-11-11T17:42:10.500Z"
    assert "server_updated_at" not in row


def test_clock_seeded_from_db(settings):
    with TestClient(create_app(settings)) as c:
        c.headers["Authorization"] = f"Bearer {settings.token_path.read_text().strip()}"
        first = sync(c, {"exercises": [exercise()]})["server_time"]
    # A PC clock set years back must still not hand out a server_time below what is stored.
    past = ServerClock(now=lambda: datetime(2020, 1, 1, tzinfo=timezone.utc))
    with TestClient(create_app(settings, clock=past)) as c:
        c.headers["Authorization"] = f"Bearer {settings.token_path.read_text().strip()}"
        assert sync(c)["server_time"] > first


def test_per_side_round_trips(client):
    ex = exercise(per_side=True)
    s = set_log(reps=None, duration_seconds=30, right_duration_seconds=28)
    sync(client, {"exercises": [ex], "set_logs": [s]})
    body = sync(client)["changes"]
    assert body["exercises"][0]["per_side"] is True
    assert body["set_logs"][0]["right_duration_seconds"] == 28


def test_old_client_without_new_fields_accepted(client):
    # A phone that hasn't loaded the new app version yet still sends the old row shape.
    sync(client, {"exercises": [exercise()], "set_logs": [set_log()]})
    body = sync(client)["changes"]
    assert body["exercises"][0]["per_side"] is False
    assert body["set_logs"][0]["right_duration_seconds"] is None
    assert body["exercises"][0]["main_muscles"] == ""
    assert body["exercises"][0]["helper_muscles"] == ""


def test_muscles_round_trip(client):
    sync(client, {"exercises": [exercise(main_muscles="lats", helper_muscles="biceps,forearms")]})
    row = sync(client)["changes"]["exercises"][0]
    assert (row["main_muscles"], row["helper_muscles"]) == ("lats", "biceps,forearms")


def test_routine_weight_round_trips(client):
    sync(client, {"routine_exercises": [routine_exercise(weight_kg=62.5)]})
    assert sync(client)["changes"]["routine_exercises"][0]["weight_kg"] == 62.5


@pytest.mark.parametrize("extra", [{}, {"weight_kg": None}])
def test_a_row_without_a_weight_keeps_the_saved_one(client, extra):
    first = routine_exercise(weight_kg=60)
    sync(client, {"routine_exercises": [first]})
    old_phone = {k: v for k, v in first.items() if k != "weight_kg"}
    sync(client, {"routine_exercises": [{**old_phone, "updated_at": T2, "target_reps": 12, **extra}]})
    row = sync(client)["changes"]["routine_exercises"][0]
    assert (row["target_reps"], row["weight_kg"]) == (12, 60)
