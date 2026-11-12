import { beforeEach, describe, expect, it } from 'vitest';
import { makeTestDb } from '../../test/fixtures';
import { createHabitRepo } from '../db/repos/habitRepo';
import { createSessionRepo } from '../db/repos/sessionRepo';
import { createActivityService } from './activity';
import type { LocalDate } from '../db/types';

const D: LocalDate = '2026-11-11';
// Local wall-clock times on D and the day before, as ISO instants.
const at = (date: LocalDate, hh: number) => new Date(`${date}T${String(hh).padStart(2, '0')}:00:00`).toISOString();

let db: ReturnType<typeof makeTestDb>;
let habits: ReturnType<typeof createHabitRepo>;
let sessions: ReturnType<typeof createSessionRepo>;
let activity: ReturnType<typeof createActivityService>;

beforeEach(async () => {
  db = makeTestDb();
  habits = createHabitRepo(db);
  sessions = createSessionRepo(db);
  activity = createActivityService({ db, habits });
  await habits.ensureActivityHabit();
});

const workoutDone = async (date: LocalDate) => {
  const w = (await habits.list({ includeArchived: true })).find((h) => h.kind === 'workout');
  return w ? (await habits.getLog(w.id, date))?.done ?? false : false;
};

async function finishedSession(startedAt: string) {
  const s = await sessions.create(null, startedAt);
  return sessions.end(s.id, new Date(Date.parse(startedAt) + 30 * 60_000).toISOString());
}

describe('activity service', () => {
  it('tick sets the activity log done and ticks Workout for the same date', async () => {
    await habits.ensureWorkoutHabit();
    await activity.tick(D);
    expect((await activity.today(D)).log?.done).toBe(true);
    expect(await workoutDone(D)).toBe(true);
    expect(await workoutDone('2026-11-10')).toBe(false);
  });

  it('tick creates the Workout habit when none exists', async () => {
    await activity.tick(D);
    expect(await workoutDone(D)).toBe(true);
  });

  it('update saves note/duration/distance on the day log', async () => {
    await activity.tick(D);
    await activity.update(D, { note: 'Swim', duration_minutes: 65 });
    await activity.update(D, { distance_m: 1500, distance_unit: 'm' });
    expect((await activity.today(D)).log).toMatchObject({ note: 'Swim', duration_minutes: 65, distance_m: 1500, distance_unit: 'm', done: true });
  });

  it('update with onlyIfTicked writes nothing on an unticked day', async () => {
    await activity.tick(D);
    await activity.untick(D);
    await activity.update(D, { note: 'late draft' }, { onlyIfTicked: true });
    expect((await activity.today(D)).log).toMatchObject({ done: false, note: '' });
    expect(await workoutDone(D)).toBe(false);
  });

  it('untick clears all activity fields and unticks Workout when no finished session that day', async () => {
    await activity.tick(D);
    await activity.update(D, { note: 'Run', duration_minutes: 32, distance_m: 5200, distance_unit: 'km' });
    await activity.untick(D);
    expect((await activity.today(D)).log).toMatchObject({ done: false, note: '', duration_minutes: null, distance_m: null, distance_unit: null });
    expect(await workoutDone(D)).toBe(false);
  });

  it('untick keeps Workout ticked when a finished live session started that local day', async () => {
    await finishedSession(at(D, 7));
    await activity.tick(D);
    await activity.untick(D);
    expect(await workoutDone(D)).toBe(true);
  });

  it('untick unticks Workout when the only sessions that day are unfinished or deleted', async () => {
    await sessions.create(null, at(D, 7));
    const gone = await finishedSession(at(D, 9));
    await db.workout_sessions.update(gone.id, { deleted_at: at(D, 10) });
    await activity.tick(D);
    await activity.untick(D);
    expect(await workoutDone(D)).toBe(false);
  });

  it('a finished session on the previous local day does not keep the day ticked', async () => {
    await finishedSession(at('2026-11-10', 23));
    await activity.tick(D);
    await activity.untick(D);
    expect(await workoutDone(D)).toBe(false);
  });
});
