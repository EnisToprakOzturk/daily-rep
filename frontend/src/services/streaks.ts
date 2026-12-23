import type { LocalDate } from '../db/types';
import { addDays, parseLocalDate } from '../lib/dates';

export const WEEKLY_GOALS = [1, 2, 3, 4, 5, 6, 7] as const;
export const DEFAULT_WEEKLY_GOAL = 4;

// WHY checked: settings also come from restored backup files, and a goal of 0 would count weeks back forever.
export function weeklyGoalOf(settings: { weeklyGoal?: unknown }): number {
  return WEEKLY_GOALS.find((n) => n === settings.weeklyGoal) ?? DEFAULT_WEEKLY_GOAL;
}

// Whole days from a to b (b later = positive). Rounded so a DST shift never loses a day.
const daysBetween = (a: LocalDate, b: LocalDate): number =>
  Math.round((parseLocalDate(b).getTime() - parseLocalDate(a).getTime()) / 86_400_000);

const mondayOf = (date: LocalDate): LocalDate => addDays(date, -((parseLocalDate(date).getDay() + 6) % 7));

// Days in a row done, as of `date`. An unticked `date` doesn't break it: the day isn't over yet.
export function dailyStreak(done: Set<LocalDate>, date: LocalDate): number {
  let day = done.has(date) ? date : addDays(date, -1);
  let n = 0;
  while (done.has(day)) { n += 1; day = addDays(day, -1); }
  return n;
}

// Bad habit: days since the last slip as of `date` (0 if it happened on `date`). Never slipped → null:
// habits store no creation date, so there is no honest start to count from.
export function cleanDays(done: Set<LocalDate>, date: LocalDate): number | null {
  if (done.has(date)) return 0;
  let last: LocalDate | null = null;
  for (const d of done) if (d < date && (last === null || d > last)) last = d;
  return last === null ? null : daysBetween(last, date);
}

// Weeks run Monday–Sunday. The current week only adds to the streak once it reaches the goal, and an
// unfinished current week never breaks it.
export function workoutStreak(done: Set<LocalDate>, date: LocalDate, goal: number): { weeks: number; thisWeek: number } {
  const countWeek = (monday: LocalDate, until: LocalDate) => {
    let n = 0;
    for (let i = 0; i < 7; i += 1) {
      const d = addDays(monday, i);
      if (d <= until && done.has(d)) n += 1;
    }
    return n;
  };
  const monday = mondayOf(date);
  const thisWeek = countWeek(monday, date);
  let weeks = 0;
  let prev = addDays(monday, -7);
  while (countWeek(prev, addDays(prev, 6)) >= goal) { weeks += 1; prev = addDays(prev, -7); }
  return { weeks: weeks + (thisWeek >= goal ? 1 : 0), thisWeek };
}
