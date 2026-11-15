import { describe, expect, it } from 'vitest';
import type { SessionStep } from '../../services/sequencer';
import { groupRemaining } from './format';

const step = (exerciseId: string, setNumber: number, over: Partial<SessionStep> = {}): SessionStep => ({
  routineExerciseId: `item-${exerciseId}`, exerciseId, kind: 'reps', setNumber, totalSets: 3,
  targetReps: 10, targetSeconds: null, restAfterSeconds: 60, supersetGroup: null, ...over,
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
