# Weighted Exercises Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Optional weight (kg) on exercises, adjustable mid-workout, recorded on every set and shown in Summary/History.

**Architecture:** `weight_kg` is added to the `Exercise` and `SetLog` contract types. The exercise row is the single source of the "current" weight: the session store's new `setWeight(kg)` writes it straight to the exercise row (approach A: the change carries forward and becomes the default). `logSet` reads it when it logs the set. No new session state, so holds, End-during-hold and resume all work with no extra changes.

**Tech Stack:** React 19, TypeScript, Dexie 4, zustand, Vitest + Testing Library. Run all commands from `frontend/`.

**Spec:** `docs/superpowers/specs/2026-11-16-weighted-exercises-design.md`

## Global Constraints

- kg only. Step size **2.5 kg**. Values are `>= 0`; 0 is a real logged value, `null` = unweighted.
- An exercise with `weight_kg === null` shows **no** weight UI anywhere (looks exactly as today).
- Display format: `12.5 kg`, `10 kg` (no trailing `.0`); set lines read `8 reps @ 12.5 kg`, `40s @ 10 kg`.
- Contract field names are fixed: `weight_kg` on both `Exercise` and `SetLog`. Do not rename.
- Builder call vs. spec: the spec says "update the default on Done set". This plan writes it on each weight change instead. The end result is the same, and holds and End-during-hold don't need a second code path.
- Git: commit locally as the user, no co-author trailer, never push.

## Review Focus

1. **Exercise deleted mid-workout** → `logSet` must still log the set (`weight_kg: null`). Its exercise lookup must not throw NotFoundError. Test in Task 3.
2. **Typing junk or a negative weight** (`-5`, `abc`, empty) in the form or set screen → form shows `Weight must be 0 or more`; set screen reverts to the stored value. Tests in Tasks 1, 2 and 4.
3. **− at 0 kg** → stays 0 and never goes negative or null. Test in Task 1 (`stepKg`).
4. **Old rows from before v4** (exercises/set_logs with no `weight_kg`) → backfilled to null without being marked dirty, and History renders them without `@`. Tests in Tasks 1 and 5.
5. **Floating-point drift** (2.5 steps from 0.1-ish typed values, e.g. 12.3 + 2.5) → shown as `14.8 kg`, never `14.799999 kg`. Test in Task 1 (`formatKg`, `stepKg` round to 2 decimals).

---

### Task 1: Contract, migration, repo default, weight helpers

**Files:**
- Modify: `src/db/types.ts` (Exercise, SetLog)
- Modify: `src/db/database.ts` (add v4)
- Modify: `src/db/repos/exerciseRepo.ts` (`create` defaults `weight_kg` to null)
- Create: `src/lib/weight.ts`
- Test: `src/db/database.test.ts`, `src/db/repos/exerciseRepo.test.ts`, `src/lib/weight.test.ts`
- Modify: `docs/backend-handoff.md` (two new nullable numeric columns: `exercises.weight_kg`, `set_logs.weight_kg`, default NULL; update the example payloads)

**Interfaces — Produces:**
- `Exercise.weight_kg: number | null`, `SetLog.weight_kg: number | null`
- `ExerciseRepo.create(fields: Omit<ExerciseFields, 'weight_kg'> & { weight_kg?: number | null })`. This keeps the existing ~20 test fixtures compiling.
- `src/lib/weight.ts`:
  - `WEIGHT_STEP_KG = 2.5`
  - `formatKg(kg: number): string` — `formatKg(12.5) === '12.5 kg'`, `formatKg(10) === '10 kg'`
  - `stepKg(kg: number, dir: 1 | -1): number` — `max(0, kg + 2.5*dir)`, rounded to 2 decimals
  - `parseKg(input: string): number | null | 'invalid'` — trimmed `''` → `null`; finite `>= 0` → number rounded to 2 decimals; else `'invalid'`
  - `withWeight(text: string, kg: number | null): string` — `kg === null ? text : \`${text} @ ${formatKg(kg)}\``

