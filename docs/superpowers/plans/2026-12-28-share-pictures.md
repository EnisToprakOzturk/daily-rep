# Share a workout or progress as a picture: build plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Send a finished workout, or the progress on a move, as a picture made on the phone.

**Architecture:** Plain functions turn the existing records and sets into a `Picture` (only texts, numbers and muscles). One drawing module turns a `Picture` into a PNG on a canvas. One preview screen shows the finished PNGs and shares the one in view; three screens open it.

**Tech stack:** React 19, TypeScript, canvas 2D, Vitest. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-28-share-pictures-design.md`

## Global constraints
- Branch `feat/share-pictures`, started from `main` after the back buttons are merged. Never commit on `main`, never push, no co-author line.
- No new dependency, no database or backend change, works offline, little on-screen text.
- Picture: 1080 × 1350, PNG, margin 72. Colours are those of `theme.css`: background `#17191C`, text `#ECE8DF`, line `#2E3338`, yellow `#E8C547`, muscles `#86742F` (helper), `#4B525A` (rest), `#2C3137` (body). Small grey text is `#A3A8AE`, lighter than in the app, as in the mockups.
- "New" means the last 7 days (`RECENT_DAYS` in `services/progress/views.ts`).
- Never in a picture: notes, exercise photos, habits, sleep.
- Look at screens only through the offline test server, never against `toprak.local`.

## Data flow
```
sets, records ──► workoutPictures() ──┐
                                      ├─► Picture[] ─► drawPicture() ─► PNG ─► SharePreview ─► shareFile()
exercise history ► progressPictures() ┘   first = shown first
```

## Review focus
Each line has its test in the task named.
1. Sharing on Workout complete, then Back: the workout is still there, unsaved, and Save works (task 3).
2. A move done with bodyweight first and with weight later: the line starts at the first weighted workout (task 4).
3. A 60-letter move name, 15 moves, or sets that all differ: nothing overlaps or leaves the picture (tasks 1 and 2).
4. A record from 3 weeks ago in "Recent records": says "Personal best" with its date, not "New" (task 4).
5. Tapping Share twice, or closing the share sheet: one picture, no error message (task 2).

---

### Task 1: What a workout picture says
**Files:** create `src/services/pictures/picture.ts`, `src/services/pictures/workout.ts`, `src/services/pictures/workout.test.ts` (all paths under `frontend/`).

**Produces:**
```ts
// picture.ts
export type Look = 'dark' | 'yellow';
export interface MoveLine { name: string; text: string; short: string; record: boolean } // short: "4 sets"
export type Picture =
  | { kind: 'workout'; look: Look; title: string; date: string; stats: { value: string; label: string }[]; moves: MoveLine[]; levels: MuscleLevels }
  | { kind: 'line'; look: 'dark'; title: string; from: string; to: string; points: { date: string; value: number }[]; caption: string }
  | { kind: 'best'; look: 'yellow'; heading: string; big: string; unit: string; title: string; note: string };
export function describe(p: Picture): string;                  // for screen readers
export function fileName(p: Picture, date: LocalDate): string; // "daily-rep-push-day-2026-12-27.png"
// workout.ts
export interface WorkoutInput { name: string; date: LocalDate; minutes: number | null; sets: SetLog[]; nameOf: (id: string) => string; records: BeatenRecord[]; exercises: Map<string, Exercise> }
export function workoutPictures(input: WorkoutInput): Picture[]; // both looks, the first one first
```
**Consumes:** `groupMoves`, `setsText` (`screens/session/format.ts`), `setsPerMuscle` (`services/muscles.ts`), `dayMonth`.

- [ ] **Write the tests:**
  - with a record: looks are `['yellow', 'dark']`; without: `['dark', 'yellow']`
  - 4 sets of 8 at 80 kg → text `4 × 8 · 80 kg`; 3 × 15 bodyweight → `3 × 15`; 3 holds of 45 s → `3 × 45 s`; sets of 10, 10, 8 at 20 kg → `10, 10, 8 · 20 kg`; `short` is `3 sets`, and `1 set` for one
  - stats: `52 min` Time, `16` Sets, `2` New records; no records → no such stat; one → label `New record`; minutes `null` → no Time
  - moves keep the order they were done; a trophy only on moves with a record
  - input with exercise notes: `JSON.stringify(pictures)` doesn't contain them
  - `fileName` for `Çekiş / Sırt` contains only `a-z`, `0-9`, `-` and `.png`; a name with none of those gives `daily-rep-2026-12-27.png`
- [ ] Run `npx vitest run src/services/pictures`. Expected: fails, the modules don't exist.
- [ ] Implement, run again. Expected: passes. Commit `feat(pictures): what a workout picture says`.

### Task 2: Drawing and the preview
**Files:** create `src/services/pictures/draw.ts`, `draw.test.ts`, `src/components/SharePreview.tsx`, `SharePreview.css`, `SharePreview.test.tsx`.

**Produces:**
```ts
// draw.ts
export const WIDTH = 1080, HEIGHT = 1350;
export function fitText(measure: (text: string, px: number) => number, text: string, px: number, minPx: number, width: number): { text: string; px: number };
export function fitMoves(moves: MoveLine[], room: number): { shown: MoveLine[]; more: number }; // more > 0 uses one row itself
export function drawPicture(ctx: CanvasRenderingContext2D, p: Picture): void;
export async function pictureFile(p: Picture, name: string): Promise<File>;
// SharePreview.tsx
interface Props { pictures: Picture[]; date: LocalDate; onClose: () => void; make?: typeof pictureFile } // make: replaced in tests, jsdom has no canvas
```
- `pictureFile` first awaits `document.fonts.load('800 100px "Big Shoulders Display"')`; if that fails it logs and draws with the fallback font.
- The body uses `VIEWS`, `HEAD` and `VIEW_BOX` from `components/muscleShapes.ts` through `Path2D`.
- The preview makes all files on opening and shows them as images (`alt` = `describe(p)`) in a row with scroll snap. Dots are buttons named "Look 1", "Look 2"; one picture → no dots and no "Swipe for another look". `Share` is disabled until the shown file is ready, and calls `shareFile(file)` first thing in the tap.

