import type { DailyRepDB } from '../database';
import type { Exercise, Local } from '../types';
import { newRow, softDelete, touch } from '../rows';
import { isLive, requireLive } from './live';
import { giveWeight } from './routineWeights';

export type ExerciseFields = Omit<Exercise, 'id' | 'updated_at' | 'deleted_at'>;
// Optional on create: most exercises are unweighted and two-sided, and muscles can be set later.
type OptionalOnCreate = 'weight_kg' | 'per_side' | 'main_muscles' | 'helper_muscles';
export type NewExerciseFields = Omit<ExerciseFields, OptionalOnCreate> & Partial<Pick<ExerciseFields, OptionalOnCreate>>;

export function createExerciseRepo(db: DailyRepDB) {
  async function get(id: string): Promise<Local<Exercise>> {
    return requireLive(await db.exercises.get(id), 'Exercise', id);
  }

  async function update(id: string, patch: Partial<ExerciseFields>): Promise<Local<Exercise>> {
    // Read before the transaction for the same reason as in setPhoto.
    const before = await get(id);
    const next = touch<Exercise>(before, patch);
    const oldKg = before.weight_kg ?? null;
    const newKg = next.weight_kg ?? null;
    if (oldKg === newKg) {
      await db.exercises.put(next);
      return next;
    }
    await db.transaction('rw', db.exercises, db.routine_exercises, async () => {
      await db.exercises.put(next);
      // Routine rows without a weight keep the one they showed; a bodyweight move's rows showed none.
      const shown = oldKg ?? newKg;
      if (shown !== null) await giveWeight(db, id, shown);
    });
    return next;
  }

  return {
    async list(search?: string): Promise<Local<Exercise>[]> {
      const needle = search?.trim().toLowerCase();
      // Table is small (personal library), so in-memory filtering beats maintaining a search index.
      const rows = (await db.exercises.toArray()).filter(isLive);
      return rows
        .filter((e) => !needle || e.name.toLowerCase().includes(needle))
        .sort((a, b) => a.name.localeCompare(b.name));
    },

    // id -> name for showing past workouts. Deleted rows are included on purpose: history keeps the name
    // the thing had.
    async namesEver(): Promise<Map<string, string>> {
      return new Map((await db.exercises.toArray()).map((e) => [e.id, e.name]));
    },

    // Deleted rows included, for the muscles of past workouts.
    async listEver(): Promise<Local<Exercise>[]> {
      return db.exercises.toArray();
    },

    get,

    async create(fields: NewExerciseFields): Promise<Local<Exercise>> {
      const row = newRow<Exercise>({
        ...fields, weight_kg: fields.weight_kg ?? null, per_side: fields.per_side ?? false,
        main_muscles: fields.main_muscles ?? '', helper_muscles: fields.helper_muscles ?? '',
      });
      await db.exercises.add(row);
      return row;
    },

    update,

    // New gym moves start at 0 kg. The first real weight becomes the starting weight, so the next routine the move is
    // added to doesn't begin at 0 again.
    async adoptStartingWeight(id: string, kg: number): Promise<void> {
      const ex = await db.exercises.get(id);
      if (ex && isLive(ex) && ex.weight_kg === 0 && kg > 0) await update(id, { weight_kg: kg });
    },

    async remove(id: string): Promise<void> {
      await db.exercises.put(softDelete(await get(id)));
    },

    async setPhoto(id: string, blob: Blob): Promise<void> {
      // Checked before the transaction: Dexie re-wraps errors thrown inside one, which would hide NotFoundError from callers.
      const ex = await get(id);
      await db.transaction('rw', db.exercises, db.photos, async () => {
        // uploaded=0 queues the blob for the sync uploader.
        await db.photos.put({ exercise_id: id, blob, uploaded: 0 });
        await db.exercises.put(touch(ex, { has_photo: true }));
      });
    },

    async removePhoto(id: string): Promise<void> {
      const ex = await get(id);
      await db.transaction('rw', db.exercises, db.photos, async () => {
        await db.photos.delete(id);
        await db.exercises.put(touch(ex, { has_photo: false }));
      });
    },

    async getPhoto(id: string): Promise<Blob | null> {
      return (await db.photos.get(id))?.blob ?? null;
    },
  };
}
