# Daily Rep: Frontend Design (v1)

## Intent
A personal calisthenics and daily-habit app that the owner uses **on an iPhone 13 during workouts**. While training it tells them the next exercise, the set number and the target, it times rest and timed holds, and it keeps the screen on. Every day they log sleep, a short note, and a habit checklist. Everything is recorded **exactly as performed** so it can be exported and analyzed later (SQL/pandas on the backend). Deep analysis is not the app's job.

**Roles:** the owner writes the backend (FastAPI + PostgreSQL). This document covers the **frontend**, which Claude builds. The data model and sync contract below are the shared interface.

## Goals
- Run a pre-built routine at the gym with minimal tapping, fully offline.
- Log planned vs actual: real reps, real hold time, real rest time, and swapped exercises.
- Log daily sleep (a number), a note, and yes/no habits.
- See habit, sleep and workout history by week, month and year.
- Sync to the owner's backend when back on home Wi-Fi.

## Non-goals (v1)
- Sound or vibration alerts (not possible in an iOS PWA, and not wanted now).
- Per-exercise progress, personal records or "best set" tracking. **That's what export is for.**
- Streaks.
- Suggesting routine changes after a session. Routines are only ever edited manually.
- Easy-to-hard variation ladders for exercises.
- Multiple users or accounts.

## Anti-goals (a failure even if it "works")
- Losing a logged set because the app was closed, the phone locked, or there was no signal.
- The screen dimming or locking mid-workout.
- A rest or hold timer that drifts or freezes when the phone is backgrounded.
- Any paid service, account or non-open-source dependency.

## Constraints
- **$0 and open source only.** No Apple Developer account, so the app is a **PWA** installed via Safari → Add to Home Screen.
- iPhone 13 on a current iOS (18.4+ needed for wake lock in home-screen apps). No Mac.
- Development on Windows 11.
- Owner's preferences: TDD (Vitest, testing behavior, not implementation), modular design with dependency injection (repositories / services / screens), explicit error handling with meaningful messages, logs with a `[DEBUG]` prefix, a timestamp and the function name, and comments that explain *why*.

## Stack (decided)
React + TypeScript + Vite · React Router · `vite-plugin-pwa` (Workbox) · Dexie (IndexedDB) with `navigator.storage.persist()` · Zustand · Screen Wake Lock API · Vitest + React Testing Library + fake-indexeddb · Recharts (for the History charts). Served over HTTPS from the owner's Windows PC by **Caddy + mkcert**, on the same origin as the API (`/` serves the PWA, `/api/*` goes to FastAPI).

## Screens
Bottom tabs: **Today · Routines · History · Exercises**. A session runs full-screen with no tabs. Dark theme. The approved mockups are in `.superpowers/brainstorm/*/content/layout.html` and `layout-v2.html`.

### Today
- **Daily card:** sleep (hours + minutes, entered manually) and a free-text note for today. Tapping either one edits it.
- **Habit checklist:** one tap toggles a habit done or not done for today. There's a special **Workout** habit that is ticked automatically when a session is finished that day.
- **Start a workout:** a big button for the **next routine in rotation**. Rotation means the routine after the most recently performed one, ordered by `routines.position`, wrapping around at the end. It's worked out from session history, so no extra state is stored. There's also a "Choose another routine" button and a **"Quick workout"** button for freestyle.

### Exercises
- A flat, searchable library. Each exercise has a name, a kind (`reps` or `time`), notes and an optional **photo**, taken with the camera or picked from the photo library.
- Photos are resized on the device to about 800px JPEG before they're stored.

### Routines (editor)
- An ordered list of exercises, each with target sets, target reps (for `reps` kind) or target seconds (for `time` kind), and rest in seconds.
- **Supersets:** select two or more exercises that are next to each other and tap "Group as superset". The group is shown inside an orange box. There's no rest between exercises inside a round. The rest after each round uses the rest value of the group's **last** exercise.
- Exercises can be added, removed and reordered, and supersets can be ungrouped.

### Session (full-screen, screen kept awake)
- **Reps set (screen 2):** exercise photo, name, "Set X of Y", target and rest. A big − / + counter is pre-filled with the target. Then **Swap exercise** and **Done set**. A small "Next" text line sits at the bottom (no photo).
- **Timed hold (screen 3):** tap Start, a big **3-2-1 countdown** plays (3s by default, adjustable to 5 or 10 in settings), then the timer **counts up** with a progress bar toward the target and changes color once it passes the target. Tap **Stop** to log the actual seconds.
- **Rest (screen 4):** starts automatically after Done or Stop. It fills the full screen: a big countdown, **+15s** and **Skip**, then a large **photo of the next exercise** with its name, set number and target in big type. At 0 the background turns green. The next set starts when the user taps. The actual rest time is logged.
- **Swap:** opens the exercise library with search. **Any kind is allowed.** If the new exercise's kind differs (for example reps → hold), the user enters a new target (reps or seconds) on the spot, and that target is stored in the set's `target_*` columns. The choice applies to this set or to the rest of this exercise. The routine itself never changes.
- **Superset order:** A1 → B1 → rest → A2 → B2 → rest, and so on.
- **Finishing:**
  - After the last planned set, a **summary screen** shows duration, sets done and planned vs actual. "Save" ends the session.
  - **Ending early (✕) never ends the workout directly.** It opens a confirm dialog: "End workout? 7 of 15 sets done", with **Continue workout** (the default, larger button) and **End & save**. Only End & save goes to the summary and saves everything logged so far. Tapping outside the dialog means Continue.
  - A session with **at least one logged set** ticks today's Workout habit, whether it was finished or ended early. A session with zero sets is discarded.
