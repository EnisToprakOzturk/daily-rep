import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTestDb } from '../../../test/fixtures';
import { starterMoveId } from '../../db/ids';
import { createAppServices } from '../container';

const NOW = Date.parse('2026-12-25T10:00:00.000Z');

function setup(phoneOnly = true) {
  const s = createAppServices(makeTestDb(), () => NOW, { phoneOnly });
  const own = (name: string, extra: Record<string, unknown> = {}) =>
    s.exercises.create({ name, kind: 'reps', notes: '', has_photo: false, ...extra });
  async function moves(routineId: string) {
    const { items } = await s.routines.get(routineId);
    return Promise.all(items.map(async (i) => ({ item: i, move: await s.exercises.get(i.exercise_id) })));
  }
  return { ...s, own, moves };
}

beforeEach(() => { vi.spyOn(console, 'log').mockImplementation(() => {}); });

describe('addExample', () => {
  it("rows take the weight of the user's own move, 0 for a new gym move, none for bodyweight", async () => {
    const s = setup();
    await s.own('Bench press', { weight_kg: 70 });
    const push = await s.moves(await s.starters.addExample('gym_push'));
    expect(push.map(({ move, item }) => [move.name, item.weight_kg])).toEqual([
      ['Bench press', 70], ['Overhead press', 0], ['Incline dumbbell press', 0], ['Lateral raise', 0], ['Triceps pushdown', 0],
    ]);
    const body = await s.moves(await s.starters.addExample('full_body'));
    expect(body.every(({ item }) => item.weight_kg === null)).toBe(true);
  });

  it('adds the routine last, with sets, targets and rest, and creates missing moves', async () => {
    const s = setup();
    await s.routines.create('Mine');
    const id = await s.starters.addExample('full_body');
    expect((await s.routines.list()).map((r) => r.name)).toEqual(['Mine', 'Full body']);
    const rows = await s.moves(id);
    expect(rows.map(({ item: i, move }) => [move.name, i.target_sets, i.target_reps, i.target_seconds, i.rest_seconds, i.position])).toEqual([
      ['Squat', 3, 10, null, 60, 0], ['Push-up', 3, 8, null, 60, 1], ['Glute bridge', 3, 12, null, 60, 2],
      ['Superman hold', 3, null, 20, 60, 3], ['Plank', 3, null, 20, 60, 4],
    ]);
    expect(rows.map((r) => r.move.id)).toContain(starterMoveId('plank'));
    expect(await s.exercises.list()).toHaveLength(5);
  });

  it('reuses present moves unchanged, and the preview shows their own settings', async () => {
    const s = setup();
    const squat = await s.own('squat ', { weight_kg: 60, per_side: true, main_muscles: 'calves' });
    const preview = await s.starters.previewExample('full_body');
    expect(preview[0]).toEqual({ name: 'squat ', kind: 'reps', sets: 3, target: 10, perSide: true, weightKg: 60, levels: { calves: 'main' }, notes: '' });
    expect(preview[4]).toMatchObject({ name: 'Plank', kind: 'time', target: 20, perSide: false, weightKg: null });
    expect(await s.exercises.list()).toHaveLength(1);
    const id = await s.starters.addExample('full_body');
    expect((await s.moves(id))[0].move).toEqual(squat);
  });

  it('own Plank counted in reps: creates "Plank (time)", and adding again later reuses it', async () => {
    const s = setup();
    const mine = await s.own('Plank');
    expect((await s.starters.previewExample('full_body'))[4].name).toBe('Plank (time)');
    const first = await s.starters.addExample('full_body');
    const timed = (await s.moves(first))[4].move;
    expect(timed).toMatchObject({ name: 'Plank (time)', kind: 'time' });
    expect(await s.exercises.get(mine.id)).toEqual(mine);
    await s.routines.remove(first);
    const second = await s.starters.addExample('full_body');
    expect((await s.moves(second))[4].move.id).toBe(timed.id);
    expect(await s.exercises.list()).toHaveLength(6);
  });

  it('a starter switched to the other kind is left alone', async () => {
    const s = setup();
    await s.starters.seedIfNew();
    const plank = await s.exercises.update(starterMoveId('plank'), { kind: 'reps', name: 'Plank taps' });
    const id = await s.starters.addExample('full_body');
    const used = (await s.moves(id))[4].move;
    expect(used).toMatchObject({ name: 'Plank', kind: 'time' });
    expect(used.id).not.toBe(plank.id);
    expect(await s.exercises.get(plank.id)).toEqual(plank);
  });

  it('a deleted starter comes back with its fixed id', async () => {
    const s = setup();
    await s.starters.seedIfNew();
    await s.exercises.remove(starterMoveId('squat'));
    const id = await s.starters.addExample('full_body');
    expect((await s.moves(id))[0].move.id).toBe(starterMoveId('squat'));
    expect(await s.exercises.list()).toHaveLength(38);
  });

  it('a failure halfway leaves nothing', async () => {
    const s = setup();
    vi.spyOn(s.db.routine_exercises, 'bulkAdd').mockRejectedValueOnce(new Error('disk full'));
    await expect(s.starters.addExample('full_body')).rejects.toThrow('disk full');
    expect([await s.db.routines.count(), await s.db.routine_exercises.count(), await s.db.exercises.count()]).toEqual([0, 0, 0]);
  });

  it('two calls at once create one routine', async () => {
    const s = setup();
    const [a, b] = await Promise.all([s.starters.addExample('full_body'), s.starters.addExample('full_body')]);
    expect(a).toBe(b);
    expect(await s.routines.list()).toHaveLength(1);
  });

  it('refuses before the first sync on the PC setup, and refuses an unknown example', async () => {
    await expect(setup(false).starters.addExample('full_body')).rejects.toThrow('Sync with your PC first');
    await expect(setup().starters.addExample('nope')).rejects.toThrow('No example routine "nope"');
  });
});
