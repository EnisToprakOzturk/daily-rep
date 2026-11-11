# Daily Rep Frontend Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the offline-first PWA for Daily Rep (workout sessions with rest and hold timers, daily habits and sleep, history, sync to the owner's FastAPI backend).

**Architecture:** React + TS screens call services and repositories through a DI context. Repositories wrap Dexie (IndexedDB). Every synced row carries `id`, `updated_at`, `deleted_at` plus a local `_dirty` flag. The session flow is a pure step sequencer plus a Zustand store built by a factory with injected repos and a clock. Sync pushes dirty rows and pulls server changes through `POST /api/sync`.

**Tech Stack:** Vite, React, TypeScript (strict), React Router, Dexie, Zustand, vite-plugin-pwa, Recharts, Vitest, @testing-library/react, @testing-library/user-event, fake-indexeddb, msw. Everything is MIT or Apache-2.0.

**Spec:** `docs/superpowers/specs/2026-11-11-daily-rep-frontend-design.md`
**Backend counterpart:** `docs/backend-handoff.md`

## Global Constraints
- $0 and open source only. No paid services or accounts.
- The target is an iOS 18.4+ Safari home-screen PWA on an iPhone 13, dark theme only.
- No sound or vibration. No streaks. No per-exercise progress or PR features.
- Routines are only edited manually. A session never changes a routine.
- Logging is exactly as performed, with targets copied into each `set_logs` row.
- All IDs are `crypto.randomUUID()`, except `habit_logs` and `daily_logs`, whose ids are UUIDv5 values derived from `(habit_id, date)` and `date` (`src/db/ids.ts`) so two offline devices writing the same row produce the same id. Timestamps are ISO UTC strings. `date` fields are local `YYYY-MM-DD`.
- Logging goes through `src/lib/logger.ts` only: `[DEBUG] <ISO timestamp> <fn>:` prefix, and errors include the stack.
- Errors are explicit, typed `Error` subclasses with meaningful messages, never generic `throw new Error('failed')`.
- Comments explain *why*, not *what*.
- Hold countdown defaults to 3s (allowed values: 3/5/10). Quick-workout default rest is 90s. Rest extension is +15s. Photos are resized to a max of 800px JPEG.

## Review Focus
1. **The app is killed mid-session** (iOS evicts a backgrounded PWA). Expectation: reopening offers Resume with every logged set intact. Tested in Task 6 (`resumes persisted session`).
2. **The phone locks during rest or a hold.** Expectation: on return the timer shows the true elapsed time, not a frozen value. Tested in Task 5 (`remaining uses wall clock`) and Task 7 (`re-requests wake lock on visibilitychange`).
3. **Sync fails halfway** (server down, 500, Wi-Fi lost). Expectation: no local row loses its `_dirty` flag and `last_synced_at` is unchanged. Tested in Task 15 (`keeps dirty rows when server errors`).
4. **The same row is edited on the phone after the last sync and also on the server.** Expectation: the newer `updated_at` wins, and an older server row never overwrites a newer dirty local row. Tested in Task 15 (`does not overwrite newer dirty local row`).
5. **Day boundary.** A habit ticked at 23:59 vs 00:01, and a session crossing midnight. Expectation: local date, with sessions counted on their `started_at` date. Tested in Task 3 (`todayLocal uses local timezone`) and Task 12 (`session crossing midnight counts on start date`).

---

## File Structure
```
frontend/
  index.html, vite.config.ts, tsconfig.json, package.json, Caddyfile (Task 16)
  src/
    main.tsx, App.tsx               app shell, router, tabs
    theme.css                       dark-theme CSS variables
    lib/logger.ts                   [DEBUG] logger
    lib/errors.ts                   typed errors
    lib/dates.ts                    todayLocal, toLocalDate
    lib/image.ts                    resizeImage
    db/types.ts                     shared contract types (== backend pydantic models)
    db/database.ts                  Dexie schema
    db/rows.ts                      newRow / touch / softDelete helpers
    db/repos/*.ts                   one repo per aggregate
    services/container.tsx          AppServices DI context
    services/sequencer.ts           buildSteps (pure)
    services/timer.ts               rest/hold time math (pure)
    services/sessionStore.ts        createSessionStore factory
    services/rotation.ts            nextRoutine (pure)
    services/history.ts             weekGrid / monthStats / yearStrips (pure)
    services/sync/apiClient.ts      fetch wrapper
    services/sync/syncService.ts    push/pull + photos
    hooks/useWakeLock.ts
    screens/today/, exercises/, routines/, session/, history/, settings/
  test/setup.ts, test/fixtures.ts, test/msw.ts
```

