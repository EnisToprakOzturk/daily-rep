import type { Exercise, Local } from '../../db/types';
import { musclesOf, type MuscleKey, type MuscleLevel } from '../../lib/muscles';

export interface MoveMatch { exercise: Local<Exercise>; level: MuscleLevel | null }

/** Moves for the picker. With a muscle: those where it is main first, then those where it helps. */
export function filterMoves(library: Local<Exercise>[], search: string, muscle: MuscleKey | null): MoveMatch[] {
  const needle = search.trim().toLowerCase();
  const found = library
    .filter((e) => e.name.toLowerCase().includes(needle))
    .map((exercise) => ({ exercise, level: muscle ? musclesOf(exercise)[muscle] ?? null : null }))
    .sort((a, b) => a.exercise.name.localeCompare(b.exercise.name));
  if (!muscle) return found;
  return [...found.filter((m) => m.level === 'main'), ...found.filter((m) => m.level === 'helper')];
}
