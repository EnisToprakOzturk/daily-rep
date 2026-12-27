import type { DailyRepDB } from '../../db/database';
import type { createMetaRepo } from '../../db/repos/metaRepo';
import { effectiveWeight } from '../../lib/weight';
import { fillDefaults } from '../sync/syncService';
import { base64ToBlob, buildBackup, BACKUP_FORMAT, DATA_TABLES, type BackupFile } from './backupFile';

type MetaRepo = ReturnType<typeof createMetaRepo>;

export const NOT_A_BACKUP = "That isn't a Daily Rep backup file.";
export const NEWER_BACKUP = 'This backup is from a newer version of Daily Rep. Open the app once so it updates, then try again.';
const KEEP_UNDO_DAYS = 14;
const DAY_MS = 86_400_000;

export interface BackupSummary { createdAt: string; workouts: number; days: number }
export type ParsedBackup = { ok: true; backup: BackupFile; summary: BackupSummary } | { ok: false; error: string };
interface PreRestore { saved_at: string; backup: BackupFile }

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const fail = (error: string): ParsedBackup => ({ ok: false, error });
const live = (rows: Record<string, unknown>[]) => rows.filter((r) => !r.deleted_at);

function decodes(data: unknown): boolean {
  if (typeof data !== 'string') return false;
  try {
    atob(data);
    return true;
  } catch {
    return false;
  }
}

// Checks the whole file before anything on the phone is touched: a half-good file must change nothing.
export function parseBackup(text: string): ParsedBackup {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    return fail(NOT_A_BACKUP);
  }
  if (!isObj(doc) || typeof doc.format !== 'string') return fail(NOT_A_BACKUP);
  if (doc.format !== BACKUP_FORMAT) {
    const version = /^daily-rep-backup\/(\d+)$/.exec(doc.format);
    return fail(version && Number(version[1]) > 1 ? NEWER_BACKUP : NOT_A_BACKUP);
  }
  if (!isObj(doc.tables) || !Array.isArray(doc.photos) || typeof doc.created_at !== 'string') return fail(NOT_A_BACKUP);
  const tables = doc.tables;
  for (const name of DATA_TABLES) {
    const rows = tables[name];
    if (!Array.isArray(rows)) return fail(NOT_A_BACKUP);
    if (!rows.every((r) => isObj(r) && typeof r.id === 'string' && typeof r.updated_at === 'string')) return fail(NOT_A_BACKUP);
  }
  const photosOk = doc.photos.every((p) => isObj(p) && typeof p.exercise_id === 'string' && typeof p.type === 'string' && decodes(p.data));
  if (!photosOk) return fail(NOT_A_BACKUP);

  const backup = doc as unknown as BackupFile;
  const dates = new Set(
    [...live(backup.tables.daily_logs), ...live(backup.tables.habit_logs)].map((r) => r.date).filter((d) => typeof d === 'string'),
  );
  return {
    ok: true,
    backup,
    summary: { createdAt: backup.created_at, workouts: live(backup.tables.workout_sessions).length, days: dates.size },
  };
}

// One transaction: either the phone holds the whole backup afterwards, or it still holds what it had.
// exactSettings (undo): put settings back exactly, removing them if the copy had none.
async function replaceAll(db: DailyRepDB, meta: MetaRepo, backup: BackupFile, exactSettings = false): Promise<void> {
  // Decoded before the transaction: Dexie ends a transaction that awaits anything but its own tables.
  const photos = backup.photos.map((p) => ({ exercise_id: p.exercise_id, blob: base64ToBlob(p.data, p.type), uploaded: 0 as const }));
  const tables = [...DATA_TABLES.map((name) => db.table(name)), db.photos, db.meta];
  const exerciseById = new Map(backup.tables.exercises.map((e) => [e.id, e]));
  await db.transaction('rw', tables, async () => {
    for (const name of DATA_TABLES) await db.table(name).clear();
    await db.photos.clear();
    for (const name of DATA_TABLES) {
      const rows = backup.tables[name].map((row) => {
        const copy: Record<string, unknown> = { ...row };
        fillDefaults(name, copy);
        // A backup from before routines had weights: each row gets the weight it showed when it was saved.
        if (name === 'routine_exercises') copy.weight_kg ??= effectiveWeight(exerciseById.get(copy.exercise_id as string), null);
        // WHY 1: nothing restored has reached a PC from this phone; a PC backup's sync state means nothing here.
        copy._dirty = 1;
        return copy;
      });
      await db.table(name).bulkPut(rows);
    }
    await db.photos.bulkPut(photos);
    // Only settings come from a file: the pairing token, sync times and an active workout belong to this phone.
    if (backup.settings !== null && backup.settings !== undefined) await meta.set('settings', backup.settings);
    else if (exactSettings) await db.meta.delete('settings');
  });
}

const expired = (copy: PreRestore, now: Date) => now.getTime() - Date.parse(copy.saved_at) > KEEP_UNDO_DAYS * DAY_MS;

export async function applyRestore(db: DailyRepDB, meta: MetaRepo, backup: BackupFile, now: Date): Promise<void> {
  // Owner decision 2026-12-22: a second restore keeps the first undo copy. The restored files are still in
  // iCloud/Drive and can be picked again; the data from before the first restore exists only in this copy.
  const existing = await meta.get<PreRestore | null>('pre_restore_backup', null);
  if (!existing || expired(existing, now)) {
    const previous: PreRestore = { saved_at: now.toISOString(), backup: await buildBackup(db, meta, now, 'phone') };
    await meta.set('pre_restore_backup', previous);
  }
  await replaceAll(db, meta, backup);
}

export async function undoRestore(db: DailyRepDB, meta: MetaRepo): Promise<boolean> {
  const previous = await meta.get<PreRestore | null>('pre_restore_backup', null);
  if (!previous) return false;
  await replaceAll(db, meta, previous.backup, true);
  await meta.set('pre_restore_backup', null);
  return true;
}

// The undo copy is a second full copy of the data; it is dropped after two weeks to give the space back.
export async function expirePreRestore(meta: MetaRepo, now: Date): Promise<void> {
  const previous = await meta.get<PreRestore | null>('pre_restore_backup', null);
  if (!previous) return;
  if (expired(previous, now)) await meta.set('pre_restore_backup', null);
}
