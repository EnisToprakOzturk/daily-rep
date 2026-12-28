import type { Exercise, ISO, LocalDate } from '../../db/types';
import { toLocalDate } from '../../lib/dates';
import { formatKg } from '../../lib/weight';
import { formatClock } from '../../screens/session/format';
import { BODYWEIGHT, type ExerciseHistory, type RecordEvent, type WorkoutEntry } from './records';

// Turns histories into the exact rows and texts the Progress screens and the workout summary show,
// so the screens only render and every wording rule is tested here.

const TREND_WORKOUTS = 8;
const CHART_WORKOUTS = 12;
const RECENT_LIMIT = 4;
const GAINS_LIMIT = 3;
const HOLD_STEP_S = 5;
const RECENT_DAYS = 7;
const CURRENT_DAYS = 28;
const DAY_MS = 24 * 60 * 60 * 1000;

const live = (h: ExerciseHistory) => h.exercise.deleted_at === null;

// "12 reps" / "45s" / "1:30".
export function formatValue(value: number, kind: Exercise['kind']): string {
  if (kind === 'reps') return `${value} reps`;
  return value >= 60 ? formatClock(value) : `${value}s`;
}

// The number alone, where the label already says "reps": "8" / "1:30".
export const bare = (value: number, kind: Exercise['kind']) => (kind === 'reps' ? `${value}` : formatValue(value, kind));
const bucketName = (bucket: number) => (bucket === BODYWEIGHT ? 'bodyweight' : formatKg(bucket));
const atWeight = (text: string, bucket: number) => (bucket === BODYWEIGHT ? text : `${text} @ ${formatKg(bucket)}`);

