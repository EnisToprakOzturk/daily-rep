import sqlite3

import pytest
import sqlalchemy
from alembic import command
from alembic.config import Config
from sqlalchemy.exc import IntegrityError

from app.config import BACKEND_DIR
from app.db import make_engine, run_migrations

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


def test_migration_adds_muscle_columns(settings, client):
    cols = {c["name"] for c in sqlalchemy.inspect(make_engine(settings.db_path)).get_columns("exercises")}
    assert {"main_muscles", "helper_muscles"} <= cols


def _db_at(settings, revision):
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "migrations"))
    cfg.set_main_option("sqlalchemy.url", f"sqlite:///{settings.db_path.as_posix()}")
    settings.db_path.parent.mkdir(parents=True, exist_ok=True)
    command.upgrade(cfg, revision)
    _run(settings, "INSERT INTO exercises (id, name, kind, notes, has_photo, weight_kg, per_side, updated_at, server_updated_at)"
                   f" VALUES ('e1', 'Pull-up', 'reps', 'slow', 1, 12.5, 1, '{T}', '{T}')")


def _run(settings, sql):
    conn = sqlite3.connect(settings.db_path)
    conn.row_factory = sqlite3.Row
    try:
        rows = [dict(r) for r in conn.execute(sql).fetchall()]
        conn.commit()
        return rows
    finally:
        conn.close()


def test_muscle_migration_keeps_existing_rows(settings):
    _db_at(settings, "0002")
    before = _run(settings, "SELECT * FROM exercises")[0]
    run_migrations(settings.db_path)
    # server_updated_at unmoved: otherwise every phone would pull every exercise again.
    assert _run(settings, "SELECT * FROM exercises") == [{**before, "main_muscles": "", "helper_muscles": ""}]


def test_muscle_migration_finishes_after_being_cut_off_halfway(settings):
    # SQLite keeps the first ADD COLUMN if the PC loses power before the second.
    _db_at(settings, "0002")
    _run(settings, "ALTER TABLE exercises ADD COLUMN main_muscles VARCHAR NOT NULL DEFAULT ''")
    run_migrations(settings.db_path)
    row = _run(settings, "SELECT * FROM exercises")[0]
    assert (row["name"], row["main_muscles"], row["helper_muscles"]) == ("Pull-up", "", "")


def test_routine_weight_migration_keeps_rows_and_copies_nothing(settings):
    _db_at(settings, "0003")
    _run(settings, "INSERT INTO routine_exercises (id, routine_id, exercise_id, position, target_sets, target_reps,"
                   f" rest_seconds, updated_at, server_updated_at) VALUES ('i1', 'r1', 'e1', 0, 3, 8, 90, '{T}', '{T}')")
    before = _run(settings, "SELECT * FROM routine_exercises")[0]
    run_migrations(settings.db_path)
    # Null, not 12.5: the phone fills it in, so an edit made on an old phone is not lost.
    assert _run(settings, "SELECT * FROM routine_exercises") == [{**before, "weight_kg": None}]


def test_routine_weight_migration_runs_again_after_a_power_cut(settings):
    _db_at(settings, "0003")
    _run(settings, "ALTER TABLE routine_exercises ADD COLUMN weight_kg FLOAT")
    run_migrations(settings.db_path)
    assert _run(settings, "SELECT version_num FROM alembic_version")[0]["version_num"] == "0004"
