import { describe, it, expect, beforeEach } from 'vitest';
import { makeTestDb } from '../../../test/fixtures';
import { newRow } from '../../db/rows';
import type { DailyRepDB } from '../../db/database';
import type { Exercise, Routine, RoutineExercise } from '../../db/types';
import { ValidationError } from '../../lib/errors';
import type { ImportDoc, ImportItem } from './parse';
import { createImporter } from './plan';

const NOW = new Date(2026, 11, 19, 12, 0, 0).getTime(); // Dec 19, local
let db: DailyRepDB;

const ex = (name: string, extra: Partial<Exercise> = {}) =>
  newRow<Exercise>({ name, kind: 'reps', notes: '', has_photo: false, weight_kg: null, per_side: false, main_muscles: '', helper_muscles: '', ...extra });
const it_ = (exercise: string, extra: Partial<ImportItem> = {}): ImportItem =>
  ({ exercise, sets: 3, reps: 8, seconds: null, rest_seconds: 90, superset: null, weight_kg: null, per_side: null, muscles: {}, ...extra });
const docOf = (...routines: [string, ImportItem[]][]): ImportDoc => ({ routines: routines.map(([name, items]) => ({ name, items })) });
const importer = () => createImporter(db, () => NOW);

beforeEach(() => { db = makeTestDb(); });

describe('importer.plan', () => {
  it('matches names ignoring case and spaces', async () => {
    await db.exercises.add(ex('Pull-up'));
    const plan = await importer().plan(docOf(['Pull Day', [it_('  pull-UP ')]]), {});
    expect(plan.newExercises).toEqual([]);
    expect(plan.errors).toEqual([]);
  });

  it('lists unmatched names once as new exercises with kind and weight', async () => {
    const plan = await importer().plan(docOf(
      ['A', [it_('Face pull', { weight_kg: 15 }), it_('Plank', { reps: null, seconds: 60 })]],
      ['B', [it_('face pull')]],
    ), {});
    expect(plan.newExercises).toEqual([
      { key: 'face pull|reps', name: 'Face pull', kind: 'reps', weight_kg: 15, per_side: false, levels: { shoulders: 'main', traps: 'main', biceps: 'helper' } },
      { key: 'plank|time', name: 'Plank', kind: 'time', weight_kg: null, per_side: false, levels: { abs: 'main', obliques: 'helper', shoulders: 'helper' } },
    ]);
  });

  it('uses a chosen existing exercise for an unmatched name', async () => {
    const pull = ex('Pull-up', { weight_kg: 20 });
    await db.exercises.add(pull);
    const plan = await importer().plan(docOf(['A', [it_('Pull ups', { weight_kg: 22.5 })]]), { 'pull ups|reps': pull.id });
    expect(plan.newExercises).toEqual([]);
    expect(plan.weightsLeftOut).toEqual([]);
  });

  it('leaves out weights for bodyweight moves and says so once per weight', async () => {
    const own = ex('Pull-up');
    await db.exercises.bulkAdd([own, ex('Dip', { weight_kg: 10 })]);
    const doc = docOf(
      ['A', [it_('Pull-up', { weight_kg: 10 }), it_('Pull-up', { weight_kg: 10 }), it_('Dip', { weight_kg: 15 })]],
      ['B', [it_('Pull-up', { weight_kg: 0 })]],
    );
    expect((await importer().plan(doc, {})).weightsLeftOut).toEqual([{ name: 'Pull-up', kg: 10 }]);
    // Also when the user picks the bodyweight move for a name the app didn't know.
    const picked = await importer().plan(docOf(['A', [it_('Pull ups', { weight_kg: 5 })]]), { 'pull ups|reps': own.id });
    expect(picked.weightsLeftOut).toEqual([{ name: 'Pull-up', kg: 5 }]);
  });

  it('errors on kind conflict with an existing exercise', async () => {
    await db.exercises.bulkAdd([ex('Pull-up'), ex('Plank', { kind: 'time' })]);
    const plan = await importer().plan(docOf(['A', [it_('Pull-up', { reps: null, seconds: 30 }), it_('plank')]]), {});
    expect(plan.errors).toEqual([
      '"Pull-up" is a reps exercise but the AI gave seconds',
      '"Plank" is a timed exercise but the AI gave reps',
    ]);
  });

  it('errors when a new name is used with both reps and seconds', async () => {
    const plan = await importer().plan(docOf(['A', [it_('Hang'), it_('Hang', { reps: null, seconds: 20 })]]), {});
    expect(plan.errors).toEqual(['"Hang" is used with both reps and seconds']);
  });

  it('ignores deleted exercises when matching', async () => {
    await db.exercises.add({ ...ex('Pull-up'), deleted_at: '2026-12-01T00:00:00.000Z' });
    const plan = await importer().plan(docOf(['A', [it_('Pull-up')]]), {});
    expect(plan.newExercises.map((e) => e.name)).toEqual(['Pull-up']);
  });

  it('suffixes names already taken', async () => {
    await db.routines.add(newRow<Routine>({ name: 'Pull Day (Dec 19)', position: 0 }));
    const plan = await importer().plan(docOf(['Pull Day', [it_('X')]], ['Pull Day', [it_('X')]], ['Legs', [it_('X')]]), {});
    expect(plan.routines).toEqual([
      { sourceName: 'Pull Day', savedName: 'Pull Day (Dec 19, 2)' },
      { sourceName: 'Pull Day', savedName: 'Pull Day (Dec 19, 3)' },
      { sourceName: 'Legs', savedName: 'Legs (Dec 19)' },
    ]);
  });
});

