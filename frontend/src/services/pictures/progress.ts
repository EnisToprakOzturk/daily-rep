import type { Exercise, ISO } from '../../db/types';
import { toLocalDate } from '../../lib/dates';
import { formatKg } from '../../lib/weight';
import { dayMonth } from '../../screens/history/format';
import { formatClock } from '../../screens/session/format';
import { BODYWEIGHT, type ExerciseHistory, type RecordEvent, type WorkoutEntry } from '../progress/records';
import { currentBucket, isRecent } from '../progress/views';
import type { BestPicture, LinePicture, Picture } from './picture';

const DAY_MS = 24 * 60 * 60 * 1000;
const day = (at: ISO) => dayMonth(toLocalDate(at));
const plural = (n: number, word: string) => `${n} ${n === 1 ? word : `${word}s`}`;
const hold = (s: number) => (s >= 60 ? formatClock(s) : `${s} s`);
const amount = (v: number, kind: Exercise['kind']) => (kind === 'reps' ? plural(v, 'rep') : hold(v));

/** The values of one thing over time: the weight, or the reps or seconds at one weight. */
interface Track { type: 'heaviest' | 'bucket'; bucket: number; points: { at: ISO; value: number }[] }

function trackOf(h: ExerciseHistory, type: Track['type'], bucket: number): Track {
  const valueIn = (w: WorkoutEntry) => (type === 'heaviest' ? w.heaviest : w.best.get(bucket)) ?? 0;
  // An attempt with 0 reps is no starting point to measure from.
  return { type, bucket, points: h.workouts.map((w) => ({ at: w.startedAt, value: valueIn(w) })).filter((p) => p.value > 0) };
}

const maxOf = (t: Track) => Math.max(0, ...t.points.map((p) => p.value));

function linePicture(h: ExerciseHistory): LinePicture | null {
  const weight = trackOf(h, 'heaviest', BODYWEIGHT);
  const track = weight.points.length > 0 && maxOf(weight) > weight.points[0].value ? weight : trackOf(h, 'bucket', currentBucket(h));
  const best = maxOf(track);
  if (track.points.length === 0 || best <= track.points[0].value) return null;

  const { kind, name } = h.exercise;
  const start = track.points[0];
  const until = track.points.slice(0, track.points.findIndex((p) => p.value === best) + 1);
  let top = 0;
  // The best so far, so a light day doesn't read as getting worse.
  const points = until.map((p) => { top = Math.max(top, p.value); return { date: day(p.at), value: top }; });

  const days = Math.max(1, Math.round((Date.parse(until[until.length - 1].at) - Date.parse(start.at)) / DAY_MS));
  const time = days < 14 ? plural(days, 'day') : plural(Math.round(days / 7), 'week');
  const more = Math.round((best - start.value) * 100) / 100;
  const where = track.type === 'bucket' && track.bucket !== BODYWEIGHT ? ` at ${formatKg(track.bucket)}` : '';
  const base = { kind: 'line' as const, look: 'dark' as const, title: name, points };
  if (track.type === 'heaviest') return { ...base, from: `${start.value}`, to: formatKg(best), caption: `${formatKg(more)} heavier in ${time}` };
  if (kind === 'reps') return { ...base, from: `${start.value}`, to: plural(best, 'rep'), caption: `${more} more ${more === 1 ? 'rep' : 'reps'}${where} in ${time}` };
  return { ...base, from: best < 60 ? `${start.value}` : hold(start.value), to: hold(best), caption: `${hold(more)} longer${where} in ${time}` };
}

interface Best { type: Track['type']; bucket: number; value: number; workout: WorkoutEntry; previous: string | null }

function fromRecord(h: ExerciseHistory, e: RecordEvent): Best | null {
  const workout = h.workouts.find((w) => w.sessionId === e.sessionId);
  if (!workout || e.type === 'workout') return null;
  const previous = e.previous === 0 ? null : e.type === 'heaviest' ? formatKg(e.previous) : h.exercise.kind === 'reps' ? `${e.previous}` : hold(e.previous);
  return { type: e.type, bucket: e.bucket ?? BODYWEIGHT, value: e.value, workout, previous };
}

/** The heaviest weight with the most done at it; without any weight, the most done. */
function overallBest(h: ExerciseHistory): Best {
  const bucket = Math.max(BODYWEIGHT, ...h.workouts.map((w) => w.heaviest ?? BODYWEIGHT));
  const most = Math.max(...h.workouts.map((w) => w.best.get(bucket) ?? 0));
  const workout = h.workouts.find((w) => w.best.get(bucket) === most)!;
  const event = (type: Track['type']) => h.events.find((e) => e.sessionId === workout.sessionId && e.type === type && (type === 'heaviest' || e.bucket === bucket));
  const heavier = event('heaviest');
  const more = event('bucket');
  const previous = heavier ? formatKg(heavier.previous) : more && more.previous > 0
    ? (bucket === BODYWEIGHT && h.exercise.kind === 'reps' ? `${more.previous}` : amount(more.previous, h.exercise.kind)) : null;
  return bucket === BODYWEIGHT ? { type: 'bucket', bucket, value: most, workout, previous } : { type: 'heaviest', bucket, value: bucket, workout, previous };
}

function bestPicture(h: ExerciseHistory, now: Date, record?: RecordEvent): BestPicture | null {
  const { kind, name } = h.exercise;
  const best = (record && fromRecord(h, record)) ?? overallBest(h);
  const done = best.type === 'heaviest' ? best.workout.best.get(best.value) ?? 0 : best.value;
  if (done === 0) return null;

  const base = { kind: 'best' as const, look: 'yellow' as const, title: name };
  const at = best.bucket !== BODYWEIGHT ? ` · ${formatKg(best.bucket)}` : '';
  const said = best.type === 'heaviest'
    ? { big: `${best.value}`, unit: `kg · ${amount(done, kind)}` }
    : kind === 'reps' ? { big: `${done}`, unit: `${done === 1 ? 'rep' : 'reps'}${at}` }
      : { big: done >= 60 ? formatClock(done) : `${done}`, unit: `${done >= 60 ? 'minutes' : 'seconds'}${at}` };
  if (h.workouts.length === 1) return { ...base, ...said, heading: 'First time', note: day(best.workout.startedAt) };

  const start = trackOf(h, best.type, best.bucket).points[0];
  const from = best.type === 'heaviest' ? formatKg(start.value) : kind === 'reps' ? `${start.value}` : hold(start.value);
  const isNew = best.previous !== null && isRecent(best.workout.startedAt, now);
  const first = isNew ? `Before: ${best.previous}` : `Set on ${day(best.workout.startedAt)}`;
  // Not when the start says nothing new: it was the one beaten, or nothing changed since.
  const showStart = start.value < best.value && !(isNew && best.previous === from);
  return { ...base, ...said, heading: isNew ? 'New personal best' : 'Personal best', note: showStart ? `${first} · started at ${from} on ${day(start.at)}` : first };
}

/** The one to show first in front. `record`: the row in Recent records the move was opened from. */
export function progressPictures(h: ExerciseHistory, now: Date, record?: RecordEvent): Picture[] {
  const line = linePicture(h);
  const best = bestPicture(h, now, record);
  return (record ? [best, line] : [line, best]).filter((p) => p !== null);
}
