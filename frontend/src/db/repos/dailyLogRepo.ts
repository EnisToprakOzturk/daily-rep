import type { DailyRepDB } from '../database';
import type { DailyLog, Local, LocalDate } from '../types';
import { newRow, touch } from '../rows';
import { dailyLogId } from '../ids';
import { isLive } from './live';

export function createDailyLogRepo(db: DailyRepDB) {
  async function find(date: LocalDate): Promise<Local<DailyLog> | undefined> {
    // `date` index is non-unique (tombstones can share it), so pick the live row explicitly.
    return (await db.daily_logs.where('date').equals(date).toArray()).find(isLive);
  }

  return {
    async get(date: LocalDate): Promise<Local<DailyLog> | null> {
      return (await find(date)) ?? null;
    },

    async upsert(date: LocalDate, fields: { sleep_minutes?: number | null; note?: string }): Promise<Local<DailyLog>> {
      return db.transaction('rw', db.daily_logs, async () => {
        const id = dailyLogId(date);
        // Any row for the date is reused, even a tombstone: the server's UNIQUE(date) counts it too. A legacy
        // random-id row (made before deterministic ids) may already be on the server, so it is reused as well.
        const existing = (await db.daily_logs.get(id))
          ?? (await find(date))
          ?? (await db.daily_logs.where('date').equals(date).first());
        const fresh = { sleep_minutes: fields.sleep_minutes ?? null, note: fields.note ?? '' };
        const row = !existing
          ? newRow<DailyLog>({ date, ...fresh }, new Date(), id)
          : existing.deleted_at === null
            ? touch(existing, fields)
            // A revived day starts empty: values the user deleted must not come back with the new edit.
            : touch(existing, { ...fresh, deleted_at: null });
        await db.daily_logs.put(row);
        return row;
      });
    },

    async between(from: LocalDate, to: LocalDate): Promise<Local<DailyLog>[]> {
      const rows = await db.daily_logs.where('date').between(from, to, true, true).toArray();
      return rows.filter(isLive).sort((a, b) => a.date.localeCompare(b.date));
    },
  };
}
