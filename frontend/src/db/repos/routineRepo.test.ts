import { beforeEach, describe, expect, it } from 'vitest';
import { makeTestDb } from '../../../test/fixtures';
import { createExerciseRepo } from './exerciseRepo';
import { createRoutineRepo } from './routineRepo';
import { NotFoundError, ValidationError } from '../../lib/errors';

let db: ReturnType<typeof makeTestDb>;
let repo: ReturnType<typeof createRoutineRepo>;
beforeEach(() => { db = makeTestDb(); repo = createRoutineRepo(db); });

const item = (exercise_id: string) => ({
  exercise_id, target_sets: 3, target_reps: 10, target_seconds: null, rest_seconds: 60, superset_group: null,
});

async function setup(n = 4) {
  const r = await repo.create('Push');
  const items = [];
  for (let i = 0; i < n; i++) items.push(await repo.addItem(r.id, item(`ex${i}`)));
  return { r, items };
}

describe('routineRepo', () => {
  it('create assigns increasing positions; list by position', async () => {
    const a = await repo.create('A');
    const b = await repo.create('B');
    expect(b.position).toBeGreaterThan(a.position);
    expect((await repo.list()).map((r) => r.name)).toEqual(['A', 'B']);
  });
  it('addItem appends position; get returns ordered items', async () => {
    const { r, items } = await setup(3);
    expect(items.map((i) => i.position)).toEqual([0, 1, 2]);
    expect((await repo.get(r.id)).items.map((i) => i.id)).toEqual(items.map((i) => i.id));
  });
  it('get throws NotFoundError', async () => {
    await expect(repo.get('x')).rejects.toBeInstanceOf(NotFoundError);
  });
  it('rename works and is dirty', async () => {
    const r = await repo.create('A');
    const u = await repo.rename(r.id, 'B');
    expect(u.name).toBe('B');
    expect(u._dirty).toBe(1);
  });
  it('remove soft-deletes routine and its items', async () => {
    const { r, items } = await setup(2);
    await repo.remove(r.id);
    expect(await repo.list()).toEqual([]);
    await expect(repo.get(r.id)).rejects.toBeInstanceOf(NotFoundError);
    for (const i of items) {
      const row = await db.routine_exercises.get(i.id);
      expect(row?.deleted_at).not.toBeNull();
      expect(row?._dirty).toBe(1);
    }
  });
  it('removeItem soft-deletes', async () => {
    const { r, items } = await setup(2);
    await repo.removeItem(items[0].id);
    expect((await repo.get(r.id)).items.map((i) => i.id)).toEqual([items[1].id]);
  });
  it('updateItem patches', async () => {
    const { items } = await setup(1);
    const u = await repo.updateItem(items[0].id, { target_reps: 12 });
    expect(u.target_reps).toBe(12);
  });
  it('reorder rewrites positions 0..n-1', async () => {
    const { r, items } = await setup(3);
    const order = [items[2].id, items[0].id, items[1].id];
    await repo.reorder(r.id, order);
    const got = (await repo.get(r.id)).items;
    expect(got.map((i) => i.id)).toEqual(order);
    expect(got.map((i) => i.position)).toEqual([0, 1, 2]);
  });
  it('groupSuperset sets same group and target_sets on adjacent items', async () => {
    const { r, items } = await setup(4);
    await repo.groupSuperset([items[1].id, items[2].id], 4);
    const got = (await repo.get(r.id)).items;
    expect(got[1].superset_group).not.toBeNull();
    expect(got[1].superset_group).toBe(got[2].superset_group);
    expect(got[1].target_sets).toBe(4);
    expect(got[2].target_sets).toBe(4);
    expect(got[0].superset_group).toBeNull();
    expect(got[2]._dirty).toBe(1);
  });
  it('groupSuperset rejects non-adjacent and fewer than 2', async () => {
    const { items } = await setup(4);
    await expect(repo.groupSuperset([items[0].id, items[2].id], 3)).rejects.toThrow(
      'Superset exercises must be adjacent');
    await expect(repo.groupSuperset([items[0].id, items[2].id], 3)).rejects.toBeInstanceOf(ValidationError);
    await expect(repo.groupSuperset([items[0].id], 3)).rejects.toBeInstanceOf(ValidationError);
  });
  it('groupSuperset ignores soft-deleted items between', async () => {
    const { items } = await setup(3);
    await repo.removeItem(items[1].id);
    await expect(repo.groupSuperset([items[0].id, items[2].id], 3)).resolves.toBeDefined();
  });
  it('ungroup clears superset_group', async () => {
    const { r, items } = await setup(3);
    const grouped = await repo.groupSuperset([items[0].id, items[1].id], 3);
    await repo.ungroup(grouped[0].superset_group!);
    expect((await repo.get(r.id)).items.every((i) => i.superset_group === null)).toBe(true);
  });
});

describe('reorderRoutines', () => {
  it('saves the new order', async () => {
    const own = createRoutineRepo(makeTestDb());
    const [a, b, c] = [await own.create('A'), await own.create('B'), await own.create('C')];
    await own.reorderRoutines([c.id, a.id, b.id]);
    expect((await own.list()).map((r) => r.name)).toEqual(['C', 'A', 'B']);
    expect((await own.list()).every((r) => r._dirty === 1)).toBe(true);
  });
});

describe('routineRepo weights', () => {
  it('addItem copies the exercise weight, and the same exercise twice keeps two weights', async () => {
    const bench = await createExerciseRepo(db).create({ name: 'Bench', kind: 'reps', notes: '', has_photo: false, weight_kg: 80 });
    const r = await repo.create('Push');
    await repo.addItem(r.id, item(bench.id));
    const second = await repo.addItem(r.id, item(bench.id));
    await repo.updateItem(second.id, { weight_kg: 50 });
    expect((await repo.get(r.id)).items.map((i) => i.weight_kg)).toEqual([80, 50]);
  });
});
