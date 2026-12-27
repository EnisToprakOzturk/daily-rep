import { createStore } from 'zustand/vanilla';
import type { createSessionRepo, SetFields } from '../db/repos/sessionRepo';
import type { createRoutineRepo } from '../db/repos/routineRepo';
import type { createExerciseRepo } from '../db/repos/exerciseRepo';
import type { createHabitRepo } from '../db/repos/habitRepo';
import type { createMetaRepo, Settings } from '../db/repos/metaRepo';
import type { Exercise, ISO, Local, RoutineExercise } from '../db/types';
import { buildSteps, type SessionStep } from './sequencer';
import { DEFAULT_WEEKLY_GOAL } from './streaks';
import { extendRest as extendRestBy, holdPhase, restRemainingMs, type Clock, type Hold, type Rest } from './timer';
import { toLocalDate } from '../lib/dates';
import { EmptyRoutineError, MissingExerciseError, NotFoundError, SwapTargetRequiredError, ValidationError } from '../lib/errors';
import { logger } from '../lib/logger';
import { effectiveWeight, isValidKg, MAX_WEIGHT_KG } from '../lib/weight';

export type SessionRepo = ReturnType<typeof createSessionRepo>;
export type RoutineRepo = ReturnType<typeof createRoutineRepo>;
export type ExerciseRepo = ReturnType<typeof createExerciseRepo>;
export type HabitRepo = ReturnType<typeof createHabitRepo>;
export type MetaRepo = ReturnType<typeof createMetaRepo>;

export interface SessionDeps {
  sessions: SessionRepo;
  routines: RoutineRepo;
  exercises: ExerciseRepo;
  habits: HabitRepo;
  meta: MetaRepo;
  clock: Clock;
  // Lets the sync layer react to a finished workout without this store importing sync.
  onSaved?: () => void;
}

export type Mode = 'idle' | 'set' | 'hold' | 'rest' | 'confirm-end' | 'summary' | 'pick-exercise';
export type SwapScope = 'set' | 'exercise';
export interface SwapTarget { reps?: number; seconds?: number }

export interface SessionData {
  mode: Mode;
  sessionId: string | null;
  steps: SessionStep[];
  // Invariant: index === number of steps already performed, so steps[index] is always the
  // NEXT step to do (during rest too — the rest screen previews it, and swap targets it).
  index: number;
  rest: Rest | null;
  hold: Hold | null;
  lastSetId: string | null;
  // Step index of lastSetId's set. Undo is only safe while it is the step right before `index`:
  // a skip after it (superset partner) moves index on without logging anything.
  lastSetIndex: number | null;
  quick: boolean;
  prevMode: Mode | null;
  loggedSetCount: number;
  // When the workout actually ended (final set, End confirmed, or Finish). Save stamps this as ended_at
  // so time spent on the summary screen never counts as workout time.
  endedAt: ISO | null;
  // Wall-clock ms when the current pause began (null = running), and the total of finished pauses.
  pausedAt: number | null;
  pausedMs: number;
  // Seconds held on the LEFT side of a per-side timed set while the right side is still to do; null otherwise.
  leftSeconds: number | null;
  // The weight on screen and the step it belongs to; the set saves exactly this, whatever a sync changes meanwhile.
  // Not in ActiveSession: a reopened app reads it again. kg null = bodyweight.
  weight: { step: SessionStep; kg: number | null } | null;
}

// True in the rest that directly follows a logged set: the only time "Undo set" is offered.
export function canUndo(s: Pick<SessionData, 'mode' | 'lastSetId' | 'lastSetIndex' | 'index' | 'pausedAt'>): boolean {
  return s.mode === 'rest' && s.pausedAt === null && s.lastSetId !== null && s.lastSetIndex === s.index - 1;
}

