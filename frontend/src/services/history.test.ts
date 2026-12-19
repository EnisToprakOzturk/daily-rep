import { describe, expect, it } from 'vitest';
import type { DailyLog, Habit, HabitLog, WorkoutSession } from '../db/types';
import { EMPTY_ACTIVITY } from '../db/rows';
import { monthActivities, monthStats, sessionsByDate, weekFeed, weekGrid, yearStrips } from './history';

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
  id, routine_id: null, started_at, ended_at, paused_seconds: 0, updated_at: T, deleted_at: null, ...over,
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
    const r = monthStats('2026-11', 'a', [], null, [dlog('2026-11-01', 400), dlog('2026-11-02', null), dlog('2026-11-03', 451), dlog('2026-10-31', 1)], now);
    expect(r.avgSleepMinutes).toBe(426);
  });
  it('avgSleepMinutes is null with no data', () => {
    expect(monthStats('2026-11', 'a', [], null, [dlog('2026-11-01', null)], now).avgSleepMinutes).toBeNull();
  });
  it('counts distinct done dates for the habit in the month only', () => {
    const logs = [hlog('a', '2026-11-01'), hlog('a', '2026-11-02', { done: false }), hlog('b', '2026-11-03'),
      hlog('a', '2026-10-31'), hlog('a', '2026-11-05', { deleted_at: T }), hlog('a', '2026-11-04')];
    const r = monthStats('2026-11', 'a', logs, null, [], now);
    expect([...r.doneDates].sort()).toEqual(['2026-11-01', '2026-11-04']);
    expect(r.habitDays).toBe(2);
  });
  it('workouts counts distinct workout-habit done days in the month', () => {
    // A morning session and an evening run on Nov 11 both tick Workout once: that day counts 1.
    const logs = [hlog('w', '2026-11-11'), hlog('w', '2026-11-03'), hlog('w', '2026-11-04', { done: false }),
      hlog('w', '2026-11-05', { deleted_at: T }), hlog('w', '2026-10-31'), hlog('other', '2026-11-06')];
    expect(monthStats('2026-11', 'a', logs, 'w', [], now).workouts).toBe(2);
    expect(monthStats('2026-11', 'a', logs, null, [], now).workouts).toBe(0);
  });
  it('daysElapsed: current month to today, past full, future zero', () => {
    expect(monthStats('2026-11', 'a', [], null, [], now).daysElapsed).toBe(11);
    expect(monthStats('2026-02', 'a', [], null, [], now).daysElapsed).toBe(28);
    expect(monthStats('2026-10', 'a', [], null, [], now).daysElapsed).toBe(31);
    expect(monthStats('2026-12', 'a', [], null, [], now).daysElapsed).toBe(0);
    expect(monthStats('2027-01', 'a', [], null, [], now).daysElapsed).toBe(0);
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
  it('yearStrips counts active weeks', () => {
    const logs = [hlog('a', '2026-01-05'), hlog('a', '2026-01-06'), hlog('a', '2026-03-02')];
    expect(yearStrips(2026, [habit('a')], logs, []).habitRows[0].activeWeeks).toBe(2);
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

describe('weekFeed', () => {
  it('orders sessions then the activity within a day and skips undone or deleted logs', () => {
    const run = hlog('act', '2026-11-11', { note: 'Run' });
    const feed = weekFeed(
      [sess('late', '2026-11-11T17:00:00.000Z', '2026-11-11T18:00:00.000Z'), sess('early', '2026-11-11T06:00:00.000Z', '2026-11-11T07:00:00.000Z'),
        sess('mon', '2026-11-09T06:00:00.000Z', '2026-11-09T07:00:00.000Z')],
      [run, hlog('act', '2026-11-10', { done: false }), hlog('act', '2026-11-12', { deleted_at: T }), hlog('other', '2026-11-09')],
      new Set(['act']),
    );
    expect(feed.map((f) => (f.type === 'session' ? f.session.id : f.log.note))).toEqual(['mon', 'early', 'late', 'Run']);
    expect(feed[3]).toMatchObject({ type: 'activity', date: '2026-11-11' });
  });
});

describe('monthActivities', () => {
  it('lists the month entries by date and sums only measured values', () => {
    const r = monthActivities('2026-11', 'act', [
      hlog('act', '2026-11-09', { note: 'Run', duration_minutes: 32, distance_m: 5200, distance_unit: 'km' }),
      hlog('act', '2026-11-05', { note: 'Swim', duration_minutes: 65, distance_m: 1500, distance_unit: 'm' }),
      hlog('act', '2026-11-07', { note: 'Tennis' }),
      hlog('act', '2026-11-08', { done: false, note: 'x', distance_m: 999, distance_unit: 'm' }),
      hlog('act', '2026-10-30', { distance_m: 999, distance_unit: 'm' }),
      hlog('other', '2026-11-06', { distance_m: 999, distance_unit: 'm' }),
    ]);
    expect(r.entries.map((e) => e.note)).toEqual(['Swim', 'Tennis', 'Run']);
    expect(r.totalDistanceM).toBe(6700);
    expect(r.totalMinutes).toBe(97);
  });
});
