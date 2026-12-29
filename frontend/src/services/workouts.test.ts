import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTestDb } from '../../test/fixtures';
import { createHabitRepo } from '../db/repos/habitRepo';
import { createSessionRepo } from '../db/repos/sessionRepo';
import { createActivityService } from './activity';
import { createWorkoutService } from './workouts';
import { draftOf, withAddedSet, withMove, withoutMove, withoutSet, withSet } from '../lib/workoutDraft';
import type { LocalDate, SetLog, WorkoutSession } from '../db/types';

const D: LocalDate = '2026-11-11';
const at = (hh: number, min = 0) => new Date(2026, 10, 11, hh, min).toISOString();

let db: ReturnType<typeof makeTestDb>;
let habits: ReturnType<typeof createHabitRepo>;
let sessions: ReturnType<typeof createSessionRepo>;
let onChanged: ReturnType<typeof vi.fn<() => void>>;
let openId: string | null;
let workouts: ReturnType<typeof createWorkoutService>;

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  db = makeTestDb();
  habits = createHabitRepo(db);
  sessions = createSessionRepo(db);
  onChanged = vi.fn<() => void>();
  openId = null;
  workouts = createWorkoutService({ db, habits, sessions, openSessionId: () => openId, onChanged });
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
    expect(onChanged).toHaveBeenCalledTimes(1);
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
    expect(onChanged).not.toHaveBeenCalled();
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
    expect(onChanged).not.toHaveBeenCalled();
  });
});

