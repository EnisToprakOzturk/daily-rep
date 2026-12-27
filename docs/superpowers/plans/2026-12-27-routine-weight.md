# Routine Weight Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each routine remembers its own weight for each of its moves, and Progress shows the weight the owner really works at.

**Architecture:** `routine_exercises` gains a nullable `weight_kg`. One pure function decides which weight counts, and one small module fills or fixes rows that have none. The session store holds the weight on screen, so the set always saves what was shown.

**Tech Stack:** React 19, TypeScript, Dexie 4, Zustand, Vitest; FastAPI, SQLAlchemy, Alembic, SQLite, pytest (run with `uv`).

**Spec:** `docs/superpowers/specs/2026-12-27-routine-weight-design.md`

## Global Constraints

- Work on branch `feat/routine-weight`. Before every commit run `[ "$(git branch --show-current)" = "feat/routine-weight" ] || exit 1`.
- Commits use the owner's git identity, with no co-author or other attribution. Never push. Never commit on `main`.
- The phone's Dexie version stays at 5 (`docs/rollback.md`). Stored rows may lack `weight_kg`: always read it with `?? null`.
- Never open a test browser against the live backend (`toprak.local`); it syncs real data.
- No new dependencies. Keep on-screen text to a minimum.
- Comments say why, not what. Log errors through `logger` with the function name and ids.
- An exercise with `weight_kg` null is bodyweight: no weight is shown or saved for it anywhere, not even 0 kg.
- Weights are valid from 0 to 1000 kg (`isValidKg`).
- Frontend commands run in `frontend/`, backend commands in `backend/`.

## Review Focus

1. Done tapped before the weight has loaded: the set saves the routine's weight, not null (Task 4).
2. Stepping a new gym move from 0 up to 60: its starting weight becomes 60, not 2.5 (Task 4).
3. The app is closed and reopened mid-workout after a weight change: the new weight is shown and saved (Task 4).
4. The same exercise twice in one superset: the weights alternate correctly set by set (Task 4).
5. A routine row whose exercise was deleted: filling weights and restoring a backup skip it without an error (Tasks 2 and 3).

## File Structure

| File | Responsibility |
|---|---|
| `backend/migrations/versions/0004_routine_weight.py` (new) | adds the column |
| `backend/app/tables.py`, `schemas.py`, `sync.py` | store it, accept old phones, never lose a weight |
| `frontend/src/lib/weight.ts` | `effectiveWeight`: which weight counts |
| `frontend/src/db/repos/routineWeights.ts` (new) | fill or fix rows without a weight |
| `frontend/src/db/repos/exerciseRepo.ts`, `routineRepo.ts` | use it when a weight changes or a move is added |
| `frontend/src/services/sync/syncService.ts`, `backup/restore.ts`, `main.tsx` | fill existing data |
| `frontend/src/services/sessionStore.ts`, `screens/session/WeightControl.tsx` | weight during a workout |
| `frontend/src/screens/routines/*`, `exercises/ExerciseForm.tsx`, `services/starters/starterService.ts` | editor, label, examples |
| `frontend/src/services/import/*`, `export/aiExport.ts`, `screens/import/ImportScreen.tsx` | AI import and export |
| `frontend/src/services/progress/records.ts`, `views.ts` | current weight |

---

### Task 1: The PC stores the weight

**Files:**
- Create: `backend/migrations/versions/0004_routine_weight.py`
- Modify: `backend/app/tables.py` (`routine_exercises`), `backend/app/schemas.py` (`RoutineExerciseRow`), `backend/app/sync.py` (`apply_sync`), `docs/rollback.md`
- Test: `backend/tests/test_schema.py`, `backend/tests/test_sync.py`

**Interfaces:**
- Produces: `routine_exercises.weight_kg` (float or null) in `/api/sync`, optional on the way in.

- [ ] **Step 1: Write the failing tests**

In `test_schema.py`, rename `_db_at_0002_with_a_row` to `_db_at(settings, revision)`, keeping its exercise insert (columns that exist at both 0002 and 0003), and update its two callers to pass `"0002"`. Add:

