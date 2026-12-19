import type { DailyLog, Habit, HabitLog, LocalDate, WorkoutSession } from '../db/types';
import { addDays, parseLocalDate, toLocalDate, todayLocal } from '../lib/dates';

const live = <T extends { deleted_at: string | null }>(rows: T[]): T[] => rows.filter((r) => r.deleted_at === null);

// WHY: Date.UTC day numbers give exact whole-day differences regardless of DST.
const dayNumber = (date: LocalDate): number => {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
};

// Monday-based weekday index: Mon=0 .. Sun=6.
const weekdayIndex = (date: LocalDate): number => (parseLocalDate(date).getDay() + 6) % 7;

const doneDatesByHabit = (logs: HabitLog[]): Map<string, Set<LocalDate>> => {
  const map = new Map<string, Set<LocalDate>>();
  for (const l of live(logs)) {
    if (!l.done) continue;
    let set = map.get(l.habit_id);
    if (!set) map.set(l.habit_id, (set = new Set()));
    set.add(l.date);
  }
  return map;
};

const sleepByDate = (daily: DailyLog[]): Map<LocalDate, number> => {
  const map = new Map<LocalDate, number>();
  for (const d of live(daily)) if (d.sleep_minutes !== null) map.set(d.date, d.sleep_minutes);
  return map;
};

const meanRounded = (values: number[]): number | null =>
  values.length === 0 ? null : Math.round(values.reduce((a, b) => a + b, 0) / values.length);

export function weekGrid(
  weekStart: LocalDate,
  habits: Habit[],
  logs: HabitLog[],
  daily: DailyLog[],
): { habitRows: { habit: Habit; days: boolean[] }[]; sleepMinutes: (number | null)[] } {
  const dates = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const done = doneDatesByHabit(logs);
  const sleep = sleepByDate(daily);

  const habitRows = habits
    .map((habit) => ({ habit, days: dates.map((d) => done.get(habit.id)?.has(d) ?? false) }))
    // WHY: archived habits vanish from the grid unless they still explain activity in this week.
    .filter((r) => !r.habit.archived || r.days.some(Boolean));

  const sleepMinutes = dates.map((d) => sleep.get(d) ?? null);
  return { habitRows, sleepMinutes };
}

// WHY: keyed by start date so a late-night session that ends after midnight stays on the day it began.
export function sessionsByDate(sessions: WorkoutSession[]): Map<LocalDate, WorkoutSession[]> {
  const map = new Map<LocalDate, WorkoutSession[]>();
  for (const s of live(sessions)) {
    const key = toLocalDate(s.started_at);
    const list = map.get(key);
    if (list) list.push(s);
    else map.set(key, [s]);
  }
  for (const list of map.values()) list.sort((a, b) => a.started_at.localeCompare(b.started_at));
  return map;
}

export function monthStats(
  month: string,
  habitId: string,
  logs: HabitLog[],
  workoutHabitId: string | null,
  daily: DailyLog[],
  now: Date = new Date(),
): { doneDates: Set<LocalDate>; workouts: number; habitDays: number; daysElapsed: number; avgSleepMinutes: number | null } {
  const prefix = `${month}-`;
  const [y, m] = month.split('-').map(Number);

  const doneDates = new Set<LocalDate>();
  for (const l of live(logs)) if (l.habit_id === habitId && l.done && l.date.startsWith(prefix)) doneDates.add(l.date);

  // WHY: counts workout days, not sessions: a morning session plus an evening run is one day. Sessions and
  // activities both reach this number through the Workout habit's ticks.
  const workoutDays = new Set<LocalDate>();
  for (const l of live(logs)) if (l.habit_id === workoutHabitId && l.done && l.date.startsWith(prefix)) workoutDays.add(l.date);
  const workouts = workoutDays.size;

  const monthLength = new Date(y, m, 0).getDate();
  const today = todayLocal(now);
  const currentMonth = today.slice(0, 7);
  const daysElapsed = month < currentMonth ? monthLength : month === currentMonth ? Number(today.slice(8, 10)) : 0;

  const sleepValues: number[] = [];
  for (const d of live(daily)) if (d.sleep_minutes !== null && d.date.startsWith(prefix)) sleepValues.push(d.sleep_minutes);

  return { doneDates, workouts, habitDays: doneDates.size, daysElapsed, avgSleepMinutes: meanRounded(sleepValues) };
}

export function yearStrips(
  year: number,
  habits: Habit[],
  logs: HabitLog[],
  daily: DailyLog[],
): { habitRows: { habit: Habit; weeks: number[]; activeWeeks: number }[]; avgSleepByMonth: (number | null)[] } {
  const jan1 = `${year}-01-01`;
  const dec31 = `${year}-12-31`;
  const firstMonday = addDays(jan1, -weekdayIndex(jan1));
  const bucketOf = (date: LocalDate): number => Math.floor((dayNumber(date) - dayNumber(firstMonday)) / 7);
  const bucketCount = bucketOf(dec31) + 1;
  const yearPrefix = `${year}-`;

  const done = doneDatesByHabit(logs);
  const habitRows: { habit: Habit; weeks: number[]; activeWeeks: number }[] = [];
  for (const habit of habits) {
    const weeks = new Array<number>(bucketCount).fill(0);
    let any = false;
    // WHY: dates outside the calendar year are skipped so adjacent-year days in edge buckets don't leak in.
    for (const date of done.get(habit.id) ?? []) {
      if (!date.startsWith(yearPrefix)) continue;
      weeks[bucketOf(date)] += 1;
      any = true;
    }
    if (!habit.archived || any) habitRows.push({ habit, weeks, activeWeeks: weeks.filter((c) => c > 0).length });
  }

  const perMonth: number[][] = Array.from({ length: 12 }, () => []);
  for (const [date, minutes] of sleepByDate(daily)) {
    if (date.startsWith(yearPrefix)) perMonth[Number(date.slice(5, 7)) - 1].push(minutes);
  }
  return { habitRows, avgSleepByMonth: perMonth.map(meanRounded) };
}

export type FeedItem =
  | { type: 'session'; date: LocalDate; session: WorkoutSession }
  | { type: 'activity'; date: LocalDate; log: HabitLog };

// One chronological list for the week card: a day's sessions (by start) come before its activity entry.
export function weekFeed(sessions: WorkoutSession[], logs: HabitLog[], activityHabitIds: Set<string>): FeedItem[] {
  const items: FeedItem[] = [];
  for (const [date, list] of sessionsByDate(sessions)) for (const session of list) items.push({ type: 'session', date, session });
  for (const log of live(logs)) if (log.done && activityHabitIds.has(log.habit_id)) items.push({ type: 'activity', date: log.date, log });
  // Stable sort keeps sessionsByDate's started_at order within a day.
  return items.sort((a, b) => a.date.localeCompare(b.date) || (a.type === b.type ? 0 : a.type === 'session' ? -1 : 1));
}

export function monthActivities(
  month: string,
  habitId: string,
  logs: HabitLog[],
): { entries: HabitLog[]; totalDistanceM: number; totalMinutes: number } {
  const entries = live(logs)
    .filter((l) => l.habit_id === habitId && l.done && l.date.startsWith(`${month}-`))
    .sort((a, b) => a.date.localeCompare(b.date));
  return {
    entries,
    totalDistanceM: entries.reduce((sum, l) => sum + (l.distance_m ?? 0), 0),
    totalMinutes: entries.reduce((sum, l) => sum + (l.duration_minutes ?? 0), 0),
  };
}