describe('importer muscles', () => {
  const archer = { lats: 'main', biceps: 'helper' } as const;

  it('a new move the app knows gets the app\'s muscles, not the AI\'s', async () => {
    await importer().apply(docOf(['A', [it_('pull-up', { muscles: { chest: 'main' } })]]), {});
    expect((await db.exercises.toArray())[0]).toMatchObject({ main_muscles: 'lats', helper_muscles: 'traps,biceps,forearms' });
  });

  it('any other new move gets the AI\'s muscles, from whichever mention has them', async () => {
    await importer().apply(docOf(['A', [it_('Archer pull-up')]], ['B', [it_('Archer pull-up', { muscles: archer })]]), {});
    const all = await db.exercises.toArray();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ main_muscles: 'lats', helper_muscles: 'biceps' });
  });

  it('never changes muscles already set', async () => {
    const pull = ex('Pull-up', { main_muscles: 'biceps' });
    await db.exercises.add(pull);
    const doc = docOf(['A', [it_('Pull-up', { muscles: archer })]]);
    expect((await importer().plan(doc, {})).muscleFills).toEqual([]);
    await importer().apply(doc, {});
    expect(await db.exercises.get(pull.id)).toEqual(pull);
  });

  it('fills blank muscles on moves the import uses, and leaves their weight alone', async () => {
    const pull = ex('Pull-up', { weight_kg: 20 });
    const mine = ex('My row');
    const unused = ex('Dip');
    await db.exercises.bulkAdd([pull, mine, unused]);
    const doc = docOf(['A', [it_('Pull-up', { weight_kg: 25 }), it_('Archer', { muscles: archer })]]);
    const choices = { 'archer|reps': mine.id };
    expect((await importer().plan(doc, choices)).muscleFills.map((f) => f.name)).toEqual(['Pull-up', 'My row']);
    await importer().apply(doc, choices);
    expect(await db.exercises.get(pull.id)).toMatchObject({ weight_kg: 20, main_muscles: 'lats', helper_muscles: 'traps,biceps,forearms', _dirty: 1 });
    expect(await db.exercises.get(mine.id)).toMatchObject({ main_muscles: 'lats', helper_muscles: 'biceps', _dirty: 1 });
    expect(await db.exercises.get(unused.id)).toEqual(unused);
  });

  it('leaves a move alone when nobody knows its muscles', async () => {
    const odd = ex('Odd move');
    await db.exercises.add(odd);
    const doc = docOf(['A', [it_('Odd move')]]);
    expect((await importer().plan(doc, {})).muscleFills).toEqual([]);
    await importer().apply(doc, {});
    expect(await db.exercises.get(odd.id)).toEqual(odd);
  });
});