```python
def test_routine_weight_migration_keeps_rows_and_copies_nothing(settings):
    _db_at(settings, "0003")
    _run(settings, "INSERT INTO routine_exercises (id, routine_id, exercise_id, position, target_sets, target_reps,"
                   f" rest_seconds, updated_at, server_updated_at) VALUES ('i1', 'r1', 'e1', 0, 3, 8, 90, '{T}', '{T}')")
    before = _run(settings, "SELECT * FROM routine_exercises")[0]
    run_migrations(settings.db_path)
    # Null, not 12.5: the phone fills it in, so an edit made on an old phone is not lost.
    assert _run(settings, "SELECT * FROM routine_exercises") == [{**before, "weight_kg": None}]


def test_routine_weight_migration_runs_again_after_a_power_cut(settings):
    _db_at(settings, "0003")
    _run(settings, "ALTER TABLE routine_exercises ADD COLUMN weight_kg FLOAT")
    run_migrations(settings.db_path)
    assert _run(settings, "SELECT version_num FROM alembic_version")[0]["version_num"] == "0004"
```

In `test_sync.py` (add `import pytest`):

```python
def routine_exercise(id=None, updated_at=T1, **kw):
    row = {"id": id or uid(), "routine_id": uid(), "exercise_id": uid(), "position": 0, "target_sets": 3,
           "target_reps": 8, "target_seconds": None, "rest_seconds": 90, "superset_group": None,
           "updated_at": updated_at, "deleted_at": None}
    row.update(kw)
    return row


def test_routine_weight_round_trips(client):
    sync(client, {"routine_exercises": [routine_exercise(weight_kg=62.5)]})
    assert sync(client)["changes"]["routine_exercises"][0]["weight_kg"] == 62.5


@pytest.mark.parametrize("extra", [{}, {"weight_kg": None}])
def test_a_row_without_a_weight_keeps_the_saved_one(client, extra):
    first = routine_exercise(weight_kg=60)
    sync(client, {"routine_exercises": [first]})
    old_phone = {k: v for k, v in first.items() if k != "weight_kg"}
    sync(client, {"routine_exercises": [{**old_phone, "updated_at": T2, "target_reps": 12, **extra}]})
    row = sync(client)["changes"]["routine_exercises"][0]
    assert (row["target_reps"], row["weight_kg"]) == (12, 60)
```

- [ ] **Step 2: Run them to see them fail**

Run: `uv run pytest tests/test_schema.py tests/test_sync.py -v`
Expected: the new tests FAIL (no column `weight_kg`, 422 for the field); the old ones pass.

- [ ] **Step 3: Implement**

- Migration `0004`, `down_revision = "0003"`: add nullable `sa.Float()` `weight_kg` to `routine_exercises` only if it is missing, the way `0003_muscles.py` does. `downgrade` drops it.
- `tables.py`: `Column("weight_kg", Float, nullable=True)`. No check constraint: SQLite cannot add one without rebuilding the table, and the phone already checks the range.
- `schemas.py`: `weight_kg: float | None = None`.
- `sync.py`: in the conflict update, for `routine_exercises` only, set `weight_kg` to `func.coalesce(stmt.excluded.weight_kg, table.c.weight_kg)`. Comment why: a phone on the previous version doesn't send it.

- [ ] **Step 4: Update `docs/rollback.md`**

Under "Never do these as a rollback", say the same rule covers this commit (`feat(sync): weight on routine moves`), and mention it beside the muscle commit in "The code on `main`".

- [ ] **Step 5: Run all backend tests**

Run: `uv run pytest`
Expected: all pass.

- [ ] **Step 6: Commit** the backend files and `docs/rollback.md` as `feat(sync): weight on routine moves`. Keep it separate: this commit can never be reverted.

---

### Task 2: Which weight counts

**Files:**
- Create: `frontend/src/db/repos/routineWeights.ts`
- Modify: `frontend/src/db/types.ts`, `frontend/src/lib/weight.ts`, `frontend/src/db/repos/exerciseRepo.ts`, `frontend/src/db/repos/routineRepo.ts`, `frontend/src/services/sync/syncService.ts` (`fillDefaults`)
- Test: `frontend/src/lib/weight.test.ts`, `frontend/src/db/repos/routineWeights.test.ts` (new), `exerciseRepo.test.ts`, `routineRepo.test.ts`

