import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTestDb } from '../../../test/fixtures';
import { createExerciseRepo } from '../../db/repos/exerciseRepo';
import { createMetaRepo } from '../../db/repos/metaRepo';
import { starterMoveId } from '../../db/ids';
import { ValidationError } from '../../lib/errors';
import { createStarterService } from './starterService';
import { STARTER_MOVES } from './starterMoves';

const NOW = Date.parse('2026-12-25T10:00:00.000Z');

function setup(phoneOnly = true) {
  const db = makeTestDb();
  const meta = createMetaRepo(db);
  const exercises = createExerciseRepo(db);
  const starters = createStarterService({ db, meta, clock: () => NOW, phoneOnly });
  const own = (name: string, extra: Record<string, unknown> = {}) =>
    exercises.create({ name, kind: 'reps', notes: '', has_photo: false, ...extra });
  return { db, meta, exercises, starters, own };
}

beforeEach(() => { vi.spyOn(console, 'log').mockImplementation(() => {}); });

describe('seedIfNew', () => {
  it('a new phone gets 38 moves exactly once, even after deleting them all', async () => {
    const { exercises, starters } = setup();
    expect(await starters.seedIfNew()).toBe(38);
    expect(await starters.seedIfNew()).toBe(0);
    for (const e of await exercises.list()) await exercises.remove(e.id);
    expect(await starters.seedIfNew()).toBe(0);
    expect(await exercises.list()).toEqual([]);
  });

  it('starters are ordinary moves with muscles, how-to and a starting weight', async () => {
    const { exercises, starters } = setup();
    await starters.seedIfNew();
    const all = await exercises.list();
    const pull = all.find((e) => e.name === 'Pull-up')!;
    expect(pull).toMatchObject({
      id: starterMoveId('pull_up'), kind: 'reps', main_muscles: 'lats', helper_muscles: 'traps,biceps,forearms',
      weight_kg: null, per_side: false, has_photo: false, _dirty: 1, deleted_at: null,
    });
    expect(pull.notes).toBe(STARTER_MOVES.find((m) => m.key === 'pull_up')!.howTo);
    expect(all.find((e) => e.name === 'Bench press')!.weight_kg).toBe(0);
  });

  it('a phone with one exercise gets none, now or later', async () => {
    const { db, exercises, starters, own } = setup();
    const e = await own('My move');
    expect(await starters.seedIfNew()).toBe(0);
    expect(await exercises.list()).toHaveLength(1);
    await db.exercises.delete(e.id);
    expect(await starters.seedIfNew()).toBe(0);
  });

  it('a phone with only a deleted exercise gets none', async () => {
    const { exercises, starters, own } = setup();
    await exercises.remove((await own('My move')).id);
    expect(await starters.seedIfNew()).toBe(0);
  });

  it('the PC setup adds nothing before the first sync, and 38 after it', async () => {
    const { meta, starters } = setup(false);
    expect(await starters.canAdd()).toBe(false);
    expect(await starters.seedIfNew()).toBe(0);
    await meta.set('last_synced_at', '2026-12-25T09:00:00.000Z');
    expect(await starters.canAdd()).toBe(true);
    expect(await starters.seedIfNew()).toBe(38);
  });

  it('two phones produce the same rows, older than any real edit', async () => {
    const [a, b] = [setup(), setup()];
    await a.starters.seedIfNew();
    await b.starters.seedIfNew();
    expect(await a.db.exercises.toArray()).toEqual(await b.db.exercises.toArray());
    expect((await a.db.exercises.toArray()).every((e) => e.updated_at === '2026-12-23T00:00:00.000Z')).toBe(true);
  });
});