describe('workout service — saveEdit', () => {
  const set = (session_id: string, over: Partial<SetLog>) => sessions.addSet({
    session_id, exercise_id: 'dips', routine_exercise_id: 'slot-1', set_number: 1, target_reps: 8, target_seconds: null, reps: 8,
    duration_seconds: null, rest_taken_seconds: 60, completed_at: at(10, 5), weight_kg: null, right_duration_seconds: null, ...over,
  });

  // Dips 8, 8, 8 then one plank, all of it already synced.
  async function logged() {
    const s = await sessions.create(null, at(10));
    for (const n of [1, 2, 3]) await set(s.id, { set_number: n, completed_at: at(10, 5 + n) });
    await set(s.id, {
      exercise_id: 'plank', routine_exercise_id: 'slot-2', completed_at: at(10, 20), reps: null, target_reps: null,
      target_seconds: 30, duration_seconds: 30,
    });
    const session = await sessions.end(s.id, at(10, 42), 120);
    await db.set_logs.toCollection().modify({ _dirty: 0 });
    await db.workout_sessions.toCollection().modify({ _dirty: 0 });
    const sets = await sessions.setsFor(s.id);
    return { session: session as WorkoutSession, sets, draft: draftOf(session, sets) };
  }
  const dirtyIds = async () => (await db.set_logs.where('_dirty').equals(1).toArray()).map((r) => r.id);
  const shown = async (id: string) => (await sessions.setsFor(id)).map((x) => `${x.exercise_id} ${x.set_number}: ${x.reps ?? `${x.duration_seconds}s`}`);

  it('writes only the set that changed', async () => {
    const { session, sets, draft } = await logged();
    const dips = draft.moves[0];
    await workouts.saveEdit(session.id, withSet(draft, dips.key, dips.sets[1].key, { reps: 6 }));
    expect(await shown(session.id)).toEqual(['dips 1: 8', 'dips 2: 6', 'dips 3: 8', 'plank 1: 30s']);
    expect(await dirtyIds()).toEqual([sets[1].id]);
    expect((await db.workout_sessions.get(session.id))?._dirty).toBe(0);
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('saves a hold, its right side and the weight', async () => {
    const { session, draft } = await logged();
    const plank = draft.moves[1];
    await workouts.saveEdit(session.id, withSet(draft, plank.key, plank.sets[0].key, { left: 45, right: 40, kg: 12.5 }));
    expect((await sessions.setsFor(session.id))[3]).toMatchObject({ duration_seconds: 45, right_duration_seconds: 40, weight_kg: 12.5 });
  });

  it('writes nothing for old rows that lack newer fields and were not changed', async () => {
    const { session, sets } = await logged();
    await db.set_logs.toCollection().modify((r) => { delete (r as Partial<SetLog>).weight_kg; delete (r as Partial<SetLog>).right_duration_seconds; });
    await workouts.saveEdit(session.id, draftOf(session, await sessions.setsFor(session.id)));
    expect(await dirtyIds()).toEqual([]);
    expect(sets).toHaveLength(4);
  });

  it('adds a set after the last one of its move, with the same target', async () => {
    const { session, draft } = await logged();
    await workouts.saveEdit(session.id, withAddedSet(draft, draft.moves[0].key));
    expect(await shown(session.id)).toEqual(['dips 1: 8', 'dips 2: 8', 'dips 3: 8', 'dips 4: 8', 'plank 1: 30s']);
    expect((await sessions.setsFor(session.id))[3]).toMatchObject({ target_reps: 8, routine_exercise_id: 'slot-1', rest_taken_seconds: null });
  });

  it('adds a move last, without a target', async () => {
    const { session, draft } = await logged();
    const row = { id: 'row', kind: 'reps', per_side: false, weight_kg: 20 } as Parameters<typeof withMove>[1];
    await workouts.saveEdit(session.id, withMove(draft, row));
    const last = (await sessions.setsFor(session.id)).slice(-1)[0];
    expect(last).toMatchObject({ exercise_id: 'row', set_number: 1, reps: 8, weight_kg: 20, target_reps: null, routine_exercise_id: null });
  });

  it('removes a set as a tombstone and numbers the rest again', async () => {
    const { session, sets, draft } = await logged();
    await workouts.saveEdit(session.id, withoutSet(draft, draft.moves[0].key, draft.moves[0].sets[0].key));
    expect(await shown(session.id)).toEqual(['dips 1: 8', 'dips 2: 8', 'plank 1: 30s']);
    expect((await db.set_logs.get(sets[0].id))?.deleted_at).not.toBeNull();
  });

  it('keeps a set that synced in while the page was open', async () => {
    const { session, draft } = await logged();
    await set(session.id, { exercise_id: 'row', routine_exercise_id: null, completed_at: at(10, 30) });
    await workouts.saveEdit(session.id, withoutMove(draft, draft.moves[1].key));
    expect(await shown(session.id)).toEqual(['dips 1: 8', 'dips 2: 8', 'dips 3: 8', 'row 1: 8']);
  });

  it('new minutes move the end, and pauses still count', async () => {
    const { session, draft } = await logged();
    expect(draft.minutes).toBe(40);
    const saved = await workouts.saveEdit(session.id, { ...draft, minutes: 30 });
    expect(saved.ended_at).toBe(at(10, 32));
    expect(draftOf(saved, []).minutes).toBe(30);
    expect(draftOf(await workouts.saveEdit(session.id, { ...draft, minutes: null }), []).minutes).toBeNull();
    expect(await dirtyIds()).toEqual([]);
  });

  it('leaves the Workout tick alone', async () => {
    const { session, draft } = await logged();
    await workouts.saveEdit(session.id, withoutMove(draft, draft.moves[1].key));
    expect(await workoutDone()).toBe(false);
  });

  it('refuses a draft without sets, and a workout that is open, unsaved or deleted', async () => {
    const { session, draft } = await logged();
    await expect(workouts.saveEdit(session.id, { ...draft, moves: [] })).rejects.toThrow('at least one set');
    openId = session.id;
    await expect(workouts.saveEdit(session.id, draft)).rejects.toThrow('still open');
    openId = null;
    const unsaved = await sessions.create(null, at(12));
    await expect(workouts.saveEdit(unsaved.id, draft)).rejects.toThrow('not saved');
    await sessions.discard(session.id);
    await expect(workouts.saveEdit(session.id, draft)).rejects.toThrow('Session');
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('changes nothing when one of its sets is gone', async () => {
    const { session, sets, draft } = await logged();
    await sessions.deleteSet(sets[3].id);
    const dips = draft.moves[0];
    const both = withSet(withSet(draft, dips.key, dips.sets[0].key, { reps: 1 }), draft.moves[1].key, sets[3].id, { left: 5 });
    await expect(workouts.saveEdit(session.id, both)).rejects.toThrow('Set');
    expect(await shown(session.id)).toEqual(['dips 1: 8', 'dips 2: 8', 'dips 3: 8']);
  });
});
