import { describe, expect, it } from 'vitest';
import { newRow } from '../../db/rows';
import type { Exercise, SetLog, WorkoutSession } from '../../db/types';
import { buildHistories, type ExerciseHistory } from './records';
import {
  chartBars, currentBucket, exerciseDetail, exerciseSummaries, formatValue, recentRecords, recordsBeatenIn, recordsSince,
} from './views';

const ex = (name: string, extra: Partial<Exercise> = {}) =>
  newRow<Exercise>({ name, kind: 'reps', notes: '', has_photo: false, weight_kg: null, per_side: false, main_muscles: '', helper_muscles: '', ...extra });
const day = (n: number) => new Date(Date.UTC(2026, 11, 1 + n, 8)).toISOString();
const ses = (n: number) => newRow<WorkoutSession>({ routine_id: null, started_at: day(n), ended_at: day(n), paused_seconds: 0 });
const st = (s: WorkoutSession, e: Exercise, extra: Partial<SetLog>) =>
  newRow<SetLog>({
    session_id: s.id, exercise_id: e.id, routine_exercise_id: null, set_number: 1, target_reps: null, target_seconds: null,
    reps: null, duration_seconds: null, rest_taken_seconds: null, completed_at: s.started_at, weight_kg: null,
    right_duration_seconds: null, ...extra,
  });

// Builds histories for several exercises; each plan entry is [exercise, dayIndex, sets].
function histories(plan: [Exercise, number, Partial<SetLog>[]][]) {
  const sessions = new Map<number, WorkoutSession>();
  const sets: SetLog[] = [];
  for (const [e, d, xs] of plan) {
    const s = sessions.get(d) ?? ses(d);
    sessions.set(d, s);
    for (const x of xs) sets.push(st(s, e, x));
  }
  const exercises = [...new Map(plan.map(([e]) => [e.id, e])).values()];
  return { hs: buildHistories({ exercises, sessions: [...sessions.values()], sets }), sessions };
}

// +5 kg climbing 6 → 8 reps, then up to +10 kg at 2, 2, 3.
const wp = ex('Weighted pull-up');
const weightedPlan: [Exercise, number, Partial<SetLog>[]][] = [
  [wp, 0, [{ reps: 6, weight_kg: 5 }]], [wp, 1, [{ reps: 7, weight_kg: 5 }]], [wp, 2, [{ reps: 8, weight_kg: 5 }]],
  [wp, 3, [{ reps: 2, weight_kg: 10 }]], [wp, 4, [{ reps: 2, weight_kg: 10 }]], [wp, 5, [{ reps: 3, weight_kg: 10 }]],
];
const wpHistory = (): ExerciseHistory => histories(weightedPlan).hs.get(wp.id)!;

describe('formatValue', () => {
  it('formats reps and holds', () => {
    expect(formatValue(12, 'reps')).toBe('12 reps');
    expect(formatValue(45, 'time')).toBe('45s');
    expect(formatValue(90, 'time')).toBe('1:30');
  });
});

describe('summaries', () => {
  it('currentBucket is the heaviest weight of the latest workout', () => {
    expect(currentBucket(wpHistory())).toBe(10);
  });

  it('headline and trend follow the current weight', () => {
    const [s] = exerciseSummaries(histories(weightedPlan).hs);
    expect(s).toMatchObject({ exerciseId: wp.id, name: 'Weighted pull-up', headline: 'Best 3 reps @ 10 kg', trend: [2, 2, 3] });
  });

  it('bodyweight and timed headlines; most recently done first; deleted exercises skipped', () => {
    const dips = ex('Dips');
    const plank = ex('Plank', { kind: 'time' });
    const old = { ...ex('Old'), deleted_at: day(9) };
    const { hs } = histories([
      [dips, 0, [{ reps: 12 }]], [dips, 1, [{ reps: 15 }]], [plank, 2, [{ duration_seconds: 90 }]], [old, 3, [{ reps: 5 }]],
    ]);
    expect(exerciseSummaries(hs).map((s) => [s.name, s.headline, s.trend])).toEqual([
      ['Plank', 'Longest 1:30', [90]],
      ['Dips', 'Best 15 reps', [12, 15]],
    ]);
  });

  it('trend keeps the last 8 workouts at the current weight', () => {
    const dips = ex('Dips');
    const { hs } = histories(Array.from({ length: 10 }, (_, i) => [dips, i, [{ reps: i + 1 }]] as [Exercise, number, Partial<SetLog>[]]));
    expect(exerciseSummaries(hs)[0].trend).toEqual([3, 4, 5, 6, 7, 8, 9, 10]);
  });
});

