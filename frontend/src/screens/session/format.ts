import type { SessionStep } from '../../services/sequencer';

const pad = (n: number): string => String(n).padStart(2, '0');

export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

// "10 reps" / "20s", or '' in a quick workout where there is no target.
export function targetText(step: SessionStep): string {
  if (step.kind === 'reps') return step.targetReps === null ? '' : `${step.targetReps} reps`;
  return step.targetSeconds === null ? '' : `${step.targetSeconds}s`;
}

// Quick workouts have no planned total (totalSets 0), so only the running number is shown.
export function setLabel(step: SessionStep): string {
  return step.totalSets > 0 ? `Set ${step.setNumber} of ${step.totalSets}` : `Set ${step.setNumber}`;
}

// "Target 10 reps · Rest 90s". Rest 0 between superset partners reads "Superset"; the final step
// has rest 0 too but nothing follows it, so neither is shown.
export function targetLine(step: SessionStep, isFinal: boolean): string {
  const target = targetText(step);
  const parts: string[] = target ? [`Target ${target}`] : [];
  if (step.restAfterSeconds > 0) parts.push(`Rest ${step.restAfterSeconds}s`);
  else if (!isFinal && step.supersetGroup !== null) parts.push('Superset');
  return parts.join(' · ');
}

export interface RemainingGroup { step: SessionStep; fromSet: number; toSet: number }

// Consecutive sets of the same routine slot read as one row ("sets 2–4"); superset partners alternate,
// so they stay separate rows in the order they will be done.
export function groupRemaining(steps: SessionStep[]): RemainingGroup[] {
  const groups: RemainingGroup[] = [];
  for (const step of steps) {
    const last = groups[groups.length - 1];
    if (last && last.step.exerciseId === step.exerciseId && last.step.routineExerciseId === step.routineExerciseId) {
      last.toSet = step.setNumber;
    } else {
      groups.push({ step, fromSet: step.setNumber, toSet: step.setNumber });
    }
  }
  return groups;
}