---

### Task 1: Scaffold, logger, errors

**Files:**
- Create: `frontend/` (via `npm create vite@latest frontend -- --template react-ts`), `frontend/src/lib/logger.ts`, `frontend/src/lib/errors.ts`, `frontend/test/setup.ts`, `.gitignore`
- Test: `frontend/src/lib/logger.test.ts`

**Interfaces:**
- Produces: `logger.debug(fn: string, msg: string, ctx?: Record<string, unknown>): void`, `logger.error(fn: string, err: unknown, ctx?): void`
- Produces: `class AppError extends Error { code: string }`, plus subclasses `NotFoundError`, `ValidationError`, `SyncError(status: number | null)`, `SwapTargetRequiredError`

- [ ] **Step 1:** `git init` at the repo root. `.gitignore` covers `node_modules`, `dist`, `.superpowers/`. Scaffold Vite into `frontend/`, then install the deps listed in the Tech Stack. Configure Vitest with `environment: 'jsdom'`, `setupFiles: ['test/setup.ts']`. The setup file imports `fake-indexeddb/auto` and `@testing-library/jest-dom/vitest`. Turn on `"strict": true`.
- [ ] **Step 2: Write the failing test**
```ts
it('prefixes debug lines with [DEBUG], ISO timestamp and function name', () => {
  const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
  logger.debug('saveSet', 'saved', { reps: 10 });
  expect(spy.mock.calls[0][0]).toMatch(/^\[DEBUG\] \d{4}-\d{2}-\d{2}T.*Z saveSet: saved$/);
  expect(spy.mock.calls[0][1]).toEqual({ reps: 10 });
});
it('logs errors with stack', () => {
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
  logger.error('sync', new SyncError('down', 500));
  expect(spy.mock.calls[0].join(' ')).toContain('SyncError');
  expect(spy.mock.calls[0].join(' ')).toMatch(/at /);
});
```
- [ ] **Step 3:** Run `npx vitest run src/lib` and confirm it FAILS (module not found).
- [ ] **Step 4:** Implement `logger.ts` and `errors.ts`.
- [ ] **Step 5:** Run `npx vitest run` and confirm it PASSES. `npm run build` succeeds.
- [ ] **Step 6:** Commit: `chore: scaffold frontend with logger and typed errors`

### Task 2: Contract types, Dexie schema, row helpers

**Files:**
- Create: `src/db/types.ts`, `src/db/database.ts`, `src/db/rows.ts`, `test/fixtures.ts`
- Test: `src/db/rows.test.ts`

**Interfaces:**
- Produces in `types.ts` (exact names, which the backend mirrors):
```ts
export type ISO = string; export type LocalDate = string;
export interface SyncMeta { id: string; updated_at: ISO; deleted_at: ISO | null }
export interface Exercise extends SyncMeta { name: string; kind: 'reps' | 'time'; notes: string; has_photo: boolean }
export interface Routine extends SyncMeta { name: string; position: number }
export interface RoutineExercise extends SyncMeta { routine_id: string; exercise_id: string; position: number; target_sets: number; target_reps: number | null; target_seconds: number | null; rest_seconds: number; superset_group: string | null }
export interface WorkoutSession extends SyncMeta { routine_id: string | null; started_at: ISO; ended_at: ISO | null }
export interface SetLog extends SyncMeta { session_id: string; exercise_id: string; routine_exercise_id: string | null; set_number: number; target_reps: number | null; target_seconds: number | null; reps: number | null; duration_seconds: number | null; rest_taken_seconds: number | null; completed_at: ISO }
export interface Habit extends SyncMeta { name: string; kind: 'check' | 'workout'; archived: boolean; position: number }
export interface HabitLog extends SyncMeta { habit_id: string; date: LocalDate; done: boolean }
export interface DailyLog extends SyncMeta { date: LocalDate; sleep_minutes: number | null; note: string }
export type TableName = 'exercises' | 'routines' | 'routine_exercises' | 'workout_sessions' | 'set_logs' | 'habits' | 'habit_logs' | 'daily_logs';
export type Local<T> = T & { _dirty: 0 | 1 };
```
- Produces in `database.ts`: `class DailyRepDB extends Dexie` with one table per `TableName` (primary key `id`, index `_dirty` plus the foreign keys and `date`), plus `photos: { exercise_id, blob: Blob, uploaded: 0 | 1 }` and `meta: { key: string, value: unknown }`. `createDb(name = 'daily-rep'): DailyRepDB`.
- Produces in `rows.ts`: `newRow<T>(fields: Omit<T, keyof SyncMeta>, now?: Date): Local<T>`, `touch<T>(row: Local<T>, patch: Partial<T>, now?: Date): Local<T>`, `softDelete<T>(row, now?): Local<T>`

