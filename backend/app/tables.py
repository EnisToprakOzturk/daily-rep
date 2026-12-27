"""The 8 synced tables. Names and columns mirror frontend/src/db/types.ts one-to-one."""
from sqlalchemy import (Boolean, CheckConstraint, Column, Float, Index, Integer, MetaData, String, Table,
                        UniqueConstraint)

metadata = MetaData()


def _meta_columns():
    # id is client-generated; server_updated_at is server-only and never sent to the client.
    return [
        Column("id", String, primary_key=True),
        Column("updated_at", String, nullable=False),
        Column("deleted_at", String, nullable=True),
        Column("server_updated_at", String, nullable=False, index=True),
    ]


exercises = Table(
    "exercises", metadata, *_meta_columns(),
    Column("name", String, nullable=False),
    Column("kind", String, nullable=False),
    Column("notes", String, nullable=False, server_default=""),
    Column("has_photo", Boolean, nullable=False, server_default="0"),
    Column("weight_kg", Float, nullable=True),
    Column("per_side", Boolean, nullable=False, server_default="0"),
    # Muscle keys joined by commas ("quads,glutes"), "" = not set. The app owns the list of keys.
    Column("main_muscles", String, nullable=False, server_default=""),
    Column("helper_muscles", String, nullable=False, server_default=""),
    CheckConstraint("kind IN ('reps','time')", name="ck_exercises_kind"),
    CheckConstraint("weight_kg >= 0", name="ck_exercises_weight"),
)

routines = Table(
    "routines", metadata, *_meta_columns(),
    Column("name", String, nullable=False),
    Column("position", Integer, nullable=False),
)

routine_exercises = Table(
    "routine_exercises", metadata, *_meta_columns(),
    Column("routine_id", String, nullable=False),
    Column("exercise_id", String, nullable=False),
    Column("position", Integer, nullable=False),
    Column("target_sets", Integer, nullable=False),
    Column("target_reps", Integer, nullable=True),
    Column("target_seconds", Integer, nullable=True),
    Column("rest_seconds", Integer, nullable=False),
    Column("superset_group", String, nullable=True),
    # Null = none saved yet, so the exercise's own weight counts. No check constraint: SQLite can't add one without
    # rebuilding the table, and the phone checks the range.
    Column("weight_kg", Float, nullable=True),
)

workout_sessions = Table(
    "workout_sessions", metadata, *_meta_columns(),
    Column("routine_id", String, nullable=True),
    Column("started_at", String, nullable=False),
    Column("ended_at", String, nullable=True),
    Column("paused_seconds", Integer, nullable=False, server_default="0"),
    CheckConstraint("paused_seconds >= 0", name="ck_sessions_paused"),
)

set_logs = Table(
    "set_logs", metadata, *_meta_columns(),
    Column("session_id", String, nullable=False),
    Column("exercise_id", String, nullable=False),
    Column("routine_exercise_id", String, nullable=True),
    Column("set_number", Integer, nullable=False),
    Column("target_reps", Integer, nullable=True),
    Column("target_seconds", Integer, nullable=True),
    Column("reps", Integer, nullable=True),
    Column("duration_seconds", Integer, nullable=True),
    Column("rest_taken_seconds", Integer, nullable=True),
    Column("completed_at", String, nullable=False),
    Column("weight_kg", Float, nullable=True),
    # Right side of a per-side timed set; duration_seconds is then the left side.
    Column("right_duration_seconds", Integer, nullable=True),
    CheckConstraint("weight_kg >= 0", name="ck_set_logs_weight"),
)

habits = Table(
    "habits", metadata, *_meta_columns(),
    Column("name", String, nullable=False),
    Column("kind", String, nullable=False),
    Column("archived", Boolean, nullable=False, server_default="0"),
    Column("position", Integer, nullable=False),
    CheckConstraint("kind IN ('check','workout','activity','bad')", name="ck_habits_kind"),
)

habit_logs = Table(
    "habit_logs", metadata, *_meta_columns(),
    Column("habit_id", String, nullable=False),
    Column("date", String, nullable=False),
    Column("done", Boolean, nullable=False),
    Column("note", String, nullable=False, server_default=""),
    Column("duration_minutes", Integer, nullable=True),
    Column("distance_m", Integer, nullable=True),
    Column("distance_unit", String, nullable=True),
    UniqueConstraint("habit_id", "date", name="uq_habit_logs_habit_date"),
    CheckConstraint("distance_unit IN ('km','m')", name="ck_habit_logs_unit"),
    CheckConstraint("(distance_m IS NULL) = (distance_unit IS NULL)", name="ck_habit_logs_distance_pair"),
)

daily_logs = Table(
    "daily_logs", metadata, *_meta_columns(),
    Column("date", String, nullable=False),
    Column("sleep_minutes", Integer, nullable=True),
    Column("note", String, nullable=False, server_default=""),
    UniqueConstraint("date", name="uq_daily_logs_date"),
)

TABLES: dict[str, Table] = {t.name: t for t in (
    exercises, routines, routine_exercises, workout_sessions, set_logs, habits, habit_logs, daily_logs)}
