import type { DailyRepDB } from '../database';
import type { ISO, Local, SetLog, WorkoutSession } from '../types';
import { newRow, softDelete, touch } from '../rows';
import { isLive, requireLive } from './live';

export type SetFields = Omit<SetLog, 'id' | 'updated_at' | 'deleted_at'>;

export function createSessionRepo(db: DailyRepDB) {
  async function get(id: string): Promise<Local<WorkoutSession>> {
    return requireLive(await db.workout_sessions.get(id), 'Session', id);
  }

  async function liveSets(sessionId: string): Promise<Local<SetLog>[]> {
    const rows = await db.set_logs.where('session_id').equals(sessionId).toArray();
    // Logged order: routines interleave exercises and quick workouts restart set numbers per exercise,
    // so set_number alone scrambles them; it only breaks ties between sets stamped in the same instant.
    return rows
      .filter(isLive)
      .sort((a, b) => a.completed_at.localeCompare(b.completed_at) || a.set_number - b.set_number);
  }

  // Bounds are ISO timestamps compared against started_at; newest first for history screens.
  async function list(from?: ISO, to?: ISO): Promise<Local<WorkoutSession>[]> {
    const rows = await db.workout_sessions.orderBy('started_at').reverse().toArray();
    return rows.filter((s) => isLive(s) && (!from || s.started_at >= from) && (!to || s.started_at <= to));
  }

  return {
    async create(routineId: string | null, startedAt: ISO): Promise<Local<WorkoutSession>> {
      const row = newRow<WorkoutSession>({ routine_id: routineId, started_at: startedAt, ended_at: null, paused_seconds: 0 });
      await db.workout_sessions.add(row);
      return row;
    },

    async end(id: string, endedAt: ISO, pausedSeconds = 0): Promise<Local<WorkoutSession>> {
      const next = touch(await get(id), { ended_at: endedAt, paused_seconds: pausedSeconds });
      await db.workout_sessions.put(next);
      return next;
    },

    async discard(id: string): Promise<void> {
      await db.transaction('rw', db.workout_sessions, db.set_logs, async () => {
        const session = await get(id);
        await db.set_logs.bulkPut((await liveSets(id)).map((s) => softDelete(s)));
        await db.workout_sessions.put(softDelete(session));
      });
    },

    async addSet(fields: SetFields): Promise<Local<SetLog>> {
      const row = newRow<SetLog>(fields);
      await db.set_logs.add(row);
      return row;
    },

    async updateSet(id: string, patch: Partial<SetFields>): Promise<Local<SetLog>> {
      const next = touch<SetLog>(requireLive(await db.set_logs.get(id), 'Set', id), patch);
      await db.set_logs.put(next);
      return next;
    },

    // Undo of a set logged by mistake: soft delete, so sync tells the backend it is gone.
    async deleteSet(id: string): Promise<void> {
      const row = requireLive(await db.set_logs.get(id), 'Set', id);
      await db.set_logs.put(softDelete(row));
    },

    setsFor: liveSets,

    list,

    // Rotation follows routines only; a quick workout (routine_id null) must not reset the cycle.
    async lastRoutineSession(): Promise<Local<WorkoutSession> | null> {
      return (await list()).find((s) => s.routine_id !== null) ?? null;
    },
  };
}