- [ ] **Step 1: Write the failing tests:** `newRow` returns a UUID `id`, `updated_at === now.toISOString()`, `deleted_at === null`, `_dirty === 1`. `touch` changes `updated_at` and sets `_dirty = 1`. `softDelete` sets `deleted_at`.
- [ ] **Step 2:** Run and confirm FAIL.
- [ ] **Step 3:** Implement. Each test gets a fresh `createDb(\`test-${randomUUID()}\`)` from `test/fixtures.ts` (`makeTestDb()`), so tests never share state.
- [ ] **Step 4:** Run and confirm PASS.
- [ ] **Step 5:** Commit: `feat(db): contract types, Dexie schema, row helpers`

### Task 3: Repositories

**Files:**
- Create: `src/lib/dates.ts`, `src/db/repos/exerciseRepo.ts`, `routineRepo.ts`, `habitRepo.ts`, `dailyLogRepo.ts`, `sessionRepo.ts`, `metaRepo.ts`
- Test: one `*.test.ts` next to each

**Interfaces (each repo is created by `createXRepo(db: DailyRepDB)`. All list methods exclude soft-deleted rows):**
- `dates.ts`: `todayLocal(now?: Date): LocalDate`, `toLocalDate(iso: ISO): LocalDate`
- `exerciseRepo`: `list(search?: string)`, `get(id)` (throws `NotFoundError`), `create(fields)`, `update(id, patch)`, `remove(id)`, `setPhoto(id, blob)` (sets `has_photo = true` and `photos.uploaded = 0`), `removePhoto(id)`, `getPhoto(id): Promise<Blob | null>`
- `routineRepo`: `list()` (by position), `get(id): Promise<{ routine: Routine; items: RoutineExercise[] }>`, `create(name)`, `rename`, `remove`, `addItem(routineId, fields)`, `updateItem`, `removeItem`, `reorder(routineId, itemIds: string[])`, `groupSuperset(itemIds: string[], targetSets: number)`, `ungroup(groupId)`
- `habitRepo`: `list({ includeArchived })`, `create(name)`, `rename`, `archive`, `ensureWorkoutHabit()`, `setDone(habitId, date, done)`, `logsBetween(from, to): Promise<HabitLog[]>`
- `dailyLogRepo`: `get(date)`, `upsert(date, { sleep_minutes?, note? })`, `between(from, to)`
- `sessionRepo`: `create(routineId | null, startedAt)`, `end(id, endedAt)`, `discard(id)`, `addSet(fields)`, `updateSet(id, patch)`, `setsFor(sessionId)`, `list(from?, to?)`, `last(): Promise<WorkoutSession | null>`
- `metaRepo`: `get<T>(key, fallback: T)`, `set(key, value)`. Keys: `'last_synced_at'`, `'settings'` (`{ holdCountdown: 3|5|10; quickRestSeconds: number }`), `'active_session'`

- [ ] **Step 1: Write failing tests** pinning these behaviors:
  - `todayLocal uses local timezone`: with `TZ=Europe/Istanbul` and a `2026-11-11T21:30:00Z` date, the result is `'2026-11-12'`. Set `process.env.TZ` in the test file header.
  - `exerciseRepo.list('pu')` matches "Pull-ups" case-insensitively and skips soft-deleted rows.
  - `groupSuperset` sets the same `superset_group` and the same `target_sets` on all items, and throws `ValidationError('Superset exercises must be adjacent')` for non-adjacent items or fewer than 2.
  - `habitRepo.setDone(h, d, false)` then `true` leaves exactly one row for `(h, d)`, with `done === true`.
  - `ensureWorkoutHabit` is idempotent and creates a `kind: 'workout'` habit.
  - `dailyLogRepo.upsert` keeps one row per date.
  - Every write leaves `_dirty === 1`.
