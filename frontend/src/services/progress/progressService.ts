import type { DailyRepDB } from '../../db/database';
import { AppError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { buildHistories, type ExerciseHistory } from './records';

export interface ProgressService {
  // includeSessionId: the summary's workout, which isn't ended yet but must count.
  load(opts?: { includeSessionId?: string }): Promise<Map<string, ExerciseHistory>>;
}

// Reads everything at once and derives records in memory: even years of sets are a few tens of
// thousands of rows, and reading them whole keeps the record rules in one pure, tested place.
export function createProgressService(db: DailyRepDB): ProgressService {
  return {
    async load(opts = {}) {
      try {
        const [exercises, sessions, sets] = await Promise.all([
          db.exercises.toArray(), db.workout_sessions.toArray(), db.set_logs.toArray(),
        ]);
        const histories = buildHistories({ exercises, sessions, sets }, opts);
        logger.debug('progressService.load', 'progress derived', {
          exercises: exercises.length, sessions: sessions.length, sets: sets.length, withHistory: histories.size,
          includeSessionId: opts.includeSessionId ?? null,
        });
        return histories;
      } catch (err) {
        logger.error('progressService.load', err);
        throw new AppError('progress_load', `Could not load progress: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
  };
}
