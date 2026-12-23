import { describe, expect, it } from 'vitest';
import { MUSCLES, type MuscleLevels } from '../lib/muscles';
import { notCovered } from './muscles';

describe('notCovered', () => {
  it('lists muscles that are neither main nor helper, in display order', () => {
    expect(notCovered({})).toEqual(MUSCLES.map((m) => m.key));
    const all: MuscleLevels = Object.fromEntries(MUSCLES.map((m, i) => [m.key, i % 2 ? 'main' : 'helper']));
    expect(notCovered(all)).toEqual([]);
    expect(notCovered({ ...all, quads: undefined, chest: undefined })).toEqual(['chest', 'quads']);
  });
});
