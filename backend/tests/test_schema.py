import pytest
import sqlalchemy
from sqlalchemy.exc import IntegrityError

from app.db import make_engine

ALL = {"exercises", "routines", "routine_exercises", "workout_sessions",
       "set_logs", "habits", "habit_logs", "daily_logs"}
T = "2026-11-11T17:42:10.000Z"


def test_migration_creates_all_tables(settings, client):
    insp = sqlalchemy.inspect(make_engine(settings.db_path))
    assert set(insp.get_table_names()) >= ALL
    cols = {c["name"] for c in insp.get_columns("set_logs")}
    assert {"weight_kg", "routine_exercise_id", "server_updated_at", "deleted_at"} <= cols
    assert "paused_seconds" in {c["name"] for c in insp.get_columns("workout_sessions")}
    assert {"note", "duration_minutes", "distance_m", "distance_unit"} <= {
        c["name"] for c in insp.get_columns("habit_logs")}


def test_wal_mode(settings, client):
    with make_engine(settings.db_path).connect() as c:
        assert c.exec_driver_sql("PRAGMA journal_mode").scalar() == "wal"


def _habit_log(i, habit="h1", date="2026-11-11", **kw):
    row = dict(id=i, habit_id=habit, date=date, done=1, note="", duration_minutes=None,
               distance_m=None, distance_unit=None, updated_at=T, deleted_at=None, server_updated_at=T)
    row.update(kw)
    return row


def _insert(settings, table, row):
    cols = ", ".join(row)
    params = ", ".join(f":{k}" for k in row)
    with make_engine(settings.db_path).begin() as c:
        c.execute(sqlalchemy.text(f"INSERT INTO {table} ({cols}) VALUES ({params})"), row)


def test_unique_habit_day(settings, client):
    _insert(settings, "habit_logs", _habit_log("a"))
    with pytest.raises(IntegrityError):
        _insert(settings, "habit_logs", _habit_log("b"))


def test_unique_daily_date(settings, client):
    row = dict(date="2026-11-11", sleep_minutes=None, note="", updated_at=T, deleted_at=None, server_updated_at=T)
    _insert(settings, "daily_logs", {"id": "a", **row})
    with pytest.raises(IntegrityError):
        _insert(settings, "daily_logs", {"id": "b", **row})


def test_bad_habit_kind_rejected(settings, client):
    with pytest.raises(IntegrityError):
        _insert(settings, "habits", dict(id="h", name="x", kind="nope", archived=0, position=0,
                                         updated_at=T, deleted_at=None, server_updated_at=T))


def test_distance_unit_needs_distance(settings, client):
    with pytest.raises(IntegrityError):
        _insert(settings, "habit_logs", _habit_log("a", distance_unit="km"))


def test_migration_adds_per_side_columns(settings, client):
    insp = sqlalchemy.inspect(make_engine(settings.db_path))
    assert "per_side" in {c["name"] for c in insp.get_columns("exercises")}
    assert "right_duration_seconds" in {c["name"] for c in insp.get_columns("set_logs")}
