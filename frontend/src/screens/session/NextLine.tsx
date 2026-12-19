import type { SessionStep } from '../../services/sequencer';
import { exerciseName, useExercise } from './exerciseHooks';

function summary(step: SessionStep): string {
  const target = step.kind === 'reps' ? `${step.targetReps ?? '?'}` : `${step.targetSeconds ?? '?'}s`;
  return `${step.totalSets} × ${target}`;
}

// Deliberately text only: the big photo of the next exercise belongs to the rest screen, where
// there is time to look at it; during a set it would compete with the current exercise.
// restSeconds is the rest after the current set: when there is one, it comes before the next move.
export default function NextLine({ step, quick, restSeconds }: { step: SessionStep | undefined; quick: boolean; restSeconds: number }) {
  const ex = useExercise(step?.exerciseId);
  if (quick) return null;
  if (!step) return <p className="session-next" data-testid="next-line">Last set</p>;
  const rest = restSeconds > 0 ? `rest ${restSeconds}s, then ` : '';
  return (
    <p className="session-next" data-testid="next-line">
      Next: {rest}<strong>{exerciseName(ex)}</strong> {summary(step)}
    </p>
  );
}
