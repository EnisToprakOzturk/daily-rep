import type { DailyRepDB } from '../../db/database';
import { logger } from '../../lib/logger';
import type { Table } from 'dexie';
import { TABLES } from './types';

/**
 * Marks every row (tombstones included) and every photo to be sent on the next sync.
 * WHY: after the PC database is restored from an older backup, rows synced since then are already
 * clean on the phone and would never be pushed again. updated_at is kept, so last-writer-wins is unaffected.
 */
export async function markAllForResend(db: DailyRepDB): Promise<number> {
  let count = 0;
  await db.transaction('rw', [...TABLES.map((t) => db[t]), db.photos], async () => {
    for (const t of TABLES) {
      // The 8 tables share only the sync columns; one loose type lets one loop update them all.
      const table = db[t] as unknown as Table<{ _dirty: 0 | 1 }, string>;
      count += await table.toCollection().modify({ _dirty: 1 });
    }
    await db.photos.toCollection().modify({ uploaded: 0 });
  });
  logger.debug('markAllForResend', 'marked rows', { count });
  return count;
}