export interface SessionActions {
  startRoutine(routineId: string): Promise<void>;
  startQuick(): Promise<void>;
  pickQuickExercise(exerciseId: string): Promise<void>;
  completeReps(reps: number): Promise<void>;
  // Reads the current step's weight for the screen. Does nothing when it is already there.
  loadWeight(): Promise<void>;
  // Writes straight to the routine row, so a mid-workout change carries to later sets and the next time this routine
  // is done. Quick workouts and swapped-in moves have no row: there it changes the exercise's own weight.
  setWeight(kg: number): Promise<void>;
  startHold(): void;
  stopHold(): Promise<void>;
  // The hold reached its target: records exactly targetSeconds (the timer may be checked late, e.g. on wake).
  finishHold(): Promise<void>;
  extendRest(): void;
  // Async only so callers can await the snapshot write; the state changes immediately.
  pause(): Promise<void>;
  unpause(): Promise<void>;
  nextSet(): Promise<void>;
  // Called when the rest countdown reaches 0: moves on without a tap (routine workouts only).
  finishRest(): Promise<void>;
  // Takes back the set just logged (only during the rest after it) and returns to that set.
  undoLastSet(): Promise<void>;
  // Drops the current planned set without logging it (routine workouts only).
  skipSet(): Promise<void>;
  swap(exerciseId: string, scope: SwapScope, target?: SwapTarget): Promise<void>;
  requestEnd(): void;
  cancelEnd(): void;
  confirmEnd(): Promise<void>;
  // Leaves without saving: the session and its sets are tombstoned and Workout is not ticked.
  discard(): Promise<void>;
  quickNextExercise(): Promise<void>;
  finishQuick(): Promise<void>;
  save(): Promise<void>;
  resume(): Promise<boolean>;
}

export type SessionState = SessionData & SessionActions;

// Shape written to meta 'active_session' so a killed app can pick the workout back up.
export interface ActiveSession {
  sessionId: string;
  steps: SessionStep[];
  index: number;
  quick: boolean;
  rest: Rest | null;
  mode: Mode;
  lastSetId: string | null;
  // Optional: snapshots written before this field existed lack it.
  lastSetIndex?: number | null;
  endedAt?: ISO | null;
  pausedAt?: number | null;
  pausedMs?: number;
  leftSeconds?: number | null;
}

export const DEFAULT_SETTINGS: Settings = { holdCountdown: 3, quickRestSeconds: 90, weeklyGoal: DEFAULT_WEEKLY_GOAL };

const IDLE: SessionData = {
  mode: 'idle', sessionId: null, steps: [], index: 0, rest: null, hold: null,
  lastSetId: null, lastSetIndex: null, quick: false, prevMode: null, loggedSetCount: 0, endedAt: null,
  pausedAt: null, pausedMs: 0, leftSeconds: null, weight: null,
};

const ACTIVE_MODES: readonly Mode[] = ['set', 'hold', 'rest', 'pick-exercise'];

