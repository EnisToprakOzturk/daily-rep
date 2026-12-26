import type { SetLog } from '../../db/types';
import { withWeight } from '../../lib/weight';
import type { SessionStep } from '../../services/sequencer';

const pad = (n: number): string => String(n).padStart(2, '0');

export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

// "10 reps" / "20s" / "5 reps per side", or '' in a quick workout where there is no target.
export function targetText(step: SessionStep): string {
  const base = step.kind === 'reps'
    ? (step.targetReps === null ? '' : `${step.targetReps} reps`)
    : (step.targetSeconds === null ? '' : `${step.targetSeconds}s`);
  return base && step.perSide ? `${base} per side` : base;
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

export interface RemainingGroup { step: SessionStep; sets: number }

// One row per move ("Dips 2 × 10"): superset partners alternate set by set, but the owner wants the
// totals left, not the order. Rows keep the order each move first comes up.
export function groupRemaining(steps: SessionStep[]): RemainingGroup[] {
  const groups = new Map<string, RemainingGroup>();
  for (const step of steps) {
    const key = `${step.routineExerciseId ?? ''}|${step.exerciseId}`;
    const g = groups.get(key);
    if (g) g.sets += 1;
    else groups.set(key, { step, sets: 1 });
  }
  return [...groups.values()];
}

export interface MoveGroup<T extends SetLog = SetLog> { key: string; exerciseId: string; routineExerciseId: string | null; sets: T[] }

// One group per move done. Superset partners alternate set by set, so listing sets in time order scattered each
// move. Groups keep the order each move was first done; a swapped move is its own group.
export function groupMoves<T extends SetLog>(sets: T[]): MoveGroup<T>[] {
  const groups = new Map<string, MoveGroup<T>>();
  for (const set of sets) {
    const key = `${set.routine_exercise_id ?? ''}|${set.exercise_id}`;
    const g = groups.get(key);
    if (g) g.sets.push(set);
    else groups.set(key, { key, exerciseId: set.exercise_id, routineExerciseId: set.routine_exercise_id, sets: [set] });
  }
  return [...groups.values()];
}

// Neighbours sharing a non-null superset group form one block; everything else is a block of one.
// Used to box superset partners together so they read as one unit instead of loose rows.
export function groupBlocks<T>(items: T[], groupOf: (item: T) => string | null): T[][] {
  const blocks: T[][] = [];
  for (const item of items) {
    const grp = groupOf(item);
    const prev = blocks[blocks.length - 1];
    if (grp !== null && prev && groupOf(prev[0]) === grp) prev.push(item);
    else blocks.push([item]);
  }
  return blocks;
}

// "30s", or "30s / 28s" (left / right) for a per-side hold. `?? null`: rows from before the field lack it.
export function holdValue(s: Pick<SetLog, 'duration_seconds' | 'right_duration_seconds'>): string {
  const right = s.right_duration_seconds ?? null;
  const left = `${s.duration_seconds ?? 0}s`;
  return right === null ? left : `${left} / ${right}s`;
}

// "10 · 10 · 8 reps @ 20 kg" or "5 × 8 reps"; per-set weights only when they changed mid-exercise.
export function setsText(sets: SetLog[]): string {
  const value = (s: SetLog) => (s.reps !== null ? `${s.reps}` : holdValue(s));
  const unit = (s: SetLog) => (s.reps !== null ? ' reps' : '');
  const weights = new Set(sets.map((s) => s.weight_kg ?? null));
  const sameKind = new Set(sets.map((s) => s.reps !== null)).size === 1;
  if (weights.size === 1 && sameKind) {
    const values = sets.map(value);
    // "5 × 8 reps" reads faster than "8 · 8 · 8 · 8 · 8 reps" when every set hit the same number.
    const body = values.length > 1 && new Set(values).size === 1 ? `${values.length} × ${values[0]}` : values.join(' · ');
    return withWeight(`${body}${unit(sets[0])}`, sets[0].weight_kg ?? null);
  }
  return sets.map((s) => withWeight(`${value(s)}${unit(s)}`, s.weight_kg ?? null)).join(' · ');
}