**Interfaces:**
- Produces:
  - `RoutineExercise.weight_kg: number | null`
  - `effectiveWeight(exercise: { weight_kg?: number | null } | null | undefined, item: { weight_kg?: number | null } | null | undefined): number | null` in `lib/weight.ts`
  - `giveWeight(db: DailyRepDB, exerciseId: string, kg: number): Promise<void>`: saves `kg` on the exercise's live rows that have no weight
  - `fillWeights(db: DailyRepDB, stamp?: (row: SyncMeta) => Date): Promise<string[]>`: gives every live row without a weight its exercise's weight, and returns the changed ids. `stamp` defaults to now. Both write with `touch`, only the rows that change, and work inside a caller's transaction.
  - `exercises.adoptStartingWeight(id: string, kg: number): Promise<void>`
  - `routines.addItem(routineId, fields)`, where `weight_kg` is optional and defaults to the exercise's own weight

- [ ] **Step 1: Write the failing tests**

```ts
// weight.test.ts
it.each([
  [{ weight_kg: 80 }, { weight_kg: 60 }, 60],
  [{ weight_kg: 80 }, { weight_kg: 0 }, 0],
  [{ weight_kg: 80 }, { weight_kg: null }, 80],
  [{ weight_kg: 80 }, {}, 80], // saved before the field existed
  [{ weight_kg: 80 }, null, 80],
  [{ weight_kg: null }, { weight_kg: 60 }, null], // bodyweight never shows a weight
  [null, { weight_kg: 60 }, null],
])('effectiveWeight(%o, %o) is %s', (exercise, item, kg) => {
  expect(effectiveWeight(exercise, item)).toBe(kg);
});
```

`routineWeights.test.ts` builds a db with `makeTestDb()` and both repos. Its helper `bare(itemId)` deletes the `weight_kg` field from a stored row and sets `_dirty: 0`, like a row from the previous version.

```ts
it('fillWeights fills only rows without a weight, and marks them for sync', async () => {
  // bench 80 kg: `a` bare, `b` at 60. pullUp bodyweight: `c` bare.
  expect(await fillWeights(db)).toEqual([a.id]);
  expect(await db.routine_exercises.get(a.id)).toMatchObject({ weight_kg: 80, _dirty: 1 });
  expect((await db.routine_exercises.get(b.id))!.weight_kg).toBe(60);
  expect((await db.routine_exercises.get(c.id))!._dirty).toBe(0);
  expect(await fillWeights(db)).toEqual([]);
});
it('fillWeights skips deleted rows and rows whose exercise is deleted or missing', async () => {
  expect(await fillWeights(db)).toEqual([]);
});
```

`exerciseRepo.test.ts` (each starts from a bare row, read back as `row`):

```ts
it('changing the starting weight leaves a row without a weight at what it showed', async () => {
  await exercises.update(bench.id, { weight_kg: 85 }); // was 80
  expect(row.weight_kg).toBe(80);
});
it('making a bodyweight exercise weighted gives its rows the new weight', async () => {
  await exercises.update(pullUp.id, { weight_kg: 10 }); // was null
  expect(row.weight_kg).toBe(10);
});
it('an update that leaves the weight alone writes no routine rows', async () => {
  await exercises.update(bench.id, { notes: 'slow', weight_kg: 80 });
  expect(row._dirty).toBe(0);
});
it('adoptStartingWeight replaces only a starting weight of 0, and moves no routine', async () => {
  await exercises.adoptStartingWeight(curl.id, 12); // own weight 0
  expect((await exercises.get(curl.id)).weight_kg).toBe(12);
  expect(curlRow.weight_kg).toBe(0);
  await exercises.adoptStartingWeight(curl.id, 14);
  expect((await exercises.get(curl.id)).weight_kg).toBe(12);
  await exercises.adoptStartingWeight(pullUp.id, 14); // bodyweight stays bodyweight
  expect((await exercises.get(pullUp.id)).weight_kg).toBeNull();
});
```

`routineRepo.test.ts`:

