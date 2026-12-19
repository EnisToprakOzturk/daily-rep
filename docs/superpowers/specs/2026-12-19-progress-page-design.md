# Progress page and personal records — design

Status: approved by owner 2026-12-19
Mockups (session only): `.superpowers/brainstorm/770-1797686228/content/where.html`, `detail-and-summary.html`, `weighted.html` (owner picked A), `weighted-switch.html` (owner picked 1, without the "next" card)

## Intent

The owner wants to **see their progress and feel motivated**: how far each exercise has come, and a moment of celebration when they beat themselves. It is **not** a planning tool. It doesn't suggest what to do next workout.

Inspiration the owner supplied (in `Desktop/daily-rep-design`):
- **yellowdude:** a per-exercise Progress view with the best set, All / Bodyweight / Weighted filters, and a "best set, last 12 sessions" bar chart.
- **Giri Gains:** a workout card with "🏆 3 new records" and a trophy next to the exercise.

## Goals

1. **Progress tab.** A new fifth tab, **Progress**, gives an at-a-glance overview: recent records first, then every exercise with its best and a small trend.
2. **Exercise detail.** Tapping an exercise opens its records, weight filters, and a chart of the best set per workout.
3. **Records on the summary.** The end-of-workout summary celebrates records beaten in that workout.

## Non-goals

- Suggestions or targets for the next workout.
- Total kg lifted or "volume". The owner finds it misleading.
- Body-weight tracking, habit charts, or a shareable image card.
- Editing or deleting records. Records are always derived from logged sets.

## Anti-goals (what would make it a failure even if it works)

- **Trophy spam.** Trophies must mean something: no trophy for a first-ever attempt, none for a tie.
- **Misleading comparisons.** 5 reps at 20 kg must never read as a step down from 12 bodyweight reps. Reps are compared within the same weight, and trends only ever show one weight at a time.

## Constraints

- Free and open source only. Recharts is already a dependency (used in `screens/history/YearView.tsx`), and there are no new dependencies.
- Works offline and away from home. No backend or sync changes.
- The owner wiped their data on 2026-12-19, so charts will be sparse at first. Empty states must read well.
- Project conventions apply:
  - TDD
  - `[DEBUG]` timestamped logger
  - readable error messages
  - comments explain why
  - dependency injection through `AppServices`

## Approaches considered

1. **The phone derives records on demand from the sets it already stores.** ← **chosen by the owner**
   - Works anywhere, needs no new data, and records can never disagree with history.
   - The cost is a computation each time the page opens. That's trivial at this data size: years of sets are tens of thousands of rows.
2. **Store records as their own synced rows.**
   - Slightly faster.
   - But it's a second copy of the same facts that can drift after a deleted workout or a backup restore, and it needs sync and contract changes on both sides.
3. **The PC backend computes the records.**
   - Breaks whenever the owner is away from home or the PC is off.

## What counts as a record (owner-approved)

Per exercise, using **finished, non-deleted** workouts (`ended_at` set, `deleted_at` null) and **non-deleted** sets.

| Record | Applies to | Value |
|---|---|---|
| Most reps in one set, **per weight** | reps exercises | the set's `reps` |
| Longest hold, **per weight** | timed exercises | the set's hold seconds (see per-side below) |
| Heaviest weight | any exercise with a weight > 0 | max `weight_kg` |
| Most in one workout | any | the sum over that workout's sets of reps, or hold seconds |

Definitions and the calls the owner agreed to:
- **Weight bucket.** `weight_kg` null or 0 → **Bodyweight**. Otherwise one bucket per exact weight (10 kg, 12.5 kg, 20 kg …). Heaviest weight only counts values > 0.
  - *My call:* 0 kg is grouped with bodyweight. Both mean "no added load", so treating them as different buckets would split one history in two.
