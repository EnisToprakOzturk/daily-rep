import type { DailyRepDB } from '../../db/database';
import type { Habit, LocalDate } from '../../db/types';
import { isLive } from '../../db/repos/live';
import { toLocalDate } from '../../lib/dates';

// The readable export: no ids, no sync columns, no deleted rows. Columns follow the B4 views agreed on 2026-11-12.
export interface DailyRow {
  date: LocalDate; sleep_minutes: number | null; note: string; workout_done: boolean; activity: string | null;
  activity_minutes: number | null; activity_distance_m: number | null; activity_distance_unit: 'km' | 'm' | null;
}
export interface HabitDayRow { date: LocalDate; habit: string; kind: Habit['kind']; done: boolean }
export interface WorkoutRow { date: LocalDate; start_time: string; routine: string; duration_minutes: number; sets: number }
export interface SetRow {
  date: LocalDate; routine: string; exercise: string; set_number: number; target_reps: number | null; reps: number | null;
  target_seconds: number | null; duration_seconds: number | null; rest_taken_seconds: number | null; swapped: boolean;
  weight_kg: number | null;
  // right side of a per-side hold; per_side is the exercise's CURRENT flag (rep sets don't store it).
  right_duration_seconds: number | null; per_side: boolean;
}
export interface ActivityRow {
  date: LocalDate; activity: string; duration_minutes: number | null; distance_m: number | null;
  distance_unit: 'km' | 'm' | null; distance_km: number | null;
}
export interface ExportViews {
  daily: DailyRow[]; habits: HabitDayRow[]; workouts: WorkoutRow[]; sets: SetRow[]; activities: ActivityRow[];
}

export const QUICK_WORKOUT = 'Quick workout';

function localTime(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

const byDate = <T extends { date: string }>(a: T, b: T) => a.date.localeCompare(b.date);

export async function buildExportViews(db: DailyRepDB): Promise<ExportViews> {
  const [exercises, routines, items, sessions, setLogs, habits, habitLogs, dailyLogs] = await Promise.all([
    db.exercises.toArray(), db.routines.toArray(), db.routine_exercises.toArray(), db.workout_sessions.toArray(),
    db.set_logs.toArray(), db.habits.toArray(), db.habit_logs.toArray(), db.daily_logs.toArray(),
  ]);
  // Names come from every row, deleted included: history keeps the name the thing had.
  const exerciseName = new Map(exercises.map((e) => [e.id, e.name]));
  const exercisePerSide = new Map(exercises.map((e) => [e.id, e.per_side ?? false]));
  const routineName = new Map(routines.map((r) => [r.id, r.name]));
  const itemExercise = new Map(items.map((i) => [i.id, i.exercise_id]));
  const liveHabits = new Map(habits.filter(isLive).map((h) => [h.id, h]));

  const finished = sessions
    .filter((s) => isLive(s) && s.ended_at !== null)
    .sort((a, b) => a.started_at.localeCompare(b.started_at));
  const sessionById = new Map(finished.map((s) => [s.id, s]));
  const liveSets = setLogs.filter((s) => isLive(s) && sessionById.has(s.session_id));
  const routineOf = (routineId: string | null) => (routineId ? routineName.get(routineId) ?? QUICK_WORKOUT : QUICK_WORKOUT);

  const workouts: WorkoutRow[] = finished.map((s) => ({
    date: toLocalDate(s.started_at),
    start_time: localTime(s.started_at),
    routine: routineOf(s.routine_id),
    duration_minutes: Math.round((Date.parse(s.ended_at as string) - Date.parse(s.started_at)) / 60_000 - s.paused_seconds / 60),
    sets: liveSets.filter((x) => x.session_id === s.id).length,
  }));

  const sets: SetRow[] = liveSets
    .map((x) => {
      const s = sessionById.get(x.session_id)!;
      const slotExercise = x.routine_exercise_id ? itemExercise.get(x.routine_exercise_id) : undefined;
      return {
        row: {
          date: toLocalDate(s.started_at), routine: routineOf(s.routine_id), exercise: exerciseName.get(x.exercise_id) ?? '',
          set_number: x.set_number, target_reps: x.target_reps, reps: x.reps, target_seconds: x.target_seconds,
          duration_seconds: x.duration_seconds, rest_taken_seconds: x.rest_taken_seconds,
          swapped: slotExercise !== undefined && slotExercise !== x.exercise_id, weight_kg: x.weight_kg,
          right_duration_seconds: x.right_duration_seconds ?? null, per_side: exercisePerSide.get(x.exercise_id) ?? false,
        },
        order: `${s.started_at}|${x.completed_at}|${String(x.set_number).padStart(4, '0')}`,
      };
    })
    .sort((a, b) => a.order.localeCompare(b.order))
    .map((x) => x.row);

  const logs = habitLogs.filter((l) => isLive(l) && liveHabits.has(l.habit_id));
  const habitDays: HabitDayRow[] = logs
    .map((l) => {
      const h = liveHabits.get(l.habit_id)!;
      return { date: l.date, habit: h.name, kind: h.kind, done: l.done };
    })
    .sort((a, b) => byDate(a, b) || a.habit.localeCompare(b.habit));

  const activityLogs = logs.filter((l) => l.done && liveHabits.get(l.habit_id)!.kind === 'activity');
  const activityName = (l: (typeof logs)[number]) => l.note || liveHabits.get(l.habit_id)!.name;
  const activities: ActivityRow[] = activityLogs
    .map((l) => ({
      date: l.date, activity: activityName(l), duration_minutes: l.duration_minutes, distance_m: l.distance_m,
      distance_unit: l.distance_unit, distance_km: l.distance_m === null ? null : Math.round(l.distance_m / 10) / 100,
    }))
    .sort(byDate);

  const liveDaily = new Map(dailyLogs.filter(isLive).map((d) => [d.date, d]));
  const dates = [...new Set([...liveDaily.keys(), ...logs.map((l) => l.date)])].sort();
  const daily: DailyRow[] = dates.map((date) => {
    const d = liveDaily.get(date);
    const workoutDone = logs.some((l) => l.date === date && l.done && liveHabits.get(l.habit_id)!.kind === 'workout');
    const act = activityLogs.find((l) => l.date === date);
    return {
      date, sleep_minutes: d?.sleep_minutes ?? null, note: d?.note ?? '', workout_done: workoutDone,
      activity: act ? activityName(act) : null, activity_minutes: act?.duration_minutes ?? null,
      activity_distance_m: act?.distance_m ?? null, activity_distance_unit: act?.distance_unit ?? null,
    };
  });

  return { daily, habits: habitDays, workouts, sets, activities };
}
