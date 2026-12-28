import { describe, expect, it } from 'vitest';
import { newRow } from '../../db/rows';
import type { Exercise, SetLog, WorkoutSession } from '../../db/types';
import { buildHistories } from './records';
import { biggestGains, exerciseSummaries, formatValue, movesImproved, recentRecords, recordsBeatenIn, wayStory } from './views';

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

// +5 kg climbing 6 → 8 reps, then up to +10 kg at 2, 2, 3: one record, the heavier weight.
const wp = ex('Weighted pull-up');
const weightedPlan: [Exercise, number, Partial<SetLog>[]][] = [
  [wp, 0, [{ reps: 6, weight_kg: 5 }]], [wp, 1, [{ reps: 7, weight_kg: 5 }]], [wp, 2, [{ reps: 8, weight_kg: 5 }]],
  [wp, 3, [{ reps: 2, weight_kg: 10 }]], [wp, 4, [{ reps: 2, weight_kg: 10 }]], [wp, 5, [{ reps: 3, weight_kg: 10 }]],
];
describe('formatValue', () => {
  it('formats reps and holds', () => {
    expect(formatValue(12, 'reps')).toBe('12 reps');
    expect(formatValue(45, 'time')).toBe('45s');
    expect(formatValue(90, 'time')).toBe('1:30');
  });
});

