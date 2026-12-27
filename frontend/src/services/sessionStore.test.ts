import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTestDb } from '../../test/fixtures';
import { createSessionRepo } from '../db/repos/sessionRepo';
import { createRoutineRepo } from '../db/repos/routineRepo';
import { createExerciseRepo } from '../db/repos/exerciseRepo';
import { createHabitRepo } from '../db/repos/habitRepo';
import { createMetaRepo } from '../db/repos/metaRepo';
import { canUndo, createSessionStore, type SessionDeps } from './sessionStore';
import { holdPhase, restRemainingMs } from './timer';
import { SwapTargetRequiredError, ValidationError } from '../lib/errors';
import { toLocalDate } from '../lib/dates';

const T0 = Date.parse('2026-11-11T10:00:00.000Z');
let now: number;
const clock = () => now;

let db: ReturnType<typeof makeTestDb>;
let deps: SessionDeps;
let ids: { pushups: string; dips: string; squats: string; plank: string; hang: string };
let mainRoutine: string;
let holdRoutine: string;
let items: { push: string; dips: string; squats: string };

function makeDeps(onSaved?: () => void): SessionDeps {
  return {
    sessions: createSessionRepo(db),
    routines: createRoutineRepo(db),
    exercises: createExerciseRepo(db),
    habits: createHabitRepo(db),
    meta: createMetaRepo(db),
    clock,
    onSaved,
  };
}

const lastSets = (sessionId: string) => deps.sessions.setsFor(sessionId);
async function setsInOrder(sessionId: string) {
  return (await lastSets(sessionId)).sort((a, b) => a.completed_at.localeCompare(b.completed_at));
}

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  now = T0;
  db = makeTestDb();
  deps = makeDeps();
  const mk = (name: string, kind: 'reps' | 'time') =>
    deps.exercises.create({ name, kind, notes: '', has_photo: false }).then((e) => e.id);
  ids = {
    pushups: await mk('Pushups', 'reps'), dips: await mk('Dips', 'reps'), squats: await mk('Squats', 'reps'),
    plank: await mk('Plank', 'time'), hang: await mk('Hang', 'time'),
  };

  // Steps: P1(rest 90) P2(90) D1(0) S1(60) D2(0) S2(final, 0)
  const r = await deps.routines.create('Main');
  mainRoutine = r.id;
  const base = { target_seconds: null, superset_group: null };
  const push = await deps.routines.addItem(r.id, { ...base, exercise_id: ids.pushups, target_sets: 2, target_reps: 10, rest_seconds: 90 });
  const dips = await deps.routines.addItem(r.id, { ...base, exercise_id: ids.dips, target_sets: 2, target_reps: 8, rest_seconds: 0 });
  const squats = await deps.routines.addItem(r.id, { ...base, exercise_id: ids.squats, target_sets: 2, target_reps: 12, rest_seconds: 60 });
  await deps.routines.groupSuperset([dips.id, squats.id], 2);
  items = { push: push.id, dips: dips.id, squats: squats.id };

  const h = await deps.routines.create('Holds');
  holdRoutine = h.id;
  await deps.routines.addItem(h.id, { exercise_id: ids.plank, target_sets: 2, target_reps: null, target_seconds: 20, rest_seconds: 60, superset_group: null });
});

describe('sessionStore — routine flow', () => {
  it('completeReps(8) on a 10-rep target logs planned vs actual and enters rest', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    expect(store.getState().mode).toBe('set');
    now += 30_000;
    await store.getState().completeReps(8);

    const s = store.getState();
    const [set] = await lastSets(s.sessionId!);
    expect(set).toMatchObject({
      reps: 8, target_reps: 10, target_seconds: null, duration_seconds: null, routine_exercise_id: items.push,
      exercise_id: ids.pushups, set_number: 1, rest_taken_seconds: null, completed_at: new Date(T0 + 30_000).toISOString(),
    });
    expect(s.mode).toBe('rest');
    expect(s.rest).toEqual({ startedAt: T0 + 30_000, durationMs: 90_000 });
    expect(s.lastSetId).toBe(set.id);
    expect(s.loggedSetCount).toBe(1);
    expect(s.index).toBe(1);
  });

  it('nextSet() after 100s on a 90s rest writes rest_taken_seconds: 100 onto the previous set', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    await store.getState().completeReps(10);
    now += 100_000;
    await store.getState().nextSet();
    const [set] = await lastSets(store.getState().sessionId!);
    expect(set.rest_taken_seconds).toBe(100);
    expect(store.getState().mode).toBe('set');
    expect(store.getState().rest).toBeNull();
  });

  it('extendRest adds 15s to the running rest', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    await store.getState().completeReps(10);
    store.getState().extendRest();
    expect(store.getState().rest?.durationMs).toBe(105_000);
  });

  it('restAfterSeconds 0 inside a superset skips rest with rest_taken 0; final set goes to summary with null', async () => {
    const store = createSessionStore(deps);
    const st = () => store.getState();
    await st().startRoutine(mainRoutine);
    await st().completeReps(10); await st().nextSet();
    await st().completeReps(10); await st().nextSet();
    now += 20_000;
    await st().completeReps(8); // D1, rest 0 → straight to S1
    expect(st().mode).toBe('set');
    expect(st().rest).toBeNull();
    expect(st().steps[st().index].exerciseId).toBe(ids.squats);
    let sets = await setsInOrder(st().sessionId!);
    expect(sets[2]).toMatchObject({ exercise_id: ids.dips, rest_taken_seconds: 0 });

    now += 1000; await st().completeReps(12); // S1 → rest 60
    expect(st().mode).toBe('rest');
    now += 1000; await st().nextSet();
    now += 1000; await st().completeReps(8); // D2
    now += 1000; await st().completeReps(12); // S2 final
    expect(st().mode).toBe('summary');
    expect(st().rest).toBeNull();
    expect(st().loggedSetCount).toBe(6);
    sets = await setsInOrder(st().sessionId!);
    expect(sets).toHaveLength(6);
    expect(sets[5]).toMatchObject({ exercise_id: ids.squats, set_number: 2, rest_taken_seconds: null });
  });

  it('startHold then stopHold with 3s countdown + 14s logs duration_seconds: 14', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(holdRoutine);
    store.getState().startHold();
    expect(store.getState().mode).toBe('hold');
    expect(store.getState().hold).toEqual({ startedAt: T0, countdownMs: 3000 });
    now += 3000 + 14_900;
    await store.getState().stopHold();
    const [set] = await lastSets(store.getState().sessionId!);
    expect(set).toMatchObject({ duration_seconds: 14, reps: null, target_seconds: 20, target_reps: null });
    expect(store.getState().mode).toBe('rest');
    expect(store.getState().hold).toBeNull();
  });

  it('hold countdown uses the holdCountdown setting', async () => {
    await deps.meta.set('settings', { holdCountdown: 5, quickRestSeconds: 90 });
    const store = createSessionStore(deps);
    await store.getState().startRoutine(holdRoutine);
    store.getState().startHold();
    expect(store.getState().hold?.countdownMs).toBe(5000);
  });

  it('stopHold during the countdown cancels the hold and logs nothing', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(holdRoutine);
    store.getState().startHold();
    now += 2000;
    await store.getState().stopHold();
    expect(store.getState().mode).toBe('set');
    expect(store.getState().hold).toBeNull();
    expect(store.getState().loggedSetCount).toBe(0);
    expect(await lastSets(store.getState().sessionId!)).toEqual([]);
  });

  it('wrong-mode actions throw ValidationError naming the action and mode', async () => {
    const store = createSessionStore(deps);
    await expect(store.getState().completeReps(5)).rejects.toThrow(/completeReps.*idle/);
    await store.getState().startRoutine(mainRoutine);
    await expect(store.getState().nextSet()).rejects.toBeInstanceOf(ValidationError);
    expect(() => store.getState().startHold()).toThrow(ValidationError); // reps step
    expect(() => store.getState().extendRest()).toThrow(/extendRest.*set/);
  });

  it('a double-tap on completeReps logs only one set', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    const first = store.getState().completeReps(10);
    await expect(store.getState().completeReps(10)).rejects.toBeInstanceOf(ValidationError);
    await first;
    expect(await lastSets(store.getState().sessionId!)).toHaveLength(1);
  });
});

