import { beforeEach, describe, expect, it } from 'vitest';
import { makeTestDb } from '../../../test/fixtures';
import { createSessionRepo } from './sessionRepo';
import { NotFoundError } from '../../lib/errors';

let db: ReturnType<typeof makeTestDb>;
let repo: ReturnType<typeof createSessionRepo>;
beforeEach(() => { db = makeTestDb(); repo = createSessionRepo(db); });

const set = (session_id: string, n: number) => ({
  session_id, exercise_id: 'e', routine_exercise_id: null, set_number: n, target_reps: 10,
  target_seconds: null, reps: 10, duration_seconds: null, rest_taken_seconds: null, weight_kg: null, right_duration_seconds: null, completed_at: '2026-11-11T10:00:00.000Z',
});

describe('sessionRepo', () => {
  it('create/end', async () => {
    const s = await repo.create(null, '2026-11-11T10:00:00.000Z');
    expect(s.ended_at).toBeNull();
    expect(s._dirty).toBe(1);
    const e = await repo.end(s.id, '2026-11-11T11:00:00.000Z');
    expect(e.ended_at).toBe('2026-11-11T11:00:00.000Z');
    await expect(repo.end('nope', 'x')).rejects.toBeInstanceOf(NotFoundError);
  });
  it('a new session has paused_seconds 0; end() stores the paused total', async () => {
    const s = await repo.create(null, '2026-11-11T10:00:00.000Z');
    expect(s.paused_seconds).toBe(0);
    const e = await repo.end(s.id, '2026-11-11T11:00:00.000Z', 120);
    expect(e.paused_seconds).toBe(120);
  });
  it('addSet/updateSet/setsFor ordered by set_number', async () => {
    const s = await repo.create('r1', '2026-11-11T10:00:00.000Z');
    await repo.addSet(set(s.id, 2));
    const a = await repo.addSet(set(s.id, 1));
    const u = await repo.updateSet(a.id, { reps: 8 });
    expect(u.reps).toBe(8);
    expect(u._dirty).toBe(1);
    expect((await repo.setsFor(s.id)).map((x) => x.set_number)).toEqual([1, 2]);
  });
  it('deleteSet soft-deletes one set; a missing one is a NotFoundError', async () => {
    const s = await repo.create('r1', '2026-11-11T10:00:00.000Z');
    const a = await repo.addSet(set(s.id, 1));
    await repo.addSet(set(s.id, 2));
    await repo.deleteSet(a.id);
    expect((await repo.setsFor(s.id)).map((x) => x.set_number)).toEqual([2]);
    await expect(repo.deleteSet(a.id)).rejects.toBeInstanceOf(NotFoundError);
  });
  it('setsFor returns sets in logged order, with set_number breaking ties', async () => {
    const s = await repo.create('r1', '2026-11-11T10:00:00.000Z');
    const at = (min: number) => `2026-11-11T10:${String(min).padStart(2, '0')}:00.000Z`;
    // Inserted out of order so the result cannot depend on insertion or id order.
    await repo.addSet({ ...set(s.id, 2), exercise_id: 'dips', completed_at: at(10) });
    await repo.addSet({ ...set(s.id, 1), exercise_id: 'pike', completed_at: at(5) });
    await repo.addSet({ ...set(s.id, 1), exercise_id: 'dips', completed_at: at(1) });
    await repo.addSet({ ...set(s.id, 2), exercise_id: 'pike', completed_at: at(12) });
    await repo.addSet({ ...set(s.id, 2), exercise_id: 'tie', completed_at: at(20) });
    await repo.addSet({ ...set(s.id, 1), exercise_id: 'tie', completed_at: at(20) });
    expect((await repo.setsFor(s.id)).map((x) => `${x.exercise_id}${x.set_number}`))
      .toEqual(['dips1', 'pike1', 'dips2', 'pike2', 'tie1', 'tie2']);
  });
  it('discard soft-deletes session and its sets', async () => {
    const s = await repo.create(null, '2026-11-11T10:00:00.000Z');
    const a = await repo.addSet(set(s.id, 1));
    await repo.discard(s.id);
    expect(await repo.list()).toEqual([]);
    expect(await repo.setsFor(s.id)).toEqual([]);
    expect((await db.set_logs.get(a.id))?.deleted_at).not.toBeNull();
  });
  it('list filters by started_at range, newest first', async () => {
    const a = await repo.create(null, '2026-11-09T10:00:00.000Z');
    const b = await repo.create(null, '2026-11-10T10:00:00.000Z');
    const c = await repo.create(null, '2026-11-11T10:00:00.000Z');
    expect((await repo.list()).map((x) => x.id)).toEqual([c.id, b.id, a.id]);
    expect((await repo.list('2026-11-10T00:00:00.000Z', '2026-11-10T23:59:59.999Z')).map((x) => x.id)).toEqual([b.id]);
  });
  it('lastRoutineSession skips quick workouts and deleted sessions', async () => {
    expect(await repo.lastRoutineSession()).toBeNull();
    const push = await repo.create('push', '2026-11-09T10:00:00.000Z');
    const pull = await repo.create('pull', '2026-11-10T10:00:00.000Z');
    await repo.create(null, '2026-11-11T10:00:00.000Z');
    expect((await repo.lastRoutineSession())?.id).toBe(pull.id);
    await repo.discard(pull.id);
    expect((await repo.lastRoutineSession())?.id).toBe(push.id);
  });
});
