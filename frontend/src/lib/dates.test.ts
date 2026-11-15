import { describe, expect, it } from 'vitest';
import { lastSeenText, localDayRangeToIso, todayLocal, toLocalDate } from './dates';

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

describe('lastSeenText', () => {
  it('says never, today, yesterday or N days ago, counted from the day shown', () => {
    expect(lastSeenText(null, '2026-11-15')).toBe('never');
    expect(lastSeenText('2026-11-15', '2026-11-15')).toBe('today');
    expect(lastSeenText('2026-11-14', '2026-11-15')).toBe('yesterday');
    expect(lastSeenText('2026-11-05', '2026-11-15')).toBe('10 days ago');
    // Across the DST change at the end of March, days are still whole calendar days.
    expect(lastSeenText('2026-03-28', '2026-04-02')).toBe('5 days ago');
  });
});