describe('sessionStore — per side', () => {
  let sideRoutine: string;
  beforeEach(async () => {
    const side = await deps.exercises.create({ name: 'Side plank', kind: 'time', notes: '', has_photo: false, per_side: true });
    const r = await deps.routines.create('Sides');
    sideRoutine = r.id;
    await deps.routines.addItem(r.id, { exercise_id: side.id, target_sets: 2, target_reps: null, target_seconds: 30, rest_seconds: 60, superset_group: null });
  });

  async function holdFor(store: ReturnType<typeof createSessionStore>, seconds: number) {
    store.getState().startHold();
    now += 3000 + seconds * 1000 + 400;
    await store.getState().stopHold();
  }

  async function leftDone() {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(sideRoutine);
    await holdFor(store, 25);
    return store;
  }

  it('the steps know the exercise is per side', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(sideRoutine);
    expect(store.getState().steps[0].perSide).toBe(true);
    expect(store.getState().leftSeconds).toBeNull();
  });

  it('stopping the left side waits on the right side without logging a set', async () => {
    const store = await leftDone();
    expect(store.getState()).toMatchObject({ mode: 'set', hold: null, leftSeconds: 25, index: 0, loggedSetCount: 0 });
    expect(await lastSets(store.getState().sessionId!)).toEqual([]);
  });

  it('stopping the right side logs both times, then rests', async () => {
    const store = await leftDone();
    await holdFor(store, 28);
    const [set] = await lastSets(store.getState().sessionId!);
    expect(set).toMatchObject({ duration_seconds: 25, right_duration_seconds: 28, target_seconds: 30 });
    expect(store.getState()).toMatchObject({ mode: 'rest', leftSeconds: null, index: 1 });
  });

  it('a normal hold logs right_duration_seconds null', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(holdRoutine);
    await holdFor(store, 14);
    const [set] = await lastSets(store.getState().sessionId!);
    expect(set).toMatchObject({ duration_seconds: 14, right_duration_seconds: null });
  });

  it('cancelling the right side during its countdown keeps the left time', async () => {
    const store = await leftDone();
    store.getState().startHold();
    now += 1000;
    await store.getState().stopHold();
    expect(store.getState()).toMatchObject({ mode: 'set', leftSeconds: 25 });
  });

  it('pause between sides keeps the left time', async () => {
    const store = await leftDone();
    await store.getState().pause();
    await store.getState().unpause();
    expect(store.getState().leftSeconds).toBe(25);
  });

  it('resume restores leftSeconds and the right side finishes the set', async () => {
    const first = await leftDone();
    const second = createSessionStore(makeDeps());
    expect(await second.getState().resume()).toBe(true);
    expect(second.getState()).toMatchObject({ mode: 'set', leftSeconds: 25 });
    await holdFor(second, 30);
    const [set] = await lastSets(first.getState().sessionId!);
    expect(set).toMatchObject({ duration_seconds: 25, right_duration_seconds: 30 });
  });

  it('skip between sides skips the whole set', async () => {
    const store = await leftDone();
    await store.getState().skipSet();
    expect(store.getState()).toMatchObject({ index: 1, leftSeconds: null });
    expect(await lastSets(store.getState().sessionId!)).toEqual([]);
  });

  it('swap clears leftSeconds', async () => {
    const store = await leftDone();
    await store.getState().swap(ids.plank, 'set');
    expect(store.getState().leftSeconds).toBeNull();
    expect(store.getState().steps[0].perSide).toBe(false);
  });

  it('end between sides logs the left side only', async () => {
    const store = await leftDone();
    store.getState().requestEnd();
    await store.getState().confirmEnd();
    const [set] = await lastSets(store.getState().sessionId!);
    expect(set).toMatchObject({ duration_seconds: 25, right_duration_seconds: null });
    expect(store.getState()).toMatchObject({ mode: 'summary', leftSeconds: null });
  });

  it('end during the right hold logs both sides', async () => {
    const store = await leftDone();
    store.getState().startHold();
    now += 3000 + 10_000;
    store.getState().requestEnd();
    await store.getState().confirmEnd();
    const [set] = await lastSets(store.getState().sessionId!);
    expect(set).toMatchObject({ duration_seconds: 25, right_duration_seconds: 10 });
  });

  it('finishHold on the left side waits for the right', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(sideRoutine);
    store.getState().startHold();
    now += 3000 + 31_000;
    await store.getState().finishHold();
    expect(store.getState()).toMatchObject({ mode: 'set', leftSeconds: 30 });
  });
});

