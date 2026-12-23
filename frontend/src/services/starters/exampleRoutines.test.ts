import { describe, expect, it } from 'vitest';
import { EXAMPLE_ROUTINES } from './exampleRoutines';
import { STARTER_MOVES } from './starterMoves';

describe('example routines', () => {
  it('are 3 for home and 3 for the gym, with 5 different known moves each', () => {
    expect(EXAMPLE_ROUTINES.map((e) => `${e.group}: ${e.name}`)).toEqual([
      'Home: Full body', 'Home: Upper body', 'Home: Legs and core', 'Gym: Gym push', 'Gym: Gym pull', 'Gym: Gym legs',
    ]);
    const known = new Set(STARTER_MOVES.map((m) => m.key));
    for (const e of EXAMPLE_ROUTINES) {
      expect(new Set(e.items.map((i) => i.move)).size, e.name).toBe(5);
      expect(e.items.filter((i) => !known.has(i.move)), e.name).toEqual([]);
    }
  });
});
