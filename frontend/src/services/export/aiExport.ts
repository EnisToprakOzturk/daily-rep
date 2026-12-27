import type { DailyRepDB } from '../../db/database';
import type { Exercise, LocalDate } from '../../db/types';
import { isLive } from '../../db/repos/live';
import { addDays, toLocalDate, todayLocal } from '../../lib/dates';
import { MUSCLES, parseMuscles, type MuscleKey } from '../../lib/muscles';
import { effectiveWeight } from '../../lib/weight';
import { QUICK_WORKOUT } from './views';

export const FORMAT = 'daily-rep/1';
export const HISTORY_DAYS = 56;

// Read by the AI chat the user pastes it into, so it needs no explanation from the user. The reply format must match
// services/import/parse.ts exactly.
export const AI_INSTRUCTIONS = [
  'This is my training data from my workout app (daily-rep): my exercises with their starting weights, my routines with the weight used in each, and my workouts from the last 8 weeks.',
  'When you suggest a new or changed plan, end your reply with ONE JSON object in exactly this format, which I will paste back into the app:',
  '{"format":"daily-rep/1","routines":[{"name":"Pull Day","exercises":[{"exercise":"Weighted pull-up","sets":4,"reps":8,"rest_seconds":90,"superset":null,"weight_kg":22.5},{"exercise":"Archer pull-up","sets":3,"reps":5,"rest_seconds":120,"superset":null,"main_muscles":["lats"],"helper_muscles":["biceps","forearms"]}]}]}',
  'Rules: give each exercise exactly one of "reps" (whole number 1-999) or "seconds" (whole number 1-3600, for holds like planks).',
  '"sets" is a whole number 1-20. "rest_seconds" is 0-900 (default 90).',
  '"superset": exercises done back to back share the same letter ("A", "B", ...); they must be next to each other, at least 2, with the same number of sets. Otherwise null.',
  '"weight_kg" (0-1000) is the weight for that exercise in that routine only, so the same exercise can have different weights in different routines, or twice in one routine. Leave it out to use the exercise\'s starting weight.',
  'Exercises of mine with "weight_kg": null are bodyweight: never give them a weight. To add weight, use a separate exercise, such as "Weighted pull-up".',
  'Exercises with "per_side": true are done one side at a time; their reps or seconds mean EACH side. You may add "per_side": true to a NEW exercise (existing ones keep their setting).',
  'In my history, "right_seconds" is the right side of a per-side hold; "seconds" is then the left side.',
  '"main_muscles" and "helper_muscles" are lists of the muscles an exercise works most and the ones that help. Give both for every NEW exercise, and for any of mine where both lists are empty; leave them out for the rest.',
  `Use only these muscle names: ${MUSCLES.map((m) => m.key).join(', ')}.`,
  'Use the exact exercise names below for exercises I already have; a new name creates a new exercise.',
  'Every routine you send is added as a new routine; nothing I have is overwritten.',
].join('\n');

export interface AiExport {
  format: typeof FORMAT;
  instructions_for_ai: string;
  exported_at: string;
  tz: string;
  exercises: { name: string; kind: Exercise['kind']; weight_kg: number | null; per_side: boolean; main_muscles: MuscleKey[]; helper_muscles: MuscleKey[]; notes: string }[];
  routines: {
    name: string;
    exercises: { exercise: string; sets: number; reps: number | null; seconds: number | null; rest_seconds: number; superset: string | null; weight_kg: number | null }[];
  }[];
  history: {
    date: LocalDate; routine: string; duration_minutes: number;
    sets: { exercise: string; set: number; reps: number | null; seconds: number | null; right_seconds: number | null; weight_kg: number | null }[];
  }[];
}

const supersetLabel = (n: number) => String.fromCharCode(65 + (n % 26)) + (n >= 26 ? String(Math.floor(n / 26)) : '');

export async function buildAiExport(db: DailyRepDB, now: Date, tz: string): Promise<AiExport> {
  const [exercises, routines, items, sessions, setLogs] = await Promise.all([
    db.exercises.toArray(), db.routines.toArray(), db.routine_exercises.toArray(),
    db.workout_sessions.toArray(), db.set_logs.toArray(),
  ]);
  const exerciseName = new Map(exercises.map((e) => [e.id, e.name]));
  const exerciseById = new Map(exercises.map((e) => [e.id, e]));
  const routineName = new Map(routines.map((r) => [r.id, r.name]));

  const routineDocs = routines
    .filter(isLive)
    .sort((a, b) => a.position - b.position)
    .map((r) => {
      const labels = new Map<string, string>();
      const rows = items.filter((i) => isLive(i) && i.routine_id === r.id).sort((a, b) => a.position - b.position);
      return {
        name: r.name,
        exercises: rows.map((i) => {
          let superset: string | null = null;
          if (i.superset_group) {
            if (!labels.has(i.superset_group)) labels.set(i.superset_group, supersetLabel(labels.size));
            superset = labels.get(i.superset_group)!;
          }
          return {
            exercise: exerciseName.get(i.exercise_id) ?? '', sets: i.target_sets, reps: i.target_reps,
            seconds: i.target_seconds, rest_seconds: i.rest_seconds, superset,
            weight_kg: effectiveWeight(exerciseById.get(i.exercise_id), i),
          };
        }),
      };
    });

  // Whole local days, so "the last 8 weeks" doesn't cut a workout in half by time of day.
  const firstDay = addDays(todayLocal(now), -HISTORY_DAYS);
  const history = sessions
    .filter((s) => isLive(s) && s.ended_at !== null && toLocalDate(s.started_at) >= firstDay)
    .sort((a, b) => a.started_at.localeCompare(b.started_at))
    .map((s) => ({
      date: toLocalDate(s.started_at),
      routine: s.routine_id ? routineName.get(s.routine_id) ?? QUICK_WORKOUT : QUICK_WORKOUT,
      duration_minutes: Math.round((Date.parse(s.ended_at as string) - Date.parse(s.started_at)) / 60_000 - s.paused_seconds / 60),
      sets: setLogs
        .filter((x) => isLive(x) && x.session_id === s.id)
        .sort((a, b) => a.completed_at.localeCompare(b.completed_at) || a.set_number - b.set_number)
        .map((x) => ({
          exercise: exerciseName.get(x.exercise_id) ?? '', set: x.set_number, reps: x.reps,
          seconds: x.duration_seconds, right_seconds: x.right_duration_seconds ?? null, weight_kg: x.weight_kg,
        })),
    }));

  return {
    format: FORMAT,
    instructions_for_ai: AI_INSTRUCTIONS,
    exported_at: now.toISOString(),
    tz,
    exercises: exercises
      .filter(isLive)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((e) => ({
        name: e.name, kind: e.kind, weight_kg: e.weight_kg, per_side: e.per_side ?? false,
        main_muscles: parseMuscles(e.main_muscles), helper_muscles: parseMuscles(e.helper_muscles), notes: e.notes,
      })),
    routines: routineDocs,
    history,
  };
}
