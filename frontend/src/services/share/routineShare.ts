import type { Exercise, RoutineExercise } from '../../db/types';
import { combineLevels, keysAt, muscleName, musclesOf, type MuscleKey } from '../../lib/muscles';
import type { ImportItem, ImportRoutine } from '../import/parse';
import { levelsFor, sharedLevels } from '../import/plan';

// The other phone knows the muscles of the app's own moves. Leaving them out keeps the link short, unless the owner
// changed them.
function musclesToSend(move: Exercise): ImportItem['muscles'] {
  const own = musclesOf(move);
  const known = levelsFor({ name: move.name }, {});
  const keys = Object.keys({ ...own, ...known }) as MuscleKey[];
  return keys.every((k) => own[k] === known[k]) ? {} : own;
}

/**
 * What a friend gets: the moves, never how much the owner lifts or their notes. Every field is picked by hand, so a
 * new column is not sent by accident.
 */
export function toShared(name: string, rows: RoutineExercise[], library: Exercise[]): ImportRoutine {
  const byId = new Map(library.map((e) => [e.id, e]));
  const kept = rows.filter((r) => byId.has(r.exercise_id));
  const letters = new Map<string, string>();
  const supersetOf = (group: string | null): string | null => {
    // A tag can stay behind on a single move; the editor shows that as a plain move too.
    if (!group || kept.filter((r) => r.superset_group === group).length < 2) return null;
    if (!letters.has(group)) letters.set(group, String.fromCharCode(65 + letters.size));
    return letters.get(group)!;
  };
  return {
    name: name.trim(),
    items: kept.map((r): ImportItem => {
      const move = byId.get(r.exercise_id)!;
      return {
        exercise: move.name.trim(), sets: r.target_sets, rest_seconds: r.rest_seconds,
        // By kind: a move switched from reps to time keeps its old reps on the row, where nobody sees them.
        reps: move.kind === 'reps' ? r.target_reps : null, seconds: move.kind === 'time' ? r.target_seconds : null,
        superset: supersetOf(r.superset_group), weight_kg: null, per_side: move.per_side ?? false,
        muscles: musclesToSend(move),
        weighted: (move.weight_kg ?? null) !== null,
      };
    }),
  };
}

/** Per move, the rest after each set. null inside a superset: the rest comes after its last move. */
export const restsOf = (items: ImportItem[]): (number | null)[] =>
  items.map((i, n) => (i.superset !== null && items[n + 1]?.superset === i.superset ? null : i.rest_seconds));

export function targetText(i: ImportItem): string {
  return `${i.sets} × ${i.reps ?? `${i.seconds} s`}${i.per_side ? ' per side' : ''}`;
}

function mainMuscles(routine: ImportRoutine): string {
  const levels = combineLevels(routine.items.map((i) => sharedLevels(i.exercise, i.muscles)));
  const words = keysAt(levels, 'main').map((k) => muscleName(k).toLowerCase()).join(', ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Written for WhatsApp, where *stars* make text bold. */
export function shareMessage(routine: ImportRoutine, link: string): string {
  const each = restsOf(routine.items);
  const rests = new Set(each.filter((r) => r !== null));
  const lines = routine.items.map((i, n) =>
    `${n + 1}. ${i.exercise} · ${targetText(i)}${rests.size > 1 && each[n] !== null ? ` · rest ${each[n]} s` : ''}${i.superset ? ` (superset ${i.superset})` : ''}`);
  const rest = rests.size === 1 ? ['', `⏱ Rest ${[...rests][0]} s between sets`] : [];
  // WhatsApp reads these as bold, italic, crossed out and code, so inside the name they would change how it looks.
  const title = `💪 *${routine.name.replace(/[*_~`]/g, ' ').replace(/\s+/g, ' ').trim()}*`;
  const muscles = mainMuscles(routine);
  return [title, ...(muscles ? [muscles] : []), '', ...lines, ...rest, '', '👉 Tap to see it and add it:', link].join('\n');
}
