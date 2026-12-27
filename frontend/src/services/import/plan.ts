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
import { nameKey, type ImportDoc } from './parse';

/** Per unmatched import name (nameKey): an existing exercise id to use, or null to create a new exercise. */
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

const isEmpty = (levels: MuscleLevels) => Object.keys(levels).length === 0;

/** The app's own muscles win over the AI's: they were checked, and don't differ from one chat to the next. */
export function levelsFor(move: { id?: string; name: string }, given: MuscleLevels): MuscleLevels {
  const starter = starterFor(move);
  if (!starter) return given;
  return musclesOf({ main_muscles: starter.main.join(','), helper_muscles: starter.helper.join(',') });
}

export function createImporter(db: DailyRepDB, clock: Clock) {
  async function plan(doc: ImportDoc, choices: ExerciseChoice): Promise<ImportPlan> {
    const exercises = (await db.exercises.toArray()).filter(isLive);
    const byId = new Map(exercises.map((e) => [e.id, e]));
    const byKey = new Map(exercises.map((e) => [nameKey(e.name), e]));
    const resolve = (key: string, kind: Exercise['kind']): Local<Exercise> | undefined => {
      const chosen = choices[key];
      if (chosen) return byId.get(chosen);
      // An explicit "create new" wins over a name match only for names the user was asked about.
      const named = chosen === null ? undefined : byKey.get(key);
      // An AI can be asked to correct its plan; a friend's routine can't, so there the other kind is another move.
      return doc.shared && named?.kind !== kind ? undefined : named;
    };

    const errors: string[] = [];
    const newByKey = new Map<string, ImportPlan['newExercises'][number] & { kinds: Set<Exercise['kind']> }>();
    const leftOut = new Map<string, ImportPlan['weightsLeftOut'][number]>();
    const fills = new Map<string, ImportPlan['muscleFills'][number]>();

    for (const item of doc.routines.flatMap((r) => r.items)) {
      const key = nameKey(item.exercise);
      const kind: Exercise['kind'] = item.seconds !== null ? 'time' : 'reps';
      const existing = resolve(key, kind);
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
      const entry = newByKey.get(key) ?? { key, name: item.exercise, kind, weight_kg: null, per_side: false, levels: {}, kinds: new Set() };
      entry.kinds.add(kind);
      if (entry.weight_kg === null) entry.weight_kg = item.weight_kg ?? (item.weighted ? 0 : null);
      // One mention is enough: the AI may only flag the first use of a new per-side exercise.
      if (item.per_side === true) entry.per_side = true;
      if (isEmpty(entry.levels)) entry.levels = levelsFor({ name: item.exercise }, item.muscles);
      newByKey.set(key, entry);
    }
    for (const entry of newByKey.values()) {
      if (entry.kinds.size > 1) errors.push(`"${entry.name}" is used with both reps and seconds`);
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
      newExercises: [...newByKey.values()].map(({ key, name, kind, weight_kg, per_side, levels }) => ({ key, name, kind, weight_kg, per_side, levels })),
      weightsLeftOut: [...leftOut.values()],
      muscleFills: [...fills.values()],
      weights: doc.routines.map((r) => r.items.map((item) => {
        const key = nameKey(item.exercise);
        return effectiveWeight(resolve(key, item.seconds !== null ? 'time' : 'reps') ?? newByKey.get(key), item);
      })),
      errors,
    };
  }

  async function apply(doc: ImportDoc, choices: ExerciseChoice): Promise<{ routineIds: string[] }> {
    const p = await plan(doc, choices);
    if (p.errors.length > 0) throw new ValidationError(p.errors[0]);
    const now = new Date(clock());

    const routineIds = await db.transaction('rw', db.exercises, db.routines, db.routine_exercises, async () => {
      const live = (await db.exercises.toArray()).filter(isLive);
      const idByKey = new Map(live.map((e) => [nameKey(e.name), e.id]));
      for (const [key, id] of Object.entries(choices)) if (id) idByKey.set(key, id);
      for (const n of p.newExercises) {
        const row = newRow<Exercise>({
          name: n.name, kind: n.kind, notes: '', has_photo: false, weight_kg: n.weight_kg, per_side: n.per_side,
          ...toColumns(n.levels),
        }, now);
        await db.exercises.add(row);
        idByKey.set(n.key, row.id);
      }
      for (const f of p.muscleFills) {
        await db.exercises.put(touch(live.find((e) => e.id === f.exerciseId)!, toColumns(f.levels), now));
      }
      const byId = new Map((await db.exercises.toArray()).map((e) => [e.id, e]));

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
          const exercise = byId.get(idByKey.get(nameKey(item.exercise))!);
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
