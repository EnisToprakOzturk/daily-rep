import type { Exercise, LocalDate, SetLog } from '../../db/types';
import { formatKg } from '../../lib/weight';
import { dayMonth } from '../../screens/history/format';
import { groupMoves } from '../../screens/session/format';
import { setsPerMuscle } from '../muscles';
import type { BeatenRecord } from '../progress/views';
import type { WorkoutPicture } from './picture';

export interface WorkoutInput {
  name: string;
  date: LocalDate;
  minutes: number | null; // without pauses
  sets: SetLog[]; // in the order they were done
  nameOf: (exerciseId: string) => string;
  records: BeatenRecord[];
  exercises: Map<string, Exercise>;
}

const plural = (n: number, word: string) => (n === 1 ? word : `${word}s`);

// Shorter than setsText in the app: a friend reads it in a chat, small, and next to the name.
function moveText(sets: SetLog[]): string {
  const value = (s: SetLog) => {
    if (s.reps !== null) return `${s.reps}`;
    const right = s.right_duration_seconds ?? null;
    return `${s.duration_seconds ?? 0}${right === null ? '' : `/${right}`} s`;
  };
  const load = (s: SetLog) => (s.weight_kg ? formatKg(s.weight_kg) : '');
  if (new Set(sets.map(load)).size > 1) return sets.map((s) => (load(s) ? `${value(s)} @ ${load(s)}` : value(s))).join(', ');
  const values = sets.map(value);
  const body = new Set(values).size === 1 ? `${values.length} × ${values[0]}` : values.join(', ');
  return load(sets[0]) ? `${body} · ${load(sets[0])}` : body;
}

/** Both looks, the one to show first in front: yellow means a new record. */
export function workoutPictures({ name, date, minutes, sets, nameOf, records, exercises }: WorkoutInput): WorkoutPicture[] {
  const beaten = new Set(records.map((r) => r.exerciseId));
  const picture = {
    kind: 'workout' as const, title: name, date: dayMonth(date),
    stats: [
      ...(minutes === null ? [] : [{ value: `${minutes} min`, label: 'Time' }]),
      { value: `${sets.length}`, label: plural(sets.length, 'Set') },
      ...(records.length === 0 ? [] : [{ value: `${records.length}`, label: plural(records.length, 'New record') }]),
    ],
    moves: groupMoves(sets).map((g) => ({
      name: nameOf(g.exerciseId), text: moveText(g.sets), short: `${g.sets.length} ${plural(g.sets.length, 'set')}`, record: beaten.has(g.exerciseId),
    })),
    levels: setsPerMuscle(sets, exercises).levels,
  };
  const looks = records.length > 0 ? (['yellow', 'dark'] as const) : (['dark', 'yellow'] as const);
  return looks.map((look) => ({ ...picture, look }));
}