export function createSessionStore(deps: SessionDeps) {
  const { sessions, routines, exercises, habits, meta, clock } = deps;
  let settings: Settings = DEFAULT_SETTINGS;
  // Serialises meta writes so a slower earlier write can never overwrite a newer snapshot.
  let writeChain: Promise<void> = Promise.resolve();
  // A double-tap on "Done" must not log the same set twice; async actions are mutually exclusive.
  let busy: string | null = null;
  // When End was tapped during a hold; the hold's length is judged at this moment so time spent
  // staring at the confirm dialog is not counted as holding.
  let endRequestedAt: number | null = null;

  const nowIso = () => new Date(clock()).toISOString();

  return createStore<SessionState>()((set, get) => {
    function requireMode(action: string, allowed: readonly Mode[]): void {
      const { mode, pausedAt } = get();
      if (!allowed.includes(mode)) {
        throw new ValidationError(`${action}() is not allowed in mode '${mode}' (allowed: ${allowed.join(', ')})`);
      }
      if (pausedAt !== null) throw new ValidationError(`${action}() is not allowed while paused (mode '${mode}')`);
    }

    // Shifting the timers' start times by the pause keeps every timer derived from the wall clock while
    // making the paused stretch invisible to them.
    function closePause(): void {
      const { pausedAt, rest, hold, pausedMs } = get();
      if (pausedAt === null) return;
      const len = Math.max(0, clock() - pausedAt);
      set({
        pausedAt: null,
        pausedMs: pausedMs + len,
        rest: rest ? { ...rest, startedAt: rest.startedAt + len } : null,
        hold: hold ? { ...hold, startedAt: hold.startedAt + len } : null,
      });
      logger.debug('sessionStore.closePause', 'pause ended', { pausedForMs: len, totalPausedMs: pausedMs + len });
    }

    // Sync actions must not interleave with an in-flight write, or that write's final set() would clobber them.
    function requireIdle(action: string): void {
      if (busy) throw new ValidationError(`${action}() called while ${busy}() is still running (mode '${get().mode}')`);
    }

    // An async action that lands while the end dialog is open (requestEnd tapped mid-write) must not
    // dismiss it: the computed mode becomes the mode cancelEnd returns to.
    function landMode(mode: Mode, patch: Partial<SessionData> = {}): void {
      if (get().mode === 'confirm-end') set({ ...patch, prevMode: mode });
      else set({ ...patch, mode });
    }

    function requireQuick(action: string): void {
      if (!get().quick) throw new ValidationError(`${action}() is only allowed in a quick workout (mode '${get().mode}')`);
    }

    function currentStep(action: string): SessionStep {
      const { steps, index, mode } = get();
      const step = steps[index];
      if (!step) throw new ValidationError(`${action}() has no current step (mode '${mode}', index ${index})`);
      return step;
    }

    function persist(): Promise<void> {
      const s = get();
      if (!s.sessionId) return writeChain;
      const snapshot: ActiveSession = {
        sessionId: s.sessionId, steps: s.steps, index: s.index, quick: s.quick,
        rest: s.rest, mode: s.mode, lastSetId: s.lastSetId, lastSetIndex: s.lastSetIndex, endedAt: s.endedAt,
        pausedAt: s.pausedAt, pausedMs: s.pausedMs, leftSeconds: s.leftSeconds,
      };
      writeChain = writeChain
        .then(() => meta.set('active_session', snapshot))
        .catch((err) => logger.error('sessionStore.persist', err, { sessionId: s.sessionId }));
      return writeChain;
    }

    async function exclusive<T>(action: string, fn: () => Promise<T>): Promise<T> {
      if (busy) throw new ValidationError(`${action}() called while ${busy}() is still running (mode '${get().mode}')`);
      busy = action;
      try {
        return await fn();
      } catch (err) {
        logger.error(`sessionStore.${action}`, err, { mode: get().mode, sessionId: get().sessionId, index: get().index });
        throw err;
      } finally {
        busy = null;
      }
    }

    async function loadSettings(): Promise<void> {
      // Spread over defaults so settings saved by an older app version (missing keys) still work.
      settings = { ...DEFAULT_SETTINGS, ...(await meta.get<Partial<Settings>>('settings', {})) };
    }

    // Rest time is measured on the wall clock up to the moment the user moves on, so overtime counts.
    async function writeRestTaken(): Promise<void> {
      const { rest, lastSetId } = get();
      if (!rest || !lastSetId) return;
      const restTaken = Math.round((clock() - rest.startedAt) / 1000);
      await sessions.updateSet(lastSetId, { rest_taken_seconds: restTaken });
      logger.debug('sessionStore.writeRestTaken', 'rest ended', { lastSetId, restTaken });
    }

    // WHY: weight writes are chained so fast +/+ taps land in order, and reading waits for the chain so the next set
    // never starts from the previous weight.
    let weightWrites: Promise<void> = Promise.resolve();

    // The routine row that holds this step's weight. Null when the exercise's own weight counts: quick workouts,
    // swapped-in moves, and rows deleted meanwhile by another phone.
    async function weightRow(step: SessionStep): Promise<Local<RoutineExercise> | null> {
      if (step.routineExerciseId === null) return null;
      const row = await routines.findItem(step.routineExerciseId);
      return row && row.exercise_id === step.exerciseId ? row : null;
    }

    async function readWeight(step: SessionStep): Promise<number | null> {
      await weightWrites;
      try {
        return effectiveWeight(await exercises.get(step.exerciseId), await weightRow(step));
      } catch (err) {
        // An exercise deleted mid-workout must not lose the set; it just has no weight to record.
        if (err instanceof NotFoundError) return null;
        throw err;
      }
    }

    async function writeWeight(step: SessionStep, kg: number): Promise<void> {
      const row = await weightRow(step);
      if (row) await routines.updateItem(row.id, { weight_kg: kg });
      else await exercises.update(step.exerciseId, { weight_kg: kg });
    }

    // Here and not in setWeight: stepping from 0 up to 60 would otherwise save the first tap, 2.5.
    async function adoptStartingWeight(exerciseId: string, kg: number | null): Promise<void> {
      if (kg === null || kg <= 0) return;
      try {
        await weightWrites;
        await exercises.adoptStartingWeight(exerciseId, kg);
      } catch (err) {
        // The set is saved already; a missing starting weight only means typing it once more.
        logger.error('sessionStore.adoptStartingWeight', err, { exerciseId, kg });
      }
    }

    async function logSet(
      performed: { reps: number | null; duration_seconds: number | null; right_duration_seconds?: number | null },
      { ending = false }: { ending?: boolean } = {},
    ): Promise<void> {
      const { sessionId, steps, index, quick } = get();
      const step = steps[index];
      // Ending the session makes this the last set regardless of the plan, so no rest follows it.
      const isFinal = ending || (!quick && index === steps.length - 1);
      // Superset partners (rest 0) are back to back: record an explicit 0 rather than "unknown".
      const skipsRest = !quick && !isFinal && step.restAfterSeconds === 0;
      const shown = get().weight;
      const weightKg = shown?.step === step ? shown.kg : await readWeight(step);
      const completedAt = clock();
      const fields: SetFields = {
        session_id: sessionId!,
        exercise_id: step.exerciseId,
        routine_exercise_id: step.routineExerciseId,
        set_number: step.setNumber,
        target_reps: step.targetReps,
        target_seconds: step.targetSeconds,
        reps: performed.reps,
        duration_seconds: performed.duration_seconds,
        rest_taken_seconds: skipsRest ? 0 : null,
        completed_at: new Date(completedAt).toISOString(),
        weight_kg: weightKg,
        right_duration_seconds: performed.right_duration_seconds ?? null,
      };
      const row = await sessions.addSet(fields);
      await adoptStartingWeight(step.exerciseId, weightKg);

      let mode: Mode;
      let rest: Rest | null = null;
      if (isFinal) mode = 'summary';
      else if (skipsRest) mode = 'set';
      else {
        mode = 'rest';
        rest = { startedAt: completedAt, durationMs: step.restAfterSeconds * 1000 };
      }
      landMode(mode, {
        rest, hold: null, leftSeconds: null, lastSetId: row.id, lastSetIndex: index, index: index + 1, loggedSetCount: get().loggedSetCount + 1,
        endedAt: isFinal ? fields.completed_at : null,
      });
      logger.debug('sessionStore.logSet', 'set logged', { setId: row.id, index, mode, ...performed, weightKg });
      await persist();
    }

    // A hold with a target ends there by itself, so time past it was never held: a Stop or End tapped
    // on wake, before the hold screen's next tick could auto-end it, still saves just the target.
    function heldSeconds(elapsedMs: number): number {
      const target = get().steps[get().index].targetSeconds;
      const held = Math.floor(elapsedMs / 1000);
      return target === null ? held : Math.min(held, target);
    }

    // One finished hold. On the left side of a per-side timed set it only remembers the time and waits
    // for the owner to start the right side; otherwise it logs the set (with both sides when per side).
    // seconds null = no right side was held (the workout ended between the sides).
    async function recordHold(seconds: number | null, opts: { ending?: boolean } = {}): Promise<void> {
      const step = get().steps[get().index];
      const left = get().leftSeconds;
      if (seconds !== null && left === null && step.kind === 'time' && step.perSide && !opts.ending) {
        landMode('set', { hold: null, leftSeconds: seconds });
        logger.debug('sessionStore.recordHold', 'left side done, waiting for the right', { index: get().index, seconds });
        await persist();
        return;
      }
      if (left === null) await logSet({ reps: null, duration_seconds: seconds ?? 0 }, opts);
      else await logSet({ reps: null, duration_seconds: left, right_duration_seconds: seconds }, opts);
    }

    // True when steps[index] ends a superset round (it holds the rest) and at least one earlier move
    // of that round was actually logged. A fully skipped round did no work, so it earns no rest.
    async function roundNeedsRest(index: number): Promise<boolean> {
      const { steps, sessionId } = get();
      const step = steps[index];
      if (step.supersetGroup === null || step.restAfterSeconds === 0) return false;
      const partners = new Set<string>();
      for (let i = index - 1; i >= 0; i--) {
        const prev = steps[i];
        // Earlier moves of the same round sit right before it with rest 0.
        if (prev.supersetGroup !== step.supersetGroup || prev.setNumber !== step.setNumber || prev.restAfterSeconds !== 0) break;
        if (prev.routineExerciseId) partners.add(prev.routineExerciseId);
      }
      if (partners.size === 0) return false;
      const sets = await sessions.setsFor(sessionId!);
      return sets.some((s) => s.routine_exercise_id !== null && partners.has(s.routine_exercise_id) && s.set_number === step.setNumber);
    }

    async function begin(routineId: string | null, steps: SessionStep[], quick: boolean): Promise<void> {
      const session = await sessions.create(routineId, nowIso());
      set({ ...IDLE, sessionId: session.id, steps, quick, mode: quick ? 'pick-exercise' : 'set' });
      logger.debug('sessionStore.begin', 'session started', { sessionId: session.id, routineId, steps: steps.length });
      await persist();
    }

    return {
      ...IDLE,

      startRoutine: (routineId) => exclusive('startRoutine', async () => {
        requireMode('startRoutine', ['idle']);
        await loadSettings();
        const { items } = await routines.get(routineId);
        const exerciseIds = [...new Set(items.map((i) => i.exercise_id))];
        const exMap = new Map<string, Exercise>();
        for (const id of exerciseIds) {
          try {
            exMap.set(id, await exercises.get(id));
          } catch (err) {
            // Deleting an exercise from the library leaves routine items pointing at it; say so specifically.
            if (err instanceof NotFoundError) throw new MissingExerciseError(`Routine ${routineId} uses deleted exercise ${id}`);
            throw err;
          }
        }
        const steps = buildSteps(items, exMap);
        if (steps.length === 0) throw new EmptyRoutineError(`Routine ${routineId} has no exercises to perform`);
        await begin(routineId, steps, false);
      }),

      startQuick: () => exclusive('startQuick', async () => {
        requireMode('startQuick', ['idle']);
        await loadSettings();
        await begin(null, [], true);
      }),

      pickQuickExercise: (exerciseId) => exclusive('pickQuickExercise', async () => {
        requireMode('pickQuickExercise', ['pick-exercise']);
        requireQuick('pickQuickExercise');
        const ex = await exercises.get(exerciseId);
        const step: SessionStep = {
          routineExerciseId: null, exerciseId, kind: ex.kind, setNumber: 1,
          totalSets: 0, // unknown in a freestyle workout
          targetReps: null, targetSeconds: null,
          restAfterSeconds: settings.quickRestSeconds, supersetGroup: null, perSide: ex.per_side ?? false,
        };
        // Drop anything past index (an unlogged step abandoned via quickNextExercise from 'set').
        landMode('set', { steps: [...get().steps.slice(0, get().index), step] });
        logger.debug('sessionStore.pickQuickExercise', 'exercise picked', { exerciseId, index: get().index });
        await persist();
      }),

      completeReps: (reps) => exclusive('completeReps', async () => {
        requireMode('completeReps', ['set']);
        const step = currentStep('completeReps');
        if (step.kind !== 'reps') throw new ValidationError(`completeReps() called on a '${step.kind}' step (mode 'set')`);
        if (!Number.isInteger(reps) || reps < 0) throw new ValidationError(`completeReps(): reps must be a non-negative integer, got ${reps}`);
        await logSet({ reps, duration_seconds: null });
      }),

      loadWeight: async () => {
        const step = get().steps[get().index];
        if (!step || get().weight?.step === step) return;
        const kg = await readWeight(step);
        // Checked again: a tap on + or the next set may have come first, and they know better.
        if (get().steps[get().index] === step && get().weight?.step !== step) set({ weight: { step, kg } });
      },

      // Not exclusive(): it must work while a hold is running, and it touches only the weight.
      setWeight: async (kg) => {
        requireMode('setWeight', ['set', 'hold']);
        if (!isValidKg(kg)) throw new ValidationError(`setWeight(): kg must be between 0 and ${MAX_WEIGHT_KG}, got ${kg}`);
        const step = currentStep('setWeight');
        set({ weight: { step, kg } });
        const write = weightWrites.then(async () => {
          await writeWeight(step, kg);
          logger.debug('sessionStore.setWeight', 'weight changed', { exerciseId: step.exerciseId, item: step.routineExerciseId, kg });
        });
        // The chain swallows failures so one bad write can't block every later set; the caller still sees it.
        weightWrites = write.catch(() => {});
        await write;
      },

      startHold: () => {
        requireIdle('startHold');
        requireMode('startHold', ['set']);
        const step = currentStep('startHold');
        if (step.kind !== 'time') throw new ValidationError(`startHold() called on a '${step.kind}' step (mode 'set')`);
        set({ mode: 'hold', hold: { startedAt: clock(), countdownMs: settings.holdCountdown * 1000 } });
        logger.debug('sessionStore.startHold', 'hold started', { index: get().index, countdownMs: settings.holdCountdown * 1000 });
      },

      stopHold: () => exclusive('stopHold', async () => {
        requireMode('stopHold', ['hold']);
        const phase = holdPhase(get().hold!, clock());
        if (phase.phase === 'countdown') {
          // Stopping before the countdown ends means "not ready yet", not a 0-second hold.
          set({ mode: 'set', hold: null });
          logger.debug('sessionStore.stopHold', 'hold cancelled during countdown', { index: get().index });
          return;
        }
        await recordHold(heldSeconds(phase.elapsedMs));
      }),

      finishHold: () => exclusive('finishHold', async () => {
        requireMode('finishHold', ['hold']);
        if (get().pausedAt !== null) throw new ValidationError('finishHold() called while paused; a paused hold never ends by itself');
        const step = currentStep('finishHold');
        if (step.targetSeconds === null) {
          throw new ValidationError('finishHold() needs a target, and this hold has none (quick workout)');
        }
        const phase = holdPhase(get().hold!, clock());
        if (phase.phase !== 'holding' || phase.elapsedMs < step.targetSeconds * 1000) {
          throw new ValidationError(`finishHold() called before the target of ${step.targetSeconds}s was reached`);
        }
        logger.debug('sessionStore.finishHold', 'target reached', { index: get().index, targetSeconds: step.targetSeconds, elapsedMs: phase.elapsedMs });
        await recordHold(step.targetSeconds);
      }),

      extendRest: () => {
        requireIdle('extendRest');
        requireMode('extendRest', ['rest']);
        set((s) => ({ rest: extendRestBy(s.rest!) }));
        void persist();
      },

      pause: async () => {
        requireIdle('pause');
        requireMode('pause', ACTIVE_MODES);
        set({ pausedAt: clock() });
        logger.debug('sessionStore.pause', 'workout paused', { mode: get().mode, index: get().index });
        await persist();
      },

      unpause: async () => {
        if (get().pausedAt === null) throw new ValidationError(`unpause() called while not paused (mode '${get().mode}')`);
        closePause();
        await persist();
      },

      nextSet: () => exclusive('nextSet', async () => {
        requireMode('nextSet', ['rest']);
        await writeRestTaken();
        if (get().quick) {
          const prev = get().steps[get().index - 1];
          set((s) => ({ steps: [...s.steps.slice(0, s.index), { ...prev, setNumber: prev.setNumber + 1 }] }));
        }
        landMode('set', { rest: null });
        logger.debug('sessionStore.nextSet', 'next set ready', { index: get().index });
        await persist();
      }),

      finishRest: () => exclusive('finishRest', async () => {
        requireMode('finishRest', ['rest']);
        // A quick rest ends in a choice (next set, next exercise, finish), so there is nothing to start.
        if (get().quick) return;
        const { rest } = get();
        if (rest && restRemainingMs(rest, clock()) > 0) return;
        await writeRestTaken();
        const step = currentStep('finishRest');
        if (step.kind === 'time') {
          // The countdown starts now, never at the rest's end: after a locked phone it must still be 3-2-1.
          landMode('hold', { rest: null, hold: { startedAt: clock(), countdownMs: settings.holdCountdown * 1000 } });
        } else {
          landMode('set', { rest: null });
        }
        logger.debug('sessionStore.finishRest', 'rest over, next set started', { index: get().index, kind: step.kind });
        await persist();
      }),

      undoLastSet: () => exclusive('undoLastSet', async () => {
        requireMode('undoLastSet', ['rest']);
        const { lastSetId, index, quick } = get();
        if (!lastSetId || !canUndo(get())) throw new ValidationError('undoLastSet(): the step before this rest was not logged, so there is no set to undo');
        await sessions.deleteSet(lastSetId);
        // Back to the logged step. A quick workout has no planned steps past it, so nothing else to keep.
        set((s) => ({ steps: quick ? s.steps.slice(0, index) : s.steps }));
        landMode('set', {
          index: index - 1, rest: null, hold: null, leftSeconds: null, lastSetId: null, lastSetIndex: null,
          loggedSetCount: Math.max(0, get().loggedSetCount - 1),
        });
        logger.debug('sessionStore.undoLastSet', 'last set undone', { setId: lastSetId, index: index - 1 });
        await persist();
      }),

      skipSet: () => exclusive('skipSet', async () => {
        requireMode('skipSet', ['set']);
        // A quick workout has no planned sets; "Next exercise" is its way to move on.
        if (get().quick) throw new ValidationError(`skipSet() is only allowed in a routine workout (mode '${get().mode}')`);
        const { index, steps } = get();
        const step = currentStep('skipSet');
        const next = index + 1;
        // Skipping between the sides drops the whole set, left time included.
        if (next >= steps.length) landMode('summary', { index: next, rest: null, hold: null, leftSeconds: null, endedAt: nowIso() });
        else if (await roundNeedsRest(index)) {
          // WHY: the last move of a superset round carries the whole round's rest; skipping it
          // must not rob the partner(s) that were just done of their break.
          landMode('rest', { index: next, hold: null, leftSeconds: null, rest: { startedAt: clock(), durationMs: step.restAfterSeconds * 1000 } });
        } else landMode('set', { index: next, rest: null, hold: null, leftSeconds: null });
        logger.debug('sessionStore.skipSet', 'set skipped', { skippedIndex: index, mode: get().mode });
        await persist();
      }),

      swap: (exerciseId, scope, target) => exclusive('swap', async () => {
        requireMode('swap', ['set', 'rest']);
        const { steps, index } = get();
        const current = currentStep('swap');
        const ex = await exercises.get(exerciseId);
        const matching = ex.kind === 'reps' ? target?.reps : target?.seconds;
        if (matching === undefined && ex.kind !== current.kind) {
          throw new SwapTargetRequiredError(
            `Swapping a '${current.kind}' step to '${ex.kind}' exercise ${ex.name} needs a ${ex.kind === 'reps' ? 'reps' : 'seconds'} target`,
          );
        }
        if (matching !== undefined && (!Number.isInteger(matching) || matching <= 0)) {
          throw new ValidationError(`swap(): target must be a positive integer, got ${matching}`);
        }
        const affected = (i: number): boolean =>
          i === index ||
          (scope === 'exercise' && i > index && current.routineExerciseId !== null && steps[i].routineExerciseId === current.routineExerciseId);
        const next = steps.map((step, i) => {
          if (!affected(i)) return step;
          const swapped: SessionStep = { ...step, exerciseId, kind: ex.kind, perSide: ex.per_side ?? false };
          if (matching !== undefined) {
            swapped.targetReps = ex.kind === 'reps' ? matching : null;
            swapped.targetSeconds = ex.kind === 'time' ? matching : null;
          }
          return swapped;
        });
        // A half-done per-side set belongs to the old exercise; the new one starts from its left side.
        set({ steps: next, leftSeconds: index === get().index ? null : get().leftSeconds });
        logger.debug('sessionStore.swap', 'exercise swapped', { exerciseId, scope, index, target });
        await persist();
      }),

      requestEnd: () => {
        // Deliberately not guarded by requireIdle: an End tap must never be lost. If a write is in
        // flight, landMode() routes its resulting mode into prevMode when it resolves.
        // Ending while paused counts the pause as paused, not as workout time.
        if (ACTIVE_MODES.includes(get().mode)) closePause();
        requireMode('requestEnd', ACTIVE_MODES);
        endRequestedAt = get().mode === 'hold' ? clock() : null;
        set((s) => ({ prevMode: s.mode, mode: 'confirm-end' }));
        logger.debug('sessionStore.requestEnd', 'awaiting end confirmation', { prevMode: get().prevMode });
      },

      cancelEnd: () => {
        requireIdle('cancelEnd');
        requireMode('cancelEnd', ['confirm-end']);
        // A cancelled end resumes a hold on the wall clock, so endRequestedAt is simply dropped.
        endRequestedAt = null;
        set((s) => ({ mode: s.prevMode!, prevMode: null }));
      },

      confirmEnd: () => exclusive('confirmEnd', async () => {
        requireMode('confirmEnd', ['confirm-end']);
        const { prevMode, hold } = get();
        const endAt = endRequestedAt;
        endRequestedAt = null;
        if (prevMode === 'hold' && hold && endAt !== null) {
          const phase = holdPhase(hold, endAt);
          // "End & save keeps everything logged so far": a hold in progress is real work. A hold
          // still in its countdown never started, so it is dropped like a cancelled hold.
          if (phase.phase === 'holding') {
            await recordHold(heldSeconds(phase.elapsedMs), { ending: true });
          } else if (get().leftSeconds !== null) {
            await recordHold(null, { ending: true });
          }
        } else if (get().leftSeconds !== null) {
          // Ended between the sides: the left side was real work, so the set is kept with no right time.
          await recordHold(null, { ending: true });
        }
        // A rest cut short by ending was never "taken", so the last set keeps rest_taken null.
        set({ mode: 'summary', prevMode: null, rest: null, hold: null, leftSeconds: null, endedAt: nowIso() });
        logger.debug('sessionStore.confirmEnd', 'session ended early', { sessionId: get().sessionId, index: get().index });
        await persist();
      }),

      quickNextExercise: () => exclusive('quickNextExercise', async () => {
        requireMode('quickNextExercise', ['set', 'rest']);
        requireQuick('quickNextExercise');
        if (get().mode === 'rest') await writeRestTaken();
        // From 'set' the current step was never performed, so it is discarded.
        landMode('pick-exercise', { rest: null, steps: get().steps.slice(0, get().index) });
        await persist();
      }),

      finishQuick: () => exclusive('finishQuick', async () => {
        requireMode('finishQuick', ['set', 'rest', 'pick-exercise']);
        requireQuick('finishQuick');
        set((s) => ({ mode: 'summary', rest: null, hold: null, steps: s.steps.slice(0, s.index), endedAt: nowIso() }));
        logger.debug('sessionStore.finishQuick', 'quick workout finished', { sessionId: get().sessionId });
        await persist();
      }),

      discard: () => exclusive('discard', async () => {
        requireMode('discard', ['confirm-end']);
        const sessionId = get().sessionId!;
        // Queued set writes must land first; one landing after the tombstone would leave a live orphan set.
        await writeChain;
        await sessions.discard(sessionId);
        await meta.set('active_session', null);
        set({ ...IDLE });
        endRequestedAt = null;
        logger.debug('sessionStore.discard', 'session discarded without saving', { sessionId });
      }),

      save: () => exclusive('save', async () => {
        requireMode('save', ['summary']);
        const sessionId = get().sessionId!;
        const liveSets = await sessions.setsFor(sessionId);
        const kept = liveSets.length > 0;
        if (kept) {
          const session = await sessions.end(sessionId, get().endedAt ?? nowIso(), Math.round(get().pausedMs / 1000));
          const habit = await habits.ensureWorkoutHabit();
          // The habit day is the day the workout started, even if it ran past midnight.
          await habits.setDone(habit.id, toLocalDate(session.started_at), true);
        } else {
          // An empty session is noise in the analytics, so it is tombstoned rather than kept.
          await sessions.discard(sessionId);
        }
        await writeChain;
        await meta.set('active_session', null);
        set({ ...IDLE });
        endRequestedAt = null;
        logger.debug('sessionStore.save', kept ? 'session saved' : 'empty session discarded', { sessionId, sets: liveSets.length });
        if (kept) deps.onSaved?.();
      }),

      resume: () => exclusive('resume', async () => {
        requireMode('resume', ['idle']);
        const saved = await meta.get<ActiveSession | null>('active_session', null);
        if (!saved) return false;
        const session = (await sessions.list()).find((s) => s.id === saved.sessionId);
        if (!session || session.ended_at !== null) {
          logger.debug('sessionStore.resume', 'discarding stale active_session', { sessionId: saved.sessionId });
          await meta.set('active_session', null);
          return false;
        }
        await loadSettings();
        const sets = await sessions.setsFor(saved.sessionId);
        const loggedSetCount = sets.length;
        // Holds are never resumed: their timing is meaningless after the app was killed mid-hold.
        let mode: Mode;
        if (saved.rest) mode = 'rest';
        else if (saved.mode === 'summary') mode = 'summary';
        else if (saved.quick && saved.index >= saved.steps.length) mode = 'pick-exercise';
        else mode = 'set';
        // An older snapshot has no endedAt; the last set is the best record of when the workout stopped.
        const endedAt = mode === 'summary' ? (saved.endedAt ?? sets[sets.length - 1]?.completed_at ?? nowIso()) : null;
        set({
          ...IDLE, mode, sessionId: saved.sessionId, steps: saved.steps, index: saved.index, quick: saved.quick,
          rest: saved.rest, lastSetId: saved.lastSetId ?? null, lastSetIndex: saved.lastSetIndex ?? null, loggedSetCount, endedAt,
          // Older snapshots predate pausing: not paused, nothing paused yet.
          pausedAt: mode === 'summary' ? null : (saved.pausedAt ?? null), pausedMs: saved.pausedMs ?? 0,
          // Older snapshots predate per-side sets.
          leftSeconds: mode === 'set' ? (saved.leftSeconds ?? null) : null,
        });
        logger.debug('sessionStore.resume', 'session resumed', { sessionId: saved.sessionId, mode, index: saved.index });
        return true;
      }),
    };
  });
}
