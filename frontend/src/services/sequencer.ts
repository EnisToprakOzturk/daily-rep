import type { Exercise, RoutineExercise } from '../db/types';
import { NotFoundError } from '../lib/errors';

export interface SessionStep {
  routineExerciseId: string | null;
  exerciseId: string;
  kind: 'reps' | 'time';
  setNumber: number;
  totalSets: number;
  targetReps: number | null;
  targetSeconds: number | null;
  restAfterSeconds: number;
  supersetGroup: string | null;
  // Per-side exercise: targets count each side, and a timed set runs left, then right.
  perSide: boolean;
}

// Consecutive items sharing a non-null superset_group form one block; everything else is a block of one.
function toBlocks(items: RoutineExercise[]): RoutineExercise[][] {
  const blocks: RoutineExercise[][] = [];
  for (const item of items) {
    const prev = blocks[blocks.length - 1];
    if (item.superset_group !== null && prev && prev[0].superset_group === item.superset_group) {
      prev.push(item);
    } else {
      blocks.push([item]);
    }
  }
  return blocks;
}

export function buildSteps(items: RoutineExercise[], exercises: Map<string, Exercise>): SessionStep[] {
  const active = items.filter(i => i.deleted_at === null).sort((a, b) => a.position - b.position);

  // WHY: fail loudly; silently skipping an exercise would corrupt the session and its rest attribution.
  for (const item of active) {
    if (!exercises.has(item.exercise_id)) {
      throw new NotFoundError(`Exercise ${item.exercise_id} not found for routine item ${item.id}`);
    }
  }

  const steps: SessionStep[] = [];
  for (const block of toBlocks(active)) {
    // WHY: the editor enforces equal sets in a superset; max keeps every set if data disagrees anyway.
    const rounds = Math.max(...block.map(i => i.target_sets));
    for (let round = 1; round <= rounds; round++) {
      const present = block.filter(i => i.target_sets >= round);
      present.forEach((item, idx) => {
        const isLastInRound = idx === present.length - 1;
        steps.push({
          routineExerciseId: item.id,
          exerciseId: item.exercise_id,
          kind: exercises.get(item.exercise_id)!.kind,
          setNumber: round,
          totalSets: item.target_sets,
          targetReps: item.target_reps,
          targetSeconds: item.target_seconds,
          // WHY: rest only after the whole round, so partners in a superset go back to back.
          restAfterSeconds: isLastInRound ? item.rest_seconds : 0,
          supersetGroup: item.superset_group,
          perSide: exercises.get(item.exercise_id)!.per_side ?? false,
        });
      });
    }
  }

  // WHY: no rest after the final set; the session simply ends.
  if (steps.length > 0) steps[steps.length - 1].restAfterSeconds = 0;
  return steps;
}
