# Per-side Exercises, Auto-ending Holds and Louder Beeps Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mark exercises as per-side, run timed per-side sets as Left → tap → Right, end targeted holds automatically at the target, and make beeps audible over music.

**Architecture:** Two new nullable/defaulted columns (`exercises.per_side`, `set_logs.right_duration_seconds`) flow through Dexie, sync and the SQLite backend. The session store gains a `leftSeconds` stage between the two sides and a `finishHold()` action that the hold screen calls when the target is reached. Displays and export/import learn the second time.

**Tech Stack:** React 19 + TS + Dexie + zustand (frontend, Vitest); FastAPI + SQLAlchemy Core + Alembic + SQLite (backend, pytest).

**Spec:** `docs/superpowers/specs/2026-12-19-per-side-and-auto-end-holds-design.md`

## Global Constraints

- TDD: failing test first, run it, then implement. Frontend: `cd frontend; ./node_modules/.bin/vitest run <file>`; backend: `cd backend; uv run pytest -q`.
- Git: commit after each task under the user's identity, **no `Co-Authored-By` or attribution trailer, never push**.
- Logs `[DEBUG] <timestamp> <function>:` via `logger`; readable error messages; comments explain why.
- Defaults: `per_side = false`, `right_duration_seconds = null`. Backfills equal server defaults, so they need no sync.
- Copy: "per side" (target line "Target 5 reps per side"), side labels "Left side" / "Right side", per-side hold value "30s / 28s" (left / right).
- JSON format stays `"daily-rep/1"`; every new field is optional.
- Quick-workout holds (no target) never auto-end.
- `docs/backend-handoff.md`, `frontend/src/db/types.ts` and `backend/app/schemas.py` change together.

## Review Focus

1. **Pause during the right side, or between sides** → `leftSeconds` survives and pausing never triggers auto-end (Task 6 test `auto-end does not fire while paused`; Task 4 test `pause between sides keeps the left time`).
2. **App killed between sides** → resume lands on the right side with the left time kept (Task 4 test `resume restores leftSeconds`).
3. **Swap or Skip between sides** → the half-done set is dropped cleanly, not logged with a stale left time on another exercise (Task 4 tests `skip between sides skips the whole set`, `swap clears leftSeconds`).
4. **End & save between sides or during the right hold** → the left side's work is kept: logged with right = null, or with the partial right time (Task 4 test `end between sides logs left only`).
5. **Old synced rows without the new fields** (pulled from a server that predates them, or local rows before Dexie v5) → read as `per_side false` / `right null`, never a 422 (Task 1 test `fillDefaults adds per_side and right_duration_seconds`).

---

## File structure

```
backend/migrations/versions/0002_per_side.py      new columns
backend/app/{tables,schemas}.py                   column + model fields
frontend/src/db/{types,database}.ts               fields + Dexie v5 backfill
frontend/src/db/repos/exerciseRepo.ts             per_side optional on create
frontend/src/services/sync/syncService.ts         fillDefaults
frontend/src/screens/exercises/*                  checkbox + tag
frontend/src/services/sequencer.ts, sessionStore.ts   perSide on steps, side flow, finishHold
frontend/src/screens/session/{HoldView,format,SummaryView}.tsx, history/SessionDetail.tsx
frontend/src/services/beeper.ts                   louder tone, done(), audio session
frontend/src/services/export/{views,excel,claudeJson}.ts, services/import/{parse,plan}.ts
```

---

### Task 1: Frontend data fields

**Files:** Modify `frontend/src/db/types.ts`, `frontend/src/db/database.ts`, `frontend/src/db/repos/exerciseRepo.ts`, `frontend/src/services/sync/syncService.ts`; tests in `database.test.ts`, `exerciseRepo.test.ts`, `syncService.test.ts`.

**Interfaces:**
- Produces: `Exercise.per_side: boolean`; `SetLog.right_duration_seconds: number | null`; `NewExerciseFields` has `per_side?: boolean` (create defaults it to `false`); `SetFields` (sessionRepo) gains `right_duration_seconds`.

