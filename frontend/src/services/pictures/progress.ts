import type { Exercise, ISO } from '../../db/types';
import { parseLocalDate, toLocalDate } from '../../lib/dates';
import { formatKg } from '../../lib/weight';
import { dayMonth } from '../../screens/history/format';
import { formatClock } from '../../screens/session/format';
import { trackOf, type ExerciseHistory, type RecordEvent, type Way } from '../progress/records';
import { isRecent } from '../progress/views';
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

/** The way up in two looks: the best so far as a line, and every workout as a bar. */
function wayUp(h: ExerciseHistory, way: Way): [LinePicture, BarsPicture] | null {
  const track = trackOf(h, way).map((p) => ({ at: p.workout.startedAt, value: p.value }));
  const best = Math.max(...track.map((p) => p.value));
  if (best <= track[0].value) return null;

  const { kind, name } = h.exercise;
  const start = track[0];
  const until = track.slice(0, track.findIndex((p) => p.value === best) + 1);
  const end = until[until.length - 1];
  // Under a minute the headline says "s" once, for both numbers.
  const text = (v: number) => (way === 'weight' || kind === 'reps' || best < 60 ? `${v}` : hold(v));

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
  const [to, gain] = way === 'weight' ? [formatKg(best), `${formatKg(more)} heavier`]
    : kind === 'reps' ? [plural(best, 'rep'), `${more} more ${more === 1 ? 'rep' : 'reps'}`]
      : [hold(best), `${hold(more)} longer`];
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

function bestPicture(h: ExerciseHistory, now: Date, way: Way, opened?: RecordEvent): BestPicture | null {
  const { kind, name } = h.exercise;
  const track = trackOf(h, way);
  const start = track[0];
  // Every record beats the one before, so the last one is the best. Without any, the first workout still is.
  const record = opened ?? h.events.filter((e) => e.way === way).pop();
  const best = track.find((p) => p.workout.sessionId === record?.sessionId) ?? start;
  if (best.value === 0) return null;

  const at = best.workout.startedAt;
  const base = { kind: 'best' as const, look: 'yellow' as const, title: name, date: fullDate(at) };
  const { value } = best;
  const said = way === 'weight' ? { big: `${value}`, unit: `kg · ${amount(best.workout.best.get(value) ?? 0, kind)}` }
    : kind === 'reps' ? { big: `${value}`, unit: value === 1 ? 'rep' : 'reps' }
      : { big: value >= 60 ? formatClock(value) : `${value}`, unit: value >= 60 ? 'minutes' : 'seconds' };
  if (!record && track.length === 1) return { ...base, ...said, heading: 'First time', note: '' };

  const text = (v: number) => (way === 'weight' ? formatKg(v) : kind === 'reps' ? `${v}` : hold(v));
  const isNew = record !== undefined && isRecent(at, now);
  // A first success after 0 reps beat nothing worth telling.
  const before = isNew && record.previous > 0 ? `Before: ${text(record.previous)}` : '';
  // Not when the start says nothing new: it was the one beaten, or nothing changed since.
  const showStart = start.value < value && !(isNew && record.previous === start.value);
  const started = showStart ? `started at ${text(start.value)} on ${day(start.workout.startedAt, at)}` : '';
  const note = before && started ? `${before} · ${started}` : before || started.replace(/^s/, 'S');
  return { ...base, ...said, heading: isNew ? 'New personal best' : 'Personal best', note };
}

/** The one to show first in front. `record`: the row in Recent records the move was opened from. */
export function progressPictures(h: ExerciseHistory, now: Date, way: Way, record?: RecordEvent): Picture[] {
  const up = wayUp(h, way) ?? [];
  const best = bestPicture(h, now, way, record);
  return (record ? [best, ...up] : [...up, best]).filter((p) => p !== null);
}
