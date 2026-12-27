# A weight per routine

Approved by the owner on 2026-12-27. Sharing routines, workouts and progress comes next, as its own project.

## Why
The owner does the same exercise in different workouts at different weights. Today an exercise has one weight, so
changing it on Light Day also changes Heavy Day.

## Goals
- Each routine remembers its own weight for each of its moves.
- Changing a weight in one routine never changes another routine.
- Progress shows the weight the owner really works at, not the one from the latest light day.

## Not doing
- No linked weights between routines. The owner chose separate, knowing a change is then made in each routine.
- No weight per set in the plan. Adding the move twice covers a heavy set followed by lighter ones.
- No sharing features, and no change to saved workouts: every set already stores the weight lifted.

## It has failed if
- a routine's weight changes without the owner changing it there
- anyone's current weights are lost or reset by the update, a sync or a restore
- a set is lost or saved with a different weight than the screen showed

## Approaches
1. **Save the weight on the routine's move, next to sets, reps and rest (picked).** Can be planned in the editor,
   changed mid-workout and set by an import. Costs a database change on the phone and the PC.
2. Remember the last weight lifted in that routine. No database change, but a planned weight has nowhere to live, and
   one light day becomes the next starting weight.
3. Two exercises, "Bench heavy" and "Bench light". Works today, but splits history and records.

## How it behaves
**Which weight counts.** `routine_exercises` gains `weight_kg` (number or null).
- The exercise still decides whether a move uses a weight at all. If its own `weight_kg` is null, no weight is shown or
  saved, whatever the routine row holds.
- Otherwise the routine row's weight counts. If that is null, the exercise's own weight is used.
- A null row must never follow a later change. Whenever an exercise's own weight changes, its rows without a weight are
  first saved with the weight they showed. If the exercise was bodyweight before, they get the new one.
- The row owns the weight, so the same exercise can be in one routine any number of times, each with its own weight.

**The exercise's own weight** is the starting weight when the move is added to a routine, and the weight for quick
workouts. Editing it leaves routines that have their own weight alone. The exercise form calls it "Starting weight".

**Routine editor.** The Kg field changes only that row. Adding a move copies the exercise's own weight into the row, and
so does adding an example routine.

**During a workout.** − / + and typing change the routine row, so the new weight holds for later sets and for the next
time this routine is done. As today, it stays changed if the workout is discarded.
- Quick workouts read and write the exercise's own weight.
- A swapped-in move reads and writes its own exercise weight. The routine row keeps its weight for next time.
- If the row was deleted meanwhile (another phone synced), the exercise's own weight is used and the set is still saved.
- Done always saves the weight on screen, also right after quick taps, and also when a sync changes or deletes the row
  while the set is showing. A synced change shows from the next set.

**First weight on a gym starter move.** Those start at 0 kg ("set your weight"). While an exercise's own weight is 0,
the first weight above 0 set in a routine is also saved as its own weight. Other routines don't change. In a workout that
happens when the set is saved, not on each tap, or stepping from 0 up to 60 would save 2.5.

## Existing data
- **Update:** the phone gives each existing routine row its exercise's current weight, so nothing looks different
  afterwards. The PC only adds the empty field and copies nothing; the weights reach it from the phone.
- **With a PC:** the phone first gets the PC's changes, then fills only the rows that still have no weight, and syncs
  them. Until then those rows show the exercise's own weight. So a weight changed on a phone still running the old
  version reaches the routines when that phone updates.
- **Two phones:** a weight already saved on a routine beats a copied one, also when it was set earlier and syncs later. So
  a copy counts as only just newer than the row it fills, not as an edit made now. While rows lack a weight, the phone
  asks the PC for everything, and rows it has just sent wait for the next sync.
- **A phone still on the old version** sends rows without the new field. The PC accepts them. A row that arrives without
  a weight never removes the weight the PC has.
- **Restoring an older backup:** rows without the field get the weight of their exercise in that backup.
- **A workout in progress** during the update carries on.

## AI export and import
The format stays `daily-rep/1`; older texts still import.
- Export adds `weight_kg` to each exercise inside a routine. The instructions say a weight belongs to that routine only.
- Import saves a given weight on the new routine's row. With none given, the row gets the exercise's own weight.
- Existing exercises keep their own weight, and existing routines are untouched.
- One exercise with different weights is now allowed, in one routine or several, so that error goes away.
- A new exercise takes the first weight given for it as its own weight.
- Import never turns a bodyweight exercise into a weighted one: the owner keeps "Pull-up" and "Weighted pull-up" as two
  exercises. A weight given for an existing bodyweight exercise is left out, and the review screen says so before
  importing: "Pull-up is bodyweight, so 10 kg was left out." A weight of 0 is left out without a message.
- The instructions tell the AI to use a separate exercise, such as "Weighted pull-up", to add weight to a bodyweight one.
- The review screen's "Weight changes" list goes, because an import no longer changes any existing weight.

## Progress
The current weight decides the headline and trend in the list, and which weight a move's page opens on ("now"). It is
the heaviest set of the latest workout with that move, today.

New rule: take the workouts with the move from the 28 days up to and including its latest one. Keep the latest per
routine (all quick workouts count as one routine). The heaviest set among those is the current weight.

| Workouts | Now shows |
|---|---|
| Heavy Day 80 on Monday, Light Day 60 on Wednesday | 80 |
| then Heavy Day at 75 | 75 |
| Heavy Day not done for over 4 weeks, Light Day 60 | 60 |

Counting back from the latest workout, not from today, means a break from training changes nothing. Records, gains and
charts stay as they are.

## Left to the builder
Names, file layout, how the copy is marked for sync, and the exact short wording. Keep on-screen text to a minimum.
The phone's database version stays at 5, because `docs/rollback.md` forbids changing it: like the muscle fields, a missing
weight is read as "none" and filled in later. Follow the existing patterns: tests first, a new Alembic migration that is safe to run again after
a power cut, and defaults filled on sync. Update `README.md` and `docs/ai.md`, which describe one weight per exercise.

## Calls made while writing, not discussed with the owner
- the "Starting weight" label
- saving the first weight on a 0 kg starter move as its own weight
- quick workouts counting as one routine in Progress
- with two phones, a weight already saved on a routine beating one copied during the update
- a synced change showing from the next set, never in the middle of one
