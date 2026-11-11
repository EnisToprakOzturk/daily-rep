import type { ISO, LocalDate } from '../db/types';

const pad = (n: number): string => String(n).padStart(2, '0');

// WHY: toISOString() is UTC, which flips the date for users near midnight (e.g. Istanbul, UTC+3);
// habits and streaks are defined by the user's local calendar day.
export function todayLocal(now: Date = new Date()): LocalDate {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function toLocalDate(iso: ISO): LocalDate {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) throw new RangeError(`Invalid ISO timestamp: ${iso}`);
  return todayLocal(d);
}
