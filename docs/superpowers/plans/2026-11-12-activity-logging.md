# Activity Logging Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the owner tick a daily **Activity** habit, name it, and optionally add duration and distance. Ticking it also ticks Workout. History shows activities, and the Month "Workouts" stat counts workout days. Today can step back 6 days to fix missed logs.

**Architecture:** Activity data lives on the existing deterministic-id `habit_logs` row of a new singleton habit (`kind: 'activity'`), using four new columns. Repos own row writes. A new injected `activity` service owns the cross-table rules (Workout tick and conditional untick). Sync generalizes the Workout singleton reconcile to both kinds and re-asserts session-earned Workout ticks after a pull. History adds pure functions plus view changes.

**Tech Stack:** React 19 + TS, Vite, Dexie (IndexedDB), Vitest + Testing Library + fake-indexeddb + msw. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-12-activity-logging-design.md`

## Global Constraints

- Free and open source only. **No new dependencies.**
- Work on branch `feat/activity-logging` (create it from `main`). Commit after each task, authored as the user. **No `Co-Authored-By` or other Claude trailer. Never push.**
- Contract change rule: `docs/backend-handoff.md` and `frontend/src/db/types.ts` change in the same commit.
- `habit_logs.id` stays `habitLogId(habit_id, date)`. Never generate a random id for a habit log.
- Every `habit_logs` row written or stored locally carries all four fields: `note`, `duration_minutes`, `distance_m`, `distance_unit`. The server answers 422 to missing or unknown columns.
- Limits: name ≤ 60 characters (trimmed). Duration 1–1439 min (h 0–23, m 0–59). Distance 1–1,000,000 m, km ≤ 2 decimals, m integer. `distance_unit` is null exactly when `distance_m` is null.
- Comments explain WHY, not what. Errors are caught and logged with `logger.error('<module>.<fn>', err, { context })`.
- Touch targets ≥ 44px. Existing dark theme tokens (`var(--surface)`, `var(--accent)`, …). Must fit 390px width.
- Run tests from `frontend/`: `npx vitest run <path>`. Full gate: `npx vitest run`, `npx tsc -b`, `npm run build`.

## Review Focus

1. **iOS decimal comma:** a Turkish or European keyboard types `5,2` in the decimal field. It must save as 5.2 km, not fail or become 52. *(Test: Task 2.)*
2. **Day rollover with the editor open:** the app is left open past midnight. The editor must show the new day's (empty) values, and text typed for yesterday must never be written to today. *(Test: Task 5.)*
3. **Typing a distance, then switching the unit:** typing `1500` (default km), then tapping **m**, must save `1500 m`. It must not leave a "too large" error from the intermediate 1500 km, and a later blur must not resave it as km. *(Test: Task 5.)*
4. **Untick with an unfinished session that day:** an in-progress or abandoned session (`ended_at` null) didn't earn the tick, so unticking Activity unticks Workout. A finished session keeps it. *(Test: Task 3.)*
5. **Ticking when no Workout habit exists** (for example, boot failed before `ensureWorkoutHabit`): the tick must create it, not throw. *(Test: Task 3.)*
6. **Viewing a past day across midnight:** the picked day stays the same (no silent jump), and drops to the oldest allowed day only when it leaves the 7-day window. Following today still moves to the new day. *(Test: Task 8.)*

---

### Task 1: Contract, schema upgrade and defaults

**Files:**
- Modify: `frontend/src/db/types.ts`, `frontend/src/db/rows.ts`, `frontend/src/db/database.ts`, `frontend/src/db/repos/habitRepo.ts` (`setDone`), `frontend/src/services/sync/syncService.ts` (`fromWire`, and log creation inside the reconcile), `docs/backend-handoff.md` (B1)
- Modify fixtures that build `HabitLog` literals: `frontend/src/services/history.test.ts` (`hlog`), `frontend/src/services/sync/syncService.test.ts` (`rowFor('habit_logs')`), plus any other `HabitLog` literals `tsc` flags
- Test: `frontend/src/db/database.test.ts` (create), `frontend/src/db/repos/habitRepo.test.ts`, `frontend/src/services/sync/syncService.test.ts`

**Interfaces:**
- Produces:
  - `type ActivityFields = Pick<HabitLog, 'note' | 'duration_minutes' | 'distance_m' | 'distance_unit'>` (in `types.ts`)
  - `Habit['kind'] = 'check' | 'workout' | 'activity'`
  - `HabitLog` gains `note: string; duration_minutes: number | null; distance_m: number | null; distance_unit: 'km' | 'm' | null`
  - `EMPTY_ACTIVITY: ActivityFields` (in `rows.ts`) = `{ note: '', duration_minutes: null, distance_m: null, distance_unit: null }`
  - Dexie schema `version(2)`

- [ ] **Step 1: Write the failing tests**
  - `database.test.ts › 'v2 upgrade backfills activity defaults on existing habit_logs without dirtying them'`:
    - Open a raw `Dexie` at version 1 with the same name, using the v1 store definitions copied verbatim.
    - Put a log `{ id:'l1', habit_id:'h', date:'2026-11-11', done:true, updated_at:T, deleted_at:null, _dirty:0 }` and close it.
    - Open `createDb(sameName)`, which upgrades to v2.
    - Expect `l1` to equal the original row plus `EMPTY_ACTIVITY`, with `updated_at === T` and `_dirty === 0`.
  - `habitRepo.test.ts › 'a new log row carries the empty activity fields'`: `setDone(h.id, d, true)` returns `toMatchObject(EMPTY_ACTIVITY)`.
  - `syncService.test.ts › 'a pulled habit_log missing activity fields is stored with the defaults'`: the server returns a `habit_logs` row without the four keys. The stored row `toMatchObject(EMPTY_ACTIVITY)`.

- [ ] **Step 2: Run them and confirm they fail**
  Run: `npx vitest run src/db/database.test.ts src/db/repos/habitRepo.test.ts src/services/sync/syncService.test.ts`
  Expected: the 3 new tests FAIL (missing fields, or no v2).

- [ ] **Step 3: Implement**
  - Update the types and `EMPTY_ACTIVITY`.
  - In `database.ts`, add `this.version(2).stores({...same as v1...}).upgrade(tx => tx.table('habit_logs').toCollection().modify(row => { for each key of EMPTY_ACTIVITY: if (!(key in row)) row[key] = default }))`.
    - Use `modify` with no `touch`, so `updated_at` and `_dirty` stay as they are. The comment should say why: these are the server's column defaults, so no sync is needed.
  - In `setDone`, new rows are built from `{ habit_id, date, done, ...EMPTY_ACTIVITY }`.
  - In `fromWire`, add the defaults for missing keys when the table is `habit_logs`. Pass the table name in.
  - In reconcile, `newRow<HabitLog>` gets `...EMPTY_ACTIVITY`. Task 4 refines the merge.
  - Fix every fixture `tsc -b` reports.
  - In `backend-handoff.md` B1:
    - Add the four columns with types and defaults as in the spec's table.
    - Extend the kind CHECK to `('check','workout','activity')`.
    - Add `CHECK (distance_unit IN ('km','m'))` and `CHECK ((distance_m IS NULL) = (distance_unit IS NULL))`.
    - Add one line: `habit_logs` rows always carry all four keys.

- [ ] **Step 4: Run tests and typecheck**
  Run: `npx vitest run` then `npx tsc -b`
  Expected: all PASS, 0 type errors.

- [ ] **Step 5: Commit**
  `git commit -m "feat(db): activity columns on habit_logs with v2 backfill"`, including the handoff doc.

---

### Task 2: Activity input parsing and display formatting

**Files:**
- Create: `frontend/src/lib/activityInput.ts`, `frontend/src/lib/activityInput.test.ts`
- Modify: `frontend/src/screens/history/format.ts`, `frontend/src/screens/history/format.test.ts`

**Interfaces:**
- Produces (`lib/activityInput.ts`):
  - `type Parsed<T> = { ok: true; value: T } | { ok: false; error: string }`
  - `parseNote(text: string): Parsed<string>` trims the text, and over 60 characters gives `'Name is too long (max 60)'`.
  - `parseDuration(h: string, m: string): Parsed<number | null>`:
    - both blank → `null`
    - a blank field counts as 0
    - non-integer, or h outside 0–23, or m outside 0–59 → `'Hours 0–23, minutes 0–59'`
    - total 0 → `'Duration must be more than 0'`
  - `parseDistance(text: string, unit: 'km' | 'm'): Parsed<{ distance_m: number; distance_unit: 'km' | 'm' } | null>`:
    - blank → `null`
    - `,` is accepted as the decimal separator
    - not a number, or ≤ 0 → `'Distance must be more than 0'`
    - km with more than 2 decimals → `'Use up to 2 decimals for km'`
    - m with any decimal → `'Use whole meters'`
    - over 1,000,000 m → `'Distance is too large'`
    - km → `Math.round(km * 1000)`
- Produces (`format.ts`):
  - `formatDuration(min: number): string` gives `'32 min'` below 60, `'1h 05m'` from 60.
  - `formatDistance(m: number, unit: 'km' | 'm'): string` gives `'5.2 km'`, `'10 km'`, `'1.25 km'` or `'1500 m'`.
  - `formatKmTotal(m: number): string` gives 1 decimal, e.g. `'23.4 km'`.
  - `activityDetail(log: ActivityFields): string` joins the measured parts with `' · '`, e.g. `'32 min · 5.2 km'`, and gives `''` when nothing was measured.

- [ ] **Step 1: Write the failing tests** with these exact cases:
  - `parseDistance('5,2','km')` → `{distance_m:5200, distance_unit:'km'}` *(Review Focus 1)*
  - `parseDistance('1500','m')` → 1500 m
  - `parseDistance('1.255','km')` → the 2-decimals error
  - `parseDistance('1500.5','m')` → the whole-meters error
  - `parseDistance('1001','km')` → the too-large error
  - `parseDistance('0','km')` → the more-than-0 error
  - `parseDistance('  ','km')` → `null`
  - `parseDuration('','')` → null; `('1','5')` → 65; `('','45')` → 45; `('0','0')` → the more-than-0 error; `('24','0')` and `('1','60')` → the range error
  - `parseNote('  Swim ')` → `'Swim'`; 61 characters → error
  - `formatDuration(32)` → `'32 min'`; `(65)` → `'1h 05m'`
  - `formatDistance(5200,'km')` → `'5.2 km'`; `(10000,'km')` → `'10 km'`; `(1500,'m')` → `'1500 m'`
  - `formatKmTotal(23440)` → `'23.4 km'`
  - `activityDetail({note:'Run',duration_minutes:32,distance_m:5200,distance_unit:'km'})` → `'32 min · 5.2 km'`; with nothing measured → `''`

- [ ] **Step 2: Run them and confirm they fail.** Run: `npx vitest run src/lib/activityInput.test.ts src/screens/history/format.test.ts`. Expected: FAIL (not defined).
- [ ] **Step 3: Implement** the functions listed in Interfaces.
- [ ] **Step 4: Run and confirm they pass.** Same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(activity): input parsing and display formatting`

