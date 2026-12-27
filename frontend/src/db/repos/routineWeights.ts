import type { DailyRepDB } from '../database';
import type { Local, RoutineExercise } from '../types';
import { touch } from '../rows';
import { effectiveWeight } from '../../lib/weight';
import { isLive } from './live';

// Rows saved before each routine had its own weight have none, and show the exercise's. They must not follow a later
// change of it, so the weight they show is saved on the row itself.

const hasNone = (i: Local<RoutineExercise>) => isLive(i) && (i.weight_kg ?? null) === null;

// WHY not "now": nobody set this weight, so it must lose to anything a person changed on another phone, also when that
// phone syncs later. One millisecond is enough to beat the empty row it replaces.
const copyTo = (i: Local<RoutineExercise>, kg: number) => touch(i, { weight_kg: kg }, new Date(Date.parse(i.updated_at) + 1));

/** Saves this weight on the exercise's routine rows that have none. Joins the caller's transaction. */
export async function giveWeight(db: DailyRepDB, exerciseId: string, kg: number): Promise<void> {
  // A full scan is fine: a personal library is tiny, and an index would need a new database version.
  const rows = (await db.routine_exercises.toArray()).filter((i) => hasNone(i) && i.exercise_id === exerciseId);
  await db.routine_exercises.bulkPut(rows.map((i) => copyTo(i, kg)));
}

// The rows without a weight whose exercise has one, each with that weight filled in.
async function filledRows(db: DailyRepDB): Promise<Local<RoutineExercise>[]> {
  const exercises = new Map((await db.exercises.toArray()).filter(isLive).map((e) => [e.id, e]));
  return (await db.routine_exercises.toArray()).filter(hasNone).flatMap((i) => {
    const kg = effectiveWeight(exercises.get(i.exercise_id), i);
    return kg === null ? [] : [copyTo(i, kg)];
  });
}

export async function lacksWeights(db: DailyRepDB): Promise<boolean> {
  return (await filledRows(db)).length > 0;
}

/**
 * Gives every routine row without a weight the one its exercise has. Returns the ids it changed.
 * `except`: rows to leave empty for now.
 */
export async function fillWeights(db: DailyRepDB, except: ReadonlySet<string> = new Set()): Promise<string[]> {
  return db.transaction('rw', db.exercises, db.routine_exercises, async () => {
    const filled = (await filledRows(db)).filter((i) => !except.has(i.id));
    await db.routine_exercises.bulkPut(filled);
    return filled.map((i) => i.id);
  });
}
