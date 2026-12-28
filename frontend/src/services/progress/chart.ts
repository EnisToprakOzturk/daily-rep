import type { LocalDate } from '../../db/types';
import { addDays, parseLocalDate, toLocalDate, todayLocal } from '../../lib/dates';
import { formatKg } from '../../lib/weight';
import { trackOf, type ExerciseHistory, type TrackPoint, type Way } from './records';
import { bare, formatValue, wayStory } from './views';

export type Period = 'month' | 'year' | 'all';

const MONTH_DAYS = 30;
const YEAR_MONTHS = 12;
// More points than this and the numbers no longer fit on a phone.
const MAX_POINTS = 12;

export interface ChartPoint {
  id: string;
  value: number;
  text: string; // the number on the point
  axis: string; // under the point
  edge: string; // at an end of the axis, when there is no room under every point
  readout: string;
  record: boolean;
}
export interface ChartView { caption: string; points: ChartPoint[]; next: { value: number; text: string } | null }

const write = (d: Date, options: Intl.DateTimeFormatOptions) => d.toLocaleDateString('en-GB', options);
const month = (d: Date) => write(d, { month: 'short' });
const monthYear = (d: Date) => `${month(d)} ’${String(d.getFullYear()).slice(2)}`;
const dayMonth = (d: Date) => write(d, { day: 'numeric', month: 'short' });
const dateOf = (p: TrackPoint) => parseLocalDate(toLocalDate(p.workout.startedAt));

/** With the year only when it isn't this one. */
const dayText = (d: Date, now: Date) => (d.getFullYear() === now.getFullYear() ? dayMonth(d) : `${dayMonth(d)} ${d.getFullYear()}`);

interface Step { by: string; startOf(d: Date): Date; axis(start: Date): string; edge(last: Date): string; label(start: Date, now: Date): string }

const monday = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));

const STEPS: Step[] = [
  { by: 'best of each week', startOf: monday, axis: dayMonth, edge: (last) => dayMonth(monday(last)), label: (s, now) => `Week of ${dayText(s, now)}` },
  {
    by: 'best of each month', startOf: (d) => new Date(d.getFullYear(), d.getMonth(), 1),
    axis: (s) => write(s, { month: 'narrow' }), edge: monthYear, label: (s) => write(s, { month: 'long', year: 'numeric' }),
  },
  {
    by: 'best of every 3 months', startOf: (d) => new Date(d.getFullYear(), Math.floor(d.getMonth() / 3) * 3, 1),
    axis: monthYear, edge: monthYear, label: (s) => `${month(s)} to ${month(new Date(s.getFullYear(), s.getMonth() + 2, 1))} ${s.getFullYear()}`,
  },
];

function groupBy(track: TrackPoint[], step: Step): { start: Date; items: TrackPoint[] }[] {
  const groups = new Map<number, { start: Date; items: TrackPoint[] }>();
  for (const p of track) {
    const start = step.startOf(dateOf(p));
    const group = groups.get(start.getTime()) ?? { start, items: [] };
    group.items.push(p);
    groups.set(start.getTime(), group);
  }
  return [...groups.values()];
}

function firstDay(period: Period, now: Date): LocalDate | null {
  if (period === 'all') return null;
  if (period === 'month') return addDays(todayLocal(now), 1 - MONTH_DAYS);
  return todayLocal(new Date(now.getFullYear(), now.getMonth() - (YEAR_MONTHS - 1), 1));
}

function trackIn(h: ExerciseHistory, way: Way, period: Period, now: Date): TrackPoint[] {
  const from = firstDay(period, now);
  return trackOf(h, way).filter((p) => from === null || toLocalDate(p.workout.startedAt) >= from);
}

export function firstPeriod(h: ExerciseHistory, way: Way, now: Date): Period {
  return (['month', 'year'] as const).find((period) => trackIn(h, way, period, now).length > 0) ?? 'all';
}

export function chartView(h: ExerciseHistory, way: Way, period: Period, now: Date): ChartView {
  const { kind } = h.exercise;
  const track = trackIn(h, way, period, now);
  const recordSessions = new Set(h.events.filter((e) => e.way === way).map((e) => e.sessionId));
  // How much was done at that weight; without weight the value itself says it.
  const done = (p: TrackPoint) => (way === 'weight' ? p.workout.best.get(p.value) ?? 0 : p.value);
  const said = (p: TrackPoint) => (way === 'weight' ? `${formatKg(p.value)} × ${formatValue(done(p), kind)}` : formatValue(p.value, kind));
  const number = (value: number) => (way === 'weight' ? `${value}` : bare(value, kind));
  const point = (p: TrackPoint, label: string, axis: string, edge: string, record: boolean): ChartPoint => ({
    id: p.workout.sessionId, value: p.value, text: number(p.value), axis, edge, record,
    readout: `${label} · ${said(p)}${record ? ' · new record' : ''}`,
  });
  const what = way === 'weight' ? 'Heaviest weight' : kind === 'reps' ? 'Reps' : 'Longest hold';

  if (period === 'month' || track.length <= MAX_POINTS) {
    const { next } = wayStory(h, way, now);
    return {
      caption: `${what}, every workout`,
      points: track.map((p) => {
        const d = dateOf(p);
        return point(p, dayText(d, now), dayMonth(d), dayText(d, now), recordSessions.has(p.workout.sessionId));
      }),
      next: next === null ? null : { value: next, text: bare(next, kind) },
    };
  }

  // All time starts where the owner started, not at the best of those first weeks.
  const start = period === 'all' ? track[0] : null;
  const rest = start ? track.slice(1) : track;
  const step = STEPS.find((s) => groupBy(rest, s).length <= MAX_POINTS) ?? STEPS[STEPS.length - 1];
  const points = groupBy(rest, step).map(({ start: from, items }) => {
    const best = items.reduce((a, b) => (b.value > a.value || (b.value === a.value && done(b) > done(a)) ? b : a));
    const record = items.some((p) => p.value === best.value && recordSessions.has(p.workout.sessionId));
    return point(best, step.label(from, now), step.axis(from), step.edge(dateOf(items[items.length - 1])), record);
  });
  if (start) {
    const d = dateOf(start);
    points.unshift(point(start, `First workout, ${dayMonth(d)} ${d.getFullYear()}`, 'Start', monthYear(d), false));
  }
  return { caption: `${what}, ${step.by}`, points, next: null };
}
