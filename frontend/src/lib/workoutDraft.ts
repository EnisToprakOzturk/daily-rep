import type { Exercise, RoutineExercise, SetLog, WorkoutSession } from '../db/types';
import { groupMoves } from '../screens/session/format';
import { effectiveWeight } from './weight';

// What the edit page holds. Nothing here touches the database: only saving a draft does.
export interface DraftSet {
  key: string;
  // null = added on the page, not in the database yet.
  id: string | null;
  reps: number | null;
  // Seconds. right is null unless each side is held on its own.
  left: number | null;
  right: number | null;
  kg: number | null;
}
export interface DraftMove { key: string; exerciseId: string; routineExerciseId: string | null; sets: DraftSet[] }
export interface WorkoutDraft {
  // null = not known.
  minutes: number | null;
  // The sets the page started from. A set that syncs in later is not among them, so saving never deletes it.
  loadedIds: string[];
  moves: DraftMove[];
}

const NEW_MOVE_REPS = 8;
const NEW_MOVE_SECONDS = 30;

const newKey = () => crypto.randomUUID();

export function workoutMinutes(s: Pick<WorkoutSession, 'started_at' | 'ended_at' | 'paused_seconds'>): number | null {
  if (s.ended_at === null) return null;
  const minutes = Math.round((Date.parse(s.ended_at) - Date.parse(s.started_at) - (s.paused_seconds ?? 0) * 1000) / 60_000);
  // A workout saved without a length ends when it starts.
  return minutes > 0 ? minutes : null;
}

// ?? null: rows from before a field existed lack it.
export const valuesOf = (s: SetLog): Pick<DraftSet, 'reps' | 'left' | 'right' | 'kg'> => ({
  reps: s.reps, left: s.duration_seconds, right: s.right_duration_seconds ?? null, kg: s.weight_kg ?? null,
});

export function draftOf(session: WorkoutSession, sets: SetLog[]): WorkoutDraft {
  return {
    minutes: workoutMinutes(session),
    loadedIds: sets.map((s) => s.id),
    moves: groupMoves(sets).map((m) => ({
      key: m.key, exerciseId: m.exerciseId, routineExerciseId: m.routineExerciseId,
      sets: m.sets.map((s) => ({ key: s.id, id: s.id, ...valuesOf(s) })),
    })),
  };
}

export const EMPTY_DRAFT: WorkoutDraft = { minutes: null, loadedIds: [], moves: [] };

/** Every set as planned, so a workout that went to plan needs no changes. Items must be in routine order. */
export function draftFromRoutine(items: RoutineExercise[], exercises: Map<string, Exercise>): WorkoutDraft {
  return {
    ...EMPTY_DRAFT,
    moves: items.map((item) => {
      const ex = exercises.get(item.exercise_id);
      const timed = item.target_seconds !== null;
      const values = {
        reps: timed ? null : item.target_reps ?? NEW_MOVE_REPS, left: item.target_seconds,
        right: timed && ex?.per_side ? item.target_seconds : null, kg: effectiveWeight(ex, item),
      };
      return {
        key: item.id, exerciseId: item.exercise_id, routineExerciseId: item.id,
        sets: Array.from({ length: item.target_sets }, () => ({ key: newKey(), id: null, ...values })),
      };
    }),
  };
}

const mapMove = (d: WorkoutDraft, moveKey: string, change: (sets: DraftSet[]) => DraftSet[]): WorkoutDraft => ({
  ...d,
  moves: d.moves.map((m) => (m.key === moveKey ? { ...m, sets: change(m.sets) } : m)).filter((m) => m.sets.length > 0),
});

export const withSet = (d: WorkoutDraft, moveKey: string, setKey: string, patch: Partial<Omit<DraftSet, 'key' | 'id'>>): WorkoutDraft =>
  mapMove(d, moveKey, (sets) => sets.map((s) => (s.key === setKey ? { ...s, ...patch } : s)));

export const withoutSet = (d: WorkoutDraft, moveKey: string, setKey: string): WorkoutDraft =>
  mapMove(d, moveKey, (sets) => sets.filter((s) => s.key !== setKey));

export const withAddedSet = (d: WorkoutDraft, moveKey: string): WorkoutDraft =>
  mapMove(d, moveKey, (sets) => [...sets, { ...sets[sets.length - 1], key: newKey(), id: null }]);

export const withoutMove = (d: WorkoutDraft, moveKey: string): WorkoutDraft => mapMove(d, moveKey, () => []);

export function withMove(d: WorkoutDraft, ex: Exercise): WorkoutDraft {
  // A second group of the same move would count its sets from 1 again.
  const same = d.moves.find((m) => m.exerciseId === ex.id && m.routineExerciseId === null);
  if (same) return withAddedSet(d, same.key);
  const timed = ex.kind === 'time';
  const set: DraftSet = {
    key: newKey(), id: null, reps: timed ? null : NEW_MOVE_REPS, left: timed ? NEW_MOVE_SECONDS : null,
    right: timed && ex.per_side ? NEW_MOVE_SECONDS : null, kg: ex.weight_kg ?? null,
  };
  return { ...d, moves: [...d.moves, { key: newKey(), exerciseId: ex.id, routineExerciseId: null, sets: [set] }] };
}

export function sameDraft(a: WorkoutDraft, b: WorkoutDraft): boolean {
  const plain = (d: WorkoutDraft) => JSON.stringify([
    d.minutes, d.moves.map((m) => [m.exerciseId, m.routineExerciseId, m.sets.map((s) => [s.id, s.reps, s.left, s.right, s.kg])]),
  ]);
  return plain(a) === plain(b);
}
