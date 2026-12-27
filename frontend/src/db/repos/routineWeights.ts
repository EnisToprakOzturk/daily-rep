import type { DailyRepDB } from '../database';
import type { SyncMeta } from '../types';
import { touch } from '../rows';
import { effectiveWeight } from '../../lib/weight';
import { isLive } from './live';

// Rows saved before each routine had its own weight have none, and show the exercise's. They must not follow a later
// change of it, so these two save the weight on the row itself. Both join a transaction the caller already runs.

/** Saves this weight on the exercise's routine rows that have none. */
export async function giveWeight(db: DailyRepDB, exerciseId: string, kg: number): Promise<void> {
  // A full scan is fine: a personal library is tiny, and an index would need a new database version.
  const rows = (await db.routine_exercises.toArray())
    .filter((i) => isLive(i) && i.exercise_id === exerciseId && (i.weight_kg ?? null) === null);
  await db.routine_exercises.bulkPut(rows.map((i) => touch(i, { weight_kg: kg })));
}

/** Gives every routine row without a weight the one its exercise has. Returns the ids it changed. */
export async function fillWeights(db: DailyRepDB, stamp: (row: SyncMeta) => Date = () => new Date()): Promise<string[]> {
  return db.transaction('rw', db.exercises, db.routine_exercises, async () => {
    const exercises = new Map((await db.exercises.toArray()).filter(isLive).map((e) => [e.id, e]));
    const filled = (await db.routine_exercises.toArray())
      .filter((i) => isLive(i) && (i.weight_kg ?? null) === null)
      .flatMap((i) => {
        const kg = effectiveWeight(exercises.get(i.exercise_id), i);
        return kg === null ? [] : [touch(i, { weight_kg: kg }, stamp(i))];
      });
    await db.routine_exercises.bulkPut(filled);
    return filled.map((i) => i.id);
  });
}
