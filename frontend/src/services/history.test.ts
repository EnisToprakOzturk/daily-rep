import { describe, expect, it } from 'vitest';
import type { DailyLog, Habit, HabitLog, WorkoutSession } from '../db/types';
import { EMPTY_ACTIVITY } from '../db/rows';
import { monthStats, sessionsByDate, weekGrid, yearStrips } from './history';

const T = '2026-01-01T00:00:00.000Z';
const habit = (id: string, over: Partial<Habit> = {}): Habit => ({
  id, name: id, kind: 'check', archived: false, position: 0, updated_at: T, deleted_at: null, ...over,
});
const hlog = (habit_id: string, date: string, over: Partial<HabitLog> = {}): HabitLog => ({
  id: `${habit_id}-${date}`, habit_id, date, done: true, ...EMPTY_ACTIVITY, updated_at: T, deleted_at: null, ...over,
});
const dlog = (date: string, sleep_minutes: number | null, over: Partial<DailyLog> = {}): DailyLog => ({
  id: `d-${date}`, date, sleep_minutes, note: '', updated_at: T, deleted_at: null, ...over,
});
const sess = (id: string, started_at: string, ended_at: string | null, over: Partial<WorkoutSession> = {}): WorkoutSession => ({
  id, routine_id: null, started_at, ended_at, updated_at: T, deleted_at: null, ...over,
});

describe('weekGrid', () => {
  // 2026-11-09 is a Monday.
  it('places a log on the right weekday column; missing days are false and null', () => {
    const g = weekGrid('2026-11-09', [habit('a')], [hlog('a', '2026-11-11')], [dlog('2026-11-10', 450)]);
    expect(g.habitRows[0].days).toEqual([false, false, true, false, false, false, false]);
    expect(g.sleepMinutes).toEqual([null, 450, null, null, null, null, null]);
  });
  it('keeps sleep as whole minutes and treats null sleep as null', () => {
    const g = weekGrid('2026-11-09', [], [], [dlog('2026-11-09', 425), dlog('2026-11-10', null)]);
    expect(g.sleepMinutes.slice(0, 2)).toEqual([425, null]);
  });
  it('ignores soft-deleted rows and done=false logs', () => {
    const g = weekGrid('2026-11-09', [habit('a')], [
      hlog('a', '2026-11-09', { deleted_at: T }),
      hlog('a', '2026-11-10', { done: false }),
    ], [dlog('2026-11-09', 480, { deleted_at: T })]);
    expect(g.habitRows[0].days.every((d) => !d)).toBe(true);
    expect(g.sleepMinutes[0]).toBeNull();
  });
  it('keeps given order; archived habits only with a done log in the week', () => {
    const habits = [habit('b'), habit('arch1', { archived: true }), habit('arch2', { archived: true }), habit('a')];
    const g = weekGrid('2026-11-09', habits, [hlog('arch1', '2026-11-15'), hlog('arch2', '2026-11-16')], []);
    expect(g.habitRows.map((r) => r.habit.id)).toEqual(['b', 'arch1', 'a']);
    expect(g.habitRows[1].days[6]).toBe(true);
  });
  it('walks across month and year boundaries', () => {
    const g = weekGrid('2025-12-29', [habit('a')], [hlog('a', '2026-01-01')], []);
    expect(g.habitRows[0].days).toEqual([false, false, false, true, false, false, false]);
  });
});

describe('sessionsByDate', () => {
  it('keys a session crossing midnight on its start date', () => {
    // 23:30 local (+03:00) on Nov 11 -> 20:30Z; ends 00:20 local Nov 12.
    const s = sess('s1', '2026-11-11T20:30:00.000Z', '2026-11-11T21:20:00.000Z');
    const m = sessionsByDate([s]);
    expect(m.get('2026-11-11')).toEqual([s]);
    expect(m.has('2026-11-12')).toBe(false);
  });
  it('skips deleted sessions and sorts each day by started_at', () => {
    const late = sess('late', '2026-11-11T15:00:00.000Z', null);
    const early = sess('early', '2026-11-11T05:00:00.000Z', null);
    const gone = sess('gone', '2026-11-11T08:00:00.000Z', null, { deleted_at: T });
    expect(sessionsByDate([late, gone, early]).get('2026-11-11')!.map((s) => s.id)).toEqual(['early', 'late']);
  });
});