describe('importer.apply', () => {
  it('a new exercise takes per_side from the import; an existing one keeps its own', async () => {
    const pull = ex('Pull-up', { main_muscles: 'lats' });
    await db.exercises.add(pull);
    await importer().apply(docOf(['Legs', [
      it_('Pistol squat', { reps: 5, per_side: true }), it_('Pistol squat', { reps: 5 }), it_('Pull-up', { per_side: true }),
    ]]), {});
    const all = await db.exercises.toArray();
    expect(all.find((e) => e.name === 'Pistol squat')?.per_side).toBe(true);
    expect(all.find((e) => e.name === 'Pull-up')).toEqual(pull);
  });

  it('never modifies existing routines or items', async () => {
    const e = ex('Pull-up');
    const r = newRow<Routine>({ name: 'Pull Day', position: 0 });
    const item = newRow<RoutineExercise>({
      routine_id: r.id, exercise_id: e.id, position: 0, target_sets: 3, target_reps: 8, target_seconds: null,
      rest_seconds: 90, superset_group: null, weight_kg: null,
    });
    await db.exercises.add(e);
    await db.routines.add(r);
    await db.routine_exercises.add(item);
    const before = { routines: await db.routines.toArray(), items: await db.routine_exercises.toArray() };
    await importer().apply(docOf(['Pull Day', [it_('Pull-up', { sets: 4 })]]), {});
    const routines = await db.routines.toArray();
    const items = await db.routine_exercises.toArray();
    expect(routines.filter((x) => x.id === r.id)).toEqual(before.routines);
    expect(items.filter((x) => x.id === item.id)).toEqual(before.items);
    expect(routines).toHaveLength(2);
  });

  it('creates dirty rows with positions, targets and one superset group per label', async () => {
    const existing = newRow<Routine>({ name: 'Old', position: 4 });
    const pull = ex('Pull-up', { weight_kg: 20 });
    await db.routines.add(existing);
    await db.exercises.add(pull);
    const { routineIds } = await importer().apply(docOf(['Push', [
      it_('Dip', { superset: 'A', weight_kg: 10 }),
      it_('Pull-up', { superset: 'A', weight_kg: 22.5, rest_seconds: 60 }),
      it_('Plank', { reps: null, seconds: 45 }),
    ]]), {});
    expect(routineIds).toHaveLength(1);
    const routine = (await db.routines.get(routineIds[0]))!;
    expect(routine).toMatchObject({ name: 'Push (Dec 19)', position: 5, _dirty: 1 });
    const items = (await db.routine_exercises.where('routine_id').equals(routine.id).toArray()).sort((a, b) => a.position - b.position);
    const names = new Map((await db.exercises.toArray()).map((e) => [e.id, e]));
    expect(items.map((i) => [names.get(i.exercise_id)!.name, i.position, i.target_sets, i.target_reps, i.target_seconds, i.rest_seconds]))
      .toEqual([['Dip', 0, 3, 8, null, 90], ['Pull-up', 1, 3, 8, null, 60], ['Plank', 2, 3, null, 45, 90]]);
    expect(items[0].superset_group).not.toBeNull();
    expect(items[0].superset_group).toBe(items[1].superset_group);
    expect(items[2].superset_group).toBeNull();
    expect(items.every((i) => i._dirty === 1)).toBe(true);
    expect(items.map((i) => i.weight_kg)).toEqual([10, 22.5, null]);
    expect(names.get(pull.id)!.weight_kg).toBe(20);
    const dip = [...names.values()].find((e) => e.name === 'Dip')!;
    expect(dip).toMatchObject({ kind: 'reps', weight_kg: 10, notes: '', has_photo: false, _dirty: 1 });
    expect([...names.values()].find((e) => e.name === 'Plank')).toMatchObject({ kind: 'time', weight_kg: null });
  });

  it('saves weights on the new rows only', async () => {
    const [bench, pullUp] = [ex('Bench', { weight_kg: 80 }), ex('Pull-up')];
    const r = newRow<Routine>({ name: 'Mine', position: 0 });
    const mine = newRow<RoutineExercise>({
      routine_id: r.id, exercise_id: bench.id, position: 0, target_sets: 3, target_reps: 8, target_seconds: null,
      rest_seconds: 90, superset_group: null, weight_kg: 80,
    });
    await db.exercises.bulkAdd([bench, pullUp]);
    await db.routines.add(r);
    await db.routine_exercises.add(mine);
    const { routineIds } = await importer().apply(docOf(['A', [
      it_('Bench', { weight_kg: 85 }), it_('Bench', { weight_kg: 50 }), it_('Bench'),
      it_('Pull-up', { weight_kg: 10 }), it_('New lift', { weight_kg: 20 }), it_('New lift'),
    ]]), {});
    const rows = (await db.routine_exercises.where('routine_id').equals(routineIds[0]).toArray()).sort((a, b) => a.position - b.position);
    expect(rows.map((x) => x.weight_kg)).toEqual([85, 50, 80, null, 20, 20]);
    expect((await db.exercises.get(bench.id))!.weight_kg).toBe(80);
    expect((await db.exercises.get(pullUp.id))!.weight_kg).toBeNull();
    expect(await db.routine_exercises.get(mine.id)).toEqual(mine);
  });

  it('writes nothing when the plan has errors', async () => {
    await db.exercises.add(ex('Pull-up'));
    await expect(importer().apply(docOf(['A', [it_('Pull-up', { reps: null, seconds: 30 }), it_('New one')]]), {}))
      .rejects.toBeInstanceOf(ValidationError);
    expect(await db.routines.count()).toBe(0);
    expect(await db.exercises.count()).toBe(1);
  });
});

