import { describe, it, expect, beforeEach } from 'vitest';
import { makeTestDb } from '../../../test/fixtures';
import { newRow } from '../../db/rows';
import type { DailyRepDB } from '../../db/database';
import type {
  DailyLog, Exercise, Habit, HabitLog, Routine, RoutineExercise, SetLog, WorkoutSession,
} from '../../db/types';
import { buildExportViews } from './views';

const DEL = '2026-11-20T00:00:00.000Z';
let db: DailyRepDB;

const ex = (name: string, extra: Partial<Exercise> = {}) =>
  newRow<Exercise>({ name, kind: 'reps', notes: '', has_photo: false, weight_kg: null, per_side: false, main_muscles: '', helper_muscles: '', ...extra });
const session = (started: string, ended: string | null, extra: Partial<WorkoutSession> = {}) =>
  newRow<WorkoutSession>({ routine_id: null, started_at: started, ended_at: ended, paused_seconds: 0, ...extra });
const set = (s: WorkoutSession, e: Exercise, n: number, extra: Partial<SetLog> = {}) =>
  newRow<SetLog>({
    session_id: s.id, exercise_id: e.id, routine_exercise_id: null, set_number: n, target_reps: 10, target_seconds: null,
    reps: 8, duration_seconds: null, rest_taken_seconds: 90, completed_at: s.started_at, weight_kg: null, right_duration_seconds: null, ...extra,
  });
const habit = (name: string, kind: Habit['kind'], extra: Partial<Habit> = {}) =>
  newRow<Habit>({ name, kind, archived: false, position: 0, ...extra });
const hlog = (h: Habit, date: string, extra: Partial<HabitLog> = {}) =>
  newRow<HabitLog>({ habit_id: h.id, date, done: true, note: '', duration_minutes: null, distance_m: null, distance_unit: null, ...extra });

beforeEach(() => { db = makeTestDb(); });