---

### Task 3: Activity habit, repo writes and activity service

**Files:**
- Modify: `frontend/src/db/repos/habitRepo.ts`, `frontend/src/services/container.tsx`, `frontend/src/main.tsx`
- Create: `frontend/src/services/activity.ts`, `frontend/src/services/activity.test.ts`
- Test: `frontend/src/db/repos/habitRepo.test.ts`

**Interfaces:**
- Consumes: `ActivityFields`, `EMPTY_ACTIVITY` (Task 1)
- Produces:
  - `habitRepo.ensureActivityHabit(): Promise<Local<Habit>>`: name `'Activity'` (export `ACTIVITY_HABIT_NAME`), appended last. It finds any live `activity` habit, archived or not, inside a `rw` transaction like `ensureWorkoutHabit`.
  - `habitRepo.setDone(habitId: string, date: LocalDate, done: boolean, patch?: Partial<ActivityFields>): Promise<Local<HabitLog>>`:
    - The existing signature is extended, and existing callers are unchanged.
    - A revived tombstone starts from `EMPTY_ACTIVITY`, so deleted values never come back. Then the patch is applied.
  - `habitRepo.getLog(habitId: string, date: LocalDate): Promise<Local<HabitLog> | null>`: the live log, or null.
  - `createActivityService({ db, habits }): ActivityService` with:
    - `today(date): Promise<{ habit: Local<Habit>; log: Local<HabitLog> | null }>`
    - `tick(date): Promise<void>`
    - `untick(date): Promise<void>`
    - `update(date, patch: Partial<ActivityFields>): Promise<void>`
  - `AppServices.activity: ActivityService`
  - At boot, `main.tsx` calls `services.habits.ensureActivityHabit()` right after `ensureWorkoutHabit()`.

