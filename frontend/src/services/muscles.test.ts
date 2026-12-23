import { describe, expect, it } from 'vitest';
import { MUSCLES, type MuscleLevels } from '../lib/muscles';
import type { Exercise, SetLog } from '../db/types';
import { notCovered, setsPerMuscle } from './muscles';

describe('notCovered', () => {
  it('lists muscles that are neither main nor helper, in display order', () => {
    expect(notCovered({})).toEqual(MUSCLES.map((m) => m.key));
    const all: MuscleLevels = Object.fromEntries(MUSCLES.map((m, i) => [m.key, i % 2 ? 'main' : 'helper']));
    expect(notCovered(all)).toEqual([]);
    expect(notCovered({ ...all, quads: undefined, chest: undefined })).toEqual(['chest', 'quads']);
  });
});

describe('setsPerMuscle', () => {
  const MOVES: Record<string, [name: string, main: string, helper: string]> = {
    pull: ['Pull-up', 'lats', 'biceps'],
    row: ['Row', 'lats,traps', 'biceps'],
    push: ['Push-up', 'chest', 'triceps'],
    plank: ['Plank', 'abs', ''],
    plain: ['Mystery', '', ''],
  };
  const exercises = new Map(Object.entries(MOVES).map(([id, [name, main_muscles, helper_muscles]]) =>
    [id, { id, name, main_muscles, helper_muscles } as Exercise]));
  const set = (exercise_id: string, extra: Partial<SetLog> = {}) =>
    ({ exercise_id, reps: 8, duration_seconds: null, right_duration_seconds: null, ...extra }) as SetLog;
  const times = (n: number, s: SetLog) => Array.from({ length: n }, () => s);

  it('counts sets per main muscle, most first, ties in display order', () => {
    const { rows, levels } = setsPerMuscle([...times(3, set('pull')), ...times(3, set('row')), ...times(3, set('push'))], exercises);
    expect(rows).toEqual([
      { key: 'lats', moves: ['Pull-up', 'Row'], sets: 6 },
      { key: 'traps', moves: ['Row'], sets: 3 },
      { key: 'chest', moves: ['Push-up'], sets: 3 },
    ]);
    expect(levels).toEqual({ lats: 'main', traps: 'main', chest: 'main', biceps: 'helper', triceps: 'helper' });
  });

  it('counts superset partners separately and a per-side hold once', () => {
    const { rows } = setsPerMuscle([
      set('pull'), set('push'), set('pull'),
      set('plank', { reps: null, duration_seconds: 20, right_duration_seconds: 20 }),
    ], exercises);
    expect(rows.map((r) => [r.key, r.sets])).toEqual([['lats', 2], ['chest', 1], ['abs', 1]]);
  });

  it('a set with nothing done counts for nothing, not even on the body', () => {
    const none = [set('pull', { reps: 0 }), set('plank', { reps: null, duration_seconds: 0 })];
    expect(setsPerMuscle(none, exercises)).toEqual({ rows: [], levels: {} });
  });

  it('skips moves that are unknown or have no muscles', () => {
    expect(setsPerMuscle([set('gone'), set('plain')], exercises)).toEqual({ rows: [], levels: {} });
  });
});
