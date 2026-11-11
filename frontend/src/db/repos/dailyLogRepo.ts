import type { DailyRepDB } from '../database';
import type { DailyLog, Local, LocalDate } from '../types';
import { newRow, touch } from '../rows';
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
        const existing = await find(date);
        const row = existing
          ? touch(existing, fields)
          : newRow<DailyLog>({ date, sleep_minutes: fields.sleep_minutes ?? null, note: fields.note ?? '' });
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
