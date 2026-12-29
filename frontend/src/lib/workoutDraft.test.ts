import { describe, expect, it } from 'vitest';
import { sameDraft, withAddedSet, withMove, withoutMove, withoutSet, withSet, workoutMinutes, type WorkoutDraft } from './workoutDraft';
import type { Exercise } from '../db/types';

const ex = (over: Partial<Exercise>) => ({ id: 'x', kind: 'reps', per_side: false, weight_kg: null, ...over }) as Exercise;
const set = (key: string, reps: number) => ({ key, id: key, reps, left: null, right: null, kg: null });
const draft: WorkoutDraft = {
  minutes: 40, loadedIds: ['a', 'b'],
  moves: [{ key: 'm', exerciseId: 'dips', routineExerciseId: null, sets: [set('a', 8), set('b', 6)] }],
};

describe('workoutMinutes', () => {
  const minutes = (ended_at: string | null, paused_seconds = 0) => workoutMinutes({ started_at: '2026-11-11T10:00:00.000Z', ended_at, paused_seconds });
  it('is the length without pauses', () => {
    expect(minutes('2026-11-11T11:00:00.000Z', 600)).toBe(50);
    expect(minutes('2026-11-11T11:00:00.000Z')).toBe(60);
  });
  it('is not known for an unsaved workout, or one saved without a length', () => {
    expect(minutes(null)).toBeNull();
    expect(minutes('2026-11-11T10:00:00.000Z')).toBeNull();
  });
});

describe('workout draft', () => {
  it('an added set copies the last one', () => {
    expect(withAddedSet(draft, 'm').moves[0].sets[2]).toMatchObject({ id: null, reps: 6 });
  });

  it('a move without sets goes away', () => {
    expect(withoutSet(withoutSet(draft, 'm', 'a'), 'm', 'b').moves).toEqual([]);
    expect(withoutMove(draft, 'm').moves).toEqual([]);
  });

  it('a new move starts with one set: reps, seconds, or seconds for each side', () => {
    const first = (e: Partial<Exercise>) => withMove(draft, ex(e)).moves[1].sets[0];
    expect(first({ weight_kg: 20 })).toMatchObject({ reps: 8, left: null, right: null, kg: 20 });
    expect(first({ kind: 'time' })).toMatchObject({ reps: null, left: 30, right: null });
    expect(first({ kind: 'time', per_side: true })).toMatchObject({ left: 30, right: 30 });
  });

  it('adding a move that is already there adds a set to it, so set numbers never clash', () => {
    const next = withMove(draft, ex({ id: 'dips' }));
    expect(next.moves).toHaveLength(1);
    expect(next.moves[0].sets).toHaveLength(3);
  });

  it('knows when nothing really changed', () => {
    expect(sameDraft(draft, withSet(withSet(draft, 'm', 'a', { reps: 9 }), 'm', 'a', { reps: 8 }))).toBe(true);
    expect(sameDraft(draft, withSet(draft, 'm', 'a', { reps: 9 }))).toBe(false);
    expect(sameDraft(draft, withAddedSet(draft, 'm'))).toBe(false);
    expect(sameDraft(draft, { ...draft, minutes: null })).toBe(false);
  });
});