describe('buildExportViews', () => {
  it('excludes deleted rows and unfinished sessions', async () => {
    const e = ex('Pull-up');
    const done = session('2026-11-10T08:00:00.000Z', '2026-11-10T08:30:00.000Z');
    const open = session('2026-11-11T08:00:00.000Z', null);
    const gone = { ...session('2026-11-12T08:00:00.000Z', '2026-11-12T08:30:00.000Z'), deleted_at: DEL };
    await db.exercises.add(e);
    await db.workout_sessions.bulkAdd([done, open, gone]);
    await db.set_logs.bulkAdd([set(done, e, 1), { ...set(done, e, 2), deleted_at: DEL }, set(open, e, 1), set(gone, e, 1)]);
    const v = await buildExportViews(db);
    expect(v.workouts.map((w) => w.date)).toEqual(['2026-11-10']);
    expect(v.workouts[0].sets).toBe(1);
    expect(v.sets).toHaveLength(1);
  });

  it('carries the right side and per_side on sets', async () => {
    const e = ex('Side plank', { kind: 'time', per_side: true });
    const s = session('2026-11-10T08:00:00.000Z', '2026-11-10T08:30:00.000Z');
    await db.exercises.add(e);
    await db.workout_sessions.add(s);
    await db.set_logs.add(set(s, e, 1, { reps: null, target_reps: null, duration_seconds: 30, right_duration_seconds: 28 }));
    const [row] = (await buildExportViews(db)).sets;
    expect(row).toMatchObject({ duration_seconds: 30, right_duration_seconds: 28, per_side: true });
  });

  it('names quick workouts and routine workouts', async () => {
    const r = newRow<Routine>({ name: 'Pull Day', position: 0 });
    await db.routines.add(r);
    await db.workout_sessions.bulkAdd([
      session('2026-11-10T08:00:00.000Z', '2026-11-10T08:30:00.000Z'),
      session('2026-11-11T08:00:00.000Z', '2026-11-11T08:30:00.000Z', { routine_id: r.id }),
    ]);
    expect((await buildExportViews(db)).workouts.map((w) => w.routine)).toEqual(['Quick workout', 'Pull Day']);
  });

  it('marks swapped sets', async () => {
    const a = ex('Pull-up');
    const b = ex('Chin-up');
    const r = newRow<Routine>({ name: 'Pull Day', position: 0 });
    const item = newRow<RoutineExercise>({
      routine_id: r.id, exercise_id: a.id, position: 0, target_sets: 3, target_reps: 8, target_seconds: null,
      rest_seconds: 90, superset_group: null, weight_kg: null,
    });
    const s = session('2026-11-10T08:00:00.000Z', '2026-11-10T08:30:00.000Z', { routine_id: r.id });
    await db.exercises.bulkAdd([a, b]);
    await db.routines.add(r);
    await db.routine_exercises.add(item);
    await db.workout_sessions.add(s);
    await db.set_logs.bulkAdd([
      set(s, a, 1, { routine_exercise_id: item.id }),
      set(s, b, 2, { routine_exercise_id: item.id }),
    ]);
    const v = await buildExportViews(db);
    expect(v.sets.map((x) => [x.exercise, x.swapped])).toEqual([['Pull-up', false], ['Chin-up', true]]);
  });

  it('leaves the length empty when a workout was saved without one', async () => {
    await db.workout_sessions.add(session('2026-11-10T08:00:00.000Z', '2026-11-10T08:00:00.000Z'));
    expect((await buildExportViews(db)).workouts[0].duration_minutes).toBeNull();
  });

  it('subtracts paused time and gives local start time', async () => {
    await db.workout_sessions.add(session('2026-11-10T08:00:00.000Z', '2026-11-10T08:50:00.000Z', { paused_seconds: 600 }));
    const [w] = (await buildExportViews(db)).workouts;
    expect(w.duration_minutes).toBe(40);
    expect(w.start_time).toBe('11:00'); // Europe/Istanbul (UTC+3), pinned in vitest.config.ts
  });

  it('dates a 21:30Z session on the next local day', async () => {
    await db.workout_sessions.add(session('2026-11-11T21:30:00.000Z', '2026-11-11T22:00:00.000Z'));
    expect((await buildExportViews(db)).workouts[0].date).toBe('2026-11-12');
  });

  it('carries weight_kg on sets', async () => {
    const e = ex('Dip', { weight_kg: 10 });
    const s = session('2026-11-10T08:00:00.000Z', '2026-11-10T08:30:00.000Z');
    await db.exercises.add(e);
    await db.workout_sessions.add(s);
    await db.set_logs.add(set(s, e, 1, { weight_kg: 12.5 }));
    expect((await buildExportViews(db)).sets[0].weight_kg).toBe(12.5);
  });

  it('includes archived habits in habit days', async () => {
    const h = habit('Read', 'check', { archived: true });
    await db.habits.add(h);
    await db.habit_logs.add(hlog(h, '2026-11-10'));
    expect((await buildExportViews(db)).habits).toEqual([{ date: '2026-11-10', habit: 'Read', kind: 'check', done: true }]);
  });

  it('builds daily rows from daily logs, workout and activity logs', async () => {
    const w = habit('Workout', 'workout');
    const a = habit('Activity', 'activity');
    await db.habits.bulkAdd([w, a]);
    await db.habit_logs.bulkAdd([
      hlog(w, '2026-11-10'),
      hlog(a, '2026-11-10', { note: 'Run', duration_minutes: 30, distance_m: 5250, distance_unit: 'km' }),
      hlog(a, '2026-11-11', { note: '' }),
    ]);
    await db.daily_logs.add(newRow<DailyLog>({ date: '2026-11-09', sleep_minutes: 420, note: 'tired' }));
    const v = await buildExportViews(db);
    expect(v.daily).toEqual([
      { date: '2026-11-09', sleep_minutes: 420, note: 'tired', workout_done: false, activity: null,
        activity_minutes: null, activity_distance_m: null, activity_distance_unit: null },
      { date: '2026-11-10', sleep_minutes: null, note: '', workout_done: true, activity: 'Run',
        activity_minutes: 30, activity_distance_m: 5250, activity_distance_unit: 'km' },
      { date: '2026-11-11', sleep_minutes: null, note: '', workout_done: false, activity: 'Activity',
        activity_minutes: null, activity_distance_m: null, activity_distance_unit: null },
    ]);
    expect(v.activities).toEqual([
      { date: '2026-11-10', activity: 'Run', duration_minutes: 30, distance_m: 5250, distance_unit: 'km', distance_km: 5.25 },
      { date: '2026-11-11', activity: 'Activity', duration_minutes: null, distance_m: null, distance_unit: null, distance_km: null },
    ]);
  });
});
