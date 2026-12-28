import { describe, expect, it } from 'vitest';
import { newRow } from '../../db/rows';
import type { Exercise, SetLog, WorkoutSession } from '../../db/types';
import { buildHistories, type ExerciseHistory } from '../progress/records';
import { progressPictures } from './progress';

const START = Date.UTC(2026, 9, 3, 8); // 3 Oct
const at = (day: number) => new Date(START + day * 86_400_000);

// One set per entry: [day, value, kg]
function history(kind: Exercise['kind'], plan: [number, number, number | null][]): ExerciseHistory {
  const e = newRow<Exercise>({ name: 'Bench press', kind, notes: 'my private note', has_photo: true, weight_kg: null, per_side: false, main_muscles: '', helper_muscles: '' });
  // Entries of the same day belong to one workout.
  const byDay = new Map(plan.map(([d]) => [d, newRow<WorkoutSession>({ routine_id: null, started_at: at(d).toISOString(), ended_at: at(d).toISOString(), paused_seconds: 0 })]));
  const sessions = [...byDay.values()];
  const sets = plan.map(([, v, kg], i) => newRow<SetLog>({
    session_id: byDay.get(plan[i][0])!.id, exercise_id: e.id, routine_exercise_id: null, set_number: 1, target_reps: null, target_seconds: null,
    reps: kind === 'reps' ? v : null, duration_seconds: kind === 'time' ? v : null, rest_taken_seconds: null,
    completed_at: at(plan[i][0]).toISOString(), weight_kg: kg, right_duration_seconds: null,
  }));
  return buildHistories({ exercises: [e], sessions, sets }).get(e.id)!;
}
const lineOf = (h: ExerciseHistory, day: number) => {
  const p = progressPictures(h, at(day)).find((x) => x.kind === 'line');
  return p?.kind === 'line' ? p : undefined;
};
const bestOf = (h: ExerciseHistory, day: number, pick?: (e: ExerciseHistory['events'][number]) => boolean) => {
  const p = progressPictures(h, at(day), pick ? h.events.find(pick) : undefined).find((x) => x.kind === 'best');
  return p?.kind === 'best' ? p : undefined;
};

