import type { AppServices } from '../../services/container';

// Finished workouts straight into the database, so progress screens see real history.
export async function seedWorkout(s: AppServices, startedAt: string, sets: { exerciseId: string; reps?: number; seconds?: number; kg?: number }[]) {
  const session = await s.sessions.create(null, startedAt);
  for (const [i, x] of sets.entries()) {
    await s.sessions.addSet({
      session_id: session.id, exercise_id: x.exerciseId, routine_exercise_id: null, set_number: i + 1,
      target_reps: null, target_seconds: null, reps: x.reps ?? null, duration_seconds: x.seconds ?? null,
      right_duration_seconds: null, rest_taken_seconds: null, completed_at: startedAt, weight_kg: x.kg ?? null,
    });
  }
  await s.sessions.end(session.id, startedAt);
  return session;
}
