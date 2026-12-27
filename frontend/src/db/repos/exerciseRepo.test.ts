import { beforeEach, describe, expect, it } from 'vitest';
import { bareRow, makeTestDb } from '../../../test/fixtures';
import { createExerciseRepo } from './exerciseRepo';
import { createRoutineRepo } from './routineRepo';
import { NotFoundError } from '../../lib/errors';

let db: ReturnType<typeof makeTestDb>;
let repo: ReturnType<typeof createExerciseRepo>;
beforeEach(() => { db = makeTestDb(); repo = createExerciseRepo(db); });

const f = (name: string) => ({ name, kind: 'reps' as const, notes: '', has_photo: false });

describe('exerciseRepo', () => {
  it('create without weight_kg stores null', async () => {
    const e = await repo.create(f('Dips'));
    expect((await repo.get(e.id)).weight_kg).toBeNull();
  });
  it('create defaults per_side to false', async () => {
    const e = await repo.create(f('Dips'));
    expect((await repo.get(e.id)).per_side).toBe(false);
  });
  it('create with per_side true stores true', async () => {
    const e = await repo.create({ ...f('Pistol squat'), per_side: true });
    expect((await repo.get(e.id)).per_side).toBe(true);
  });
  it('create defaults muscles to empty', async () => {
    const e = await repo.create(f('Dips'));
    expect(await repo.get(e.id)).toMatchObject({ main_muscles: '', helper_muscles: '' });
  });
  it('create keeps given muscles', async () => {
    const e = await repo.create({ ...f('Pull-up'), main_muscles: 'lats', helper_muscles: 'biceps' });
    expect(await repo.get(e.id)).toMatchObject({ main_muscles: 'lats', helper_muscles: 'biceps' });
  });
  it('create with weight_kg 10 stores 10', async () => {
    const e = await repo.create({ ...f('Weighted pull-ups'), weight_kg: 10 });
    expect((await repo.get(e.id)).weight_kg).toBe(10);
  });
  it("list('pu') matches Pull-ups case-insensitively and skips soft-deleted", async () => {
    await repo.create(f('Pull-ups'));
    await repo.create(f('Squat'));
    const gone = await repo.create(f('PUSH-UPS'));
    await repo.remove(gone.id);
    const res = await repo.list('pu');
    expect(res.map((e) => e.name)).toEqual(['Pull-ups']);
  });
  it('listEver includes deleted exercises, with their muscles', async () => {
    const gone = await repo.create({ ...f('Old move'), main_muscles: 'chest' });
    await repo.remove(gone.id);
    expect((await repo.listEver()).find((e) => e.id === gone.id)).toMatchObject({ name: 'Old move', main_muscles: 'chest' });
  });
  it('create leaves dirty; update bumps and stays dirty', async () => {
    const e = await repo.create(f('A'));
    expect(e._dirty).toBe(1);
    await db.exercises.update(e.id, { _dirty: 0 });
    const u = await repo.update(e.id, { name: 'B' });
    expect(u.name).toBe('B');
    expect(u._dirty).toBe(1);
  });
  it('get throws NotFoundError for missing and soft-deleted', async () => {
    await expect(repo.get('nope')).rejects.toBeInstanceOf(NotFoundError);
    const e = await repo.create(f('A'));
    await repo.remove(e.id);
    await expect(repo.get(e.id)).rejects.toBeInstanceOf(NotFoundError);
    expect((await db.exercises.get(e.id))?.deleted_at).not.toBeNull();
  });
  it('photo lifecycle', async () => {
    const e = await repo.create(f('A'));
    expect(await repo.getPhoto(e.id)).toBeNull();
    await repo.setPhoto(e.id, new Blob(['x']));
    expect((await repo.get(e.id)).has_photo).toBe(true);
    expect((await db.photos.get(e.id))?.uploaded).toBe(0);
    expect(await repo.getPhoto(e.id)).not.toBeNull();
    await repo.removePhoto(e.id);
    expect((await repo.get(e.id)).has_photo).toBe(false);
    expect(await repo.getPhoto(e.id)).toBeNull();
    expect((await db.exercises.get(e.id))?._dirty).toBe(1);
  });
  it('setPhoto on missing exercise throws NotFoundError', async () => {
    await expect(repo.setPhoto('nope', new Blob(['x']))).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('exerciseRepo and routine weights', () => {
  // A move used in one routine, whose row has no weight of its own yet.
  async function used(name: string, weight_kg: number | null) {
    const routines = createRoutineRepo(db);
    const move = await repo.create({ ...f(name), weight_kg });
    const r = await routines.create(`${name} day`);
    const item = await routines.addItem(r.id, {
      exercise_id: move.id, target_sets: 3, target_reps: 10, target_seconds: null, rest_seconds: 60, superset_group: null,
    });
    await bareRow(db, item.id);
    return { id: move.id, row: async () => (await db.routine_exercises.get(item.id))! };
  }

  it('changing the starting weight leaves a row without a weight at what it showed', async () => {
    const bench = await used('Bench', 80);
    await repo.update(bench.id, { weight_kg: 85 });
    expect((await bench.row()).weight_kg).toBe(80);
  });
  it('a weight kept that way loses to an edit made on another phone', async () => {
    const bench = await used('Bench', 80);
    const before = Date.parse((await bench.row()).updated_at);
    await new Promise((r) => setTimeout(r, 5));
    await repo.update(bench.id, { weight_kg: 85 });
    expect(Date.parse((await bench.row()).updated_at)).toBe(before + 1);
  });
  it('making a bodyweight exercise weighted gives its rows the new weight', async () => {
    const pullUp = await used('Pull-up', null);
    await repo.update(pullUp.id, { weight_kg: 10 });
    expect((await pullUp.row()).weight_kg).toBe(10);
  });
  it('an update that leaves the weight alone writes no routine rows', async () => {
    const bench = await used('Bench', 80);
    await repo.update(bench.id, { notes: 'slow', weight_kg: 80 });
    expect((await bench.row())._dirty).toBe(0);
  });
  it('adoptStartingWeight replaces only a starting weight of 0, and moves no routine', async () => {
    const curl = await used('Curl', 0);
    await repo.adoptStartingWeight(curl.id, 12);
    expect((await repo.get(curl.id)).weight_kg).toBe(12);
    expect((await curl.row()).weight_kg).toBe(0);
    await repo.adoptStartingWeight(curl.id, 14);
    expect((await repo.get(curl.id)).weight_kg).toBe(12);
  });
  it('adoptStartingWeight leaves bodyweight and deleted moves alone', async () => {
    const pullUp = await used('Pull-up', null);
    await repo.adoptStartingWeight(pullUp.id, 14);
    expect((await repo.get(pullUp.id)).weight_kg).toBeNull();
    const gone = await used('Gone', 0);
    await repo.remove(gone.id);
    await repo.adoptStartingWeight(gone.id, 14);
    expect((await db.exercises.get(gone.id))!.weight_kg).toBe(0);
  });
});
