import { describe, expect, it } from 'vitest';
import type { SessionStep } from '../../services/sequencer';
import { groupRemaining } from './format';

const step = (exerciseId: string, setNumber: number, over: Partial<SessionStep> = {}): SessionStep => ({
  routineExerciseId: `item-${exerciseId}`, exerciseId, kind: 'reps', setNumber, totalSets: 3,
  targetReps: 10, targetSeconds: null, restAfterSeconds: 60, supersetGroup: null, ...over,
});

describe('groupRemaining', () => {
  it('merges consecutive sets of the same exercise into one row', () => {
    const groups = groupRemaining([step('P', 2), step('P', 3), step('S', 1)]);
    expect(groups.map((g) => [g.step.exerciseId, g.fromSet, g.toSet])).toEqual([['P', 2, 3], ['S', 1, 1]]);
  });

  it('keeps superset partners interleaved, one row each', () => {
    const groups = groupRemaining([step('D', 1), step('S', 1), step('D', 2)]);
    expect(groups.map((g) => g.step.exerciseId)).toEqual(['D', 'S', 'D']);
  });

  it('is empty when nothing remains', () => {
    expect(groupRemaining([])).toEqual([]);
  });
});