- [ ] **Step 2:** Run and confirm FAIL.
- [ ] **Step 3:** Implement the repos.
- [ ] **Step 4:** Run and confirm PASS.
- [ ] **Step 5:** Commit: `feat(db): repositories`

### Task 4: Step sequencer and routine rotation

**Files:**
- Create: `src/services/sequencer.ts`, `src/services/rotation.ts`
- Test: `sequencer.test.ts`, `rotation.test.ts`

**Interfaces:**
- Produces: `interface SessionStep { routineExerciseId: string | null; exerciseId: string; kind: 'reps' | 'time'; setNumber: number; totalSets: number; targetReps: number | null; targetSeconds: number | null; restAfterSeconds: number; supersetGroup: string | null }`
- Produces: `buildSteps(items: RoutineExercise[], exercises: Map<string, Exercise>): SessionStep[]`
- Produces: `nextRoutine(routines: Routine[], lastSessionRoutineId: string | null): Routine | null`

- [ ] **Step 1: Write the failing test.** Use the spec example: Dips 4×10 rest 90, then superset A (Pike 3×8, Pull-ups 3×6, rest 120 on Pull-ups), then L-sit 3×20s rest 60.
```ts
const s = buildSteps(items, exMap);
expect(s).toHaveLength(13);
expect(s.slice(0, 4).map(x => x.restAfterSeconds)).toEqual([90, 90, 90, 90]);
expect(s.slice(4, 10).map(x => [x.exerciseId, x.setNumber, x.restAfterSeconds]))
  .toEqual([[PIKE,1,0],[PULL,1,120],[PIKE,2,0],[PULL,2,120],[PIKE,3,0],[PULL,3,120]]);
expect(s.slice(10).map(x => x.restAfterSeconds)).toEqual([60, 60, 0]); // last step of session never rests
```
  Rotation tests: `nextRoutine([A,B,C], B.id)` returns C. `(…, C.id)` returns A. `(…, null)` returns A. A deleted or unknown id returns A. `[]` returns null.
- [ ] **Step 2:** Run and confirm FAIL.
- [ ] **Step 3:** Implement. Items are sorted by `position`. Consecutive items with the same `superset_group` form one block and are interleaved round by round. Inside a round `restAfter` is 0, except the last exercise of the round, which uses its own `rest_seconds`.
- [ ] **Step 4:** Run and confirm PASS.
- [ ] **Step 5:** Commit: `feat(session): step sequencer and routine rotation`

### Task 5: Timer math

**Files:** Create `src/services/timer.ts`, test `timer.test.ts`

**Interfaces:**
- Produces: `interface Rest { startedAt: number; durationMs: number }`. `restRemainingMs(r: Rest, now: number): number` (can go negative, which means overtime). `extendRest(r: Rest, ms: number): Rest`.
- Produces: `interface Hold { startedAt: number; countdownMs: number }`. `holdPhase(h: Hold, now: number): { phase: 'countdown'; secondsLeft: number } | { phase: 'holding'; elapsedMs: number }`.
- Produces: `type Clock = () => number` (defaults to `Date.now`)

- [ ] **Step 1: Write the failing tests:**
  - `remaining uses wall clock`: `restRemainingMs({startedAt: 0, durationMs: 90000}, 100000) === -10000`.
  - `extendRest` adds 15000.
  - `holdPhase` at 1200ms with a 3000ms countdown returns `{phase: 'countdown', secondsLeft: 2}` (ceil). At 4500ms it returns `{phase: 'holding', elapsedMs: 1500}`.
- [ ] **Step 2:** Run and confirm FAIL.
- [ ] **Step 3:** Implement. These are pure functions with no intervals; the UI re-renders on `requestAnimationFrame` or a 250ms tick.
- [ ] **Step 4:** Run and confirm PASS.
- [ ] **Step 5:** Commit: `feat(session): clock-based rest and hold timers`

### Task 6: Session store

**Files:** Create `src/services/sessionStore.ts`, test `sessionStore.test.ts`

