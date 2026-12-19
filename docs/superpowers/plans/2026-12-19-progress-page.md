# Progress Page and Personal Records Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a Progress tab (recent records + every exercise's best and trend), an exercise detail screen with weight cards and a chart, and "🏆 new records" on the workout summary.

**Architecture:** A pure module `frontend/src/services/progress/` turns plain arrays (exercises, sessions, sets) into per-exercise histories and record events; a thin `progress` service loads those arrays from Dexie. Screens and `SummaryView` only render what the pure module returns. No backend or sync change.

**Tech Stack:** React 19 + TS + Dexie + react-router 7 + Recharts (already a dependency), Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-19-progress-page-design.md`

## Global Constraints

- TDD: failing test first, watch it fail, then implement. Run: `cd frontend; ./node_modules/.bin/vitest run <path>`; finish each task with full `vitest run` + `./node_modules/.bin/tsc -b`.
- Git: commit per task as the user, **no `Co-Authored-By`/attribution trailer, never push**.
- No new dependencies. Logger `[DEBUG]` via `logger`; readable errors; comments say why.
- Counted data: sessions with `ended_at !== null && deleted_at === null`, sets with `deleted_at === null`.
- Bucket: `weight_kg` null or 0 → bodyweight (`0`); else the weight rounded to 2 decimals.
- Set value: reps exercise → `reps`; timed → `min(duration_seconds, right_duration_seconds ?? duration_seconds)`. Sets whose value field doesn't match the exercise's current `kind` are ignored.
- Workout total: reps sum, or seconds sum with **both** sides (`duration + (right ?? 0)`).
- Record = strictly greater than the best of all *earlier* workouts (order `started_at`, then `id`); no record when there is no earlier value; one record per type per workout.
- Copy: "Finish a workout to see your progress here.", "This exercise no longer exists.", "🏆 N new records this week" / "🏆 N new records", "best 8", "now", "Weights you've used".
- Durations: `m:ss` at ≥ 60 s, `Ns` below. Weights via `formatKg` from `lib/weight`. Dates via `dayMonth` from `screens/history/format`.
- Weighted purple `#a78bfa`; bodyweight `var(--accent)`; trophy yellow `#facc15`.

## Review Focus

1. **A per-side hold ended between the sides** (`right_duration_seconds` null) → value is the left time, not 0 (Task 1 test `per-side hold with no right side uses the left time`).
2. **The in-progress, discarded or deleted workout** never appears on the Progress tab or counts as "earlier" for the summary (Task 1 tests `ignores unfinished and deleted sessions`, `includeSessionId counts the open workout`).
3. **The same exercise twice in one workout** (two routine slots, or swapped in) → one workout entry with one best and one total (Task 1 test `two slots of one exercise make one workout`).
4. **An exercise whose kind changed** after sets were logged → mismatched sets are ignored, nothing crashes (Task 1 test `ignores sets that don't match the exercise kind`).
5. **Float weights** like 12.5 vs 12.500000001 → one bucket (Task 1 test `bucketOf rounds to 2 decimals`).

---

## File structure

```
frontend/src/services/progress/records.ts      pure: buckets, values, histories, record events
frontend/src/services/progress/views.ts        pure: summaries, detail rows, cards, bars, recent, summary lines
frontend/src/services/progress/progressService.ts   Dexie loader; AppServices.progress
frontend/src/screens/progress/ProgressScreen.tsx (+ .css)   /progress
frontend/src/screens/progress/ExerciseProgress.tsx          /progress/:exerciseId
frontend/src/App.tsx                            route + tab
frontend/src/screens/session/SummaryView.tsx   records banner, trophies, detail line
```

---

### Task 1: Record engine

**Files:** Create `frontend/src/services/progress/records.ts`, test `records.test.ts`.

