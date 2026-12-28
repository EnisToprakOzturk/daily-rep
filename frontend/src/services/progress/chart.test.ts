import { describe, expect, it } from 'vitest';
import { newRow } from '../../db/rows';
import type { Exercise, SetLog, WorkoutSession } from '../../db/types';
import { chartView, firstPeriod } from './chart';
import { buildHistories, type ExerciseHistory } from './records';

// Local noon, so a day is the same day in every time zone the tests run in.
const at = (date: string) => new Date(`${date}T12:00:00`);

// One set per entry: [date, reps or seconds, kg]
function history(plan: [string, number, number?][], kind: Exercise['kind'] = 'reps'): ExerciseHistory {
  const e = newRow<Exercise>({ name: 'Move', kind, notes: '', has_photo: false, weight_kg: null, per_side: false, main_muscles: '', helper_muscles: '' });
  const byDay = new Map(plan.map(([d]) => [d, newRow<WorkoutSession>({ routine_id: null, started_at: at(d).toISOString(), ended_at: at(d).toISOString(), paused_seconds: 0 })]));
  const sets = plan.map(([d, v, kg]) => newRow<SetLog>({
    session_id: byDay.get(d)!.id, exercise_id: e.id, routine_exercise_id: null, set_number: 1, target_reps: null, target_seconds: null,
    reps: kind === 'reps' ? v : null, duration_seconds: kind === 'time' ? v : null, rest_taken_seconds: null,
    completed_at: at(d).toISOString(), weight_kg: kg ?? null, right_duration_seconds: null,
  }));
  return buildHistories({ exercises: [e], sessions: [...byDay.values()], sets }).get(e.id)!;
}
/** A workout every `step` days, `count` times, ending on `last`. */
function every(step: number, count: number, last: string, value: (i: number) => [number, number?]): [string, number, number?][] {
  return Array.from({ length: count }, (_, i) => {
    const d = at(last);
    d.setDate(d.getDate() - step * (count - 1 - i));
    const p = (n: number) => String(n).padStart(2, '0');
    return [`${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, ...value(i)];
  });
}

describe('chartView: month', () => {
  it('shows every workout of the last 30 days, with the next target', () => {
    const v = chartView(history([['2026-11-28', 5], ['2026-11-29', 6], ['2026-12-10', 8], ['2026-12-28', 7]]), 'bodyweight', 'month', at('2026-12-28'));
    expect(v).toMatchObject({ caption: 'Reps, every workout', next: { value: 9, text: '9' } });
    expect(v.points.map((p) => [p.text, p.axis, p.readout])).toEqual([
      ['6', '29 Nov', '29 Nov · 6 reps · new record'], ['8', '10 Dec', '10 Dec · 8 reps · new record'], ['7', '28 Dec', '28 Dec · 7 reps'],
    ]);
  });
  it('never groups, however busy the month was', () => {
    expect(chartView(history(every(1, 40, '2026-12-28', () => [5])), 'bodyweight', 'month', at('2026-12-28')).points).toHaveLength(30);
  });
  it('is empty after a longer break', () => {
    expect(chartView(history([['2026-10-01', 5]]), 'bodyweight', 'month', at('2026-12-28')).points).toEqual([]);
  });
});

describe('chartView: year', () => {
  it('is the 12 months up to this one: in March, April to March', () => {
    const h = history(every(7, 80, '2027-03-15', (i) => [5 + Math.floor(i / 8)]));
    const v = chartView(h, 'bodyweight', 'year', at('2027-03-15'));
    expect(v.caption).toBe('Reps, best of each month');
    expect(v.points.map((p) => p.axis).join('')).toBe('AMJJASONDJFM');
    expect(v.points[0].readout).toMatch(/^April 2026 · /);
    expect(v.points[11].readout).toMatch(/^March 2027 · 14 reps/);
    expect(v.next).toBeNull();
  });
  it('shows every workout up to 12', () => {
    const v = chartView(history(every(25, 12, '2026-12-28', () => [5])), 'bodyweight', 'year', at('2026-12-28'));
    expect(v.points).toHaveLength(12);
    expect(v.caption).toBe('Reps, every workout');
  });
  it('a short, busy history is grouped by week, not squeezed into one or two months', () => {
    const v = chartView(history(every(2, 16, '2026-12-28', (i) => [5 + i])), 'bodyweight', 'year', at('2026-12-28'));
    expect(v.caption).toBe('Reps, best of each week');
    // 28 December 2026 is a Monday.
    expect(v.points[v.points.length - 1]).toMatchObject({ axis: '28 Dec', readout: 'Week of 28 Dec · 20 reps · new record' });
    expect(v.points).toHaveLength(6);
  });
});

describe('chartView: all time', () => {
  const long = history(every(4, 160, '2026-12-28', (i) => [i === 0 ? 3 : 5 + Math.floor(i / 12)]));

  it('starts at the very first workout, then the best of every 3 months', () => {
    const v = chartView(long, 'bodyweight', 'all', at('2026-12-28'));
    expect(v.caption).toBe('Reps, best of every 3 months');
    expect(v.points[0]).toMatchObject({ text: '3', axis: 'Start', readout: 'First workout, 1 Apr 2025 · 3 reps' });
    expect(v.points[v.points.length - 1]).toMatchObject({ axis: 'Oct ’26', edge: 'Dec ’26', readout: 'Oct to Dec 2026 · 18 reps · new record' });
    expect(v.points).toHaveLength(8);
  });
  it('says the year of a workout in another one', () => {
    const v = chartView(history([['2025-12-30', 5], ['2026-12-28', 6]]), 'bodyweight', 'all', at('2026-12-28'));
    expect(v.points.map((p) => p.readout)).toEqual(['30 Dec 2025 · 5 reps', '28 Dec · 6 reps · new record']);
  });
});

describe('chartView: with weight', () => {
  it('shows the heaviest weight of each workout, and its reps in the text', () => {
    const v = chartView(history([['2026-12-20', 5, 80], ['2026-12-20', 12, 60], ['2026-12-28', 3, 82.5]]), 'weight', 'month', at('2026-12-28'));
    expect(v).toMatchObject({ caption: 'Heaviest weight, every workout', next: null });
    expect(v.points.map((p) => [p.text, p.readout])).toEqual([['80', '20 Dec · 80 kg × 5 reps'], ['82.5', '28 Dec · 82.5 kg × 3 reps · new record']]);
  });
  it('of the same weight in one month, shows the one with the most reps', () => {
    const h = history(every(3, 100, '2026-12-28', (i) => [i === 95 ? 9 : 5, 80]));
    const { points } = chartView(h, 'weight', 'year', at('2026-12-28'));
    expect(points[points.length - 1].readout).toBe('December 2026 · 80 kg × 9 reps');
  });
  it('a hold with weight tells its seconds', () => {
    expect(chartView(history([['2026-12-28', 75, 20]], 'time'), 'weight', 'month', at('2026-12-28')).points[0].readout).toBe('28 Dec · 20 kg × 1:15');
  });
  it('done both ways: each chart has only its own workouts', () => {
    const h = history([['2026-12-20', 12], ['2026-12-28', 5, 10]]);
    expect(chartView(h, 'bodyweight', 'all', at('2026-12-28')).points.map((p) => p.text)).toEqual(['12']);
    expect(chartView(h, 'weight', 'all', at('2026-12-28')).points.map((p) => p.text)).toEqual(['10']);
  });
});

it('holds are written as the app writes them', () => {
  const v = chartView(history([['2026-12-20', 45], ['2026-12-28', 75]], 'time'), 'bodyweight', 'month', at('2026-12-28'));
  expect(v).toMatchObject({ caption: 'Longest hold, every workout', next: { value: 80, text: '1:20' }, points: [{ text: '45s' }, { text: '1:15' }] });
});

it('opens on the first period with a workout in it', () => {
  const now = at('2026-12-28');
  expect(firstPeriod(history([['2026-12-10', 5]]), 'bodyweight', now)).toBe('month');
  expect(firstPeriod(history([['2026-06-10', 5]]), 'bodyweight', now)).toBe('year');
  expect(firstPeriod(history([['2024-06-10', 5]]), 'bodyweight', now)).toBe('all');
});
