# History: grouped workout page with muscle map

Approved by the owner on 2026-12-27, after trying a mockup.

## Why
Opening a saved workout lists every set on its own row, and superset partners alternate, so the list gets very long.

## Goal
- One row per move, supersets marked by the yellow edge, like the Remaining list and "Workout complete".
- Tap a move to see its sets with target and rest. Every move starts closed.
- "swapped from ..." stays visible without a tap.
- The muscle map and muscle list from "Workout complete" at the bottom, normal size.
- Moves deleted from the library since then still count on the map.

## Not changing
Week, Month and Year views; saved data; how "Workout complete" looks.

## Approaches
1. **Share the grouping and muscle map code between both screens (picked).** They always match.
2. Copy the code into History. Quicker, but the two would drift apart.
3. Reuse the whole "Workout complete" screen. It is tied to the workout in progress and its Save button.

## Constraints
- A workout doesn't store its supersets, so the page shows the routine's grouping as it is now. Items deleted from the
  routine keep the group they had.
- A muscle map failure must never hide the workout.
