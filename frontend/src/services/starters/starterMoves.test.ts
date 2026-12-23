import { describe, expect, it } from 'vitest';
import { starterMoveId } from '../../db/ids';
import { STARTER_MOVES } from './starterMoves';

describe('starter moves', () => {
  it('are 38 moves with unique keys and names', () => {
    expect(STARTER_MOVES).toHaveLength(38);
    expect(new Set(STARTER_MOVES.map((m) => m.key)).size).toBe(38);
    expect(new Set(STARTER_MOVES.map((m) => m.name.toLowerCase())).size).toBe(38);
  });

  it.each(STARTER_MOVES.map((m) => [m.name, m] as const))('%s has a main muscle, no muscle twice, and a one-line how-to', (_, m) => {
    expect(m.main.length).toBeGreaterThan(0);
    expect(new Set([...m.main, ...m.helper]).size).toBe(m.main.length + m.helper.length);
    expect(m.howTo).toMatch(/^[^\n]{10,120}$/);
    expect(m.key).toMatch(/^[a-z_]+$/);
  });

  it('match the design for a few pinned moves', () => {
    const by = (key: string) => STARTER_MOVES.find((m) => m.key === key);
    expect(by('pull_up')).toMatchObject({ name: 'Pull-up', kind: 'reps', main: ['lats'], helper: ['biceps', 'forearms', 'traps'], weighted: false, perSide: false });
    expect(by('side_plank')).toMatchObject({ kind: 'time', perSide: true, main: ['obliques'] });
    expect(by('dumbbell_row')).toMatchObject({ perSide: true, weighted: true });
    expect(STARTER_MOVES.filter((m) => m.kind === 'time').map((m) => m.name)).toEqual(['Superman hold', 'Plank', 'Side plank', 'Dead hang']);
    expect(STARTER_MOVES.filter((m) => m.perSide).map((m) => m.name)).toEqual(['Lunge', 'Side plank', 'Dumbbell row']);
    expect(STARTER_MOVES.filter((m) => m.weighted)).toHaveLength(21);
  });

  it('keep their ids forever: phones and PCs already store them', () => {
    expect(starterMoveId('pull_up')).toBe('20820d2c-01b1-5ef8-a814-45870e3e3780');
  });
});