**Interfaces:**
- Consumes: the repos (Task 3), `buildSteps`, timer, `Clock`
- Produces: `createSessionStore(deps: { sessions: SessionRepo; routines: RoutineRepo; exercises: ExerciseRepo; habits: HabitRepo; meta: MetaRepo; clock: Clock; onSaved?: () => void })` (`onSaved` lets Task 15 trigger sync without the store importing sync), which returns a Zustand store with:
```ts
type Mode = 'idle' | 'set' | 'hold' | 'rest' | 'confirm-end' | 'summary' | 'pick-exercise';
state: { mode; sessionId: string | null; steps: SessionStep[]; index: number; rest: Rest | null; hold: Hold | null; lastSetId: string | null; quick: boolean; prevMode: Mode | null }
actions: startRoutine(routineId): Promise<void>; startQuick(): Promise<void>; pickQuickExercise(exerciseId): void;
  completeReps(reps: number): Promise<void>; startHold(): void; stopHold(): Promise<void>;
  extendRest(): void; nextSet(): Promise<void>; /* ends rest, writes rest_taken_seconds onto lastSetId */
  swap(exerciseId: string, scope: 'set' | 'exercise', target?: { reps?: number; seconds?: number }): Promise<void>;
  requestEnd(): void; cancelEnd(): void; confirmEnd(): Promise<void>; save(): Promise<void>; resume(): Promise<boolean>
```
- Persistence: after every state change that writes a set, `meta.set('active_session', {sessionId, steps, index, quick})`. `save()` clears it.

- [ ] **Step 1: Write failing tests** (fake clock, real repos on a test db):
  - `completeReps(8)` on a 10-rep target writes a set with `reps: 8, target_reps: 10, routine_exercise_id`, then switches to `mode: 'rest'`.
  - `nextSet()` after 100s of fake time on a 90s rest writes `rest_taken_seconds: 100` onto the previous set.
  - A step with `restAfterSeconds: 0` (inside a superset) skips rest and writes `rest_taken_seconds: 0`. The final set of the session goes to `summary` and keeps `rest_taken_seconds: null`.
  - `startHold` then `stopHold` with 3s countdown + 14s logs `duration_seconds: 14`.
  - Swap: same kind with scope `'exercise'` changes `exerciseId` on all remaining steps of that routine exercise. Swapping reps → time with no target throws `SwapTargetRequiredError`. With `{seconds: 20}` it sets `kind: 'time', targetSeconds: 20`.
  - `requestEnd()` moves to `confirm-end` without ending anything. `cancelEnd()` restores the previous mode with the session untouched. `confirmEnd()` moves to `summary`.
  - `save()` with ≥1 set sets `ended_at` and ticks the workout habit for the `started_at` local date. `save()` with 0 sets soft-deletes the session and doesn't tick the habit.
  - `resumes persisted session`: create a store, log 2 sets, create a **new** store on the same db, then `resume()` returns true with `index === 2` and the same `sessionId`.
  - Quick mode: `startQuick` leads to `pick-exercise`. `pickQuickExercise` leads to `set` with `routineExerciseId: null`, targets null, and `restAfterSeconds = settings.quickRestSeconds`.
- [ ] **Step 2:** Run and confirm FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run and confirm PASS.
- [ ] **Step 5:** Commit: `feat(session): session store with persistence, swap, end confirmation`

### Task 7: App shell, DI, PWA, wake lock

**Files:**
- Create: `src/services/container.tsx`, `src/hooks/useWakeLock.ts`, `src/theme.css`, `src/App.tsx`, `public/icons/*`
- Modify: `vite.config.ts`, `src/main.tsx`
- Test: `useWakeLock.test.ts`, `App.test.tsx`

**Interfaces:**
- Produces: `interface AppServices { db; exercises; routines; habits; dailyLogs; sessions; meta; session: ReturnType<typeof createSessionStore>; sync: SyncService | null; clock: Clock }`, `ServicesProvider({ services, children })`, `useServices(): AppServices`, `createAppServices(db = createDb()): AppServices`
- Produces: `useWakeLock(active: boolean): { supported: boolean }`

- [ ] **Step 1: Write failing tests:**
  - `re-requests wake lock on visibilitychange`: mock `navigator.wakeLock.request`, render with `active=true`, fire `visibilitychange` with `visibilityState = 'visible'`, and expect 2 calls. With `active=false` the sentinel is released.
  - Unsupported API: `supported: false`, no throw, and a `logger.debug` call.
  - The `App` renders 4 tabs (Today, Routines, History, Exercises), and clicking History shows the history route.
