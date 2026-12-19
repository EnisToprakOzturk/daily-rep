import type { Exercise, ISO, LocalDate } from '../../db/types';
import { toLocalDate } from '../../lib/dates';
import { formatKg } from '../../lib/weight';
import { formatClock } from '../../screens/session/format';
import { BODYWEIGHT, type ExerciseHistory, type RecordEvent } from './records';

// Turns histories into the exact rows and texts the Progress screens and the workout summary show,
// so the screens only render and every wording rule is tested here.

const TREND_WORKOUTS = 8;
const CHART_WORKOUTS = 12;
const RECENT_LIMIT = 5;
const RECENT_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

const live = (h: ExerciseHistory) => h.exercise.deleted_at === null;

// "12 reps" / "45s" / "1:30".
export function formatValue(value: number, kind: Exercise['kind']): string {
  if (kind === 'reps') return `${value} reps`;
  return value >= 60 ? formatClock(value) : `${value}s`;
}

// The number alone, where the label already says "reps": "8" / "1:30".
const bare = (value: number, kind: Exercise['kind']) => (kind === 'reps' ? `${value}` : formatValue(value, kind));
const bucketName = (bucket: number) => (bucket === BODYWEIGHT ? 'bodyweight' : formatKg(bucket));
const atWeight = (text: string, bucket: number) => (bucket === BODYWEIGHT ? text : `${text} @ ${formatKg(bucket)}`);

// The weight the owner is working at now: the heaviest set of their latest workout. Headlines and
// trends only look at it, so moving up a weight never reads as a drop.
export function currentBucket(h: ExerciseHistory): number {
  const last = h.workouts[h.workouts.length - 1];
  return Math.max(...last.best.keys());
}

const atBucket = (h: ExerciseHistory, bucket: number) => h.workouts.filter((w) => w.best.has(bucket));

export interface ExerciseSummary { exerciseId: string; name: string; headline: string; trend: number[]; lastDone: ISO }

export function exerciseSummaries(hs: Map<string, ExerciseHistory>): ExerciseSummary[] {
  return [...hs.values()]
    .filter(live)
    .map((h) => {
      const bucket = currentBucket(h);
      const values = atBucket(h, bucket).map((w) => w.best.get(bucket)!);
      const best = Math.max(...values);
      const { kind } = h.exercise;
      const headline = kind === 'reps' ? atWeight(`Best ${best} reps`, bucket) : atWeight(`Longest ${formatValue(best, kind)}`, bucket);
      return {
        exerciseId: h.exercise.id, name: h.exercise.name, headline,
        trend: values.slice(-TREND_WORKOUTS), lastDone: h.workouts[h.workouts.length - 1].startedAt,
      };
    })
    .sort((a, b) => b.lastDone.localeCompare(a.lastDone));
}

export interface RecordRow { label: string; value: string; recent: boolean }
export interface WeightCard { bucket: number; label: string; best: string; current: boolean }
export interface Bar { sessionId: string; date: LocalDate; value: number; record: boolean }
export interface ExerciseDetail { name: string; kind: Exercise['kind']; records: RecordRow[]; cards: WeightCard[]; current: number }

const within = (startedAt: ISO, now: Date, days: number) => Date.parse(startedAt) >= now.getTime() - days * DAY_MS;

