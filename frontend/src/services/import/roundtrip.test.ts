import { describe, it, expect } from 'vitest';
import { createAppServices } from '../container';
import { makeTestDb } from '../../../test/fixtures';
import { buildAiExport } from '../export/aiExport';
import { parseImport } from './parse';

const NOW = new Date(2026, 11, 19, 12, 0, 0).getTime();

describe('export → import round trip', () => {
  it('imports exported routines as identical new copies with no new exercises', async () => {
    const s = createAppServices(makeTestDb(), () => NOW);
    const pull = await s.exercises.create({ name: 'Pull-up', kind: 'reps', notes: '', has_photo: false, weight_kg: 20 });
    const dip = await s.exercises.create({ name: 'Dip', kind: 'reps', notes: '', has_photo: false });
    const plank = await s.exercises.create({ name: 'Plank', kind: 'time', notes: '', has_photo: false });
    const r = await s.routines.create('Upper');
    const base = { target_sets: 3, target_reps: 8, target_seconds: null, rest_seconds: 60, superset_group: null };
    const a = await s.routines.addItem(r.id, { exercise_id: pull.id, ...base, weight_kg: 25 });
    const b = await s.routines.addItem(r.id, { exercise_id: dip.id, ...base });
    await s.routines.addItem(r.id, { exercise_id: plank.id, ...base, target_reps: null, target_seconds: 45 });
    await s.routines.groupSuperset([a.id, b.id], 3);

    const exported = await buildAiExport(s.db, new Date(NOW), 'Europe/Istanbul');
    const parsed = parseImport(`Sure!\n\`\`\`json\n${JSON.stringify(exported, null, 2)}\n\`\`\``);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const plan = await s.importer.plan(parsed.doc, {});
    expect(plan.errors).toEqual([]);
    expect(plan.newExercises).toEqual([]);
    expect(plan.weightsLeftOut).toEqual([]);
    const { routineIds } = await s.importer.apply(parsed.doc, {});

    const again = await buildAiExport(s.db, new Date(NOW), 'Europe/Istanbul');
    const copy = again.routines.find((x) => x.name === 'Upper (Dec 19)')!;
    expect(copy.exercises).toEqual(exported.routines[0].exercises);
    expect(copy.exercises.map((x) => x.weight_kg)).toEqual([25, null, null]);
    expect(routineIds).toHaveLength(1);
  });
});
