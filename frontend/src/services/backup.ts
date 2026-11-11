import type { DailyRepDB } from '../db/database';
import type { TableName } from '../db/types';
import { todayLocal } from '../lib/dates';
import { logger } from '../lib/logger';

// Record<TableName, true> makes the compiler flag this list if a table is ever added without backup coverage.
const TABLES: Record<TableName, true> = {
  exercises: true,
  routines: true,
  routine_exercises: true,
  workout_sessions: true,
  set_logs: true,
  habits: true,
  habit_logs: true,
  daily_logs: true,
};

export interface BackupFile {
  exported_at: string;
  version: 1;
  tables: Record<TableName, unknown[]>;
}

// WHY: raw rows (soft-deleted and `_dirty` included) so a restore reproduces exactly what sync would
// have pushed. Photos are excluded: they are binary blobs and sync separately from row data.
export async function exportBackup(db: DailyRepDB): Promise<Blob> {
  const names = Object.keys(TABLES) as TableName[];
  const tables = {} as Record<TableName, unknown[]>;
  // One read transaction so the snapshot is consistent across tables.
  await db.transaction('r', names.map((n) => db.table(n)), async () => {
    for (const n of names) tables[n] = await db.table(n).toArray();
  });
  const file: BackupFile = { exported_at: new Date().toISOString(), version: 1, tables };
  return new Blob([JSON.stringify(file)], { type: 'application/json' });
}

export function backupFilename(now: Date): string {
  return `daily-rep-backup-${todayLocal(now)}.json`;
}

function downloadViaAnchor(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function saveBackup(blob: Blob, filename: string): Promise<void> {
  const file = new File([blob], filename, { type: 'application/json' });
  // WHY: iOS Safari ignores <a download> for blobs in many cases; the share sheet reaches Files/AirDrop.
  if (typeof navigator !== 'undefined' && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        logger.debug('saveBackup', 'share sheet cancelled by user');
        return;
      }
      logger.error('saveBackup.share', err, { filename });
    }
  }
  downloadViaAnchor(blob, filename);
}
