import { describe, expect, it } from 'vitest';
import { newRow } from '../../db/rows';
import type { Exercise, SetLog, WorkoutSession } from '../../db/types';
import { buildHistories, lastWay, type ExerciseHistory, type RecordEvent } from '../progress/records';
import { progressPictures as picturesOf } from './progress';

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
// As on the move's page, which opens on the way done last.
const progressPictures = (h: ExerciseHistory, now: Date, record?: RecordEvent) => picturesOf(h, now, record?.way ?? lastWay(h), record);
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

  it('shows reps or time without weight, and no way up while the weight stays the same', () => {
    expect(lineOf(history('reps', [[0, 8, 80], [21, 12, 80]]), 21)).toBeUndefined();
    expect(lineOf(history('reps', [[0, 5, null], [1, 6, null]]), 1)).toMatchObject({ from: '5', to: '6 reps', caption: '1 more rep in 1 day' });
    expect(lineOf(history('time', [[0, 30, null], [13, 45, null]]), 13)).toMatchObject({ from: '30', to: '45 s', caption: '15 s longer in 13 days' });
    expect(lineOf(history('time', [[0, 45, null], [14, 90, null]]), 14)).toMatchObject({ from: '45 s', to: '1:30', caption: '45 s longer in 2 weeks' });
  });

  it('starts at the first workout that counts, and ends at the best', () => {
    expect(lineOf(history('reps', [[0, 10, null], [7, 5, 10], [14, 5, 20], [21, 5, 15]]), 21)!.points.map((x) => x.value)).toEqual([10, 20]);
    expect(lineOf(history('reps', [[0, 0, null], [7, 1, null], [14, 3, null]]), 14)!.points.map((x) => x.value)).toEqual([1, 3]);
  });

  it('shows the dark one first, or the yellow one when opened from a record', () => {
    expect(progressPictures(climb, at(28)).map((p) => p.kind)).toEqual(['line', 'bars', 'best']);
    expect(progressPictures(climb, at(28), climb.events[0]).map((p) => p.kind)).toEqual(['best', 'line', 'bars']);
  });

  it('shows exactly the record it was opened from', () => {
    expect(bestOf(climb, 14, (e) => e.way === 'weight' && e.value === 70)).toEqual({
      kind: 'best', look: 'yellow', heading: 'New personal best', big: '70', unit: 'kg · 8 reps', title: 'Bench press', date: '17 October 2026', note: 'Before: 65 kg · started at 60 kg on 3 Oct',
    });
    const push = history('reps', [[0, 8, null], [7, 13, null], [14, 15, null]]);
    expect(bestOf(push, 14, (e) => e.value === 15)).toMatchObject({ big: '15', unit: 'reps', note: 'Before: 13 · started at 8 on 3 Oct' });
    // The start is also what was beaten: said once.
    expect(bestOf(push, 14, (e) => e.value === 13)).toMatchObject({ big: '13', note: 'Before: 8' });
  });

  it('otherwise shows the heaviest weight, from the day it was first lifted', () => {
    const h = history('reps', [[0, 5, 80], [7, 12, 60], [14, 6, 85], [21, 9, 85]]);
    expect(bestOf(h, 14)).toMatchObject({ heading: 'New personal best', big: '85', unit: 'kg · 6 reps', date: '17 October 2026', note: 'Before: 80 kg' });
  });

  it('a move done both ways has pictures for each', () => {
    const h = history('reps', [[0, 8, null], [7, 10, null], [7, 5, 10], [14, 5, 20]]);
    expect(picturesOf(h, at(14), 'weight')).toMatchObject([{ from: '10', to: '20 kg' }, {}, { big: '20', note: 'Before: 10 kg' }]);
    expect(picturesOf(h, at(14), 'bodyweight')).toMatchObject([{ from: '8', to: '10 reps' }, {}, { big: '10', unit: 'reps', note: 'Before: 8' }]);
  });

  it('writes a hold as seconds, or minutes from 60 s', () => {
    expect(bestOf(history('time', [[0, 30, null], [1, 45, null]]), 1)).toMatchObject({ big: '45', unit: 'seconds', note: 'Before: 30 s' });
    expect(bestOf(history('time', [[0, 30, null], [1, 90, null]]), 1)).toMatchObject({ big: '1:30', unit: 'minutes' });
  });

  describe('the bars', () => {
    const barsOf = (h: ExerciseHistory, day: number) => {
      const p = progressPictures(h, at(day)).find((x) => x.kind === 'bars');
      return p?.kind === 'bars' ? p : undefined;
    };

    it('show every workout as it was, and which were a new best', () => {
      const p = barsOf(climb, 28)!;
      expect(p.bars.map((b) => [b.text, b.best])).toEqual([['60', true], ['65', true], ['70', true], ['50', false], ['75', true]]);
      expect(p).toMatchObject({ title: 'Bench press', from: '60', to: '75 kg', start: '3 Oct', end: '31 Oct', caption: '15 kg heavier in 4 weeks', note: '5 workouts · 3 new bests' });
    });
    it('end at the best, and say one new best', () => {
      expect(barsOf(history('reps', [[0, 5, null], [1, 6, null], [2, 4, null]]), 2)).toMatchObject({ bars: [{ value: 5 }, { value: 6 }], note: '2 workouts · 1 new best' });
    });
    it('are left out together with the line', () => {
      expect(barsOf(history('reps', [[0, 12, null], [2, 12, null]]), 2)).toBeUndefined();
    });
    it('do not count a workout where the weight was only tried', () => {
      expect(barsOf(history('reps', [[0, 5, 80], [7, 0, 90], [14, 8, 85]]), 14)).toMatchObject({ bars: [{ text: '80' }, { text: '85' }], note: '2 workouts · 1 new best' });
    });
  });

  it('writes the numbers on the graph as the app does', () => {
    expect(lineOf(climb, 28)!.points.map((x) => x.text)).toEqual(['60', '65', '70', '70', '75']);
    expect(lineOf(history('time', [[0, 45, null], [7, 75, null]]), 7)!.points.map((x) => x.text)).toEqual(['45 s', '1:15']);
    // All under a minute: the headline already says seconds.
    expect(lineOf(history('time', [[0, 30, null], [7, 45, null]]), 7)!.points.map((x) => x.text)).toEqual(['30', '45']);
  });

  it('says the year when the start was in another one', () => {
    const h = history('reps', [[0, 8, 60], [100, 8, 70]]); // 3 Oct 2026, 11 Jan 2027
    expect(lineOf(h, 100)!.points.map((x) => x.date)).toEqual(['3 Oct 2026', '11 Jan 2027']);
    expect(bestOf(h, 150)).toMatchObject({ date: '11 January 2027', note: 'Started at 60 kg on 3 Oct 2026' });
  });

  it('says "New" only in the first 7 days', () => {
    expect(bestOf(climb, 31)!.heading).toBe('New personal best');
    for (const pick of [undefined, (e: { way: string; value: number }) => e.way === 'weight' && e.value === 75]) {
      expect(bestOf(climb, 49, pick)).toMatchObject({ heading: 'Personal best', date: '31 October 2026', note: 'Started at 60 kg on 3 Oct' });
    }
  });

  it('has only the yellow one when there is no way up to show', () => {
    expect(progressPictures(history('reps', [[0, 12, null]]), at(0))).toEqual([
      { kind: 'best', look: 'yellow', heading: 'First time', big: '12', unit: 'reps', title: 'Bench press', date: '3 October 2026', note: '' },
    ]);
    const flat = progressPictures(history('reps', [[0, 12, null], [2, 12, null]]), at(2));
    expect(flat).toMatchObject([{ kind: 'best', heading: 'Personal best', date: '3 October 2026', note: '' }]);
  });

  describe('a weight that was tried but not lifted', () => {
    const failed: [number, number, number][] = [[0, 5, 80], [7, 5, 80], [7, 0, 100]];

    it('is never shown as reached', () => {
      const pictures = progressPictures(history('reps', failed), at(7));
      expect(pictures).toMatchObject([{ kind: 'best', big: '80', unit: 'kg · 5 reps', heading: 'Personal best' }]);
      expect(JSON.stringify(pictures)).not.toContain('100');
    });
    it('in the first workout still leaves something to share', () => {
      expect(progressPictures(history('reps', [[0, 5, 80], [0, 0, 100]]), at(0))).toMatchObject([{ heading: 'First time', big: '80' }]);
    });
    it('is not what a later record beat', () => {
      const h = history('reps', [...failed, [14, 3, 110]]);
      expect(bestOf(h, 14)).toMatchObject({ heading: 'New personal best', big: '110', note: 'Before: 80 kg' });
      expect(bestOf(h, 14, (e) => e.way === 'weight' && e.value === 110)).toMatchObject({ note: 'Before: 80 kg' });
      // Heavier than ever lifted, although a failed try was heavier still.
      expect(bestOf(history('reps', [...failed, [14, 5, 90]]), 14)).toMatchObject({ heading: 'New personal best', big: '90', note: 'Before: 80 kg' });
    });
  });

  it('a first success after 0 reps is new, without a "Before: 0"', () => {
    const h = history('reps', [[0, 0, null], [7, 3, null]]);
    for (const pick of [undefined, (e: { way: string }) => e.way === 'bodyweight']) {
      expect(bestOf(h, 7, pick)).toMatchObject({ heading: 'New personal best', big: '3', date: '10 October 2026', note: '' });
    }
  });

  it('has nothing to show for a move nobody managed yet', () => {
    expect(progressPictures(history('reps', [[0, 0, null]]), at(0))).toEqual([]);
  });

  it('never carries a note', () => {
    expect(JSON.stringify(progressPictures(climb, at(28)))).not.toContain('private');
  });
});
