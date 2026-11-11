import { describe, expect, it } from 'vitest';
import { todayLocal, toLocalDate } from './dates';

describe('dates', () => {
  it('todayLocal uses local timezone', () => {
    // TZ is pinned to Europe/Istanbul in vitest.config.ts; 21:30Z is already tomorrow there.
    expect(todayLocal(new Date('2026-11-11T21:30:00Z'))).toBe('2026-11-12');
  });
  it('toLocalDate converts ISO to local date', () => {
    expect(toLocalDate('2026-11-11T21:30:00Z')).toBe('2026-11-12');
  });
});
