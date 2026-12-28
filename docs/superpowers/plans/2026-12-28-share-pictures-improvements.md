# Share pictures, improvements: build plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** More exercises on a workout picture, a date on a record, numbers on the graph, and a bars picture.

**Architecture:** As before: `workout.ts` and `progress.ts` decide every text, `draw.ts` only places them. The two graphs live in a new `drawProgress.ts`, on top of the shared drawing helpers.

**Tech stack:** TypeScript, canvas 2D, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-28-share-pictures-design.md`, last section.

## Global constraints
- Branch `feat/share-pictures`. Never push, no co-author line. No new dependency, no database change.
- Picture 1080 x 1350, margin 72. Exercise rows never below 36 px text (30 for a long name).
- Never look at the app through `toprak.local`; pictures are rendered offline.

## Review focus
1. Long title in two lines: does not touch the date or the numbers (task 1).
2. One big jump on the graph: the line does not run through a number (task 2).
3. 300 workouts: bars keep a width above zero, numbers don't overlap (task 2).
4. A hold over a minute: `1:15` on the graph, not `75` (task 2).
5. Start and best in different years: both dates carry the year (task 2).

### Task 1: Workout layouts
**Files:** modify `draw.ts`, `draw.test.ts` in `frontend/src/services/pictures/`.
- [x] Tests: 12 moves all shown in both looks; 3 moves larger than 36 px; 15 moves end in "+N more"; no two texts overlap, for 1, 3, 5, 6, 12 and 15 moves with short and long titles.
- [x] Two layouts per look, split at 5 moves; `drawMoves` picks the largest text at which everything fits.

### Task 2: Record date, numbers and bars
**Files:** create `drawProgress.ts`; modify `picture.ts`, `progress.ts`, `draw.ts` and tests.
- [x] `BestPicture.date: string`; `LinePicture.points[].text: string`; `BarsPicture { kind: 'bars'; look: 'dark'; title; from; to; bars: { value: number; text: string; best: boolean }[]; start: string; end: string; caption; note }`.
- [x] `progressPictures` returns line, bars, best, or best, line, bars with a record.
- [x] Draw both graphs, check them rendered, run all tests, lint and build check.
