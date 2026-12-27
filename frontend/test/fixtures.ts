import { createDb, type DailyRepDB } from '../src/db/database';

// Unique name per call so tests never share IndexedDB state.
export function makeTestDb() {
  return createDb(`test-${crypto.randomUUID()}`);
}

// Makes a routine row look as the version before per-routine weights stored it: no weight field, already synced.
export async function bareRow(db: DailyRepDB, id: string): Promise<void> {
  const row: Record<string, unknown> = { ...(await db.routine_exercises.get(id)), _dirty: 0 };
  delete row.weight_kg;
  await db.table('routine_exercises').put(row);
}
