# Activity logging: design

**Date:** 2026-11-12 · **Status:** approved by owner 2026-11-12

## Intent

The owner sometimes swims, runs or plays tennis. They don't use the app's routines for these, but they still want to record them. They want to tick that they did an activity and write what it was. When they measured it, they also want to add a duration and/or distance. In the owner's words: "we don't need to get complicated."

An activity counts as a workout day. Some days have both a routine session in the morning and a run in the evening.

The owner is sometimes busy and forgets to log. They want to go back and fix **the last seven days** (today plus the six days before) from the Today screen.

## Goals

- On Today, one **Activity** habit row. Ticking it reveals inputs: **name** (free text), optional **duration** (h + m), and optional **distance** (number + km/m switch).
- Ticking Activity also ticks the **Workout** habit for that day.
- History shows activities: in the week list, in a month list with totals, and as a year strip.
- Works offline and syncs like every other row.
- The Today screen can step back up to 6 days with ‹ › arrows. Habits, Activity, sleep and note are all editable for the day shown.

## Non-goals

- More than one activity entry per day. Two activities go in one entry ("Swim + run"), and duration/distance cover the whole entry.
- A list of saved activity names, autocomplete, or remembering a unit per name. The owner picks the unit by hand each time.
- Pace, calories, heart rate, GPS, or charts of distance over time.
- Activities as routine sessions or `set_logs`.
- Editing further back than 6 days, or logging future days.
- Starting or back-dating a routine session for a past day.

## Anti-goals (a failure even if it technically works)

- Unticking an activity removes a Workout tick that a finished session earned.
- An activity name typed offline on two devices splits into two Activity habits, the way Workout once did.
- A swim entered as `1500 m` shows up later as `1.5 km`.
- Old habit logs (from before this change) fail to sync because they're missing the new columns.
- The owner logs on a past day while thinking it's today, or the screen silently jumps days under them.

## Constraints

- Free and open source only. No new dependencies are expected.
- Contract rule (`docs/backend-handoff.md`): change the handoff doc, `frontend/src/db/types.ts` and the pydantic models together. The owner hasn't built the backend yet, so only the doc and `types.ts` change now. The owner adds the columns in B1.
- The server rejects unknown **and missing** columns with 422, so every `habit_logs` row the client sends must carry all the new fields.
- `habit_logs.id` stays `habitLogId(habit_id, date)`, with one row per habit per day. Activity data lives on that row.
- TDD: tests first, focused on behavior. Explicit errors are logged through `logger` (`[DEBUG]`, timestamp, function name).

## Decided by the owner

| Topic | Decision |
|---|---|
| Entry | Tick + write the activity name. Duration and distance are optional because sometimes they're measured and sometimes not. |
| Workout link | Ticking Activity ticks Workout for that day. A morning session and an evening activity on the same day are normal. |
| Distance unit | km or m, picked by hand on each entry. Nothing is remembered per name. |
| Scope of History | Week list, month list with totals, year strip (as proposed and approved). |
| Edit past days | On the Today screen with ‹ › arrows, up to 6 days back (owner: "today screen with arrows is a great solution"). |
| Month "Workouts" number | Counts **workout days**: distinct dates in the month where the Workout habit is done. A morning session plus an evening run is 1. (Today it counts finished sessions.) |

## Data model (contract change)

`habits.kind`: `'check' | 'workout' | 'activity'`.

`habit_logs` gains four columns. They're only meaningful on logs of the `activity` habit, and every other log has the default values:

| Column | Type | Default | Meaning |
|---|---|---|---|
| `note` | `TEXT NOT NULL` | `''` | Activity name as typed, trimmed. Max 60 characters. |
| `duration_minutes` | `INTEGER NULL` | `NULL` | Total minutes, 1–1439. Null means not measured. |
| `distance_m` | `INTEGER NULL` | `NULL` | Distance in whole meters, 1–1,000,000. Null means not measured. |
| `distance_unit` | `TEXT NULL` | `NULL` | `'km'` or `'m'`: how the owner entered it, used for display only. Null exactly when `distance_m` is null. |

`types.ts`:
```ts
export interface Habit extends SyncMeta { name: string; kind: 'check' | 'workout' | 'activity'; archived: boolean; position: number }
export interface HabitLog extends SyncMeta {
  habit_id: string; date: LocalDate; done: boolean;
  note: string; duration_minutes: number | null; distance_m: number | null; distance_unit: 'km' | 'm' | null;
}
```

Server (handoff doc, B1): add the columns with these defaults. Extend the `habits.kind` CHECK to `('check','workout','activity')`. Add `CHECK (distance_unit IN ('km','m'))` and `CHECK ((distance_m IS NULL) = (distance_unit IS NULL))`.

**Existing local rows:** a Dexie `version(2)` upgrade backfills `note: ''`, `duration_minutes: null`, `distance_m: null`, `distance_unit: null` on every `habit_logs` row, **without** marking rows dirty or bumping `updated_at`, because the values are the defaults the server will have too. Every code path that creates a `habit_logs` row (`setDone`, the reconcile merge) writes all four fields. As a safety net, pulled rows that lack a field get the default before they're stored.

## Behavior

### The Activity habit
- `habits.ensureActivityHabit()` creates it if no live `activity` habit exists, the same way as `ensureWorkoutHabit()`: name `Activity`, appended last, inside a transaction. It's called at boot next to `ensureWorkoutHabit()`.
- **Cross-device duplicates:** the existing `reconcileWorkoutHabits()` in `syncService` is generalized to run for each singleton kind (`workout`, `activity`). It keeps the lowest id and moves logs from duplicates and tombstoned habits onto it. When a moved log collides with an existing target log for the same date:
  - `done` is OR-ed, as today.
  - For the activity fields, the target keeps its own values when its `note` is non-empty or it has duration/distance. Otherwise it takes the moved log's values. If the target is a tombstone, the moved log's values win, as `done` already does.