- [ ] **Write the tests:**
  - `fitText`: fits → unchanged; too wide → smaller; still too wide at `minPx` → ends in `…` and fits
  - `fitMoves`: 6 moves, room 6 → all, `more` 0; 15 moves, room 6 → 5 shown, `more` 10
  - `drawPicture` with a recording context, for each kind and for a 60-letter name with 15 moves: every text drawn lies inside 72…1008 and no two move rows overlap; a move whose `text` doesn't fit is drawn with `short`
  - preview: first picture first; dots switch; one picture has no dots; Share sends the file in view; two quick taps share once; closing the share sheet shows no error; a failing `make` shows "Couldn't make the picture. Try again." and Back works; image addresses are released on close
- [ ] Run them. Expected: fail. Implement, run again. Expected: pass.
- [ ] Render all looks offline in a headless browser and compare with the mockups. Commit `feat(pictures): draw a picture and preview it`.

### Task 3: Share a workout
**Files:** modify `src/screens/session/SummaryView.tsx`, `src/screens/history/SessionDetail.tsx`, their CSS and tests. Create `src/components/ShareButton.tsx` from the one in `RoutineEditor.tsx`, and use it there too.

**Consumes:** `workoutPictures`, `SharePreview`, `recordsBeatenIn`.
- Both screens render `SharePreview` in place of themselves while open, so their state stays.
- In History, records come from `progress.load()` and `recordsBeatenIn(hs, session.id)`. If they can't be loaded it is logged and the picture has none.
- No sets logged → no Share button.

- [ ] **Write the tests:**
  - Workout complete: Share → preview → Back: `session.save` was not called, the sets are still listed, Save then works
  - Workout complete: the Share button waits for the summary and the records, so a record is never missing from the picture
  - History: Share on a workout that broke a record then shows yellow first; one that didn't shows dark first
  - a workout without sets has no Share
- [ ] Run them. Expected: fail. Implement, run again. Expected: pass. Commit `feat(pictures): share a workout`.

### Task 4: What a progress picture says
**Files:** create `src/services/pictures/progress.ts`, `progress.test.ts`. Modify `src/services/progress/views.ts` (export `RECENT_DAYS`, `currentBucket`; `RecentRecord` gets `event: RecordEvent`).

**Produces:**
```ts
export function progressPictures(h: ExerciseHistory, now: Date, record?: RecordEvent): Picture[]; // record: opened from Recent records
```
**What is measured:** the heaviest weight if it is higher than in the first weighted workout; otherwise the best at `currentBucket(h)`. Points are the best so far, from the first workout above 0 to the workout that reached the best.

- [ ] **Write the tests:**
  - 60, 65, 70, 50, 75 kg → points `60, 65, 70, 70, 75`, from `60`, to `75 kg`, caption `15 kg heavier in N weeks`
  - same weight, 8 → 12 reps → `8`, `12 reps`, `4 more reps in …`; hold 30 → 45 s → `15 s longer in …`; under 14 days the caption counts days, and one is `1 day`
  - bodyweight workouts first, weighted later → starts at the first weighted one
  - without `record`: order dark, yellow. With `record`: yellow, dark, and yellow shows exactly that record: heaviest 80 kg with 8 reps → big `80`, unit `kg · 8 reps`, note `Before: 75 kg · started at 60 kg on 3 Oct`; 15 reps bodyweight → big `15`, unit `reps`, `Before: 13`
  - hold of 90 s → big `1:30`; of 45 s → big `45`, unit `seconds`
  - best set 3 days ago → `New personal best`; 3 weeks ago → `Personal best` and `Set on …`, also when opened from Recent records
  - one workout → only yellow, `First time`; two workouts without improvement → only yellow, `Personal best`
- [ ] Run them. Expected: fail. Implement, run again. Expected: pass. Commit `feat(pictures): what a progress picture says`.

### Task 5: Share progress
**Files:** modify `src/screens/progress/ProgressScreen.tsx`, `ExerciseProgress.tsx`, `ProgressScreen.css`, tests; README bullet.

- A Recent records row links with `state={{ record: { sessionId, type, bucket } }}`. The move's page looks that event up in `h.events`; not found → as if opened normally.
- `ShareButton` at the top right of the move's page, in the same row as the back button.

- [ ] **Write the tests:** from Recent records → yellow first with that record; from All moves and from "How far you've come" → dark first; an unknown exercise has no Share; the Progress list has no share buttons.
- [ ] Run them. Expected: fail. Implement, run again. Expected: pass. Commit `feat(pictures): share progress on a move`.

### Task 6: Check everything
- [ ] Full frontend suite in two halves, `tsc`, lint, PC and phone builds. Expected: all pass, no lint errors.
- [ ] Offline at 390 px: the three screens, all four looks, a long workout and a Turkish name; compare with the mockups.
- [ ] One review of the whole branch, fix what is real with tests that fail first, rerun everything.
- [ ] iPhone check by the owner before the merge: share a workout and a record to WhatsApp, swipe, and share from Workout complete before saving.