describe('exerciseDetail', () => {
  // 7-day window starts 5 Dec 12:00Z: only the last workout (6 Dec) is recent; heaviest (4 Dec) is not.
  const now = new Date(Date.UTC(2026, 11, 12, 12));

  it('record rows in order with recent flag', () => {
    const d = exerciseDetail(wpHistory(), now);
    expect(d.records).toEqual([
      { label: 'Most reps · 5 kg', value: '8', recent: false },
      { label: 'Most reps · 10 kg', value: '3', recent: true },
      { label: 'Heaviest weight', value: '10 kg', recent: false },
      { label: 'Most reps in one workout', value: '8', recent: false },
    ]);
  });

  it('cards show each weight\'s best and mark now', () => {
    const d = exerciseDetail(wpHistory(), now);
    expect(d.current).toBe(10);
    expect(d.cards).toEqual([
      { bucket: 5, label: '5 kg', best: 'best 8', current: false },
      { bucket: 10, label: '10 kg', best: 'best 3', current: true },
    ]);
  });

  it('bodyweight-only exercise has no cards; timed labels', () => {
    const plank = ex('Plank', { kind: 'time' });
    const { hs } = histories([[plank, 0, [{ duration_seconds: 60 }]], [plank, 1, [{ duration_seconds: 75 }]]]);
    const d = exerciseDetail(hs.get(plank.id)!, now);
    expect(d.cards).toEqual([]);
    expect(d.records.map((r) => [r.label, r.value])).toEqual([
      ['Longest hold · bodyweight', '1:15'],
      ['Most seconds in one workout', '1:15'],
    ]);
  });
});

describe('chartBars', () => {
  it('keeps the last 12 workouts of one weight and flags records', () => {
    const dips = ex('Dips');
    const reps = [5, 6, 6, 7, 8, 8, 9, 9, 10, 11, 11, 12, 13];
    const { hs } = histories(reps.map((r, i) => [dips, i, [{ reps: r }]] as [Exercise, number, Partial<SetLog>[]]));
    const bars = chartBars(hs.get(dips.id)!, 0);
    expect(bars).toHaveLength(12);
    expect(bars.map((b) => b.value)).toEqual(reps.slice(1));
    expect(bars.map((b) => b.record)).toEqual([true, false, true, true, false, true, false, true, true, false, true, true]);
    expect(bars[0].date).toBe('2026-12-02');
  });

  it('only shows the chosen weight', () => {
    expect(chartBars(wpHistory(), 5).map((b) => b.value)).toEqual([6, 7, 8]);
  });
});

describe('recent records', () => {
  it('recentRecords newest first, max 5, skips deleted exercises', () => {
    const old = { ...ex('Old'), deleted_at: day(9) };
    const { hs } = histories([...weightedPlan, [old, 0, [{ reps: 1 }]], [old, 1, [{ reps: 2 }]]]);
    const recent = recentRecords(hs);
    expect(recent).toHaveLength(5);
    expect(recent[0]).toEqual({ exerciseId: wp.id, name: 'Weighted pull-up', text: '3 reps · 10 kg', date: '2026-12-06' });
    expect(recent.map((r) => r.text)).toEqual(['3 reps · 10 kg', '10 kg heaviest', '8 reps · 5 kg', '8 reps in one workout', '7 reps · 5 kg']);
    expect(recent.some((r) => r.name === 'Old')).toBe(false);
  });

  it('recordsSince counts the last 7 days only', () => {
    const { hs } = histories(weightedPlan);
    expect(recordsSince(hs, new Date(Date.UTC(2026, 11, 8, 12)))).toBe(6); // all 6 events are within days 1-5
    expect(recordsSince(hs, new Date(Date.UTC(2026, 11, 12, 12)))).toBe(1); // only 6 Dec's 10 kg record
  });
});

describe('recordsBeatenIn', () => {
  it('describes each record with what it beat', () => {
    const dips = ex('Dips');
    const { hs, sessions } = histories([
      ...weightedPlan,
      [dips, 0, [{ reps: 11 }]], [dips, 5, [{ reps: 12 }, { reps: 10 }]],
    ]);
    // Exercises in name order, each exercise's records in bucket → heaviest → workout order.
    expect(recordsBeatenIn(hs, sessions.get(5)!.id)).toEqual([
      { exerciseId: dips.id, text: 'Dips: 12 reps (was 11)' },
      { exerciseId: dips.id, text: 'Dips: 22 reps in one workout (was 11)' },
      { exerciseId: wp.id, text: 'Weighted pull-up: 3 reps @ 10 kg (was 2)' },
    ]);
    expect(recordsBeatenIn(hs, sessions.get(3)!.id)).toEqual([
      { exerciseId: wp.id, text: 'Weighted pull-up: 10 kg heaviest (was 5 kg)' },
    ]);
  });
});