- [ ] **Step 2:** Run and confirm FAIL.
- [ ] **Step 3:** Implement. Configure `vite-plugin-pwa` with `registerType: 'autoUpdate'`, `display: 'standalone'`, a dark `theme_color`, precaching of all build assets, and `navigateFallback: 'index.html'`. In `main.tsx`, call `navigator.storage.persist()` and log the result. Call `habits.ensureWorkoutHabit()` and `session.resume()` on boot. Session routes render without the tab bar.
- [ ] **Step 4:** Run and confirm PASS, `npm run build` succeeds, and `dist/sw.js` exists.
- [ ] **Step 5:** Commit: `feat(app): shell, DI container, PWA, wake lock`

### Task 8: Today screen

**Files:** Create `src/screens/today/TodayScreen.tsx`, `SleepNoteCard.tsx`, `HabitChecklist.tsx`, plus tests

**Interfaces:** Consumes `dailyLogs`, `habits`, `routines`, `sessions.last()`, `nextRoutine`, `session.startRoutine/startQuick`

- [ ] **Step 1: Write failing tests:**
  - Entering sleep as `7` h `30` m saves `sleep_minutes: 450`. The note saves on blur.
  - Tapping a habit toggles it.
  - The workout habit shows "(auto)" and its checkbox is disabled.
  - The Start button label is the `nextRoutine` name. Clicking it calls `startRoutine` and navigates to `/session`.
  - "Choose another routine" lists the routines. "Quick workout" calls `startQuick`.
  - With no routines, the Start button is replaced by "Create your first routine", which links to `/routines`.
- [ ] **Step 2:** Run and confirm FAIL.
- [ ] **Step 3:** Implement following mockup 1 (`.superpowers/brainstorm/*/content/layout.html`).
- [ ] **Step 4:** Run and confirm PASS.
- [ ] **Step 5:** Commit: `feat(today): daily card, habits, start workout`

### Task 9: Exercises screen and photos

**Files:** Create `src/lib/image.ts`, `src/screens/exercises/ExercisesScreen.tsx`, `ExerciseForm.tsx`, plus tests

**Interfaces:** Produces `resizeImage(file: Blob, maxPx = 800, quality = 0.8): Promise<Blob>` (canvas → `image/jpeg`). Throws `ValidationError('Unsupported image')` when decoding fails.

- [ ] **Step 1: Write failing tests:**
  - The list shows exercises with thumbnails, and search filters them.
  - The form creates an exercise with name, kind and notes. An empty name shows "Name is required" and doesn't save.
  - Choosing a file calls `resizeImage` (mocked in the screen test) and `exercises.setPhoto`.
  - "Remove photo" calls `removePhoto`.
  - `resizeImage` unit test with stubbed `createImageBitmap` and canvas: a 1600×1200 input becomes 800×600.
- [ ] **Step 2:** Run and confirm FAIL.
- [ ] **Step 3:** Implement. The file input uses `accept="image/*"`, without `capture`, so iOS offers both camera and library. Thumbnails come from `URL.createObjectURL`, revoked on unmount.
- [ ] **Step 4:** Run and confirm PASS.
- [ ] **Step 5:** Commit: `feat(exercises): library with photos`

### Task 10: Routines list and editor

**Files:** Create `src/screens/routines/RoutinesScreen.tsx`, `RoutineEditor.tsx`, `ItemRow.tsx`, plus tests

- [ ] **Step 1: Write failing tests:**
  - Create, rename and delete a routine (delete asks for confirmation).
  - Add an exercise from the library. The fields switch between reps and seconds by exercise kind.
  - Move up/down reorders.
  - Select 2 adjacent items, then "Group as superset", and they render inside one superset box labelled "Superset A" with a single sets field.
  - Selecting non-adjacent items disables the button.
  - "Ungroup" works.
- [ ] **Step 2:** Run and confirm FAIL.
- [ ] **Step 3:** Implement following mockup 5. Reordering uses up/down buttons (no drag library, per YAGNI).
- [ ] **Step 4:** Run and confirm PASS.
- [ ] **Step 5:** Commit: `feat(routines): editor with supersets`

### Task 11: Session screens

**Files:** Create `src/screens/session/SessionScreen.tsx` (switches on `mode`), `SetView.tsx`, `HoldView.tsx`, `RestView.tsx`, `EndDialog.tsx`, `SummaryView.tsx`, `SwapSheet.tsx`, `QuickPicker.tsx`, plus tests