- [ ] **Step 1: Failing tests:** `v5 backfills per_side false and right_duration_seconds null` (open a v4 DB with rows lacking them, reopen as current → fields present, `_dirty` and `updated_at` unchanged); `create defaults per_side to false`; `fillDefaults adds per_side and right_duration_seconds` (a pulled exercise without `per_side` is stored with `false`; a pushed set_log lacking `right_duration_seconds` goes out with `null`).
- [ ] **Step 2: Run** → fail.
- [ ] **Step 3: Implement.** Dexie `version(5).stores({}).upgrade(...)` modelled on v4. `fillDefaults`: exercises `per_side ?? false`; set_logs `right_duration_seconds ?? null`; add `weight_kg ?? null` for both tables too (the deferred minor from 11-16, same function). Fix every TypeScript error the new required fields cause in tests and fixtures by adding the defaults.
- [ ] **Step 4: Run** `vitest run` + `tsc -b` → pass.
- [ ] **Step 5: Commit** `feat(data): per_side on exercises, right_duration_seconds on set logs`

---

### Task 2: Backend columns

**Files:** Create `backend/migrations/versions/0002_per_side.py`; Modify `backend/app/tables.py`, `backend/app/schemas.py`, `docs/backend-handoff.md`; Test `backend/tests/test_sync.py`, `test_schema.py`.

**Interfaces:** `exercises.per_side BOOLEAN NOT NULL DEFAULT 0`; `set_logs.right_duration_seconds INTEGER NULL`. `ExerciseRow.per_side: bool = False`, `SetLogRow.right_duration_seconds: int | None = None`. The defaults let a phone that hasn't updated yet still sync.

- [ ] **Step 1: Failing tests:** `test_migration_adds_per_side_columns` (inspect columns); `test_per_side_round_trips` (push `per_side: true` and `right_duration_seconds: 28` → pulled back identical); `test_old_client_without_new_fields_accepted` (push exercise/set_log without them → 200, pulled with `false` / `null`).
- [ ] **Step 2: Run** → fail.
- [ ] **Step 3: Implement** migration 0002 (`batch_alter_table` add_column, `server_default=sa.false()` for per_side) and the table/model fields. Handoff doc B1: add both columns in the same style as the weight_kg bullet.
- [ ] **Step 4: Run** `uv run pytest -q` → pass. **Step 5: Commit** `feat(backend): per_side and right_duration_seconds columns`

---

### Task 3: Exercise form and list

**Files:** Modify `frontend/src/screens/exercises/ExerciseForm.tsx`, `ExercisesScreen.tsx`, `ExercisesScreen.css`; Test `ExercisesScreen.test.tsx`.

- [ ] **Step 1: Failing tests:** `per side checkbox saves per_side` (check **Per side**, save → `exercises.get(id).per_side === true`; edit form shows it checked); `list shows a per side tag` (text `per side` next to a per-side exercise only).
- [ ] **Step 2: Run** → fail. **Step 3: Implement:** `<label><input type="checkbox"> Per side</label>` under the kind radios; tag `<span className="side-badge">per side</span>` beside `kind-badge`, same style.
- [ ] **Step 4: Run** → pass. **Step 5: Commit** `feat(exercises): Per side switch and tag`

---

### Task 4: Steps know sides; the Left → tap → Right flow

**Files:** Modify `frontend/src/services/sequencer.ts`, `frontend/src/services/sessionStore.ts`, `frontend/src/screens/session/format.ts`, `HoldView.tsx`; Tests `sequencer.test.ts`, `sessionStore.test.ts`, `format.test.ts`, `SessionScreen.test.tsx`.

**Interfaces:**
- Consumes: Task 1 fields.
- Produces: `SessionStep.perSide: boolean` (from the exercise in `buildSteps`, quick-pick step and swap); `SessionData.leftSeconds: number | null`; `ActiveSession.leftSeconds?: number | null`; internal `recordHold(seconds: number, opts?: { ending?: boolean }): Promise<void>`; `logSet` performed gains `right_duration_seconds: number | null`.