- **Settings:** the Activity habit can be renamed (unlike Workout) but shows **no Archive button**. *(Builder's call: the app has no unarchive, so archiving would be a one-way trap.)* `ensureActivityHabit` still treats an archived activity habit as existing, so a habit archived some other way (an old backup, say) isn't duplicated.
- **Session ticks survive cross-device unticks** *(builder's call, protects anti-goal 1)*: device A can untick Activity, which unticks Workout, after device B finished a session that day but before B's session has reached A. The conditional untick only sees sessions on A's own device, so last-write-wins on the shared Workout log id would keep A's untick. So after `apply()` pulls rows (next to the habit reconcile, same transaction), re-assert Workout `done = true` for every local date that has a finished, live session whose Workout log isn't done. Use the same `after()` timestamping as the merge, and report the written ids so they stay dirty.

### Today
- The Activity row looks like other habit rows. When it's ticked, an inline editor appears below it with **Activity** (text input, placeholder "Swim, run, tennis…"), **Duration** (`h` and `m` number inputs, the same pattern as `SleepNoteCard`), and **Distance** (number input with `inputMode="decimal"` plus a two-option km/m toggle, default **km**).
- Each field saves on blur, like sleep and note. Invalid input shows an inline error under the field and isn't saved:
  - name longer than 60 characters
  - h outside 0–23, m outside 0–59, or both zero with one of them filled
  - distance ≤ 0 or above the cap
  - more than 2 decimals for km, any decimals for m
- Conversion: km → `distance_m = round(km × 1000)`. Display converts back from the stored unit.
- **Tick:** sets the activity log `done = true` and sets the Workout habit's log for the same date `done = true`. Both happen in one Dexie transaction.
- **Untick:** sets `done = false`, clears `note`, `duration_minutes`, `distance_m` and `distance_unit`, and hides the editor. It also sets Workout `done = false` **only if** no finished, live `workout_session` started on that local date. Unticking doesn't ask for confirmation, matching other habits.
- A ticked Activity with an empty name is allowed and shows as "Activity" in History.
- Activity data belongs to the date shown on Today, which can be a past day (see **Day navigation**). All Workout tick rules apply to that date.

### Day navigation (Today screen)
- The header shows `‹  <title> · <date>  ›`, where the title is **Today**, **Yesterday**, or the weekday name for 2–6 days back. The date is formatted like the current label (`Wed 11 Nov`).
- **‹** (`Previous day`) is disabled at 6 days back. **›** (`Next day`) is disabled on today. Both are ≥ 44px.
- On a past day, a **Back to today** button sits under the header, and the header title uses the accent color, so a past day never looks like today.
- `SleepNoteCard` and `HabitChecklist` (with the Activity editor) receive the viewed date. They already take `date` as a prop and key their state by it.
- Starting a workout (Start / Quick workout) lives on the **Routines** screen, not Today (owner request, 2026-11-12). Today shows only **Resume workout**, whenever a session is active, on any day. The Workout row stays automatic (disabled) on every day.
- **Midnight:** the screen state is "follow today" or "a picked date". While following today, it moves to the new day at midnight, as it does now. A picked past date stays put, unless it falls out of the 7-day window, in which case it clamps to the oldest allowed day. *(Builder's call.)*
- The picked day isn't remembered across app launches. The app always opens on today.

### History
- **Month "Workouts" stat:** `monthStats().workouts` becomes the count of distinct dates in the month with a live, done log of the `workout` habit. Sessions, activities and manual ticks all reach it through that habit. If there's no Workout habit, the count is 0. Update the existing test that counts sessions.
- **Week:** the "Workouts this week" card lists sessions and activities together, ordered by date (sessions by `started_at` within a day, then the activity). An activity row isn't tappable and reads `Run` / `Wed · 32 min · 5.2 km`, leaving out parts that weren't measured. The empty state is unchanged: "No workouts this week" when there are neither sessions nor activities. The grid row for the Activity habit works as for any habit.
- **Month:** when the selected habit is the Activity habit, a card **"Activities"** lists that month's entries (`5 Nov · Swim · 1500 m`) with totals at the bottom. The distance total converts everything to km, to 1 decimal, e.g. `Total 23.4 km · 6h 10m`. Every entry is listed, even one with nothing measured. The total line leaves out a part (distance or time) whose total is 0, and is left out entirely when both are 0. With no entries the card says "No activities this month".
- **Year:** the Activity habit gets a strip like any habit. No extra work beyond making sure it isn't filtered out.
- Formatting helpers live in `screens/history/format.ts`:
  - duration `32 min` below 60, `1h 05m` from 60 up
  - distance in the stored unit, km with up to 2 decimals and no trailing zeros (`5.2 km`, `10 km`), m as an integer (`1500 m`)

## Structure (suggested)

- `db/repos/habitRepo.ts`: `ensureActivityHabit()` and `setActivity(date, fields)` / `clearActivity(date)`, so all `habit_logs` writes stay in the repo.
- A small `services/activity.ts` (injected via the container) for the cross-table rules: tick → Workout tick, and untick → conditional Workout untick, which needs `workout_sessions`. The screen calls this service, not two repos.
- `services/history.ts`: pure functions for the week list merge and month activity list/totals, unit-tested like the existing ones.

## Left to the builder

- Exact component split for the Today editor, and the CSS. It must follow the existing dark theme, have 44px touch targets, and fit an iPhone 13 width.
- Whether the km/m toggle is a segmented control or a `<select>`.
- Test file layout and fixtures.