- **Per-side holds.** The value is the **weaker side**, `min(duration_seconds, right_duration_seconds)`. When `right_duration_seconds` is null, it's `duration_seconds`. Per-side rep sets just use `reps` (accepted trade-off from the per-side spec).
- **Most in one workout, per-side holds.** The total adds **both sides**, left + right. *My call:* the workout summary's existing "Hold seconds" stat adds both sides too, so the owner never sees two different totals for the same workout. Only the best-set value uses the weaker side.
- **Kind.** Use the exercise's current `kind`. A set with `reps` not null counts as reps; a set with `duration_seconds` not null counts as time. Sets whose value doesn't match the exercise's kind are ignored. That can only happen after a kind change; it's rare and keeps the charts honest.
- **Swapped sets** count for the exercise actually done (`set_logs.exercise_id`). Quick workouts count. Skipped sets don't exist as rows, so they never count.
- **A new record** means a workout's best for a record type is **strictly greater** than the best from all earlier workouts.
  - **No trophy** when there is no earlier value for that record. That covers the first time the exercise is done, and the first time at a given weight. Exception: moving to a new, heavier weight *is* a Heaviest-weight record if a weight > 0 had been used before.
  - *My call:* the first-ever weighted set (from bodyweight to 10 kg) is not a Heaviest-weight trophy, because there was no earlier weight to beat. This is the same no-first-time rule.
- **One record per type per workout.** Beating 11 with 12 and then 13 in the same workout is one record, "13 (was 11)".
- **"Earlier"** means workouts that started before this one (`started_at`). Ties on `started_at` are broken by `id`, so the result is stable.

## Screens

### Progress tab (`/progress`)

Tab order: **Today · History · Progress · Routines · Exercises**. The tab is hidden during a workout, like the others.

```
Progress
┌ 🏆 2 new records this week ┐   ← only when ≥ 1 record in the last 7 days (rolling, local time)
Recent records
  Pull-up   12 reps · bodyweight · 3 Jan   🏆
  Plank     1:30 longest hold · 2 Jan      🏆
All exercises
  Dips              Best 15 reps          ▁▃▅▇█
  Weighted pull-up  Best 3 reps @ 10 kg   ▃▃█      ← current weight only
```

- **Recent records:** the 5 most recent record events, newest first. All four record types count, both here and in the 7-day banner. *My call:* this keeps the banner's number consistent with the summary's count.
  - Each shows the exercise, the value with its record type and weight, and the local date.
  - Tapping one opens that exercise's detail.