describe('sessionStore — finishHold', () => {
  it('Stop tapped right after waking past the target saves the target, not more', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(holdRoutine);
    store.getState().startHold();
    now += 3000 + 47_000;
    await store.getState().stopHold();
    const [set] = await lastSets(store.getState().sessionId!);
    expect(set.duration_seconds).toBe(20);
  });

  it('End & save past the target saves the target, not more', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(holdRoutine);
    store.getState().startHold();
    now += 3000 + 47_000;
    store.getState().requestEnd();
    await store.getState().confirmEnd();
    const [set] = await lastSets(store.getState().sessionId!);
    expect(set.duration_seconds).toBe(20);
  });

  it('logs exactly the target, even when the timer is checked late', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(holdRoutine);
    store.getState().startHold();
    now += 3000 + 27_000; // phone was locked for a while past the 20s target
    await store.getState().finishHold();
    const [set] = await lastSets(store.getState().sessionId!);
    expect(set).toMatchObject({ duration_seconds: 20, target_seconds: 20 });
    expect(store.getState().mode).toBe('rest');
  });

  it('rejects before the target is reached', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(holdRoutine);
    store.getState().startHold();
    now += 3000 + 5000;
    await expect(store.getState().finishHold()).rejects.toThrow(/finishHold.*before the target/);
    expect(store.getState().mode).toBe('hold');
  });

  it('rejects while paused', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(holdRoutine);
    store.getState().startHold();
    now += 3000 + 20_000;
    await store.getState().pause();
    await expect(store.getState().finishHold()).rejects.toBeInstanceOf(ValidationError);
  });

  it('rejects a quick-workout hold, which has no target', async () => {
    const store = createSessionStore(deps);
    await store.getState().startQuick();
    await store.getState().pickQuickExercise(ids.plank);
    store.getState().startHold();
    now += 3000 + 60_000;
    await expect(store.getState().finishHold()).rejects.toThrow(/finishHold.*target/);
  });
});

describe('sessionStore — swap', () => {
  it('same kind, scope exercise: changes exerciseId on all remaining steps of that routine exercise', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    await store.getState().completeReps(10); // P1 logged, now resting before P2
    await store.getState().swap(ids.dips, 'exercise');
    const steps = store.getState().steps;
    expect(steps[0].exerciseId).toBe(ids.pushups); // already performed, untouched
    expect(steps[1]).toMatchObject({ exerciseId: ids.dips, targetReps: 10, kind: 'reps' });
    expect(steps.filter((s) => s.routineExerciseId === items.dips).every((s) => s.exerciseId === ids.dips)).toBe(true);
    await store.getState().nextSet();
    await store.getState().completeReps(9);
    const sets = await setsInOrder(store.getState().sessionId!);
    expect(sets[1]).toMatchObject({ exercise_id: ids.dips, routine_exercise_id: items.push, target_reps: 10, reps: 9 });
  });

  it('scope set: changes only the current step', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    await store.getState().swap(ids.squats, 'set');
    const steps = store.getState().steps;
    expect(steps[0].exerciseId).toBe(ids.squats);
    expect(steps[1].exerciseId).toBe(ids.pushups);
  });

  it('reps → time without a target throws SwapTargetRequiredError; with {seconds: 20} sets kind time', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    await expect(store.getState().swap(ids.plank, 'exercise')).rejects.toBeInstanceOf(SwapTargetRequiredError);
    expect(store.getState().steps[0].exerciseId).toBe(ids.pushups);
    await expect(store.getState().swap(ids.plank, 'exercise', { reps: 5 })).rejects.toBeInstanceOf(SwapTargetRequiredError);

    await store.getState().swap(ids.plank, 'exercise', { seconds: 20 });
    const steps = store.getState().steps;
    for (const s of [steps[0], steps[1]]) {
      expect(s).toMatchObject({ exerciseId: ids.plank, kind: 'time', targetSeconds: 20, targetReps: null });
    }
    expect(steps[2].exerciseId).toBe(ids.dips);
  });

  it('same kind with a target overrides it and nulls the other field', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(holdRoutine);
    await store.getState().swap(ids.hang, 'set', { seconds: 30 });
    expect(store.getState().steps[0]).toMatchObject({ exerciseId: ids.hang, targetSeconds: 30, targetReps: null });
    expect(store.getState().steps[1]).toMatchObject({ exerciseId: ids.plank, targetSeconds: 20 });
  });
});

