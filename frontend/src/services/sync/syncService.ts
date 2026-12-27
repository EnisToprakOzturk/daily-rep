import type { Table } from 'dexie';
import type { DailyRepDB } from '../../db/database';
import type { createMetaRepo } from '../../db/repos/metaRepo';
import type { ActivityFields, Exercise, Habit, HabitLog, ISO, Local, SyncMeta, TableName } from '../../db/types';
import { EMPTY_ACTIVITY, newRow, softDelete, touch } from '../../db/rows';
import { habitLogId } from '../../db/ids';
import { fillWeights, lacksWeights } from '../../db/repos/routineWeights';
import { toLocalDate } from '../../lib/dates';
import { SyncError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import type { Clock } from '../timer';
import {
  TABLES, type ApiClient, type SyncChanges, type SyncResult, type SyncService, type SyncStatus,
  type SyncStatusListener,
} from './types';

export interface SyncDeps {
  db: DailyRepDB;
  api: ApiClient;
  meta: ReturnType<typeof createMetaRepo>;
  clock: Clock;
}

type AnyRow = Local<SyncMeta> & Record<string, unknown>;
type PushedIndex = Map<TableName, Map<string, ISO>>;

const tableOf = (db: DailyRepDB, t: TableName) => db[t] as unknown as Table<AnyRow, string>;
const isTable = (name: string): name is TableName => (TABLES as readonly string[]).includes(name);

// WHY: compare instants, not strings; the server may format timestamps with a different precision.
function newer(a: ISO, b: ISO): boolean {
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (Number.isNaN(ta) || Number.isNaN(tb)) return a > b;
  return ta > tb;
}

function isRow(r: unknown): r is SyncMeta & Record<string, unknown> {
  if (!r || typeof r !== 'object') return false;
  const o = r as Record<string, unknown>;
  return typeof o.id === 'string' && typeof o.updated_at === 'string';
}

// Columns added after rows already existed. The server rejects missing columns (422), so a row written
// before a column existed (locally or by an older server) gains its default on the way in and out.
export function fillDefaults(table: TableName, row: Record<string, unknown>): void {
  if (table === 'habit_logs') {
    for (const [key, value] of Object.entries(EMPTY_ACTIVITY)) if (!(key in row)) row[key] = value;
  }
  if (table === 'workout_sessions' && !('paused_seconds' in row)) row.paused_seconds = 0;
  if (table === 'exercises' || table === 'set_logs') {
    if (!('weight_kg' in row)) row.weight_kg = null;
  }
  if (table === 'exercises') {
    if (!('per_side' in row)) row.per_side = false;
    if (!('main_muscles' in row)) row.main_muscles = '';
    if (!('helper_muscles' in row)) row.helper_muscles = '';
  }
  if (table === 'routine_exercises' && !('weight_kg' in row)) row.weight_kg = null;
  if (table === 'set_logs' && !('right_duration_seconds' in row)) row.right_duration_seconds = null;
}

// The server rejects unknown columns (422), so the local-only flag never leaves the device.
function toWire(table: TableName, row: AnyRow): SyncMeta {
  const copy: Record<string, unknown> = { ...row };
  delete copy._dirty;
  fillDefaults(table, copy);
  return copy as unknown as SyncMeta;
}

function fromWire(table: TableName, raw: SyncMeta & Record<string, unknown>): SyncMeta & Record<string, unknown> {
  const copy = { ...raw };
  delete copy._dirty;
  // server_updated_at is server bookkeeping; storing it would make our next push fail with 422.
  delete copy.server_updated_at;
  fillDefaults(table, copy);
  return copy;
}

const activityOf = (log: ActivityFields): ActivityFields => ({
  note: log.note ?? '', duration_minutes: log.duration_minutes ?? null,
  distance_m: log.distance_m ?? null, distance_unit: log.distance_unit ?? null,
});
const hasActivity = (log: ActivityFields): boolean =>
  (log.note ?? '') !== '' || (log.duration_minutes ?? null) !== null || (log.distance_m ?? null) !== null;
const sameActivity = (a: ActivityFields, b: ActivityFields): boolean =>
  (Object.keys(EMPTY_ACTIVITY) as (keyof ActivityFields)[]).every((k) => (a[k] ?? EMPTY_ACTIVITY[k]) === b[k]);

export function createSyncService({ db, api, meta, clock }: SyncDeps): SyncService {
  const listeners = new Set<SyncStatusListener>();
  let inFlight: Promise<SyncResult> | null = null;

  const nowIso = () => new Date(clock()).toISOString();

  function emit(status: SyncStatus): void {
    for (const l of listeners) {
      try {
        l(status);
      } catch (err) {
        // A broken listener (UI) must never break a sync.
        logger.error('syncService.emit', err, { state: status.state });
      }
    }
  }

  async function collect(): Promise<{ changes: SyncChanges; index: PushedIndex; count: number }> {
    const changes: SyncChanges = {};
    const index: PushedIndex = new Map();
    let count = 0;
    // Read-only transaction gives one consistent snapshot across tables.
    await db.transaction('r', TABLES.map((t) => db[t]), async () => {
      for (const t of TABLES) {
        const rows = await tableOf(db, t).where('_dirty').equals(1).toArray();
        if (rows.length === 0) continue;
        changes[t] = rows.map((r) => toWire(t, r));
        index.set(t, new Map(rows.map((r) => [r.id, r.updated_at])));
        count += rows.length;
      }
    });
    return { changes, index, count };
  }

  // A merge write must sort after the version the server already holds, or last-write-wins would drop it.
  const after = (row: SyncMeta): Date => new Date(Math.max(clock(), Date.parse(row.updated_at) + 1));

  // A reinstall (or a second device) boots with an empty DB, so ensureWorkoutHabit()/ensureActivityHabit()
  // create a new singleton habit before the first pull brings back the original. Fold the duplicates into one
  // so ticks, streaks and activity entries are not split.
  // Must run inside apply's transaction; returns the ids it wrote so the caller leaves them dirty.
  async function reconcileSingletonHabits(kind: 'workout' | 'activity'): Promise<Map<TableName, Set<string>>> {
    const written = new Map<TableName, Set<string>>([['habits', new Set()], ['habit_logs', new Set()]]);
    const workouts = (await db.habits.toArray()).filter((h) => h.kind === kind);
    const live = workouts.filter((h) => h.deleted_at === null);
    // No live habit yet: the ensure call at boot creates one and the next sync heals the logs.
    if (live.length === 0) return written;

    // Every device must keep the same habit, or two devices can tombstone each other's choice and leave
    // none. Only synced data may decide, never local state such as _dirty. Habit has no created_at in the
    // contract, so the lowest id is the deterministic choice.
    live.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const [canonical, ...duplicates] = live;
    // Users can only rename/archive these habits, never delete them, so any tombstoned one came from a merge. Its live
    // logs are ticks made offline before that merge reached this device, and they belong on the kept habit.
    const tombstoned = workouts.filter((h) => h.deleted_at !== null);
    const putLog = async (row: Local<HabitLog>) => {
      await db.habit_logs.put(row);
      written.get('habit_logs')!.add(row.id);
    };

    const moveLogs = async (from: Habit) => {
      const logs = (await db.habit_logs.where('habit_id').equals(from.id).toArray()).filter((l) => l.deleted_at === null);
      for (const fromLog of logs) {
        // Never re-point fromLog: its id is derived from (from, date), so under the kept habit it would clash with
        // habitLogId(canonical, date) from another device. Upsert the kept habit's own row and tombstone this one.
        const id = habitLogId(canonical.id, fromLog.date);
        // Any row (even a tombstone) already holding (canonical, date) is reused: one log per habit and date.
        // The index fallback finds a legacy random-id row, which the server's unique key would not let us duplicate.
        const target = (await db.habit_logs.get(id))
          ?? (await db.habit_logs.where('[habit_id+date]').equals([canonical.id, fromLog.date]).first());
        if (!target) {
          await putLog(newRow<HabitLog>({ habit_id: canonical.id, date: fromLog.date, done: fromLog.done, ...activityOf(fromLog) }, new Date(clock()), id));
        } else {
          const targetLive = target.deleted_at === null;
          const done = targetLive ? target.done || fromLog.done : fromLog.done;
          // Entries are never blended field by field: the kept row's own entry wins if it has one.
          const fields = targetLive && hasActivity(target) ? activityOf(target) : activityOf(fromLog);
          if (!targetLive || target.done !== done || !sameActivity(target, fields)) {
            await putLog(touch<HabitLog>(target, { ...fields, done, deleted_at: null }, after(target)));
          }
        }
        await putLog(softDelete<HabitLog>(fromLog, after(fromLog)));
      }
    };

    for (const dup of duplicates) {
      await moveLogs(dup);
      await db.habits.put(softDelete<Habit>(dup, after(dup)));
      written.get('habits')!.add(dup.id);
    }
    for (const orphan of tombstoned) await moveLogs(orphan);

    if (duplicates.length > 0 || written.get('habit_logs')!.size > 0) {
      logger.debug('syncService.reconcileSingletonHabits', `reconciled ${kind} habits`, {
        canonical: canonical.id, duplicates: duplicates.map((d) => d.id), logsWritten: written.get('habit_logs')!.size,
      });
    }
    return written;
  }

  // A device that unticks Activity only sees its own sessions, so its Workout untick can win last-write-wins
  // over a tick another device's finished session earned. Once that session is here, put the tick back.
  // Same contract as the reconcile: inside apply's transaction, returns the ids it wrote.
  async function reassertSessionTicks(): Promise<Map<TableName, Set<string>>> {
    const written = new Map<TableName, Set<string>>([['habit_logs', new Set()]]);
    const workout = (await db.habits.toArray())
      .filter((h) => h.kind === 'workout' && h.deleted_at === null)
      .sort((a, b) => (a.id < b.id ? -1 : 1))[0];
    if (!workout) return written;
    const dates = new Set(
      (await db.workout_sessions.toArray())
        .filter((s) => s.deleted_at === null && s.ended_at !== null)
        .map((s) => toLocalDate(s.started_at)),
    );
    const fixed: string[] = [];
    for (const date of dates) {
      const id = habitLogId(workout.id, date);
      const row = (await db.habit_logs.get(id))
        ?? (await db.habit_logs.where('[habit_id+date]').equals([workout.id, date]).first());
      if (row && row.deleted_at === null && row.done) continue;
      const next = row
        ? touch<HabitLog>(row, { done: true, deleted_at: null }, after(row))
        : newRow<HabitLog>({ habit_id: workout.id, date, done: true, ...EMPTY_ACTIVITY }, new Date(clock()), id);
      await db.habit_logs.put(next);
      written.get('habit_logs')!.add(next.id);
      fixed.push(date);
    }
    if (fixed.length > 0) logger.debug('syncService.reassertSessionTicks', 're-ticked Workout for finished sessions', { dates: fixed });
    return written;
  }

  async function apply(pulledChanges: SyncChanges, index: PushedIndex): Promise<{ pulled: number; kept: number; cleaned: number }> {
    let pulled = 0;
    let kept = 0;
    let cleaned = 0;
    await db.transaction('rw', [...TABLES.map((t) => db[t]), db.photos], async () => {
      // Pulled rows first: the "local is dirty" check must see rows just pushed as still dirty,
      // so an older server row can never overwrite what we just sent.
      for (const [name, rows] of Object.entries(pulledChanges)) {
        if (!isTable(name)) {
          logger.debug('syncService.apply', 'ignoring unknown table in response', { table: name, rows: Array.isArray(rows) ? rows.length : null });
          continue;
        }
        if (!Array.isArray(rows)) continue;
        const table = tableOf(db, name);
        for (const raw of rows) {
          if (!isRow(raw)) {
            logger.debug('syncService.apply', 'skipping malformed row', { table: name });
            continue;
          }
          const incoming = fromWire(name, raw);
          const local = await table.get(incoming.id);
          if (!local || local._dirty === 0 || newer(incoming.updated_at, local.updated_at)) {
            await table.put({ ...incoming, _dirty: 0 } as AnyRow);
            pulled += 1;
            if (name === 'exercises' && (incoming as unknown as Exercise).has_photo === false) {
              await db.photos.delete(incoming.id);
            }
          } else {
            kept += 1;
          }
        }
      }

      const merged = new Map<TableName, Set<string>>();
      // Order matters: the Workout habit must be settled before its ticks are re-asserted on it.
      for (const part of [await reconcileSingletonHabits('workout'), await reconcileSingletonHabits('activity'), await reassertSessionTicks()]) {
        for (const [t, ids] of part) merged.set(t, new Set([...(merged.get(t) ?? []), ...ids]));
      }
      // After the pull, so a weight another phone already saved on a routine wins over the copied one. Rows not yet
      // confirmed wait for the next sync: the PC never sends back what this request pushed, so it may hold a weight for
      // them that this phone hasn't seen.
      const unconfirmed = new Set((await db.routine_exercises.where('_dirty').equals(1).toArray()).map((i) => i.id));
      merged.set('routine_exercises', new Set(await fillWeights(db, unconfirmed)));

      for (const [t, rows] of index) {
        const table = tableOf(db, t);
        for (const [id, pushedAt] of rows) {
          // The merge rewrote this row after it was pushed; the server has not seen that version yet.
          if (merged.get(t)?.has(id)) continue;
          const stored = await table.get(id);
          // A changed updated_at means the user edited the row during the request: it must stay dirty.
          if (stored && stored._dirty === 1 && stored.updated_at === pushedAt) {
            await table.update(id, { _dirty: 0 });
            cleaned += 1;
          }
        }
      }
    });
    return { pulled, kept, cleaned };
  }

  async function uploadPhotos(): Promise<number> {
    let uploaded = 0;
    const pending = await db.photos.where('uploaded').equals(0).toArray();
    for (const photo of pending) {
      const id = photo.exercise_id;
      try {
        const ex = await db.exercises.get(id);
        if (!ex || ex.deleted_at !== null || !ex.has_photo) {
          logger.debug('syncService.uploadPhotos', 'skipping photo of missing/deleted exercise', { id });
          continue;
        }
        // setPhoto always touches the exercise, so an unchanged updated_at means the blob wasn't replaced.
        const token = ex.updated_at;
        await api.putPhoto(id, photo.blob);
        const marked = await db.transaction('rw', db.exercises, db.photos, async () => {
          const [nowEx, nowPhoto] = await Promise.all([db.exercises.get(id), db.photos.get(id)]);
          if (!nowEx || !nowPhoto || nowEx.updated_at !== token) return false;
          await db.photos.update(id, { uploaded: 1 });
          return true;
        });
        if (marked) uploaded += 1;
        else logger.debug('syncService.uploadPhotos', 'photo changed during upload; will retry', { id });
      } catch (err) {
        logger.error('syncService.uploadPhotos', err, { id, status: err instanceof SyncError ? err.status : undefined });
      }
    }
    return uploaded;
  }

  async function downloadPhotos(): Promise<number> {
    let downloaded = 0;
    const [exercises, photoIds] = await Promise.all([
      db.exercises.toArray(),
      db.photos.toCollection().primaryKeys(),
    ]);
    const have = new Set(photoIds);
    const wanted = exercises.filter((e) => e.deleted_at === null && e.has_photo && !have.has(e.id));
    for (const ex of wanted) {
      try {
        const blob = await api.getPhoto(ex.id);
        if (!blob) {
          logger.debug('syncService.downloadPhotos', 'server has no photo yet', { id: ex.id });
          continue;
        }
        const stored = await db.transaction('rw', db.exercises, db.photos, async () => {
          const [nowEx, nowPhoto] = await Promise.all([db.exercises.get(ex.id), db.photos.get(ex.id)]);
          // Never clobber a photo the user set while we were downloading.
          if (nowPhoto || !nowEx || !nowEx.has_photo || nowEx.deleted_at !== null) return false;
          await db.photos.put({ exercise_id: ex.id, blob, uploaded: 1 });
          return true;
        });
        if (stored) downloaded += 1;
      } catch (err) {
        logger.error('syncService.downloadPhotos', err, { id: ex.id, status: err instanceof SyncError ? err.status : undefined });
      }
    }
    return downloaded;
  }

  async function run(): Promise<SyncResult> {
    emit({ state: 'syncing', at: nowIso() });
    try {
      // WHY everything again while rows lack a weight: a row this phone pushed without one may have a weight on the PC
      // that was never sent back. Filling it from the exercise would then overwrite it. Ends once all rows are filled.
      const lastSyncedAt = (await lacksWeights(db)) ? null : await meta.get<ISO | null>('last_synced_at', null);
      const { changes, index, count } = await collect();
      logger.debug('syncService.syncNow', 'pushing', { pushed: count, lastSyncedAt });

      const response = await api.sync({ last_synced_at: lastSyncedAt, changes });
      const { pulled, kept, cleaned } = await apply(response.changes, index);
      // Only after the transaction committed: advancing earlier could skip server rows forever.
      await meta.set('last_synced_at', response.server_time);
      logger.debug('syncService.syncNow', 'json sync done', { pushed: count, cleaned, pulled, kept, serverTime: response.server_time });

      const photosUploaded = await uploadPhotos();
      const photosDownloaded = await downloadPhotos();
      const result: SyncResult = { pushed: count, pulled, photosUploaded, photosDownloaded };
      logger.debug('syncService.syncNow', 'sync complete', { ...result });
      emit({ state: 'ok', at: nowIso(), pushed: count, pulled });
      return result;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const offline = err instanceof SyncError && err.status === null;
      logger.error('syncService.syncNow', err, { status: err instanceof SyncError ? err.status : undefined });
      emit({ state: offline ? 'offline' : 'error', at: nowIso(), message });
      throw err;
    }
  }

  return {
    syncNow(): Promise<SyncResult> {
      // WHY: triggers (boot, save, button) can overlap; one request at a time avoids double-pushing.
      if (inFlight) return inFlight;
      inFlight = run().finally(() => {
        inFlight = null;
      });
      return inFlight;
    },

    isSyncing: () => inFlight !== null,

    onStatus(listener: SyncStatusListener): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
