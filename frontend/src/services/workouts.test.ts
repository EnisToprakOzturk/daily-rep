import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTestDb } from '../../test/fixtures';
import { createHabitRepo } from '../db/repos/habitRepo';
import { createSessionRepo } from '../db/repos/sessionRepo';
import { createActivityService } from './activity';
import { createWorkoutService } from './workouts';
import type { LocalDate } from '../db/types';

const D: LocalDate = '2026-11-11';
const at = (hh: number, min = 0) => new Date(2026, 10, 11, hh, min).toISOString();

let db: ReturnType<typeof makeTestDb>;
let habits: ReturnType<typeof createHabitRepo>;
let sessions: ReturnType<typeof createSessionRepo>;
let onDeleted: ReturnType<typeof vi.fn<() => void>>;
let openId: string | null;
let workouts: ReturnType<typeof createWorkoutService>;

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  db = makeTestDb();
  habits = createHabitRepo(db);
  sessions = createSessionRepo(db);
  onDeleted = vi.fn<() => void>();
  openId = null;
  workouts = createWorkoutService({ db, habits, sessions, openSessionId: () => openId, onDeleted });
});

const workoutDone = async () => (await habits.getLog((await habits.ensureWorkoutHabit()).id, D))?.done ?? false;

// Leaves the same rows as saving a workout: an ended session, its set and the Workout tick.
async function saved(hh: number, endHh = hh, endMin = 30) {
  const s = await sessions.create(null, at(hh));
  await sessions.addSet({
    session_id: s.id, exercise_id: 'dips', routine_exercise_id: null, set_number: 1, target_reps: null, target_seconds: null, reps: 8,
    duration_seconds: null, rest_taken_seconds: null, completed_at: at(hh, 5), weight_kg: null, right_duration_seconds: null,
  });
  await habits.setDone((await habits.ensureWorkoutHabit()).id, D, true);
  return sessions.end(s.id, at(endHh, endMin));
}

describe('workout service — remove', () => {
  it('deletes the workout and its sets, unticks Workout and reports it', async () => {
    const s = await saved(10);
    await workouts.remove(s.id);
    expect(await sessions.list()).toEqual([]);
    expect(await sessions.setsFor(s.id)).toEqual([]);
    expect(await workoutDone()).toBe(false);
    expect(onDeleted).toHaveBeenCalledTimes(1);
  });

  it('keeps the rows as tombstones, so sync tells the PC', async () => {
    const s = await saved(10);
    await workouts.remove(s.id);
    expect((await db.workout_sessions.get(s.id))?.deleted_at).not.toBeNull();
  });

  it('keeps the Workout tick when another finished workout is left that day', async () => {
    const [first, second] = [await saved(10), await saved(18)];
    await workouts.remove(first.id);
    expect(await workoutDone()).toBe(true);
    expect((await sessions.list()).map((s) => s.id)).toEqual([second.id]);
  });

  it('keeps the Workout tick when an activity was done that day', async () => {
    const s = await saved(10);
    await createActivityService({ db, habits }).tick(D);
    await workouts.remove(s.id);
    expect(await workoutDone()).toBe(true);
  });

  it('a workout past midnight unticks the day it started', async () => {
    const s = await saved(23, 24);
    await workouts.remove(s.id);
    expect(await workoutDone()).toBe(false);
  });

  it('refuses the workout that is open on this phone', async () => {
    const s = await sessions.create(null, at(10));
    openId = s.id;
    await expect(workouts.remove(s.id)).rejects.toThrow('still open');
    expect(await sessions.list()).toHaveLength(1);
    expect(onDeleted).not.toHaveBeenCalled();
  });

  it('deletes an unsaved workout that is not open, and leaves a tick made by hand', async () => {
    const s = await sessions.create(null, at(10));
    await habits.setDone((await habits.ensureWorkoutHabit()).id, D, true);
    await workouts.remove(s.id);
    expect(await sessions.list()).toEqual([]);
    expect(await workoutDone()).toBe(true);
  });

  it('changes nothing when a step fails', async () => {
    const s = await saved(10);
    vi.spyOn(habits, 'setDone').mockRejectedValue(new Error('boom'));
    await expect(workouts.remove(s.id)).rejects.toThrow('boom');
    expect(await sessions.setsFor(s.id)).toHaveLength(1);
    expect(await sessions.list()).toHaveLength(1);
    expect(onDeleted).not.toHaveBeenCalled();
  });
});
