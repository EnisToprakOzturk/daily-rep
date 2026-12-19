# Per-side exercises and auto-ending holds: design

Date: 2026-12-19 · Size: small change · Status: approved by owner 2026-12-19

## Intent

Some moves are done one side at a time: pistol squats (10 total = 5 per side), side planks (30 s each side). The owner wants the app to know which exercises are per-side, and timed per-side moves need one timer per side. Separately, a timed hold with a target should end itself at the target instead of waiting for Stop.

## Goals

1. An exercise can be marked **Per side**. The Exercises list shows a **per side** tag on it.
2. **Rep exercises:** the workout flow is unchanged. One counter, and the logged number means *per side* (5 = 5 left + 5 right). The set screen's target line adds "per side" ("5 reps per side"); the owner accepted this.
3. **Timed exercises:** the set runs **Left**, then waits for a tap, then runs **Right**, then rest starts. Each side's time is saved.
4. **Auto-end:** a timed set with a target beeps and ends the moment the target is reached, saving exactly the target. This applies to every timed set with a target, per-side or not.

5. **Beeps audible over music.** The owner hardly hears the countdown while listening to music.

## Non-goals

- Separate left/right counts for rep exercises (owner: not needed).
- Changing quick-workout holds. They have no target, so they count up until Stop as now.
- Remembering on each set whether its exercise was per-side when logged (see the trade-off below).

## Approaches (owner picked B)

How a per-side timed set is stored:
- A. Two log rows per set, tagged left/right. Every reader that counts sets (summary, remaining list, History, Excel, the progress page) would double-count unless fixed.
- ✅ **B. One log row with a second time field.** `duration_seconds` = left side, new `right_duration_seconds` = right side (null otherwise). Set counts stay right everywhere; only the places that display a time learn the second field.

How the right side starts (owner's choice): **it waits for a tap**, not an automatic countdown.

## Design

**Data**
- `exercises.per_side: boolean`, default false.
- `set_logs.right_duration_seconds: integer | null`, default null.
- Frontend: Dexie version 5 backfills both with their defaults. The backfilled values equal the server defaults, so nothing needs to sync. Sync's `fillDefaults` covers both.
- Backend: Alembic migration 0002 adds both columns (server defaults `0`/false and NULL), applied automatically at startup. Pydantic models gain both. `docs/backend-handoff.md` and `types.ts` updated in the same change.
- Trade-off the owner accepted: a rep set doesn't store whether it was per-side. Toggling the exercise later changes how its old sets read.

**Workout flow for a per-side timed set**
```
Set screen "LEFT"  [Start] → 3-2-1 → timer → beep at target (or Stop) → saves left time
Set screen "RIGHT" [Start] → 3-2-1 → timer → beep at target (or Stop) → set logged → rest
```
- The screen labels the side ("Left side" / "Right side").
- Skip on the left side skips the whole set. Back, Swap, pause and Resume work as they do today. Pausing during the right side keeps the left time.
- If the app is killed between the sides, the restored session resumes at the right side with the left time kept: it is part of the saved active session.

**Auto-end**
- When elapsed hold time reaches `targetSeconds`, the app beeps once (a distinct end tone through the existing `beeper`) and completes that side or set with exactly `targetSeconds`.
- Stop before the target still saves the time held.
- If the phone was locked, the side or set completes on wake with the target time, and a beep plays only if the app is visible.

**Beeps over music** (in `services/beeper.ts`)
- Where `navigator.audioSession` exists (iOS 17+ Safari), the beeper sets `navigator.audioSession.type = 'transient'` when it unlocks. iOS then lowers other audio (music) while a beep plays and restores it afterwards. Side effect: beeps also play with the silent switch on. Where the API is missing, nothing changes.
- The tone becomes easier to hear over music. Countdown beep: about 1.5 kHz, a harmonic-rich wave (square or triangle, at a gain that doesn't clip), 0.2 s, near full volume. End-of-hold beep: a distinct two-note tone (`beeper.done()`), played only by auto-end. Rest keeps its 3-2-1 countdown beeps, which get the louder tone.
- Must be confirmed on the iPhone with music playing; the louder tone helps even if ducking isn't available.

**Shown elsewhere**
- Exercise form: a **Per side** checkbox. Exercises list: a **per side** tag.
- Set and summary lines: "5 reps per side"; timed per-side sets show "30 s / 28 s" (left / right).
- History detail and Excel `Sets` sheet: new column `right_duration_seconds`; Excel `Sets` also gets `per_side` (the exercise's current flag).
- Claude JSON: `exercises[].per_side`, and history sets carry `right_seconds` when present. Import accepts an optional `per_side` on items. It only matters for **new** exercises created by the import; existing exercises keep their own flag. `CLAUDE_INSTRUCTIONS` explains that reps and seconds for a per-side exercise mean *each side*. The format stays `daily-rep/1`: every new field is optional.

## Left to the builder

The exact end-tone sound, where the side label sits on the set screen, and test layout (TDD: sessionStore and sequencer tests for the side flow and auto-end, component tests for the screens, a backend test for migration 0002 and round-tripping both fields through sync).
