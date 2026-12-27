import type { DailyRepDB } from '../../db/database';
import type { Exercise, Local, Routine, RoutineExercise } from '../../db/types';
import { newRow, touch } from '../../db/rows';
import { isLive } from '../../db/repos/live';
import { ValidationError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { effectiveWeight } from '../../lib/weight';
import { musclesOf, toColumns, type MuscleLevels } from '../../lib/muscles';
import { hasMuscles, starterFor } from '../starters/starterMuscles';
import type { Clock } from '../timer';
import { nameKey, type ImportDoc, type ImportItem } from './parse';

/** Per unmatched move (moveKey): an existing exercise id to use, or null to create a new exercise. */
export type ExerciseChoice = Record<string, string | null>;

export interface ImportPlan {
  routines: { sourceName: string; savedName: string }[];
  newExercises: { key: string; name: string; kind: Exercise['kind']; weight_kg: number | null; per_side: boolean; levels: MuscleLevels }[];
  /** Weights given for bodyweight exercises. Those stay bodyweight, so the review says what is dropped. */
  weightsLeftOut: { name: string; kg: number }[];
  /** Exercises already in the library that have no muscles yet and get some. */
  muscleFills: { exerciseId: string; name: string; levels: MuscleLevels }[];
  /** Per routine and move: the weight it will be saved with. null = bodyweight, 0 = still to be set. */
  weights: (number | null)[][];
  errors: string[];
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const kindOf = (item: ImportItem): Exercise['kind'] => (item.seconds !== null ? 'time' : 'reps');

// Name and kind: someone can have a "Plank" in reps and another in seconds.
export const moveKey = (name: string, kind: Exercise['kind']) => `${nameKey(name)}|${kind}`;

/** Which of the user's moves an imported one stands for. One rule for the review and for saving, so they always agree. */
function resolver(exercises: Local<Exercise>[], doc: ImportDoc, choices: ExerciseChoice) {
  const byId = new Map(exercises.map((e) => [e.id, e]));
  const byMove = new Map(exercises.map((e) => [moveKey(e.name, e.kind), e]));
  const byName = new Map(exercises.map((e) => [nameKey(e.name), e]));
  return (item: ImportItem): Local<Exercise> | undefined => {
    const key = moveKey(item.exercise, kindOf(item));
    const chosen = choices[key];
    if (chosen) return byId.get(chosen);
    // An explicit "create new" wins over a name match only for names the user was asked about.
    if (chosen === null) return undefined;
    // An AI can be asked to correct its plan, so it gets an error about the other kind. A friend's routine can't be
    // corrected, so there it is another move.
    return byMove.get(key) ?? (doc.shared ? undefined : byName.get(nameKey(item.exercise)));
  };
}

const isEmpty = (levels: MuscleLevels) => Object.keys(levels).length === 0;

/** The app's own muscles win over the AI's: they were checked, and don't differ from one chat to the next. */
export function levelsFor(move: { id?: string; name: string }, given: MuscleLevels): MuscleLevels {
  const starter = starterFor(move);
  if (!starter) return given;
  return musclesOf({ main_muscles: starter.main.join(','), helper_muscles: starter.helper.join(',') });
}

/** In a friend's routine it is the other way round: muscles are only sent when they differ from the app's own. */
export const sharedLevels = (name: string, sent: MuscleLevels): MuscleLevels => (isEmpty(sent) ? levelsFor({ name }, sent) : sent);

export function createImporter(db: DailyRepDB, clock: Clock) {
  async function plan(doc: ImportDoc, choices: ExerciseChoice): Promise<ImportPlan> {
    const exercises = (await db.exercises.toArray()).filter(isLive);
    const resolve = resolver(exercises, doc, choices);

    const errors: string[] = [];
    const newByKey = new Map<string, ImportPlan['newExercises'][number]>();
    const leftOut = new Map<string, ImportPlan['weightsLeftOut'][number]>();
    const fills = new Map<string, ImportPlan['muscleFills'][number]>();

    for (const item of doc.routines.flatMap((r) => r.items)) {
      const kind = kindOf(item);
      const key = moveKey(item.exercise, kind);
      const existing = resolve(item);
      if (existing) {
        if (existing.kind !== kind) {
          const msg = existing.kind === 'reps'
            ? `"${existing.name}" is a reps exercise but the AI gave seconds`
            : `"${existing.name}" is a timed exercise but the AI gave reps`;
          if (!errors.includes(msg)) errors.push(msg);
        }
        // 0 kg on a bodyweight move means the same thing, so there is nothing to tell.
        if (item.weight_kg && (existing.weight_kg ?? null) === null) {
          leftOut.set(`${existing.id}|${item.weight_kg}`, { name: existing.name, kg: item.weight_kg });
        }
        // A friend's routine never changes the moves someone already has.
        if (!doc.shared && !hasMuscles(existing) && !fills.has(existing.id)) {
          const levels = levelsFor(existing, item.muscles);
          if (!isEmpty(levels)) fills.set(existing.id, { exerciseId: existing.id, name: existing.name, levels });
        }
        continue;
      }
      const entry = newByKey.get(key) ?? { key, name: item.exercise, kind, weight_kg: null, per_side: false, levels: {} };
      if (entry.weight_kg === null) entry.weight_kg = item.weight_kg ?? (item.weighted ? 0 : null);
      // One mention is enough: the AI may only flag the first use of a new per-side exercise.
      if (item.per_side === true) entry.per_side = true;
      if (isEmpty(entry.levels)) entry.levels = doc.shared ? sharedLevels(item.exercise, item.muscles) : levelsFor({ name: item.exercise }, item.muscles);
      newByKey.set(key, entry);
    }
    for (const entry of newByKey.values()) {
      // Most likely a slip of the AI. A friend's routine can really have both.
      if (!doc.shared && entry.kind === 'reps' && newByKey.has(moveKey(entry.name, 'time'))) errors.push(`"${entry.name}" is used with both reps and seconds`);
    }

    const today = new Date(clock());
    const stamp = `${MONTHS[today.getMonth()]} ${today.getDate()}`;
    const taken = new Set((await db.routines.toArray()).filter(isLive).map((r) => r.name));
    const routines = doc.routines.map((r) => {
      let savedName = doc.shared && !taken.has(r.name) ? r.name : `${r.name} (${stamp})`;
      for (let n = 2; taken.has(savedName); n++) savedName = `${r.name} (${stamp}, ${n})`;
      taken.add(savedName);
      return { sourceName: r.name, savedName };
    });

    return {
      routines,
      newExercises: [...newByKey.values()],
      weightsLeftOut: [...leftOut.values()],
      muscleFills: [...fills.values()],
      weights: doc.routines.map((r) => r.items.map((item) =>
        effectiveWeight(resolve(item) ?? newByKey.get(moveKey(item.exercise, kindOf(item))), item))),
      errors,
    };
  }

  async function apply(doc: ImportDoc, choices: ExerciseChoice): Promise<{ routineIds: string[] }> {
    const p = await plan(doc, choices);
    if (p.errors.length > 0) throw new ValidationError(p.errors[0]);
    const now = new Date(clock());

    const routineIds = await db.transaction('rw', db.exercises, db.routines, db.routine_exercises, async () => {
      const live = (await db.exercises.toArray()).filter(isLive);
      const resolve = resolver(live, doc, choices);
      const created = new Map<string, Local<Exercise>>();
      for (const n of p.newExercises) {
        const row = newRow<Exercise>({
          name: n.name, kind: n.kind, notes: '', has_photo: false, weight_kg: n.weight_kg, per_side: n.per_side,
          ...toColumns(n.levels),
        }, now);
        await db.exercises.add(row);
        created.set(n.key, row);
      }
      for (const f of p.muscleFills) {
        await db.exercises.put(touch(live.find((e) => e.id === f.exerciseId)!, toColumns(f.levels), now));
      }

      // Imported routines always go after the existing ones; nothing existing is touched.
      let position = (await db.routines.toArray()).filter(isLive).reduce((m, r) => Math.max(m, r.position + 1), 0);
      const ids: string[] = [];
      for (const [k, r] of doc.routines.entries()) {
        const routine = newRow<Routine>({ name: p.routines[k].savedName, position: position++ }, now);
        await db.routines.add(routine);
        const groups = new Map<string, string>();
        const rows = r.items.map((item, i) => {
          let group: string | null = null;
          if (item.superset !== null) {
            if (!groups.has(item.superset)) groups.set(item.superset, crypto.randomUUID());
            group = groups.get(item.superset)!;
          }
          const exercise = resolve(item) ?? created.get(moveKey(item.exercise, kindOf(item)));
          return newRow<RoutineExercise>({
            routine_id: routine.id, exercise_id: exercise!.id, position: i,
            target_sets: item.sets, target_reps: item.reps, target_seconds: item.seconds,
            rest_seconds: item.rest_seconds, superset_group: group,
            weight_kg: effectiveWeight(exercise, item),
          }, now);
        });
        await db.routine_exercises.bulkAdd(rows);
        ids.push(routine.id);
      }
      return ids;
    });
    logger.debug('importer.apply', 'imported routines', {
      routines: routineIds.length, newExercises: p.newExercises.length, weightsLeftOut: p.weightsLeftOut.length,
      muscleFills: p.muscleFills.length,
    });
    return { routineIds };
  }

  return { plan, apply };
}

export type Importer = ReturnType<typeof createImporter>;
