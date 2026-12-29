import type { DailyRepDB } from '../db/database';
import type { createHabitRepo } from '../db/repos/habitRepo';
import type { createSessionRepo } from '../db/repos/sessionRepo';
import { requireLive } from '../db/repos/live';
import { newRow, softDelete, touch } from '../db/rows';
import type { Local, SetLog, WorkoutSession } from '../db/types';
import { toLocalDate } from '../lib/dates';
import { ValidationError } from '../lib/errors';
import { logger } from '../lib/logger';
import { valuesOf, workoutMinutes, type DraftSet, type WorkoutDraft } from '../lib/workoutDraft';
import { finishedSessionOn } from './activity';

export interface WorkoutDeps {
  db: DailyRepDB;
  habits: ReturnType<typeof createHabitRepo>;
  sessions: ReturnType<typeof createSessionRepo>;
  // The workout the live screen is on, saved or not; null when there is none.
  openSessionId: () => string | null;
  // Lets the sync layer react without this service importing sync.
  onChanged?: () => void;
}

export interface WorkoutService {
  remove(sessionId: string): Promise<void>;
  // All of the draft or none of it. Routines, exercises and the Workout tick stay as they are.
  saveEdit(sessionId: string, draft: WorkoutDraft): Promise<WorkoutSession>;
}

const fieldsOf = (s: DraftSet): Pick<SetLog, 'reps' | 'duration_seconds' | 'right_duration_seconds' | 'weight_kg'> => ({
  reps: s.reps, duration_seconds: s.left, right_duration_seconds: s.right, weight_kg: s.kg,
});

function sameValues(row: SetLog, s: DraftSet): boolean {
  const old = valuesOf(row);
  return old.reps === s.reps && old.left === s.left && old.right === s.right && old.kg === s.kg;
}

const plusSeconds = (iso: string, seconds: number): string => new Date(Date.parse(iso) + seconds * 1000).toISOString();

export function createWorkoutService({ db, habits, sessions, openSessionId, onChanged }: WorkoutDeps): WorkoutService {
  // The rows to write so the sets match the draft. Only what changed: an untouched row must not win over another
  // phone's edit at the next sync.
  function changedSets(session: WorkoutSession, rows: Local<SetLog>[], draft: WorkoutDraft): Local<SetLog>[] {
    const byId = new Map(rows.map((r) => [r.id, r]));
    const loaded = new Set(draft.loadedIds);
    const kept = new Set(draft.moves.flatMap((m) => m.sets.map((s) => s.id)));
    const out = rows.filter((r) => loaded.has(r.id) && !kept.has(r.id)).map((r) => softDelete(r));
    const lastAt = rows.reduce((max, r) => (r.completed_at > max ? r.completed_at : max), session.started_at);
    let newMoves = 0;

    for (const move of draft.moves) {
      const before = rows.filter((r) => loaded.has(r.id) && r.exercise_id === move.exerciseId && r.routine_exercise_id === move.routineExerciseId);
      const last: Local<SetLog> | undefined = before[before.length - 1];
      // Sets are shown in time order, so a new set takes its move's time and a new move goes after everything.
      const completedAt = last?.completed_at ?? plusSeconds(lastAt, ++newMoves);
      // Numbers with a gap (a skipped set) are real; only a move that gained or lost a set is counted again.
      const renumber = move.sets.length !== before.length || move.sets.some((s) => s.id === null);
      move.sets.forEach((s, i) => {
        if (s.id === null) {
          out.push(newRow<SetLog>({
            session_id: session.id, exercise_id: move.exerciseId, routine_exercise_id: move.routineExerciseId, set_number: i + 1,
            target_reps: last?.target_reps ?? null, target_seconds: last?.target_seconds ?? null, rest_taken_seconds: null,
            completed_at: completedAt, ...fieldsOf(s),
          }));
          return;
        }
        const row = requireLive(byId.get(s.id), 'Set', s.id);
        const set_number = renumber ? i + 1 : row.set_number;
        if (!sameValues(row, s) || set_number !== row.set_number) out.push(touch<SetLog>(row, { ...fieldsOf(s), set_number }));
      });
    }
    return out;
  }

  return {
    async saveEdit(sessionId, draft) {
      if (draft.moves.every((m) => m.sets.length === 0)) throw new ValidationError('A workout needs at least one set');
      const saved = await db.transaction('rw', [db.workout_sessions, db.set_logs], async () => {
        const session = requireLive(await db.workout_sessions.get(sessionId), 'Session', sessionId);
        if (openSessionId() === sessionId) throw new ValidationError(`Workout ${sessionId} is still open; finish it on the workout screen`);
        if (session.ended_at === null) throw new ValidationError(`Workout ${sessionId} is not saved, so it can't be edited`);

        const changed = changedSets(session, await sessions.setsFor(sessionId), draft);
        await db.set_logs.bulkPut(changed);
        logger.debug('workouts.saveEdit', 'workout edited', { sessionId, sets: changed.length, minutes: draft.minutes });
        if (draft.minutes === workoutMinutes(session)) return session;
        const next = touch<WorkoutSession>(session, {
          ended_at: plusSeconds(session.started_at, (draft.minutes ?? 0) * 60 + (session.paused_seconds ?? 0)),
        });
        await db.workout_sessions.put(next);
        return next;
      });
      onChanged?.();
      return saved;
    },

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
      onChanged?.();
    },
  };
}
