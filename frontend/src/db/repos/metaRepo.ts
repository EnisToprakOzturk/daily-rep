import type { DailyRepDB } from '../database';

export interface Settings { holdCountdown: 3 | 5 | 10; quickRestSeconds: number; weeklyGoal: number }
export type MetaKey = 'last_synced_at' | 'settings' | 'active_session' | 'sync_token' | 'last_backup_at' | 'pre_restore_backup'
  | 'starters_seeded' | 'habit_reorder_known';

export function createMetaRepo(db: DailyRepDB) {
  return {
    // Fallback is explicit so callers never handle undefined for first-run state.
    async get<T>(key: MetaKey, fallback: T): Promise<T> {
      const row = await db.meta.get(key);
      return row === undefined ? fallback : (row.value as T);
    },

    async set<T>(key: MetaKey, value: T): Promise<void> {
      await db.meta.put({ key, value });
    },
  };
}
