import { describe, expect, it } from 'vitest';
import { moved, reordered } from './reorder';
import { ValidationError } from './errors';

const rows = ['a', 'b', 'c', 'd'].map((id, position) => ({ id, position }));
const ids = (list: { id: string }[]) => list.map((r) => r.id).join('');

describe('reordered', () => {
  it('puts the rows in the new order and numbers them from 0', () => {
    const next = reordered(rows, ['d', 'a', 'b', 'c']);
    expect(ids(next)).toBe('dabc');
    expect(next.map((r) => r.position)).toEqual([0, 1, 2, 3]);
  });
  it('rows left out keep their place, so good habits move around the bad ones', () => {
    expect(ids(reordered(rows, ['d', 'a']))).toBe('dbca');
  });
  it('repairs rows that share a position (two devices can cause that)', () => {
    const same = rows.map((r) => ({ ...r, position: 0 }));
    expect(reordered(same, ['b', 'a', 'c', 'd']).map((r) => r.position)).toEqual([0, 1, 2, 3]);
  });
  it('refuses an id that is not in the list', () => {
    expect(() => reordered(rows, ['a', 'zzz'])).toThrow(ValidationError);
  });
});

describe('moved', () => {
  it('swaps with the neighbour', () => expect(moved(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c']));
  it('stays put at the ends', () => {
    expect(moved(['a', 'b'], 0, -1)).toEqual(['a', 'b']);
    expect(moved(['a', 'b'], 1, 1)).toEqual(['a', 'b']);
  });
});
