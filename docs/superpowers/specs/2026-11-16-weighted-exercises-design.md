# Weighted exercises — design (short)

## Intent
Some moves are done with extra weight (weighted pull-ups, dips, planks). The user wants to set a
default weight on the exercise and change it mid-workout when the real load differs, with the
change remembered for next time.

## Goals
- Optional default weight on an exercise (kg). Empty = unweighted; those exercises look exactly as today.
- On the set screen (reps) and hold screen (time) of a weighted exercise: a weight control, − / + in
  2.5 kg steps, and tap-to-type for any value.
- Every logged set records the weight actually used.
- Summary and History show it: `8 reps @ 12.5 kg`, `40s @ 10 kg`.

## Non-goals
- lb / unit switching. Per-routine-item weights. Progression suggestions or charts.

## Approaches (user picked A)
- **A. Change carries forward and updates the exercise default** — picked. Matches how load
  progresses; cost: a one-off lighter set also lowers next workout's start.
- B. Carries forward this workout only — default edited by hand in the form.
- C. Change applies to that single set only — re-entering every set.

## Design
- Contract: `Exercise.weight_kg: number | null`, `SetLog.weight_kg: number | null` (default null).
  Backend needs both columns (nullable numeric); noted in `docs/backend-handoff.md`.
- Dexie v4: backfill `weight_kg = null` on both tables (equals server default → no sync needed).
- ExerciseForm: optional "Weight (kg)" number field; blank → null; must be ≥ 0.
- Session: the weight control's starting value is the exercise's `weight_kg`. On Done set / hold end,
  the set is logged with the shown weight, and if it differs from the exercise default the exercise
  row is updated (that is how the change carries to later sets and the next workout).
- A weight of 0 is allowed (bodyweight set of a normally weighted move) and logged as 0, not null.
- Swap to a weighted exercise uses that exercise's default.

## Left to the builder
Exact layout of the weight control on the set/hold screens (small, under the target line, away from
the Done button — same reasoning as SetTools).