describe('sessionStore — ending', () => {
  it('requestEnd → confirm-end without ending; cancelEnd restores; confirmEnd → summary', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    await store.getState().completeReps(10);
    const before = store.getState();
    store.getState().requestEnd();
    expect(store.getState().mode).toBe('confirm-end');
    expect(store.getState().prevMode).toBe('rest');
    const [session] = await deps.sessions.list();
    expect(session.ended_at).toBeNull();

    store.getState().cancelEnd();
    const after = store.getState();
    expect(after.mode).toBe('rest');
    expect(after.prevMode).toBeNull();
    expect(after.rest).toEqual(before.rest);
    expect(after.index).toBe(before.index);
    expect((await deps.sessions.list())[0].ended_at).toBeNull();

    store.getState().requestEnd();
    now += 50_000;
    await store.getState().confirmEnd();
    expect(store.getState().mode).toBe('summary');
    expect((await lastSets(after.sessionId!))[0].rest_taken_seconds).toBeNull();
  });

  it('save() with ≥1 set ends the session, ticks the workout habit for the started_at local date, calls onSaved', async () => {
    const onSaved = vi.fn();
    deps = makeDeps(onSaved);
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    const sessionId = store.getState().sessionId!;
    await store.getState().completeReps(10);
    store.getState().requestEnd();
    now += 5_000;
    await store.getState().confirmEnd();
    const confirmedAt = now;
    now += 600_000;
    await store.getState().save();

    const [session] = await deps.sessions.list();
    // Time spent looking at the summary before tapping Save is not workout time.
    expect(session.ended_at).toBe(new Date(confirmedAt).toISOString());
    const habit = await deps.habits.ensureWorkoutHabit();
    const date = toLocalDate(session.started_at);
    const logs = await deps.habits.logsBetween(date, date);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ habit_id: habit.id, done: true });
    expect(await deps.meta.get('active_session', 'missing')).toBeNull();
    expect(onSaved).toHaveBeenCalledOnce();
    expect(store.getState()).toMatchObject({ mode: 'idle', sessionId: null, steps: [], loggedSetCount: 0 });
    expect(sessionId).toBe(session.id);
  });

  it('ended_at is the final set time, even when the summary is resumed after a relaunch', async () => {
    const r = await deps.routines.create('One set');
    await deps.routines.addItem(r.id, { exercise_id: ids.pushups, target_sets: 1, target_reps: 10, target_seconds: null, rest_seconds: 90, superset_group: null });
    const first = createSessionStore(deps);
    await first.getState().startRoutine(r.id);
    now += 45_000;
    await first.getState().completeReps(10);
    expect(first.getState().mode).toBe('summary');
    const finishedAt = now;

    now += 3_600_000;
    const second = createSessionStore(makeDeps());
    expect(await second.getState().resume()).toBe(true);
    expect(second.getState().mode).toBe('summary');
    expect(second.getState().endedAt).toBe(new Date(finishedAt).toISOString());
    now += 60_000;
    await second.getState().save();
    expect((await deps.sessions.list())[0].ended_at).toBe(new Date(finishedAt).toISOString());
  });

  it('a summary snapshot saved without endedAt falls back to the last set time', async () => {
    const first = createSessionStore(deps);
    await first.getState().startQuick();
    await first.getState().pickQuickExercise(ids.dips);
    now += 30_000;
    await first.getState().completeReps(12);
    const lastSetAt = now;
    now += 20_000;
    await first.getState().finishQuick();
    // Simulates a snapshot written by the previous app version, which had no endedAt.
    const snap = await deps.meta.get<Record<string, unknown> | null>('active_session', null);
    delete snap!.endedAt;
    await deps.meta.set('active_session', snap);

    now += 3_600_000;
    const second = createSessionStore(makeDeps());
    expect(await second.getState().resume()).toBe(true);
    await second.getState().save();
    expect((await deps.sessions.list())[0].ended_at).toBe(new Date(lastSetAt).toISOString());
  });

  it('save() with 0 sets soft-deletes the session and does not tick the habit', async () => {
    const onSaved = vi.fn();
    deps = makeDeps(onSaved);
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    store.getState().requestEnd();
    await store.getState().confirmEnd();
    await store.getState().save();

    expect(await deps.sessions.list()).toEqual([]);
    expect(await db.habit_logs.count()).toBe(0);
    expect(await deps.meta.get('active_session', 'missing')).toBeNull();
    expect(onSaved).not.toHaveBeenCalled();
    expect(store.getState().mode).toBe('idle');
  });
});

describe('sessionStore — discarding', () => {
  it('discard() from the end dialog tombstones the session and its sets, clears the snapshot and never ticks Workout', async () => {
    const onSaved = vi.fn();
    deps = makeDeps(onSaved);
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    await store.getState().completeReps(10);
    const sessionId = store.getState().sessionId!;
    store.getState().requestEnd();
    await store.getState().discard();

    expect(await deps.sessions.list()).toEqual([]);
    expect(await deps.sessions.setsFor(sessionId)).toEqual([]);
    expect(await db.habit_logs.count()).toBe(0);
    expect(await deps.meta.get('active_session', 'missing')).toBeNull();
    expect(onSaved).not.toHaveBeenCalled();
    expect(store.getState().mode).toBe('idle');
  });

  it('discard() is only allowed from the end dialog', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    await expect(store.getState().discard()).rejects.toThrow(ValidationError);
    expect(store.getState().mode).toBe('set');
  });
});

describe('sessionStore — concurrency and ending mid-hold', () => {
  it('requestEnd during an in-flight completeReps lands in confirm-end with prevMode rest and the set logged', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    const pending = store.getState().completeReps(10);
    store.getState().requestEnd();
    expect(store.getState().mode).toBe('confirm-end');
    expect(() => store.getState().cancelEnd()).toThrow(/cancelEnd.*completeReps.*still running/);
    await pending;
    expect(store.getState()).toMatchObject({ mode: 'confirm-end', prevMode: 'rest', loggedSetCount: 1 });
    expect(await lastSets(store.getState().sessionId!)).toHaveLength(1);
    store.getState().cancelEnd();
    expect(store.getState().mode).toBe('rest');
    expect(store.getState().rest).not.toBeNull();
  });

  it('startHold while another action is running throws ValidationError', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(holdRoutine);
    const pending = store.getState().swap(ids.hang, 'set');
    expect(() => store.getState().startHold()).toThrow(ValidationError);
    expect(() => store.getState().startHold()).toThrow(/startHold.*swap.*still running/);
    await pending;
    expect(store.getState().mode).toBe('set');
  });

  it('extendRest while another action is running throws ValidationError', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    await store.getState().completeReps(10);
    const pending = store.getState().swap(ids.dips, 'set');
    expect(() => store.getState().extendRest()).toThrow(/extendRest.*swap/);
    await pending;
  });

  it('hold 15s → requestEnd → 10s in dialog → confirmEnd logs duration_seconds 15 and goes to summary', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(holdRoutine);
    store.getState().startHold();
    now += 3000 + 15_000;
    store.getState().requestEnd();
    now += 10_000;
    await store.getState().confirmEnd();
    const s = store.getState();
    expect(s).toMatchObject({ mode: 'summary', rest: null, hold: null, prevMode: null, loggedSetCount: 1 });
    const sets = await lastSets(s.sessionId!);
    expect(sets).toHaveLength(1);
    expect(sets[0]).toMatchObject({ duration_seconds: 15, rest_taken_seconds: null, target_seconds: 20, set_number: 1 });
  });

  it('countdown-phase hold → requestEnd → confirmEnd logs nothing', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(holdRoutine);
    store.getState().startHold();
    now += 1000;
    store.getState().requestEnd();
    now += 10_000; // past the countdown in wall time, but the end was requested during it
    await store.getState().confirmEnd();
    expect(store.getState()).toMatchObject({ mode: 'summary', loggedSetCount: 0 });
    expect(await lastSets(store.getState().sessionId!)).toEqual([]);
  });

  it('cancelEnd during a hold lets the hold continue on the wall clock', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(holdRoutine);
    store.getState().startHold();
    now += 3000 + 10_000;
    store.getState().requestEnd();
    now += 5000;
    store.getState().cancelEnd();
    expect(store.getState().mode).toBe('hold');
    now += 5000;
    await store.getState().stopHold();
    expect((await lastSets(store.getState().sessionId!))[0].duration_seconds).toBe(20);
  });
});

