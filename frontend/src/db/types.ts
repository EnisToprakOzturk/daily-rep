// Contract types: the FastAPI backend mirrors these one-to-one. Do not rename.
export type ISO = string;
export type LocalDate = string;
export interface SyncMeta { id: string; updated_at: ISO; deleted_at: ISO | null }
// weight_kg: on Exercise, null = bodyweight, otherwise the starting weight for new routines and quick workouts; on
// RoutineExercise, the weight in that routine (null = none saved yet: read it through effectiveWeight() in
// lib/weight.ts); on SetLog, the weight actually used for that set.
// per_side: done one side at a time; reps/seconds mean EACH side. right_duration_seconds: the right side of a
// per-side timed set (duration_seconds is then the left side); null for every other set.
// main_muscles / helper_muscles: muscle keys joined by commas ('quads,glutes'), '' = not set. Read them through
// musclesOf() in lib/muscles.ts: rows stored before these existed lack the fields.
export interface Exercise extends SyncMeta { name: string; kind: 'reps' | 'time'; notes: string; has_photo: boolean; weight_kg: number | null; per_side: boolean; main_muscles: string; helper_muscles: string }
export interface Routine extends SyncMeta { name: string; position: number }
export interface RoutineExercise extends SyncMeta { routine_id: string; exercise_id: string; position: number; target_sets: number; target_reps: number | null; target_seconds: number | null; rest_seconds: number; superset_group: string | null; weight_kg: number | null }
// paused_seconds: time the workout was paused; the workout's length is ended_at - started_at - paused_seconds.
export interface WorkoutSession extends SyncMeta { routine_id: string | null; started_at: ISO; ended_at: ISO | null; paused_seconds: number }
export interface SetLog extends SyncMeta { session_id: string; exercise_id: string; routine_exercise_id: string | null; set_number: number; target_reps: number | null; target_seconds: number | null; reps: number | null; duration_seconds: number | null; rest_taken_seconds: number | null; completed_at: ISO; weight_kg: number | null; right_duration_seconds: number | null }
export interface Habit extends SyncMeta { name: string; kind: 'check' | 'workout' | 'activity' | 'bad'; archived: boolean; position: number }
// note/duration/distance are only meaningful on logs of the 'activity' habit; every other log keeps the defaults.
export interface HabitLog extends SyncMeta {
  habit_id: string; date: LocalDate; done: boolean;
  note: string; duration_minutes: number | null; distance_m: number | null; distance_unit: 'km' | 'm' | null;
}
export type ActivityFields = Pick<HabitLog, 'note' | 'duration_minutes' | 'distance_m' | 'distance_unit'>;
export interface DailyLog extends SyncMeta { date: LocalDate; sleep_minutes: number | null; note: string }
export type TableName = 'exercises' | 'routines' | 'routine_exercises' | 'workout_sessions' | 'set_logs' | 'habits' | 'habit_logs' | 'daily_logs';
// _dirty is a number (not boolean) because IndexedDB cannot index booleans.
export type Local<T> = T & { _dirty: 0 | 1 };