Rules:
- `recordHold(s)`: if `step.kind === 'time' && step.perSide && leftSeconds === null` → set `leftSeconds = s`, `mode 'set'`, `hold null`, persist, no set logged. Otherwise → `logSet({ reps: null, duration_seconds: leftSeconds ?? s, right_duration_seconds: leftSeconds === null ? null : s })` and clear `leftSeconds`.
- `stopHold` and `confirmEnd` (holding branch) call `recordHold`. `confirmEnd` with mode `set`/countdown and `leftSeconds !== null` logs left only (`right_duration_seconds: null`, `ending: true`).
- `skipSet` and `swap` clear `leftSeconds` (skip drops the whole set). Pause/unpause leave it alone. `persist`/`resume` carry it (missing in old snapshots → `null`).
- `targetText`: adds ` per side` when `step.perSide` ("5 reps per side", "30s per side").
- HoldView: when `step.perSide && step.kind === 'time'`, show `<p className="session-side">Left side</p>` / `Right side` (right when `leftSeconds !== null`).

- [ ] **Step 1: Failing tests:** `buildSteps carries perSide`; `per-side hold: stop on left waits on the right side` (mode `set`, `leftSeconds` = elapsed, no set logged); `per-side hold: stop on right logs both times` (`duration_seconds` left, `right_duration_seconds` right, then rest); `normal hold logs right_duration_seconds null`; `pause between sides keeps the left time`; `resume restores leftSeconds`; `skip between sides skips the whole set`; `swap clears leftSeconds`; `end between sides logs left only`; `targetText adds per side`; SessionScreen: `shows Left side then Right side`.
- [ ] **Step 2: Run** → fail. **Step 3: Implement.** **Step 4: Run** `vitest run` + `tsc -b` → pass.
- [ ] **Step 5: Commit** `feat(session): per-side holds run left, then right on a tap`

---

### Task 5: Louder beeps over music

**Files:** Modify `frontend/src/services/beeper.ts`; Test `beeper.test.ts`.

**Interfaces:**
- Produces: `Beeper { unlock(): void; beep(): void; done(): void }`; `createWebBeeper(host?: AudioHost, nav?: { audioSession?: { type: string } })`.
- `unlock()`: also sets `nav.audioSession.type = 'transient'` when `audioSession` exists (WHY comment: iOS 17+ lowers the music while the beep plays). Errors are logged and swallowed.
- `beep()`: `square` wave, 1500 Hz, 0.2 s, peak gain 0.35 (square is loud for its gain; 0.35 avoids clipping).
- `done()`: two notes, 1500 Hz then 2000 Hz, 0.15 s each, back to back, same wave and gain.

- [ ] **Step 1: Failing tests** with the existing fake AudioContext: `beep uses a 1500 Hz square tone for 0.2 s`; `done plays two rising notes`; `unlock sets audioSession transient when available`; `unlock works without audioSession`.
- [ ] **Step 2: Run** → fail. **Step 3: Implement.** **Step 4: Run** → pass.
- [ ] **Step 5: Commit** `feat(beeper): louder tone, done sound, duck music on iOS`

---

### Task 6: Auto-end at target

**Files:** Modify `frontend/src/services/sessionStore.ts`, `frontend/src/screens/session/HoldView.tsx`; Tests `sessionStore.test.ts`, `SessionScreen.test.tsx`.

**Interfaces:**
- Consumes: Task 4 `recordHold`; Task 5 `beeper.done()`.
- Produces: `SessionActions.finishHold(): Promise<void>`: requires mode `hold`, a holding phase, and `step.targetSeconds !== null`; records exactly `targetSeconds` via `recordHold`. Calling it while paused or before the target is reached throws `ValidationError`.
- `HoldTimer` calls `finishHold()` once when `pausedAt === null`, phase is `holding` and `elapsedMs >= targetSeconds * 1000`. Before calling, it plays `beeper.done()` only if `document.visibilityState === 'visible'`. No target (quick) → never.