describe('sessionStore — resume', () => {
  it('resumes persisted session', async () => {
    const first = createSessionStore(deps);
    await first.getState().startRoutine(mainRoutine);
    await first.getState().completeReps(10);
    now += 95_000;
    await first.getState().nextSet();
    await first.getState().completeReps(9);

    const second = createSessionStore(makeDeps());
    expect(await second.getState().resume()).toBe(true);
    const s = second.getState();
    expect(s.index).toBe(2);
    expect(s.sessionId).toBe(first.getState().sessionId);
    expect(s.mode).toBe('rest');
    expect(s.loggedSetCount).toBe(2);

    // Resumed rest still attributes rest time to the right set.
    now += 70_000;
    await s.nextSet();
    const sets = await setsInOrder(s.sessionId!);
    expect(sets.map((x) => x.rest_taken_seconds)).toEqual([95, 70]);
  });

  it('resume() returns false and clears a stale active_session for an ended session', async () => {
    const first = createSessionStore(deps);
    await first.getState().startRoutine(mainRoutine);
    await deps.sessions.end(first.getState().sessionId!, new Date(now).toISOString());
    const second = createSessionStore(makeDeps());
    expect(await second.getState().resume()).toBe(false);
    expect(await deps.meta.get('active_session', 'missing')).toBeNull();
    expect(second.getState().mode).toBe('idle');
  });

  it('resume() returns false with nothing persisted', async () => {
    expect(await createSessionStore(deps).getState().resume()).toBe(false);
  });
});

describe('sessionStore — quick mode', () => {
  it('startQuick → pick-exercise; pickQuickExercise → set with null routine exercise and quickRestSeconds', async () => {
    await deps.meta.set('settings', { holdCountdown: 3, quickRestSeconds: 75 });
    const store = createSessionStore(deps);
    await store.getState().startQuick();
    expect(store.getState()).toMatchObject({ mode: 'pick-exercise', steps: [], quick: true });
    const [session] = await deps.sessions.list();
    expect(session.routine_id).toBeNull();

    await store.getState().pickQuickExercise(ids.pushups);
    expect(store.getState().mode).toBe('set');
    expect(store.getState().steps[0]).toMatchObject({
      routineExerciseId: null, exerciseId: ids.pushups, kind: 'reps', targetReps: null, targetSeconds: null,
      setNumber: 1, totalSets: 0, restAfterSeconds: 75,
    });
  });

  it('quick sets always rest; nextSet appends the next set; quickNextExercise and finishQuick', async () => {
    const store = createSessionStore(deps);
    const st = () => store.getState();
    await st().startQuick();
    await st().pickQuickExercise(ids.pushups);
    expect(st().mode).toBe('set');
    await st().completeReps(15);
    expect(st().mode).toBe('rest');
    expect(st().rest?.durationMs).toBe(90_000);
    now += 80_000;
    await st().nextSet();
    expect(st().steps).toHaveLength(2);
    expect(st().steps[1]).toMatchObject({ exerciseId: ids.pushups, setNumber: 2 });
    await st().completeReps(12);
    now += 40_000;
    await st().quickNextExercise();
    expect(st().mode).toBe('pick-exercise');
    expect(st().rest).toBeNull();

    await st().pickQuickExercise(ids.plank);
    expect(st().mode).toBe('set');
    expect(st().steps[2]).toMatchObject({ exerciseId: ids.plank, kind: 'time', setNumber: 1 });
    st().startHold();
    now += 3000 + 30_000;
    await st().stopHold();
    expect(st().mode).toBe('rest');
    now += 10_000;
    await st().finishQuick();
    expect(st().mode).toBe('summary');

    const sets = await setsInOrder(st().sessionId!);
    expect(sets.map((s) => [s.exercise_id, s.set_number, s.reps, s.duration_seconds, s.rest_taken_seconds, s.routine_exercise_id])).toEqual([
      [ids.pushups, 1, 15, null, 80, null],
      [ids.pushups, 2, 12, null, 40, null],
      [ids.plank, 1, null, 30, null, null],
    ]);
  });

  it('resumes a quick session sitting in pick-exercise after quickNextExercise', async () => {
    const first = createSessionStore(deps);
    await first.getState().startQuick();
    await first.getState().pickQuickExercise(ids.pushups);
    await first.getState().completeReps(10);
    await first.getState().quickNextExercise();

    const second = createSessionStore(makeDeps());
    expect(await second.getState().resume()).toBe(true);
    expect(second.getState()).toMatchObject({ mode: 'pick-exercise', quick: true, index: 1, loggedSetCount: 1 });
  });
});

describe('sessionStore — pause', () => {
  it('a pause freezes the rest countdown and adds to pausedMs', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    await store.getState().completeReps(10);
    now += 30_000;
    await store.getState().pause();
    expect(store.getState().pausedAt).toBe(now);
    now += 60_000;
    await store.getState().unpause();
    const s = store.getState();
    expect(s.pausedAt).toBeNull();
    expect(s.pausedMs).toBe(60_000);
    expect(restRemainingMs(s.rest!, now)).toBe(60_000);
  });

  it('a pause during the hold countdown resumes it from the same number', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(holdRoutine);
    store.getState().startHold();
    now += 1_000;
    await store.getState().pause();
    now += 10_000;
    await store.getState().unpause();
    expect(holdPhase(store.getState().hold!, now)).toEqual({ phase: 'countdown', secondsLeft: 2 });
  });

  it('workout actions are refused while paused', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    await store.getState().pause();
    await expect(store.getState().completeReps(10)).rejects.toBeInstanceOf(ValidationError);
    await expect(store.getState().pause()).rejects.toBeInstanceOf(ValidationError);
  });

  it('unpause without a pause is refused', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    await expect(store.getState().unpause()).rejects.toBeInstanceOf(ValidationError);
  });

  it('save stores the paused total as paused_seconds', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    await store.getState().completeReps(10);
    await store.getState().pause();
    now += 120_000;
    store.getState().requestEnd();
    await store.getState().confirmEnd();
    await store.getState().save();
    expect((await deps.sessions.list())[0].paused_seconds).toBe(120);
  });

  it('a relaunch while paused comes back paused and counts the whole gap as paused', async () => {
    const first = createSessionStore(deps);
    await first.getState().startRoutine(mainRoutine);
    await first.getState().pause();
    now += 300_000;
    const second = createSessionStore(makeDeps());
    expect(await second.getState().resume()).toBe(true);
    expect(second.getState().pausedAt).toBe(T0);
    await second.getState().unpause();
    expect(second.getState().pausedMs).toBe(300_000);
  });

  it('End while paused closes the pause first, then asks to confirm', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    await store.getState().pause();
    now += 40_000;
    store.getState().requestEnd();
    expect(store.getState()).toMatchObject({ mode: 'confirm-end', prevMode: 'set', pausedAt: null, pausedMs: 40_000 });
  });
});

