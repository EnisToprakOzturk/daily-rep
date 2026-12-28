# Share a workout or progress as a picture

**Status:** approved 2026-12-28, built 2026-12-28 on feat/share-pictures.
**Mockups:** https://claude.ai/artifact/C7HQGR5bdjsist7QPAe5v2 (private to the owner; looks chosen 2026-12-28)

## Why
The owner wants to show friends how much they worked, and how far a move has come, to give them courage. It must work in WhatsApp and Instagram, cost nothing and upload nothing.

## What happens
1. **Share** sits in three places:
   - **Workout complete**, next to Save. Save stays the bigger button.
   - **A workout in History**, top right.
   - **A move's page** in Progress, top right. There are no share buttons in the Progress lists.
2. **A preview** opens with the picture. Swipe, or tap the dots, for the other look.
3. **Share** opens the phone's share sheet with the picture. Without a share sheet the picture is downloaded.
4. **Back** returns to where you were. On Workout complete, nothing is saved or lost by sharing.

## Which look comes first
Yellow means a new record.

| Opened from | First | Swipe for |
|---|---|---|
| a move opened from **Recent records** | yellow, that record | dark, the line |
| a move opened any other way | dark, the line | yellow, the best |
| a workout with a new record | yellow, big numbers | dark, the body |
| any other workout | dark, the body | yellow, big numbers |

## The workout pictures
Both show the routine name, the date, the time without pauses, the sets, the number of new records (left out when there are none) and the moves in the order they were done. A trophy marks a move with a record. The dark one adds the body with the muscles trained.

- **Records** are counted as on Workout complete. For an older workout: the records it broke on that day.
- **A move's numbers** read as in the app: `4 × 8 · 80 kg`, `3 × 15`, `3 × 45 s`. If the sets differ and the text doesn't fit, it says `4 sets`.
- **Too many moves:** the ones that fit, then "+3 more".
- **Long names** get smaller, then end in "…".

## The progress pictures
**What is measured**

| The move | The line and numbers show |
|---|---|
| weight went up since the start | heaviest weight: `60 → 80 kg`, "20 kg heavier in 12 weeks" |
| weight stayed the same | most reps, or longest hold, at the current weight: `8 → 12 reps` |
| bodyweight | most reps or longest hold: `5 → 12 reps` |

- **The line is the best so far**, so a light day doesn't make it drop. It starts at the first workout that managed any.
- **The weight buttons** on the move's page don't change the picture. It is about the move as a whole.

**Yellow** shows one giant number, the move, and what it was before.
- From Recent records: exactly that record.
- Otherwise: the heaviest weight with the most reps done at it, or the most reps or longest hold for a bodyweight move.
- "New personal best" only if it was set in the last 7 days, the same rule as "New" in the app. Otherwise "Personal best" with its date.

**Only one look**
- Done in one workout only: yellow, "First time".
- No improvement yet: yellow. A flat line would not encourage anyone.

## What is sent
- **Shown:** name, date, time, sets, reps, weights, muscles, records. Weights are the point here, unlike in a shared routine.
- **Never:** notes, exercise photos, habits, sleep, anything from other workouts except the numbers of the same move.

## How it is built
- The picture is 1080 × 1350, a PNG, drawn on a canvas on the phone. The body reuses the shapes of the app's own drawing.
- Three parts, each tested apart: **what to show** (from the existing records and progress code), **drawing it**, and **the preview screen**, shared by all three places.
- The preview shows the finished picture itself, so what you see is what is sent. Both looks are ready before Share is tapped, because the iPhone only opens the share sheet right after a tap.
- Sending reuses `shareFile`, as the exports do.
- The way a move was opened (Recent records or not) travels with the link to its page.
- No new dependency, no database change, no backend change. It works offline.
- If a picture can't be made, the preview says so and Back still works.

## Approaches
| | Good | Bad |
|---|---|---|
| **A. Draw on a canvas (chosen)** | same on every phone, no dependency, offline | every position is written by hand |
| B. Turn the page itself into a picture | could reuse the app's styles | unreliable on iPhone, needs a library |
| C. The user takes a screenshot | nothing to build | shows the app's buttons, long workouts don't fit |

## Order of work
1. Preview, and the workout pictures.
2. The progress pictures.

One branch, `feat/share-pictures`, started after the back buttons are merged. iPhone check before the merge.

## Not included
- Text or a link sent with the picture.
- Choosing colours, or hiding single numbers.
- Pictures of a week or a month.

## It fails if
- "New" stands on a record that isn't recent
- the picture says something else than the app
- sharing from Workout complete loses or saves the workout
- a note or a photo is in the picture

## Improvements after the first look (approved and built 2026-12-28)
Where this differs from the text above, this counts. Mockups: https://claude.ai/artifact/9QLfjcPD9dCFpkSGUTn2Y3 (private to the owner).

**Why:** the title took the room the exercises needed, a new record had no date, and the graph had no numbers.

**Finished workout, both looks**
- Up to 5 exercises: a smaller title than before and big rows. Dark keeps the large body in the middle.
- 6 or more: compact title and numbers. Dark puts the body beside them. About 12 exercises fit, then "+3 more".
- Rows are only bigger when every name and its sets still fit; never smaller than before.

**Record:** its full date with the year stands under "New personal best", "Personal best" and "First time". The line below the move no longer repeats it.

**Progress:** three pictures. Opened normally: line, bars, yellow. From Recent records: yellow, line, bars.
- **Line:** as before, plus the value at every new best.
- **Bars:** one per workout up to the best, from zero. Yellow is a new best, grey is not. Below: "12 workouts · 6 new bests" (the first workout is the start, not a new best).
- **Numbers:** the first and the best always, other new bests where there is room. Every bar has its number when they all fit. Moves without weight show reps or time.
- Dates get a year when the start and the best are in different years.
- Lighter days are visible in the bars. The line still never drops.

**Approaches for the graph**
| | Good | Bad |
|---|---|---|
| **Line with numbers + bars (chosen by the owner)** | the simple climb, and every workout for who wants more | three pictures to swipe |
| Steps with grey dots for light days | both in one picture | the owner preferred the other two |