describe('progressPictures', () => {
  const climb = history('reps', [[0, 8, 60], [7, 8, 65], [14, 8, 70], [21, 12, 50], [28, 8, 75]]);

  it('shows the weight going up, and a light day does not pull the line down', () => {
    const p = lineOf(climb, 28)!;
    expect(p.points.map((x) => x.value)).toEqual([60, 65, 70, 70, 75]);
    expect(p).toMatchObject({ title: 'Bench press', from: '60', to: '75 kg', caption: '15 kg heavier in 4 weeks' });
    expect([p.points[0].date, p.points[4].date]).toEqual(['3 Oct', '31 Oct']);
  });

  it('shows reps or time when the weight stayed the same', () => {
    expect(lineOf(history('reps', [[0, 8, 80], [21, 12, 80]]), 21)).toMatchObject({ from: '8', to: '12 reps', caption: '4 more reps at 80 kg in 3 weeks' });
    expect(lineOf(history('reps', [[0, 5, null], [1, 6, null]]), 1)).toMatchObject({ from: '5', to: '6 reps', caption: '1 more rep in 1 day' });
    expect(lineOf(history('time', [[0, 30, null], [13, 45, null]]), 13)).toMatchObject({ from: '30', to: '45 s', caption: '15 s longer in 13 days' });
    expect(lineOf(history('time', [[0, 45, null], [14, 90, null]]), 14)).toMatchObject({ from: '45 s', to: '1:30', caption: '45 s longer in 2 weeks' });
  });

  it('starts at the first workout that counts, and ends at the best', () => {
    expect(lineOf(history('reps', [[0, 10, null], [7, 5, 10], [14, 5, 20], [21, 5, 15]]), 21)!.points.map((x) => x.value)).toEqual([10, 20]);
    expect(lineOf(history('reps', [[0, 0, null], [7, 1, null], [14, 3, null]]), 14)!.points.map((x) => x.value)).toEqual([1, 3]);
  });

  it('shows the dark one first, or the yellow one when opened from a record', () => {
    expect(progressPictures(climb, at(28)).map((p) => p.look)).toEqual(['dark', 'yellow']);
    expect(progressPictures(climb, at(28), climb.events[0]).map((p) => p.look)).toEqual(['yellow', 'dark']);
  });

  it('shows exactly the record it was opened from', () => {
    expect(bestOf(climb, 14, (e) => e.type === 'heaviest' && e.value === 70)).toEqual({
      kind: 'best', look: 'yellow', heading: 'New personal best', big: '70', unit: 'kg · 8 reps', title: 'Bench press', note: 'Before: 65 kg · started at 60 kg on 3 Oct',
    });
    const push = history('reps', [[0, 8, null], [7, 13, null], [14, 15, null]]);
    expect(bestOf(push, 14, (e) => e.type === 'bucket' && e.value === 15)).toMatchObject({ big: '15', unit: 'reps', note: 'Before: 13 · started at 8 on 3 Oct' });
    const atWeight = history('reps', [[0, 8, 80], [7, 10, 80]]);
    // The start is also what was beaten: said once.
    expect(bestOf(atWeight, 7, (e) => e.type === 'bucket')).toMatchObject({ big: '10', unit: 'reps · 80 kg', note: 'Before: 8' });
  });

  it('otherwise shows the heaviest weight with its most reps', () => {
    const h = history('reps', [[0, 5, 80], [7, 12, 60], [14, 6, 80]]);
    expect(bestOf(h, 14)).toMatchObject({ heading: 'New personal best', big: '80', unit: 'kg · 6 reps', note: 'Before: 5 reps' });
  });

  it('writes a hold as seconds, or minutes from 60 s', () => {
    expect(bestOf(history('time', [[0, 30, null], [1, 45, null]]), 1)).toMatchObject({ big: '45', unit: 'seconds', note: 'Before: 30 s' });
    expect(bestOf(history('time', [[0, 30, null], [1, 90, null]]), 1)).toMatchObject({ big: '1:30', unit: 'minutes' });
  });

  it('says "New" only in the first 7 days', () => {
    expect(bestOf(climb, 31)!.heading).toBe('New personal best');
    for (const pick of [undefined, (e: { type: string; value: number }) => e.type === 'heaviest' && e.value === 75]) {
      expect(bestOf(climb, 49, pick)).toMatchObject({ heading: 'Personal best', note: 'Set on 31 Oct · started at 60 kg on 3 Oct' });
    }
  });

  it('has only the yellow one when there is no way up to show', () => {
    expect(progressPictures(history('reps', [[0, 12, null]]), at(0))).toEqual([
      { kind: 'best', look: 'yellow', heading: 'First time', big: '12', unit: 'reps', title: 'Bench press', note: '3 Oct' },
    ]);
    const flat = progressPictures(history('reps', [[0, 12, null], [2, 12, null]]), at(2));
    expect(flat).toMatchObject([{ kind: 'best', heading: 'Personal best', note: 'Set on 3 Oct' }]);
  });

  describe('a weight that was tried but not lifted', () => {
    const failed: [number, number, number][] = [[0, 5, 80], [7, 5, 80], [7, 0, 100]];

    it('is never shown as reached', () => {
      const pictures = progressPictures(history('reps', failed), at(7));
      expect(pictures).toMatchObject([{ kind: 'best', big: '80', unit: 'kg · 5 reps', heading: 'Personal best' }]);
      expect(JSON.stringify(pictures)).not.toContain('100');
    });
    it('opened from its own record, shows the real best', () => {
      expect(bestOf(history('reps', failed), 7, (e) => e.type === 'heaviest')).toMatchObject({ big: '80', unit: 'kg · 5 reps' });
    });
    it('in the first workout still leaves something to share', () => {
      expect(progressPictures(history('reps', [[0, 5, 80], [0, 0, 100]]), at(0))).toMatchObject([{ heading: 'First time', big: '80' }]);
    });
    it('does not hide more reps at the real weight', () => {
      expect(lineOf(history('reps', [[0, 5, 80], [7, 8, 80], [7, 0, 100]]), 7)).toMatchObject({ from: '5', to: '8 reps', caption: '3 more reps at 80 kg in 7 days' });
    });
    it('is not what a later record beat', () => {
      const h = history('reps', [...failed, [14, 3, 110]]);
      expect(bestOf(h, 14)).toMatchObject({ heading: 'New personal best', big: '110', note: 'Before: 80 kg' });
      expect(bestOf(h, 14, (e) => e.type === 'heaviest' && e.value === 110)).toMatchObject({ note: 'Before: 80 kg' });
      // Heavier than ever lifted, although a failed try was heavier still.
      expect(bestOf(history('reps', [...failed, [14, 5, 90]]), 14)).toMatchObject({ heading: 'New personal best', big: '90', note: 'Before: 80 kg' });
    });
  });

  it('a first success after 0 reps is new, without a "Before: 0"', () => {
    const h = history('reps', [[0, 0, null], [7, 3, null]]);
    for (const pick of [undefined, (e: { type: string }) => e.type === 'bucket']) {
      expect(bestOf(h, 7, pick)).toMatchObject({ heading: 'New personal best', big: '3', note: 'Set on 10 Oct' });
    }
  });

  it('has nothing to show for a move nobody managed yet', () => {
    expect(progressPictures(history('reps', [[0, 0, null]]), at(0))).toEqual([]);
  });

  it('never carries a note', () => {
    expect(JSON.stringify(progressPictures(climb, at(28)))).not.toContain('private');
  });
});