- [ ] **Step 1: Write the failing tests**
  - habitRepo:
    - `'ensureActivityHabit is idempotent and returns an archived one instead of creating a duplicate'`
    - `'setDone revives a tombstoned log with empty activity fields, then applies the patch'`
  - activity service (fake-indexeddb via `makeTestDb()`):
    - `'tick sets the activity log done and ticks Workout for the same date'`
    - `'tick creates the Workout habit when none exists'` *(Review Focus 5)*
    - `'update saves note/duration/distance on the day log'`, asserting `getLog(...)` `toMatchObject({ note:'Swim', duration_minutes:65, distance_m:1500, distance_unit:'m' })`
    - `'untick clears all activity fields and unticks Workout when no finished session that day'`
    - `'untick keeps Workout ticked when a finished live session started that local day'`
    - `'untick unticks Workout when the only session that day is unfinished (ended_at null) or deleted'` *(Review Focus 4)*
    - `'a finished session on the previous local day does not keep today ticked'`, using `localDayRangeToIso(date, date)` for the bounds

- [ ] **Step 2: Run them and confirm they fail.** Run: `npx vitest run src/db/repos/habitRepo.test.ts src/services/activity.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**
  - `tick`, `untick` and `update` each run in one `db.transaction('rw', db.habits, db.habit_logs, db.workout_sessions, …)` so the activity log and the Workout log change together. The repo's own transactions nest inside it.
  - `untick` writes `setDone(activityId, date, false, EMPTY_ACTIVITY)`. It sets Workout `done=false` only when no live session has `ended_at !== null` and `started_at` within that local day.
  - `update` on a day that isn't ticked yet ticks it first (via `tick`). The UI only shows the editor when ticked, so this is a safety net.
  - Wire the service in `createAppServices`.

- [ ] **Step 4: Run and confirm they pass.** Run: `npx vitest run`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(activity): activity habit and service with Workout tick rules`

