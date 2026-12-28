import type { SetLog, WorkoutSession } from '../../db/types';
import { toLocalDate } from '../../lib/dates';
import { logger } from '../../lib/logger';
import type { AppServices } from '../container';
import { QUICK_WORKOUT } from '../export/views';
import { recordsBeatenIn, type BeatenRecord } from '../progress/views';
import type { WorkoutPicture } from './picture';
import { workoutPictures } from './workout';

type Needs = Pick<AppServices, 'exercises' | 'routines' | 'progress'>;

/** The same for a workout just finished and one from History, so both always show the same numbers. */
export async function loadWorkoutPictures(
  { exercises, routines, progress }: Needs, session: WorkoutSession, sets: SetLog[], minutes: number | null,
): Promise<WorkoutPicture[]> {
  const [library, routineNames, records] = await Promise.all([
    exercises.listEver(),
    routines.namesEver(),
    // A bonus: a workout is worth sharing without them too. includeSessionId: one just finished isn't saved yet.
    progress.load({ includeSessionId: session.id }).then((hs) => recordsBeatenIn(hs, session.id)).catch((err: unknown): BeatenRecord[] => {
      logger.error('loadWorkoutPictures.records', err, { sessionId: session.id });
      return [];
    }),
  ]);
  const byId = new Map(library.map((e) => [e.id, e]));
  return workoutPictures({
    name: session.routine_id === null ? QUICK_WORKOUT : routineNames.get(session.routine_id) ?? 'Workout',
    date: toLocalDate(session.started_at), minutes, sets, records, exercises: byId,
    nameOf: (id) => byId.get(id)?.name ?? 'Deleted exercise',
  });
}