- [ ] **Step 1: Write failing tests**
  - `weight.test.ts`: `formatKg(12.5)='12.5 kg'`, `formatKg(10)='10 kg'`, `formatKg(14.8)='14.8 kg'`; `stepKg(10,1)=12.5`, `stepKg(0,-1)=0`, `stepKg(1,-1)=0`, `stepKg(12.3,1)=14.8`; `parseKg('')=null`, `parseKg(' 7.5 ')=7.5`, `parseKg('0')=0`, `parseKg('-5')='invalid'`, `parseKg('abc')='invalid'`; `withWeight('8 reps',null)='8 reps'`, `withWeight('8 reps',0)='8 reps @ 0 kg'`.
  - `database.test.ts`: `v4 upgrade backfills weight_kg null on existing exercises and set_logs without dirtying them`. Follow the v3 test pattern: an old row without the field equals `{ ...old, weight_kg: null }`.
  - `exerciseRepo.test.ts`: `create without weight_kg stores null`; `create with weight_kg 10 stores 10`.
- [ ] **Step 2: Run** `npx vitest run src/lib/weight.test.ts src/db` — expect FAIL.
- [ ] **Step 3: Implement.** Dexie `this.version(4).stores({}).upgrade(...)` modifies both tables. Add a WHY comment in the same style as v3: null equals the server default, so no sync is needed.
- [ ] **Step 4: Run** `npx vitest run src/lib/weight.test.ts src/db` and `npx tsc -b` — expect PASS / no errors. Fix any fixture that `tsc` flags (e.g. `syncService.test.ts` `rowFor`) by adding `weight_kg: null`.
- [ ] **Step 5: Commit** `feat(weight): weight_kg on exercises and set logs`

### Task 2: Weight field in the exercise form

**Files:**
- Modify: `src/screens/exercises/ExerciseForm.tsx`
- Test: `src/screens/exercises/ExercisesScreen.test.tsx`

**Interfaces — Consumes:** `parseKg`, `ExerciseRepo.create/update` with `weight_kg`.

- [ ] **Step 1: Write failing tests**
  - `saves a typed weight`: Add exercise → Name `Weighted pull-ups`, label `Weight (kg)` type `10` → Save → `list()[0].weight_kg === 10`.
  - `blank weight saves null`: create without touching the field → `weight_kg === null`.
  - `editing shows the stored weight and clearing it saves null`: seed `weight_kg: 12.5` → field shows `12.5` → clear → Save → `null`.
  - `rejects a negative weight`: type `-5` → Save → alert `Weight must be 0 or more`, nothing created.
- [ ] **Step 2: Run** `npx vitest run src/screens/exercises` — expect FAIL.
- [ ] **Step 3: Implement.** Use a `<input type="text" inputMode="decimal">` labelled `Weight (kg)`, placed after Kind, with hint text `Leave blank if unweighted`. It holds a string draft and is parsed with `parseKg` on submit. `'invalid'` → `setError('Weight must be 0 or more')`.
- [ ] **Step 4: Run** `npx vitest run src/screens/exercises` — expect PASS.
- [ ] **Step 5: Commit** `feat(weight): weight field on the exercise form`

### Task 3: Session store records and changes weight

**Files:**
- Modify: `src/services/sessionStore.ts` (`SessionActions.setWeight`, `logSet`)
- Test: `src/services/sessionStore.test.ts`

**Interfaces — Produces:** `SessionActions.setWeight(kg: number): Promise<void>`. Allowed in modes `set` and `hold`. It rejects with `ValidationError` unless `Number.isFinite(kg) && kg >= 0`. It calls `exercises.update(currentStep.exerciseId, { weight_kg: kg })`. It is not wrapped in `exclusive` because it must work during a running hold.

- [ ] **Step 1: Write failing tests** (extend `mk` to accept an optional `weight_kg`)
  - `completeReps logs the exercise's weight_kg`: exercise weight 10 → `completeReps(8)` → set row `weight_kg === 10`.
  - `unweighted exercise logs weight_kg null`.
  - `setWeight updates the exercise default and the next set logs it`: weight 10 → `setWeight(12.5)` → `completeReps(8)` → set `weight_kg 12.5`, `exercises.get(id).weight_kg === 12.5`.
  - `setWeight during a hold is logged by stopHold`.
  - `setWeight rejects negative and NaN` (`ValidationError`), and rejects in mode `rest`.
  - `logs weight_kg null when the exercise was deleted mid-workout` (Review Focus 1): `exercises.remove(id)` before `completeReps` → set is logged with `weight_kg: null`, no throw.
