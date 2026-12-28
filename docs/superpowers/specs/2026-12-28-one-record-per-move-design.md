# One record per move, and a chart by month, year and all time

Agreed with the owner on 28 December 2026, from an interactive mockup.

## Why
The chart on a move's page showed only the last 12 workouts at one weight, and a value only after a tap. There was no way
to see the whole way up, and a move with weights had a separate chart and record for every weight.

## What counts as a record
- **Bodyweight:** the most reps, or the longest hold.
- **With weight:** the heaviest weight lifted. More reps at the same weight is not a record.
- **A move done both ways** has two records, and buttons to switch. It opens on the way done last (with weight, if both).
- A first time beats nothing. A weight tried for 0 reps was not lifted.
- "Most reps in one workout" is gone.

The same rule feeds the move's page, Recent records, the gains, the workout summary and the shared pictures.

## The chart
- **Month:** the last 30 days, every workout. Opens here, or on the first period that has a workout.
- **Year:** 12 calendar months ending with this one (in March: April to March).
- **All time:** the first workout, then everything after it.
- Year and All time show every workout up to 12. Above that they show the best of each week, month or 3 months: the finest
  one that gives 12 points or fewer. A short, busy history would otherwise shrink to one or two points.
- Numbers stand on the points where they fit: the picked and the newest first, then the first, the records, and the rest.
- "Next" is for reps and seconds only: the app can't know which weights somebody has.

## Approaches
- **One record per way (chosen):** fewer rules, one chart.
- A record per weight, as before: rewards more reps at a weight, but needs a chart for each.

## Taking it back
Records are never stored, only derived from the logged sets. Reverting the pull request brings the old ones back.