describe('summaries', () => {
  it('a move with weight is told by its heaviest weight', () => {
    const [s] = exerciseSummaries(histories(weightedPlan).hs);
    expect(s).toMatchObject({ exerciseId: wp.id, name: 'Weighted pull-up', headline: 'Heaviest 10 kg', trend: [5, 5, 5, 10, 10, 10] });
  });

  it('a move done both ways is told by the way done last', () => {
    const pull = ex('Pull-up');
    const { hs } = histories([[pull, 0, [{ reps: 5, weight_kg: 10 }]], [pull, 1, [{ reps: 12 }]]]);
    expect(exerciseSummaries(hs)[0]).toMatchObject({ headline: 'Best 12 reps', trend: [12] });
  });

  it('still shows a move where nothing was managed yet', () => {
    const bench = ex('Bench press');
    const { hs } = histories([[bench, 0, [{ reps: 0, weight_kg: 100 }]]]);
    expect(exerciseSummaries(hs)[0]).toMatchObject({ headline: 'Not lifted yet', trend: [0] });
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

  it('trend keeps the last 8 workouts', () => {
    const dips = ex('Dips');
    const { hs } = histories(Array.from({ length: 10 }, (_, i) => [dips, i, [{ reps: i + 1 }]] as [Exercise, number, Partial<SetLog>[]]));
    expect(exerciseSummaries(hs)[0].trend).toEqual([3, 4, 5, 6, 7, 8, 9, 10]);
  });
});

describe('recent records', () => {
  it('say what was beaten; deleted exercises are skipped', () => {
    const old = { ...ex('Old'), deleted_at: day(9) };
    const { hs } = histories([...weightedPlan, [old, 0, [{ reps: 1 }]], [old, 1, [{ reps: 2 }]]]);
    expect(recentRecords(hs)).toEqual([
      { exerciseId: wp.id, name: 'Weighted pull-up', heaviest: true, from: '5 kg', to: '10 kg', date: '2026-12-04', record: { sessionId: expect.any(String), way: 'weight' } },
    ]);
  });

  it('newest first, at most 4, and a move done both ways can have two in one workout', () => {
    const pull = ex('Pull-up');
    const both = (d: number) => [pull, d, [{ reps: 5 + d }, { reps: 5, weight_kg: 5 + d }]] as [Exercise, number, Partial<SetLog>[]];
    const { hs } = histories([both(0), both(1), both(2), both(3)]);
    expect(recentRecords(hs).map((r) => [r.date, r.from, r.to])).toEqual([
      ['2026-12-04', '7', '8'], ['2026-12-04', '7 kg', '8 kg'], ['2026-12-03', '6', '7'], ['2026-12-03', '6 kg', '7 kg'],
    ]);
    expect(movesImproved(hs, new Date(day(3)))).toBe(1);
  });

  it('a longer hold is one row', () => {
    const pike = ex('Pike stretch', { kind: 'time' });
    const { hs } = histories([[pike, 0, [{ duration_seconds: 45 }]], [pike, 1, [{ duration_seconds: 60 }, { duration_seconds: 50 }]]]);
    expect(recentRecords(hs).map((r) => [r.name, r.from, r.to])).toEqual([['Pike stretch', '45s', '1:00']]);
  });

  it('more sets alone is not listed or counted', () => {
    const dips = ex('Dips');
    const { hs } = histories([[dips, 0, [{ reps: 10 }]], [dips, 1, [{ reps: 10 }, { reps: 10 }]]]);
    expect(recentRecords(hs)).toEqual([]);
    expect(movesImproved(hs, new Date(day(2)))).toBe(0);
  });

  it('movesImproved counts moves, not records, in the last 7 days', () => {
    const dips = ex('Dips');
    const { hs } = histories([...weightedPlan, [dips, 0, [{ reps: 5 }]], [dips, 1, [{ reps: 6 }]]]);
    expect(movesImproved(hs, new Date(Date.UTC(2026, 11, 8, 12)))).toBe(2);
    expect(movesImproved(hs, new Date(Date.UTC(2026, 11, 12, 12)))).toBe(0); // more reps at 10 kg on 6 Dec is no record
  });
});

describe('biggestGains', () => {
  it('ranks moves by how many times better they got, by reps, seconds or weight', () => {
    const dips = ex('Dips');
    const pike = ex('Pike stretch', { kind: 'time' });
    const { hs } = histories([
      ...weightedPlan, [dips, 0, [{ reps: 10 }]], [dips, 1, [{ reps: 12 }]], [dips, 2, [{ reps: 11 }]],
      [pike, 0, [{ duration_seconds: 20 }]], [pike, 4, [{ duration_seconds: 60 }]],
    ]);
    expect(biggestGains(hs)).toEqual([
      { exerciseId: pike.id, name: 'Pike stretch', gain: '+40s', unit: '', from: '20s', best: '1:00', since: '2026-12-01' },
      { exerciseId: wp.id, name: 'Weighted pull-up', gain: '+5', unit: 'kg', from: '5', best: '10 kg', since: '2026-12-01' },
      { exerciseId: dips.id, name: 'Dips', gain: '+2', unit: 'reps', from: '10', best: '12', since: '2026-12-01' },
    ]);
    expect(biggestGains(hs, 1)).toHaveLength(1);
  });

  it('lists a move done both ways once, with the way that improved most, and no rounding noise', () => {
    const pull = ex('Pull-up');
    const { hs } = histories([[pull, 0, [{ reps: 10 }, { reps: 5, weight_kg: 1.1 }]], [pull, 1, [{ reps: 11 }, { reps: 5, weight_kg: 3.3 }]]]);
    expect(biggestGains(hs)).toMatchObject([{ gain: '+2.2', unit: 'kg', best: '3.3 kg' }]);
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

describe('wayStory', () => {
  const now = new Date(Date.UTC(2026, 11, 11, 7));

  it('tells the record, its day and the start; there is no next weight to aim for', () => {
    const { hs } = histories(weightedPlan);
    expect(wayStory(hs.get(wp.id)!, 'weight', now)).toEqual({ best: 10, date: '2026-12-04', from: 5, since: '2026-12-01', recent: true, next: null });
    expect(wayStory(hs.get(wp.id)!, 'weight', new Date(day(11)))).toMatchObject({ recent: false });
  });

  it.each([[55, 60], [57, 60], [60, 65]])('a %is hold aims for %is', (held, next) => {
    const plank = ex('Plank', { kind: 'time' });
    const { hs } = histories([[plank, 0, [{ duration_seconds: held }]]]);
    expect(wayStory(hs.get(plank.id)!, 'bodyweight', now)).toEqual({ best: held, date: '2026-12-01', from: held, since: '2026-12-01', recent: false, next });
  });

  it('a workout after the record does not move its day', () => {
    const dips = ex('Dips');
    const { hs } = histories([[dips, 0, [{ reps: 0 }]], [dips, 1, [{ reps: 8 }]], [dips, 2, [{ reps: 12 }]], [dips, 3, [{ reps: 12 }]]]);
    expect(wayStory(hs.get(dips.id)!, 'bodyweight', now)).toMatchObject({ best: 12, date: '2026-12-03', from: 8, since: '2026-12-02', next: 13 });
  });
});

describe('recordsBeatenIn', () => {
  it('describes each record with what it beat', () => {
    const dips = ex('Dips');
    const { hs, sessions } = histories([
      ...weightedPlan,
      [dips, 0, [{ reps: 11 }]], [dips, 5, [{ reps: 12 }, { reps: 10 }]],
    ]);
    // Exercises in name order.
    expect(recordsBeatenIn(hs, sessions.get(5)!.id)).toEqual([{ exerciseId: dips.id, text: 'Dips: 12 reps (was 11)' }]);
    expect(recordsBeatenIn(hs, sessions.get(3)!.id)).toEqual([{ exerciseId: wp.id, text: 'Weighted pull-up: 10 kg (was 5 kg)' }]);
  });
});

describe('a weight that was tried but not lifted', () => {
  it('changes nothing in what the app tells', () => {
    const bench = ex('Bench press');
    const { hs } = histories([[bench, 0, [{ reps: 5, weight_kg: 80 }]], [bench, 1, [{ reps: 0, weight_kg: 100 }]]]);
    expect(recentRecords(hs)).toEqual([]);
    expect(exerciseSummaries(hs)[0]).toMatchObject({ headline: 'Heaviest 80 kg', trend: [80] });
    expect(wayStory(hs.get(bench.id)!, 'weight', new Date(day(1)))).toMatchObject({ best: 80, date: '2026-12-01' });
  });
});
