# Workout tweaks and bad habits: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pause/resume, countdown beeps, auto-start after rest, a coming-up list, skip set, safer Swap placement, and a `'bad'` habit kind.

**Architecture:** Behaviour lives in the zustand session store (`frontend/src/services/sessionStore.ts`) and is tested there first; screens only call store actions. A `Beeper` service is injected through `AppServices`. Bad habits are a new `Habit['kind']` value threaded through repo, Settings, Today and History.

**Tech Stack:** React 19, TypeScript, zustand, Dexie, Vitest + Testing Library. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-15-workout-tweaks-and-bad-habits-design.md`

## Global Constraints

- Free/open source, no new dependencies. Sounds via Web Audio API, no audio files.
- Contract changes go into `docs/backend-handoff.md` and `frontend/src/db/types.ts` in the same commit.
- `workout_sessions.paused_seconds integer NOT NULL DEFAULT 0`; `habits.kind IN ('check','workout','activity','bad')`.
- Timers stay derived from wall-clock timestamps.
- Errors: `ValidationError` for disallowed actions; `logger.error/debug` with function name.
- Commits: plain messages, authored as the user, no co-author trailer, never push.
- Verify each task with `npm test` (from `frontend/`) and `npx tsc -b` at the end.

## Review Focus

1. App killed while paused → reopens paused; resume counts the whole gap as paused (Task 2 test).
2. Rest ends while the phone is locked → on return the next timed set's countdown starts at return time, not backdated (Task 3 test).
3. Pause during a hold's 3-2-1 countdown → countdown resumes from the same number (Task 2 test).
4. Skip on the last step with zero logged sets → summary, Save discards the empty session (Task 4 test).
5. Old `workout_sessions` rows without `paused_seconds` → sync push/pull and Dexie upgrade fill 0 (Task 1 tests).

---

### Task 1: `paused_seconds` column (contract, DB, sync, durations)

**Files:** Modify `src/db/types.ts`, `src/db/database.ts`, `src/db/repos/sessionRepo.ts`, `src/services/sync/syncService.ts`, `src/screens/history/format.ts`, `src/screens/history/SessionDetail.tsx`, `src/screens/history/WeekView.tsx`, `docs/backend-handoff.md`. Tests in matching `*.test.ts`.

**Interfaces — Produces:**
- `WorkoutSession.paused_seconds: number`
- `sessionRepo.create(...)` writes `paused_seconds: 0`; `sessionRepo.end(id, endedAt, pausedSeconds = 0)`
- `durationMinutes(startedAt, endedAt, pausedSeconds = 0)` subtracts paused time.

- [ ] Tests: `end()` stores `paused_seconds`; `durationMinutes('…10:00Z','…11:00Z', 600) === 50`; Dexie v3 upgrade fills `paused_seconds: 0` on an old row; sync `fromWire('workout_sessions', rowWithoutIt)` gains `paused_seconds: 0` and a pushed legacy row carries it.
- [ ] Run, see them fail.
- [ ] Implement: `this.version(3).stores({}).upgrade(...)` filling 0 on `workout_sessions`; in `fromWire` and push (`toWire`), fill missing `paused_seconds` with 0 for `workout_sessions`; pass `s.paused_seconds ?? 0` to `durationMinutes` in SessionDetail and WeekView. Handoff doc: add column to the table/pydantic notes and say length = `ended_at − started_at − paused_seconds`.
- [ ] Run `npm test`, all pass. Commit `feat(session): paused_seconds column for workout length without pauses`.

### Task 2: Pause / resume in the store and UI

**Files:** Modify `src/services/sessionStore.ts`, `src/screens/session/SessionHeader.tsx`, `src/screens/session/SessionScreen.tsx`, `src/screens/session/SummaryView.tsx`, `SessionScreen.css`. Create `src/screens/session/PausedOverlay.tsx`. Tests: `sessionStore.test.ts`, `SessionScreen.test.tsx`.

**Interfaces — Produces (store):**
- `SessionData.pausedAt: number | null`, `SessionData.pausedMs: number` (IDLE: `null`, `0`)
- `pause(): void` — allowed in `set|hold|rest|pick-exercise` and not already paused.
- `unpause(): void` — requires `pausedAt !== null`.
- `ActiveSession.pausedAt?: number | null`, `ActiveSession.pausedMs?: number`
- Every other action except `requestEnd`/`unpause` throws `ValidationError` while paused (helper `requireRunning(action)`).
- `requestEnd()` while paused calls the unpause logic first.
- `save()` calls `sessions.end(id, endedAt, Math.round(pausedMs / 1000))`.

- [ ] Tests (store):
  - pause at rest 30s in, wait 60s, unpause → `restRemainingMs` still 60 000 of a 90 s rest; `pausedMs === 60000`.
  - pause during hold countdown at 1 s in, wait 10 s, unpause → `holdPhase` shows `secondsLeft: 2`.
  - `completeReps` while paused rejects with `ValidationError`.
  - save after a 120 s pause → session row `paused_seconds === 120`.
  - persisted while paused, new store `resume()` → still paused (`pausedAt` restored); unpause 300 s later adds 300 000 to `pausedMs`.
  - `requestEnd` while paused → `pausedAt === null`, mode `confirm-end`, pause added to `pausedMs`.
- [ ] Tests (UI): header shows "Pause workout" button; tapping shows a dialog "Paused" with Resume and End workout; Resume hides it; Summary duration excludes the pause.
- [ ] Run, see them fail.
- [ ] Implement. `unpause` shifts `rest.startedAt` and `hold.startedAt` by `clock() - pausedAt`, then `persist()`. `pause`/`unpause` persist too. `PausedOverlay` shows elapsed pause (`formatClock`) using `useNow`, a primary Resume and a danger End workout (calls `requestEnd`). SessionScreen renders the overlay on top of `ActiveView` whenever `pausedAt !== null`. SummaryView subtracts `pausedMs`.
- [ ] Run `npm test`. Commit `feat(session): pause and resume a workout`.

### Task 3: Auto-advance when rest ends

**Files:** Modify `src/services/sessionStore.ts`, `src/screens/session/RestView.tsx`. Tests: `sessionStore.test.ts`, `SessionScreen.test.tsx`.

**Interfaces — Produces:** `finishRest(): Promise<void>` — routine only (not quick), mode `rest`, not paused, and only when `restRemainingMs(rest, clock()) <= 0` (else no-op). Runs `nextSet` logic; if the new step is `kind: 'time'`, lands in `hold` with `hold = { startedAt: clock(), countdownMs: settings.holdCountdown * 1000 }`.

- [ ] Tests: in a routine, at rest end `finishRest()` → mode `set`, rest `rest_taken_seconds === 90`; called early → still `rest`; hold routine at rest end → mode `hold`, `hold.startedAt === now`; quick workout → no-op; rest 60 s, clock jumps to +600 s → hold starts at +600 s.
- [ ] UI tests: routine rest screen no longer shows "Start next set" or "+0:…"; when clock passes the end and a tick happens, the set view appears.
- [ ] Run, fail. Implement: RestView `useEffect` on `remaining <= 0 && !quick && !paused` calls `run('finishRest', …)` once (guard against repeat via store's `busy`). Remove the overtime display and button for routine; quick keeps overtime.
- [ ] Run `npm test`. Commit `feat(session): start the next set when rest ends`.

### Task 4: Skip set + Swap placement + swap sheet Back

**Files:** Modify `src/services/sessionStore.ts`, `SetView.tsx`, `HoldView.tsx`, `SwapSheet.tsx`, `SessionScreen.css`. Tests as above.

**Interfaces — Produces:** `skipSet(): Promise<void>` — routine only, mode `set`, not paused. No set logged. `index + 1`; if that passes the last step → mode `summary`, `endedAt = nowIso()`; else mode `set`, `rest: null`.

- [ ] Store tests: skip on P1 → mode `set`, index 1, no sets logged; skip on last step → `summary`; skip on last with nothing logged then `save()` → session tombstoned; quick → `ValidationError`; skip in `rest` → `ValidationError`.
- [ ] UI tests: SetView has a "Skip set" button and "Swap exercise" in a row *above* the rep counter (assert DOM order: Swap before "Decrease reps", Done set last); HoldView (not running) same row; swap sheet has a "Back" button at the top that closes it.
- [ ] Run, fail. Implement; a `.session-tools` row (two small outlined buttons, space-between). Hide Skip in quick.
- [ ] Run `npm test`. Commit `feat(session): skip set, move Swap away from Done set`.

### Task 5: Coming-up list on rest

**Files:** Create `src/screens/session/ComingUp.tsx`; add `groupRemaining(steps: SessionStep[]): RemainingGroup[]` to `src/screens/session/format.ts`; modify `RestView.tsx`. Tests: `format.test.ts` (create if absent), `SessionScreen.test.tsx`.

**Interfaces — Produces:** `interface RemainingGroup { exerciseId: string; kind: 'reps'|'time'; fromSet: number; toSet: number; totalSets: number; target: number | null }` — consecutive steps with the same `exerciseId` merge.

- [ ] Tests: `groupRemaining` merges `P2,P3` into one group `fromSet 2 toSet 3`, keeps superset interleave `D1,S1,D2` as three groups. UI: rest screen shows "Show remaining (N sets)" where N = steps after the upcoming one; tap reveals rows like `Pike push-ups · sets 1–3 of 3 · 8 reps`; tap again hides. Hidden when nothing remains or quick.
- [ ] Run, fail; implement; pass. Commit `feat(session): coming-up list on the rest screen`.

### Task 6: Countdown beeps

**Files:** Create `src/services/beeper.ts`, `src/screens/session/useCountdownBeeps.ts`; modify `src/services/container.tsx`, `RestView.tsx`, `HoldView.tsx` (HoldTimer), `SessionScreen.tsx` (unlock on pointerdown). Tests: `beeper.test.ts`, `SessionScreen.test.tsx`.

**Interfaces — Produces:**
- `interface Beeper { unlock(): void; beep(): void }`; `createWebBeeper(): Beeper` (lazy `AudioContext`, 880 Hz sine, 120 ms, gain ramp; `navigator.vibrate?.(100)`; all errors caught + `logger.error('beeper.beep', …)`); `silentBeeper` no-op.
- `AppServices.beeper: Beeper`; `createAppServices(..., options.beeper?)` defaults to `createWebBeeper()`; tests pass a fake.
- `useCountdownBeeps(secondsLeft: number | null, active: boolean)` — beeps when `secondsLeft` becomes 3, 2 or 1, once per value per countdown (track last beeped value in a ref; reset when `secondsLeft > 3`).

- [ ] Tests: `createWebBeeper` with no `AudioContext` on window doesn't throw; UI with a fake beeper: rest at 4 s left → 0 beeps; ticks to 3, 2, 1 → 3 beeps; re-render at same second → still 3; paused → no beeps; hold countdown 3-2-1 → 3 beeps.
- [ ] Run, fail; implement; pass. Commit `feat(session): beep for the last 3 seconds of countdowns`.

### Task 7: Bad habit kind

**Files:** Modify `src/db/types.ts`, `src/db/repos/habitRepo.ts`, `src/screens/settings/SettingsScreen.tsx` (+css), `src/screens/today/HabitChecklist.tsx` (+css), `src/screens/history/WeekView.tsx`, `MonthView.tsx`, `YearView.tsx`, `HistoryScreen.css`, `docs/backend-handoff.md`. Tests: `habitRepo.test.ts`, `SettingsScreen.test.tsx`, `TodayScreen.test.tsx`, `HistoryScreen.test.tsx`.

**Interfaces — Produces:**
- `Habit['kind']` adds `'bad'`.
- `habitRepo.create(name: string, kind: 'check' | 'bad' = 'check')`
- `habitRepo.lastDoneOnOrBefore(habitId: string, date: LocalDate): Promise<LocalDate | null>`
- `lastSeenText(last: LocalDate | null, today: LocalDate): string` in `src/lib/dates.ts` → `'never' | 'today' | 'yesterday' | 'N days ago'` (prefixed `last: ` by the UI).

- [ ] Tests: `create('Smoking','bad')` has kind bad; `lastDoneOnOrBefore` ignores later dates, undone and tombstoned logs; `lastSeenText` cases; Settings: ticking "Bad habit" then Add creates a bad habit, list shows a "bad" tag; Today: bad habits render under a "Bad habits" heading, not under "Habits", with "last: 2 days ago"; ticking saves `done: true` and doesn't touch Workout; History week cell for a bad habit has class `bad`; month calendar day class `bad`.
- [ ] Run, fail. Implement; colour classes use `var(--warn)` (`.week-cell.done.bad`, `.cal-day.done.bad`, `.habit-row.bad span`); YearView strip uses red rgba for bad habits. Handoff doc: CHECK list gains `'bad'`.
- [ ] Run `npm test`, `npx tsc -b`, `npm run lint`. Commit `feat(habits): bad habits shown in red`.