export function exerciseDetail(h: ExerciseHistory, now: Date): ExerciseDetail {
  const { kind } = h.exercise;
  // A row's 🏆 means its current value was set recently, i.e. the row's latest record event is recent.
  const recent = (type: RecordEvent['type'], bucket: number | null) => {
    const last = h.events.filter((e) => e.type === type && e.bucket === bucket).pop();
    return last !== undefined && within(last.startedAt, now, RECENT_DAYS);
  };
  const buckets = [...new Set(h.workouts.flatMap((w) => [...w.best.keys()]))].sort((a, b) => a - b);
  const bestAt = (bucket: number) => Math.max(...atBucket(h, bucket).map((w) => w.best.get(bucket)!));
  const current = currentBucket(h);

  const records: RecordRow[] = buckets.map((b) => ({
    label: `${kind === 'reps' ? 'Most reps' : 'Longest hold'} · ${bucketName(b)}`,
    value: bare(bestAt(b), kind),
    recent: recent('bucket', b),
  }));
  const heaviest = h.workouts.reduce<number | null>((m, w) => (w.heaviest === null ? m : Math.max(m ?? 0, w.heaviest)), null);
  if (heaviest !== null) records.push({ label: 'Heaviest weight', value: formatKg(heaviest), recent: recent('heaviest', null) });
  records.push({
    label: kind === 'reps' ? 'Most reps in one workout' : 'Most seconds in one workout',
    value: bare(Math.max(...h.workouts.map((w) => w.total)), kind),
    recent: recent('workout', null),
  });

  // One weight needs no picker: the chart simply shows it.
  const cards = buckets.length < 2 ? [] : buckets.map((b) => ({
    bucket: b, label: b === BODYWEIGHT ? 'Bodyweight' : formatKg(b), best: `best ${bare(bestAt(b), kind)}`, current: b === current,
  }));
  return { name: h.exercise.name, kind, records, cards, current };
}

export function chartBars(h: ExerciseHistory, bucket: number): Bar[] {
  const recordSessions = new Set(h.events.filter((e) => e.type === 'bucket' && e.bucket === bucket).map((e) => e.sessionId));
  return atBucket(h, bucket).slice(-CHART_WORKOUTS).map((w) => ({
    sessionId: w.sessionId, date: toLocalDate(w.startedAt), value: w.best.get(bucket)!, record: recordSessions.has(w.sessionId),
  }));
}

export interface RecentRecord { exerciseId: string; name: string; text: string; date: LocalDate }

function eventText(e: RecordEvent, kind: Exercise['kind']): string {
  if (e.type === 'heaviest') return `${formatKg(e.value)} heaviest`;
  if (e.type === 'workout') return `${formatValue(e.value, kind)} in one workout`;
  return `${formatValue(e.value, kind)}${kind === 'time' ? ' longest hold' : ''} · ${bucketName(e.bucket!)}`;
}

const liveEvents = (hs: Map<string, ExerciseHistory>) =>
  [...hs.values()].filter(live).flatMap((h) => h.events.map((e) => ({ e, h })));

export function recentRecords(hs: Map<string, ExerciseHistory>, limit = RECENT_LIMIT): RecentRecord[] {
  return liveEvents(hs)
    .map((x, i) => ({ ...x, i }))
    // Newest workout first; within one workout keep bucket → heaviest → workout order.
    .sort((a, b) => b.e.startedAt.localeCompare(a.e.startedAt) || a.i - b.i)
    .slice(0, limit)
    .map(({ e, h }) => ({ exerciseId: h.exercise.id, name: h.exercise.name, text: eventText(e, h.exercise.kind), date: toLocalDate(e.startedAt) }));
}

export function recordsSince(hs: Map<string, ExerciseHistory>, now: Date, days = RECENT_DAYS): number {
  return liveEvents(hs).filter(({ e }) => within(e.startedAt, now, days)).length;
}

export interface BeatenRecord { exerciseId: string; text: string }

function beatenText(name: string, e: RecordEvent, kind: Exercise['kind']): string {
  if (e.type === 'heaviest') return `${name}: ${formatKg(e.value)} heaviest (was ${formatKg(e.previous)})`;
  if (e.type === 'workout') return `${name}: ${formatValue(e.value, kind)} in one workout (was ${bare(e.previous, kind)})`;
  return `${name}: ${atWeight(formatValue(e.value, kind), e.bucket!)} (was ${bare(e.previous, kind)})`;
}

// Name order keeps the summary's line stable regardless of how the database returned the sets.
export function recordsBeatenIn(hs: Map<string, ExerciseHistory>, sessionId: string): BeatenRecord[] {
  return [...hs.values()]
    .sort((a, b) => a.exercise.name.localeCompare(b.exercise.name))
    .flatMap((h) => h.events
      .filter((e) => e.sessionId === sessionId)
      .map((e) => ({ exerciseId: h.exercise.id, text: beatenText(h.exercise.name, e, h.exercise.kind) })));
}