---

### Task 4: Sync: singleton reconcile for both kinds, and re-assert session ticks

**Files:**
- Modify: `frontend/src/services/sync/syncService.ts`
- Test: `frontend/src/services/sync/syncService.test.ts`

**Interfaces:**
- Consumes: `EMPTY_ACTIVITY`, `ActivityFields` (Task 1)
- Produces: internal only. `reconcileWorkoutHabits()` becomes `reconcileSingletonHabits(kind: 'workout' | 'activity')` with the same return shape. A new `reassertSessionTicks()` returns the same `Map<TableName, Set<string>>`. `apply()` merges all three written-id maps into the existing "leave dirty" check.

- [ ] **Step 1: Write the failing tests**
  - `'two devices each created an Activity habit: one survives (lowest id) and every activity entry moves onto it'`
  - `'merge keeps the target activity fields when it has any; otherwise takes the moved log fields'`: two cases.
    - The target has `note:'Run'`, and the moved log has `note:'Swim'` with 1500 m. The result keeps `'Run'` with null distance.
    - The target has empty fields and `done:true`, and the moved log has `'Swim'` with 1500 m. The result is `'Swim'` with 1500 m.
  - `'merge onto a tombstoned target takes the moved log fields'`
  - `'re-asserts Workout done for a date with a finished live session after a pulled untick, and pushes it'`:
    - Locally there's a finished session on 2026-11-11.
    - The server returns that date's Workout log with `done:false` and a newer `updated_at`.
    - After sync, the local log is `done:true`, `_dirty:1`, and its `updated_at` is later than the pulled one.
  - `'does not re-assert for unfinished or deleted sessions'`
  - The existing Workout reconcile tests stay green, unchanged.

