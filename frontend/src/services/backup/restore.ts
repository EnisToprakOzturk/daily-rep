import type { DailyRepDB } from '../../db/database';
import type { createMetaRepo } from '../../db/repos/metaRepo';
import { parseLocalDate, todayLocal } from '../../lib/dates';
import { effectiveWeight } from '../../lib/weight';
import { fillDefaults } from '../sync/syncService';
import { base64ToBlob, buildBackup, BACKUP_FORMAT, DATA_TABLES, type BackupFile, type DataTable } from './backupFile';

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

const isText = (v: unknown): boolean => typeof v === 'string';
// Written back and compared, because Date quietly turns 31 February into 3 March.
const isDay = (v: unknown): boolean => typeof v === 'string' && todayLocal(parseLocalDate(v)) === v;
// ISO only: started_at is searched and sorted as text, so another readable format would never be found.
const isTimestamp = (v: unknown): boolean => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v) && !Number.isNaN(Date.parse(v));

// The fields rows are looked up by. A bad one gives a row no screen finds, or a date that crashes the one that does.
const LOOKUP_FIELDS: Partial<Record<DataTable, Record<string, (v: unknown) => boolean>>> = {
  routine_exercises: { routine_id: isText },
  workout_sessions: { started_at: isTimestamp },
  set_logs: { session_id: isText },
  habit_logs: { habit_id: isText, date: isDay },
  daily_logs: { date: isDay },
};

function rowOk(name: DataTable, row: unknown): boolean {
  if (!isObj(row) || !isText(row.id) || !isText(row.updated_at)) return false;
  return Object.entries(LOOKUP_FIELDS[name] ?? {}).every(([field, ok]) => ok(row[field]));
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
    if (!rows.every((r) => rowOk(name, r))) return fail(NOT_A_BACKUP);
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
// undoCopy is saved in the same transaction, so a failed restore never leaves one behind with nothing to undo.
async function replaceAll(
  db: DailyRepDB, meta: MetaRepo, backup: BackupFile,
  { exactSettings = false, undoCopy }: { exactSettings?: boolean; undoCopy?: PreRestore } = {},
): Promise<void> {
  // Decoded before the transaction: Dexie ends a transaction that awaits anything but its own tables.
  const photos = backup.photos.map((p) => ({ exercise_id: p.exercise_id, blob: base64ToBlob(p.data, p.type), uploaded: 0 as const }));
  const tables = [...DATA_TABLES.map((name) => db.table(name)), db.photos, db.meta];
  const exerciseById = new Map(backup.tables.exercises.map((e) => [e.id, e]));
  await db.transaction('rw', tables, async () => {
    if (undoCopy) await meta.set('pre_restore_backup', undoCopy);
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

// An unreadable saved_at counts as expired: compared as NaN it never would be, and the copy would stay forever.
function expired(copy: PreRestore, now: Date): boolean {
  const age = now.getTime() - Date.parse(copy.saved_at);
  return Number.isNaN(age) || age > KEEP_UNDO_DAYS * DAY_MS;
}

export async function applyRestore(db: DailyRepDB, meta: MetaRepo, backup: BackupFile, now: Date): Promise<void> {
  // Owner decision 2026-12-22: a second restore keeps the first undo copy. The restored files are still in
  // iCloud/Drive and can be picked again; the data from before the first restore exists only in this copy.
  const existing = await meta.get<PreRestore | null>('pre_restore_backup', null);
  const undoCopy: PreRestore | undefined = !existing || expired(existing, now)
    ? { saved_at: now.toISOString(), backup: await buildBackup(db, meta, now, 'phone') }
    : undefined;
  await replaceAll(db, meta, backup, { undoCopy });
}

export async function undoRestore(db: DailyRepDB, meta: MetaRepo): Promise<boolean> {
  const previous = await meta.get<PreRestore | null>('pre_restore_backup', null);
  if (!previous) return false;
  await replaceAll(db, meta, previous.backup, { exactSettings: true });
  await meta.set('pre_restore_backup', null);
  return true;
}

// The undo copy is a second full copy of the data; it is dropped after two weeks to give the space back.
export async function expirePreRestore(meta: MetaRepo, now: Date): Promise<void> {
  const previous = await meta.get<PreRestore | null>('pre_restore_backup', null);
  if (!previous) return;
  if (expired(previous, now)) await meta.set('pre_restore_backup', null);
}
