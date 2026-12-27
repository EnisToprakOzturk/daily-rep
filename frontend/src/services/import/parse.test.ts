import { describe, it, expect } from 'vitest';
import { parseImport } from './parse';

type Obj = Record<string, unknown>;
const item = (extra: Obj = {}): Obj => ({ exercise: 'Pull-up', sets: 3, reps: 8, rest_seconds: 90, superset: null, ...extra });
const doc = (routines: Obj[], extra: Obj = {}) => JSON.stringify({ format: 'daily-rep/1', routines, ...extra });
const routine = (items: Obj[], name = 'Pull Day'): Obj => ({ name, exercises: items });

function errors(text: string): string[] {
  const r = parseImport(text);
  if (r.ok) throw new Error('expected errors');
  return r.errors;
}

describe('parseImport', () => {
  it('parses a valid doc', () => {
    const r = parseImport(doc([routine([item({ weight_kg: 22.5 }), item({ exercise: 'Plank', reps: undefined, seconds: 60 })])]));
    expect(r).toEqual({
      ok: true, warnings: [],
      doc: { routines: [{ name: 'Pull Day', items: [
        { exercise: 'Pull-up', sets: 3, reps: 8, seconds: null, rest_seconds: 90, superset: null, weight_kg: 22.5, per_side: null, muscles: {} },
        { exercise: 'Plank', sets: 3, reps: null, seconds: 60, rest_seconds: 90, superset: null, weight_kg: null, per_side: null, muscles: {} },
      ] }] },
    });
  });

  it('accepts per_side true or false without a warning', () => {
    const r = parseImport(doc([routine([item({ exercise: 'Pistol squat', per_side: true }), item({ per_side: false })])]));
    if (!r.ok) throw new Error(r.errors.join());
    expect(r.warnings).toEqual([]);
    expect(r.doc.routines[0].items.map((i) => i.per_side)).toEqual([true, false]);
  });

  it('reads muscles, however the AI spells the names', () => {
    const r = parseImport(doc([routine([item({ main_muscles: ['Lats', 'Lower back'], helper_muscles: ['biceps', 'lats'] }), item({ main_muscles: 'abs, obliques' })])]));
    if (!r.ok) throw new Error(r.errors.join());
    expect(r.warnings).toEqual([]);
    expect(r.doc.routines[0].items.map((i) => i.muscles)).toEqual([
      { lats: 'main', lower_back: 'main', biceps: 'helper' }, { abs: 'main', obliques: 'main' },
    ]);
  });

  it('skips muscles it does not know with a warning, and still imports', () => {
    const r = parseImport(doc([routine([item({ main_muscles: ['core', 'abs'], helper_muscles: 5 })])]));
    if (!r.ok) throw new Error(r.errors.join());
    expect(r.doc.routines[0].items[0].muscles).toEqual({ abs: 'main' });
    expect(r.warnings).toEqual([
      'Ignored helper_muscles in Routine "Pull Day", exercise 1: must be a list of muscles',
      'Ignored unknown muscle "core" in Routine "Pull Day", exercise 1',
    ]);
  });

  it('rejects a per_side that is not true or false', () => {
    expect(errors(doc([routine([item({ per_side: 'yes' })])])).join()).toMatch('per_side must be true or false');
  });

  it('extracts JSON from surrounding text and fences', () => {
    const text = 'Here is your plan:\n```json\n' + doc([routine([item()])]) + '\n```\nGood luck {:';
    expect(parseImport(text).ok).toBe(true);
  });

  it('rejects text with no JSON', () => {
    expect(errors('hello there')).toEqual(["That doesn't look like JSON from an AI chat. Paste the whole reply."]);
    expect(errors('{ not json }')).toEqual(["That doesn't look like JSON from an AI chat. Paste the whole reply."]);
  });

  it('rejects a wrong format', () => {
    expect(errors(doc([routine([item()])], { format: 'other/2' }))).toEqual(['Unknown format "other/2". Ask the AI to use format daily-rep/1.']);
  });

  it('requires routines with names and exercises', () => {
    expect(errors(doc([]))).toEqual(['No routines found.']);
    expect(errors(doc([routine([item()], '  ')]))).toEqual(['Routine 1: name is missing']);
    expect(errors(doc([routine([])]))).toEqual(['Routine "Pull Day": has no exercises']);
  });

  it('defaults rest to 90 and superset to null', () => {
    const r = parseImport(doc([routine([{ exercise: 'Dip', sets: 3, reps: 10 }])]));
    expect(r.ok && r.doc.routines[0].items[0]).toMatchObject({ rest_seconds: 90, superset: null, weight_kg: null });
  });

  it('requires exactly one of reps or seconds', () => {
    expect(errors(doc([routine([item({ seconds: 30 })])]))).toEqual(['Routine "Pull Day", exercise 1: give either reps or seconds, not both']);
    expect(errors(doc([routine([item({ reps: null })])]))).toEqual(['Routine "Pull Day", exercise 1: needs reps or seconds']);
  });

  it('checks ranges with readable messages', () => {
    expect(errors(doc([routine([item({ sets: 0 })])]))).toEqual(['Routine "Pull Day", exercise 1: sets must be a whole number from 1 to 20']);
    expect(errors(doc([routine([item({ reps: 2.5 })])]))).toEqual(['Routine "Pull Day", exercise 1: reps must be a whole number from 1 to 999']);
    expect(errors(doc([routine([item({ reps: undefined, seconds: 4000 })])]))).toEqual(['Routine "Pull Day", exercise 1: seconds must be a whole number from 1 to 3600']);
    expect(errors(doc([routine([item({ rest_seconds: 901 })])]))).toEqual(['Routine "Pull Day", exercise 1: rest_seconds must be a whole number from 0 to 900']);
    expect(errors(doc([routine([item({ weight_kg: -1 })])]))).toEqual(['Routine "Pull Day", exercise 1: weight_kg must be a number from 0 to 1000']);
    expect(errors(doc([routine([item({ exercise: '' })])]))).toEqual(['Routine "Pull Day", exercise 1: exercise name is missing']);
    expect(errors(doc([routine([item({ superset: 5 })])]))).toEqual(['Routine "Pull Day", exercise 1: superset must be a letter or null']);
  });

  it('rejects broken supersets', () => {
    const A = (extra: Obj = {}) => item({ superset: 'A', ...extra });
    expect(errors(doc([routine([A(), item({ exercise: 'Row' }), A({ exercise: 'Dip' })])])))
      .toEqual(['Routine "Pull Day": superset "A" must be next to each other']);
    expect(errors(doc([routine([A()])]))).toEqual(['Routine "Pull Day": superset "A" needs at least 2 exercises']);
    expect(errors(doc([routine([A(), A({ exercise: 'Dip', sets: 4 })])])))
      .toEqual(['Routine "Pull Day": superset "A" must have the same number of sets']);
  });

  it('accepts different weights for the same exercise', () => {
    const text = doc([routine([item({ weight_kg: 20 })]), routine([item({ exercise: ' pull-UP ', weight_kg: 22.5 })], 'Other')]);
    const r = parseImport(text);
    expect(r.ok && r.doc.routines.map((x) => x.items[0].weight_kg)).toEqual([20, 22.5]);
  });

  it('warns on unknown fields', () => {
    const r = parseImport(doc([{ ...routine([item({ tempo: '3-1-1' })]), day: 'Mon' }], { note: 'x' }));
    expect(r.ok && r.warnings).toEqual([
      'Ignored unknown field "note"',
      'Ignored unknown field "day" in Routine "Pull Day"',
      'Ignored unknown field "tempo" in Routine "Pull Day", exercise 1',
    ]);
  });

  it('caps errors at 10', () => {
    expect(errors(doc([routine(Array.from({ length: 15 }, () => item({ sets: 0 })))]))).toHaveLength(10);
  });
});

describe('parseImport: fenced blocks', () => {
  it('reads the json block even when the prose has braces', () => {
    const text = 'Use {bodyweight} progressions.\n```json\n' + doc([routine([item()])]) + '\n```\nKeep {form} strict.';
    expect(parseImport(text).ok).toBe(true);
  });

  it('uses the last valid block when there are several', () => {
    const a = doc([routine([item()], 'Option A')]);
    const b = doc([routine([item()], 'Option B')]);
    const r = parseImport('Option A:\n```json\n' + a + '\n```\nOr option B:\n```\n' + b + '\n```');
    expect(r.ok && r.doc.routines.map((x) => x.name)).toEqual(['Option B']);
  });
});
