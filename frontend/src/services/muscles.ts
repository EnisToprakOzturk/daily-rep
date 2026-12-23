import { MUSCLES, type MuscleKey, type MuscleLevels } from '../lib/muscles';

/** Muscles that are neither main nor helper, in display order. */
export function notCovered(levels: MuscleLevels): MuscleKey[] {
  return MUSCLES.filter((m) => !levels[m.key]).map((m) => m.key);
}