```ts
it('addItem copies the exercise weight, and the same exercise twice keeps two weights', async () => {
  const a = await repo.addItem(routine.id, { ...fields, exercise_id: bench.id }); // bench 80
  const b = await repo.addItem(routine.id, { ...fields, exercise_id: bench.id });
  await repo.updateItem(b.id, { weight_kg: 50 });
  expect((await repo.get(routine.id)).items.map((i) => i.weight_kg)).toEqual([80, 50]);
  expect(a.id).not.toBe(b.id);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/lib/weight.test.ts src/db/repos`
Expected: FAIL, functions not defined.

- [ ] **Step 3: Implement**

- `exercises.update`: load the row first (as `setPhoto` does, so `NotFoundError` survives). When `weight_kg` changes, save the exercise and call `giveWeight(db, id, old ?? new)` in one transaction over `exercises` and `routine_exercises`; skip `giveWeight` if both are null.
- `adoptStartingWeight`: does nothing unless the exercise is live, its own weight is exactly 0 and `kg > 0`; then calls `update`.
- `addItem`: add `db.exercises` to its transaction. A missing exercise gives null.
- `fillDefaults`: `routine_exercises` without the field gets `weight_kg = null`.
- Fix the type errors this causes in row literals in existing tests by adding `weight_kg: null`.

- [ ] **Step 4: Run everything**

Run: `npx tsc -b && npm test`
Expected: no type errors, all pass.

- [ ] **Step 5: Commit** as `feat(routines): each routine row can hold its own weight`.

---

### Task 3: Existing routines and old backups get their weights

**Files:**
- Modify: `frontend/src/services/sync/syncService.ts` (`apply`), `frontend/src/main.tsx` (`boot`), `frontend/src/services/backup/restore.ts` (`replaceAll`)
- Test: `syncService.test.ts`, `restore.test.ts`

**Interfaces:**
- Consumes: `fillWeights(db, stamp?)`, `effectiveWeight(exercise, item)`

- [ ] **Step 1: Write the failing tests**

`syncService.test.ts`, using its `put`, `get`, `rowFor`, `syncOk` and `make` helpers. Local data in each: exercise `e` at 85 kg, and routine rows without the field.

```ts
it('fills weights after the pull and leaves them to be pushed', async () => {
  // Row i1 exists here only without a weight; the server sends nothing.
  await make().syncNow();
  expect(await get(db, 'routine_exercises', 'i1')).toMatchObject({ weight_kg: 85, _dirty: 1 });
});
it("another phone's routine weight beats the copied one", async () => {
  // The server sends i1 at T2 with weight_kg 60.
  await make().syncNow();
  expect(await get(db, 'routine_exercises', 'i1')).toMatchObject({ weight_kg: 60, _dirty: 0 });
});
it('a failed sync fills nothing', async () => {
  // POST /sync answers 500.
  await expect(make().syncNow()).rejects.toThrow();
  expect((await get(db, 'routine_exercises', 'i1'))!.weight_kg).toBeUndefined();
});
it('a row pushed and then filled in the same sync stays marked', async () => {
  // i1 starts with _dirty 1.
  await make().syncNow();
  expect(await get(db, 'routine_exercises', 'i1')).toMatchObject({ weight_kg: 85, _dirty: 1 });
});
```

`restore.test.ts`: a backup with bench at 80, a row without the field, a row at 60, a bodyweight row, and a row whose exercise is missing.

```ts
it('gives rows from an older backup the weight their exercise has in that backup', async () => {
  await applyRestore(db, meta, backup, NOW);
  const rows = await db.routine_exercises.bulkGet(['old', 'own', 'body', 'orphan']);
  expect(rows.map((r) => r!.weight_kg)).toEqual([80, 60, null, null]);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/services/sync/syncService.test.ts src/services/backup/restore.test.ts`
Expected: the new tests FAIL.

- [ ] **Step 3: Implement**

- `apply`: after the pulled rows are written, call `fillWeights(db, after)` and add the ids to `merged` under `routine_exercises`, like the habit merges. They go to the PC with the next sync, as those do.
- `boot`: when `services.phoneOnly`, call `fillWeights(services.db)` before the first render, in its own `try` that logs `boot.fillWeights`. With a PC, only the sync fills, so the PC's newer weights come first.
- `replaceAll`: after `fillDefaults`, set each `routine_exercises` row's weight to `effectiveWeight(exercise in this backup, row)`. If the exercise is bodyweight or missing, keep the row's own value.

