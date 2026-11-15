# Workout tweaks and bad habits: design

**Date:** 2026-11-15 · **Status:** approaches approved by owner 2026-11-15 ("a option for bad habits, a option for pause as well. you can start building")

Two independent pieces, built in this order: **Part 1 workout tweaks**, then **Part 2 bad habits**. Calls marked *(Claude's call)* were not discussed with the owner and can be overridden.

---

## Part 1: Workout tweaks

### Intent

While testing on the iPhone, the owner found the workout screen missing a few things: they can't see what's left during rest, can't pause, miss the end of countdowns without looking, have to tap to leave a finished rest, hit "Swap exercise" by mistake when aiming for "Done set", and can't skip a set.

### Goals (owner's words in quotes)

1. **Coming up list during rest**: "show coming up list if i press it". Collapsed by default.
2. **Pause / resume**: works on any workout screen, "not just time i can pause during a rep exercise". Paused time does not count in the workout's length: "that is the main purpose".
3. **Beep for the last 3 seconds of countdowns**: rest countdown and the 3-2-1 before a timed hold.
4. **Rest over → next set starts**: no overtime, no "Start next set" tap. A timed next exercise goes straight into its 3-2-1 countdown.
5. **Stop mis-tapping Swap**: move Swap away from Done set; a clear Back at the top of the swap sheet.
6. **Skip set**: drops the set without logging it and goes straight to the next set, no rest.

### Non-goals

- A sound on/off setting, choice of sounds, or voice cues. The phone's silent switch is the off switch.
- Pause history (when/how often you paused). Only the total paused time is kept.
- Undo for Done set or Skip set.
- Auto-advancing rest in a **quick** workout *(Claude's call: quick rest ends in a choice — next set, next exercise or finish — so there is nothing to auto-start)*. Quick rest keeps its current overtime behaviour.
- Skip set in a quick workout (no planned sets to skip; "Next exercise" already covers it).

### Anti-goals

- Paused minutes show up in the workout's length in Summary or History.
- A rest or hold timer keeps running (or jumps) across a pause.
- The app killed while paused comes back unpaused with the pause counted as workout time.
- Old session rows fail to sync because they lack the new column.
- A beep plays while paused, or plays twice for the same second.
- Auto-advance after the phone was locked starts a hold whose countdown already "happened" in the background.

### Constraints

- Free and open source, no new dependencies. Sounds are generated with the Web Audio API (no audio files).
- Contract rule: `docs/backend-handoff.md` and `frontend/src/db/types.ts` change together; the server rejects missing columns with 422, so every pushed `workout_sessions` row must carry the new column.
- All timers are derived from wall-clock timestamps (`services/timer.ts`); keep it that way.
- TDD, behaviour-focused tests; errors logged through `logger`.

### Approaches (pause)

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Shift the clocks on resume: move `rest.startedAt` / `hold.startedAt` forward by the pause length and add it to a `paused_seconds` total on the session. | Timer maths untouched; one new column. |
| B | A `pauses` table, one row per pause. | Per-pause history nobody asked for; a new synced table. |

### Design

**Pause**
- A pause button (⏸) in the session header, next to ✕, in every active mode (`set`, `hold`, `rest`, `pick-exercise`).
- Paused shows a full-screen overlay: "Paused", the time paused so far, a big **Resume** button and an **End workout** button.
- Store gets `pausedAt: number | null` and `pausedMs: number`. While paused, every action except resume and end throws a `ValidationError`.
- Resume: `len = now - pausedAt`; shift `rest.startedAt` and `hold.startedAt` by `len`; `pausedMs += len`; `pausedAt = null`.
- End while paused: resume first (so the pause is counted), then the normal end confirmation. Cancelling it returns to the running workout, not the pause *(Claude's call: simpler, and Resume is one tap away)*.
- `pausedAt` and `pausedMs` go into the `active_session` snapshot. A killed app reopens still paused; the whole time since `pausedAt` counts as paused. Old snapshots without these fields read as not paused, 0 ms.
- Contract: `workout_sessions.paused_seconds integer NOT NULL DEFAULT 0`. Saved by `save()` as `round(pausedMs / 1000)` together with `ended_at`. Local Dexie upgrade fills `0` on old rows; sync push fills a missing value with `0` (same pattern as `EMPTY_ACTIVITY`).
- Workout length everywhere = `ended_at - started_at - paused_seconds` (SummaryView, SessionDetail, WeekView).

**Beeps**
- A short beep at 3, 2 and 1 seconds left of every rest countdown (routine and quick) and of the hold's 3-2-1 countdown.
- Each second beeps at most once, never while paused, never during overtime.
- `navigator.vibrate(100)` alongside when the browser has it (Android; iPhone Safari ignores it).
- iOS only plays Web Audio after a user tap, so the audio context is created/resumed on the first tap of the workout (start, Done set, Start hold, etc.).
- A `beeper` service injected through the services container, so tests use a fake.

**Rest over → next set**
- Routine workouts: when the rest reaches 0, the store moves to the next set by itself. The overtime "+0:05" display and the "Start next set" button go away; "+15s" and "Skip" stay.
- If the next step is timed, it goes straight into `hold` with the 3-2-1 countdown starting **at that moment** (never backdated).
- If the app was in the background or reopened after the rest ended, it advances when it is next on screen.
- `rest_taken_seconds` is still measured as now − rest start (≈ planned rest plus any +15s, minus pauses).

**Coming up list**
- On the routine rest screen, under "Up next": a button "Show remaining (N sets)". Tapping expands a list of the steps after the upcoming one; consecutive sets of the same exercise are grouped: `Squat · sets 2–4 of 4 · 10 reps`. Tap again to hide. Collapsed each new rest *(Claude's call)*.

**Swap and Skip placement**
```
 3 / 12                       ⏸  ✕
 [photo]
 Push-ups
 Set 2 of 3
 [⇄ Swap]          [⤼ Skip set]     ← small row, far from Done set
       −    12    +
 ┌──────────────────────────────┐
 │           Done set           │
 └──────────────────────────────┘
 NEXT  Squat 3 × 10
```
- On SetView and HoldView (not while a hold is running), Swap moves up to a small row under the set label, next to Skip set. The old Swap link between the counter and Done set is removed.
- Swap sheet gets a "‹ Back" button at its top-left; Cancel at the bottom stays.

**Skip set**
- Routine only, in `set` mode (reps, or timed before Start). Nothing is logged; `index + 1`; next step opens in `set` mode with no rest (a timed one waits for Start).
- Skipping the last step ends the workout (summary, `endedAt` = now). If nothing was logged at all, Save already discards the empty session.
- No confirmation *(Claude's call: moved away from Done set, so mis-taps should be rare)*.

---

## Part 2: Bad habits

### Intent

The owner wants to track bad habits like smoking or drinking alcohol to "see how often it happens", shown in red on the Today screen. They picked the **slip log** pattern: tick the day it happened.

### Goals

- A habit can be created as a **bad habit**.
- Today shows bad habits in their own **"Bad habits"** group below Habits, names in red, each with a checkbox (ticked = it happened that day) and a "last: N days ago" line.
- History shows bad-habit days in red: Week grid, Month calendar ("Smoking: 4 / 15 days"), Year strip.
- Syncs and edits the last 7 days like any habit.

### Non-goals

- Counts (how many cigarettes/drinks), cravings, notes, money saved.
- A "days clean" streak as a headline; only the small "last: N days ago" line.
- Turning an existing habit into a bad one or back. Archive and re-create instead.

### Anti-goals

- A bad habit appears in the good Habits list, or in green.
- Ticking a bad habit ticks Workout or affects anything else.

### Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | New habit kind `'bad'`. | Reuses habits end to end (create, archive, sync, history). Contract changes by one allowed value. |
| B | A separate slips table and screen. | Duplicates everything habits already do. |

### Design

- Contract: `habits.kind` gains `'bad'`: `CHECK kind IN ('check','workout','activity','bad')`; `types.ts` `Habit['kind']` likewise; `v_habit_days.kind` can be `bad`.
- `habitRepo.create(name, kind: 'check' | 'bad' = 'check')`.
- Settings → add habit: a "Bad habit" checkbox next to the name field. Bad habits are listed with a red "bad" tag; rename and archive work as for any habit.
- Today: `HabitChecklist` splits the list; bad habits render in a second section titled "Bad habits" with red names. The line under each: `last: today` / `last: yesterday` / `last: N days ago` / `never`, counted from the day being viewed, from that habit's most recent `done` log on or before it.
- History: cells/days for a `'bad'` habit use a red "done" colour class instead of the normal one. Labels unchanged.

### Left to the builder

Exact CSS colours (use the existing `--warn` red), test file layout, how the "last" lookup is queried (a repo method is fine).
