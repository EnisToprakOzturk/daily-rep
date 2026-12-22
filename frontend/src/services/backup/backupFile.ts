import type { DailyRepDB } from '../../db/database';
import type { createMetaRepo } from '../../db/repos/metaRepo';
import { todayLocal } from '../../lib/dates';
import { readBytes } from '../../lib/readBytes';

type MetaRepo = ReturnType<typeof createMetaRepo>;

// Bump only with an upgrade step in restore: every later app version must still read older files.
export const BACKUP_FORMAT = 'daily-rep-backup/1';

export const DATA_TABLES = [
  'exercises', 'routines', 'routine_exercises', 'workout_sessions', 'set_logs', 'habits', 'habit_logs', 'daily_logs',
] as const;
export type DataTable = (typeof DATA_TABLES)[number];

export interface BackupPhoto { exercise_id: string; type: string; data: string }

export interface BackupFile {
  format: string;
  created_at: string;
  app: { build: 'phone' | 'pc' };
  tables: Record<DataTable, Record<string, unknown>[]>;
  photos: BackupPhoto[];
  settings: unknown | null;
}

// WHY chunks: String.fromCharCode(...bytes) with a whole photo overflows the argument limit.
const CHUNK = 0x8000;

export async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await readBytes(blob));
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(binary);
}

export function base64ToBlob(data: string, type: string): Blob {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type });
}

export async function buildBackup(db: DailyRepDB, meta: MetaRepo, now: Date, build: 'phone' | 'pc'): Promise<BackupFile> {
  const tables = {} as BackupFile['tables'];
  for (const name of DATA_TABLES) {
    const rows = (await db.table(name).toArray()) as Record<string, unknown>[];
    // _dirty is this phone's own sync bookkeeping; it means nothing on the device that restores the file.
    tables[name] = rows.map((row) => {
      const copy = { ...row };
      delete copy._dirty;
      return copy;
    });
  }
  const photos: BackupPhoto[] = [];
  for (const p of await db.photos.toArray()) {
    photos.push({ exercise_id: p.exercise_id, type: p.blob.type || 'image/jpeg', data: await blobToBase64(p.blob) });
  }
  // Only settings from meta: the pairing token and sync times belong to this phone and its PC.
  const settings = await meta.get<unknown | null>('settings', null);
  return { format: BACKUP_FORMAT, created_at: now.toISOString(), app: { build }, tables, photos, settings };
}

export function backupFileName(now: Date): string {
  return `daily-rep-backup-${todayLocal(now)}.json`;
}

// A fresh backup makes the copy kept for "Undo last restore" unnecessary, so it is dropped to save space.
export async function recordBackup(meta: MetaRepo, now: Date): Promise<void> {
  await meta.set('last_backup_at', now.toISOString());
  await meta.set('pre_restore_backup', null);
}