- [ ] **Step 4: Run everything**

Run: `npx tsc -b && npm test`
Expected: all pass.

- [ ] **Step 5: Commit** as `feat(routines): existing routines and old backups keep their weights`.

---

### Task 4: The weight during a workout

**Files:**
- Modify: `frontend/src/services/sessionStore.ts`, `frontend/src/screens/session/WeightControl.tsx`, `SetView.tsx`, `HoldView.tsx`
- Test: `sessionStore.test.ts`, `SessionScreen.test.tsx`

**Interfaces:**
- Consumes: `effectiveWeight`, `exercises.adoptStartingWeight`, `routines.updateItem`
- Produces:
  - `SessionData.weight: { step: SessionStep; kg: number | null } | null`, the weight on screen and the step it belongs to. Null in `IDLE`. Not part of `ActiveSession`, so a reopened app reads it again.
  - `SessionActions.loadWeight(): Promise<void>`
  - `setWeight(kg)` keeps its signature
  - `<WeightControl step={step} disabled={pending} />`

- [ ] **Step 1: Write the failing store tests**

Existing weight tests that expect `setWeight` to change the exercise now expect the routine row (`items.push`) to change and the exercise to stay at 10. Add, with `rowKg(id)`, `ownKg(id)` and `lastKg()` as small readers:

```ts
it('a weight change stays in this routine', async () => {
  // Pushups 10 kg, also in `other` at 10.
  await store.getState().startRoutine(mainRoutine);
  await store.getState().setWeight(12.5);
  expect([await rowKg(items.push), await rowKg(otherItem), await ownKg(ids.pushups)]).toEqual([12.5, 10, 10]);
});
it('a quick workout reads and writes the starting weight', async () => {
  // Pushups 10 kg; pick it in a quick workout, setWeight(15), completeReps(8).
  expect([await lastKg(), await ownKg(ids.pushups), await rowKg(items.push)]).toEqual([15, 15, 10]);
});
it("a swapped-in move uses its own weight and leaves the routine's alone", async () => {
  // Pushups 10, dips 30; swap the first set to dips, setWeight(32.5), completeReps(8).
  expect([await lastKg(), await ownKg(ids.dips), await rowKg(items.push), await rowKg(items.dips)]).toEqual([32.5, 32.5, 10, 30]);
});
it('saves the weight on screen even when a sync changes the row meanwhile', async () => {
  await store.getState().loadWeight(); // 10
  await deps.routines.updateItem(items.push, { weight_kg: 70 });
  await store.getState().completeReps(8);
  expect(await lastKg()).toBe(10);
  await store.getState().nextSet();
  await store.getState().loadWeight();
  expect(store.getState().weight!.kg).toBe(70);
});
it('saves the weight on screen when the row is deleted, then falls back to the starting weight', async () => {
  // Row at 60, own weight 80: loadWeight, removeItem(items.push), completeReps, nextSet, completeReps.
  expect(kgs).toEqual([60, 80]);
});
it('a set done before the weight has loaded saves the routine weight', async () => {
  // Row at 60, own weight 80; completeReps(8) with no loadWeight.
  expect(await lastKg()).toBe(60);
});
it('a tap made while the weight is loading is not overwritten', async () => {
  const loading = store.getState().loadWeight();
  void store.getState().setWeight(12.5);
  await loading;
  expect(store.getState().weight!.kg).toBe(12.5);
});
it('stepping up from 0 saves the logged weight as the starting weight, not the first tap', async () => {
  // Pushups own weight 0, also in `other` at 0; setWeight(2.5), setWeight(60).
  expect(await ownKg(ids.pushups)).toBe(0);
  await store.getState().completeReps(8);
  expect([await ownKg(ids.pushups), await rowKg(otherItem)]).toEqual([60, 0]);
});
it('a failure to save the starting weight never loses the set', async () => {
  // adoptStartingWeight rejects; completeReps(8) at 60 kg.
  expect([await lastKg(), store.getState().mode]).toEqual([60, 'rest']);
});
it('a reopened app shows the changed weight', async () => {
  // setWeight(12.5), then a new store from the same db: resume(), loadWeight().
  expect(reopened.getState().weight!.kg).toBe(12.5);
});
it('the same exercise twice in a superset alternates its weights', async () => {
  // Two pushup rows in one superset, 80 and 50, two rounds; complete all four sets.
  expect(kgs).toEqual([80, 50, 80, 50]);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/services/sessionStore.test.ts`
