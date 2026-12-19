import Dexie, { type Table } from 'dexie';
import { EMPTY_ACTIVITY } from './rows';
import type {
  DailyLog, Exercise, Habit, HabitLog, Local, Routine, RoutineExercise, SetLog, WorkoutSession,
} from './types';

export interface PhotoRow { exercise_id: string; blob: Blob; uploaded: 0 | 1 }
export interface MetaRow { key: string; value: unknown }

export class DailyRepDB extends Dexie {
  exercises!: Table<Local<Exercise>, string>;
  routines!: Table<Local<Routine>, string>;
  routine_exercises!: Table<Local<RoutineExercise>, string>;
  workout_sessions!: Table<Local<WorkoutSession>, string>;
  set_logs!: Table<Local<SetLog>, string>;
  habits!: Table<Local<Habit>, string>;
  habit_logs!: Table<Local<HabitLog>, string>;
  daily_logs!: Table<Local<DailyLog>, string>;
  photos!: Table<PhotoRow, string>;
  meta!: Table<MetaRow, string>;

  constructor(name: string) {
    super(name);
    this.version(1).stores({
      exercises: 'id, _dirty',
      routines: 'id, _dirty',
      routine_exercises: 'id, _dirty, routine_id',
      workout_sessions: 'id, _dirty, started_at',
      set_logs: 'id, _dirty, session_id',
      habits: 'id, _dirty',
      habit_logs: 'id, _dirty, habit_id, date, [habit_id+date]',
      // date is not unique: soft-deleted rows may share a date with a live one.
      daily_logs: 'id, _dirty, date',
      photos: 'exercise_id, uploaded',
      meta: 'key',
    });
    // Indexes are unchanged; v2 only backfills the activity columns. Rows keep their updated_at and _dirty
    // because the backfilled values equal the server defaults, so nothing new needs to sync.
    this.version(2).stores({}).upgrade((tx) =>
      tx.table('habit_logs').toCollection().modify((row: Record<string, unknown>) => {
        for (const [key, value] of Object.entries(EMPTY_ACTIVITY)) if (!(key in row)) row[key] = value;
      }),
    );
    // Same idea as v2 for sessions: 0 equals the server default, so the backfill needs no sync.
    this.version(3).stores({}).upgrade((tx) =>
      tx.table('workout_sessions').toCollection().modify((row: Record<string, unknown>) => {
        if (!('paused_seconds' in row)) row.paused_seconds = 0;
      }),
    );
    // weight_kg null equals the server default (unweighted), so this backfill needs no sync either.
    this.version(4).stores({}).upgrade(async (tx) => {
      for (const table of ['exercises', 'set_logs']) {
        await tx.table(table).toCollection().modify((row: Record<string, unknown>) => {
          if (!('weight_kg' in row)) row.weight_kg = null;
        });
      }
    });
    // Same again for per-side support: false/null equal the server defaults, so nothing needs to sync.
    this.version(5).stores({}).upgrade(async (tx) => {
      await tx.table('exercises').toCollection().modify((row: Record<string, unknown>) => {
        if (!('per_side' in row)) row.per_side = false;
      });
      await tx.table('set_logs').toCollection().modify((row: Record<string, unknown>) => {
        if (!('right_duration_seconds' in row)) row.right_duration_seconds = null;
      });
    });
  }
}

export function createDb(name = 'daily-rep'): DailyRepDB {
  return new DailyRepDB(name);
}
