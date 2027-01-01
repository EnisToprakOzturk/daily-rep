import type { DailyRepDB } from '../../db/database';
import { isLive } from '../../db/repos/live';
import { isUntouchedStarter } from '../starters/starterService';

// True when the phone holds anything the user made. What the app adds by itself (starter moves, the Workout and
// Activity habits) doesn't count: a new phone gets it again, so it isn't worth a backup reminder.
export async function hasOwnData(db: DailyRepDB): Promise<boolean> {
  const counts = await Promise.all([
    db.workout_sessions.filter(isLive).count(),
    db.habit_logs.filter(isLive).count(),
    db.daily_logs.filter(isLive).count(),
    db.routines.filter(isLive).count(),
    db.exercises.filter((e) => isLive(e) && !isUntouchedStarter(e)).count(),
    db.habits.filter((h) => isLive(h) && h.kind !== 'workout' && h.kind !== 'activity').count(),
  ]);
  return counts.some((n) => n > 0);
}
