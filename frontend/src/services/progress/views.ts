import type { Exercise, ISO, LocalDate } from '../../db/types';
import { toLocalDate } from '../../lib/dates';
import { formatKg } from '../../lib/weight';
import { formatClock } from '../../screens/session/format';
import { lastWay, trackOf, waysDone, type ExerciseHistory, type RecordEvent, type Way } from './records';

// Turns histories into the exact rows and texts the Progress screens and the workout summary show,
// so the screens only render and every wording rule is tested here.

const TREND_WORKOUTS = 8;
const RECENT_LIMIT = 4;
const GAINS_LIMIT = 3;
const HOLD_STEP_S = 5;
const RECENT_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

const live = (h: ExerciseHistory) => h.exercise.deleted_at === null;

// "12 reps" / "45s" / "1:30".
export function formatValue(value: number, kind: Exercise['kind']): string {
  if (kind === 'reps') return `${value} reps`;
  return value >= 60 ? formatClock(value) : `${value}s`;
}

// The number alone, where the label already says "reps": "8" / "1:30".
export const bare = (value: number, kind: Exercise['kind']) => (kind === 'reps' ? `${value}` : formatValue(value, kind));
/** What was reached, on its own: "80 kg", "8" or "1:30". */
export const reached = (value: number, way: Way, kind: Exercise['kind']) => (way === 'weight' ? formatKg(value) : bare(value, kind));

export interface ExerciseSummary { exerciseId: string; name: string; headline: string; trend: number[]; lastDone: ISO }

export function exerciseSummaries(hs: Map<string, ExerciseHistory>): ExerciseSummary[] {
  return [...hs.values()]
    .filter(live)
    .map((h) => {
      const way = lastWay(h);
      const values = trackOf(h, way).map((p) => p.value);
      const best = Math.max(...values);
      const { kind } = h.exercise;
      const headline = way === 'weight' ? (best > 0 ? `Heaviest ${formatKg(best)}` : 'Not lifted yet')
        : `${kind === 'reps' ? 'Best' : 'Longest'} ${formatValue(best, kind)}`;
      return {
        exerciseId: h.exercise.id, name: h.exercise.name, headline,
        trend: values.slice(-TREND_WORKOUTS), lastDone: h.workouts[h.workouts.length - 1].startedAt,
      };
    })
    .sort((a, b) => b.lastDone.localeCompare(a.lastDone));
}

const within = (startedAt: ISO, now: Date, days: number) => Date.parse(startedAt) >= now.getTime() - days * DAY_MS;
/** What the app calls "New". */
export const isRecent = (startedAt: ISO, now: Date) => within(startedAt, now, RECENT_DAYS);

export interface WayStory {
  best: number; date: LocalDate; // the record, and the day it was reached
  from: number; since: LocalDate; // the first workout that managed any
  recent: boolean; // a record from the last 7 days
  next: number | null; // one more rep, or the next full 5 seconds; nobody but the owner knows the next weight
}

export function wayStory(h: ExerciseHistory, way: Way, now: Date): WayStory {
  const track = trackOf(h, way);
  const best = Math.max(...track.map((p) => p.value));
  const at = track.find((p) => p.value === best)!.workout.startedAt;
  const start = track[0];
  return {
    best, date: toLocalDate(at), from: start.value, since: toLocalDate(start.workout.startedAt),
    recent: h.events.some((e) => e.way === way && e.startedAt === at) && isRecent(at, now),
    next: way === 'weight' ? null : h.exercise.kind === 'reps' ? best + 1 : (Math.floor(best / HOLD_STEP_S) + 1) * HOLD_STEP_S,
  };
}

export interface Gain { exerciseId: string; name: string; gain: string; unit: 'reps' | 'kg' | ''; from: string; best: string; since: LocalDate }

// Ranked by ratio, not difference: +5 pull-ups from 4 is a bigger step than +10 s on a minute's plank. A move done
// both ways is listed once, with the way that improved most.
export function biggestGains(hs: Map<string, ExerciseHistory>, limit = GAINS_LIMIT): Gain[] {
  return [...hs.values()].filter(live).flatMap((h) => {
    const [top] = waysDone(h)
      .map((way) => {
        const [start, ...rest] = trackOf(h, way);
        const best = Math.max(start.value, ...rest.map((p) => p.value));
        return { h, way, from: start.value, best, since: toLocalDate(start.workout.startedAt) };
      })
      .filter((g) => g.best > g.from)
      .sort((a, b) => b.best / b.from - a.best / a.from);
    return top ? [top] : [];
  })
    .sort((a, b) => b.best / b.from - a.best / a.from)
    .slice(0, limit)
    .map(({ h, way, from, best, since }) => {
      const { id, name, kind } = h.exercise;
      if (way === 'weight') {
        const more = Math.round((best - from) * 100) / 100;
        return { exerciseId: id, name, gain: `+${more}`, unit: 'kg', from: `${from}`, best: formatKg(best), since };
      }
      return { exerciseId: id, name, gain: `+${bare(best - from, kind)}`, unit: kind === 'reps' ? 'reps' : '', from: bare(from, kind), best: bare(best, kind), since };
    });
}

/** Finds one record again: small enough to travel with a link. */
export type RecordRef = Pick<RecordEvent, 'sessionId' | 'way'>;

export interface RecentRecord { exerciseId: string; name: string; heaviest: boolean; from: string; to: string; date: LocalDate; record: RecordRef }

// Newest first.
const setRecords = (hs: Map<string, ExerciseHistory>) =>
  [...hs.values()].filter(live)
    .flatMap((h) => h.events.map((e) => ({ e, h })))
    .sort((a, b) => b.e.startedAt.localeCompare(a.e.startedAt));

export function recentRecords(hs: Map<string, ExerciseHistory>, limit = RECENT_LIMIT): RecentRecord[] {
  return setRecords(hs).slice(0, limit).map(({ e, h }) => ({
    exerciseId: h.exercise.id, name: h.exercise.name, heaviest: e.way === 'weight',
    from: reached(e.previous, e.way, h.exercise.kind), to: reached(e.value, e.way, h.exercise.kind),
    date: toLocalDate(e.startedAt), record: { sessionId: e.sessionId, way: e.way },
  }));
}

export const findRecord = (h: ExerciseHistory, ref: RecordRef | undefined): RecordEvent | undefined =>
  ref && h.events.find((e) => e.sessionId === ref.sessionId && e.way === ref.way);

export function movesImproved(hs: Map<string, ExerciseHistory>, now: Date): number {
  return new Set(setRecords(hs).filter(({ e }) => within(e.startedAt, now, RECENT_DAYS)).map(({ e }) => e.exerciseId)).size;
}

export interface BeatenRecord { exerciseId: string; text: string }

function beatenText(name: string, e: RecordEvent, kind: Exercise['kind']): string {
  const value = e.way === 'weight' ? formatKg(e.value) : formatValue(e.value, kind);
  return `${name}: ${value} (was ${reached(e.previous, e.way, kind)})`;
}

// Name order keeps the summary's line stable regardless of how the database returned the sets.
export function recordsBeatenIn(hs: Map<string, ExerciseHistory>, sessionId: string): BeatenRecord[] {
  return [...hs.values()]
    .sort((a, b) => a.exercise.name.localeCompare(b.exercise.name))
    .flatMap((h) => h.events
      .filter((e) => e.sessionId === sessionId)
      .map((e) => ({ exerciseId: h.exercise.id, text: beatenText(h.exercise.name, e, h.exercise.kind) })));
}
