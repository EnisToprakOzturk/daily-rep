import type { Exercise, ISO } from '../../db/types';
import { parseLocalDate, toLocalDate } from '../../lib/dates';
import { formatKg } from '../../lib/weight';
import { dayMonth } from '../../screens/history/format';
import { formatClock } from '../../screens/session/format';
import { BODYWEIGHT, type ExerciseHistory, type RecordEvent, type WorkoutEntry } from '../progress/records';
import { currentBucket, isRecent } from '../progress/views';
import type { BarsPicture, BestPicture, LinePicture, Picture } from './picture';

const DAY_MS = 24 * 60 * 60 * 1000;
const dateOf = (at: ISO) => parseLocalDate(toLocalDate(at));
/** With the year when `other`, the date it is read next to, is in another one. */
const day = (at: ISO, other: ISO) => {
  const year = dateOf(at).getFullYear();
  return `${dayMonth(toLocalDate(at))}${year === dateOf(other).getFullYear() ? '' : ` ${year}`}`;
};
const fullDate = (at: ISO) => dateOf(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const plural = (n: number, word: string) => `${n} ${n === 1 ? word : `${word}s`}`;
const hold = (s: number) => (s >= 60 ? formatClock(s) : `${s} s`);
const amount = (v: number, kind: Exercise['kind']) => (kind === 'reps' ? plural(v, 'rep') : hold(v));

/** The values of one thing over time: the weight, or the reps or seconds at one weight. */
interface Track { type: 'heaviest' | 'bucket'; bucket: number; points: { at: ISO; value: number }[] }

/** The heaviest weight really lifted: one tried for 0 reps is nothing to show a friend. */
const heaviestDone = (w: WorkoutEntry) => Math.max(BODYWEIGHT, ...[...w.best].filter(([, done]) => done > 0).map(([bucket]) => bucket));

function trackOf(h: ExerciseHistory, type: Track['type'], bucket: number): Track {
  const valueIn = (w: WorkoutEntry) => (type === 'heaviest' ? heaviestDone(w) : w.best.get(bucket) ?? 0);
  // An attempt with 0 reps is no starting point to measure from.
  return { type, bucket, points: h.workouts.map((w) => ({ at: w.startedAt, value: valueIn(w) })).filter((p) => p.value > 0) };
}

const maxOf = (t: Track) => Math.max(0, ...t.points.map((p) => p.value));

/** The way up in two looks: the best so far as a line, and every workout as a bar. */
function wayUp(h: ExerciseHistory): [LinePicture, BarsPicture] | null {
  const weight = trackOf(h, 'heaviest', BODYWEIGHT);
  let track = weight;
  if (maxOf(weight) <= (weight.points[0]?.value ?? 0)) {
    track = trackOf(h, 'bucket', currentBucket(h));
    // The current weight was only tried so far.
    if (track.points.length === 0) track = trackOf(h, 'bucket', maxOf(weight));
  }
  const best = maxOf(track);
  if (track.points.length === 0 || best <= track.points[0].value) return null;

  const { kind, name } = h.exercise;
  const start = track.points[0];
  const until = track.points.slice(0, track.points.findIndex((p) => p.value === best) + 1);
  const end = until[until.length - 1];
  // Under a minute the headline says "s" once, for both numbers.
  const text = (v: number) => (track.type === 'heaviest' || kind === 'reps' || best < 60 ? `${v}` : hold(v));

  let top = 0;
  const bars = until.map((p) => {
    const isBest = p.value > top;
    top = Math.max(top, p.value);
    return { value: p.value, text: text(p.value), best: isBest, top };
  });
  // The best so far, so a light day doesn't read as getting worse.
  const points = bars.map((b, i) => ({ date: day(until[i].at, i === 0 ? end.at : start.at), value: b.top, text: text(b.top) }));

  const days = Math.max(1, Math.round((Date.parse(end.at) - Date.parse(start.at)) / DAY_MS));
  const time = days < 14 ? plural(days, 'day') : plural(Math.round(days / 7), 'week');
  const more = Math.round((best - start.value) * 100) / 100;
  const where = track.type === 'bucket' && track.bucket !== BODYWEIGHT ? ` at ${formatKg(track.bucket)}` : '';
  const [to, gain] = track.type === 'heaviest' ? [formatKg(best), `${formatKg(more)} heavier`]
    : kind === 'reps' ? [plural(best, 'rep'), `${more} more ${more === 1 ? 'rep' : 'reps'}${where}`]
      : [hold(best), `${hold(more)} longer${where}`];
  const said = { look: 'dark' as const, title: name, from: text(start.value), to, caption: `${gain} in ${time}` };
  const newBests = bars.filter((b) => b.best).length - 1; // the first workout is the start, it beat nothing
  return [
    { kind: 'line', ...said, points },
    {
      kind: 'bars', ...said, bars: bars.map(({ value, text: t, best: isBest }) => ({ value, text: t, best: isBest })),
      start: points[0].date, end: points[points.length - 1].date, note: `${plural(bars.length, 'workout')} · ${plural(newBests, 'new best')}`,
    },
  ];
}

/** `isRecord`: it beat something, `previous`, or null when that was 0 reps. */
interface Best { type: Track['type']; bucket: number; value: number; workout: WorkoutEntry; isRecord: boolean; previous: string | null }

const heaviestBefore = (h: ExerciseHistory, workout: WorkoutEntry) =>
  Math.max(BODYWEIGHT, ...h.workouts.slice(0, h.workouts.indexOf(workout)).map(heaviestDone));

function fromRecord(h: ExerciseHistory, e: RecordEvent): Best | null {
  const workout = h.workouts.find((w) => w.sessionId === e.sessionId);
  if (!workout || e.type === 'workout') return null;
  const base = { type: e.type, bucket: e.bucket ?? BODYWEIGHT, value: e.value, workout, isRecord: true };
  if (e.type === 'heaviest') {
    if (!workout.best.get(e.value)) return null; // only tried: the real best is shown instead
    const before = heaviestBefore(h, workout);
    return { ...base, previous: before > BODYWEIGHT ? formatKg(before) : null };
  }
  return { ...base, previous: e.previous === 0 ? null : h.exercise.kind === 'reps' ? `${e.previous}` : hold(e.previous) };
}

/** The heaviest weight with the most done at it; without any weight, the most done. */
function overallBest(h: ExerciseHistory): Best {
  const { kind } = h.exercise;
  const bucket = Math.max(...h.workouts.map(heaviestDone));
  const most = Math.max(...h.workouts.map((w) => w.best.get(bucket) ?? 0));
  const workout = h.workouts.find((w) => w.best.get(bucket) === most) ?? h.workouts[0];
  const best = bucket === BODYWEIGHT ? { type: 'bucket' as const, bucket, value: most, workout } : { type: 'heaviest' as const, bucket, value: bucket, workout };

  // Worked out here, not taken from the records: those also count weights that were only tried.
  const lighter = heaviestBefore(h, workout);
  if (lighter > BODYWEIGHT && lighter < bucket) return { ...best, isRecord: true, previous: formatKg(lighter) };
  const before = h.workouts.slice(0, h.workouts.indexOf(workout)).map((w) => w.best.get(bucket)).filter((v) => v !== undefined);
  const fewer = Math.max(0, ...before);
  const previous = fewer === 0 ? null : bucket === BODYWEIGHT && kind === 'reps' ? `${fewer}` : amount(fewer, kind);
  return { ...best, isRecord: before.length > 0, previous };
}

function bestPicture(h: ExerciseHistory, now: Date, record?: RecordEvent): BestPicture | null {
  const { kind, name } = h.exercise;
  const best = (record && fromRecord(h, record)) ?? overallBest(h);
  const done = best.type === 'heaviest' ? best.workout.best.get(best.value) ?? 0 : best.value;
  if (done === 0) return null;

  const base = { kind: 'best' as const, look: 'yellow' as const, title: name, date: fullDate(best.workout.startedAt) };
  const at = best.bucket !== BODYWEIGHT ? ` · ${formatKg(best.bucket)}` : '';
  const said = best.type === 'heaviest'
    ? { big: `${best.value}`, unit: `kg · ${amount(done, kind)}` }
    : kind === 'reps' ? { big: `${done}`, unit: `${done === 1 ? 'rep' : 'reps'}${at}` }
      : { big: done >= 60 ? formatClock(done) : `${done}`, unit: `${done >= 60 ? 'minutes' : 'seconds'}${at}` };
  if (h.workouts.length === 1) return { ...base, ...said, heading: 'First time', note: '' };

  const start = trackOf(h, best.type, best.bucket).points[0];
  const from = best.type === 'heaviest' ? formatKg(start.value) : kind === 'reps' ? `${start.value}` : hold(start.value);
  const isNew = best.isRecord && isRecent(best.workout.startedAt, now);
  const before = isNew && best.previous !== null ? `Before: ${best.previous}` : '';
  // Not when the start says nothing new: it was the one beaten, or nothing changed since.
  const showStart = start.value < best.value && !(isNew && best.previous === from);
  const started = showStart ? `started at ${from} on ${day(start.at, best.workout.startedAt)}` : '';
  const note = before && started ? `${before} · ${started}` : before || started.replace(/^s/, 'S');
  return { ...base, ...said, heading: isNew ? 'New personal best' : 'Personal best', note };
}

/** The one to show first in front. `record`: the row in Recent records the move was opened from. */
export function progressPictures(h: ExerciseHistory, now: Date, record?: RecordEvent): Picture[] {
  const way = wayUp(h) ?? [];
  const best = bestPicture(h, now, record);
  return (record ? [best, ...way] : [...way, best]).filter((p) => p !== null);
}
