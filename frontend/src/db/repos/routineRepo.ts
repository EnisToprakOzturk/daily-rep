import type { DailyRepDB } from '../database';
import type { Local, Routine, RoutineExercise } from '../types';
import { newRow, softDelete, touch } from '../rows';
import { ValidationError } from '../../lib/errors';
import { isLive, requireLive } from './live';
import { reordered } from '../../lib/reorder';

/** What a routine slot planned, for showing past workouts. */
export interface PlannedSlot { exerciseId: string; supersetGroup: string | null }

export type RoutineItemFields = Omit<RoutineExercise, 'id' | 'updated_at' | 'deleted_at' | 'routine_id' | 'position'>;
// Without a weight, a new row starts at the exercise's own.
export type NewRoutineItemFields = Omit<RoutineItemFields, 'weight_kg'> & Partial<Pick<RoutineItemFields, 'weight_kg'>>;

const NOT_ADJACENT = 'Superset exercises must be adjacent';

export function createRoutineRepo(db: DailyRepDB) {
  async function getRoutine(id: string): Promise<Local<Routine>> {
    return requireLive(await db.routines.get(id), 'Routine', id);
  }

  async function liveItems(routineId: string): Promise<Local<RoutineExercise>[]> {
    const rows = await db.routine_exercises.where('routine_id').equals(routineId).toArray();
    return rows.filter(isLive).sort((a, b) => a.position - b.position);
  }

  async function getItem(id: string): Promise<Local<RoutineExercise>> {
    return requireLive(await db.routine_exercises.get(id), 'Routine exercise', id);
  }

  return {
    async list(): Promise<Local<Routine>[]> {
      return (await db.routines.toArray()).filter(isLive).sort((a, b) => a.position - b.position);
    },

    // id -> name for showing past workouts. Deleted rows are included on purpose: history keeps the name
    // the thing had.
    async namesEver(): Promise<Map<string, string>> {
      return new Map((await db.routines.toArray()).map((r) => [r.id, r.name]));
    },

    // Routine item id -> what it planned, for spotting swapped sets and supersets in past workouts. Deleted items
    // and routines are included for the same reason as in namesEver.
    async plannedEver(routineId: string): Promise<Map<string, PlannedSlot>> {
      const rows = await db.routine_exercises.where('routine_id').equals(routineId).toArray();
      return new Map(rows.map((i) => [i.id, { exerciseId: i.exercise_id, supersetGroup: i.superset_group }]));
    },

    // Live routines with a live item on this exercise, in rotation order. Full scans are fine: a personal
    // library is tiny and an exercise_id index would need a schema migration.
    async usingExercise(exerciseId: string): Promise<Local<Routine>[]> {
      const routineIds = new Set(
        (await db.routine_exercises.toArray())
          .filter((i) => isLive(i) && i.exercise_id === exerciseId)
          .map((i) => i.routine_id),
      );
      return (await db.routines.toArray())
        .filter((r) => isLive(r) && routineIds.has(r.id))
        .sort((a, b) => a.position - b.position);
    },

    async get(id: string): Promise<{ routine: Local<Routine>; items: Local<RoutineExercise>[] }> {
      return { routine: await getRoutine(id), items: await liveItems(id) };
    },

    async create(name: string): Promise<Local<Routine>> {
      const existing = (await db.routines.toArray()).filter(isLive);
      const position = existing.reduce((m, r) => Math.max(m, r.position + 1), 0);
      const row = newRow<Routine>({ name, position });
      await db.routines.add(row);
      return row;
    },

    async rename(id: string, name: string): Promise<Local<Routine>> {
      const next = touch(await getRoutine(id), { name });
      await db.routines.put(next);
      return next;
    },

    // The order also decides which routine is suggested next (services/rotation.ts). Only rows that moved are
    // written, so the rest don't win over another device's edits at the next sync.
    async reorderRoutines(ids: string[]): Promise<void> {
      await db.transaction('rw', db.routines, async () => {
        const rows = (await db.routines.toArray()).filter(isLive).sort((a, b) => a.position - b.position);
        const before = new Map(rows.map((r) => [r.id, r]));
        const changed = reordered(rows, ids).filter((r) => before.get(r.id)?.position !== r.position);
        await db.routines.bulkPut(changed.map((r) => touch(before.get(r.id)!, { position: r.position })));
      });
    },

    async remove(id: string): Promise<void> {
      await db.transaction('rw', db.routines, db.routine_exercises, async () => {
        const routine = await getRoutine(id);
        // Items are tombstoned too so the server drops them along with the routine.
        const items = await liveItems(id);
        await db.routine_exercises.bulkPut(items.map((i) => softDelete(i)));
        await db.routines.put(softDelete(routine));
      });
    },

    // Null instead of an error for a deleted row: another phone may remove it during a workout.
    async findItem(id: string): Promise<Local<RoutineExercise> | null> {
      const row = await db.routine_exercises.get(id);
      return row && isLive(row) ? row : null;
    },

    async addItem(routineId: string, fields: NewRoutineItemFields): Promise<Local<RoutineExercise>> {
      return db.transaction('rw', db.routines, db.routine_exercises, db.exercises, async () => {
        await getRoutine(routineId);
        const items = await liveItems(routineId);
        const position = items.reduce((m, i) => Math.max(m, i.position + 1), 0);
        const weight_kg = fields.weight_kg ?? (await db.exercises.get(fields.exercise_id))?.weight_kg ?? null;
        const row = newRow<RoutineExercise>({ ...fields, weight_kg, routine_id: routineId, position });
        await db.routine_exercises.add(row);
        return row;
      });
    },

    async updateItem(id: string, patch: Partial<RoutineItemFields>): Promise<Local<RoutineExercise>> {
      const next = touch<RoutineExercise>(await getItem(id), patch);
      await db.routine_exercises.put(next);
      return next;
    },

    async removeItem(id: string): Promise<void> {
      await db.routine_exercises.put(softDelete(await getItem(id)));
    },

    async reorder(routineId: string, itemIds: string[]): Promise<void> {
      await db.transaction('rw', db.routine_exercises, async () => {
        const byId = new Map((await liveItems(routineId)).map((i) => [i.id, i]));
        const updated = itemIds.map((id, position) => {
          const item = byId.get(id);
          if (!item) throw new ValidationError(`Item ${id} does not belong to routine ${routineId}`);
          return touch(item, { position });
        });
        await db.routine_exercises.bulkPut(updated);
      });
    },

    async groupSuperset(itemIds: string[], targetSets: number): Promise<Local<RoutineExercise>[]> {
      if (new Set(itemIds).size < 2) throw new ValidationError(NOT_ADJACENT);
      return db.transaction('rw', db.routine_exercises, async () => {
        const chosen = await Promise.all([...new Set(itemIds)].map(getItem));
        const routineId = chosen[0].routine_id;
        if (chosen.some((c) => c.routine_id !== routineId)) throw new ValidationError(NOT_ADJACENT);
        // Adjacency is judged among live items only, so a deleted item between two does not block grouping.
        const ordered = await liveItems(routineId);
        const idx = chosen.map((c) => ordered.findIndex((o) => o.id === c.id)).sort((a, b) => a - b);
        const adjacent = idx.every((v, i) => i === 0 || v === idx[i - 1] + 1);
        if (!adjacent) throw new ValidationError(NOT_ADJACENT);

        const group = crypto.randomUUID();
        const updated = idx.map((i) => touch(ordered[i], { superset_group: group, target_sets: targetSets }));
        await db.routine_exercises.bulkPut(updated);
        return updated;
      });
    },

    async ungroup(groupId: string): Promise<void> {
      await db.transaction('rw', db.routine_exercises, async () => {
        const rows = (await db.routine_exercises.toArray()).filter((r) => isLive(r) && r.superset_group === groupId);
        await db.routine_exercises.bulkPut(rows.map((r) => touch(r, { superset_group: null })));
      });
    },
  };
}
