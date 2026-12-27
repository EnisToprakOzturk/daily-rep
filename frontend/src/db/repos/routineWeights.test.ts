import { beforeEach, describe, expect, it } from 'vitest';
import { bareRow, makeTestDb } from '../../../test/fixtures';
import { createExerciseRepo } from './exerciseRepo';
import { createRoutineRepo } from './routineRepo';
import { fillWeights } from './routineWeights';

let db: ReturnType<typeof makeTestDb>;
let exercises: ReturnType<typeof createExerciseRepo>;
let routines: ReturnType<typeof createRoutineRepo>;
beforeEach(() => { db = makeTestDb(); exercises = createExerciseRepo(db); routines = createRoutineRepo(db); });

const move = (name: string, weight_kg: number | null) =>
  exercises.create({ name, kind: 'reps', notes: '', has_photo: false, weight_kg });
const target = { target_sets: 3, target_reps: 10, target_seconds: null, rest_seconds: 60, superset_group: null };

describe('fillWeights', () => {
  it('fills only rows without a weight, and marks them for sync', async () => {
    const bench = await move('Bench', 80);
    const pullUp = await move('Pull-up', null);
    const r = await routines.create('Push');
    const a = await routines.addItem(r.id, { ...target, exercise_id: bench.id });
    const b = await routines.addItem(r.id, { ...target, exercise_id: bench.id, weight_kg: 60 });
    const c = await routines.addItem(r.id, { ...target, exercise_id: pullUp.id });
    await bareRow(db, a.id);
    await bareRow(db, c.id);

    expect(await fillWeights(db)).toEqual([a.id]);
    expect(await db.routine_exercises.get(a.id)).toMatchObject({ weight_kg: 80, _dirty: 1 });
    expect((await db.routine_exercises.get(b.id))!.weight_kg).toBe(60);
    expect((await db.routine_exercises.get(c.id))!._dirty).toBe(0);
    expect(await fillWeights(db)).toEqual([]);
  });

  it('skips deleted rows and rows whose exercise is deleted or missing', async () => {
    const bench = await move('Bench', 80);
    const gone = await move('Gone', 40);
    const r = await routines.create('Push');
    const removed = await routines.addItem(r.id, { ...target, exercise_id: bench.id });
    const orphan = await routines.addItem(r.id, { ...target, exercise_id: gone.id });
    const missing = await routines.addItem(r.id, { ...target, exercise_id: 'nope' });
    await routines.removeItem(removed.id);
    await exercises.remove(gone.id);
    for (const row of [removed, orphan, missing]) await bareRow(db, row.id);
    expect(await fillWeights(db)).toEqual([]);
  });
});