- [ ] **Step 1: Failing tests:** `finishHold logs exactly the target` (clock 7 s past the target → `duration_seconds === targetSeconds`); `finishHold on a per-side left side waits for the right`; `finishHold rejects before target or while paused`; SessionScreen with a fake clock: `hold ends itself at the target and beeps done`; `auto-end does not fire while paused`; `no auto-end in a quick workout`; `locked phone: completes on wake without a beep` (visibility `hidden` → `done` not called, set logged with target).
- [ ] **Step 2: Run** → fail. **Step 3: Implement.** **Step 4: Run** → pass.
- [ ] **Step 5: Commit** `feat(session): holds end themselves at the target`

---

### Task 7: Show the right side everywhere

**Files:** Modify `frontend/src/screens/session/format.ts`, `SummaryView.tsx`, `frontend/src/screens/history/SessionDetail.tsx`; Tests `format.test.ts`, `SessionScreen.test.tsx` (summary), `SessionDetail` tests.

**Interfaces:**
- Produces: `holdValue(s: Pick<SetLog, 'duration_seconds' | 'right_duration_seconds'>): string` in `format.ts`: `"30s"` or `"30s / 28s"`. Used by `setsText`, SessionDetail `valueText`, and the summary.
- Summary hold totals: a set counts `duration_seconds + (right_duration_seconds ?? 0)` actual, and `target_seconds × 2` planned when `right_duration_seconds !== null`.

- [ ] **Step 1: Failing tests:** `holdValue shows both sides`; `setsText with per-side holds` ("30s / 28s · 30s / 30s"); `summary counts both sides`; `history detail shows both sides`.
- [ ] **Step 2: Run** → fail. **Step 3: Implement.** **Step 4: Run** → pass.
- [ ] **Step 5: Commit** `feat(session): show left / right hold times`

---

### Task 8: Export and import

**Files:** Modify `frontend/src/services/export/{views,excel,claudeJson}.ts`, `frontend/src/services/import/{parse,plan}.ts`; Tests alongside each.

**Interfaces:**
- `SetRow` gains `right_duration_seconds: number | null` and `per_side: boolean` (the exercise's current flag); Excel `Sets` headers gain both, in that order, after `duration_seconds` and at the end respectively.
- `ClaudeExport.exercises[].per_side: boolean`; history sets gain `right_seconds: number | null`. `CLAUDE_INSTRUCTIONS` adds: `Exercises with "per_side": true are done one side at a time; their reps or seconds mean EACH side. You may add "per_side": true to a NEW exercise.` and the example item shows `"per_side":false`.
- `ImportItem.per_side: boolean | null` (null = not given; `true`/`false` must be boolean, else error `per_side must be true or false`); `ITEM_KEYS` includes it. `planImport`'s `newExercises[]` gains `per_side: boolean` (true if any item for that name says true); `apply` creates new exercises with it. Existing exercises never change their flag.

- [ ] **Step 1: Failing tests:** views `carries right side and per_side on sets`; claudeJson `exports per_side and right_seconds`; parse `accepts per_side and rejects non-boolean`; plan `new exercise takes per_side; existing keeps its own`; roundtrip test still passes.
- [ ] **Step 2: Run** → fail. **Step 3: Implement.** **Step 4: Run** `vitest run`, `tsc -b`, `npm run build` → pass.
- [ ] **Step 5: Commit** `feat(export): per-side fields in Excel, Claude JSON and import`

---

### Task 9: Ship to the PC

- [ ] **Step 1:** `cd frontend; npm run build` (Caddy serves `dist/` directly).
- [ ] **Step 2:** `backend/scripts/stop.ps1` then `start.ps1`; `status.ps1` → health ok; the backend log shows migration 0002 applied; `PRAGMA table_info(exercises)` on `%LOCALAPPDATA%\daily-rep\data\daily-rep.sqlite3` lists `per_side`.
- [ ] **Step 3:** Owner's iPhone checklist: Per side switch and tag; a side plank does Left → tap → Right; a 20 s hold beeps and ends itself; beeps audible over music.
