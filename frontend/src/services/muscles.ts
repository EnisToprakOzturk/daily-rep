import type { Exercise, SetLog } from '../db/types';
import { combineLevels, keysAt, MUSCLES, musclesOf, type MuscleKey, type MuscleLevels } from '../lib/muscles';

/** Muscles that are neither main nor helper, in display order. */
export function notCovered(levels: MuscleLevels): MuscleKey[] {
  return MUSCLES.filter((m) => !levels[m.key]).map((m) => m.key);
}

export interface MuscleRow { key: MuscleKey; moves: string[]; sets: number }

const wasDone = (s: SetLog) => [s.reps, s.duration_seconds, s.right_duration_seconds].some((v) => (v ?? 0) > 0);

/** Sets done per main muscle, most first. Muscles that only helped are in levels but have no row. */
export function setsPerMuscle(sets: SetLog[], exercises: Map<string, Exercise>): { rows: MuscleRow[]; levels: MuscleLevels } {
  const rows = new Map<MuscleKey, MuscleRow>();
  const trained: MuscleLevels[] = [];
  for (const set of sets.filter(wasDone)) {
    const ex = exercises.get(set.exercise_id);
    if (!ex) continue;
    const levels = musclesOf(ex);
    trained.push(levels);
    for (const key of keysAt(levels, 'main')) {
      const row = rows.get(key) ?? { key, moves: [], sets: 0 };
      row.sets += 1;
      if (!row.moves.includes(ex.name)) row.moves.push(ex.name);
      rows.set(key, row);
    }
  }
  // Built in display order first: sort() is stable, so ties keep it.
  const inOrder = MUSCLES.flatMap((m) => rows.get(m.key) ?? []);
  return { rows: inOrder.sort((a, b) => b.sets - a.sets), levels: combineLevels(trained) };
}