Expected: the new tests FAIL.

- [ ] **Step 3: Implement the store**

- One private function decides where a step's weight lives: the routine row if `step.routineExerciseId` points at a live row whose `exercise_id` equals `step.exerciseId`, otherwise the exercise. Reading and writing both use it, inside the `weightWrites` chain.
- `loadWeight`: does nothing without a current step or when `weight.step` is already it. After reading, it checks both again before setting state, so a tap or a move to the next set wins. A deleted exercise gives null.
- `setWeight`: keeps its checks, sets `weight` at once, then queues the write.
- `logSet`: uses `weight.kg` if `weight.step` is this step, otherwise reads it. After `addSet`, if the weight is above 0, waits for `weightWrites` and calls `adoptStartingWeight`; a failure is logged as `sessionStore.adoptStartingWeight` and ignored.
- Correct the comments that say the exercise row holds the current weight.

- [ ] **Step 4: Write the failing screen tests**

In `SessionScreen.test.tsx`, "SessionScreen — weight": the three tests that read `s.exercises.get(ex.id)` after a change now read the routine row (have `seedWeighted` also return `item`). Add:

```ts
it('shows the routine weight, not the starting weight', async () => {
  // Own weight 80, row 60.
  expect(await screen.findByRole('group', { name: 'Weight' })).toHaveTextContent('60 kg');
});
it('a bodyweight move shows no weight even when its row holds one', async () => {
  // Own weight null, row 60; wait for the move's heading first.
  expect(screen.queryByRole('group', { name: 'Weight' })).toBeNull();
});
```

- [ ] **Step 5: Implement `WeightControl`**

Calls `loadWeight()` when `step` changes and shows `weight.kg` only while `weight.step === step`. It keeps `draft` and `error`, and drops `local` and `useExercise`. A failed load is logged and shows "Could not load weight" in the existing `ErrorLine`. `SetView` and `HoldView` pass `step`.

- [ ] **Step 6: Run everything**

Run: `npx tsc -b && npm test && npm run lint`
Expected: all pass.

- [ ] **Step 7: Commit** as `feat(session): a weight change stays in its routine`.

---

### Task 5: Routine editor, exercise form and examples

**Files:**
- Modify: `frontend/src/screens/routines/RoutineEditor.tsx`, `ItemRow.tsx`, `frontend/src/screens/exercises/ExerciseForm.tsx`, `frontend/src/services/starters/starterService.ts` (`addExample`)
- Test: `RoutinesScreen.test.tsx`, `ExercisesScreen.test.tsx`, `addExample.test.ts`

**Interfaces:**
- Consumes: `effectiveWeight`, `routines.updateItem`, `exercises.adoptStartingWeight`

- [ ] **Step 1: Write the failing tests**

`RoutinesScreen.test.tsx`: the test that edits the exercise's weight now expects the row at 12.5 and the exercise still at 10. Add:

```ts
it('the same move twice keeps two weights', async () => {
  // Squat 80 kg, twice in the routine; type 50 in the second Kg field and blur.
  const fields = () => screen.getAllByLabelText('Weight (kg)').map((f) => (f as HTMLInputElement).value);
  await vi.waitFor(() => expect(fields()).toEqual(['80', '50']));
});
it('the first weight typed for a 0 kg move becomes its starting weight', async () => {
  // Curl own weight 0, in two routines; type 12 in this one and blur.
  await vi.waitFor(async () => expect((await services.exercises.get(curl.id)).weight_kg).toBe(12));
  expect((await services.db.routine_exercises.get(otherItem.id))!.weight_kg).toBe(0);
});
```

`ExercisesScreen.test.tsx`: the form's field is now found by `Starting weight (kg)`.

`addExample.test.ts`:

