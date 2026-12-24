import type { DailyRepDB } from '../database';
import type { ActivityFields, Habit, HabitLog, Local, LocalDate } from '../types';
import { EMPTY_ACTIVITY, newRow, touch } from '../rows';
import { habitLogId } from '../ids';
import { isLive, requireLive } from './live';
import { reordered } from '../../lib/reorder';

export const WORKOUT_HABIT_NAME = 'Workout';
export const ACTIVITY_HABIT_NAME = 'Activity';

export function createHabitRepo(db: DailyRepDB) {
  async function get(id: string): Promise<Local<Habit>> {
    return requireLive(await db.habits.get(id), 'Habit', id);
  }

  async function liveHabits(): Promise<Local<Habit>[]> {
    return (await db.habits.toArray()).filter(isLive);
  }

  // Workout and Activity are singletons. An archived one still counts, so it is never silently recreated.
  // The transaction stops two concurrent callers (e.g. startup + first tick) from creating duplicates.
  function ensureSingleton(kind: 'workout' | 'activity', name: string): Promise<Local<Habit>> {
    return db.transaction('rw', db.habits, async () => {
      const existing = (await liveHabits()).find((h) => h.kind === kind);
      return existing ?? insert(name, kind);
    });
  }

  async function insert(name: string, kind: Habit['kind']): Promise<Local<Habit>> {
    const position = (await liveHabits()).reduce((m, h) => Math.max(m, h.position + 1), 0);
    const row = newRow<Habit>({ name, kind, archived: false, position });
    await db.habits.add(row);
    return row;
  }

  return {
    async list({ includeArchived }: { includeArchived: boolean }): Promise<Local<Habit>[]> {
      return (await liveHabits())
        .filter((h) => includeArchived || !h.archived)
        .sort((a, b) => a.position - b.position);
    },

    create: (name: string, kind: 'check' | 'bad' = 'check') => insert(name, kind),

    async rename(id: string, name: string): Promise<Local<Habit>> {
      const next = touch(await get(id), { name });
      await db.habits.put(next);
      return next;
    },

    // ids: the habits that change places among themselves, in their new order. Only rows that moved are
    // written, so the rest don't win over another device's edits at the next sync.
    async reorder(ids: string[]): Promise<void> {
      await db.transaction('rw', db.habits, async () => {
        const rows = (await liveHabits()).sort((a, b) => a.position - b.position);
        const before = new Map(rows.map((h) => [h.id, h]));
        const changed = reordered(rows, ids).filter((h) => before.get(h.id)?.position !== h.position);
        await db.habits.bulkPut(changed.map((h) => touch(before.get(h.id)!, { position: h.position })));
      });
    },

    // Archive instead of delete so past logs and streaks stay intact.
    async archive(id: string): Promise<Local<Habit>> {
      const next = touch(await get(id), { archived: true });
      await db.habits.put(next);
      return next;
    },

    ensureWorkoutHabit: () => ensureSingleton('workout', WORKOUT_HABIT_NAME),

    ensureActivityHabit: () => ensureSingleton('activity', ACTIVITY_HABIT_NAME),

    async getLog(habitId: string, date: LocalDate): Promise<Local<HabitLog> | null> {
      const row = (await db.habit_logs.get(habitLogId(habitId, date)))
        ?? (await db.habit_logs.where('[habit_id+date]').equals([habitId, date]).filter(isLive).first());
      return row && isLive(row) ? row : null;
    },

    async setDone(habitId: string, date: LocalDate, done: boolean, patch: Partial<ActivityFields> = {}): Promise<Local<HabitLog>> {
      return db.transaction('rw', db.habits, db.habit_logs, async () => {
        await get(habitId);
        const id = habitLogId(habitId, date);
        // Reuse the row (reviving it if tombstoned) so there is never more than one log per (habit, date).
        // The index fallback finds a legacy random-id row: it may already be on the server, where a second
        // row for the same key would violate UNIQUE(habit_id, date) and block sync.
        const existing = (await db.habit_logs.get(id))
          ?? (await db.habit_logs.where('[habit_id+date]').equals([habitId, date]).first());
        // A revived tombstone starts empty: activity details the user deleted must not come back.
        const base = existing && existing.deleted_at !== null ? EMPTY_ACTIVITY : {};
        const row = existing
          ? touch(existing, { ...base, ...patch, done, deleted_at: null })
          : newRow<HabitLog>({ habit_id: habitId, date, done, ...EMPTY_ACTIVITY, ...patch }, new Date(), id);
        await db.habit_logs.put(row);
        return row;
      });
    },

    // For "last: N days ago" under a bad habit: the most recent day it happened, up to the day shown.
    async lastDoneOnOrBefore(habitId: string, date: LocalDate): Promise<LocalDate | null> {
      const rows = await db.habit_logs.where('habit_id').equals(habitId)
        .filter((l) => isLive(l) && l.done && l.date <= date).toArray();
      return rows.reduce<LocalDate | null>((max, l) => (max === null || l.date > max ? l.date : max), null);
    },

    async logsBetween(from: LocalDate, to: LocalDate): Promise<Local<HabitLog>[]> {
      // LocalDate strings are zero-padded, so lexicographic range == chronological range.
      const rows = await db.habit_logs.where('date').between(from, to, true, true).toArray();
      return rows.filter(isLive);
    },
  };
}
