import { describe, it, expect, beforeEach } from 'vitest';
import { makeTestDb } from '../../../test/fixtures';
import { newRow } from '../../db/rows';
import type { DailyRepDB } from '../../db/database';
import type { Exercise, Routine, RoutineExercise, SetLog, WorkoutSession } from '../../db/types';
import { MUSCLES } from '../../lib/muscles';
import { parseImport } from '../import/parse';
import { AI_INSTRUCTIONS, FORMAT, buildAiExport } from './aiExport';

const NOW = new Date('2026-12-19T12:00:00.000Z');
const DEL = '2026-12-01T00:00:00.000Z';
let db: DailyRepDB;

const ex = (name: string, extra: Partial<Exercise> = {}) =>
  newRow<Exercise>({ name, kind: 'reps', notes: '', has_photo: false, weight_kg: null, per_side: false, main_muscles: '', helper_muscles: '', ...extra });
const item = (r: Routine, e: Exercise, position: number, extra: Partial<RoutineExercise> = {}) =>
  newRow<RoutineExercise>({
    routine_id: r.id, exercise_id: e.id, position, target_sets: 3, target_reps: 8, target_seconds: null,
    rest_seconds: 90, superset_group: null, weight_kg: null, ...extra,
  });
const session = (started: string, extra: Partial<WorkoutSession> = {}) =>
  newRow<WorkoutSession>({
    routine_id: null, started_at: started, ended_at: new Date(Date.parse(started) + 30 * 60_000).toISOString(),
    paused_seconds: 0, ...extra,
  });
const set = (s: WorkoutSession, e: Exercise, n: number, extra: Partial<SetLog> = {}) =>
  newRow<SetLog>({
    session_id: s.id, exercise_id: e.id, routine_exercise_id: null, set_number: n, target_reps: 8, target_seconds: null,
    reps: 8, duration_seconds: null, rest_taken_seconds: 90, completed_at: s.started_at, weight_kg: null, right_duration_seconds: null, ...extra,
  });

