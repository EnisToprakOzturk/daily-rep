import { describe, expect, it } from 'vitest';
import Dexie from 'dexie';
import { createDb } from './database';

const T = '2026-11-11T10:00:00.000Z';

// The exact v1 schema shipped before activity logging; an installed iPhone still has this on disk.
const V1_STORES = {
  exercises: 'id, _dirty',
  routines: 'id, _dirty',
  routine_exercises: 'id, _dirty, routine_id',
  workout_sessions: 'id, _dirty, started_at',
  set_logs: 'id, _dirty, session_id',
  habits: 'id, _dirty',
  habit_logs: 'id, _dirty, habit_id, date, [habit_id+date]',
  daily_logs: 'id, _dirty, date',
  photos: 'exercise_id, uploaded',
  meta: 'key',
};

describe('database', () => {
  it('v2 upgrade backfills activity defaults on existing habit_logs without dirtying them', async () => {
    const name = `test-upgrade-${crypto.randomUUID()}`;
    const v1 = new Dexie(name);
    v1.version(1).stores(V1_STORES);
    const old = { id: 'l1', habit_id: 'h', date: '2026-11-11', done: true, updated_at: T, deleted_at: null, _dirty: 0 };
    await v1.table('habit_logs').put(old);
    v1.close();

    const db = createDb(name);
    const row = await db.habit_logs.get('l1');
    expect(row).toEqual({ ...old, note: '', duration_minutes: null, distance_m: null, distance_unit: null });
    db.close();
  });

  it('v3 upgrade backfills paused_seconds 0 on existing workout_sessions without dirtying them', async () => {
    const name = `test-upgrade-${crypto.randomUUID()}`;
    const v1 = new Dexie(name);
    v1.version(1).stores(V1_STORES);
    const old = { id: 's1', routine_id: null, started_at: T, ended_at: T, updated_at: T, deleted_at: null, _dirty: 0 };
    await v1.table('workout_sessions').put(old);
    v1.close();

    const db = createDb(name);
    expect(await db.workout_sessions.get('s1')).toEqual({ ...old, paused_seconds: 0 });
    db.close();
  });

  it('v4 upgrade backfills weight_kg null on existing exercises and set_logs without dirtying them', async () => {
    const name = `test-upgrade-${crypto.randomUUID()}`;
    const v1 = new Dexie(name);
    v1.version(1).stores(V1_STORES);
    const ex = { id: 'e1', name: 'Dips', kind: 'reps', notes: '', has_photo: false, updated_at: T, deleted_at: null, _dirty: 0 };
    const set = { id: 'x1', session_id: 's1', exercise_id: 'e1', reps: 8, updated_at: T, deleted_at: null, _dirty: 0 };
    await v1.table('exercises').put(ex);
    await v1.table('set_logs').put(set);
    v1.close();

    const db = createDb(name);
    // Opening runs every later upgrade too, so the v5 fields appear alongside.
    expect(await db.exercises.get('e1')).toEqual({ ...ex, weight_kg: null, per_side: false });
    expect(await db.set_logs.get('x1')).toEqual({ ...set, weight_kg: null, right_duration_seconds: null });
    db.close();
  });

  it('v5 upgrade backfills per_side false and right_duration_seconds null without dirtying them', async () => {
    const name = `test-upgrade-${crypto.randomUUID()}`;
    const v1 = new Dexie(name);
    v1.version(1).stores(V1_STORES);
    const ex = { id: 'e1', name: 'Pistol squat', kind: 'reps', notes: '', has_photo: false, weight_kg: null, updated_at: T, deleted_at: null, _dirty: 0 };
    const set = { id: 'x1', session_id: 's1', exercise_id: 'e1', reps: 5, weight_kg: null, updated_at: T, deleted_at: null, _dirty: 0 };
    await v1.table('exercises').put(ex);
    await v1.table('set_logs').put(set);
    v1.close();

    const db = createDb(name);
    expect(await db.exercises.get('e1')).toEqual({ ...ex, per_side: false });
    expect(await db.set_logs.get('x1')).toEqual({ ...set, right_duration_seconds: null });
    db.close();
  });
});
