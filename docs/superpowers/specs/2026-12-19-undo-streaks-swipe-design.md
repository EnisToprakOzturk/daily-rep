# Undo last set, habit streaks, swipe between days

## Why
- **Undo:** a mis-tapped rep count can't be fixed mid-workout. The owner hasn't needed this yet but expects to over time. It must be impossible to trigger by accident.
- **Streaks:** motivation. This is the same reason the Progress page exists.
- **Swipe:** a faster way to move between days on Today. The arrows stay.

## 1. Undo last set
- On the rest screen that follows a logged set, an **"Undo set"** button sits apart from the main buttons (top right, small, secondary style), not next to Next set / Skip.
- **Two taps.**
  - The first tap turns it into **"Tap again to undo"** (red) for 3 seconds. If not tapped again in that time, it goes back to "Undo set".
  - The second tap within the 3 seconds deletes the set (soft delete, like everything else) and returns to that same set's screen with the same target, so it can be logged again.
  - This is the same two-tap idea as Discard in the end dialog.
- It's available for the whole rest, and only for the set just logged: one level of undo.
- A per-side hold is undone as a whole, so both sides go.
- No Undo on the summary screen. The summary already lets you review before Save.

## 2. Habit streaks (Today)
A small 🔥 badge next to the habit name, shown only when the streak is 2 or more.

| Habit kind | Streak | Text |
|---|---|---|
| check, activity | days in a row done | "🔥 12" |
| bad | days since last done (from first tracked day if never done) | "5 days clean" |
| workout | weeks in a row with **4+ workout days** (Mon–Sun) | "🔥 3 wk" plus this week's "2/4" |

- **Today isn't over.**
  - A daily streak counts up to yesterday and adds today once ticked. An unticked today never breaks it.
  - A bad-habit "clean" count includes today unless today is ticked.
- **Workout.** The current week shows progress toward 4, e.g. "2/4", and joins the streak when it reaches 4. An unfinished current week never breaks the streak. A workout day is a day the workout habit is done; two workouts on one day count once.
- **The goal of 4 is fixed in code for now.** If it changes often, a setting can come later.
- Streaks are computed from the logs on the phone. Nothing new is stored and the backend doesn't change.

## 3. Swipe between days (Today)
- A horizontal swipe on the Today screen moves days. **Swipe left = next day, swipe right = previous day.** It uses the same limits as the arrows (today … 6 days back) and does nothing at an edge.
- The arrows stay. Swipe is a shortcut on top of them.
- A swipe counts only if mostly horizontal and at least ~60px, so vertical scrolling and tapping checkboxes never change the day.

## Approaches
- **Undo safety:** two taps with a timeout (chosen) vs. a confirm dialog vs. press-and-hold. Two taps matches Discard, which already exists. A dialog adds a screen mid-rest. Press-and-hold has no visual hint on iPhone.
- **Swipe:** plain touch events (chosen) vs. a gesture library. A one-direction swipe is ~30 lines and needs no dependency.

## Non-goals
Undo more than one set, undo after Save, streaks on History, swipe on other screens.

## Left to the builder
Exact layout and styles, the badge position, and how streak code is split between the service and the view.
