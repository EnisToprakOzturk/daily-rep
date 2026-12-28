import { describe, expect, it } from 'vitest';
import { newRow } from '../../db/rows';
import type { Exercise, SetLog } from '../../db/types';
import { describePicture, fileName } from './picture';
import { workoutPictures, type WorkoutInput } from './workout';

const ex = (name: string, extra: Partial<Exercise> = {}) =>
  newRow<Exercise>({ name, kind: 'reps', notes: 'my private note', has_photo: true, weight_kg: null, per_side: false, main_muscles: 'chest', helper_muscles: 'triceps', ...extra });
const set = (e: Exercise, extra: Partial<SetLog>) =>
  newRow<SetLog>({
    session_id: 's', exercise_id: e.id, routine_exercise_id: null, set_number: 1, target_reps: null, target_seconds: null, reps: null,
    duration_seconds: null, rest_taken_seconds: null, completed_at: '2026-12-27T08:00:00Z', weight_kg: null, right_duration_seconds: null, ...extra,
  });
const bench = ex('Bench press');
const pushUp = ex('Push-up');
const plank = ex('Plank', { kind: 'time', main_muscles: 'abs', helper_muscles: '' });
const all = [bench, pushUp, plank];

function pictures(sets: SetLog[], extra: Partial<WorkoutInput> = {}) {
  const exercises = new Map(all.map((e) => [e.id, e]));
  const made = workoutPictures({ name: 'Push Day', date: '2026-12-27', minutes: 52, sets, records: [], exercises, nameOf: (id) => exercises.get(id)!.name, ...extra });
  return made.map((p) => (p.kind === 'workout' ? p : expect.fail('not a workout picture')));
}
const line = (sets: SetLog[]) => pictures(sets)[0].moves[0];

describe('workoutPictures', () => {
  it('is yellow first with a new record, dark first without', () => {
    const sets = [set(bench, { reps: 8, weight_kg: 80 })];
    expect(pictures(sets, { records: [{ exerciseId: bench.id, text: '' }] }).map((p) => p.look)).toEqual(['yellow', 'dark']);
    expect(pictures(sets).map((p) => p.look)).toEqual(['dark', 'yellow']);
  });

  it('writes the sets of a move as short as it can', () => {
    const reps = (...xs: [number, number | null][]) => line(xs.map(([r, kg]) => set(bench, { reps: r, weight_kg: kg })));
    expect(reps([8, 80], [8, 80], [8, 80], [8, 80])).toMatchObject({ text: '4 × 8 · 80 kg', short: '4 sets' });
    expect(reps([15, null], [15, null], [15, null]).text).toBe('3 × 15');
    expect(reps([10, 20], [10, 20], [8, 20]).text).toBe('10, 10, 8 · 20 kg');
    expect(reps([8, 60], [6, 72.5]).text).toBe('8 @ 60 kg, 6 @ 72.5 kg');
    // 0 kg and no weight both mean no added load.
    expect(reps([8, 0])).toMatchObject({ text: '1 × 8', short: '1 set' });
    expect(line([45, 45, 45].map((s) => set(plank, { duration_seconds: s }))).text).toBe('3 × 45 s');
    expect(line([set(plank, { duration_seconds: 30, right_duration_seconds: 28 })]).text).toBe('1 × 30/28 s');
  });

  it('lists the moves in the order they were done, with a trophy only on a record', () => {
    const sets = [set(pushUp, { reps: 5 }), set(bench, { reps: 5 }), set(pushUp, { reps: 5 })];
    const [p] = pictures(sets, { records: [{ exerciseId: bench.id, text: 'a' }, { exerciseId: bench.id, text: 'b' }] });
    expect(p.moves.map((m) => [m.name, m.record])).toEqual([['Push-up', false], ['Bench press', true]]);
    expect(p).toMatchObject({ title: 'Push Day', date: '27 Dec', levels: { chest: 'main', triceps: 'helper' } });
    expect(p.stats).toEqual([{ value: '52 min', label: 'Time' }, { value: '3', label: 'Sets' }, { value: '2', label: 'New records' }]);
  });

  it('leaves out what is not there', () => {
    const one = [set(bench, { reps: 5 })];
    expect(pictures(one, { minutes: null })[0].stats).toEqual([{ value: '1', label: 'Set' }]);
    expect(pictures(one, { records: [{ exerciseId: bench.id, text: '' }] })[0].stats[2]).toEqual({ value: '1', label: 'New record' });
  });

  it('never carries a note or a photo', () => {
    expect(JSON.stringify(pictures([set(bench, { reps: 5 })]))).not.toMatch(/private|photo/);
  });

  it('has words for screen readers and a safe file name', () => {
    const [p] = pictures([set(bench, { reps: 8, weight_kg: 80 })]);
    expect(describePicture(p)).toBe('Push Day, 27 Dec. 52 min time, 1 set. Bench press 1 × 8 · 80 kg');
    expect(fileName(p, '2026-12-27')).toBe('daily-rep-push-day-2026-12-27.png');
    expect(fileName({ ...p, title: 'Çekiş / Sırt' }, '2026-12-27')).toBe('daily-rep-cekis-sirt-2026-12-27.png');
    expect(fileName({ ...p, title: '💪' }, '2026-12-27')).toBe('daily-rep-2026-12-27.png');
  });
});

describe('the file name', () => {
  it('has no double hyphen when a long title is cut between two words', () => {
    // The 40th character is the space before "workout".
    const [p] = pictures([set(bench, { reps: 8 })], { name: `${'a'.repeat(39)} workout` });
    expect(fileName(p, '2026-12-27')).toBe(`daily-rep-${'a'.repeat(39)}-2026-12-27.png`);
  });
});
