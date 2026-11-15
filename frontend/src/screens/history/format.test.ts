import { describe, expect, it } from 'vitest';
import { activityDetail, durationMinutes, formatDistance, formatDuration, formatKmTotal, formatSleep, formatSleepShort } from './format';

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

describe('activity formatting', () => {
  it('formatDuration uses minutes below an hour, then h and padded m', () => {
    expect(formatDuration(32)).toBe('32 min');
    expect(formatDuration(65)).toBe('1h 05m');
  });
  it('formatDistance keeps the unit the owner entered', () => {
    expect(formatDistance(5200, 'km')).toBe('5.2 km');
    expect(formatDistance(10000, 'km')).toBe('10 km');
    expect(formatDistance(1250, 'km')).toBe('1.25 km');
    expect(formatDistance(1500, 'm')).toBe('1500 m');
  });
  it('formatKmTotal shows one decimal', () => {
    expect(formatKmTotal(23440)).toBe('23.4 km');
  });
  it('activityDetail joins only the measured parts', () => {
    expect(activityDetail({ note: 'Run', duration_minutes: 32, distance_m: 5200, distance_unit: 'km' })).toBe('32 min · 5.2 km');
    expect(activityDetail({ note: 'Swim', duration_minutes: null, distance_m: 1500, distance_unit: 'm' })).toBe('1500 m');
    expect(activityDetail({ note: 'Tennis', duration_minutes: null, distance_m: null, distance_unit: null })).toBe('');
  });
});

describe('durationMinutes', () => {
  it('subtracts paused seconds from the workout length', () => {
    expect(durationMinutes('2026-11-11T10:00:00.000Z', '2026-11-11T11:00:00.000Z', 600)).toBe(50);
  });
  it('without a pause it is the plain start-to-end length', () => {
    expect(durationMinutes('2026-11-11T10:00:00.000Z', '2026-11-11T11:00:00.000Z')).toBe(60);
  });
});
