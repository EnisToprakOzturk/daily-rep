import type { Table } from 'dexie';
import type { DailyRepDB } from '../../db/database';
import type { createMetaRepo } from '../../db/repos/metaRepo';
import type { Exercise, ISO, Local, SyncMeta, TableName } from '../../db/types';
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

// The server rejects unknown columns (422), so the local-only flag never leaves the device.
function toWire(row: AnyRow): SyncMeta {
  const copy: Record<string, unknown> = { ...row };
  delete copy._dirty;
  return copy as unknown as SyncMeta;
}

function fromWire(raw: SyncMeta & Record<string, unknown>): SyncMeta & Record<string, unknown> {
  const copy = { ...raw };
  delete copy._dirty;
  // server_updated_at is server bookkeeping; storing it would make our next push fail with 422.
  delete copy.server_updated_at;
  return copy;
}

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
        changes[t] = rows.map(toWire);
        index.set(t, new Map(rows.map((r) => [r.id, r.updated_at])));
        count += rows.length;
      }
    });
    return { changes, index, count };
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
          const incoming = fromWire(raw);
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

      for (const [t, rows] of index) {
        const table = tableOf(db, t);
        for (const [id, pushedAt] of rows) {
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
      const lastSyncedAt = await meta.get<ISO | null>('last_synced_at', null);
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
