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
  const rest = step && restSeconds > 0 ? `Rest ${restSeconds}s → ` : '';
  return (
    <div className="session-next" data-testid="next-line">
      <span className="session-next-label">NEXT</span>
      <span>{step ? `${rest}${exerciseName(ex)} ${summary(step)}` : 'Last set'}</span>
    </div>
  );
}
