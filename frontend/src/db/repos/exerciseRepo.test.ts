import { beforeEach, describe, expect, it } from 'vitest';
import { makeTestDb } from '../../../test/fixtures';
import { createExerciseRepo } from './exerciseRepo';
import { NotFoundError } from '../../lib/errors';

let db: ReturnType<typeof makeTestDb>;
let repo: ReturnType<typeof createExerciseRepo>;
beforeEach(() => { db = makeTestDb(); repo = createExerciseRepo(db); });

const f = (name: string) => ({ name, kind: 'reps' as const, notes: '', has_photo: false });

describe('exerciseRepo', () => {
  it('create without weight_kg stores null', async () => {
    const e = await repo.create(f('Dips'));
    expect((await repo.get(e.id)).weight_kg).toBeNull();
  });
  it('create defaults per_side to false', async () => {
    const e = await repo.create(f('Dips'));
    expect((await repo.get(e.id)).per_side).toBe(false);
  });
  it('create with per_side true stores true', async () => {
    const e = await repo.create({ ...f('Pistol squat'), per_side: true });
    expect((await repo.get(e.id)).per_side).toBe(true);
  });
  it('create defaults muscles to empty', async () => {
    const e = await repo.create(f('Dips'));
    expect(await repo.get(e.id)).toMatchObject({ main_muscles: '', helper_muscles: '' });
  });
  it('create keeps given muscles', async () => {
    const e = await repo.create({ ...f('Pull-up'), main_muscles: 'lats', helper_muscles: 'biceps' });
    expect(await repo.get(e.id)).toMatchObject({ main_muscles: 'lats', helper_muscles: 'biceps' });
  });
  it('create with weight_kg 10 stores 10', async () => {
    const e = await repo.create({ ...f('Weighted pull-ups'), weight_kg: 10 });
    expect((await repo.get(e.id)).weight_kg).toBe(10);
  });
  it("list('pu') matches Pull-ups case-insensitively and skips soft-deleted", async () => {
    await repo.create(f('Pull-ups'));
    await repo.create(f('Squat'));
    const gone = await repo.create(f('PUSH-UPS'));
    await repo.remove(gone.id);
    const res = await repo.list('pu');
    expect(res.map((e) => e.name)).toEqual(['Pull-ups']);
  });
  it('listEver includes deleted exercises, with their muscles', async () => {
    const gone = await repo.create({ ...f('Old move'), main_muscles: 'chest' });
    await repo.remove(gone.id);
    expect((await repo.listEver()).find((e) => e.id === gone.id)).toMatchObject({ name: 'Old move', main_muscles: 'chest' });
  });
  it('create leaves dirty; update bumps and stays dirty', async () => {
    const e = await repo.create(f('A'));
    expect(e._dirty).toBe(1);
    await db.exercises.update(e.id, { _dirty: 0 });
    const u = await repo.update(e.id, { name: 'B' });
    expect(u.name).toBe('B');
    expect(u._dirty).toBe(1);
  });
  it('get throws NotFoundError for missing and soft-deleted', async () => {
    await expect(repo.get('nope')).rejects.toBeInstanceOf(NotFoundError);
    const e = await repo.create(f('A'));
    await repo.remove(e.id);
    await expect(repo.get(e.id)).rejects.toBeInstanceOf(NotFoundError);
    expect((await db.exercises.get(e.id))?.deleted_at).not.toBeNull();
  });
  it('photo lifecycle', async () => {
    const e = await repo.create(f('A'));
    expect(await repo.getPhoto(e.id)).toBeNull();
    await repo.setPhoto(e.id, new Blob(['x']));
    expect((await repo.get(e.id)).has_photo).toBe(true);
    expect((await db.photos.get(e.id))?.uploaded).toBe(0);
    expect(await repo.getPhoto(e.id)).not.toBeNull();
    await repo.removePhoto(e.id);
    expect((await repo.get(e.id)).has_photo).toBe(false);
    expect(await repo.getPhoto(e.id)).toBeNull();
    expect((await db.exercises.get(e.id))?._dirty).toBe(1);
  });
  it('setPhoto on missing exercise throws NotFoundError', async () => {
    await expect(repo.setPhoto('nope', new Blob(['x']))).rejects.toBeInstanceOf(NotFoundError);
  });
});
