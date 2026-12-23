import { describe, expect, it } from 'vitest';
import {
  combineLevels, cycleLevel, describeLevels, formatMuscles, MUSCLES, muscleName, musclesOf, parseMuscles, toColumns,
} from './muscles';

describe('muscles', () => {
  it('has the 14 areas in display order', () => {
    expect(MUSCLES.map((m) => m.key).join()).toBe(
      'traps,shoulders,chest,biceps,triceps,forearms,abs,obliques,lats,lower_back,glutes,quads,hamstrings,calves',
    );
    expect(muscleName('lower_back')).toBe('Lower back');
  });

  it('parses stored text: unknown keys dropped, no repeats, display order', () => {
    expect(parseMuscles(undefined)).toEqual([]);
    expect(parseMuscles(null)).toEqual([]);
    expect(parseMuscles('')).toEqual([]);
    expect(parseMuscles('quads, wings,quads,abs')).toEqual(['abs', 'quads']);
  });

  it('formats keys in display order', () => {
    expect(formatMuscles(['quads', 'abs'])).toBe('abs,quads');
    expect(formatMuscles([])).toBe('');
  });

  it('reads a move, main winning over helper; a row without the fields has none', () => {
    expect(musclesOf({ main_muscles: 'lats', helper_muscles: 'lats,biceps' })).toEqual({ lats: 'main', biceps: 'helper' });
    expect(musclesOf({})).toEqual({});
  });

  it('turns levels back into columns', () => {
    // Keys from a newer version stay where they were.
    expect(toColumns({ lats: 'main' }, { main_muscles: 'wings,chest', helper_muscles: 'abs, tail' }))
      .toEqual({ main_muscles: 'lats,wings', helper_muscles: 'tail' });
    expect(toColumns({ biceps: 'helper', lats: 'main' })).toEqual({ main_muscles: 'lats', helper_muscles: 'biceps' });
  });

  it('cycles not used, main, also helps', () => {
    expect(cycleLevel(undefined)).toBe('main');
    expect(cycleLevel('main')).toBe('helper');
    expect(cycleLevel('helper')).toBeUndefined();
  });

  it('describes levels in words', () => {
    expect(describeLevels({ lats: 'main', biceps: 'helper' })).toBe('Main: lats. Also helps: biceps.');
    expect(describeLevels({ calves: 'main' })).toBe('Main: calves.');
    expect(describeLevels({ calves: 'helper' })).toBe('Also helps: calves.');
    expect(describeLevels({})).toBe('No muscles set.');
  });

  it('combines moves, main winning', () => {
    expect(combineLevels([{ lats: 'main' }, { lats: 'helper', abs: 'helper' }])).toEqual({ lats: 'main', abs: 'helper' });
    expect(combineLevels([{ lats: 'helper' }, { lats: 'main' }])).toEqual({ lats: 'main' });
    expect(combineLevels([])).toEqual({});
  });
});