- **All exercises:** every **live** exercise with at least one counted set, most recently done first.
  - **Current weight (owner's choice).** An exercise's *current weight* is the bucket of the heaviest set in the most recent workout that contains it. The headline and trend only look at the current weight, so moving up a weight never reads as a drop.
    - The owner plans to keep bodyweight and weighted versions as separate exercises (e.g. "Pull-up" and "Weighted pull-up"). Mixed buckets in one exercise still work through this rule.
  - **Headline for reps exercises:** "Best N reps" at the current weight. When the current weight is > 0, add " @ W kg".
  - **Headline for timed exercises:** "Longest m:ss" or "Ns" at the current weight. When it's > 0, add " @ W kg".
  - **Trend:** a small sparkline of the best-set value at the current weight, for the last 8 workouts that have sets at that weight.
- **Empty state** (no counted sets): "Finish a workout to see your progress here."
- **Deleted exercises** don't appear, but their sets still exist in history. *My call.*

### Exercise detail (`/progress/:exerciseId`)

```
‹ Progress
Weighted pull-up
Records
  Most reps · 5 kg               8
  Most reps · 10 kg              3 🏆   ← 🏆 when that record was set in the last 7 days
  Heaviest weight             10 kg
  Most reps in one workout      21
Weights you've used                      ← only when the exercise has 2+ buckets
 ┌──────┐ ┌──────────────┐
 │ 5 kg │ │    10 kg     │               ← cards, ascending; current weight selected by default
 │best 8│ │ best 3 · now │
 └──────┘ └──────────────┘
Reps at 10 kg · last 12
  ▆ ▆ █🏆
Tap a bar → "10 Jan · 3 reps · 10 kg"
```

- **Records list:**
  - Bucket records are ordered Bodyweight first, then by weight ascending, followed by Heaviest weight and Most in one workout.
  - Labels for timed exercises: "Longest hold · …" and "Most seconds in one workout".
- **Weight cards (owner's choice, from mockup "weighted-switch", option 1).**
  - One card per bucket used, ascending: "Bodyweight" first, then each weight. Each card shows the bucket and its best ("best 8", or "best 1:30" for holds).
  - The current weight's card is marked "now" and selected when the screen opens. Tapping a card selects it.
  - Cards are hidden when the exercise has only one bucket. The chart then just shows that bucket.
  - There is no "All" view and no "next weight" card (the owner declined both).
- **Chart:**
  - One bar per workout for the last 12 workouts with sets in the selected bucket, oldest left. Title: "Reps at 10 kg", "Reps · bodyweight", or "Hold at …" for timed exercises.
  - Bar height is the best-set value in that workout within the bucket. Colour: green `--accent` for bodyweight, purple `#a78bfa` for weighted.
  - A 🏆 sits on bars where that workout set the bucket's "Most reps" or "Longest hold" record.
  - Tapping a bar shows a line under the chart: local date · value · bucket.
- **Navigation:** an unknown or deleted exercise id shows "This exercise no longer exists." with a Back link. Back returns to `/progress`.

### Workout summary (existing `SummaryView`)

```
Workout complete
42:10  14 sets  96 / 100 reps
🏆 2 new records                         ← only when ≥ 1
Pull-up   12 · 10 · 9 reps 🏆
Dips      3 × 12 reps
Plank     2 × 1:30 🏆
🏆 Pull-up: 12 reps (was 11) · Plank: 1:30 (was 1:15)
[Save]
```

- Compares this workout's sets against **all earlier finished workouts**. The current session isn't ended yet while the summary shows, so it's excluded by id.
- **The banner count** is the number of records beaten, counting each record type per exercise once.
- **A 🏆 appears on each move row** whose exercise beat any record.
- **The detail line** lists each record as "<Exercise>: <value> (was <previous>)". Value formats:
  - "12 reps"
  - "9 reps @ 10 kg"
  - "1:30" for holds ≥ 60 s, "45s" below that
  - "20 kg heaviest"
  - "41 reps in one workout"
- **No records → nothing new shows.** The summary looks exactly as it does today.
- **If records fail to load**, log the error and show the summary without them. The workout's own data must never be blocked by records.

## Formatting

- **Durations:** `m:ss` at 60 s or more, `Ns` below that.
- **Weights:** use the existing `lib/weight` formatting, e.g. "12.5 kg".
- **Dates:** local, short, e.g. "3 Jan".

## Architecture

- **A pure module `frontend/src/services/progress/`** with no React and no Dexie. It takes plain arrays: exercises, sessions and sets. It returns:
  - per-exercise summaries (headline, sparkline values, last done)
  - per-exercise detail (records, buckets, chart bars with record flags)
  - the record events across all exercises (for the Recent list and the 7-day banner)
  - `recordsBeatenIn(sessionId, …)` for the summary, as `{ exerciseId, label, value, previous }[]`

  Everything is unit-tested here. This is where the rules above live.
- **A small data loader** reads live exercises, finished sessions and live sets from Dexie in one go. It's either a repo method or a `progress` service in `AppServices` (builder's choice, following existing patterns). The screens and `SummaryView` call it.
- **Screens:** `frontend/src/screens/progress/ProgressScreen.tsx` and `ExerciseProgress.tsx`, plus routes in `App.tsx` and the tab in `TABS`.
- **Charts:** Recharts for the detail bar chart. The sparkline may be Recharts or plain CSS bars; builder's choice, whichever is simpler to test.

## Left to the builder

- Exact CSS and spacing, matched to the existing dark theme (`--bg`, `--surface`, `--accent`, `--muted`).
- Whether the "tap a bar" readout is a Recharts tooltip or a line below the chart. It must work with a tap on iPhone.
- Internal function names and file split inside `services/progress/`.