describe('sessionStore — rest ends by itself', () => {
  async function holdRest(store: ReturnType<typeof createSessionStore>) {
    await store.getState().startRoutine(holdRoutine);
    store.getState().startHold();
    now += 23_000; // 3 s countdown + 20 s hold
    await store.getState().stopHold();
    expect(store.getState().mode).toBe('rest');
  }

  it('finishRest at the end of rest opens the next set and records the rest taken', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    await store.getState().completeReps(10);
    now += 90_000;
    await store.getState().finishRest();
    expect(store.getState()).toMatchObject({ mode: 'set', rest: null, index: 1 });
    const [set] = await lastSets(store.getState().sessionId!);
    expect(set.rest_taken_seconds).toBe(90);
  });

  it('finishRest before the rest is over does nothing', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    await store.getState().completeReps(10);
    now += 89_000;
    await store.getState().finishRest();
    expect(store.getState().mode).toBe('rest');
  });

  it('a timed next set goes straight into its countdown, starting now', async () => {
    const store = createSessionStore(deps);
    await holdRest(store);
    now += 60_000;
    await store.getState().finishRest();
    expect(store.getState().mode).toBe('hold');
    expect(store.getState().hold).toEqual({ startedAt: now, countdownMs: 3_000 });
  });

  it('a countdown is never backdated when the rest ended long ago (phone locked)', async () => {
    const store = createSessionStore(deps);
    await holdRest(store);
    now += 600_000;
    await store.getState().finishRest();
    expect(holdPhase(store.getState().hold!, now)).toEqual({ phase: 'countdown', secondsLeft: 3 });
  });

  it('finishRest does nothing in a quick workout', async () => {
    const store = createSessionStore(deps);
    await store.getState().startQuick();
    await store.getState().pickQuickExercise(ids.pushups);
    await store.getState().completeReps(10);
    now += 600_000;
    await store.getState().finishRest();
    expect(store.getState().mode).toBe('rest');
  });

  it('finishRest is refused while paused', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    await store.getState().completeReps(10);
    await store.getState().pause();
    now += 600_000;
    await expect(store.getState().finishRest()).rejects.toBeInstanceOf(ValidationError);
  });
});

describe('sessionStore — skip set', () => {
  it('skipSet logs nothing and opens the next set with no rest', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    await store.getState().skipSet();
    expect(store.getState()).toMatchObject({ mode: 'set', index: 1, rest: null, loggedSetCount: 0 });
    expect(await lastSets(store.getState().sessionId!)).toHaveLength(0);
  });

  // Main: P1(90) P2(90) D1(0) S1(60) D2(0) S2 — S1 closes the superset round and carries the rest.
  async function toFirstSquat() {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    await store.getState().completeReps(10);
    await store.getState().nextSet();
    await store.getState().completeReps(10);
    await store.getState().nextSet();
    await store.getState().completeReps(8); // D1, no rest → S1
    return store;
  }

  it('skipping the last move of a superset round still gives the round rest', async () => {
    const store = await toFirstSquat();
    now += 5_000;
    await store.getState().skipSet();
    expect(store.getState()).toMatchObject({
      mode: 'rest', index: 4, rest: { startedAt: now, durationMs: 60_000 }, loggedSetCount: 3,
    });
  });

  it('the rest after a skipped round-ender is recorded on the partner set that was done', async () => {
    const store = await toFirstSquat();
    const dipsSetId = store.getState().lastSetId;
    await store.getState().skipSet();
    now += 70_000;
    await store.getState().nextSet();
    const dips = (await lastSets(store.getState().sessionId!)).find((x) => x.id === dipsSetId)!;
    expect(dips.rest_taken_seconds).toBe(70);
  });

  it('skipping the whole superset round skips the rest too', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    await store.getState().completeReps(10);
    await store.getState().nextSet();
    await store.getState().completeReps(10);
    await store.getState().nextSet();
    await store.getState().skipSet(); // D1
    await store.getState().skipSet(); // S1
    expect(store.getState()).toMatchObject({ mode: 'set', index: 4, rest: null });
  });

  it('skipping the last set ends the workout', async () => {
    const r = await deps.routines.create('Two');
    await deps.routines.addItem(r.id, { exercise_id: ids.pushups, target_sets: 2, target_reps: 10, target_seconds: null, rest_seconds: 0, superset_group: null });
    const store = createSessionStore(deps);
    await store.getState().startRoutine(r.id);
    await store.getState().completeReps(10);
    now += 30_000;
    await store.getState().skipSet();
    expect(store.getState()).toMatchObject({ mode: 'summary', endedAt: new Date(now).toISOString() });
  });

  it('skipping every set leaves nothing to save, so the empty session is discarded', async () => {
    const r = await deps.routines.create('One');
    await deps.routines.addItem(r.id, { exercise_id: ids.pushups, target_sets: 1, target_reps: 10, target_seconds: null, rest_seconds: 0, superset_group: null });
    const store = createSessionStore(deps);
    await store.getState().startRoutine(r.id);
    await store.getState().skipSet();
    await store.getState().save();
    expect(await deps.sessions.list()).toHaveLength(0);
  });

  it('skipSet is refused in a quick workout and during rest', async () => {
    const quick = createSessionStore(deps);
    await quick.getState().startQuick();
    await quick.getState().pickQuickExercise(ids.pushups);
    await expect(quick.getState().skipSet()).rejects.toBeInstanceOf(ValidationError);

    const routine = createSessionStore(makeDeps());
    await routine.getState().startRoutine(mainRoutine);
    await routine.getState().completeReps(10);
    await expect(routine.getState().skipSet()).rejects.toBeInstanceOf(ValidationError);
  });
});

const rowKg = async (id: string) => (await db.routine_exercises.get(id))!.weight_kg;
const ownKg = async (id: string) => (await deps.exercises.get(id)).weight_kg;
const kgs = async (store: ReturnType<typeof createSessionStore>) =>
  (await setsInOrder(store.getState().sessionId!)).map((x) => x.weight_kg);