- [ ] **Step 1: Write failing tests** (using a real store on a test db with a fake clock):
  - SetView shows the photo, "Set 2 of 4", "Target 10 reps · Rest 90s", and the counter is pre-filled at 10. Tapping − then "Done set" calls `completeReps(9)`. The bottom shows a text-only "Next" line with **no `img`**.
  - HoldView shows "3", "2", "1", then a counting-up timer. The progress bar gets an `over-target` class past the target. Stop calls `stopHold`.
  - RestView shows the countdown and a **large next-exercise photo** with name and "Set 3 of 4 · 10 reps". +15s extends. At ≤0 the root gets a `done` class (green). Tapping "Start next set" calls `nextSet`.
  - ✕ opens EndDialog with "End workout? 7 of 15 sets done". "Continue workout" closes it with the mode unchanged. Clicking the backdrop counts as Continue. "End & save" leads to the summary.
  - SummaryView shows duration, sets done and planned vs actual reps. Save calls `save()` and navigates to `/`.
  - SwapSheet: search, pick an exercise of a different kind, the target input appears, then confirm calls `swap(id, scope, {seconds})`.
  - `useWakeLock(true)` is active while `mode` is not idle or summary.
- [ ] **Step 2:** Run and confirm FAIL.
- [ ] **Step 3:** Implement following mockups 2, 3 and 4-v2.
- [ ] **Step 4:** Run and confirm PASS.
- [ ] **Step 5:** Commit: `feat(session): set, hold, rest, end-confirm, summary, swap screens`

### Task 12: History aggregations

**Files:** Create `src/services/history.ts`, test `history.test.ts`

**Interfaces:**
- `weekGrid(weekStart: LocalDate, habits: Habit[], logs: HabitLog[], daily: DailyLog[]): { habitRows: { habit: Habit; days: boolean[] }[]; sleepHours: (number | null)[] }` (Mon–Sun)
- `monthStats(month: 'YYYY-MM', habitId: string, logs, sessions: WorkoutSession[], daily): { doneDates: Set<LocalDate>; workouts: number; habitDays: number; daysElapsed: number; avgSleepMinutes: number | null }`
- `yearStrips(year: number, habits, logs, daily): { habitRows: { habit: Habit; weeks: number[] /* 0..7 done-days */ }[]; avgSleepByMonth: (number | null)[] }`

- [ ] **Step 1: Write failing tests:**
  - `weekGrid` places a log on the right weekday column, and missing days are false and null.
  - `monthStats` average sleep ignores nulls.
  - `session crossing midnight counts on start date`: a session starting `2026-11-11T23:30` local and ending at 00:20 counts in the Nov 11 week cell.
  - `yearStrips` puts 53 or 52 week buckets in the right order, and archived habits still appear when they have logs.
- [ ] **Step 2:** Run and confirm FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run and confirm PASS.
- [ ] **Step 5:** Commit: `feat(history): aggregations`

### Task 13: History screen

**Files:** Create `src/screens/history/HistoryScreen.tsx`, `WeekView.tsx`, `MonthView.tsx`, `YearView.tsx`, `SessionDetail.tsx`, plus tests

- [ ] **Step 1: Write failing tests:**
  - The segmented control switches between Week, Month and Year.
  - ‹ › moves the period.
  - Week lists that week's sessions, and tapping one opens SessionDetail with every set (swapped sets marked "swapped from Dips").
  - Month has a habit dropdown.
  - Year renders the sleep chart (Recharts `LineChart`, asserted by `role="img"` and an aria-label).
- [ ] **Step 2:** Run and confirm FAIL.
- [ ] **Step 3:** Implement following mockups 6a–6c.
- [ ] **Step 4:** Run and confirm PASS.
- [ ] **Step 5:** Commit: `feat(history): week/month/year views and session detail`

### Task 14: Settings and backup export

**Files:** Create `src/screens/settings/SettingsScreen.tsx`, `src/services/backup.ts`, plus tests

**Interfaces:** `exportBackup(db): Promise<Blob>`, which produces `{ exported_at, version: 1, tables: Record<TableName, unknown[]> }` JSON, including soft-deleted and dirty rows.

- [ ] **Step 1: Write failing tests:**
  - The countdown select only offers 3, 5 and 10 and saves to meta.
  - Quick rest seconds saves.
  - Habits: add, rename and archive. The workout habit can only be archived, not renamed.
  - "Export backup" calls `exportBackup` and triggers a download named `daily-rep-backup-YYYY-MM-DD.json`. On iOS this goes through `navigator.share({ files })` when available, otherwise an `<a download>`.
  - The sync section shows the last-synced time and a "Sync now" button (wired in Task 15).
