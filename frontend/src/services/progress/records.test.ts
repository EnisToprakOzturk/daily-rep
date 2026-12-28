import { describe, expect, it } from 'vitest';
import { newRow } from '../../db/rows';
import type { Exercise, SetLog, WorkoutSession } from '../../db/types';
import { BODYWEIGHT, buildHistories, bucketOf, setValue, type ProgressInput } from './records';

const ex = (name: string, extra: Partial<Exercise> = {}) =>
  newRow<Exercise>({ name, kind: 'reps', notes: '', has_photo: false, weight_kg: null, per_side: false, main_muscles: '', helper_muscles: '', ...extra });
const day = (n: number) => new Date(Date.UTC(2026, 11, 1 + n, 8)).toISOString();
const ses = (n: number, extra: Partial<WorkoutSession> = {}) =>
  newRow<WorkoutSession>({ routine_id: null, started_at: day(n), ended_at: day(n), paused_seconds: 0, ...extra });
const st = (s: WorkoutSession, e: Exercise, extra: Partial<SetLog> = {}) =>
  newRow<SetLog>({
    session_id: s.id, exercise_id: e.id, routine_exercise_id: null, set_number: 1, target_reps: null, target_seconds: null,
    reps: null, duration_seconds: null, rest_taken_seconds: null, completed_at: s.started_at, weight_kg: null,
    right_duration_seconds: null, ...extra,
  });

// One finished workout per inner array, on consecutive days.
function run(e: Exercise, perWorkout: Partial<SetLog>[][]): ProgressInput & { sessions: WorkoutSession[] } {
  const sessions = perWorkout.map((_, i) => ses(i));
  const sets = perWorkout.flatMap((xs, i) => xs.map((x) => st(sessions[i], e, x)));
  return { exercises: [e], sessions, sets };
}
const historyOf = (input: ProgressInput, e: Exercise, opts?: { includeSessionId?: string }) => buildHistories(input, opts).get(e.id);

describe('bucketOf and setValue', () => {
  it('bucketOf rounds to 2 decimals and treats null and 0 as bodyweight', () => {
    expect(bucketOf(null)).toBe(BODYWEIGHT);
    expect(bucketOf(0)).toBe(BODYWEIGHT);
    expect(bucketOf(undefined)).toBe(BODYWEIGHT);
    expect(bucketOf(12.500000001)).toBe(12.5);
  });

  it('per-side hold with no right side uses the left time', () => {
    const e = ex('Side plank', { kind: 'time', per_side: true });
    const s = ses(0);
    expect(setValue(st(s, e, { duration_seconds: 30 }), 'time')).toBe(30);
    expect(setValue(st(s, e, { duration_seconds: 30, right_duration_seconds: 28 }), 'time')).toBe(28);
  });

  it("ignores sets that don't match the exercise kind", () => {
    const e = ex('Pull-up');
    expect(setValue(st(ses(0), e, { duration_seconds: 20 }), 'reps')).toBeNull();
    expect(historyOf(run(e, [[{ duration_seconds: 20 }]]), e)).toBeUndefined();
  });
});

