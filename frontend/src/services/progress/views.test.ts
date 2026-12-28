import { describe, expect, it } from 'vitest';
import { newRow } from '../../db/rows';
import type { Exercise, SetLog, WorkoutSession } from '../../db/types';
import { buildHistories, type ExerciseHistory } from './records';
import {
  biggestGains, bucketStory, chartBars, currentBucket, exerciseDetail, exerciseSummaries, formatValue, movesImproved,
  recentRecords, recordsBeatenIn,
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

describe('currentBucket across routines', () => {
  const bench = ex('Bench', { weight_kg: 80 });
  // Each entry: [day, routine id or null for a quick workout, kg]
  const now = (...workouts: [number, string | null, number][]) => {
    const sessions = workouts.map(([d, routine_id]) => ({ ...ses(d), routine_id }));
    const sets = workouts.map(([, , weight_kg], i) => st(sessions[i], bench, { reps: 5, weight_kg }));
    return currentBucket(buildHistories({ exercises: [bench], sessions, sets }).get(bench.id)!);
  };
  it('a light day does not hide the heavy one', () => {
    expect(now([0, 'heavy', 80], [2, 'light', 60])).toBe(80);
  });
  it('a lower weight in the heavy routine counts at once', () => {
    expect(now([0, 'heavy', 80], [2, 'light', 60], [7, 'heavy', 75])).toBe(75);
  });
  it('a routine drops out after 28 days', () => {
    expect(now([0, 'heavy', 80], [28, 'light', 60])).toBe(80);
    expect(now([0, 'heavy', 80], [29, 'light', 60])).toBe(60);
  });
  it('quick workouts count as one routine', () => {
    expect(now([0, null, 80], [2, null, 60])).toBe(60);
  });
});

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
  it('one row per move per workout with what it beat, newest first, deleted exercises skipped', () => {
    const old = { ...ex('Old'), deleted_at: day(9) };
    const { hs } = histories([...weightedPlan, [old, 0, [{ reps: 1 }]], [old, 1, [{ reps: 2 }]]]);
    expect(recentRecords(hs)).toEqual([
      { exerciseId: wp.id, name: 'Weighted pull-up @ 10 kg', heaviest: false, from: '2', to: '3', date: '2026-12-06', record: expect.anything() },
      { exerciseId: wp.id, name: 'Weighted pull-up', heaviest: true, from: '5 kg', to: '10 kg', date: '2026-12-04', record: expect.anything() },
      { exerciseId: wp.id, name: 'Weighted pull-up @ 5 kg', heaviest: false, from: '7', to: '8', date: '2026-12-03', record: expect.anything() },
      { exerciseId: wp.id, name: 'Weighted pull-up @ 5 kg', heaviest: false, from: '6', to: '7', date: '2026-12-02', record: expect.anything() },
    ]);
    expect(recentRecords(hs, 2)).toHaveLength(2);
  });

  it('a longer hold and a bigger total in one workout are one row, the hold', () => {
    const pike = ex('Pike stretch', { kind: 'time' });
    const { hs } = histories([[pike, 0, [{ duration_seconds: 45 }]], [pike, 1, [{ duration_seconds: 60 }, { duration_seconds: 50 }]]]);
    expect(recentRecords(hs).map((r) => [r.name, r.from, r.to])).toEqual([['Pike stretch', '45s', '1:00']]);
  });

  it('a bigger workout total alone is not listed or counted', () => {
    const dips = ex('Dips');
    const { hs } = histories([[dips, 0, [{ reps: 10 }]], [dips, 1, [{ reps: 10 }, { reps: 10 }]]]);
    expect(recentRecords(hs)).toEqual([]);
    expect(movesImproved(hs, new Date(day(2)))).toBe(0);
  });

  it('movesImproved counts moves, not records, in the last 7 days', () => {
    const dips = ex('Dips');
    const { hs } = histories([...weightedPlan, [dips, 0, [{ reps: 5 }]], [dips, 1, [{ reps: 6 }]]]);
    expect(movesImproved(hs, new Date(Date.UTC(2026, 11, 8, 12)))).toBe(2);
    expect(movesImproved(hs, new Date(Date.UTC(2026, 11, 12, 12)))).toBe(1); // only 6 Dec's 10 kg record
  });
});

