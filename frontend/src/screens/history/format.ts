import type { ISO, LocalDate } from '../../db/types';
import { parseLocalDate } from '../../lib/dates';

const pad = (n: number): string => String(n).padStart(2, '0');

export function formatSleep(minutes: number | null): string {
  if (minutes === null) return '—';
  return `${Math.floor(minutes / 60)}h ${pad(minutes % 60)}m`;
}

// WHY: the week grid has seven narrow columns on a phone, so "7h 05m" would wrap.
export function formatSleepShort(minutes: number | null): string {
  if (minutes === null) return '–';
  return `${Math.floor(minutes / 60)}h${pad(minutes % 60)}`;
}

export function weekdayShort(date: LocalDate): string {
  return parseLocalDate(date).toLocaleDateString('en-GB', { weekday: 'short' });
}

export function dayMonth(date: LocalDate): string {
  return parseLocalDate(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

// Unfinished sessions have no duration to show.
export function durationMinutes(startedAt: ISO, endedAt: ISO | null): number | null {
  if (endedAt === null) return null;
  return Math.max(0, Math.round((Date.parse(endedAt) - Date.parse(startedAt)) / 60_000));
}