- [ ] **Step 2: Run them and confirm they fail.** Run: `npx vitest run src/services/sync/syncService.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement**
  - Parameterize the reconcile by kind and call it for `'workout'` and then `'activity'`.
  - In `moveLogs`, decide the activity fields when the target is live: keep the target's fields if `note !== '' || duration_minutes !== null || distance_m !== null`, otherwise use the moved log's fields.
  - A tombstoned or missing target takes the moved log's fields.
  - The comment states the "tombstoned Workout came from a merge" assumption for both kinds. That assumption still holds because Activity can't be archived or deleted from the UI.
  - `reassertSessionTicks`:
    - Find the live Workout habit. If there's none, return.
    - For every live session with `ended_at !== null`, take `toLocalDate(started_at)`.
    - If that date's Workout log is missing, tombstoned or `done:false`, write `done:true`, reusing the row by deterministic id and stamping with `after(row)`.
    - Log a `[DEBUG]` line with the dates fixed.

- [ ] **Step 4: Run and confirm they pass.** Run: `npx vitest run`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(sync): reconcile Activity habit and keep session-earned Workout ticks`

---

### Task 5: Today: Activity row and inline editor

**Files:**
- Create: `frontend/src/screens/today/ActivityEditor.tsx`
- Modify: `frontend/src/screens/today/HabitChecklist.tsx`, `frontend/src/screens/today/TodayScreen.css`
- Test: `frontend/src/screens/today/TodayScreen.test.tsx`

**Interfaces:**
- Consumes: `services.activity` (Task 3); `parseNote`, `parseDuration`, `parseDistance` (Task 2)
- Produces: `<ActivityEditor date={LocalDate} log={HabitLog} onSaved={() => void} />`, rendered under the Activity row when it's ticked.

**UI copy and labels (tests query by these):**

| Element | Accessible name / text |
|---|---|
| name input | `Activity name`, placeholder `Swim, run, tennis…` |
| duration inputs | `Duration hours` (placeholder `h`), `Duration minutes` (placeholder `m`) |
| distance input | `Distance`, `inputMode="decimal"` |
| unit toggle | radio group `Distance unit` with options `km` (default when no stored unit) and `m` |
| errors | `role="alert"` under the field, using the exact strings from Task 2 |

- [ ] **Step 1: Write the failing tests**
  - `'ticking Activity shows the editor and ticks Workout'`
  - `'saves name, duration and distance on blur'`: type `Swim`; h `1`, m `5`; distance `1500` with **m** selected; tab out. Then `activity.today(date).log` `toMatchObject({note:'Swim', duration_minutes:65, distance_m:1500, distance_unit:'m'})`.
  - `'typing 1500 then switching to m saves 1500 m with no error'` *(Review Focus 3)*: type `1500` with no blur, click `m`, then tab out. Assert 1500 m, no alert, and a later blur doesn't change it.
  - `'invalid distance shows the error and saves nothing'`: `1.255` km gives the alert, and the stored `distance_m` stays null.
  - `'unticking hides the editor and clears the entry'`
  - `'on date change the editor shows the new day and never writes yesterday text'` *(Review Focus 2)*: follow the pattern of the existing `'HabitChecklist shows the new date ticks, not yesterday'` test. Type an unsaved name, rerender with the next date, and assert the name field is empty and the new date has no log.

