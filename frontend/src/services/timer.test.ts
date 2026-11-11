import { describe, it, expect } from 'vitest';
import { restRemainingMs, extendRest, holdPhase, type Rest, type Hold } from './timer';

describe('restRemainingMs', () => {
  it('remaining uses wall clock', () => {
    const r: Rest = { startedAt: 0, durationMs: 90000 };
    expect(restRemainingMs(r, 100000)).toBe(-10000);
  });
  it('is positive before the rest ends', () => {
    expect(restRemainingMs({ startedAt: 1000, durationMs: 5000 }, 2000)).toBe(4000);
  });
});

describe('extendRest', () => {
  it('adds 15000 to the duration', () => {
    const r: Rest = { startedAt: 0, durationMs: 90000 };
    expect(extendRest(r, 15000).durationMs).toBe(105000);
  });
  it('returns a new object and does not mutate the input', () => {
    const r: Rest = { startedAt: 0, durationMs: 90000 };
    const extended = extendRest(r, 15000);
    expect(extended).not.toBe(r);
    expect(r.durationMs).toBe(90000);
    expect(extended.startedAt).toBe(0);
  });
});

describe('holdPhase', () => {
  const h: Hold = { startedAt: 0, countdownMs: 3000 };

  it('counts down with ceil seconds during the countdown', () => {
    expect(holdPhase(h, 1200)).toEqual({ phase: 'countdown', secondsLeft: 2 });
  });
  it('switches to holding once the countdown has elapsed', () => {
    expect(holdPhase(h, 4500)).toEqual({ phase: 'holding', elapsedMs: 1500 });
  });
  it('is still counting down one millisecond before the countdown ends', () => {
    expect(holdPhase(h, 2999)).toEqual({ phase: 'countdown', secondsLeft: 1 });
  });
  it('enters holding exactly at the countdown boundary with zero elapsed', () => {
    expect(holdPhase(h, 3000)).toEqual({ phase: 'holding', elapsedMs: 0 });
  });
});
