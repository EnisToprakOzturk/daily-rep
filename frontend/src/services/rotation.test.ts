import { describe, it, expect } from 'vitest';
import { nextRoutine } from './rotation';
import type { Routine } from '../db/types';

const r = (id: string, position: number, deleted = false): Routine =>
  ({ id, name: id, position, updated_at: '2026-01-01T00:00:00Z', deleted_at: deleted ? '2026-02-01T00:00:00Z' : null });
const A = r('A', 0), B = r('B', 1), C = r('C', 2);

describe('nextRoutine', () => {
  it('advances to the next by position', () => expect(nextRoutine([A, B, C], 'B')).toBe(C));
  it('wraps around', () => expect(nextRoutine([A, B, C], 'C')).toBe(A));
  it('starts at first when no last session', () => expect(nextRoutine([A, B, C], null)).toBe(A));
  it('unknown id returns first', () => expect(nextRoutine([A, B, C], 'zzz')).toBe(A));
  it('deleted last routine returns first', () => expect(nextRoutine([A, B, r('C', 2, true)], 'C')).toBe(A));
  it('skips deleted routines', () => expect(nextRoutine([A, r('B', 1, true), C], 'A')).toBe(C));
  it('sorts by position, not array order', () => expect(nextRoutine([C, A, B], 'A')).toBe(B));
  it('empty returns null', () => expect(nextRoutine([], null)).toBeNull());
  it('all deleted returns null', () => expect(nextRoutine([r('A', 0, true)], null)).toBeNull());
});
