import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Blob as NodeBlob } from 'node:buffer';
import { http, HttpResponse } from 'msw';
import { API, fakeSyncServer, server, setupMswServer } from '../../../test/msw';
import { makeTestDb } from '../../../test/fixtures';
import type { DailyRepDB } from '../../db/database';
import { createMetaRepo } from '../../db/repos/metaRepo';
import { createHabitRepo } from '../../db/repos/habitRepo';
import { createDailyLogRepo } from '../../db/repos/dailyLogRepo';
import { habitLogId } from '../../db/ids';
import type { Exercise, Local, SetLog, TableName } from '../../db/types';
import { SyncError } from '../../lib/errors';
import { createApiClient } from './apiClient';
import { createSyncService } from './syncService';
import { TABLES, type SyncRequest, type SyncResponse, type SyncStatus } from './types';

setupMswServer();

const T1 = '2026-11-11T10:00:00.000Z';
const T2 = '2026-11-11T11:00:00.000Z';
const T3 = '2026-11-11T12:00:00.000Z';
const SERVER_TIME = '2026-11-11T19:00:00.123Z';
const NOW = Date.parse('2026-11-11T19:00:00.000Z');

// WHY Node's Blob: fake-indexeddb clones with Node's structuredClone, which turns jsdom's Blob into {}.
// Real browsers store any Blob; this only makes the test double faithful.
const photo = (text: string): Blob => new NodeBlob([text], { type: 'image/jpeg' }) as unknown as Blob;

const base = (id: string, updated_at: string, dirty: 0 | 1) => ({ id, updated_at, deleted_at: null, _dirty: dirty });

// One minimal valid row per table so "all 8 tables" is genuinely exercised.
function rowFor(table: TableName, id: string, updated_at: string, dirty: 0 | 1): Record<string, unknown> {
  const b = base(id, updated_at, dirty);
  switch (table) {
    case 'exercises': return { ...b, name: `Ex ${id}`, kind: 'reps', notes: '', has_photo: false, weight_kg: null, per_side: false };
    case 'routines': return { ...b, name: 'R', position: 0 };
    case 'routine_exercises': return { ...b, routine_id: 'r', exercise_id: 'e', position: 0, target_sets: 3, target_reps: 10, target_seconds: null, rest_seconds: 90, superset_group: null };
    case 'workout_sessions': return { ...b, routine_id: null, started_at: T1, ended_at: null, paused_seconds: 0 };
    case 'set_logs': return { ...b, session_id: 's', exercise_id: 'e', routine_exercise_id: null, set_number: 1, target_reps: 10, target_seconds: null, reps: 8, duration_seconds: null, rest_taken_seconds: null, completed_at: T1, weight_kg: null, right_duration_seconds: null };
    case 'habits': return { ...b, name: 'H', kind: 'check', archived: false, position: 0 };
    case 'habit_logs': return { ...b, habit_id: 'h', date: '2026-11-11', done: true, note: '', duration_minutes: null, distance_m: null, distance_unit: null };
    case 'daily_logs': return { ...b, date: '2026-11-11', sleep_minutes: 420, note: '' };
  }
}

function withoutDirty(row: Record<string, unknown>): Record<string, unknown> {
  const copy = { ...row };
  delete copy._dirty;
  return copy;
}

const exercise = (id: string, updated_at: string, dirty: 0 | 1, has_photo: boolean): Local<Exercise> =>
  ({ ...rowFor('exercises', id, updated_at, dirty), has_photo }) as Local<Exercise>;

async function put(db: DailyRepDB, table: TableName, row: Record<string, unknown>): Promise<void> {
  await (db[table] as unknown as { put(r: unknown): Promise<unknown> }).put(row);
}

async function get(db: DailyRepDB, table: TableName, id: string): Promise<Record<string, unknown> | undefined> {
  return (await db[table].get(id)) as unknown as Record<string, unknown> | undefined;
}

const syncOk = (changes: SyncResponse['changes'] = {}, seen?: SyncRequest[]) =>
  http.post(`${API}/sync`, async ({ request }) => {
    seen?.push((await request.json()) as SyncRequest);
    return HttpResponse.json({ server_time: SERVER_TIME, changes } satisfies SyncResponse);
  });

let db: DailyRepDB;
let meta: ReturnType<typeof createMetaRepo>;
const make = (timeoutMs?: number) => createSyncService({ db, api: createApiClient(API, undefined, timeoutMs), meta, clock: () => NOW });

