import { Blob as NodeBlob } from 'node:buffer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTestDb } from '../../../test/fixtures';
import { createMetaRepo } from '../../db/repos/metaRepo';
import { readBytes } from '../../lib/readBytes';
import type { DailyRepDB } from '../../db/database';
import { buildBackup, type BackupFile } from './backupFile';
import { applyRestore, expirePreRestore, parseBackup, undoRestore } from './restore';

const NOW = new Date('2026-12-22T21:30:00.000Z');
const T = '2026-12-20T10:00:00.000Z';

// fake-indexeddb clones jsdom's Blob into an empty object; Node's Blob survives, as a Blob does in real IndexedDB.
beforeEach(() => {
  vi.stubGlobal('Blob', NodeBlob);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function seed(db: DailyRepDB, tag: string) {
  await db.exercises.put({ id: `e-${tag}`, name: `Dips ${tag}`, kind: 'reps', per_side: false, weight_kg: null, updated_at: T, deleted_at: null, _dirty: 0 } as never);
  await db.workout_sessions.put({ id: `w-${tag}`, started_at: T, ended_at: T, paused_seconds: 0, updated_at: T, deleted_at: null, _dirty: 0 } as never);
  await db.workout_sessions.put({ id: `wd-${tag}`, started_at: T, ended_at: T, paused_seconds: 0, updated_at: T, deleted_at: T, _dirty: 0 } as never);
  await db.daily_logs.put({ id: `d-${tag}`, date: '2026-12-20', sleep_minutes: 420, note: tag, updated_at: T, deleted_at: null, _dirty: 0 } as never);
  await db.habit_logs.put({ id: `hl-${tag}`, habit_id: 'h', date: '2026-12-21', done: true, updated_at: T, deleted_at: null, _dirty: 0 } as never);
  await db.photos.put({ exercise_id: `e-${tag}`, blob: new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/png' }), uploaded: 1 });
}

async function setup() {
  const db = makeTestDb();
  const meta = createMetaRepo(db);
  return { db, meta };
}

async function backupOf(tag: string, build: 'phone' | 'pc' = 'phone'): Promise<BackupFile> {
  const { db, meta } = await setup();
  await seed(db, tag);
  await meta.set('settings', { holdCountdown: 5, quickRestSeconds: 60 });
  return buildBackup(db, meta, NOW, build);
}

// Dexie hands out a new Table object per call, so the shared prototype is where the failure is injected.
function failOnSetLogs(db: DailyRepDB) {
  const proto = Object.getPrototypeOf(db.set_logs) as { bulkPut: (...a: unknown[]) => Promise<unknown> };
  const real = proto.bulkPut;
  vi.spyOn(proto, 'bulkPut').mockImplementation(function (this: { name: string }, ...args: unknown[]) {
    if (this.name === 'set_logs') return Promise.reject(new Error('disk full'));
    return real.apply(this, args);
  });
}

const parsedOk = (text: string) => {
  const r = parseBackup(text);
  if (!r.ok) throw new Error(r.error);
  return r;
};

describe('parseBackup', () => {
  it('summary counts workouts and days, ignoring deleted rows', async () => {
    const r = parsedOk(JSON.stringify(await backupOf('a')));
    expect(r.summary).toEqual({ createdAt: NOW.toISOString(), workouts: 1, days: 2 });
  });

  it('a newer format is refused with the exact copy', async () => {
    const b = { ...(await backupOf('a')), format: 'daily-rep-backup/2' };
    expect(parseBackup(JSON.stringify(b))).toEqual({
      ok: false,
      error: 'This backup is from a newer version of Daily Rep. Open the app once so it updates, then try again.',
    });
  });

  it('something that is not a backup is refused', () => {
    for (const text of ['not json', '[]', '{"format":"other"}', JSON.stringify({ routines: [] })]) {
      expect(parseBackup(text)).toEqual({ ok: false, error: "That isn't a Daily Rep backup file." });
    }
  });

  it('a row without an id is refused', async () => {
    const b = await backupOf('a');
    b.tables.set_logs.push({ updated_at: T });
    expect(parseBackup(JSON.stringify(b)).ok).toBe(false);
  });

  // Hand-edited files: a row the screens can't find by its key, or a date that crashes the screen showing it.
  it.each([
    ['habit_logs', 'date', 'yesterday'],
    ['habit_logs', 'date', '2026-02-31'],
    ['habit_logs', 'habit_id', undefined],
    ['daily_logs', 'date', 20261220],
    ['workout_sessions', 'started_at', 'Dec 20 2026'],
    ['workout_sessions', 'started_at', '2026-12-99T10:00:00.000Z'],
    ['set_logs', 'session_id', null],
    ['routine_exercises', 'routine_id', 7],
  ] as const)('a %s row with %s = %s is refused', async (table, field, value) => {
    const b = await backupOf('a');
    b.tables.set_logs.push({ id: 's', session_id: 'w-a', updated_at: T });
    b.tables.routine_exercises.push({ id: 're', routine_id: 'r', updated_at: T });
    expect(parseBackup(JSON.stringify(b)).ok).toBe(true);
    b.tables[table][0][field] = value;
    expect(parseBackup(JSON.stringify(b))).toEqual({ ok: false, error: "That isn't a Daily Rep backup file." });
  });

  it('a photo that does not decode is refused', async () => {
    const b = await backupOf('a');
    b.photos[0].data = '%%% not base64 %%%';
    expect(parseBackup(JSON.stringify(b)).ok).toBe(false);
  });
});

describe('applyRestore', () => {
  it('gives rows from an older backup the weight their exercise has in that backup', async () => {
    const source = await setup();
    const move = (id: string, weight_kg: number | null) =>
      source.db.exercises.put({ id, name: id, kind: 'reps', weight_kg, updated_at: T, deleted_at: null, _dirty: 0 } as never);
    await move('bench', 80);
    await move('pull-up', null);
    const row = (id: string, exercise_id: string, extra: object = {}) =>
      source.db.routine_exercises.put({ id, routine_id: 'r', exercise_id, position: 0, updated_at: T, deleted_at: null, _dirty: 0, ...extra } as never);
    await row('old', 'bench');
    await row('own', 'bench', { weight_kg: 60 });
    await row('body', 'pull-up');
    await row('orphan', 'nope');
    const backup = await buildBackup(source.db, source.meta, NOW, 'phone');

    const { db, meta } = await setup();
    await applyRestore(db, meta, backup, NOW);
    const rows = await db.routine_exercises.bulkGet(['old', 'own', 'body', 'orphan']);
    expect(rows.map((r) => r!.weight_kg)).toEqual([80, 60, null, null]);
  });

  it('round trip: build, wipe, restore gives the same rows and photo bytes', async () => {
    const file = await backupOf('a');
    const { db, meta } = await setup();
    await seed(db, 'old');
    await applyRestore(db, meta, parsedOk(JSON.stringify(file)).backup, NOW);
    expect((await db.exercises.toArray()).map((e) => e.id)).toEqual(['e-a']);
    expect((await db.daily_logs.toArray()).map((d) => d.note)).toEqual(['a']);
    expect(await db.workout_sessions.count()).toBe(2);
    const photo = await db.photos.get('e-a');
    expect(new Uint8Array(await readBytes(photo!.blob))).toEqual(new Uint8Array([1, 2, 3, 4]));
    expect(photo!.blob.type).toBe('image/png');
    expect(await db.photos.get('e-old')).toBeUndefined();
    expect(await meta.get('settings', null)).toEqual({ holdCountdown: 5, quickRestSeconds: 60 });
  });

  it('a failure inside the restore leaves the original rows in place', async () => {
    const file = await backupOf('a');
    const { db, meta } = await setup();
    await seed(db, 'old');
    failOnSetLogs(db);
    await expect(applyRestore(db, meta, file, NOW)).rejects.toThrow('disk full');
    expect((await db.exercises.toArray()).map((e) => e.id)).toEqual(['e-old']);
    expect(await db.photos.get('e-old')).toBeDefined();
  });

  it('a failed restore leaves nothing to undo', async () => {
    const { db, meta } = await setup();
    await seed(db, 'old');
    failOnSetLogs(db);
    await expect(applyRestore(db, meta, await backupOf('a'), NOW)).rejects.toThrow('disk full');
    expect(await meta.get('pre_restore_backup', null)).toBeNull();
  });

  it('a failed second restore keeps the undo copy of the first', async () => {
    const { db, meta } = await setup();
    await seed(db, 'mine');
    await applyRestore(db, meta, await backupOf('first'), NOW);
    const second = await backupOf('second');
    failOnSetLogs(db);
    await expect(applyRestore(db, meta, second, NOW)).rejects.toThrow('disk full');
    vi.restoreAllMocks();
    await undoRestore(db, meta);
    expect((await db.exercises.toArray()).map((e) => e.id)).toEqual(['e-mine']);
  });

  it('an old backup without per_side/weight_kg/paused_seconds gets defaults', async () => {
    const file = await backupOf('a');
    delete file.tables.exercises[0].per_side;
    delete file.tables.exercises[0].weight_kg;
    delete file.tables.workout_sessions[0].paused_seconds;
    const { db, meta } = await setup();
    await applyRestore(db, meta, file, NOW);
    const e = (await db.exercises.get('e-a')) as unknown as Record<string, unknown>;
    expect(e.per_side).toBe(false);
    expect(e.weight_kg).toBeNull();
    const w = (await db.workout_sessions.get('w-a')) as unknown as Record<string, unknown>;
    expect(w.paused_seconds).toBe(0);
  });

  it('an old backup without muscles gets empty ones', async () => {
    const file = await backupOf('a');
    delete file.tables.exercises[0].main_muscles;
    delete file.tables.exercises[0].helper_muscles;
    const { db, meta } = await setup();
    await applyRestore(db, meta, file, NOW);
    expect(await db.exercises.get('e-a')).toMatchObject({ main_muscles: '', helper_muscles: '' });
  });

  it('a PC backup is cleaned: rows get _dirty 1; sync_token and last_synced_at in meta are untouched', async () => {
    const file = await backupOf('a', 'pc');
    (file as unknown as Record<string, unknown>).sync_token = 'from-file';
    const { db, meta } = await setup();
    await meta.set('sync_token', 'mine');
    await meta.set('last_synced_at', T);
    await applyRestore(db, meta, file, NOW);
    for (const row of await db.exercises.toArray()) expect(row._dirty).toBe(1);
    expect((await db.photos.get('e-a'))!.uploaded).toBe(0);
    expect(await meta.get('sync_token', null)).toBe('mine');
    expect(await meta.get('last_synced_at', null)).toBe(T);
  });

  it('restore keeps the previous data for undo, and undo brings it back and clears the copy', async () => {
    const file = await backupOf('a');
    const { db, meta } = await setup();
    await seed(db, 'old');
    await applyRestore(db, meta, file, NOW);
    expect(await meta.get('pre_restore_backup', null)).not.toBeNull();
    expect(await undoRestore(db, meta)).toBe(true);
    expect((await db.exercises.toArray()).map((e) => e.id)).toEqual(['e-old']);
    expect(await meta.get('pre_restore_backup', 'missing')).toBeNull();
    expect(await undoRestore(db, meta)).toBe(false);
  });
});

describe('restoring twice (owner decision 2026-12-22)', () => {
  it('a second restore keeps the first undo copy, so undo returns to the data from before any restore', async () => {
    const wrong = await backupOf('wrong');
    const right = await backupOf('right');
    const { db, meta } = await setup();
    await seed(db, 'mine');
    await applyRestore(db, meta, wrong, NOW);
    await applyRestore(db, meta, right, new Date(NOW.getTime() + 60_000));
    expect((await db.exercises.toArray()).map((e) => e.id)).toEqual(['e-right']);
    await undoRestore(db, meta);
    expect((await db.exercises.toArray()).map((e) => e.id)).toEqual(['e-mine']);
  });

  it('an expired undo copy is replaced by a new restore', async () => {
    const { db, meta } = await setup();
    await seed(db, 'now');
    await meta.set('pre_restore_backup', { saved_at: '2026-12-01T00:00:00.000Z', backup: await backupOf('ancient') });
    await applyRestore(db, meta, await backupOf('a'), NOW);
    await undoRestore(db, meta);
    expect((await db.exercises.toArray()).map((e) => e.id)).toEqual(['e-now']);
  });
});

describe('undo and settings', () => {
  it('undo removes restored settings when the phone had none before', async () => {
    const { db, meta } = await setup();
    await applyRestore(db, meta, await backupOf('a'), NOW);
    expect(await meta.get('settings', 'default')).toEqual({ holdCountdown: 5, quickRestSeconds: 60 });
    await undoRestore(db, meta);
    expect(await meta.get('settings', 'default')).toBe('default');
  });
});

describe('expirePreRestore', () => {
  it('drops a copy whose date cannot be read, or it would stay forever', async () => {
    const { meta } = await setup();
    await meta.set('pre_restore_backup', { saved_at: 'garbage', backup: {} });
    await expirePreRestore(meta, NOW);
    expect(await meta.get('pre_restore_backup', 'missing')).toBeNull();
  });

  it('expirePreRestore clears after 14 days, keeps before', async () => {
    const { meta } = await setup();
    await meta.set('pre_restore_backup', { saved_at: '2026-12-09T21:30:00.000Z', backup: {} });
    await expirePreRestore(meta, NOW);
    expect(await meta.get('pre_restore_backup', 'missing')).not.toBeNull();
    await expirePreRestore(meta, new Date('2026-12-23T22:00:00.000Z'));
    expect(await meta.get('pre_restore_backup', 'missing')).toBeNull();
  });
});