function keysDeep(v: unknown, out: string[] = []): string[] {
  if (Array.isArray(v)) v.forEach((x) => keysDeep(x, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.push(k); keysDeep(x, out); }
  return out;
}

beforeEach(() => { db = makeTestDb(); });

describe('buildAiExport', () => {
  it('has format, tz, exported_at and instructions', async () => {
    const doc = await buildAiExport(db, NOW, 'Europe/Istanbul');
    expect(doc.format).toBe(FORMAT);
    expect(FORMAT).toBe('daily-rep/1');
    expect(doc.tz).toBe('Europe/Istanbul');
    expect(doc.exported_at).toBe('2026-12-19T12:00:00.000Z');
    expect(doc.instructions_for_ai).toBe(AI_INSTRUCTIONS);
    expect(AI_INSTRUCTIONS).toContain('"format":"daily-rep/1"');
  });

  it('exports per_side on exercises and right_seconds on history sets', async () => {
    const e = ex('Side plank', { kind: 'time', per_side: true });
    const s = session('2026-12-18T08:00:00.000Z');
    await db.exercises.add(e);
    await db.workout_sessions.add(s);
    await db.set_logs.add(set(s, e, 1, { reps: null, target_reps: null, duration_seconds: 30, right_duration_seconds: 28 }));
    const doc = await buildAiExport(db, NOW, 'Europe/Istanbul');
    expect(doc.exercises[0]).toMatchObject({ name: 'Side plank', per_side: true });
    expect(doc.history[0].sets[0]).toMatchObject({ seconds: 30, right_seconds: 28 });
    expect(AI_INSTRUCTIONS).toContain('"per_side": true');
  });

  it('uses names, not ids', async () => {
    const e = ex('Pull-up', { weight_kg: 20 });
    const r = newRow<Routine>({ name: 'Pull Day', position: 0 });
    const s = session('2026-12-18T08:00:00.000Z', { routine_id: r.id });
    await db.exercises.add(e);
    await db.routines.add(r);
    await db.routine_exercises.add(item(r, e, 0));
    await db.workout_sessions.add(s);
    await db.set_logs.add(set(s, e, 1, { weight_kg: 20 }));
    const doc = await buildAiExport(db, NOW, 'Europe/Istanbul');
    expect(keysDeep(doc).filter((k) => /id$/.test(k))).toEqual([]);
    expect(doc.exercises).toEqual([{ name: 'Pull-up', kind: 'reps', weight_kg: 20, per_side: false, main_muscles: [], helper_muscles: [], notes: '' }]);
    expect(doc.routines).toEqual([{ name: 'Pull Day', exercises: [
      { exercise: 'Pull-up', sets: 3, reps: 8, seconds: null, rest_seconds: 90, superset: null, weight_kg: 20 },
    ] }]);
    expect(doc.history).toEqual([{ date: '2026-12-18', routine: 'Pull Day', duration_minutes: 30, sets: [
      { exercise: 'Pull-up', set: 1, reps: 8, seconds: null, right_seconds: null, weight_kg: 20 },
    ] }]);
  });

  it("exports each routine's own weight, and none for bodyweight moves", async () => {
    const [bench, pullUp] = [ex('Bench', { weight_kg: 80 }), ex('Pull-up')];
    const r = newRow<Routine>({ name: 'Light day', position: 0 });
    await db.exercises.bulkAdd([bench, pullUp]);
    await db.routines.add(r);
    await db.routine_exercises.bulkAdd([item(r, bench, 0, { weight_kg: 60 }), item(r, pullUp, 1, { weight_kg: 10 })]);
    const doc = await buildAiExport(db, NOW, 'UTC');
    expect(doc.routines[0].exercises.map((x) => x.weight_kg)).toEqual([60, null]);
    expect(AI_INSTRUCTIONS).toContain('are bodyweight: never give them a weight');
  });

  it('exports muscles and tells the AI every muscle name the app knows', async () => {
    await db.exercises.add(ex('Pull-up', { main_muscles: 'lats', helper_muscles: 'biceps,forearms' }));
    const doc = await buildAiExport(db, NOW, 'UTC');
    expect(doc.exercises[0]).toMatchObject({ main_muscles: ['lats'], helper_muscles: ['biceps', 'forearms'] });
    for (const m of MUSCLES) expect(AI_INSTRUCTIONS).toContain(m.key);
  });

  it('gives the AI an example reply the importer reads without warnings', () => {
    const example = AI_INSTRUCTIONS.split('\n').find((line) => line.startsWith('{'))!;
    expect(parseImport(example)).toMatchObject({ ok: true, warnings: [] });
  });

  it('labels supersets A, B per routine in position order', async () => {
    const [a, b, c, d] = [ex('A1'), ex('A2'), ex('B1'), ex('B2')];
    const r = newRow<Routine>({ name: 'Push', position: 0 });
    await db.exercises.bulkAdd([a, b, c, d]);
    await db.routines.add(r);
    await db.routine_exercises.bulkAdd([
      item(r, c, 2, { superset_group: 'g2' }), item(r, d, 3, { superset_group: 'g2' }),
      item(r, a, 0, { superset_group: 'g1' }), item(r, b, 1, { superset_group: 'g1' }),
    ]);
    const doc = await buildAiExport(db, NOW, 'UTC');
    expect(doc.routines[0].exercises.map((x) => [x.exercise, x.superset])).toEqual([
      ['A1', 'A'], ['A2', 'A'], ['B1', 'B'], ['B2', 'B'],
    ]);
  });

  it('limits history to the last 56 days, oldest first', async () => {
    await db.workout_sessions.bulkAdd([
      session('2026-12-10T08:00:00.000Z'),
      session('2026-10-24T11:00:00.000Z'), // 56 days before NOW, inside
      session('2026-10-20T08:00:00.000Z'), // outside
    ]);
    const doc = await buildAiExport(db, NOW, 'UTC');
    expect(doc.history.map((h) => h.date)).toEqual(['2026-10-24', '2026-12-10']);
  });

  it('excludes deleted exercises, routines and unfinished workouts', async () => {
    const r = { ...newRow<Routine>({ name: 'Old', position: 0 }), deleted_at: DEL };
    await db.exercises.add({ ...ex('Gone'), deleted_at: DEL });
    await db.routines.add(r);
    await db.workout_sessions.add({ ...session('2026-12-18T08:00:00.000Z'), ended_at: null });
    const doc = await buildAiExport(db, NOW, 'UTC');
    expect(doc.exercises).toEqual([]);
    expect(doc.routines).toEqual([]);
    expect(doc.history).toEqual([]);
  });
});
