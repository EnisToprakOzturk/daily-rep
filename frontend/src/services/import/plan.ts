import type { DailyRepDB } from '../../db/database';
import type { Exercise, Local, Routine, RoutineExercise } from '../../db/types';
import { newRow, touch } from '../../db/rows';
import { isLive } from '../../db/repos/live';
import { ValidationError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import type { Clock } from '../timer';
import { nameKey, type ImportDoc } from './parse';

/** Per unmatched import name (nameKey): an existing exercise id to use, or null to create a new exercise. */
export type ExerciseChoice = Record<string, string | null>;

export interface ImportPlan {
  routines: { sourceName: string; savedName: string }[];
  newExercises: { key: string; name: string; kind: Exercise['kind']; weight_kg: number | null; per_side: boolean }[];
  weightChanges: { exerciseId: string; name: string; from: number | null; to: number }[];
  errors: string[];
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function createImporter(db: DailyRepDB, clock: Clock) {
  async function plan(doc: ImportDoc, choices: ExerciseChoice): Promise<ImportPlan> {
    const exercises = (await db.exercises.toArray()).filter(isLive);
    const byId = new Map(exercises.map((e) => [e.id, e]));
    const byKey = new Map(exercises.map((e) => [nameKey(e.name), e]));
    const resolve = (key: string): Local<Exercise> | undefined => {
      const chosen = choices[key];
      if (chosen) return byId.get(chosen);
      // An explicit "create new" wins over a name match only for names the user was asked about.
      return chosen === null ? undefined : byKey.get(key);
    };

    const errors: string[] = [];
    const newByKey = new Map<string, ImportPlan['newExercises'][number] & { kinds: Set<Exercise['kind']> }>();
    const weightTo = new Map<string, number>();

    for (const item of doc.routines.flatMap((r) => r.items)) {
      const key = nameKey(item.exercise);
      const kind: Exercise['kind'] = item.seconds !== null ? 'time' : 'reps';
      const existing = resolve(key);
      if (existing) {
        if (existing.kind !== kind) {
          const msg = existing.kind === 'reps'
            ? `"${existing.name}" is a reps exercise but the AI gave seconds`
            : `"${existing.name}" is a timed exercise but the AI gave reps`;
          if (!errors.includes(msg)) errors.push(msg);
        }
        if (item.weight_kg !== null) {
          const prev = weightTo.get(existing.id);
          // Two import names can point at one exercise once the user picks a match.
          if (prev !== undefined && prev !== item.weight_kg) {
            errors.push(`"${existing.name}" gets two different weights (${prev} and ${item.weight_kg} kg)`);
          }
          weightTo.set(existing.id, item.weight_kg);
        }
        continue;
      }
      const entry = newByKey.get(key) ?? { key, name: item.exercise, kind, weight_kg: null, per_side: false, kinds: new Set() };
      entry.kinds.add(kind);
      if (entry.weight_kg === null) entry.weight_kg = item.weight_kg;
      // One mention is enough: the AI may only flag the first use of a new per-side exercise.
      if (item.per_side === true) entry.per_side = true;
      newByKey.set(key, entry);
    }
    for (const entry of newByKey.values()) {
      if (entry.kinds.size > 1) errors.push(`"${entry.name}" is used with both reps and seconds`);
    }

    const weightChanges = [...weightTo.entries()]
      .map(([id, to]) => ({ exerciseId: id, name: byId.get(id)!.name, from: byId.get(id)!.weight_kg, to }))
      .filter((w) => w.from !== w.to);

    const today = new Date(clock());
    const stamp = `${MONTHS[today.getMonth()]} ${today.getDate()}`;
    const taken = new Set((await db.routines.toArray()).filter(isLive).map((r) => r.name));
    const routines = doc.routines.map((r) => {
      let savedName = `${r.name} (${stamp})`;
      for (let n = 2; taken.has(savedName); n++) savedName = `${r.name} (${stamp}, ${n})`;
      taken.add(savedName);
      return { sourceName: r.name, savedName };
    });

    return {
      routines,
      newExercises: [...newByKey.values()].map(({ key, name, kind, weight_kg, per_side }) => ({ key, name, kind, weight_kg, per_side })),
      weightChanges,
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
          main_muscles: '', helper_muscles: '',
        }, now);
        await db.exercises.add(row);
        idByKey.set(n.key, row.id);
      }
      for (const w of p.weightChanges) {
        const ex = live.find((e) => e.id === w.exerciseId)!;
        await db.exercises.put(touch(ex, { weight_kg: w.to }, now));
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
          return newRow<RoutineExercise>({
            routine_id: routine.id, exercise_id: idByKey.get(nameKey(item.exercise))!, position: i,
            target_sets: item.sets, target_reps: item.reps, target_seconds: item.seconds,
            rest_seconds: item.rest_seconds, superset_group: group,
          }, now);
        });
        await db.routine_exercises.bulkAdd(rows);
        ids.push(routine.id);
      }
      return ids;
    });
    logger.debug('importer.apply', 'imported routines', {
      routines: routineIds.length, newExercises: p.newExercises.length, weightChanges: p.weightChanges.length,
    });
    return { routineIds };
  }

  return { plan, apply };
}

export type Importer = ReturnType<typeof createImporter>;
