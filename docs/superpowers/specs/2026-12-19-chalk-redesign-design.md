# Redesign: "chalk on the mat"

## Why
The old look (near-black, one acid green, all-caps labels, identical grey cards) read as a generic template and said nothing about calisthenics. Mockups and the owner's approval are on the design canvas (private artifact "Daily Rep redesign: before and after").

## Decided
- **Palette** (tokens in `frontend/src/theme.css`): mat #17191C, rack #23272C, line #2E3338, chalk #ECE8DF, dust #8B9096, grip yellow #E8C547, slip red #E5484D.
  - Meaning, not decoration: **chalk = done** (filled checkboxes, done days, done sets, primary buttons); **yellow = now** (today, current set, active tab, records); **red = slips** (bad habits) and errors.
- **Type:** Big Shoulders Display (OFL, bundled via @fontsource, cached by the service worker for offline use) for screen titles and big numbers; the system font for everything else.
- **Workout set:** rep count ~120px in the display face, −/+ beside it, chalk "Log N reps" button (says what it saves), set bars (done / now / to go), plain "Next: rest 90s, then **Dips** 3 × 10" line, SVG pause/end icons.
- **Today:** big day title with the date under it; habits as flat rows (30px chalk checkboxes), Workout shows chalk tally marks toward 4 plus "Ticks itself after a workout"; streaks in words ("3 days in a row", "2 weeks in a row", "2 days clean"); sleep/note fields; a Monday-first "This week" grid (filled = done, red = slip, yellow ring = the day on screen, small dot = still to come).
- **Copy:** no all-caps labels, no emoji (trophies are a line icon), sentence case.

## Non-goals
No change to data, sync or what is counted. Exercise movement images are on hold while the owner researches (own video/photo styles were tried; see memory).
