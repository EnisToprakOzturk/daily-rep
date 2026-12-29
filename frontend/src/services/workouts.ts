import type { DailyRepDB } from '../db/database';
import type { createHabitRepo } from '../db/repos/habitRepo';
import type { createSessionRepo } from '../db/repos/sessionRepo';
import { requireLive } from '../db/repos/live';
import { toLocalDate } from '../lib/dates';
import { ValidationError } from '../lib/errors';
import { logger } from '../lib/logger';
import { finishedSessionOn } from './activity';

export interface WorkoutDeps {
  db: DailyRepDB;
  habits: ReturnType<typeof createHabitRepo>;
  sessions: ReturnType<typeof createSessionRepo>;
  // The workout the live screen is on, saved or not; null when there is none.
  openSessionId: () => string | null;
  // Lets the sync layer react without this service importing sync.
  onDeleted?: () => void;
}

export interface WorkoutService {
  remove(sessionId: string): Promise<void>;
}

export function createWorkoutService({ db, habits, sessions, openSessionId, onDeleted }: WorkoutDeps): WorkoutService {
  return {
    async remove(sessionId) {
      // One transaction, so the workout and the Workout tick it earned can never disagree.
      await db.transaction('rw', [db.workout_sessions, db.set_logs, db.habits, db.habit_logs], async () => {
        const session = requireLive(await db.workout_sessions.get(sessionId), 'Session', sessionId);
        // The live workout screen still writes to this one, so it must be finished or discarded there.
        if (openSessionId() === sessionId) throw new ValidationError(`Workout ${sessionId} is still open; finish it on the workout screen`);
        await sessions.discard(sessionId);
        // Never saved, so it never earned a tick: one on that day was made by hand.
        if (session.ended_at === null) {
          logger.debug('workouts.remove', 'unsaved workout deleted', { sessionId });
          return;
        }

        // Same day rule as save: the day the workout started, even if it ran past midnight.
        const date = toLocalDate(session.started_at);
        const activity = await habits.ensureActivityHabit();
        const dayStillCounts = (await finishedSessionOn(db, date)) || Boolean((await habits.getLog(activity.id, date))?.done);
        if (!dayStillCounts) {
          const workout = await habits.ensureWorkoutHabit();
          if ((await habits.getLog(workout.id, date))?.done) await habits.setDone(workout.id, date, false);
        }
        logger.debug('workouts.remove', 'workout deleted', { sessionId, date, dayStillCounts });
      });
      onDeleted?.();
    },
  };
}