describe('addMissing', () => {
  it('skips names already there, ignoring case and spaces, and leaves them alone', async () => {
    const { exercises, starters, own } = setup();
    const mine = await own(' pull-UP ', { weight_kg: 20 });
    expect(await starters.status()).toEqual({ missing: 37, present: 1, fillable: 1 });
    expect(await starters.addMissing()).toBe(37);
    expect(await exercises.list()).toHaveLength(38);
    expect(await exercises.get(mine.id)).toEqual(mine);
    expect((await starters.status()).missing).toBe(0);
  });

  it('a renamed starter counts as present', async () => {
    const { exercises, starters } = setup();
    await starters.seedIfNew();
    await exercises.update(starterMoveId('pull_up'), { name: 'Klimmzug' });
    expect(await starters.addMissing()).toBe(0);
    expect((await exercises.get(starterMoveId('pull_up'))).name).toBe('Klimmzug');
  });

  it('a deleted starter is revived, not duplicated, without its old photo', async () => {
    const { db, exercises, starters } = setup();
    await starters.seedIfNew();
    const id = starterMoveId('pull_up');
    await exercises.update(id, { name: 'Changed', weight_kg: 30 });
    await exercises.setPhoto(id, new Blob(['p']));
    await exercises.remove(id);
    const deleted = (await db.exercises.get(id))!;
    expect(await starters.addMissing()).toBe(1);
    const back = await exercises.get(id);
    expect(back).toMatchObject({ name: 'Pull-up', weight_kg: null, has_photo: false, _dirty: 1 });
    // Later than the deletion, or the PC would keep the deleted version.
    expect(back.updated_at > deleted.updated_at).toBe(true);
    expect(await db.photos.get(id)).toBeUndefined();
    expect(await db.exercises.count()).toBe(38);
  });

  it('a revived starter beats only the deletion it saw, never a later edit on another phone', async () => {
    const [a, b] = [setup(), setup()];
    const id = starterMoveId('squat');
    await a.starters.seedIfNew();
    await a.exercises.remove(id);
    const deleted = (await a.db.exercises.get(id))!;
    await b.db.exercises.bulkPut(await a.db.exercises.toArray());
    await a.starters.addMissing();
    await b.starters.addMissing();
    const back = await a.exercises.get(id);
    expect(back).toEqual(await b.exercises.get(id));
    expect(Date.parse(back.updated_at)).toBe(Date.parse(deleted.updated_at) + 1);
  });

  it('called twice at once adds 38, not 76', async () => {
    const { exercises, starters } = setup();
    const added = await Promise.all([starters.addMissing(), starters.addMissing()]);
    expect(added.sort()).toEqual([0, 38]);
    expect(await exercises.list()).toHaveLength(38);
  });

  it('is refused on the PC setup before the first sync', async () => {
    const { starters } = setup(false);
    await expect(starters.addMissing()).rejects.toThrow(new ValidationError('Sync with your PC first'));
    await expect(starters.fillMuscles()).rejects.toThrow('Sync with your PC first');
  });
});

describe('with a PC', () => {
  it('syncs before changing anything, so deletions and edits from another phone are seen', async () => {
    const s = setup();
    const seen: number[] = [];
    const syncFirst = vi.fn(async () => {
      seen.push(await s.db.exercises.count());
      if (seen.length === 1) await s.own('Squat', { weight_kg: 60 });
      return true;
    });
    const starters = createStarterService({ db: s.db, meta: s.meta, clock: () => NOW, phoneOnly: true, syncFirst });
    const id = await starters.addExample('full_body');
    expect(seen).toEqual([0]);
    const first = (await s.db.routine_exercises.where('routine_id').equals(id).toArray()).find((i) => i.position === 0)!;
    expect((await s.exercises.get(first.exercise_id)).weight_kg).toBe(60);
    await starters.addMissing();
    await starters.fillMuscles();
    expect(syncFirst).toHaveBeenCalledTimes(3);
  });
});

describe('fillMuscles', () => {
  // It saves whole rows as the newest version, so a phone that is behind would undo newer edits from another one.
  it('changes nothing when the PC could not be reached; adding still works', async () => {
    const s = setup();
    const pull = await s.own('Pull-up');
    const starters = createStarterService({ db: s.db, meta: s.meta, clock: () => NOW, phoneOnly: true, syncFirst: async () => false });
    await expect(starters.fillMuscles()).rejects.toThrow("Couldn't reach your PC");
    expect(await s.exercises.get(pull.id)).toEqual(pull);
    expect(await starters.addMissing()).toBe(37);
  });

  it('sets muscles only on matching moves with none set, and changes nothing else', async () => {
    const { exercises, starters, own } = setup();
    const pull = await own('pull-up', { weight_kg: 20, notes: 'mine' });
    const dip = await own('Dip', { helper_muscles: 'abs' });
    const other = await own('Muscle-up');
    expect(await starters.fillMuscles()).toBe(1);
    const { updated_at: before, ...rest } = pull;
    const after = await exercises.get(pull.id);
    expect(after).toMatchObject({ ...rest, main_muscles: 'lats', helper_muscles: 'traps,biceps,forearms' });
    expect(after.updated_at >= before).toBe(true);
    expect(await exercises.get(dip.id)).toEqual(dip);
    expect(await exercises.get(other.id)).toEqual(other);
    expect(await starters.status()).toEqual({ missing: 36, present: 2, fillable: 0 });
  });

  it('fills a row saved before muscles existed', async () => {
    const { db, exercises, starters, own } = setup();
    const pull = await own('Pull-up');
    await db.exercises.where('id').equals(pull.id).modify((row) => {
      delete (row as unknown as Record<string, unknown>).main_muscles;
      delete (row as unknown as Record<string, unknown>).helper_muscles;
    });
    expect(await starters.fillMuscles()).toBe(1);
    expect((await exercises.get(pull.id)).main_muscles).toBe('lats');
  });
});