```ts
it("rows take the weight of the user's own move, 0 for a new gym move, none for bodyweight", async () => {
  // Own 'Bench press' at 70 kg, then add the example routine in EXAMPLE_ROUTINES that contains it.
  for (const { item, move } of await s.moves(id)) expect(item.weight_kg).toBe(move.weight_kg);
  expect(rows.find((r) => r.move.name === 'Bench press')!.item.weight_kg).toBe(70);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/screens/routines src/screens/exercises src/services/starters`
Expected: the new and changed tests FAIL.

- [ ] **Step 3: Implement**

- `ItemRow`: shows the Kg field when `effectiveWeight(p.exercise, p.item)` is not null, with that value. Correct the comment on `onWeightChange`.
- `RoutineEditor`: `updateWeight(item: Item, kg: number)` saves the row, then calls `adoptStartingWeight`, in one `run('save weight', …)`.
- `ExerciseForm`: visible label "Starting weight", `aria-label="Starting weight (kg)"`.
- `addExample`: each row gets the `weight_kg` of its exercise, read inside the transaction.

- [ ] **Step 4: Run everything**

Run: `npx tsc -b && npm test && npm run lint`
Expected: all pass.

- [ ] **Step 5: Commit** as `feat(routines): set the weight per routine in the editor`.

---

### Task 6: AI import and export

**Files:**
- Modify: `frontend/src/services/import/parse.ts`, `plan.ts`, `frontend/src/services/export/aiExport.ts`, `frontend/src/screens/import/ImportScreen.tsx`, `docs/ai.md`, `README.md`
- Test: `parse.test.ts`, `plan.test.ts`, `roundtrip.test.ts`, `aiExport.test.ts`, `ImportScreen.test.tsx`

**Interfaces:**
- Consumes: `effectiveWeight`, `formatKg`
- Produces: `ImportPlan.weightsLeftOut: { name: string; kg: number }[]` replaces `ImportPlan.weightChanges`

- [ ] **Step 1: Write the failing tests**

- `parse.test.ts`: replace "rejects conflicting weights for the same exercise" with one that uses the same text and expects `ok: true` with weights 20 and 22.5.
- `plan.test.ts`: remove the `weightChanges` tests and assertions, and add:

```ts
it('leaves out weights for bodyweight moves and says so once per weight', async () => {
  await db.exercises.bulkAdd([ex('Pull-up'), ex('Dip', { weight_kg: 10 })]);
  const doc = docOf(['A', [it_('Pull-up', { weight_kg: 10 }), it_('Pull-up', { weight_kg: 10 }), it_('Dip', { weight_kg: 15 })]],
    ['B', [it_('Pull-up', { weight_kg: 0 })]]);
  expect((await importer().plan(doc, {})).weightsLeftOut).toEqual([{ name: 'Pull-up', kg: 10 }]);
});
it('saves weights on the new rows only', async () => {
  // Own: Bench 80, Pull-up bodyweight, plus an existing routine row with Bench at 80.
  await importer().apply(docOf(['A', [
    it_('Bench', { weight_kg: 85 }), it_('Bench', { weight_kg: 50 }), it_('Bench'),
    it_('Pull-up', { weight_kg: 10 }), it_('New lift', { weight_kg: 20 }), it_('New lift'),
  ]]), {});
  expect(importedRows.map((r) => r.weight_kg)).toEqual([85, 50, 80, null, 20, 20]);
  expect([bench.weight_kg, pullUp.weight_kg, existingRow.weight_kg]).toEqual([80, null, 80]); // read back from the db
});
```