- **Quick workout (freestyle):**
  - There's no routine, so `routine_id` and `routine_exercise_id` are null and the targets are null.
  - The user picks an exercise from the library and logs sets with the same reps counter or hold timer (hold: 3-2-1 countdown, then counting up with no target bar).
  - After each set, rest starts with a default rest time (Settings, default 90s). +15s and Skip work as normal.
  - "Next exercise" picks another exercise, and "Finish" opens the summary.

### History
A segmented switch: **Week / Month / Year**.
- **Week:** a grid with habits as rows and Mon–Sun as columns, plus a row of hours slept. That week's sessions are listed below (routine, day, duration).
- **Month:** a calendar for one habit chosen from a dropdown, plus totals for the month: number of workouts, days each habit was done, average sleep.
- **Year:** a strip for each habit (one cell per week, shaded by how many days that habit was done), plus a line chart of average sleep per month.
- Tapping a session opens its detail: every set as logged, including swaps, and planned vs actual.

### Settings (reached from a gear icon)
Hold countdown length · default rest for Quick workout · Export backup (JSON) · managing habits (add, rename, archive; archived habits stay in history) · sync status with a "Sync now" button.

## Data model (shared with the backend)
Every synced table has: `id` (UUID made on the phone), `updated_at` (ISO UTC), `deleted_at` (soft delete). `habit_logs.id` and `daily_logs.id` are UUIDv5 values derived from `(habit_id, date)` and `date`, so two devices that write the same day offline produce the same id and last-write-wins resolves them instead of the server's unique constraint rejecting the sync.

| Table | Columns |
|---|---|
| `exercises` | name, kind (`reps`/`time`), notes, has_photo |
| `routines` | name, position |
| `routine_exercises` | routine_id, exercise_id, position, target_sets, target_reps, target_seconds, rest_seconds, superset_group (nullable; rows that share a value are one superset) |
| `workout_sessions` | routine_id (nullable), started_at, ended_at |
| `set_logs` | session_id, exercise_id (**what was actually done**), routine_exercise_id (the planned slot), set_number, target_reps, target_seconds, reps, duration_seconds, rest_taken_seconds, completed_at |
| `habits` | name, kind (`check` / `workout`), archived, position |
| `habit_logs` | habit_id, date (YYYY-MM-DD local), done. Unique on (habit_id, date) |
| `daily_logs` | date (unique, YYYY-MM-DD local), sleep_minutes, note |

Device-only (not synced): settings and the in-progress session state.

## Sync contract
- `POST /api/sync` body `{ last_synced_at, changes: { <table>: [rows] } }` returns `{ server_time, changes: { <table>: [rows changed since last_synced_at] } }`. The server upserts by `id`, and the newer `updated_at` wins.
- `PUT /api/exercises/{id}/photo` (raw `image/jpeg` body, ≤ 2 MB) and `GET /api/exercises/{id}/photo`.
- `GET /api/export?format=csv|json` is the owner's analysis path. The app doesn't use it.
- **The frontend's TypeScript types are the contract.** The owner builds the backend to match them. The frontend is tested against a mock server until the real backend exists.
- **Sync rules:**
  - The server stores its own `server_updated_at` on every write. "Changed since" is measured by that time, not by the phone's clock.
  - `last_synced_at: null` returns **every row**, so a reinstalled phone restores itself from the server.
  - Soft-deleted rows are returned so deletes spread to the phone. The server doesn't echo back rows the client just pushed.
  - Each sync is **all-or-nothing** (one DB transaction). On failure the server returns 4xx/5xx with `{ "detail": "..." }`, the phone keeps its unsynced rows and retries next time.
- **No auth in v1.** The API is only reachable on the home LAN.
- **Photos:**
  - Uploaded during sync, after the JSON sync succeeds, for each exercise whose local photo hasn't been uploaded yet.
  - On sync, any exercise with `has_photo = true` but no local photo is downloaded with `GET`.
  - Removing a photo sets `has_photo = false`, and the server deletes the file when it receives that change.

## Data semantics (for analysis)
- `rest_taken_seconds` goes on the set **before** the rest. It includes idle time after the countdown hits 0, up to the tap that starts the next set. Inside a superset only the round's last exercise has a value, and the others are 0. The final set of a session is null.
- Supersets: every exercise in a group has the **same number of sets**. The editor enforces this by setting the set count once, on the group.
- A session that crosses midnight belongs to its `started_at` date.
- Un-ticking a habit writes `done = false`. Rows are never deleted for this.

## Hosting setup (part of the plan)
- The PC gets a fixed name: either `<pc-name>.local`, or a DHCP-reserved IP with a mkcert certificate for it. **This must never change after the app is installed**, because iOS ties the app's stored data to the exact address.
- One-time setup: trust the mkcert root certificate on the iPhone.
- Safety net: Settings → **"Export backup (JSON)"** saves all local data to Files, so unsynced data can never be stranded.

## Decisions I made (Claude) that the owner hasn't explicitly confirmed
- Sync runs automatically when the app opens and after a session ends, if the server can be reached, and there's also a manual "Sync now".
- **The in-progress session is saved to IndexedDB after every set.** If iOS kills the app mid-workout, reopening it offers to resume.
- Timers store a start timestamp and compute the time from the clock, so backgrounding doesn't cause drift. The wake lock is re-requested whenever the app becomes visible again.
- "Workout" is a built-in habit (kind `workout`) that can't be checked by hand, can be archived, and is ticked when any session finishes that day.
- The default countdown is 3s and photos are resized to about 800px.
- Dark theme only in v1.

## Left to the builder
Component structure, styling approach, exact visual polish, the test layout, and the folder layout within `frontend/` (following `db/`, `services/`, `screens/`).
