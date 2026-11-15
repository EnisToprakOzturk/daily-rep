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

export function parseLocalDate(date: LocalDate): Date {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d);
}

// WHY: local-calendar arithmetic via the Date constructor stays correct across DST changes;
// adding 24h in ms would land on the wrong day in zones that shift clocks.
export function addDays(date: LocalDate, n: number): LocalDate {
  const d = parseLocalDate(date);
  return todayLocal(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
}

// "last: …" under a bad habit. Rounded because a DST day is 23 or 25 hours long.
export function lastSeenText(last: LocalDate | null, today: LocalDate): string {
  if (last === null) return 'never';
  const days = Math.round((parseLocalDate(today).getTime() - parseLocalDate(last).getTime()) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  return `${days} days ago`;
}

// WHY: sessionRepo.list takes ISO timestamp bounds, but History thinks in local days;
// the upper bound is the next local midnight (exclusive-style) so late-evening sessions are included.
export function localDayRangeToIso(from: LocalDate, to: LocalDate): { fromIso: ISO; toIso: ISO } {
  return {
    fromIso: parseLocalDate(from).toISOString(),
    toIso: parseLocalDate(addDays(to, 1)).toISOString(),
  };
}