describe('monthStats', () => {
  const now = new Date(2026, 10, 11, 12); // Nov 11 local
  it('average sleep ignores nulls and rounds to integer', () => {
    const r = monthStats('2026-11', 'a', [], [], [dlog('2026-11-01', 400), dlog('2026-11-02', null), dlog('2026-11-03', 451), dlog('2026-10-31', 1)], now);
    expect(r.avgSleepMinutes).toBe(426);
  });
  it('avgSleepMinutes is null with no data', () => {
    expect(monthStats('2026-11', 'a', [], [], [dlog('2026-11-01', null)], now).avgSleepMinutes).toBeNull();
  });
  it('counts distinct done dates for the habit in the month only', () => {
    const logs = [hlog('a', '2026-11-01'), hlog('a', '2026-11-02', { done: false }), hlog('b', '2026-11-03'),
      hlog('a', '2026-10-31'), hlog('a', '2026-11-05', { deleted_at: T }), hlog('a', '2026-11-04')];
    const r = monthStats('2026-11', 'a', logs, [], [], now);
    expect([...r.doneDates].sort()).toEqual(['2026-11-01', '2026-11-04']);
    expect(r.habitDays).toBe(2);
  });
  it('counts only ended, live sessions by start date', () => {
    const s = [
      sess('1', '2026-11-11T20:30:00.000Z', '2026-11-11T21:20:00.000Z'),
      sess('2', '2026-11-03T08:00:00.000Z', null),
      sess('3', '2026-11-04T08:00:00.000Z', '2026-11-04T09:00:00.000Z', { deleted_at: T }),
      sess('4', '2026-10-31T21:30:00.000Z', '2026-10-31T22:30:00.000Z'), // Nov 1 local
      sess('5', '2026-11-30T21:30:00.000Z', '2026-11-30T22:30:00.000Z'), // Dec 1 local
    ];
    expect(monthStats('2026-11', 'a', [], s, [], now).workouts).toBe(2);
  });
  it('daysElapsed: current month to today, past full, future zero', () => {
    expect(monthStats('2026-11', 'a', [], [], [], now).daysElapsed).toBe(11);
    expect(monthStats('2026-02', 'a', [], [], [], now).daysElapsed).toBe(28);
    expect(monthStats('2026-10', 'a', [], [], [], now).daysElapsed).toBe(31);
    expect(monthStats('2026-12', 'a', [], [], [], now).daysElapsed).toBe(0);
    expect(monthStats('2027-01', 'a', [], [], [], now).daysElapsed).toBe(0);
  });
});

describe('yearStrips', () => {
  it('has 53 ordered buckets for 2026 and counts done days per week', () => {
    // Jan 1 2026 is Thu: bucket 0 = Dec 29..Jan 4; Dec 31 2026 (Thu) is in bucket 52.
    const logs = [hlog('a', '2026-01-01'), hlog('a', '2026-01-02'), hlog('a', '2026-01-05'), hlog('a', '2026-12-31'),
      hlog('a', '2025-12-31'), hlog('a', '2026-01-03', { done: false }), hlog('a', '2026-01-04', { deleted_at: T })];
    const w = yearStrips(2026, [habit('a')], logs, []).habitRows[0].weeks;
    expect(w).toHaveLength(53);
    expect(w[0]).toBe(2);
    expect(w[1]).toBe(1);
    expect(w[52]).toBe(1);
    expect(w.reduce((a, b) => a + b, 0)).toBe(4);
  });
  it('handles a leap year starting on Sunday (54 buckets, 2012)', () => {
    const w = yearStrips(2012, [habit('a')], [hlog('a', '2012-12-31')], []).habitRows[0].weeks;
    expect(w).toHaveLength(54);
    expect(w[53]).toBe(1);
  });
  it('keeps archived habits only when they have a done log in the year', () => {
    const habits = [habit('x', { archived: true }), habit('y', { archived: true }), habit('z')];
    const r = yearStrips(2026, habits, [hlog('x', '2026-06-01'), hlog('y', '2025-06-01')], []);
    expect(r.habitRows.map((h) => h.habit.id)).toEqual(['x', 'z']);
  });
  it('avgSleepByMonth has 12 entries, integer means, null when empty', () => {
    const r = yearStrips(2026, [], [], [dlog('2026-01-05', 400), dlog('2026-01-06', 451), dlog('2026-03-01', null), dlog('2026-12-31', 480), dlog('2025-12-31', 1)]);
    expect(r.avgSleepByMonth).toHaveLength(12);
    expect(r.avgSleepByMonth[0]).toBe(426);
    expect(r.avgSleepByMonth[2]).toBeNull();
    expect(r.avgSleepByMonth[11]).toBe(480);
  });
});