describe('biggestGains', () => {
  it('ranks moves by how many times better they got, each at its most improved weight', () => {
    const dips = ex('Dips');
    const pike = ex('Pike stretch', { kind: 'time' });
    const { hs } = histories([
      ...weightedPlan, [dips, 0, [{ reps: 10 }]], [dips, 1, [{ reps: 12 }]], [dips, 2, [{ reps: 11 }]],
      [pike, 0, [{ duration_seconds: 20 }]], [pike, 4, [{ duration_seconds: 60 }]],
    ]);
    expect(biggestGains(hs)).toEqual([
      { exerciseId: pike.id, name: 'Pike stretch', kind: 'time', gain: '+40s', from: '20s', best: '1:00', since: '2026-12-01' },
      { exerciseId: wp.id, name: 'Weighted pull-up @ 10 kg', kind: 'reps', gain: '+1', from: '2', best: '3', since: '2026-12-04' },
      { exerciseId: dips.id, name: 'Dips', kind: 'reps', gain: '+2', from: '10', best: '12', since: '2026-12-01' },
    ]);
    expect(biggestGains(hs, 1)).toHaveLength(1);
  });

  it('leaves out moves that did not improve, and deleted ones', () => {
    const flat = ex('Flat');
    const once = ex('Once');
    const old = { ...ex('Old'), deleted_at: day(9) };
    const { hs } = histories([
      [flat, 0, [{ reps: 8 }]], [flat, 1, [{ reps: 6 }]], [once, 0, [{ reps: 5 }]], [old, 0, [{ reps: 1 }]], [old, 1, [{ reps: 9 }]],
    ]);
    expect(biggestGains(hs)).toEqual([]);
  });

  it('starts from the first workout that managed any', () => {
    const muscleUp = ex('Muscle-up');
    const { hs } = histories([[muscleUp, 0, [{ reps: 0 }]], [muscleUp, 1, [{ reps: 1 }]], [muscleUp, 2, [{ reps: 3 }]]]);
    expect(biggestGains(hs)[0]).toMatchObject({ gain: '+2', from: '1', since: '2026-12-02' });
  });
});

describe('bucketStory', () => {
  const now = new Date(Date.UTC(2026, 11, 12, 12));

  it('tells the best, the start and the next target at one weight', () => {
    expect(bucketStory(wpHistory(), 10, now)).toEqual({ best: 3, from: 2, since: '2026-12-04', workouts: 3, recent: true, next: 4 });
    expect(bucketStory(wpHistory(), 5, now)).toEqual({ best: 8, from: 6, since: '2026-12-01', workouts: 3, recent: false, next: 9 });
  });

  it.each([[55, 60], [57, 60], [60, 65]])('a %is hold aims for %is', (held, next) => {
    const plank = ex('Plank', { kind: 'time' });
    const { hs } = histories([[plank, 0, [{ duration_seconds: held }]]]);
    expect(bucketStory(hs.get(plank.id)!, 0, now)).toMatchObject({ best: held, next, workouts: 1, recent: false });
  });

  it('the best can be older than the 12 workouts on the chart', () => {
    const dips = ex('Dips');
    const { hs } = histories(Array.from({ length: 14 }, (_, i) => [dips, i, [{ reps: i === 0 ? 20 : 10 }]] as [Exercise, number, Partial<SetLog>[]]));
    expect(bucketStory(hs.get(dips.id)!, 0, now)).toMatchObject({ best: 20, next: 21 });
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

describe('a weight that was tried but not lifted', () => {
  it('is not in the list of records', () => {
    const bench = ex('Bench press');
    const { hs } = histories([[bench, 0, [{ reps: 5, weight_kg: 80 }]], [bench, 1, [{ reps: 5, weight_kg: 80 }, { reps: 0, weight_kg: 100 }]]]);
    expect(exerciseDetail(hs.get(bench.id)!, new Date(day(1))).records).toEqual([
      { label: 'Most reps · 80 kg', value: '5', recent: false },
      { label: 'Heaviest weight', value: '80 kg', recent: false },
      { label: 'Most reps in one workout', value: '5', recent: false },
    ]);
    expect(recentRecords(hs)).toEqual([]);
  });

  it('has no card to pick, as there is nothing to see on its chart', () => {
    const cardsOf = (...plan: Partial<SetLog>[][]) => {
      const bench = ex('Bench press');
      const { hs } = histories(plan.map((sets, i) => [bench, i, sets]));
      return exerciseDetail(hs.get(bench.id)!, new Date(day(9))).cards.map((c) => c.label);
    };
    const [at60, at80, tried] = [{ reps: 5, weight_kg: 60 }, { reps: 5, weight_kg: 80 }, { reps: 0, weight_kg: 100 }];
    expect(cardsOf([at60], [at80], [tried])).toEqual(['60 kg', '80 kg']);
    // One weight left needs no picker, and neither does a move where nothing was managed yet.
    expect(cardsOf([at80], [tried])).toEqual([]);
    expect(cardsOf([{ reps: 0, weight_kg: 90 }], [tried])).toEqual([]);
  });

  const headline = (...plan: Partial<SetLog>[][]) => {
    const bench = ex('Bench press');
    const { hs } = histories(plan.map((sets, i) => [bench, i, sets]));
    return { text: exerciseSummaries(hs)[0].headline, trend: exerciseSummaries(hs)[0].trend, current: currentBucket(hs.get(bench.id)!) };
  };

  it('is not the weight worked at now', () => {
    const lifted = { reps: 5, weight_kg: 80 };
    const tried = { reps: 0, weight_kg: 100 };
    const real = { text: 'Best 5 reps @ 80 kg', current: 80 };
    expect(headline([lifted, tried])).toMatchObject(real);
    // Also when the last workout was nothing but the try.
    expect(headline([lifted], [tried])).toMatchObject(real);
    expect(headline([lifted], [tried], [{ reps: 1, weight_kg: 100 }])).toMatchObject({ text: 'Best 1 reps @ 100 kg', current: 100 });
  });
  it('still shows a move where nothing was managed yet', () => {
    expect(headline([{ reps: 0, weight_kg: 100 }])).toEqual({ text: 'Best 0 reps @ 100 kg', trend: [0], current: 100 });
  });
});
