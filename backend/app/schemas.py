"""Request/response models for /api/sync. Mirrors frontend/src/db/types.ts one-to-one; keep them in step."""
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict

from .timefmt import iso_ms, parse_iso


def _normalize(value: str) -> str:
    # Stored as one canonical text form so SQLite's text comparison equals time comparison.
    return iso_ms(parse_iso(value))


Ts = Annotated[str, AfterValidator(_normalize)]


class _Row(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str
    updated_at: Ts
    deleted_at: Ts | None


class ExerciseRow(_Row):
    name: str
    kind: Literal["reps", "time"]
    notes: str
    has_photo: bool
    weight_kg: float | None
    # Defaults let a phone still on the previous app version keep syncing.
    per_side: bool = False
    main_muscles: str = ""
    helper_muscles: str = ""


class RoutineRow(_Row):
    name: str
    position: int


class RoutineExerciseRow(_Row):
    routine_id: str
    exercise_id: str
    position: int
    target_sets: int
    target_reps: int | None
    target_seconds: int | None
    rest_seconds: int
    superset_group: str | None
    weight_kg: float | None = None


class WorkoutSessionRow(_Row):
    routine_id: str | None
    started_at: Ts
    ended_at: Ts | None
    paused_seconds: int


class SetLogRow(_Row):
    session_id: str
    exercise_id: str
    routine_exercise_id: str | None
    set_number: int
    target_reps: int | None
    target_seconds: int | None
    reps: int | None
    duration_seconds: int | None
    rest_taken_seconds: int | None
    completed_at: Ts
    weight_kg: float | None
    right_duration_seconds: int | None = None


class HabitRow(_Row):
    name: str
    kind: Literal["check", "workout", "activity", "bad"]
    archived: bool
    position: int


class HabitLogRow(_Row):
    habit_id: str
    date: str
    done: bool
    note: str
    duration_minutes: int | None
    distance_m: int | None
    distance_unit: Literal["km", "m"] | None


class DailyLogRow(_Row):
    date: str
    sleep_minutes: int | None
    note: str


class SyncChanges(BaseModel):
    # extra="forbid" turns an unknown table name into a 422.
    model_config = ConfigDict(extra="forbid")
    exercises: list[ExerciseRow] | None = None
    routines: list[RoutineRow] | None = None
    routine_exercises: list[RoutineExerciseRow] | None = None
    workout_sessions: list[WorkoutSessionRow] | None = None
    set_logs: list[SetLogRow] | None = None
    habits: list[HabitRow] | None = None
    habit_logs: list[HabitLogRow] | None = None
    daily_logs: list[DailyLogRow] | None = None


class SyncRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    last_synced_at: Ts | None
    changes: SyncChanges


class SyncResponse(BaseModel):
    server_time: str
    changes: dict[str, list[dict]]