const target = { target_sets: 2, target_reps: 10, target_seconds: null, rest_seconds: 60, superset_group: null };
// The same exercise in a second routine.
async function other(exerciseId: string) {
  const r = await deps.routines.create('Other');
  return (await deps.routines.addItem(r.id, { ...target, exercise_id: exerciseId })).id;
}

describe('sessionStore — weight', () => {
  it("completeReps logs the exercise's weight_kg", async () => {
    await deps.exercises.update(ids.pushups, { weight_kg: 10 });
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    await store.getState().completeReps(8);
    const [set] = await lastSets(store.getState().sessionId!);
    expect(set.weight_kg).toBe(10);
  });

  it('unweighted exercise logs weight_kg null', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    await store.getState().completeReps(8);
    const [set] = await lastSets(store.getState().sessionId!);
    expect(set.weight_kg).toBeNull();
  });

  it('setWeight changes the routine row and the next set logs it', async () => {
    await deps.exercises.update(ids.pushups, { weight_kg: 10 });
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    await store.getState().setWeight(12.5);
    await store.getState().completeReps(8);
    const [set] = await lastSets(store.getState().sessionId!);
    expect(set.weight_kg).toBe(12.5);
    expect(await rowKg(items.push)).toBe(12.5);
  });

  it('setWeight during a hold is logged by stopHold', async () => {
    await deps.exercises.update(ids.plank, { weight_kg: 5 });
    const store = createSessionStore(deps);
    await store.getState().startRoutine(holdRoutine);
    store.getState().startHold();
    now += 3000 + 10_000;
    await store.getState().setWeight(10);
    await store.getState().stopHold();
    const [set] = await lastSets(store.getState().sessionId!);
    expect(set).toMatchObject({ duration_seconds: 10, weight_kg: 10 });
  });

  it('setWeight rejects negative and NaN, and is not allowed during rest', async () => {
    await deps.exercises.update(ids.pushups, { weight_kg: 10 });
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    await expect(store.getState().setWeight(-2.5)).rejects.toBeInstanceOf(ValidationError);
    await expect(store.getState().setWeight(Number.NaN)).rejects.toBeInstanceOf(ValidationError);
    await expect(store.getState().setWeight(1000.5)).rejects.toBeInstanceOf(ValidationError);
    await store.getState().completeReps(8);
    expect(store.getState().mode).toBe('rest');
    await expect(store.getState().setWeight(12.5)).rejects.toThrow(/setWeight/);
    expect(await rowKg(items.push)).toBe(10);
  });

  it('a set logged right after an un-awaited setWeight uses the new weight (fast taps)', async () => {
    await deps.exercises.update(ids.pushups, { weight_kg: 10 });
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    void store.getState().setWeight(12.5);
    void store.getState().setWeight(15);
    await store.getState().completeReps(8);
    const [set] = await lastSets(store.getState().sessionId!);
    expect(set.weight_kg).toBe(15);
    expect(await rowKg(items.push)).toBe(15);
  });

  it('logs weight_kg null when the exercise was deleted mid-workout', async () => {
    await deps.exercises.update(ids.pushups, { weight_kg: 10 });
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    await deps.exercises.remove(ids.pushups);
    await store.getState().completeReps(8);
    const [set] = await lastSets(store.getState().sessionId!);
    expect(set).toMatchObject({ reps: 8, weight_kg: null });
  });
});

describe('sessionStore — undo last set', () => {
  it('undo during rest deletes the set and returns to it', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    await store.getState().completeReps(8);
    await store.getState().undoLastSet();
    expect(store.getState()).toMatchObject({ mode: 'set', index: 0, rest: null, lastSetId: null, loggedSetCount: 0 });
    expect(store.getState().steps[0]).toMatchObject({ exerciseId: ids.pushups, setNumber: 1 });
    expect(await lastSets(store.getState().sessionId!)).toEqual([]);
    await store.getState().completeReps(10);
    expect(await lastSets(store.getState().sessionId!)).toMatchObject([{ reps: 10, set_number: 1 }]);
  });

  it('undo in quick mode returns to the same exercise', async () => {
    const store = createSessionStore(deps);
    await store.getState().startQuick();
    await store.getState().pickQuickExercise(ids.pushups);
    await store.getState().completeReps(15);
    await store.getState().nextSet();
    await store.getState().completeReps(12);
    await store.getState().undoLastSet();
    expect(store.getState()).toMatchObject({ mode: 'set', index: 1, loggedSetCount: 1 });
    expect(store.getState().steps).toHaveLength(2);
    expect(store.getState().steps[1]).toMatchObject({ exerciseId: ids.pushups, setNumber: 2 });
    expect(await lastSets(store.getState().sessionId!)).toMatchObject([{ reps: 15 }]);
  });

  it('undo after a per-side hold clears both sides', async () => {
    const side = await deps.exercises.create({ name: 'Side plank', kind: 'time', notes: '', has_photo: false, per_side: true });
    const r = await deps.routines.create('Sides');
    await deps.routines.addItem(r.id, { exercise_id: side.id, target_sets: 2, target_reps: null, target_seconds: 30, rest_seconds: 60, superset_group: null });
    const store = createSessionStore(deps);
    await store.getState().startRoutine(r.id);
    for (const secs of [25, 28]) {
      store.getState().startHold();
      now += 3000 + secs * 1000 + 400;
      await store.getState().stopHold();
    }
    expect(store.getState().mode).toBe('rest');
    await store.getState().undoLastSet();
    expect(store.getState()).toMatchObject({ mode: 'set', index: 0, leftSeconds: null, hold: null });
    expect(await lastSets(store.getState().sessionId!)).toEqual([]);
  });

  it('after a skipped superset partner there is nothing to undo', async () => {
    const store = createSessionStore(deps);
    const st = () => store.getState();
    await st().startRoutine(mainRoutine);
    await st().completeReps(10);
    await st().nextSet();
    await st().completeReps(10);
    await st().nextSet();
    await st().completeReps(8); // D1, rest 0 → straight to S1
    await st().skipSet(); // S1 skipped: the round's rest starts, but the last LOGGED set is D1, not S1
    expect(st().mode).toBe('rest');
    expect(canUndo(st())).toBe(false);
    await expect(st().undoLastSet()).rejects.toThrow(/undoLastSet/);
    expect(await lastSets(st().sessionId!)).toHaveLength(3);
  });

  it('canUndo is true in the rest right after a logged set', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    expect(canUndo(store.getState())).toBe(false);
    await store.getState().completeReps(8);
    expect(canUndo(store.getState())).toBe(true);
  });

  it('undo outside rest is refused', async () => {
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    await expect(store.getState().undoLastSet()).rejects.toThrow(/undoLastSet/);
  });

  it('undo after resume deletes the right set', async () => {
    const first = createSessionStore(deps);
    await first.getState().startRoutine(mainRoutine);
    await first.getState().completeReps(8);
    const second = createSessionStore(makeDeps());
    expect(await second.getState().resume()).toBe(true);
    await second.getState().undoLastSet();
    expect(second.getState()).toMatchObject({ mode: 'set', index: 0, loggedSetCount: 0 });
    expect(await lastSets(first.getState().sessionId!)).toEqual([]);
  });
});