beforeEach(() => {
  db = makeTestDb();
  meta = createMetaRepo(db);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('syncService: push/pull', () => {
  it('pushes only dirty rows from all 8 tables (without _dirty), then marks them clean and stores server_time', async () => {
    for (const t of TABLES) {
      await put(db, t, rowFor(t, `${t}-dirty`, T1, 1));
      await put(db, t, rowFor(t, `${t}-clean`, T1, 0));
    }
    await meta.set('last_synced_at', T1);
    const seen: SyncRequest[] = [];
    server.use(syncOk({}, seen));

    const res = await make().syncNow();

    expect(res).toMatchObject({ pushed: 8, pulled: 0 });
    expect(seen[0].last_synced_at).toBe(T1);
    for (const t of TABLES) {
      const sent = seen[0].changes[t]!;
      expect(sent.map((r) => r.id)).toEqual([`${t}-dirty`]);
      expect(sent[0]).not.toHaveProperty('_dirty');
      expect((await get(db, t, `${t}-dirty`))?._dirty).toBe(0);
    }
    expect(await meta.get('last_synced_at', null)).toBe(SERVER_TIME);
  });

  it('a pulled habit_log missing activity fields is stored with the defaults', async () => {
    // A row from an older server (or written before the columns existed) must still push back cleanly later.
    const legacy = withoutDirty(rowFor('habit_logs', 'l1', T1, 0));
    for (const k of ['note', 'duration_minutes', 'distance_m', 'distance_unit']) delete legacy[k];
    server.use(syncOk({ habit_logs: [legacy] as never }));
    await make().syncNow();
    expect(await get(db, 'habit_logs', 'l1')).toMatchObject({ note: '', duration_minutes: null, distance_m: null, distance_unit: null });
  });

  it('a pulled workout_session missing paused_seconds is stored with 0', async () => {
    const legacy = withoutDirty(rowFor('workout_sessions', 's1', T1, 0));
    delete legacy.paused_seconds;
    server.use(syncOk({ workout_sessions: [legacy] as never }));
    await make().syncNow();
    expect(await get(db, 'workout_sessions', 's1')).toMatchObject({ paused_seconds: 0 });
  });

  it('a dirty local workout_session missing paused_seconds is pushed with 0', async () => {
    const legacy = rowFor('workout_sessions', 's1', T1, 1);
    delete legacy.paused_seconds;
    await put(db, 'workout_sessions', legacy);
    const seen: SyncRequest[] = [];
    server.use(syncOk({}, seen));
    await make().syncNow();
    expect(seen[0].changes.workout_sessions![0]).toMatchObject({ paused_seconds: 0 });
  });

  it('fillDefaults adds per_side and right_duration_seconds to pulled rows', async () => {
    const ex = withoutDirty(rowFor('exercises', 'e1', T1, 0));
    delete ex.per_side;
    delete ex.weight_kg;
    const set = withoutDirty(rowFor('set_logs', 'x1', T1, 0));
    delete set.right_duration_seconds;
    server.use(syncOk({ exercises: [ex] as never, set_logs: [set] as never }));
    await make().syncNow();
    expect(await get(db, 'exercises', 'e1')).toMatchObject({ per_side: false, weight_kg: null });
    expect(await get(db, 'set_logs', 'x1')).toMatchObject({ right_duration_seconds: null });
  });

  it('fillDefaults adds per_side and right_duration_seconds to pushed rows', async () => {
    const ex = rowFor('exercises', 'e1', T1, 1);
    delete ex.per_side;
    const set = rowFor('set_logs', 'x1', T1, 1);
    delete set.right_duration_seconds;
    await put(db, 'exercises', ex);
    await put(db, 'set_logs', set);
    const seen: SyncRequest[] = [];
    server.use(syncOk({}, seen));
    await make().syncNow();
    expect(seen[0].changes.exercises![0]).toMatchObject({ per_side: false });
    expect(seen[0].changes.set_logs![0]).toMatchObject({ right_duration_seconds: null });
  });

  it('fillDefaults adds empty muscles to pulled rows', async () => {
    const ex = withoutDirty(rowFor('exercises', 'e1', T1, 0));
    delete ex.main_muscles;
    delete ex.helper_muscles;
    server.use(syncOk({ exercises: [ex] as never }));
    await make().syncNow();
    expect(await get(db, 'exercises', 'e1')).toMatchObject({ main_muscles: '', helper_muscles: '' });
  });

  it('fillDefaults adds empty muscles to pushed rows', async () => {
    const ex = rowFor('exercises', 'e1', T1, 1);
    delete ex.main_muscles;
    delete ex.helper_muscles;
    await put(db, 'exercises', ex);
    const seen: SyncRequest[] = [];
    server.use(syncOk({}, seen));
    await make().syncNow();
    expect(seen[0].changes.exercises![0]).toMatchObject({ main_muscles: '', helper_muscles: '' });
  });

  it('first sync sends last_synced_at null and inserts pulled rows clean', async () => {
    const seen: SyncRequest[] = [];
    server.use(syncOk({
      habits: [withoutDirty(rowFor('habits', 'h1', T1, 0))] as never,
      set_logs: [{ ...rowFor('set_logs', 's1', T2, 0), _dirty: undefined }] as unknown as SetLog[],
    }, seen));

    const res = await make().syncNow();

    expect(seen[0].last_synced_at).toBeNull();
    expect(res).toMatchObject({ pushed: 0, pulled: 2 });
    expect((await get(db, 'habits', 'h1'))?._dirty).toBe(0);
    expect((await get(db, 'set_logs', 's1'))?._dirty).toBe(0);
  });

  it('keeps dirty rows when the server errors: SyncError 500, last_synced_at unchanged', async () => {
    await put(db, 'set_logs', rowFor('set_logs', 's1', T1, 1));
    await meta.set('last_synced_at', T1);
    server.use(http.post(`${API}/sync`, () => HttpResponse.json({ detail: 'db down' }, { status: 500 })));

    const err = await make().syncNow().catch((e: unknown) => e);

    expect(err).toBeInstanceOf(SyncError);
    expect(err).toMatchObject({ status: 500, message: 'db down' });
    expect((await get(db, 'set_logs', 's1'))?._dirty).toBe(1);
    expect(await meta.get('last_synced_at', null)).toBe(T1);
  });

  it('keeps dirty rows on a network error', async () => {
    await put(db, 'set_logs', rowFor('set_logs', 's1', T1, 1));
    server.use(http.post(`${API}/sync`, () => HttpResponse.error()));

    const err = await make().syncNow().catch((e: unknown) => e);

    expect(err).toMatchObject({ status: null, message: 'Server unreachable' });
    expect((await get(db, 'set_logs', 's1'))?._dirty).toBe(1);
    expect(await meta.get('last_synced_at', null)).toBeNull();
  });

  it('a row edited between collect and response stays dirty', async () => {
    await put(db, 'set_logs', rowFor('set_logs', 's1', T1, 1));
    server.use(http.post(`${API}/sync`, async () => {
      // Simulates the user logging an edit while the request is in flight.
      await put(db, 'set_logs', { ...rowFor('set_logs', 's1', T2, 1), reps: 12 });
      return HttpResponse.json({ server_time: SERVER_TIME, changes: {} });
    }));

    await make().syncNow();

    const row = await get(db, 'set_logs', 's1');
    expect(row).toMatchObject({ _dirty: 1, reps: 12, updated_at: T2 });
  });

  it('does not overwrite a newer dirty local row (incl. ties); a newer server row replaces it', async () => {
    await put(db, 'habits', { ...rowFor('habits', 'h1', T2, 1), name: 'local' });
    await put(db, 'habits', { ...rowFor('habits', 'h2', T2, 1), name: 'local-tie' });
    // The pull rule must see the local rows as dirty even though they are pushed in the same request.
    server.use(http.post(`${API}/sync`, async ({ request }) => {
      const body = (await request.json()) as SyncRequest;
      expect(body.changes.habits).toHaveLength(2);
      return HttpResponse.json({
        server_time: SERVER_TIME,
        changes: { habits: [
          { ...rowFor('habits', 'h1', T1, 0), name: 'server-old' },
          { ...rowFor('habits', 'h2', T2, 0), name: 'server-tie' },
        ] },
      });
    }));
    await make().syncNow();
    expect((await get(db, 'habits', 'h1'))?.name).toBe('local');
    expect((await get(db, 'habits', 'h2'))?.name).toBe('local-tie');

    await put(db, 'habits', { ...rowFor('habits', 'h1', T2, 1), name: 'local' });
    server.use(http.post(`${API}/sync`, () => HttpResponse.json({
      server_time: SERVER_TIME,
      changes: { habits: [{ ...rowFor('habits', 'h1', T3, 0), name: 'server-new' }] },
    })));
    await make().syncNow();
    expect(await get(db, 'habits', 'h1')).toMatchObject({ name: 'server-new', _dirty: 0, updated_at: T3 });
  });

  it('a pulled row overwrites a clean local row', async () => {
    await put(db, 'habits', { ...rowFor('habits', 'h1', T3, 0), name: 'local-clean' });
    server.use(syncOk({ habits: [{ ...rowFor('habits', 'h1', T1, 0), name: 'server' }] as never }));
    await make().syncNow();
    expect((await get(db, 'habits', 'h1'))?.name).toBe('server');
  });

  it('stores pulled soft-deleted rows with deleted_at', async () => {
    server.use(syncOk({ routines: [{ ...rowFor('routines', 'r1', T2, 0), deleted_at: T2 }] as never }));
    await make().syncNow();
    expect(await get(db, 'routines', 'r1')).toMatchObject({ deleted_at: T2, _dirty: 0 });
  });

  it('ignores unknown tables in the response', async () => {
    server.use(syncOk({ bogus: [{ id: 'x', updated_at: T1, deleted_at: null }] } as never));
    const res = await make().syncNow();
    expect(res.pulled).toBe(0);
  });
});

describe('syncService: duplicate Workout habit after a reinstall', () => {
  const log = (id: string, habit_id: string, date: string, done: boolean) =>
    ({ id, habit_id, date, done, updated_at: T1, deleted_at: null });

  it('folds a fresh local Workout habit into the pulled one, keeping every tick, and pushes the merge', async () => {
    const habits = createHabitRepo(db);
    // Boot on a fresh install creates a local Workout habit and today's tick before the first sync.
    const local = await habits.ensureWorkoutHabit();
    const localSameDay = await habits.setDone(local.id, '2026-11-10', true);
    const localOnly = await habits.setDone(local.id, '2026-11-11', true);
    // Lowest id wins the merge; an all-zero UUID sorts below any random local UUID.
    const serverHabit = { id: '00000000-0000-4000-8000-000000000000', name: 'Workout', kind: 'workout', archived: false, position: 0, updated_at: T1, deleted_at: null };
    const seen: SyncRequest[] = [];
    server.use(syncOk({
      habits: [serverHabit],
      habit_logs: [log('srv-09', serverHabit.id, '2026-11-09', true), log('srv-10', serverHabit.id, '2026-11-10', false)],
    }, seen));

    await make().syncNow();

    const live = await habits.list({ includeArchived: true });
    expect(live.filter((h) => h.kind === 'workout').map((h) => h.id)).toEqual([serverHabit.id]);
    const tomb = await get(db, 'habits', local.id);
    expect(tomb?.deleted_at).not.toBeNull();
    expect(tomb?._dirty).toBe(1);

    const ticks = await habits.logsBetween('2026-11-01', '2026-11-30');
    expect(ticks.map((l) => [l.habit_id, l.date, l.done]).sort()).toEqual([
      [serverHabit.id, '2026-11-09', true],
      [serverHabit.id, '2026-11-10', true],
      [serverHabit.id, '2026-11-11', true],
    ]);
    // The canonical habit already had a log for the 10th, so the local one is tombstoned instead of re-pointed.
    expect((await get(db, 'habit_logs', 'srv-10'))?._dirty).toBe(1);
    expect((await get(db, 'habit_logs', localSameDay.id))).toMatchObject({ _dirty: 1, deleted_at: expect.any(String) });
    // A log is never re-pointed: its id is derived from its habit, so the kept habit gets its own row.
    const movedId = habitLogId(serverHabit.id, '2026-11-11');
    expect((await get(db, 'habit_logs', localOnly.id))).toMatchObject({ _dirty: 1, habit_id: local.id, deleted_at: expect.any(String) });
    expect((await get(db, 'habit_logs', movedId))).toMatchObject({ _dirty: 1, habit_id: serverHabit.id, done: true, deleted_at: null });

    // The merge reaches the server on the next sync.
    server.use(syncOk({}, seen));
    await make().syncNow();
    const pushed = seen[1].changes;
    expect(pushed.habits?.map((h) => [h.id, h.deleted_at !== null])).toEqual([[local.id, true]]);
    expect(pushed.habit_logs?.map((l) => l.id).sort()).toEqual([movedId, localOnly.id, localSameDay.id, 'srv-10'].sort());
  });

  it('leaves a single Workout habit alone', async () => {
    const habits = createHabitRepo(db);
    const local = await habits.ensureWorkoutHabit();
    server.use(syncOk({}));
    await make().syncNow();
    expect(await get(db, 'habits', local.id)).toMatchObject({ deleted_at: null, _dirty: 0 });
  });
});

describe('syncService: Workout habit reconcile converges across devices', () => {
  const workout = (id: string, dirty: 0 | 1, deleted_at: string | null = null) =>
    ({ id, name: 'Workout', kind: 'workout', archived: false, position: 0, updated_at: T1, deleted_at, _dirty: dirty });
  const hlog = (id: string, habit_id: string, date: string, done: boolean, dirty: 0 | 1) =>
    ({ id, habit_id, date, done, updated_at: T1, deleted_at: null, _dirty: dirty });

  const device = () => {
    const devDb = makeTestDb();
    return { db: devDb, sync: createSyncService({ db: devDb, api: createApiClient(API), meta: createMetaRepo(devDb), clock: () => NOW }) };
  };

  async function liveWorkouts(d: DailyRepDB): Promise<string[]> {
    return (await d.habits.toArray()).filter((h) => h.kind === 'workout' && h.deleted_at === null).map((h) => h.id);
  }
  async function liveTicks(d: DailyRepDB): Promise<string[][]> {
    return (await d.habit_logs.toArray()).filter((l) => l.deleted_at === null).map((l) => [l.habit_id, l.date]).sort();
  }

  it('two devices pick the same habit, so exactly one live Workout habit keeps every tick', async () => {
    // O is the original habit. D comes from a reinstall and sorts first by id ('a-' < 'b-').
    const O = 'b-original';
    const D = 'a-reinstall';
    const srv = fakeSyncServer();
    srv.seed('habits', workout(O, 0));
    srv.seed('habit_logs', hlog('o-09', O, '2026-11-09', true, 0));
    server.use(srv.handler);

    const a = device();
    const b = device();
    // B synced before the reinstall.
    await b.sync.syncNow();
    expect(await liveWorkouts(b.db)).toEqual([O]);

    // Reinstalled A: a fresh local Workout habit with an offline tick, pushed and merged with O in one sync.
    await put(a.db, 'habits', workout(D, 1));
    await put(a.db, 'habit_logs', hlog('d-11', D, '2026-11-11', true, 1));
    await a.sync.syncNow();
    // A sees O clean and D dirty. Local dirtiness must not decide, so A keeps D.
    expect(await liveWorkouts(a.db)).toEqual([D]);

    // B syncs before A pushes its merge: both rows are clean for B, and B must make the same choice.
    await b.sync.syncNow();
    expect(await liveWorkouts(b.db)).toEqual([D]);

    for (let i = 0; i < 2; i += 1) {
      await a.sync.syncNow();
      await b.sync.syncNow();
    }

    expect(srv.rejected).toEqual([]);
    expect(srv.live('habits').map((h) => h.id)).toEqual([D]);
    expect(srv.live('habit_logs').map((l) => [l.habit_id, l.date]).sort()).toEqual([[D, '2026-11-09'], [D, '2026-11-11']]);
    for (const d of [a.db, b.db]) {
      expect(await liveWorkouts(d)).toEqual([D]);
      expect(await liveTicks(d)).toEqual([[D, '2026-11-09'], [D, '2026-11-11']]);
    }
  });

  it('moves a live log left on a tombstoned Workout habit to the live one under its deterministic id, and pushes it', async () => {
    await put(db, 'habits', workout('k', 0));
    await put(db, 'habits', workout('t', 0, T1));
    await put(db, 'habit_logs', hlog('tick', 't', '2026-11-11', true, 0));
    const seen: SyncRequest[] = [];
    server.use(syncOk({}, seen));

    await make().syncNow();

    const target = habitLogId('k', '2026-11-11');
    expect(await get(db, 'habit_logs', target)).toMatchObject({ habit_id: 'k', deleted_at: null, done: true, _dirty: 1 });
    // The old row keeps its habit_id: changing it would put a row whose id belongs to (t, date) under k.
    expect(await get(db, 'habit_logs', 'tick')).toMatchObject({ habit_id: 't', deleted_at: expect.any(String), _dirty: 1 });
    expect(await get(db, 'habits', 'k')).toMatchObject({ deleted_at: null, _dirty: 0 });

    await make().syncNow();
    const pushed = (seen[1].changes.habit_logs ?? []) as unknown as Record<string, unknown>[];
    expect(pushed.map((l) => [l.id, l.habit_id, l.deleted_at !== null]).sort()).toEqual([[target, 'k', false], ['tick', 't', true]].sort());
  });

  it('revives a tombstoned deterministic target row instead of creating a second one', async () => {
    const target = habitLogId('k', '2026-11-11');
    await put(db, 'habits', workout('k', 0));
    await put(db, 'habits', workout('t', 0, T1));
    await put(db, 'habit_logs', { ...hlog(target, 'k', '2026-11-11', false, 0), deleted_at: T1 });
    await put(db, 'habit_logs', hlog('t-11', 't', '2026-11-11', true, 0));
    server.use(syncOk({}));

    await make().syncNow();

    expect(await get(db, 'habit_logs', target)).toMatchObject({ habit_id: 'k', done: true, deleted_at: null, _dirty: 1 });
    expect(await get(db, 'habit_logs', 't-11')).toMatchObject({ deleted_at: expect.any(String), _dirty: 1 });
    expect(await db.habit_logs.where('[habit_id+date]').equals(['k', '2026-11-11']).count()).toBe(1);
  });

  it('merges an orphaned tick into the kept habit log for the same date', async () => {
    await put(db, 'habits', workout('k', 0));
    await put(db, 'habits', workout('t', 0, T1));
    await put(db, 'habit_logs', hlog('k-11', 'k', '2026-11-11', false, 0));
    await put(db, 'habit_logs', hlog('t-11', 't', '2026-11-11', true, 0));
    server.use(syncOk({}));

    await make().syncNow();

    expect(await get(db, 'habit_logs', 'k-11')).toMatchObject({ habit_id: 'k', done: true, deleted_at: null, _dirty: 1 });
    expect(await get(db, 'habit_logs', 't-11')).toMatchObject({ deleted_at: expect.any(String), _dirty: 1 });
  });

  it('heals the earlier bug: logs on two tombstoned Workout habits move to the habit ensureWorkoutHabit created', async () => {
    await put(db, 'habits', workout('t1', 0, T1));
    await put(db, 'habits', workout('t2', 0, T1));
    await put(db, 'habit_logs', hlog('l-09', 't1', '2026-11-09', true, 0));
    await put(db, 'habit_logs', hlog('l-10', 't2', '2026-11-10', true, 0));
    const fresh = await createHabitRepo(db).ensureWorkoutHabit();
    server.use(syncOk({}));

    await make().syncNow();

    expect(await liveTicks(db)).toEqual([[fresh.id, '2026-11-09'], [fresh.id, '2026-11-10']]);
  });

  it('does nothing when no live Workout habit exists yet', async () => {
    await put(db, 'habits', workout('t', 0, T1));
    await put(db, 'habit_logs', hlog('tick', 't', '2026-11-11', true, 0));
    server.use(syncOk({}));

    await make().syncNow();

    expect(await get(db, 'habit_logs', 'tick')).toMatchObject({ habit_id: 't', _dirty: 0 });
  });
});

describe('syncService: Activity habit reconcile', () => {
  const DAY = '2026-11-11';
  const activityHabit = (id: string, deleted_at: string | null = null) =>
    ({ id, name: 'Activity', kind: 'activity', archived: false, position: 1, updated_at: T1, deleted_at, _dirty: 0 });
  const alog = (habit_id: string, fields: Record<string, unknown>, deleted_at: string | null = null) => ({
    id: habitLogId(habit_id, DAY), habit_id, date: DAY, done: true,
    note: '', duration_minutes: null, distance_m: null, distance_unit: null,
    updated_at: T1, deleted_at, _dirty: 0, ...fields,
  });
  const swim = { note: 'Swim', distance_m: 1500, distance_unit: 'm' };

  it('two devices each created an Activity habit: one survives (lowest id) and every activity entry moves onto it', async () => {
    await put(db, 'habits', activityHabit('a-kept'));
    await put(db, 'habits', activityHabit('b-dup'));
    await put(db, 'habit_logs', alog('b-dup', swim));
    server.use(syncOk({}));

    await make().syncNow();

    const live = (await db.habits.toArray()).filter((h) => h.kind === 'activity' && h.deleted_at === null).map((h) => h.id);
    expect(live).toEqual(['a-kept']);
    expect(await get(db, 'habit_logs', habitLogId('a-kept', DAY))).toMatchObject({ ...swim, done: true, deleted_at: null, _dirty: 1 });
    expect(await get(db, 'habit_logs', habitLogId('b-dup', DAY))).toMatchObject({ deleted_at: expect.any(String) });
  });

  it('merge keeps the target activity fields when it has any', async () => {
    await put(db, 'habits', activityHabit('a-kept'));
    await put(db, 'habits', activityHabit('b-dup'));
    await put(db, 'habit_logs', alog('a-kept', { note: 'Run' }));
    await put(db, 'habit_logs', alog('b-dup', swim));
    server.use(syncOk({}));

    await make().syncNow();

    expect(await get(db, 'habit_logs', habitLogId('a-kept', DAY))).toMatchObject({ note: 'Run', distance_m: null, distance_unit: null, done: true });
  });

  it('merge takes the moved log fields when the target has none', async () => {
    await put(db, 'habits', activityHabit('a-kept'));
    await put(db, 'habits', activityHabit('b-dup'));
    await put(db, 'habit_logs', alog('a-kept', {}));
    await put(db, 'habit_logs', alog('b-dup', swim));
    server.use(syncOk({}));

    await make().syncNow();

    expect(await get(db, 'habit_logs', habitLogId('a-kept', DAY))).toMatchObject({ ...swim, done: true, _dirty: 1 });
  });

  it('merge onto a tombstoned target takes the moved log fields', async () => {
    await put(db, 'habits', activityHabit('a-kept'));
    await put(db, 'habits', activityHabit('b-dup'));
    await put(db, 'habit_logs', alog('a-kept', { note: 'Run' }, T1));
    await put(db, 'habit_logs', alog('b-dup', swim));
    server.use(syncOk({}));

    await make().syncNow();

    expect(await get(db, 'habit_logs', habitLogId('a-kept', DAY))).toMatchObject({ ...swim, done: true, deleted_at: null });
  });
});

describe('syncService: session-earned Workout ticks survive a pulled untick', () => {
  const DAY = '2026-11-11';
  const W = 'w-habit';
  // A local wall-clock morning on DAY, so the session's local date is DAY in any test timezone.
  const morning = new Date(`${DAY}T08:00:00`).toISOString();
  const session = (ended_at: string | null, deleted_at: string | null = null) =>
    ({ id: 's1', routine_id: null, started_at: morning, ended_at, updated_at: T1, deleted_at, _dirty: 0 });
  const pulledUntick = {
    id: habitLogId(W, DAY), habit_id: W, date: DAY, done: false,
    note: '', duration_minutes: null, distance_m: null, distance_unit: null, updated_at: T3, deleted_at: null,
  };

  beforeEach(async () => {
    await put(db, 'habits', { id: W, name: 'Workout', kind: 'workout', archived: false, position: 0, updated_at: T1, deleted_at: null, _dirty: 0 });
  });

  it('re-asserts Workout done for a date with a finished live session after a pulled untick, and pushes it', async () => {
    await put(db, 'workout_sessions', session(new Date(Date.parse(morning) + 1_800_000).toISOString()));
    server.use(syncOk({ habit_logs: [pulledUntick] as never }));

    await make().syncNow();

    const row = await get(db, 'habit_logs', habitLogId(W, DAY));
    expect(row).toMatchObject({ done: true, _dirty: 1, deleted_at: null });
    expect(Date.parse(row!.updated_at as string)).toBeGreaterThan(Date.parse(T3));
  });

  it('re-asserting is quiet once settled: a later sync writes and pushes nothing', async () => {
    await put(db, 'workout_sessions', session(new Date(Date.parse(morning) + 1_800_000).toISOString()));
    server.use(syncOk({ habit_logs: [pulledUntick] as never }));
    await make().syncNow();
    server.use(syncOk({}));
    await make().syncNow();
    const settled = await get(db, 'habit_logs', habitLogId(W, DAY));
    expect(settled).toMatchObject({ done: true, _dirty: 0 });

    const res = await make().syncNow();

    expect(res.pushed).toBe(0);
    expect(await get(db, 'habit_logs', habitLogId(W, DAY))).toEqual(settled);
  });

  it('with duplicate Workout habits the re-asserted tick lands on the kept (lowest id) habit', async () => {
    const KEPT = 'a-dup';
    await put(db, 'habits', { id: KEPT, name: 'Workout', kind: 'workout', archived: false, position: 0, updated_at: T1, deleted_at: null, _dirty: 0 });
    await put(db, 'workout_sessions', session(new Date(Date.parse(morning) + 1_800_000).toISOString()));
    server.use(syncOk({ habit_logs: [pulledUntick] as never }));

    await make().syncNow();

    expect(await get(db, 'habits', W)).toMatchObject({ deleted_at: expect.any(String) });
    expect(await get(db, 'habit_logs', habitLogId(KEPT, DAY))).toMatchObject({ done: true, deleted_at: null, _dirty: 1 });
  });

  it('does not re-assert for unfinished or deleted sessions', async () => {
    await put(db, 'workout_sessions', session(null));
    await put(db, 'workout_sessions', { ...session(morning, T1), id: 's2' });
    server.use(syncOk({ habit_logs: [pulledUntick] as never }));

    await make().syncNow();

    expect(await get(db, 'habit_logs', habitLogId(W, DAY))).toMatchObject({ done: false, _dirty: 0 });
  });
});

describe('syncService: photos', () => {
  it('uploads uploaded=0 photos after the JSON sync and marks them uploaded', async () => {
    await db.exercises.put(exercise('e1', T1, 1, true));
    await db.photos.put({ exercise_id: 'e1', blob: photo('jpg'), uploaded: 0 });
    const order: string[] = [];
    server.use(
      http.post(`${API}/sync`, () => {
        order.push('sync');
        return HttpResponse.json({ server_time: SERVER_TIME, changes: {} });
      }),
      http.put(`${API}/exercises/e1/photo`, () => {
        order.push('put');
        return new HttpResponse(null, { status: 204 });
      }),
    );

    const res = await make().syncNow();

    expect(order).toEqual(['sync', 'put']);
    expect(res.photosUploaded).toBe(1);
    expect((await db.photos.get('e1'))?.uploaded).toBe(1);
  });

  it('downloads photos for exercises with has_photo and no local blob; a 404 is skipped', async () => {
    server.use(
      syncOk({ exercises: [exercise('e1', T1, 0, true), exercise('e2', T1, 0, true)] as never }),
      http.get(`${API}/exercises/e1/photo`, () => new HttpResponse(new Uint8Array([1, 2]), { headers: { 'Content-Type': 'image/jpeg' } })),
      http.get(`${API}/exercises/e2/photo`, () => HttpResponse.json({ detail: 'No photo' }, { status: 404 })),
    );

    const res = await make().syncNow();

    expect(res.photosDownloaded).toBe(1);
    expect(await db.photos.get('e1')).toMatchObject({ uploaded: 1 });
    expect(await db.photos.get('e2')).toBeUndefined();
  });

  it('a photo failure is logged, does not fail the sync, and is retried next time', async () => {
    await db.exercises.put(exercise('e1', T1, 0, true));
    await db.photos.put({ exercise_id: 'e1', blob: photo('jpg'), uploaded: 0 });
    server.use(syncOk(), http.put(`${API}/exercises/e1/photo`, () => HttpResponse.json({ detail: 'disk full' }, { status: 500 })));

    const first = await make().syncNow();

    expect(first.photosUploaded).toBe(0);
    expect((await db.photos.get('e1'))?.uploaded).toBe(0);
    expect(await meta.get('last_synced_at', null)).toBe(SERVER_TIME);
    expect(console.error).toHaveBeenCalled();

    server.use(http.put(`${API}/exercises/e1/photo`, () => new HttpResponse(null, { status: 204 })));
    const second = await make().syncNow();
    expect(second.photosUploaded).toBe(1);
    expect((await db.photos.get('e1'))?.uploaded).toBe(1);
  });

  it('does not mark uploaded when the photo was replaced during the upload', async () => {
    await db.exercises.put(exercise('e1', T1, 0, true));
    await db.photos.put({ exercise_id: 'e1', blob: photo('old'), uploaded: 0 });
    server.use(syncOk(), http.put(`${API}/exercises/e1/photo`, async () => {
      // Same as exerciseRepo.setPhoto: new blob + touched exercise.
      await db.transaction('rw', db.exercises, db.photos, async () => {
        await db.photos.put({ exercise_id: 'e1', blob: photo('new'), uploaded: 0 });
        await db.exercises.put(exercise('e1', T2, 1, true));
      });
      return new HttpResponse(null, { status: 204 });
    }));

    await make().syncNow();

    expect((await db.photos.get('e1'))?.uploaded).toBe(0);
  });

  it('deletes the local photo when a pulled exercise has has_photo false', async () => {
    await db.exercises.put(exercise('e1', T1, 0, true));
    await db.photos.put({ exercise_id: 'e1', blob: photo('jpg'), uploaded: 1 });
    server.use(syncOk({ exercises: [exercise('e1', T2, 0, false)] as never }));

    await make().syncNow();

    expect(await db.photos.get('e1')).toBeUndefined();
  });
});

describe('syncService: concurrency and status', () => {
  it('a concurrent syncNow returns the same in-flight promise', async () => {
    let calls = 0;
    server.use(http.post(`${API}/sync`, () => {
      calls += 1;
      return HttpResponse.json({ server_time: SERVER_TIME, changes: {} });
    }));
    const sync = make();
    const a = sync.syncNow();
    const b = sync.syncNow();
    expect(b).toBe(a);
    expect(sync.isSyncing()).toBe(true);
    await a;
    expect(calls).toBe(1);
    expect(sync.isSyncing()).toBe(false);
  });

  it('emits syncing then ok with counts', async () => {
    await put(db, 'set_logs', rowFor('set_logs', 's1', T1, 1));
    server.use(syncOk());
    const sync = make();
    const seen: SyncStatus[] = [];
    const off = sync.onStatus((s) => seen.push(s));
    await sync.syncNow();
    off();
    expect(seen.map((s) => s.state)).toEqual(['syncing', 'ok']);
    expect(seen[1]).toMatchObject({ pushed: 1, pulled: 0, at: new Date(NOW).toISOString() });
  });

  it('emits offline on a timeout', async () => {
    server.use(http.post(`${API}/sync`, async () => {
      await new Promise(() => {});
      return HttpResponse.json({});
    }));
    const sync = make(30);
    const seen: SyncStatus[] = [];
    sync.onStatus((s) => seen.push(s));
    await expect(sync.syncNow()).rejects.toMatchObject({ message: 'Server timed out', status: null });
    expect(seen[seen.length - 1]).toMatchObject({ state: 'offline', message: 'Server timed out' });
  });

  it('emits error with the message on an HTTP error', async () => {
    server.use(http.post(`${API}/sync`, () => HttpResponse.json({ detail: 'Unknown column foo' }, { status: 422 })));
    const sync = make();
    const seen: SyncStatus[] = [];
    sync.onStatus((s) => seen.push(s));
    await expect(sync.syncNow()).rejects.toBeInstanceOf(SyncError);
    expect(seen[seen.length - 1]).toMatchObject({ state: 'error', message: 'Unknown column foo' });
  });

  it('unsubscribed listeners receive nothing', async () => {
    server.use(syncOk());
    const sync = make();
    const listener = vi.fn();
    sync.onStatus(listener)();
    await sync.syncNow();
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('syncService: two offline devices write the same date-keyed row', () => {
  const H = 'h-read';
  const DAY = '2026-11-11';

  // Only Date is faked so IndexedDB's own timers keep running; distinct times keep last-write-wins unambiguous.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const device = () => {
    const devDb = makeTestDb();
    return { db: devDb, sync: createSyncService({ db: devDb, api: createApiClient(API), meta: createMetaRepo(devDb), clock: () => NOW }) };
  };
  async function dirtyCount(d: DailyRepDB): Promise<number> {
    let n = 0;
    for (const t of TABLES) n += await d[t].where('_dirty').equals(1).count();
    return n;
  }
  async function rowsOf(d: DailyRepDB, t: 'habit_logs' | 'daily_logs'): Promise<Record<string, unknown>[]> {
    return ((await d[t].toArray()) as unknown as Record<string, unknown>[]).map(withoutDirty);
  }

  it('both tick the same habit on the same day: neither push is rejected and both converge on one row', async () => {
    const srv = fakeSyncServer();
    srv.seed('habits', { id: H, name: 'Read', kind: 'check', archived: false, position: 0, updated_at: T1, deleted_at: null });
    server.use(srv.handler);
    const a = device();
    const b = device();
    await a.sync.syncNow();
    await b.sync.syncNow();

    // Offline: each device ticks the habit for the same day.
    vi.setSystemTime(new Date('2026-11-11T08:00:00.000Z'));
    await createHabitRepo(a.db).setDone(H, DAY, true);
    vi.setSystemTime(new Date('2026-11-11T09:00:00.000Z'));
    await createHabitRepo(b.db).setDone(H, DAY, true);

    await a.sync.syncNow();
    await b.sync.syncNow();
    await a.sync.syncNow();

    expect(srv.rejected).toEqual([]);
    const onServer = srv.rows('habit_logs').map(withoutServerStamp);
    expect(onServer).toHaveLength(1);
    expect(onServer[0]).toMatchObject({ id: habitLogId(H, DAY), habit_id: H, date: DAY, done: true, deleted_at: null });
    for (const d of [a.db, b.db]) {
      expect(await rowsOf(d, 'habit_logs')).toEqual(onServer);
      expect(await dirtyCount(d)).toBe(0);
    }
  });

  it('both log sleep/note for the same day: neither push is rejected and both converge on one row', async () => {
    const srv = fakeSyncServer();
    server.use(srv.handler);
    const a = device();
    const b = device();

    // B writes first but pushes second, so its older version must lose to A's instead of being rejected.
    vi.setSystemTime(new Date('2026-11-11T07:00:00.000Z'));
    await createDailyLogRepo(b.db).upsert(DAY, { note: 'tired' });
    vi.setSystemTime(new Date('2026-11-11T08:00:00.000Z'));
    await createDailyLogRepo(a.db).upsert(DAY, { sleep_minutes: 420 });

    await a.sync.syncNow();
    await b.sync.syncNow();
    await a.sync.syncNow();

    expect(srv.rejected).toEqual([]);
    const onServer = srv.rows('daily_logs').map(withoutServerStamp);
    expect(onServer).toHaveLength(1);
    expect(onServer[0]).toMatchObject({ date: DAY, sleep_minutes: 420, deleted_at: null });
    for (const d of [a.db, b.db]) {
      expect(await rowsOf(d, 'daily_logs')).toEqual(onServer);
      expect(await dirtyCount(d)).toBe(0);
    }
  });
});

describe('syncService: weights for routine rows from before the update', () => {
  // i1 has no weight yet (rowFor leaves the field out, as the previous version did); its exercise is at 85 kg.
  async function seed(dirty: 0 | 1 = 0) {
    await put(db, 'exercises', { ...rowFor('exercises', 'e', T1, 0), weight_kg: 85 });
    await put(db, 'routine_exercises', rowFor('routine_exercises', 'i1', T1, dirty));
  }

  it('fills them after the pull and leaves them to be pushed', async () => {
    await seed();
    server.use(syncOk());
    await make().syncNow();
    expect(await get(db, 'routine_exercises', 'i1')).toMatchObject({ weight_kg: 85, _dirty: 1 });

    const seen: SyncRequest[] = [];
    server.use(syncOk({}, seen));
    await make().syncNow();
    expect(seen[0].changes.routine_exercises).toMatchObject([{ id: 'i1', weight_kg: 85 }]);
    expect((await get(db, 'routine_exercises', 'i1'))!._dirty).toBe(0);
  });

  it("another phone's routine weight beats the copied one", async () => {
    await seed();
    const theirs = { ...withoutDirty(rowFor('routine_exercises', 'i1', T2, 0)), weight_kg: 60 };
    server.use(syncOk({ routine_exercises: [theirs] as never }));
    await make().syncNow();
    expect(await get(db, 'routine_exercises', 'i1')).toMatchObject({ weight_kg: 60, _dirty: 0 });
  });

  it('a failed sync fills nothing', async () => {
    await seed();
    server.use(http.post(`${API}/sync`, () => new HttpResponse(null, { status: 500 })));
    await expect(make().syncNow()).rejects.toThrow();
    expect((await get(db, 'routine_exercises', 'i1'))!.weight_kg).toBeUndefined();
  });

  it('a copied weight loses to an edit another phone made earlier but has not synced yet', async () => {
    await seed();
    server.use(syncOk());
    await make().syncNow();
    const filled = (await get(db, 'routine_exercises', 'i1'))!;
    // T1 is the row's own last edit; anything a person did after it must win, so the copy may not claim "now".
    expect(Date.parse(filled.updated_at as string)).toBe(Date.parse(T1) + 1);
  });

  it('asks the PC for everything while rows lack a weight, and only then', async () => {
    await seed();
    await meta.set('last_synced_at', T2);
    const seen: SyncRequest[] = [];
    server.use(syncOk({}, seen));
    await make().syncNow();
    await make().syncNow();
    expect(seen.map((r) => r.last_synced_at)).toEqual([null, SERVER_TIME]);
  });

  it("an edit from the old version doesn't cost the weight the PC kept", async () => {
    // Pushed without a weight; the PC keeps 60 but leaves rows out of the answer to the request that sent them.
    await seed(1);
    await meta.set('last_synced_at', T2);
    server.use(syncOk());
    await make().syncNow();
    expect(await get(db, 'routine_exercises', 'i1')).toMatchObject({ _dirty: 0 });
    expect((await get(db, 'routine_exercises', 'i1'))!.weight_kg ?? null).toBeNull();

    const kept = { ...withoutDirty(rowFor('routine_exercises', 'i1', T1, 0)), weight_kg: 60 };
    server.use(http.post(`${API}/sync`, async ({ request }) => {
      const { last_synced_at } = (await request.json()) as SyncRequest;
      return HttpResponse.json({ server_time: SERVER_TIME, changes: last_synced_at === null ? { routine_exercises: [kept] } : {} });
    }));
    await make().syncNow();
    expect(await get(db, 'routine_exercises', 'i1')).toMatchObject({ weight_kg: 60, _dirty: 0 });
  });

  it('a pushed row the PC has no weight for is filled by the next sync', async () => {
    await seed(1);
    server.use(syncOk());
    await make().syncNow();
    await make().syncNow();
    expect(await get(db, 'routine_exercises', 'i1')).toMatchObject({ weight_kg: 85, _dirty: 1 });
  });
});

function withoutServerStamp(row: Record<string, unknown>): Record<string, unknown> {
  const copy = { ...row };
  delete copy.server_updated_at;
  return copy;
}