- [ ] **Step 2: Run** `npx vitest run src/services/sessionStore.test.ts` — expect FAIL.
- [ ] **Step 3: Implement.** In `logSet`, read the weight with `exercises.get(step.exerciseId)`. Catch only `NotFoundError` → null, and rethrow anything else. Put it on `fields.weight_kg`. Add `weight_kg` to the `logger.debug` context.
- [ ] **Step 4: Run** `npx vitest run src/services` — expect PASS.
- [ ] **Step 5: Commit** `feat(weight): session logs and updates exercise weight`

### Task 4: Weight control on set and hold screens

**Files:**
- Create: `src/screens/session/WeightControl.tsx`
- Modify: `src/screens/session/SetView.tsx`, `src/screens/session/HoldView.tsx`, `src/screens/session/SessionScreen.css`
- Test: `src/screens/session/SessionScreen.test.tsx`

**Interfaces — Consumes:** `useExercise`, `session.getState().setWeight`, `stepKg`, `parseKg`, `formatKg`, `useSessionAction`.
**Produces:** `<WeightControl exerciseId={string} disabled={boolean} />`. Renders nothing when the exercise is loading, missing, or has `weight_kg === null`.

- [ ] **Step 1: Write failing tests** (`mkExercise` gains an optional weight)
  - `weighted set shows the weight; + then Done set logs 12.5 and the next set starts at 12.5`: assert `Weight` group shows `10 kg` → click `Increase weight` → `12.5 kg` → Done set → Skip rest → still `12.5 kg` → logged set `weight_kg 12.5`.
  - `− stops at 0 kg` (start at 2.5, click `Decrease weight` twice → `0 kg`, button disabled).
  - `tap the weight to type a value; invalid input reverts`: click the `12.5 kg` button → textbox → type `17.5` + Enter → `17.5 kg` stored. Type `abc` + Enter → shows the previous value, nothing stored.
  - `unweighted exercise shows no weight control` (`queryByRole('group', { name: 'Weight' })` is null).
  - `weighted timed exercise shows the control before and during the hold`.
- [ ] **Step 2: Run** `npx vitest run src/screens/session` — expect FAIL.
- [ ] **Step 3: Implement.**
  - Layout: `role="group" aria-label="Weight"`, then `−` (`aria-label="Decrease weight"`), the value as a button that switches to an `inputMode="decimal"` textbox (commit on Enter or blur), then `+` (`aria-label="Increase weight"`).
  - The shown value is local state seeded from the loaded exercise, tagged by exerciseId (same pattern as `useExercise`). This way a swap re-seeds it, and consecutive sets of the same exercise keep the changed value. Each change calls `setWeight` through `useSessionAction` and shows `ErrorLine` on failure.
  - Placement: under the target line and above the rep counter, kept away from Done set (same reasoning as the `SetTools` comment). Style it smaller than the rep counter.
- [ ] **Step 4: Run** `npx vitest run src/screens/session` — expect PASS.
- [ ] **Step 5: Commit** `feat(weight): adjust weight on set and hold screens`

### Task 5: Show weight in Summary and History

**Files:**
- Modify: `src/screens/session/SummaryView.tsx` (row value), `src/screens/history/SessionDetail.tsx` (`valueText`)
- Test: `src/screens/session/SessionScreen.test.tsx`, `src/screens/history/HistoryScreen.test.tsx`

**Interfaces — Consumes:** `withWeight`.

- [ ] **Step 1: Write failing tests**
  - Summary: after a weighted set at 12.5 → row text `8 reps @ 12.5 kg`. An unweighted row stays `8 reps`.
  - History detail: a seeded set with `weight_kg 10, duration_seconds 40` → `40s @ 10 kg`. A row with `weight_kg` missing (pre-v4 shape) or null → no `@`.
- [ ] **Step 2: Run** `npx vitest run src/screens` — expect FAIL.
- [ ] **Step 3: Implement.** Wrap the existing value text with `withWeight(text, set.weight_kg ?? null)`.
- [ ] **Step 4: Full verification:** `npm test`, `npx tsc -b`, `npm run lint` — all pass.
- [ ] **Step 5: Commit** `feat(weight): show weight in summary and history`