describe('sessionStore — a weight per routine', () => {
  it('a weight change stays in this routine', async () => {
    await deps.exercises.update(ids.pushups, { weight_kg: 10 });
    const otherItem = await other(ids.pushups);
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    await store.getState().setWeight(12.5);
    expect([await rowKg(items.push), await rowKg(otherItem), await ownKg(ids.pushups)]).toEqual([12.5, 10, 10]);
  });

  it('a quick workout reads and writes the starting weight', async () => {
    await deps.exercises.update(ids.pushups, { weight_kg: 10 });
    const store = createSessionStore(deps);
    await store.getState().startQuick();
    await store.getState().pickQuickExercise(ids.pushups);
    await store.getState().loadWeight();
    expect(store.getState().weight!.kg).toBe(10);
    await store.getState().setWeight(15);
    await store.getState().completeReps(8);
    expect([await kgs(store), await ownKg(ids.pushups), await rowKg(items.push)]).toEqual([[15], 15, 10]);
  });

  it("a swapped-in move uses its own weight and leaves the routine's alone", async () => {
    await deps.exercises.update(ids.pushups, { weight_kg: 10 });
    await deps.exercises.update(ids.dips, { weight_kg: 30 });
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    await store.getState().loadWeight();
    await store.getState().swap(ids.dips, 'set');
    await store.getState().loadWeight();
    expect(store.getState().weight!.kg).toBe(30);
    await store.getState().setWeight(32.5);
    await store.getState().completeReps(8);
    expect([await kgs(store), await ownKg(ids.dips), await rowKg(items.push), await rowKg(items.dips)]).toEqual([[32.5], 32.5, 10, 30]);
  });

  it('saves the weight on screen even when a sync changes the row meanwhile', async () => {
    await deps.exercises.update(ids.pushups, { weight_kg: 10 });
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    await store.getState().loadWeight();
    await deps.routines.updateItem(items.push, { weight_kg: 70 });
    await store.getState().completeReps(8);
    expect(await kgs(store)).toEqual([10]);
    await store.getState().nextSet();
    await store.getState().loadWeight();
    expect(store.getState().weight!.kg).toBe(70);
  });

  it('saves the weight on screen when the row is deleted, then falls back to the starting weight', async () => {
    await deps.exercises.update(ids.pushups, { weight_kg: 80 });
    await deps.routines.updateItem(items.push, { weight_kg: 60 });
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    await store.getState().loadWeight();
    await deps.routines.removeItem(items.push);
    await store.getState().completeReps(8);
    now += 90_000;
    await store.getState().nextSet();
    await store.getState().completeReps(8);
    expect(await kgs(store)).toEqual([60, 80]);
  });

  it('a set done before the weight has loaded saves the routine weight', async () => {
    await deps.exercises.update(ids.pushups, { weight_kg: 80 });
    await deps.routines.updateItem(items.push, { weight_kg: 60 });
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    await store.getState().completeReps(8);
    expect(await kgs(store)).toEqual([60]);
  });

  it('a tap made while the weight is loading is not overwritten', async () => {
    await deps.exercises.update(ids.pushups, { weight_kg: 10 });
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    const loading = store.getState().loadWeight();
    const saving = store.getState().setWeight(12.5);
    await Promise.all([loading, saving]);
    expect(store.getState().weight!.kg).toBe(12.5);
  });

  it('stepping up from 0 saves the logged weight as the starting weight, not the first tap', async () => {
    await deps.exercises.update(ids.pushups, { weight_kg: 0 });
    const otherItem = await other(ids.pushups);
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    await store.getState().setWeight(2.5);
    await store.getState().setWeight(60);
    expect(await ownKg(ids.pushups)).toBe(0);
    await store.getState().completeReps(8);
    expect([await ownKg(ids.pushups), await rowKg(otherItem)]).toEqual([60, 0]);
  });

  it('a failure to save the starting weight never loses the set', async () => {
    await deps.exercises.update(ids.pushups, { weight_kg: 0 });
    vi.spyOn(deps.exercises, 'adoptStartingWeight').mockRejectedValue(new Error('disk full'));
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    await store.getState().setWeight(60);
    await store.getState().completeReps(8);
    expect([await kgs(store), store.getState().mode]).toEqual([[60], 'rest']);
  });

  it('a reopened app shows the changed weight', async () => {
    await deps.exercises.update(ids.pushups, { weight_kg: 10 });
    const store = createSessionStore(deps);
    await store.getState().startRoutine(mainRoutine);
    await store.getState().setWeight(12.5);
    const reopened = createSessionStore(makeDeps());
    await reopened.getState().resume();
    await reopened.getState().loadWeight();
    expect(reopened.getState().weight!.kg).toBe(12.5);
  });

  it('the same exercise twice in a superset alternates its weights', async () => {
    await deps.exercises.update(ids.pushups, { weight_kg: 80 });
    const r = await deps.routines.create('Heavy and light');
    const heavy = await deps.routines.addItem(r.id, { ...target, exercise_id: ids.pushups });
    const light = await deps.routines.addItem(r.id, { ...target, exercise_id: ids.pushups, weight_kg: 50 });
    await deps.routines.groupSuperset([heavy.id, light.id], 2);
    const store = createSessionStore(deps);
    await store.getState().startRoutine(r.id);
    for (let i = 0; i < 4; i++) {
      now += 60_000;
      if (store.getState().mode === 'rest') await store.getState().nextSet();
      await store.getState().loadWeight();
      await store.getState().completeReps(8);
    }
    expect(await kgs(store)).toEqual([80, 50, 80, 50]);
  });
});
