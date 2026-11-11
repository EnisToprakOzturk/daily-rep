import type { DailyRepDB } from '../database';
import type { Habit, HabitLog, Local, LocalDate } from '../types';
import { EMPTY_ACTIVITY, newRow, touch } from '../rows';
import { habitLogId } from '../ids';
import { isLive, requireLive } from './live';

export const WORKOUT_HABIT_NAME = 'Workout';

export function createHabitRepo(db: DailyRepDB) {
  async function get(id: string): Promise<Local<Habit>> {
    return requireLive(await db.habits.get(id), 'Habit', id);
  }

  async function liveHabits(): Promise<Local<Habit>[]> {
    return (await db.habits.toArray()).filter(isLive);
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

    create: (name: string) => insert(name, 'check'),

    async rename(id: string, name: string): Promise<Local<Habit>> {
      const next = touch(await get(id), { name });
      await db.habits.put(next);
      return next;
    },

    // Archive instead of delete so past logs and streaks stay intact.
    async archive(id: string): Promise<Local<Habit>> {
      const next = touch(await get(id), { archived: true });
      await db.habits.put(next);
      return next;
    },

    async ensureWorkoutHabit(): Promise<Local<Habit>> {
      // Transaction prevents two concurrent callers (e.g. startup + first session) creating duplicates.
      return db.transaction('rw', db.habits, async () => {
        const existing = (await liveHabits()).find((h) => h.kind === 'workout');
        return existing ?? insert(WORKOUT_HABIT_NAME, 'workout');
      });
    },

    async setDone(habitId: string, date: LocalDate, done: boolean): Promise<Local<HabitLog>> {
      return db.transaction('rw', db.habits, db.habit_logs, async () => {
        await get(habitId);
        const id = habitLogId(habitId, date);
        // Reuse the row (reviving it if tombstoned) so there is never more than one log per (habit, date).
        // The index fallback finds a legacy random-id row: it may already be on the server, where a second
        // row for the same key would violate UNIQUE(habit_id, date) and block sync.
        const existing = (await db.habit_logs.get(id))
          ?? (await db.habit_logs.where('[habit_id+date]').equals([habitId, date]).first());
        const row = existing
          ? touch(existing, { done, deleted_at: null })
          : newRow<HabitLog>({ habit_id: habitId, date, done, ...EMPTY_ACTIVITY }, new Date(), id);
        await db.habit_logs.put(row);
        return row;
      });
    },

    async logsBetween(from: LocalDate, to: LocalDate): Promise<Local<HabitLog>[]> {
      // LocalDate strings are zero-padded, so lexicographic range == chronological range.
      const rows = await db.habit_logs.where('date').between(from, to, true, true).toArray();
      return rows.filter(isLive);
    },
  };
}
