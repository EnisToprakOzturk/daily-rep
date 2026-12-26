import { describe, expect, it } from 'vitest';
import type { SessionStep } from '../../services/sequencer';
import type { SetLog } from '../../db/types';
import { groupBlocks, groupMoves, groupRemaining, holdValue, setsText, targetText } from './format';

const step = (exerciseId: string, setNumber: number, over: Partial<SessionStep> = {}): SessionStep => ({
  routineExerciseId: `item-${exerciseId}`, exerciseId, kind: 'reps', setNumber, totalSets: 3,
  targetReps: 10, targetSeconds: null, restAfterSeconds: 60, supersetGroup: null, perSide: false, ...over,
});

describe('groupMoves', () => {
  const set = (routine_exercise_id: string | null, exercise_id: string, set_number: number) =>
    ({ routine_exercise_id, exercise_id, set_number }) as SetLog;

  it('gathers alternating superset sets per move, in the order each was first done', () => {
    const groups = groupMoves([set('a', 'D', 1), set('b', 'S', 1), set('a', 'D', 2), set('b', 'S', 2)]);
    expect(groups.map((g) => [g.exerciseId, g.sets.map((s) => s.set_number)])).toEqual([['D', [1, 2]], ['S', [1, 2]]]);
  });

  it('keeps a swapped move, and the same move in another slot, apart', () => {
    const groups = groupMoves([set('a', 'D', 1), set('a', 'P', 2), set('c', 'D', 1)]);
    expect(groups.map((g) => [g.routineExerciseId, g.exerciseId])).toEqual([['a', 'D'], ['a', 'P'], ['c', 'D']]);
  });

  it('groups a quick workout by move', () => {
    expect(groupMoves([set(null, 'D', 1), set(null, 'P', 1), set(null, 'D', 2)]).map((g) => g.sets.length)).toEqual([2, 1]);
  });
});

describe('groupRemaining', () => {
  it('one row per move with how many sets are left', () => {
    const groups = groupRemaining([step('P', 2), step('P', 3), step('S', 1)]);
    expect(groups.map((g) => [g.step.exerciseId, g.sets])).toEqual([['P', 2], ['S', 1]]);
  });

  it('superset partners collapse to one row each, in the order they come up', () => {
    const groups = groupRemaining([step('D', 1), step('S', 1), step('D', 2), step('S', 2)]);
    expect(groups.map((g) => [g.step.exerciseId, g.sets])).toEqual([['D', 2], ['S', 2]]);
  });

  it('is empty when nothing remains', () => {
    expect(groupRemaining([])).toEqual([]);
  });
});

describe('groupBlocks', () => {
  const g = (xs: [string, string | null][]) => groupBlocks(xs, ([, grp]) => grp).map((b) => b.map(([n]) => n));

  it('keeps solo items as blocks of one', () => {
    expect(g([['A', null], ['B', null]])).toEqual([['A'], ['B']]);
  });

  it('puts neighbours sharing a superset group in one block', () => {
    expect(g([['A', null], ['D', 'x'], ['S', 'x'], ['C', null]])).toEqual([['A'], ['D', 'S'], ['C']]);
  });

  it('two different supersets back to back stay apart', () => {
    expect(g([['D', 'x'], ['S', 'x'], ['P', 'y'], ['Q', 'y']])).toEqual([['D', 'S'], ['P', 'Q']]);
  });

  it('is empty for no items', () => {
    expect(groupBlocks([], () => null)).toEqual([]);
  });
});

describe('setsText', () => {
  const log = (over: Partial<SetLog>): SetLog => ({
    id: 'x', updated_at: '', deleted_at: null, session_id: 's', exercise_id: 'e', routine_exercise_id: null,
    set_number: 1, target_reps: null, target_seconds: null, reps: null, duration_seconds: null,
    rest_taken_seconds: null, completed_at: '', weight_kg: null, right_duration_seconds: null, ...over,
  });

  it('per-side holds show left / right', () => {
    expect(setsText([log({ duration_seconds: 30, right_duration_seconds: 28 }), log({ duration_seconds: 30, right_duration_seconds: 30 })]))
      .toBe('30s / 28s · 30s / 30s');
    expect(setsText([log({ duration_seconds: 30, right_duration_seconds: 30 }), log({ duration_seconds: 30, right_duration_seconds: 30 })]))
      .toBe('2 × 30s / 30s');
  });

  it('joins the sets of a move with one unit', () => {
    expect(setsText([log({ reps: 10 }), log({ reps: 8 })])).toBe('10 · 8 reps');
    expect(setsText([log({ duration_seconds: 30 }), log({ duration_seconds: 25 })])).toBe('30s · 25s');
  });

  it('identical sets collapse to "N × value"', () => {
    const fives = [8, 8, 8, 8, 8].map((reps) => log({ reps }));
    expect(setsText(fives)).toBe('5 × 8 reps');
    expect(setsText([log({ duration_seconds: 30 }), log({ duration_seconds: 30 })])).toBe('2 × 30s');
    expect(setsText([log({ reps: 8, weight_kg: 20 }), log({ reps: 8, weight_kg: 20 })])).toBe('2 × 8 reps @ 20 kg');
  });

  it('a single set has no "1 ×"', () => {
    expect(setsText([log({ reps: 8 })])).toBe('8 reps');
  });

  it('shows the weight once when it never changed, per set when it did', () => {
    expect(setsText([log({ reps: 10, weight_kg: 20 }), log({ reps: 8, weight_kg: 20 })])).toBe('10 · 8 reps @ 20 kg');
    expect(setsText([log({ reps: 10, weight_kg: 20 }), log({ reps: 8, weight_kg: 22.5 })])).toBe('10 reps @ 20 kg · 8 reps @ 22.5 kg');
  });
});

describe('targetText', () => {
  it('adds "per side" for a per-side exercise', () => {
    expect(targetText(step('P', 1, { targetReps: 5, perSide: true }))).toBe('5 reps per side');
    expect(targetText(step('S', 1, { kind: 'time', targetReps: null, targetSeconds: 30, perSide: true }))).toBe('30s per side');
  });

  it('stays plain otherwise', () => {
    expect(targetText(step('P', 1))).toBe('10 reps');
  });
});

describe('holdValue', () => {
  it('shows one time, or left / right for a per-side hold', () => {
    expect(holdValue({ duration_seconds: 30, right_duration_seconds: null })).toBe('30s');
    expect(holdValue({ duration_seconds: 30, right_duration_seconds: 28 })).toBe('30s / 28s');
  });

  it('treats a missing right side (older rows) as a single time', () => {
    expect(holdValue({ duration_seconds: 12 } as never)).toBe('12s');
  });
});
