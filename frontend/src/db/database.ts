import Dexie, { type Table } from 'dexie';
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
  }
}

export function createDb(name = 'daily-rep'): DailyRepDB {
  return new DailyRepDB(name);
}