**Interfaces — Produces:**
```ts
export const BODYWEIGHT = 0;
export function bucketOf(weightKg: number | null | undefined): number;
export function setValue(set: SetLog, kind: Exercise['kind']): number | null;
export interface ProgressInput { exercises: Exercise[]; sessions: WorkoutSession[]; sets: SetLog[] }
export interface WorkoutEntry { sessionId: string; startedAt: ISO; best: Map<number, number>; heaviest: number | null; total: number }
export type RecordType = 'bucket' | 'heaviest' | 'workout';
export interface RecordEvent { exerciseId: string; sessionId: string; startedAt: ISO; type: RecordType; bucket: number | null; value: number; previous: number }
export interface ExerciseHistory { exercise: Exercise; workouts: WorkoutEntry[]; events: RecordEvent[] }   // workouts oldest → newest
export function buildHistories(input: ProgressInput, opts?: { includeSessionId?: string }): Map<string, ExerciseHistory>;
```
- `buildHistories` keeps exercises with ≥ 1 counted set, deleted ones included (views filter). `includeSessionId` also counts that session though `ended_at` is null (the summary's open workout). `heaviest` is the max bucket > 0 or null. `bucket` on events is set only for type `'bucket'`.

- [ ] **Step 1: Failing tests** (fixtures via `newRow` like `services/export/views.test.ts`):
  - `bucketOf rounds to 2 decimals`: `bucketOf(null) === 0`, `bucketOf(0) === 0`, `bucketOf(12.500000001) === 12.5`.
  - `per-side hold with no right side uses the left time`: timed set `{duration 30, right null}` → 30; `{30, 28}` → 28.
  - `ignores sets that don't match the exercise kind`: reps exercise with a set `{reps null, duration 20}` → no workout entry.
  - `ignores unfinished and deleted sessions`; `includeSessionId counts the open workout`.
  - `two slots of one exercise make one workout`: two sets in one session from different `routine_exercise_id` → one entry, total = sum.
  - `first workout earns no records`: one workout → `events` empty.
  - `beating the best is one record with its previous value`: workouts with best 11, then sets 12 and 13 → one `'bucket'` event `{value 13, previous 11, bucket 0}`.
  - `a tie is not a record`: 11 then 11 → none.
  - `per weight: first time at a weight is no record, heaviest is`: 8 @ 5 kg, then 3 @ 10 kg → events = `[{type 'heaviest', value 10, previous 5}]` only.
  - `first-ever weighted set is not a heaviest record`: bodyweight workout, then 5 kg → no `'heaviest'` event.
  - `workout total record adds both sides for per-side holds`: totals 50 (25+25) then 58 (30+28) → `'workout'` event `{value 58, previous 50}`.
  - `order is started_at then id`.
- [ ] **Step 2: Run** → FAIL (module missing).
- [ ] **Step 3: Implement** per the signatures and Global Constraints.
- [ ] **Step 4: Run** → PASS. **Step 5: Commit** `feat(progress): record engine`

---

### Task 2: View helpers

**Files:** Create `frontend/src/services/progress/views.ts`, test `views.test.ts`.

**Interfaces:**
- Consumes: Task 1.
- Produces:
```ts
export function formatValue(value: number, kind: Exercise['kind']): string;       // "12 reps" | "45s" | "1:30"
export function currentBucket(h: ExerciseHistory): number;                        // max bucket of the latest workout
export interface ExerciseSummary { exerciseId: string; name: string; headline: string; trend: number[]; lastDone: ISO }
export function exerciseSummaries(hs: Map<string, ExerciseHistory>): ExerciseSummary[];   // live only, lastDone desc
export interface RecordRow { label: string; value: string; recent: boolean }
export interface WeightCard { bucket: number; label: string; best: string; current: boolean }
export interface Bar { sessionId: string; date: LocalDate; value: number; record: boolean }
export interface ExerciseDetail { name: string; kind: Exercise['kind']; records: RecordRow[]; cards: WeightCard[]; current: number }
export function exerciseDetail(h: ExerciseHistory, now: Date): ExerciseDetail;
export function chartBars(h: ExerciseHistory, bucket: number): Bar[];            // last 12, oldest first
export interface RecentRecord { exerciseId: string; name: string; text: string; date: LocalDate }
export function recentRecords(hs: Map<string, ExerciseHistory>, limit?: number): RecentRecord[];   // default 5, newest first, live exercises
export function recordsSince(hs: Map<string, ExerciseHistory>, now: Date, days?: number): number; // default 7, rolling
export interface BeatenRecord { exerciseId: string; text: string }              // "Pull-up: 12 reps (was 11)"
export function recordsBeatenIn(hs: Map<string, ExerciseHistory>, sessionId: string): BeatenRecord[];
```
- Texts: headline "Best 12 reps" / "Best 3 reps @ 10 kg" / "Longest 1:30" / "Longest 45s @ 10 kg"; trend = bests at `currentBucket` over the last 8 workouts that have it. Record labels: "Most reps · bodyweight", "Most reps · 10 kg", "Longest hold · …", "Heaviest weight" (value "20 kg"), "Most reps in one workout" / "Most seconds in one workout". Rows ordered bodyweight, weights ascending, heaviest, workout. `recent` = that row's latest event is within 7 days of `now`. Cards: only when ≥ 2 buckets; label "Bodyweight" or "10 kg"; best "best 8" / "best 1:30". Recent-record text: "12 reps · bodyweight", "1:30 longest hold · 10 kg", "20 kg heaviest", "41 reps in one workout". Beaten text: "<name>: <value>[ @ W kg] (was <prev>)", heaviest "<name>: 20 kg heaviest (was 15 kg)", workout "<name>: 41 reps in one workout (was 36)".

- [ ] **Step 1: Failing tests:** `formatValue` (12 → "12 reps"; 45 time → "45s"; 90 → "1:30"); `currentBucket is the heaviest weight of the latest workout`; `headline and trend follow the current weight` (8@5 kg ×3 workouts then 2,2,3 @10 kg → headline "Best 3 reps @ 10 kg", trend `[2,2,3]`); `bodyweight-only exercise has no cards`; `cards show each weight's best and mark now` (`[{label '5 kg', best 'best 8', current false}, {label '10 kg', best 'best 3', current true}]`); `record rows in order with recent flag`; `chartBars keeps the last 12 and flags records`; `recentRecords newest first, max 5, skips deleted exercises`; `recordsSince counts the last 7 days only`; `recordsBeatenIn texts` (the three shapes above).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(progress): view helpers`

---

### Task 3: Loader service

**Files:** Create `frontend/src/services/progress/progressService.ts` (+ test); Modify `frontend/src/services/container.tsx`.

**Interfaces:** `export interface ProgressService { load(opts?: { includeSessionId?: string }): Promise<Map<string, ExerciseHistory>> }`; `export function createProgressService(db: DailyRepDB): ProgressService` — reads `exercises`, `workout_sessions`, `set_logs` with `toArray()` in parallel, passes them to `buildHistories`, logs `[DEBUG]` counts, wraps Dexie failures in `AppError('Could not load progress: …')`. `AppServices.progress: ProgressService` (option override `progress?` like `beeper`).

- [ ] **Step 1: Failing tests:** `load returns histories from the database`; `load wraps a database failure in a readable error`.
- [ ] **Step 2–4:** fail → implement → pass. **Step 5: Commit** `feat(progress): loader service`

---

### Task 4: Progress tab

**Files:** Create `frontend/src/screens/progress/ProgressScreen.tsx`, `ProgressScreen.css`, test `ProgressScreen.test.tsx`; Modify `frontend/src/App.tsx` (route `/progress`, `TABS` order Today · History · Progress · Routines · Exercises), `App.test.tsx` if it asserts tabs.

- Renders: banner "🏆 N new records this week" when `recordsSince > 0` (singular "1 new record this week"); "Recent records" list (tap → `/progress/:id`); "All exercises" rows with name, headline, sparkline (plain CSS bars, `data-testid="trend"`); empty state; load error "Could not load progress." with the error logged.

- [ ] **Step 1: Failing tests:** `shows the empty state with no workouts`; `lists exercises with headline, most recent first`; `shows recent records and the weekly banner`; `tapping an exercise opens its detail`; `tab bar has Progress between History and Routines`.
- [ ] **Step 2–4.** **Step 5: Commit** `feat(progress): Progress tab`

---

### Task 5: Exercise detail

**Files:** Create `frontend/src/screens/progress/ExerciseProgress.tsx` (+ test); route `/progress/:exerciseId` in `App.tsx`.

- Renders: Back to `/progress`; name; Records list (🏆 when `recent`); "Weights you've used" cards (buttons, `aria-pressed`, current selected first, "now" on the current one) when `cards.length > 0`; chart title "Reps at 10 kg" / "Reps · bodyweight" / "Hold at 10 kg" / "Hold · bodyweight"; Recharts `BarChart` of `chartBars(h, selected)` with colour by bucket and 🏆 on record bars; tapping a bar shows "10 Jan · 3 reps · 10 kg" below; unknown/deleted id → "This exercise no longer exists." + Back.

- [ ] **Step 1: Failing tests:** `shows records with trophies on recent ones`; `weight cards select the current weight and switch the chart`; `no cards for a single-weight exercise`; `tapping a bar shows its date and value`; `unknown exercise shows a message`.
- [ ] **Step 2–4.** **Step 5: Commit** `feat(progress): exercise detail with weight cards`

---

### Task 6: Records on the workout summary

**Files:** Modify `frontend/src/screens/session/SummaryView.tsx`, `SessionScreen.css`; test in `SessionScreen.test.tsx` (SummaryView block).

- After the existing load, call `progress.load({ includeSessionId: sessionId })` then `recordsBeatenIn(hs, sessionId)`; on failure log and show the summary without records. Show "🏆 N new records" (singular "1 new record") under the stats, 🏆 on each move row whose `exerciseId` is in the list, and one line joining the texts with " · ". Nothing new when the list is empty.

- [ ] **Step 1: Failing tests:** `summary shows new records with what they beat` (earlier workout 11 reps, this one 12 → banner "🏆 1 new record", row trophy, "Pull-up: 12 reps (was 11)"); `first workout shows no records`; `a records failure still shows the summary`.
- [ ] **Step 2–4.** **Step 5: Commit** `feat(summary): celebrate new records`

---

### Task 7: Ship

- [ ] `cd frontend; npm run build` (Caddy serves `dist/` directly; backend unchanged, no restart).
- [ ] Owner's iPhone checklist: Progress tab visible; empty state before any workout; after two workouts with more reps, summary shows 🏆 and the Progress tab lists the record; a weighted exercise shows weight cards.
