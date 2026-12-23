import { describe, expect, it, vi } from 'vitest';
import { makeTestDb } from '../../../test/fixtures';
import { newRow } from '../../db/rows';
import type { Exercise, SetLog, WorkoutSession } from '../../db/types';
import { AppError } from '../../lib/errors';
import { createProgressService } from './progressService';

describe('progressService', () => {
  it('load returns histories from the database', async () => {
    const db = makeTestDb();
    const e = newRow<Exercise>({ name: 'Dips', kind: 'reps', notes: '', has_photo: false, weight_kg: null, per_side: false, main_muscles: '', helper_muscles: '' });
    const s = newRow<WorkoutSession>({ routine_id: null, started_at: '2026-12-01T08:00:00.000Z', ended_at: '2026-12-01T08:30:00.000Z', paused_seconds: 0 });
    const open = newRow<WorkoutSession>({ routine_id: null, started_at: '2026-12-02T08:00:00.000Z', ended_at: null, paused_seconds: 0 });
    const set = (sess: WorkoutSession, reps: number) => newRow<SetLog>({
      session_id: sess.id, exercise_id: e.id, routine_exercise_id: null, set_number: 1, target_reps: null, target_seconds: null,
      reps, duration_seconds: null, rest_taken_seconds: null, completed_at: sess.started_at, weight_kg: null, right_duration_seconds: null,
    });
    await db.exercises.add(e);
    await db.workout_sessions.bulkAdd([s, open]);
    await db.set_logs.bulkAdd([set(s, 10), set(open, 12)]);
    const svc = createProgressService(db);
    expect((await svc.load()).get(e.id)!.workouts).toHaveLength(1);
    expect((await svc.load({ includeSessionId: open.id })).get(e.id)!.events).toMatchObject([{ type: 'bucket', value: 12, previous: 10 }, { type: 'workout', value: 12, previous: 10 }]);
  });

  it('load wraps a database failure in a readable error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const db = makeTestDb();
    vi.spyOn(db.set_logs, 'toArray').mockRejectedValue(new Error('disk gone'));
    const err = await createProgressService(db).load().catch((x: unknown) => x);
    expect(err).toBeInstanceOf(AppError);
    expect((err as Error).message).toBe('Could not load progress: disk gone');
  });
});