// The weight the owner is working at now: the heaviest set among each routine's latest workout, so a light day doesn't
// hide the heavy one. Headlines and trends only look at it, so moving up a weight never reads as a drop. Counted back
// from the last workout and not from today, so a break from training changes nothing; a routine no longer done drops out.
export function currentBucket(h: ExerciseHistory): number {
  // A weight tried for 0 reps isn't one to work at yet, unless nothing else was ever managed.
  const liftedIn = (w: WorkoutEntry) => [...w.best.keys()].filter((bucket) => w.best.get(bucket)! > 0);
  const lifted = h.workouts.filter((w) => liftedIn(w).length > 0);
  if (lifted.length === 0) return Math.max(...h.workouts[h.workouts.length - 1].best.keys());
  const last = new Date(lifted[lifted.length - 1].startedAt);
  const latest = new Map(lifted.filter((w) => within(w.startedAt, last, CURRENT_DAYS)).map((w) => [w.routineId, w]));
  return Math.max(...[...latest.values()].flatMap(liftedIn));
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
/** What the app calls "New". */
export const isRecent = (startedAt: ISO, now: Date) => within(startedAt, now, RECENT_DAYS);

export function exerciseDetail(h: ExerciseHistory, now: Date): ExerciseDetail {
  const { kind } = h.exercise;
  // A row's 🏆 means its current value was set recently, i.e. the row's latest record event is recent.
  const recent = (type: RecordEvent['type'], bucket: number | null) => {
    const last = h.events.filter((e) => e.type === type && e.bucket === bucket).pop();
    return last !== undefined && within(last.startedAt, now, RECENT_DAYS);
  };
  const bestAt = (bucket: number) => Math.max(...atBucket(h, bucket).map((w) => w.best.get(bucket)!));
  // A weight tried for 0 reps is no record, and has nothing to show on a chart.
  const buckets = [...new Set(h.workouts.flatMap((w) => [...w.best.keys()]))].filter((b) => bestAt(b) > 0).sort((a, b) => a - b);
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

// The first workout that managed any: an attempt with 0 reps is no starting point to measure from.
function startAt(h: ExerciseHistory, bucket: number): WorkoutEntry {
  const workouts = atBucket(h, bucket);
  return workouts.find((w) => w.best.get(bucket)! > 0) ?? workouts[0];
}

export interface BucketStory {
  best: number; from: number; since: LocalDate; workouts: number;
  recent: boolean; // the best was set in the last 7 days
  next: number; // one more rep, or the next full 5 seconds
}

export function bucketStory(h: ExerciseHistory, bucket: number, now: Date): BucketStory {
  const workouts = atBucket(h, bucket);
  const best = Math.max(...workouts.map((w) => w.best.get(bucket)!));
  const start = startAt(h, bucket);
  const record = h.events.filter((e) => e.type === 'bucket' && e.bucket === bucket).pop();
  return {
    best, from: start.best.get(bucket)!, since: toLocalDate(start.startedAt), workouts: workouts.length,
    recent: record !== undefined && within(record.startedAt, now, RECENT_DAYS),
    next: h.exercise.kind === 'reps' ? best + 1 : (Math.floor(best / HOLD_STEP_S) + 1) * HOLD_STEP_S,
  };
}

export interface Gain { exerciseId: string; name: string; kind: Exercise['kind']; gain: string; from: string; best: string; since: LocalDate }

// Ranked by ratio, not difference: +5 pull-ups from 4 is a bigger step than +10 s on a minute's plank. Compared at
// one weight, so moving up to a heavier one never reads as getting worse.
export function biggestGains(hs: Map<string, ExerciseHistory>, limit = GAINS_LIMIT): Gain[] {
  return [...hs.values()].filter(live).flatMap((h) => {
    const [top] = [...new Set(h.workouts.flatMap((w) => [...w.best.keys()]))]
      .map((bucket) => {
        const start = startAt(h, bucket);
        const from = start.best.get(bucket)!;
        const best = Math.max(...atBucket(h, bucket).map((w) => w.best.get(bucket)!));
        return { h, bucket, from, best, since: toLocalDate(start.startedAt) };
      })
      .filter((g) => g.from > 0 && g.best > g.from)
      .sort((a, b) => b.best / b.from - a.best / a.from);
    return top ? [top] : [];
  })
    .sort((a, b) => b.best / b.from - a.best / a.from)
    .slice(0, limit)
    .map(({ h, bucket, from, best, since }) => {
      const { id, name, kind } = h.exercise;
      return { exerciseId: id, name: atWeight(name, bucket), kind, gain: `+${bare(best - from, kind)}`, from: bare(from, kind), best: bare(best, kind), since };
    });
}

/** Finds one record again: small enough to travel with a link. */
export type RecordRef = Pick<RecordEvent, 'sessionId' | 'type' | 'bucket'>;

export interface RecentRecord { exerciseId: string; name: string; heaviest: boolean; from: string; to: string; date: LocalDate; record: RecordRef }

// Newest first. Workout totals stay on the move's own page: they nearly always come with a better set, so
// listing both showed the same move twice.
const setRecords = (hs: Map<string, ExerciseHistory>) =>
  [...hs.values()].filter(live)
    .flatMap((h) => h.events.filter((e) => e.type !== 'workout').map((e) => ({ e, h })))
    .sort((a, b) => b.e.startedAt.localeCompare(a.e.startedAt));

// One row per move per workout: a better set wins over a heavier weight, and the heaviest such set over lighter ones.
export function recentRecords(hs: Map<string, ExerciseHistory>, limit = RECENT_LIMIT): RecentRecord[] {
  const rank = (e: RecordEvent) => e.bucket ?? -1;
  const rows = new Map<string, { e: RecordEvent; h: ExerciseHistory }>();
  for (const x of setRecords(hs)) {
    const key = `${x.e.exerciseId}|${x.e.sessionId}`;
    const shown = rows.get(key);
    if (!shown || rank(x.e) > rank(shown.e)) rows.set(key, x);
  }
  return [...rows.values()].slice(0, limit).map(({ e, h }) => {
    const heaviest = e.type === 'heaviest';
    const text = (v: number) => (heaviest ? formatKg(v) : bare(v, h.exercise.kind));
    return {
      exerciseId: h.exercise.id, name: atWeight(h.exercise.name, e.bucket ?? BODYWEIGHT), heaviest,
      from: text(e.previous), to: text(e.value), date: toLocalDate(e.startedAt),
      record: { sessionId: e.sessionId, type: e.type, bucket: e.bucket },
    };
  });
}

export const findRecord = (h: ExerciseHistory, ref: RecordRef | undefined): RecordEvent | undefined =>
  ref && h.events.find((e) => e.sessionId === ref.sessionId && e.type === ref.type && e.bucket === ref.bucket);

export function movesImproved(hs: Map<string, ExerciseHistory>, now: Date): number {
  return new Set(setRecords(hs).filter(({ e }) => within(e.startedAt, now, RECENT_DAYS)).map(({ e }) => e.exerciseId)).size;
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
