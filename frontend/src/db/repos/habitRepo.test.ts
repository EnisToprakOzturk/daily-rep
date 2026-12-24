import { beforeEach, describe, expect, it } from 'vitest';
import { makeTestDb } from '../../../test/fixtures';
import { createHabitRepo } from './habitRepo';
import { NotFoundError } from '../../lib/errors';
import { habitLogId } from '../ids';
import { newRow, softDelete } from '../rows';
import type { HabitLog } from '../types';
import { EMPTY_ACTIVITY } from '../rows';

let db: ReturnType<typeof makeTestDb>;
let repo: ReturnType<typeof createHabitRepo>;
beforeEach(() => { db = makeTestDb(); repo = createHabitRepo(db); });

describe('habitRepo', () => {
  it('ensureActivityHabit is idempotent and returns an archived one instead of creating a duplicate', async () => {
    const a = await repo.ensureActivityHabit();
    expect(a).toMatchObject({ name: 'Activity', kind: 'activity', archived: false });
    expect((await repo.ensureActivityHabit()).id).toBe(a.id);
    await repo.archive(a.id);
    expect((await repo.ensureActivityHabit()).id).toBe(a.id);
    expect((await db.habits.toArray()).filter((h) => h.kind === 'activity')).toHaveLength(1);
  });
  it('setDone revives a tombstoned log with empty activity fields, then applies the patch', async () => {
    const h = await repo.ensureActivityHabit();
    const row = await repo.setDone(h.id, '2026-11-11', true, { note: 'Swim', distance_m: 1500, distance_unit: 'm' });
    await db.habit_logs.put({ ...softDelete(row), _dirty: 0 });
    const revived = await repo.setDone(h.id, '2026-11-11', true, { duration_minutes: 30 });
    expect(revived).toMatchObject({ id: row.id, note: '', distance_m: null, distance_unit: null, duration_minutes: 30, deleted_at: null });
  });
  it('setDone on a live log keeps its activity fields unless patched', async () => {
    const h = await repo.ensureActivityHabit();
    await repo.setDone(h.id, '2026-11-11', true, { note: 'Run' });
    expect(await repo.setDone(h.id, '2026-11-11', true, { duration_minutes: 32 })).toMatchObject({ note: 'Run', duration_minutes: 32 });
  });
  it('getLog returns the live log or null', async () => {
    const h = await repo.create('Read');
    expect(await repo.getLog(h.id, '2026-11-11')).toBeNull();
    const row = await repo.setDone(h.id, '2026-11-11', true);
    expect((await repo.getLog(h.id, '2026-11-11'))?.id).toBe(row.id);
    await db.habit_logs.put({ ...softDelete(row), _dirty: 0 });
    expect(await repo.getLog(h.id, '2026-11-11')).toBeNull();
  });
  it('a new log row carries the empty activity fields', async () => {
    const h = await repo.create('Read');
    expect(await repo.setDone(h.id, '2026-11-11', true)).toMatchObject(EMPTY_ACTIVITY);
  });
  it('setDone false then true leaves exactly one row with done true', async () => {
    const h = await repo.create('Read');
    await repo.setDone(h.id, '2026-11-11', false);
    await repo.setDone(h.id, '2026-11-11', true);
    const rows = await db.habit_logs.where('[habit_id+date]').equals([h.id, '2026-11-11']).toArray();
    expect(rows).toHaveLength(1);
    expect(rows[0].done).toBe(true);
    expect(rows[0]._dirty).toBe(1);
  });
  it('setDone twice for the same habit and date gives one row with the deterministic id', async () => {
    const h = await repo.create('Read');
    const first = await repo.setDone(h.id, '2026-11-11', true);
    const second = await repo.setDone(h.id, '2026-11-11', false);
    expect(first.id).toBe(habitLogId(h.id, '2026-11-11'));
    expect(second.id).toBe(first.id);
    const rows = await db.habit_logs.toArray();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: habitLogId(h.id, '2026-11-11'), done: false, _dirty: 1 });
  });
  it('setDone after a soft delete revives the same id instead of adding a row', async () => {
    const h = await repo.create('Read');
    const row = await repo.setDone(h.id, '2026-11-11', true);
    await db.habit_logs.put({ ...softDelete(row), _dirty: 0 });
    const revived = await repo.setDone(h.id, '2026-11-11', true);
    expect(revived.id).toBe(row.id);
    const rows = await db.habit_logs.toArray();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: row.id, done: true, deleted_at: null, _dirty: 1 });
  });
  it('setDone reuses a legacy random-id row for the same habit and date', async () => {
    // Rows made before deterministic ids may already be on the server; a second row would break UNIQUE(habit_id, date).
    const h = await repo.create('Read');
    const legacy = { ...newRow<HabitLog>({ habit_id: h.id, date: '2026-11-11', done: false, ...EMPTY_ACTIVITY }), _dirty: 0 as const };
    await db.habit_logs.put(legacy);
    const row = await repo.setDone(h.id, '2026-11-11', true);
    expect(row.id).toBe(legacy.id);
    expect(await db.habit_logs.count()).toBe(1);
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

describe('habitRepo — bad habits', () => {
  it('create with kind bad makes a bad habit; the default is still check', async () => {
    expect((await repo.create('Smoking', 'bad')).kind).toBe('bad');
    expect((await repo.create('Read')).kind).toBe('check');
  });

  it('lastDoneOnOrBefore finds the latest done day, ignoring later, undone and deleted logs', async () => {
    const h = await repo.create('Smoking', 'bad');
    await repo.setDone(h.id, '2026-11-01', true);
    await repo.setDone(h.id, '2026-11-05', true);
    await repo.setDone(h.id, '2026-11-07', false);
    await repo.setDone(h.id, '2026-11-12', true);
    const deleted = await repo.setDone(h.id, '2026-11-06', true);
    await db.habit_logs.put(softDelete(deleted));
    expect(await repo.lastDoneOnOrBefore(h.id, '2026-11-10')).toBe('2026-11-05');
    expect(await repo.lastDoneOnOrBefore(h.id, '2026-11-12')).toBe('2026-11-12');
    expect(await repo.lastDoneOnOrBefore(h.id, '2026-10-31')).toBeNull();
  });
});

describe('reorder', () => {
  it('saves the new order, marks only moved rows for sync, and leaves archived habits alone', async () => {
    const repo = createHabitRepo(makeTestDb());
    const [a, b, c, d] = [await repo.create('A'), await repo.create('B'), await repo.create('C'), await repo.create('D')];
    await repo.archive(b.id);
    await repo.reorder([d.id, c.id]);
    const all = await repo.list({ includeArchived: true });
    expect(all.map((h) => h.name)).toEqual(['A', 'B', 'D', 'C']);
    expect(all[0].updated_at).toBe(a.updated_at);
  });
});
