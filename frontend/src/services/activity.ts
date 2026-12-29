import type { DailyRepDB } from '../db/database';
import type { createHabitRepo } from '../db/repos/habitRepo';
import type { ActivityFields, Habit, HabitLog, Local, LocalDate } from '../db/types';
import { EMPTY_ACTIVITY } from '../db/rows';
import { localDayRangeToIso } from '../lib/dates';
import { logger } from '../lib/logger';

export interface ActivityDeps {
  db: DailyRepDB;
  habits: ReturnType<typeof createHabitRepo>;
}

export interface ActivityService {
  today(date: LocalDate): Promise<{ habit: Local<Habit>; log: Local<HabitLog> | null }>;
  tick(date: LocalDate): Promise<void>;
  untick(date: LocalDate): Promise<void>;
  // onlyIfTicked: for late writes (a draft flushed as the editor closes) that must never re-tick an untick.
  update(date: LocalDate, patch: Partial<ActivityFields>, opts?: { onlyIfTicked?: boolean }): Promise<void>;
}

export async function finishedSessionOn(db: DailyRepDB, date: LocalDate): Promise<boolean> {
  const { fromIso, toIso } = localDayRangeToIso(date, date);
  const count = await db.workout_sessions
    .where('started_at').between(fromIso, toIso, true, false)
    .filter((s) => s.deleted_at === null && s.ended_at !== null)
    .count();
  return count > 0;
}

// Owns the rules that span tables: an activity is a workout day, but unticking it must never take back
// a Workout tick that a finished session earned.
export function createActivityService({ db, habits }: ActivityDeps): ActivityService {
  // One transaction per action so the activity log and the Workout log can never disagree.
  const rw = <T>(fn: () => Promise<T>) => db.transaction('rw', [db.habits, db.habit_logs, db.workout_sessions], fn);

  async function tickBoth(date: LocalDate): Promise<void> {
    const [activity, workout] = [await habits.ensureActivityHabit(), await habits.ensureWorkoutHabit()];
    await habits.setDone(activity.id, date, true);
    await habits.setDone(workout.id, date, true);
  }

  return {
    async today(date) {
      const habit = await habits.ensureActivityHabit();
      return { habit, log: await habits.getLog(habit.id, date) };
    },

    tick: (date) => rw(() => tickBoth(date)),

    untick: (date) => rw(async () => {
      const activity = await habits.ensureActivityHabit();
      await habits.setDone(activity.id, date, false, EMPTY_ACTIVITY);
      if (await finishedSessionOn(db, date)) return;
      const workout = await habits.ensureWorkoutHabit();
      const log = await habits.getLog(workout.id, date);
      if (log?.done) await habits.setDone(workout.id, date, false);
      logger.debug('activity.untick', 'unticked activity', { date, workoutUnticked: Boolean(log?.done) });
    }),

    update: (date, patch, opts = {}) => rw(async () => {
      const activity = await habits.ensureActivityHabit();
      if (!(await habits.getLog(activity.id, date))?.done) {
        if (opts.onlyIfTicked) return;
        // The editor only shows on a ticked day, but saving details must still make it a workout day.
        await tickBoth(date);
      }
      await habits.setDone(activity.id, date, true, patch);
    }),
  };
}
