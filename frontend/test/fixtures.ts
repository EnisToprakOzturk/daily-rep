import { createDb } from '../src/db/database';

// Unique name per call so tests never share IndexedDB state.
export function makeTestDb() {
  return createDb(`test-${crypto.randomUUID()}`);
}