- [ ] **Step 2:** Run and confirm FAIL.
- [ ] **Step 3:** Implement. The gear icon in the Today header links to `/settings`.
- [ ] **Step 4:** Run and confirm PASS.
- [ ] **Step 5:** Commit: `feat(settings): preferences, habit management, JSON backup`

### Task 15: Sync

**Files:** Create `src/services/sync/apiClient.ts`, `syncService.ts`, `test/msw.ts`, plus tests

**Interfaces:**
- `createApiClient(baseUrl = '/api', fetchFn = fetch)`, providing `sync(body: SyncRequest): Promise<SyncResponse>`, `putPhoto(id, blob)`, `getPhoto(id): Promise<Blob>`. Non-2xx responses throw `SyncError(detail, status)`. Network failure throws `SyncError('Server unreachable', null)`.
- `type SyncRequest = { last_synced_at: ISO | null; changes: Partial<Record<TableName, SyncMeta[]>> }`, `type SyncResponse = { server_time: ISO; changes: Partial<Record<TableName, SyncMeta[]>> }`. Rows are sent **without** `_dirty`.
- `createSyncService({ db, api, meta, clock })`, providing `syncNow(): Promise<{ pushed: number; pulled: number }>`, `isSyncing(): boolean`

- [ ] **Step 1: Write failing tests** (msw handlers):
  - Pushes only `_dirty = 1` rows from all 8 tables. After a 200, they become `_dirty = 0` and `last_synced_at = server_time`.
  - First sync sends `last_synced_at: null`, and pulled rows are inserted with `_dirty = 0`.
  - `keeps dirty rows when server errors`: on a 500 `{detail: 'db down'}` it throws `SyncError` with status 500, the rows stay dirty and `last_synced_at` is unchanged. Network error behaves the same.
  - `does not overwrite newer dirty local row`: a local dirty row with `updated_at` T2 and a server row with T1 keeps the local one. A server row with T3 replaces it.
  - Pulled soft-deleted rows are stored with `deleted_at`.
  - Photos: after the JSON sync, every `photos.uploaded = 0` is PUT and marked 1. Every exercise with `has_photo` and no local blob is fetched with GET. A photo failure is logged, doesn't fail the sync, and is retried next time.
  - A concurrent `syncNow()` while one is running returns the same promise.
- [ ] **Step 2:** Run and confirm FAIL.
- [ ] **Step 3:** Implement. Order: collect dirty rows → POST → in one Dexie transaction, mark the pushed rows clean (only if their `updated_at` is unchanged since collection) and apply pulled rows (last-writer-wins on `updated_at`) → set `last_synced_at` → photos. Wire triggers: app boot, after `save()` in the session store (injected callback), and the Settings "Sync now" button. Show a toast "Synced ✓" or "Offline, will sync later".
- [ ] **Step 4:** Run and confirm PASS.
- [ ] **Step 5:** Commit: `feat(sync): push/pull sync with photos`

### Task 16: Hosting on the home PC and device verification

**Files:** Create `frontend/Caddyfile`, `docs/hosting.md`

- [ ] **Step 1:** Write the `Caddyfile`: `<pc-name>.local { tls cert.pem key.pem; handle /api/* { reverse_proxy 127.0.0.1:8000 } handle { root * dist; try_files {path} /index.html; file_server } }`. `index.html` and `sw.js` get `Cache-Control: no-cache` so updates arrive.
- [ ] **Step 2:** Write `docs/hosting.md` with Windows commands:
  - `winget install` for Caddy and mkcert.
  - `mkcert -install`, then `mkcert <pc-name>.local`.
  - AirDrop or email `rootCA.pem` to the iPhone, install the profile, then enable it under Settings → General → About → Certificate Trust Settings.
  - Windows Firewall rule for port 443.
  - A warning that the hostname must never change.
- [ ] **Step 3: Device check.** `npm run build`, then `caddy run`. On the iPhone, open `https://<pc-name>.local` → Add to Home Screen, then confirm:
  - (a) The app opens in airplane mode.
  - (b) The screen stays on through a 2-minute rest.
  - (c) Locking the phone for 30s during rest and returning shows the correct time.
  - (d) Force-quitting mid-session and reopening offers Resume.
  - (e) After reconnecting to Wi-Fi, the rows appear in Postgres.
- [ ] **Step 4:** Commit: `docs: home hosting with Caddy and mkcert`
