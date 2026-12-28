import type { Exercise, ISO, SetLog, WorkoutSession } from '../../db/types';

// Records are always derived from logged sets, never stored: they can't disagree with history,
// and a deleted workout or a restored backup just changes what gets derived.

export const BODYWEIGHT = 0;

// null and 0 both mean "no added load", so they share one history. Weights are rounded to 2 decimals
// so a float like 12.500000001 doesn't split one weight into two buckets.
export function bucketOf(weightKg: number | null | undefined): number {
  if (weightKg === null || weightKg === undefined || weightKg <= 0) return BODYWEIGHT;
  return Math.round(weightKg * 100) / 100;
}

// The value one set counts as. A per-side hold counts its weaker side (owner's call); a hold ended
// between the sides has no right time, so the left time stands. Sets of the other kind (only possible
// after the exercise's kind was changed) don't count at all.
export function setValue(set: SetLog, kind: Exercise['kind']): number | null {
  if (kind === 'reps') return set.reps ?? null;
  if (set.duration_seconds === null || set.duration_seconds === undefined) return null;
  const right = set.right_duration_seconds ?? null;
  return right === null ? set.duration_seconds : Math.min(set.duration_seconds, right);
}

// A workout's total adds both sides of a per-side hold, matching the summary's "Hold seconds".
function setTotal(set: SetLog, kind: Exercise['kind']): number {
  if (kind === 'reps') return set.reps ?? 0;
  return (set.duration_seconds ?? 0) + (set.right_duration_seconds ?? 0);
}

export interface ProgressInput { exercises: Exercise[]; sessions: WorkoutSession[]; sets: SetLog[] }

export interface WorkoutEntry {
  sessionId: string;
  routineId: string | null; // null = quick workout
  startedAt: ISO;
  best: Map<number, number>; // bucket -> best set value in this workout
  heaviest: number | null; // heaviest bucket > 0 that was lifted, or null without one
  total: number;
}

export type RecordType = 'bucket' | 'heaviest' | 'workout';

export interface RecordEvent {
  exerciseId: string;
  sessionId: string;
  startedAt: ISO;
  type: RecordType;
  bucket: number | null; // only for 'bucket'
  value: number;
  previous: number;
}

export interface ExerciseHistory { exercise: Exercise; workouts: WorkoutEntry[]; events: RecordEvent[] }

const byStart = (a: WorkoutSession, b: WorkoutSession) =>
  a.started_at.localeCompare(b.started_at) || a.id.localeCompare(b.id);

// includeSessionId: the workout on the summary screen isn't ended yet but must count.
export function buildHistories(input: ProgressInput, opts: { includeSessionId?: string } = {}): Map<string, ExerciseHistory> {
  const counted = input.sessions
    .filter((s) => s.deleted_at === null && (s.ended_at !== null || s.id === opts.includeSessionId))
    .sort(byStart);
  const order = new Map(counted.map((s, i) => [s.id, i]));
  const exercises = new Map(input.exercises.map((e) => [e.id, e]));

  // exerciseId -> sessionId -> entry, filled from live sets of counted sessions only.
  const entries = new Map<string, Map<string, WorkoutEntry>>();
  for (const set of input.sets) {
    if (set.deleted_at !== null || !order.has(set.session_id)) continue;
    const exercise = exercises.get(set.exercise_id);
    if (!exercise) continue;
    const value = setValue(set, exercise.kind);
    if (value === null) continue;
    const perSession = entries.get(exercise.id) ?? new Map<string, WorkoutEntry>();
    entries.set(exercise.id, perSession);
    const session = counted[order.get(set.session_id)!];
    const entry = perSession.get(session.id)
      ?? { sessionId: session.id, routineId: session.routine_id, startedAt: session.started_at, best: new Map(), heaviest: null, total: 0 };
    perSession.set(session.id, entry);
    const bucket = bucketOf(set.weight_kg);
    entry.best.set(bucket, Math.max(entry.best.get(bucket) ?? 0, value));
    // A weight tried for 0 reps was not lifted.
    if (bucket > 0 && value > 0) entry.heaviest = Math.max(entry.heaviest ?? 0, bucket);
    entry.total += setTotal(set, exercise.kind);
  }

  const histories = new Map<string, ExerciseHistory>();
  for (const [exerciseId, perSession] of entries) {
    const workouts = [...perSession.values()].sort((a, b) => order.get(a.sessionId)! - order.get(b.sessionId)!);
    histories.set(exerciseId, { exercise: exercises.get(exerciseId)!, workouts, events: findRecords(exerciseId, workouts) });
  }
  return histories;
}

// A record is strictly better than every earlier workout; with no earlier value there is nothing
// to beat, so first attempts (at the exercise, or at a weight) never earn a trophy.
function findRecords(exerciseId: string, workouts: WorkoutEntry[]): RecordEvent[] {
  const events: RecordEvent[] = [];
  const bestSoFar = new Map<number, number>();
  let heaviestSoFar: number | null = null;
  let totalSoFar: number | null = null;
  for (const w of workouts) {
    const base = { exerciseId, sessionId: w.sessionId, startedAt: w.startedAt };
    for (const bucket of [...w.best.keys()].sort((a, b) => a - b)) {
      const value = w.best.get(bucket)!;
      const previous = bestSoFar.get(bucket);
      if (previous !== undefined && value > previous) events.push({ ...base, type: 'bucket', bucket, value, previous });
      if (previous === undefined || value > previous) bestSoFar.set(bucket, value);
    }
    if (w.heaviest !== null) {
      if (heaviestSoFar !== null && w.heaviest > heaviestSoFar) {
        events.push({ ...base, type: 'heaviest', bucket: null, value: w.heaviest, previous: heaviestSoFar });
      }
      heaviestSoFar = Math.max(heaviestSoFar ?? 0, w.heaviest);
    }
    if (totalSoFar !== null && w.total > totalSoFar) {
      events.push({ ...base, type: 'workout', bucket: null, value: w.total, previous: totalSoFar });
    }
    totalSoFar = Math.max(totalSoFar ?? 0, w.total);
  }
  return events;
}