- `aiExport.test.ts`: a routine row at 60 whose exercise is at 80 exports `weight_kg: 60`; a bodyweight one exports `null`.
- `roundtrip.test.ts`: give the Pull-up row 25 kg against its own 20, so the existing comparison of `exercises` covers the weight. Expect `weightsLeftOut` to equal `[]`.
- `ImportScreen.test.tsx`: Pull-up in `setup()` is at 20 kg. The first test drops its "20 → 22.5" line and expects no "Weight changes" heading. Add one with a bodyweight "Chin-up" given 10 kg that finds the text `Chin-up is bodyweight, so 10 kg was left out.` and an enabled Import button.

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/services/import src/services/export src/screens/import`
Expected: the new and changed tests FAIL.

- [ ] **Step 3: Implement**

- `parse.ts`: remove `checkWeights`.
- `plan.ts`: remove `weightChanges` and the "two different weights" error. Bodyweight means the matched existing exercise has no weight, whether matched by name or picked by the user. A new exercise keeps taking the first weight given. In `apply`, a row gets null if its exercise is bodyweight, otherwise `item.weight_kg ?? the exercise's weight`.
- `aiExport.ts`: each exercise in a routine gains `weight_kg` from `effectiveWeight`. In the example reply, "Pull-up" becomes "Weighted pull-up". Instruction lines:
  - first line: `my exercises with their starting weights, my routines with the weight used in each, and my workouts from the last 8 weeks.`
  - replace the `"weight_kg"` line: `"weight_kg" (0-1000) is the weight for that exercise in that routine only, so the same exercise can have different weights in different routines, or twice in one routine. Leave it out to use the exercise's starting weight.`
  - add: `Exercises of mine with "weight_kg": null are bodyweight: never give them a weight. To add weight, use a separate exercise, such as "Weighted pull-up".`
- `ImportScreen.tsx`: replace the "Weight changes" section with a list labelled "Weights left out". Intro: `Paste the AI's whole reply. Each routine is added as a new one; nothing you have is changed, except muscles where none are set. You see those before importing.`

- [ ] **Step 4: Update the docs**

`docs/ai.md`: the "Weight changes" bullet, the "Weights" note, the "two different weights" row (remove), the `weight_kg` row, and the example ("Weighted pull-up"). `README.md`: "You confirm any weight changes" goes, and the Routines line says each routine keeps its own weights.

- [ ] **Step 5: Run everything**

Run: `npx tsc -b && npm test && npm run lint`
Expected: all pass.

- [ ] **Step 6: Commit** as `feat(import): weights belong to the imported routine`.

---

### Task 7: Progress shows the weight you really work at

**Files:**
- Modify: `frontend/src/services/progress/records.ts`, `views.ts`
- Test: `views.test.ts`

**Interfaces:**
- Produces: `WorkoutEntry.routineId: string | null`, from the session. `currentBucket(h)` keeps its signature.

- [ ] **Step 1: Write the failing test**

```ts
describe('currentBucket across routines', () => {
  const bench = ex('Bench', { weight_kg: 80 });
  // Each entry: [day, routine id or null for a quick workout, kg]
  const now = (...workouts: [number, string | null, number][]) => {
    const sessions = workouts.map(([d, routine_id]) => ({ ...ses(d), routine_id }));
    const sets = workouts.map(([, , weight_kg], i) => st(sessions[i], bench, { reps: 5, weight_kg }));
    return currentBucket(buildHistories({ exercises: [bench], sessions, sets }).get(bench.id)!);
  };
  it('a light day does not hide the heavy one', () => expect(now([0, 'heavy', 80], [2, 'light', 60])).toBe(80));
  it('a lower weight in the heavy routine counts at once', () =>
    expect(now([0, 'heavy', 80], [2, 'light', 60], [7, 'heavy', 75])).toBe(75));
  it('a routine drops out after 28 days', () => {
    expect(now([0, 'heavy', 80], [28, 'light', 60])).toBe(80);
    expect(now([0, 'heavy', 80], [29, 'light', 60])).toBe(60);
  });
  it('quick workouts count as one routine', () => expect(now([0, null, 80], [2, null, 60])).toBe(60));
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx vitest run src/services/progress`
Expected: the light-day, 75 kg and 28-day cases FAIL.

- [ ] **Step 3: Implement**

Use a constant `CURRENT_DAYS = 28`, counted back from the last workout's `startedAt` and including both ends. Update the comment above `currentBucket` with the reason.

- [ ] **Step 4: Run everything, as CI does**

Run in `frontend/`: `npm run lint && npm test && npm run build && npm run build:phone`
Run in `backend/`: `uv run pytest`
Expected: all pass. `git status --short` shows only the files of this task.

- [ ] **Step 5: Commit** as `feat(progress): a light day no longer hides the working weight`.

---

## Before merging (owner)

1. In `frontend/`, run `npm run build`, then open the app on the iPhone.
2. Existing routines show the same weights as before.
3. Change a weight in one routine during a workout: the other routine keeps its own.
4. A bodyweight move shows no weight.
5. Push the branch, open the pull request, and merge once the checks are green.
