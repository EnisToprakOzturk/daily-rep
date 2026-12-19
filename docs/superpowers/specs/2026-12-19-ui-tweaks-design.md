# UI tweaks: icon tab bar + year view polish

## Why
The owner finds the five-word bottom menu crowded, with an empty band under it on the iPhone. The History → Year habit strips are hard to read: you can't tell where the months are.

## Decided (from the mockups)
- **Tab bar, option A.** Keep all 5 tabs (Today · History · Progress · Routines · Exercises). Each tab gets a line icon (home, calendar, bar chart, list, dumbbell) above a small label (~10px). The bar is ~50px tall and still pads for the home indicator, so the icons fill the bar and the band below reads as part of it. Active tab: green icon and label.
- **Fallback, option B.** If A feels too tight on the phone, go to 4 tabs and move Exercises to a button on Routines. This is a separate later change, made only if the owner asks.
- **Year view polish:**
  - month letters J F M A M J J A S O N D under the strips
  - a "less ▢▢▢▢ more · each square = one week" key
  - "N active weeks" on the right of each habit name, where an active week means at least 1 day done in that week
  - The key uses green. Bad habits keep their red strips.

## Approaches
- **Icons:** inline SVG components in the repo (chosen) vs. an icon package. Inline needs no dependency and keeps everything free and offline. Five icons don't justify a package.
- **Month labels:** evenly spaced letters (chosen) vs. letters placed at each month's exact first week. Weeks are about 4.3 per month, so even spacing is close enough at this size and much simpler.

## Non-goals
No change to what the strips count, how habits are stored, or which tabs exist.

## Left to the builder
Exact icon paths, spacing, and accessible names. Icons are decorative (aria-hidden) and the link name stays the label, so existing tests and screen readers are unchanged.

## Follow-up (2026-12-19): option B adopted + bottom gap
- The owner's screenshot showed the bar still had a dead band, so option B is now in: 4 tabs (Today · History · Progress · Routines). Exercises opens from an "Exercises" button on the Routines header and has a "‹ Routines" back link. The Routines tab stays lit on /exercises.
- Bar: 56px tall, 26px icons, 11px labels. The home-indicator pad shrinks from the full inset (34px) to inset − 14px.
- On the installed app, the viewport stopped ~48px short of the screen bottom while the inset still said 34px, so the bar floated over a dark strip. `lib/viewportGap.ts` measures screen height − innerHeight (standalone, portrait, ≤120px), subtracts that from the pad, and paints the strip in the bar's colour.
