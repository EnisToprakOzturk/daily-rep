import { describe, expect, it } from 'vitest';
import { formatSleep, formatSleepShort } from './format';

describe('formatSleep', () => {
  it('shows hours and zero-padded minutes', () => {
    expect(formatSleep(336)).toBe('5h 36m');
    expect(formatSleep(425)).toBe('7h 05m');
  });
  it('shows a dash with no data', () => {
    expect(formatSleep(null)).toBe('—');
  });
});

describe('formatSleepShort', () => {
  it('fits a narrow grid cell: hours and padded minutes, no spaces', () => {
    expect(formatSleepShort(336)).toBe('5h36');
    expect(formatSleepShort(480)).toBe('8h00');
  });
  it('shows a dash with no data', () => {
    expect(formatSleepShort(null)).toBe('–');
  });
});