- [ ] **Step 2: Run them and confirm they fail.** Run: `npx vitest run src/screens/today`. Expected: FAIL.
- [ ] **Step 3: Implement**
  - `HabitChecklist` routes ticks of the `activity` habit through `services.activity.tick/untick`. Other habits are unchanged.
  - Local editor state is keyed by date, the same way `doneState` is today.
  - Distance and unit save together:
    - The toggle calls `update` with `parseDistance(currentText, newUnit)`.
    - The distance field's blur uses the currently selected unit.
  - The editor sits under its row with a 12px indent. The inputs follow the `.today-sleep` sizing, and the km/m toggle is a 2-button segmented control with 44px height.

- [ ] **Step 4: Run and confirm they pass.** Run: `npx vitest run`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(today): log activity name, duration and distance`

---

### Task 6: Settings: Activity is renamable and not archivable

**Files:**
- Modify: `frontend/src/screens/settings/SettingsScreen.tsx`
- Test: `frontend/src/screens/settings/SettingsScreen.test.tsx`

- [ ] **Step 1: Write the failing test** `'activity habit can be renamed but has no Archive button'`:
  - Call `ensureActivityHabit()`, then render.
  - `queryByRole('button', { name: 'Archive Activity' })` is null.
  - Renaming to `Sport` persists.
- [ ] **Step 2: Run it and confirm it fails.** Run: `npx vitest run src/screens/settings`. Expected: FAIL (the button exists).
- [ ] **Step 3: Implement.** In `HabitRow`, hide the Archive button when `habit.kind === 'activity'`. The name stays editable, and Workout is unchanged.
- [ ] **Step 4: Run and confirm it passes.** Run the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(settings): Activity habit cannot be archived`

---

### Task 7: History: workout days, week feed, month activities

**Files:**
- Modify: `frontend/src/services/history.ts`, `frontend/src/services/history.test.ts`, `frontend/src/screens/history/WeekView.tsx`, `frontend/src/screens/history/MonthView.tsx`, `frontend/src/screens/history/HistoryScreen.css`
- Test: `frontend/src/screens/history/HistoryScreen.test.tsx`

**Interfaces:**
- Consumes: `formatDuration`, `formatDistance`, `formatKmTotal`, `activityDetail`, `dayMonth`, `weekdayShort` (Task 2 and existing code)
- Produces (`history.ts`):
  - `monthStats(month, habitId, logs, workoutHabitId: string | null, daily, now)`: the `sessions` parameter is **replaced** by `workoutHabitId`. `workouts` is the count of distinct in-month dates with a live, done log of `workoutHabitId`, or 0 when it's null.
  - `type FeedItem = { type: 'session'; date: LocalDate; session: WorkoutSession } | { type: 'activity'; date: LocalDate; log: HabitLog }`
  - `weekFeed(sessions: WorkoutSession[], logs: HabitLog[], activityHabitIds: Set<string>): FeedItem[]`:
    - live sessions keyed by local start date
    - live, done logs of activity habits
    - sorted by date; within a date, sessions by `started_at`, then the activity
  - `monthActivities(month, habitId, logs): { entries: HabitLog[]; totalDistanceM: number; totalMinutes: number }`: live, done, in-month logs sorted by date. The totals sum only measured values.

- [ ] **Step 1: Write the failing tests**
  - history.test:
    - Replace `'counts only ended, live sessions by start date'` with `'workouts counts distinct workout-habit done days'`. A day with a session tick and an activity tick counts 1, and with a null habit id the count is 0.
    - `'weekFeed orders sessions then the activity within a day and skips undone or deleted logs'`
    - `'monthActivities sums only measured values'`
  - HistoryScreen.test:
    - Week view shows the `Run` row with `Wed · 32 min · 5.2 km`.
    - Month view, with Activity selected, shows the `Activities` card with `5 Nov · Swim · 1500 m` and `Total 6.7 km · 1h 37m`.
    - With no entries it shows `No activities this month`.
    - The `Workouts` stat equals the workout days.