describe('buildHistories', () => {
  it('ignores unfinished and deleted sessions, and deleted sets', () => {
    const e = ex('Pull-up');
    const done = ses(0);
    const open = ses(1, { ended_at: null });
    const gone = { ...ses(2), deleted_at: day(3) };
    const input = {
      exercises: [e], sessions: [done, open, gone],
      sets: [st(done, e, { reps: 8 }), { ...st(done, e, { reps: 20 }), deleted_at: day(3) }, st(open, e, { reps: 9 }), st(gone, e, { reps: 10 })],
    };
    const h = historyOf(input, e)!;
    expect(h.workouts.map((w) => w.sessionId)).toEqual([done.id]);
    expect(h.workouts[0].best.get(BODYWEIGHT)).toBe(8);
  });

  it('includeSessionId counts the open workout', () => {
    const e = ex('Pull-up');
    const done = ses(0);
    const open = ses(1, { ended_at: null });
    const input = { exercises: [e], sessions: [done, open], sets: [st(done, e, { reps: 8 }), st(open, e, { reps: 9 })] };
    const h = historyOf(input, e, { includeSessionId: open.id })!;
    expect(h.workouts.map((w) => w.sessionId)).toEqual([done.id, open.id]);
    expect(h.events).toMatchObject([{ type: 'bucket', sessionId: open.id, value: 9, previous: 8 }, { type: 'workout', value: 9, previous: 8 }]);
  });

  it('two slots of one exercise make one workout', () => {
    const e = ex('Pull-up');
    const input = run(e, [[{ reps: 8, routine_exercise_id: 'slot-a' }, { reps: 6, routine_exercise_id: 'slot-b' }]]);
    const h = historyOf(input, e)!;
    expect(h.workouts).toHaveLength(1);
    expect(h.workouts[0]).toMatchObject({ total: 14, heaviest: null });
    expect(h.workouts[0].best.get(BODYWEIGHT)).toBe(8);
  });

  it('first workout earns no records', () => {
    const e = ex('Pull-up');
    expect(historyOf(run(e, [[{ reps: 10 }]]), e)!.events).toEqual([]);
  });

  it('beating the best is one record with its previous value', () => {
    const e = ex('Pull-up');
    const input = run(e, [[{ reps: 11 }], [{ reps: 12 }, { reps: 13 }]]);
    const bucket = historyOf(input, e)!.events.filter((x) => x.type === 'bucket');
    expect(bucket).toEqual([{ exerciseId: e.id, sessionId: input.sessions[1].id, startedAt: day(1), type: 'bucket', bucket: 0, value: 13, previous: 11 }]);
  });

  it('a tie is not a record', () => {
    const e = ex('Pull-up');
    expect(historyOf(run(e, [[{ reps: 11 }], [{ reps: 11 }]]), e)!.events).toEqual([]);
  });

  it('per weight: first time at a weight is no record, heaviest is', () => {
    const e = ex('Weighted pull-up');
    const h = historyOf(run(e, [[{ reps: 8, weight_kg: 5 }], [{ reps: 3, weight_kg: 10 }]]), e)!;
    expect(h.events).toMatchObject([{ type: 'heaviest', bucket: null, value: 10, previous: 5 }]);
    expect(h.events).toHaveLength(1);
    expect(h.workouts[1].heaviest).toBe(10);
  });

  it('first-ever weighted set is not a heaviest record', () => {
    const e = ex('Pull-up');
    const h = historyOf(run(e, [[{ reps: 12 }], [{ reps: 5, weight_kg: 5 }]]), e)!;
    expect(h.events.filter((x) => x.type === 'heaviest')).toEqual([]);
  });

  it('workout total record adds both sides for per-side holds', () => {
    const e = ex('Side plank', { kind: 'time', per_side: true });
    const h = historyOf(run(e, [
      [{ duration_seconds: 25, right_duration_seconds: 25 }],
      [{ duration_seconds: 30, right_duration_seconds: 28 }],
    ]), e)!;
    expect(h.workouts.map((w) => w.total)).toEqual([50, 58]);
    expect(h.events).toMatchObject([{ type: 'bucket', value: 28, previous: 25 }, { type: 'workout', value: 58, previous: 50 }]);
  });

  it('order is started_at then id', () => {
    const e = ex('Pull-up');
    const late = { ...ses(5), id: 'a' };
    const tieB = { ...ses(1), id: 'b' };
    const tieA = { ...ses(1), id: 'a0' };
    const input = { exercises: [e], sessions: [late, tieB, tieA], sets: [st(late, e, { reps: 9 }), st(tieB, e, { reps: 8 }), st(tieA, e, { reps: 7 })] };
    expect(historyOf(input, e)!.workouts.map((w) => w.sessionId)).toEqual(['a0', 'b', 'a']);
  });

  it('keeps deleted exercises (views decide what to show)', () => {
    const e = { ...ex('Old'), deleted_at: day(9) };
    expect(historyOf(run(e, [[{ reps: 5 }]]), e)).toBeDefined();
  });
});

describe('a weight that was tried but not lifted', () => {
  const heaviestOf = (kind: Exercise['kind'], perWorkout: Partial<SetLog>[][]) => {
    const e = ex('Bench press', { kind });
    const h = historyOf(run(e, perWorkout), e)!;
    return { heaviest: h.workouts.map((w) => w.heaviest), records: h.events.filter((x) => x.type === 'heaviest').map((x) => [x.previous, x.value]) };
  };

  it('is not the heaviest, and earns no record', () => {
    expect(heaviestOf('reps', [[{ reps: 5, weight_kg: 80 }], [{ reps: 5, weight_kg: 80 }, { reps: 0, weight_kg: 100 }]])).toEqual({ heaviest: [80, 80], records: [] });
    expect(heaviestOf('time', [[{ duration_seconds: 30, weight_kg: 10 }], [{ duration_seconds: 0, weight_kg: 20 }]])).toEqual({ heaviest: [10, null], records: [] });
  });
  it('is a record once it is lifted, and does not hide a lighter one before that', () => {
    expect(heaviestOf('reps', [[{ reps: 5, weight_kg: 80 }], [{ reps: 0, weight_kg: 100 }], [{ reps: 3, weight_kg: 90 }], [{ reps: 1, weight_kg: 100 }]]).records)
      .toEqual([[80, 90], [90, 100]]);
  });
});
