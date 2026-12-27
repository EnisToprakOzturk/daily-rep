import { describe, it, expect } from 'vitest';
import { buildSteps } from './sequencer';
import { NotFoundError } from '../lib/errors';
import type { Exercise, RoutineExercise } from '../db/types';

const DIPS = 'ex-dips', PIKE = 'ex-pike', PULL = 'ex-pull', LSIT = 'ex-lsit';
const meta = { updated_at: '2026-01-01T00:00:00Z', deleted_at: null };

const ex = (id: string, kind: 'reps' | 'time'): Exercise =>
  ({ id, name: id, kind, notes: '', has_photo: false, weight_kg: null, per_side: false, main_muscles: '', helper_muscles: '', ...meta });
const exMap = new Map<string, Exercise>([
  [DIPS, ex(DIPS, 'reps')], [PIKE, ex(PIKE, 'reps')], [PULL, ex(PULL, 'reps')], [LSIT, ex(LSIT, 'time')],
]);

const item = (p: Partial<RoutineExercise> & { id: string; exercise_id: string; position: number }): RoutineExercise => ({
  routine_id: 'r1', target_sets: 3, target_reps: 8, target_seconds: null, rest_seconds: 60, superset_group: null, weight_kg: null, ...meta, ...p,
});

const items = (): RoutineExercise[] => [
  item({ id: 'i1', exercise_id: DIPS, position: 0, target_sets: 4, target_reps: 10, rest_seconds: 90 }),
  item({ id: 'i2', exercise_id: PIKE, position: 1, target_sets: 3, target_reps: 8, rest_seconds: 0, superset_group: 'A' }),
  item({ id: 'i3', exercise_id: PULL, position: 2, target_sets: 3, target_reps: 6, rest_seconds: 120, superset_group: 'A' }),
  item({ id: 'i4', exercise_id: LSIT, position: 3, target_sets: 3, target_reps: null, target_seconds: 20, rest_seconds: 60 }),
];

describe('buildSteps', () => {
  it('builds the spec example', () => {
    const s = buildSteps(items(), exMap);
    expect(s).toHaveLength(13);
    expect(s.slice(0, 4).map(x => x.restAfterSeconds)).toEqual([90, 90, 90, 90]);
    expect(s.slice(4, 10).map(x => [x.exerciseId, x.setNumber, x.restAfterSeconds]))
      .toEqual([[PIKE, 1, 0], [PULL, 1, 120], [PIKE, 2, 0], [PULL, 2, 120], [PIKE, 3, 0], [PULL, 3, 120]]);
    expect(s.slice(10).map(x => x.restAfterSeconds)).toEqual([60, 60, 0]);
  });

  it('fills kind, targets, totals and ids', () => {
    const s = buildSteps(items(), exMap);
    expect(s[0]).toEqual({
      routineExerciseId: 'i1', exerciseId: DIPS, kind: 'reps', setNumber: 1, totalSets: 4,
      targetReps: 10, targetSeconds: null, restAfterSeconds: 90, supersetGroup: null, perSide: false,
    });
    expect(s[4].supersetGroup).toBe('A');
    expect(s[10]).toMatchObject({ kind: 'time', targetReps: null, targetSeconds: 20 });
  });

  it('carries perSide from the exercise', () => {
    const map = new Map(exMap);
    map.set(LSIT, { ...ex(LSIT, 'time'), per_side: true });
    const s = buildSteps(items(), map);
    expect(s[10].perSide).toBe(true);
    expect(s[0].perSide).toBe(false);
  });

  it('sorts by position', () => {
    const shuffled = items().reverse();
    expect(buildSteps(shuffled, exMap)[0].exerciseId).toBe(DIPS);
  });

  it('ignores soft-deleted items', () => {
    const list = items();
    list[0] = { ...list[0], deleted_at: '2026-02-01T00:00:00Z' };
    const s = buildSteps(list, exMap);
    expect(s).toHaveLength(9);
    expect(s[0].exerciseId).toBe(PIKE);
  });

  it('throws NotFoundError naming a missing exercise', () => {
    const m = new Map(exMap); m.delete(PULL);
    expect(() => buildSteps(items(), m)).toThrow(NotFoundError);
    expect(() => buildSteps(items(), m)).toThrow(PULL);
  });

  it('uses max sets in a superset; rest goes on last present member', () => {
    const list = [
      item({ id: 'a', exercise_id: PIKE, position: 0, target_sets: 3, rest_seconds: 0, superset_group: 'A' }),
      item({ id: 'b', exercise_id: PULL, position: 1, target_sets: 2, rest_seconds: 100, superset_group: 'A' }),
    ];
    const s = buildSteps(list, exMap);
    expect(s.map(x => [x.exerciseId, x.setNumber, x.restAfterSeconds])).toEqual([
      [PIKE, 1, 0], [PULL, 1, 100], [PIKE, 2, 0], [PULL, 2, 100], [PIKE, 3, 0],
    ]);
  });

  it('rest on the last present member uses that member own rest', () => {
    const list = [
      item({ id: 'a', exercise_id: PIKE, position: 0, target_sets: 3, rest_seconds: 45, superset_group: 'A' }),
      item({ id: 'b', exercise_id: PULL, position: 1, target_sets: 2, rest_seconds: 100, superset_group: 'A' }),
    ];
    const s = buildSteps(list, exMap);
    expect(s[4].restAfterSeconds).toBe(0); // final step
    expect(s[2].restAfterSeconds).toBe(0);
  });

  it('adjacent different groups and ungrouped items stay separate blocks', () => {
    const list = [
      item({ id: 'a', exercise_id: PIKE, position: 0, target_sets: 2, rest_seconds: 10, superset_group: 'A' }),
      item({ id: 'b', exercise_id: PULL, position: 1, target_sets: 2, rest_seconds: 20, superset_group: 'B' }),
    ];
    expect(buildSteps(list, exMap).map(x => x.exerciseId)).toEqual([PIKE, PIKE, PULL, PULL]);
  });

  it('returns [] for no items', () => {
    expect(buildSteps([], exMap)).toEqual([]);
  });
});
