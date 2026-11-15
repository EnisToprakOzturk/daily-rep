import type { ActivityFields, ISO, LocalDate } from '../../db/types';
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
export function durationMinutes(startedAt: ISO, endedAt: ISO | null, pausedSeconds = 0): number | null {
  if (endedAt === null) return null;
  return Math.max(0, Math.round((Date.parse(endedAt) - Date.parse(startedAt) - pausedSeconds * 1000) / 60_000));
}

export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)}h ${pad(minutes % 60)}m`;
}

// Shown in the unit the owner typed, so a 1500 m swim never reads as 1.5 km.
export function formatDistance(meters: number, unit: 'km' | 'm'): string {
  if (unit === 'm') return `${meters} m`;
  return `${Number((meters / 1000).toFixed(2))} km`;
}

export function formatKmTotal(meters: number): string {
  return `${(meters / 1000).toFixed(1)} km`;
}

export function activityDetail(log: ActivityFields): string {
  const parts: string[] = [];
  if (log.duration_minutes !== null) parts.push(formatDuration(log.duration_minutes));
  if (log.distance_m !== null && log.distance_unit !== null) parts.push(formatDistance(log.distance_m, log.distance_unit));
  return parts.join(' · ');
}
