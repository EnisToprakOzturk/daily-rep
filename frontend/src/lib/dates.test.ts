import { describe, expect, it } from 'vitest';
import { localDayRangeToIso, todayLocal, toLocalDate } from './dates';

describe('dates', () => {
  it('todayLocal uses local timezone', () => {
    // TZ is pinned to Europe/Istanbul in vitest.config.ts; 21:30Z is already tomorrow there.
    expect(todayLocal(new Date('2026-11-11T21:30:00Z'))).toBe('2026-11-12');
  });
  it('toLocalDate converts ISO to local date', () => {
    expect(toLocalDate('2026-11-11T21:30:00Z')).toBe('2026-11-12');
  });
});

describe('localDayRangeToIso', () => {
  it('covers local midnight of from to local midnight after to', () => {
    // Istanbul is +03:00: Nov 9 00:00 local = Nov 8 21:00Z.
    expect(localDayRangeToIso('2026-11-09', '2026-11-15')).toEqual({
      fromIso: '2026-11-08T21:00:00.000Z',
      toIso: '2026-11-15T21:00:00.000Z',
    });
  });
});
