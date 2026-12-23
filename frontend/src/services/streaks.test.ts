import { describe, expect, it } from 'vitest';
import { addDays } from '../lib/dates';
import { cleanDays, dailyStreak, weeklyGoalOf, workoutStreak } from './streaks';

const D = '2026-12-17'; // a Thursday
const days = (...ds: string[]) => new Set(ds);
const run = (end: string, n: number) => Array.from({ length: n }, (_, i) => addDays(end, -i));

describe('dailyStreak', () => {
  it('counts days in a row ending today when today is done', () => {
    expect(dailyStreak(days(...run(D, 3)), D)).toBe(3);
  });
  it('keeps yesterday\'s run while today is not ticked yet', () => {
    expect(dailyStreak(days(...run(addDays(D, -1), 4)), D)).toBe(4);
  });
  it('a gap breaks it', () => {
    expect(dailyStreak(days(D, addDays(D, -2), addDays(D, -3)), D)).toBe(1);
    expect(dailyStreak(days(addDays(D, -2)), D)).toBe(0);
  });
});

describe('cleanDays', () => {
  it('counts days since the last slip', () => {
    expect(cleanDays(days(addDays(D, -5)), D)).toBe(5);
  });
  it('is 0 when today is ticked', () => {
    expect(cleanDays(days(D), D)).toBe(0);
  });
  it('never slipped has no count (there is no known start day)', () => {
    expect(cleanDays(days(), D)).toBeNull();
  });
  it('ignores slips after the shown day', () => {
    expect(cleanDays(days(addDays(D, 1), addDays(D, -3)), D)).toBe(3);
  });
});

describe('workoutStreak', () => {
  // Weeks (Mon–Sun): this week starts 2026-12-14; previous 12-07, then 11-30.
  it('counts earlier weeks with 4+ days and shows this week\'s progress', () => {
    const done = days('2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03',
      '2026-12-07', '2026-12-08', '2026-12-10', '2026-12-12', '2026-12-14', '2026-12-16');
    expect(workoutStreak(done, D, 4)).toEqual({ weeks: 2, thisWeek: 2 });
  });
  it('this week joins the streak once it reaches 4', () => {
    const done = days('2026-12-07', '2026-12-08', '2026-12-10', '2026-12-12',
      '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17');
    expect(workoutStreak(done, D, 4)).toEqual({ weeks: 2, thisWeek: 4 });
  });
  it('a week with 3 days breaks it', () => {
    const done = days('2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-07', '2026-12-08', '2026-12-10');
    expect(workoutStreak(done, D, 4)).toEqual({ weeks: 0, thisWeek: 0 });
  });
  it('days after the shown day are not counted', () => {
    expect(workoutStreak(days('2026-12-14', '2026-12-18', '2026-12-19'), D, 4).thisWeek).toBe(1);
  });
  it('uses the chosen goal', () => {
    const done = days('2026-12-07', '2026-12-08', '2026-12-14', '2026-12-15');
    expect(workoutStreak(done, D, 2)).toEqual({ weeks: 2, thisWeek: 2 });
    expect(workoutStreak(done, D, 3)).toEqual({ weeks: 0, thisWeek: 2 });
  });
});

describe('weeklyGoalOf', () => {
  it('gives the saved goal, or 4 when none is saved', () => {
    expect(weeklyGoalOf({ weeklyGoal: 2 })).toBe(2);
    expect(weeklyGoalOf({})).toBe(4);
  });
  // A goal of 0 would count weeks back forever; a restored backup file can hold anything.
  it.each([0, -1, 8, 2.5, '3', null, Number.NaN])('falls back to 4 for %s', (bad) => {
    expect(weeklyGoalOf({ weeklyGoal: bad })).toBe(4);
  });
});
