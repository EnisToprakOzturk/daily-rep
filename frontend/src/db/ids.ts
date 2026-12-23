import { v5 as uuidv5 } from 'uuid';
import type { LocalDate } from './types';

// Project namespace for UUIDv5. It must NEVER change: ids already stored on the server were derived from it,
// and a new namespace would give the same (habit, date) a second id that the server's unique constraint rejects.
const DAILY_REP_NAMESPACE = '601a14c1-49b4-4df0-a3b1-41557a5e5afb';

// habit_logs and daily_logs are unique per date on the server, and two offline devices can create the same one.
// Deriving the id from that key makes both devices produce the same row id, so last-write-wins resolves them
// instead of the unique constraint rejecting (and blocking) the second device's whole sync batch.
export function habitLogId(habitId: string, date: LocalDate): string {
  return uuidv5(`habit_log:${habitId}:${date}`, DAILY_REP_NAMESPACE);
}

export function dailyLogId(date: LocalDate): string {
  return uuidv5(`daily_log:${date}`, DAILY_REP_NAMESPACE);
}

// Two phones that both add the starter moves produce the same rows, so a sync merges them instead of doubling them.
export function starterMoveId(key: string): string {
  return uuidv5(`starter_move:${key}`, DAILY_REP_NAMESPACE);
}