- [ ] **Step 2: Run them and confirm they fail.** Run: `npx vitest run src/services/history.test.ts src/screens/history`. Expected: FAIL.
- [ ] **Step 3: Implement**
  - Week card:
    - It renders `weekFeed`. Session rows are unchanged.
    - An activity row is a non-button `div.history-row` showing `<b>{note || habit.name}</b>` and a muted `{weekdayShort(date)}{detail ? ' · ' + detail : ''}`.
    - The empty state shows when the feed is empty.
  - Month view:
    - It passes `habits.find(h => h.kind === 'workout')?.id ?? null`.
    - It renders the Activities card only when `selected.kind === 'activity'`.
    - Each entry line reads `{dayMonth(date)} · {note || habit.name}{detail}`.
    - The total line is built from `formatKmTotal` and `formatDuration`, omitting a part whose total is 0, and the whole line is omitted when both are 0.

- [ ] **Step 4: Run tests and typecheck.** Run: `npx vitest run`, `npx tsc -b`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat(history): activities in week and month, workouts count workout days`

---

### Task 8: Today: step back up to 6 days

**Files:**
- Create: `frontend/src/screens/today/DayNav.tsx`
- Modify: `frontend/src/screens/today/TodayScreen.tsx`, `frontend/src/screens/today/TodayScreen.css`
- Test: `frontend/src/screens/today/TodayScreen.test.tsx`

**Interfaces:**
- Consumes: `useToday(clock)`, `addDays`, `parseLocalDate` (existing); `HabitChecklist`, `SleepNoteCard` (they take `date`)
- Produces:
  - `MAX_DAYS_BACK = 6` (exported from `DayNav.tsx`)
  - `dayTitle(date: LocalDate, today: LocalDate): string` returns `'Today'`, `'Yesterday'`, or the weekday long name (`'Monday'`)
  - `<DayNav date today onChange={(d: LocalDate | null) => void} />`, where `null` means "follow today"

**Labels (tests query by these):** buttons `Previous day`, `Next day`, `Back to today`. The heading text is `dayTitle(...)`.

- [ ] **Step 1: Write the failing tests**
  - `'Previous day shows yesterday and saves a habit tick to that date'`: tick `Stretch`, then assert `habits.logsBetween(yesterday, yesterday)` has it done and today has nothing.
  - `'sleep entered on a past day is saved to that day'`
  - `'Previous day is disabled 6 days back; Next day is disabled on today'`
  - `'a past day hides Start/Quick workout but still shows Resume workout when a session is active'`
  - `'Back to today returns to today'`
  - `'a picked past day survives midnight; following today moves to the new day'`, using a controllable clock as in the existing date-change tests *(Review Focus 6)*
  - `'a picked day that leaves the window clamps to the oldest allowed day'`
  - `'dayTitle'`: `Today`, `Yesterday`, then the weekday name for 2 days back
- [ ] **Step 2: Run them and confirm they fail.** Run: `npx vitest run src/screens/today`. Expected: FAIL.
- [ ] **Step 3: Implement**
  - `TodayScreen` keeps `picked: LocalDate | null`. The viewed date is `picked === null ? today : clamp(picked, addDays(today, -MAX_DAYS_BACK), today)`.
  - Pass the viewed date to both cards. Render the routine actions only when the viewed date is today.
  - Add a `today-header.past` style that colors the title with `var(--accent)`.
- [ ] **Step 4: Run the full gate.** Run: `npx vitest run`, `npx tsc -b`, `npm run build`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat(today): edit the last 7 days with day arrows`

---

## After the last task
- The owner checks it on the iPhone: run `npm run build` and `caddy run`, then reopen the app. They tick Activity, log a swim in m and a run in km, go back a day and tick a missed habit, then check the Week and Month views.
- Use superpowers:finishing-a-development-branch to merge `feat/activity-logging` into `main` locally. Never push.
