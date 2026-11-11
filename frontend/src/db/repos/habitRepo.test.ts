import { beforeEach, describe, expect, it } from 'vitest';
import { makeTestDb } from '../../../test/fixtures';
import { createHabitRepo } from './habitRepo';
import { NotFoundError } from '../../lib/errors';

let db: ReturnType<typeof makeTestDb>;
let repo: ReturnType<typeof createHabitRepo>;
beforeEach(() => { db = makeTestDb(); repo = createHabitRepo(db); });

describe('habitRepo', () => {
  it('setDone false then true leaves exactly one row with done true', async () => {
    const h = await repo.create('Read');
    await repo.setDone(h.id, '2026-11-11', false);
    await repo.setDone(h.id, '2026-11-11', true);
    const rows = await db.habit_logs.where('[habit_id+date]').equals([h.id, '2026-11-11']).toArray();
    expect(rows).toHaveLength(1);
    expect(rows[0].done).toBe(true);
    expect(rows[0]._dirty).toBe(1);
  });
  it('ensureWorkoutHabit is idempotent and returns a workout habit', async () => {
    const a = await repo.ensureWorkoutHabit();
    const b = await repo.ensureWorkoutHabit();
    expect(a.kind).toBe('workout');
    expect(b.id).toBe(a.id);
    expect((await db.habits.toArray()).filter((h) => h.kind === 'workout')).toHaveLength(1);
  });
  it('list orders by position and hides archived unless included', async () => {
    const a = await repo.create('A');
    const b = await repo.create('B');
    await repo.archive(a.id);
    expect((await repo.list({ includeArchived: false })).map((h) => h.id)).toEqual([b.id]);
    expect((await repo.list({ includeArchived: true })).map((h) => h.id)).toEqual([a.id, b.id]);
    expect((await db.habits.get(a.id))?._dirty).toBe(1);
  });
  it('rename and missing id', async () => {
    const h = await repo.create('A');
    expect((await repo.rename(h.id, 'B')).name).toBe('B');
    await expect(repo.rename('nope', 'x')).rejects.toBeInstanceOf(NotFoundError);
  });
  it('logsBetween is inclusive', async () => {
    const h = await repo.create('A');
    for (const d of ['2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12']) await repo.setDone(h.id, d, true);
    const logs = await repo.logsBetween('2026-11-10', '2026-11-11');
    expect(logs.map((l) => l.date).sort()).toEqual(['2026-11-10', '2026-11-11']);
  });
});