describe('importer with a routine shared by a friend', () => {
  const shared = (...items: ImportItem[]): ImportDoc => ({ ...docOf(['Push Day', items]), shared: true });
  const rowsOf = async (id: string) => (await db.routine_exercises.where('routine_id').equals(id).toArray()).sort((a, b) => a.position - b.position);

  it('a new move that uses a weight becomes a weighted move at 0 kg, the others stay bodyweight', async () => {
    const doc = shared(it_('Weighted dip', { weighted: true }), it_('Push-up'));
    expect((await importer().plan(doc, {})).weights).toEqual([[0, null]]);
    const { routineIds } = await importer().apply(doc, {});
    const saved = new Map((await db.exercises.toArray()).map((e) => [e.name, e.weight_kg]));
    expect(saved.get('Weighted dip')).toBe(0);
    expect(saved.get('Push-up')).toBeNull();
    expect((await rowsOf(routineIds[0])).map((r) => r.weight_kg)).toEqual([0, null]);
  });

  it("a move the friend has keeps the friend's own weight and kind", async () => {
    await db.exercises.bulkAdd([ex('Bench press', { weight_kg: 50 }), ex('Dip')]);
    const doc = shared(it_('Bench press', { weighted: true }), it_('Dip', { weighted: true }));
    const plan = await importer().plan(doc, {});
    expect(plan.weights).toEqual([[50, null]]);
    expect(plan.weightsLeftOut).toEqual([]);
    const { routineIds } = await importer().apply(doc, {});
    expect((await rowsOf(routineIds[0])).map((r) => r.weight_kg)).toEqual([50, null]);
  });

  it('keeps the name, and adds the date only when the friend already has that name', async () => {
    const doc = shared(it_('Push-up'));
    await importer().apply(doc, {});
    await importer().apply(doc, {});
    await importer().apply(doc, {});
    expect((await db.routines.toArray()).map((r) => r.name).sort()).toEqual(['Push Day', 'Push Day (Dec 19)', 'Push Day (Dec 19, 2)']);
  });

  it("never changes the friend's own moves", async () => {
    const own = ex('My press');
    await db.exercises.add(own);
    const doc = shared(it_('My press', { muscles: { chest: 'main' } }));
    expect((await importer().plan(doc, {})).muscleFills).toEqual([]);
    await importer().apply(doc, {});
    expect(await db.exercises.get(own.id)).toEqual(own);
  });

  it('a move of the same name but the other kind is added as a new move', async () => {
    const own = ex('Plank');
    await db.exercises.add(own);
    const doc = shared(it_('Plank', { reps: null, seconds: 45 }));
    const plan = await importer().plan(doc, {});
    expect(plan.errors).toEqual([]);
    expect(plan.newExercises.map((n) => [n.name, n.kind])).toEqual([['Plank', 'time']]);
    const { routineIds } = await importer().apply(doc, {});
    expect((await rowsOf(routineIds[0]))[0].exercise_id).not.toBe(own.id);
  });

  const timed = { reps: null, seconds: 45 };

  it("a new move gets the friend's own muscles, a move someone has keeps theirs", async () => {
    const doc = shared(it_('Push-up', { muscles: { biceps: 'main' } }));
    const { routineIds } = await importer().apply(doc, {});
    const [added] = await rowsOf(routineIds[0]);
    expect(await db.exercises.get(added.exercise_id)).toMatchObject({ main_muscles: 'biceps', helper_muscles: '' });

    db = makeTestDb();
    const own = ex('Push-up', { main_muscles: 'chest', helper_muscles: 'triceps' });
    await db.exercises.add(own);
    await importer().apply(doc, {});
    expect(await db.exercises.toArray()).toEqual([own]);
  });

  it('adding it again reuses the moves of both kinds instead of piling up copies', async () => {
    await db.exercises.add(ex('Plank', { kind: 'time' }));
    for (let n = 0; n < 8; n++) await importer().apply(shared(it_('Plank')), {});
    expect((await db.exercises.toArray()).map((e) => e.kind).sort()).toEqual(['reps', 'time']);
  });

  it('two moves of the same name and different kinds each keep their own', async () => {
    const own = ex('Plank', { kind: 'time', weight_kg: 10 });
    await db.exercises.add(own);
    const doc = shared(it_('Plank', { ...timed, weighted: true }), it_('Plank'));
    expect((await importer().plan(doc, {})).weights).toEqual([[10, null]]);
    const { routineIds } = await importer().apply(doc, {});
    const [a, b] = await rowsOf(routineIds[0]);
    expect(a).toMatchObject({ exercise_id: own.id, target_seconds: 45, weight_kg: 10 });
    expect((await db.exercises.get(b.exercise_id))!.kind).toBe('reps');
  });

  it('a friend with neither of the two gets both', async () => {
    const doc = shared(it_('Plank', timed), it_('Plank'));
    expect((await importer().plan(doc, {})).errors).toEqual([]);
    await importer().apply(doc, {});
    expect((await db.exercises.toArray()).map((e) => e.kind).sort()).toEqual(['reps', 'time']);
  });

  it('an AI plan uses the move of the right kind when both exist', async () => {
    for (let n = 0; n < 8; n++) {
      db = makeTestDb();
      await db.exercises.bulkAdd([ex('Plank'), ex('Plank', { kind: 'time' })]);
      const plan = await importer().plan(docOf(['A', [it_('Plank'), it_('Plank', timed)]]), {});
      expect(plan.errors).toEqual([]);
      expect(plan.newExercises).toEqual([]);
    }
  });
});
