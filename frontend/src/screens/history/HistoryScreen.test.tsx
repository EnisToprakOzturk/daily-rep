import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ServicesProvider, createAppServices, type AppServices } from '../../services/container';
import { makeTestDb } from '../../../test/fixtures';
import { logger } from '../../lib/logger';
import HistoryScreen from './HistoryScreen';

// jsdom can't draw; what a picture says is read from its alt text.
vi.mock('../../services/pictures/draw', () => ({ pictureFile: vi.fn(async (_: unknown, name: string) => new File(['x'], name)) }));

// Wednesday 11 Nov 2026, local noon: the current week is Mon 9 - Sun 15 Nov.
const NOW = new Date(2026, 10, 11, 12, 0, 0).getTime();
const clock = () => NOW;
const at = (y: number, m: number, d: number, h = 10, min = 0) => new Date(y, m - 1, d, h, min).toISOString();

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

function renderScreen(s: AppServices) {
  render(
    <ServicesProvider services={s}>
      <MemoryRouter>
        <HistoryScreen />
      </MemoryRouter>
    </ServicesProvider>,
  );
}

const repsItem = (exercise_id: string) => ({
  exercise_id, target_sets: 2, target_reps: 10, target_seconds: null, rest_seconds: 90, superset_group: null,
});

async function seed() {
  const s = createAppServices(makeTestDb(), clock);
  const workout = await s.habits.ensureWorkoutHabit();
  const stretch = await s.habits.create('Stretch');
  await s.habits.setDone(workout.id, '2026-11-09', true);
  await s.habits.setDone(stretch.id, '2026-11-10', true);
  await s.habits.setDone(stretch.id, '2026-11-04', true);
  await s.dailyLogs.upsert('2026-11-09', { sleep_minutes: 450 });

  const dips = await s.exercises.create({ name: 'Dips', kind: 'reps', notes: '', has_photo: false });
  const pike = await s.exercises.create({ name: 'Pike push-ups', kind: 'reps', notes: '', has_photo: false });
  const routine = await s.routines.create('Push day');
  const slot = await s.routines.addItem(routine.id, repsItem(dips.id));

  const session = await s.sessions.create(routine.id, at(2026, 11, 9, 10, 0));
  await s.sessions.end(session.id, at(2026, 11, 9, 10, 42));
  const base = { session_id: session.id, routine_exercise_id: slot.id, target_reps: 10, target_seconds: null, duration_seconds: null, rest_taken_seconds: 90, weight_kg: null, right_duration_seconds: null, completed_at: at(2026, 11, 9, 10, 5) };
  // Dips mimics a row synced before weight_kg existed (field missing); Pike was done weighted.
  await s.sessions.addSet({ ...base, exercise_id: dips.id, set_number: 1, reps: 10, weight_kg: undefined as unknown as null });
  await s.sessions.addSet({ ...base, exercise_id: pike.id, set_number: 2, reps: 8, weight_kg: 12.5 });

  const quick = await s.sessions.create(null, at(2026, 11, 3, 18, 0));
  await s.sessions.end(quick.id, at(2026, 11, 3, 18, 20));
  return { s, dips, pike };
}

describe('HistoryScreen', () => {
  it('switches between Week, Month and Year', async () => {
    const { s } = await seed();
    renderScreen(s);
    const user = userEvent.setup();
    expect(await screen.findByRole('button', { name: 'Week' })).toHaveAttribute('aria-pressed', 'true');
    expect(await screen.findByRole('grid', { name: 'Habits this week' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Month' }));
    expect(await screen.findByLabelText('Habit')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Month' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: 'Year' }));
    expect(await screen.findByRole('img', { name: 'Average sleep per month' })).toBeInTheDocument();
  });

  it('moves the period with the previous/next buttons', async () => {
    const { s } = await seed();
    renderScreen(s);
    const user = userEvent.setup();
    const label = await screen.findByTestId('period-label');
    expect(label).toHaveTextContent('9 Nov');
    await user.click(screen.getByRole('button', { name: 'Previous period' }));
    expect(label).toHaveTextContent('2 Nov');
    expect(await screen.findByText('Quick workout')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next period' }));
    await user.click(screen.getByRole('button', { name: 'Next period' }));
    expect(label).toHaveTextContent('16 Nov');
    expect(await screen.findByText('No workouts this week')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Year' }));
    expect(label).toHaveTextContent('2026');
    await user.click(screen.getByRole('button', { name: 'Previous period' }));
    expect(label).toHaveTextContent('2025');
  });

  it('week view shows the habit grid, sleep and sessions; tapping one lists its moves with swaps marked', async () => {
    const { s } = await seed();
    renderScreen(s);
    const user = userEvent.setup();
    expect(await screen.findByLabelText('Workout 2026-11-09 done')).toBeInTheDocument();
    expect(screen.getByLabelText('Stretch 2026-11-09 not done')).toBeInTheDocument();
    expect(screen.getByLabelText('Stretch 2026-11-10 done')).toBeInTheDocument();
    expect(screen.getByText('7h30')).toBeInTheDocument();

    await user.click(await screen.findByRole('button', { name: /Push day/ }));
    expect(await screen.findByRole('heading', { name: 'Push day' })).toBeInTheDocument();
    expect(screen.getByText(/42 min/)).toBeInTheDocument();
    const moves = within(await screen.findByTestId('move-list')).getAllByRole('listitem');
    expect(moves).toHaveLength(2);
    expect(within(moves[0]).getByText('Dips')).toBeInTheDocument();
    expect(within(moves[0]).getByText('10 reps')).toBeInTheDocument();
    expect(within(moves[0]).queryByText(/swapped from/)).toBeNull();
    expect(within(moves[1]).getByText('Pike push-ups')).toBeInTheDocument();
    expect(within(moves[1]).getByText('swapped from Dips')).toBeInTheDocument();
    expect(within(moves[1]).getByText('8 reps @ 12.5 kg')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('grid', { name: 'Habits this week' })).toBeInTheDocument();
  });

  it('session detail shows both sides of a per-side hold', async () => {
    const { s } = await seed();
    const side = await s.exercises.create({ name: 'Side plank', kind: 'time', notes: '', has_photo: false, per_side: true });
    const session = await s.sessions.create(null, at(2026, 11, 10, 9, 0));
    await s.sessions.end(session.id, at(2026, 11, 10, 9, 10));
    await s.sessions.addSet({
      session_id: session.id, exercise_id: side.id, routine_exercise_id: null, set_number: 1, target_reps: null,
      target_seconds: null, reps: null, duration_seconds: 30, right_duration_seconds: 28, rest_taken_seconds: null,
      weight_kg: null, completed_at: at(2026, 11, 10, 9, 5),
    });
    renderScreen(s);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Quick workout/ }));
    expect(await screen.findByText('30s / 28s')).toBeInTheDocument();
  });

  it('a session starting exactly at the next period midnight is not shown in this week', async () => {
    const { s } = await seed();
    const edge = await s.sessions.create(null, at(2026, 11, 16, 0, 0));
    await s.sessions.end(edge.id, at(2026, 11, 16, 0, 30));
    renderScreen(s);
    const user = userEvent.setup();
    await screen.findByRole('button', { name: /Push day/ });
    expect(screen.getAllByTestId('session-row')).toHaveLength(1);
    expect(screen.queryByText('Quick workout')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Next period' }));
    expect(await screen.findByText('Quick workout')).toBeInTheDocument();
  });

  it('week grid rings today and leaves future days empty, like the Today screen', async () => {
    const { s } = await seed();
    renderScreen(s);
    expect(await screen.findByLabelText('Stretch 2026-11-11 not done')).toHaveClass('today');
    expect(screen.getByLabelText('Stretch 2026-11-12 not done')).toHaveClass('future');
    expect(screen.getByLabelText('Stretch 2026-11-10 done')).not.toHaveClass('future');
  });

  it('month calendar rings today and marks days still to come', async () => {
    const { s } = await seed();
    renderScreen(s);
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Month' }));
    expect(await screen.findByLabelText('2026-11-11 not done')).toHaveClass('today');
    expect(screen.getByLabelText('2026-11-20 not done')).toHaveClass('future');
    expect(screen.getByLabelText('2026-11-09 done')).not.toHaveClass('future');
  });

  it('month view has a habit dropdown and totals', async () => {
    const { s } = await seed();
    renderScreen(s);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Month' }));
    const select = await screen.findByLabelText('Habit');
    // default: first non-archived habit (the Workout habit is created first)
    expect(select).toHaveValue((await s.habits.list({ includeArchived: false }))[0].id);
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Workout', 'Stretch']);
    expect(await screen.findByText('Workout: 1 / 11 days')).toBeInTheDocument();
    expect(screen.getByText('Workouts')).toBeInTheDocument();
    expect(screen.getByText('7h 30m')).toBeInTheDocument();

    await user.selectOptions(select, 'Stretch');
    expect(await screen.findByText('Stretch: 2 / 11 days')).toBeInTheDocument();
    expect(screen.getByLabelText('2026-11-10 done')).toBeInTheDocument();
  });

  describe('activities', () => {
    async function seedActivities() {
      const { s } = await seed();
      await s.habits.ensureActivityHabit();
      await s.activity.update('2026-11-11', { note: 'Run', duration_minutes: 32, distance_m: 5200, distance_unit: 'km' });
      await s.activity.update('2026-11-05', { note: 'Swim', duration_minutes: 65, distance_m: 1500, distance_unit: 'm' });
      return s;
    }

    it('week view lists the activity with its details', async () => {
      renderScreen(await seedActivities());
      expect(await screen.findByText('Run')).toBeInTheDocument();
      expect(screen.getByText('Wed · 32 min · 5.2 km')).toBeInTheDocument();
    });

    it('month view shows the Activities card with entries and totals for the Activity habit', async () => {
      const s = await seedActivities();
      renderScreen(s);
      const user = userEvent.setup();
      await user.click(await screen.findByRole('button', { name: 'Month' }));
      const activity = (await s.habits.list({ includeArchived: false })).find((h) => h.kind === 'activity')!;
      await user.selectOptions(await screen.findByLabelText('Habit'), activity.id);
      expect(await screen.findByRole('heading', { name: 'Activities' })).toBeInTheDocument();
      expect(screen.getByText('5 Nov · Swim · 1h 05m · 1500 m')).toBeInTheDocument();
      expect(screen.getByText('11 Nov · Run · 32 min · 5.2 km')).toBeInTheDocument();
      expect(screen.getByText('Total 6.7 km · 1h 37m')).toBeInTheDocument();
    });

    it('month view says when there are no activities', async () => {
      const { s } = await seed();
      const activity = await s.habits.ensureActivityHabit();
      renderScreen(s);
      const user = userEvent.setup();
      await user.click(await screen.findByRole('button', { name: 'Month' }));
      await user.selectOptions(await screen.findByLabelText('Habit'), activity.id);
      expect(await screen.findByText('No activities this month')).toBeInTheDocument();
    });

    it('the Workouts stat counts workout days', async () => {
      // seed ticks Workout on Nov 9; the activities tick it on Nov 5 and Nov 11.
      renderScreen(await seedActivities());
      const user = userEvent.setup();
      await user.click(await screen.findByRole('button', { name: 'Month' }));
      const row = (await screen.findByText('Workouts')).closest('div')!;
      expect(within(row).getByText('3')).toBeInTheDocument();
    });
  });

  it('month view lists archived habits only when they have a done log that month', async () => {
    const { s } = await seed();
    const read = await s.habits.create('Read');
    const old = await s.habits.create('Old habit');
    await s.habits.setDone(read.id, '2026-11-05', true);
    await s.habits.archive(read.id);
    await s.habits.archive(old.id);
    renderScreen(s);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Month' }));
    const select = await screen.findByLabelText('Habit');
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Workout', 'Stretch', 'Read (archived)']);
    expect(select).toHaveValue((await s.habits.list({ includeArchived: false }))[0].id);
    await user.selectOptions(select, read.id);
    expect(await screen.findByText('Read: 1 / 11 days')).toBeInTheDocument();
    expect(screen.getByLabelText('2026-11-05 done')).toBeInTheDocument();
  });

  it('bad habit days are red in the week grid and the month calendar', async () => {
    const { s } = await seed();
    const smoking = await s.habits.create('Smoking', 'bad');
    await s.habits.setDone(smoking.id, '2026-11-10', true);
    renderScreen(s);
    const user = userEvent.setup();
    expect(await screen.findByLabelText('Smoking 2026-11-10 done')).toHaveClass('bad');
    expect(screen.getByLabelText('Stretch 2026-11-10 done')).not.toHaveClass('bad');

    await user.click(screen.getByRole('button', { name: 'Month' }));
    await user.selectOptions(await screen.findByLabelText('Habit'), 'Smoking');
    expect(await screen.findByLabelText('2026-11-10 done')).toHaveClass('bad');
    expect(screen.getByText('Smoking: 1 / 11 days')).toBeInTheDocument();
  });

  it('year view renders a strip per habit and the sleep chart', async () => {
    const { s } = await seed();
    renderScreen(s);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Year' }));
    expect(await screen.findByRole('img', { name: 'Average sleep per month' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Workout 2026' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Stretch 2026' })).toBeInTheDocument();
  });

  it('year view says weeks slipped for a bad habit', async () => {
    const { s } = await seed();
    const smoking = await s.habits.create('Smoking', 'bad');
    await s.habits.setDone(smoking.id, '2026-11-10', true);
    renderScreen(s);
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Year' }));
    const group = await screen.findByRole('group', { name: 'Smoking 2026' });
    expect(within(group).getByText('1 week slipped')).toBeInTheDocument();
    expect(within(group).queryByText(/active/)).toBeNull();
  });

  it('year view labels months, explains the squares and counts active weeks', async () => {
    const { s } = await seed();
    renderScreen(s);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Year' }));
    expect(within(await screen.findByRole('group', { name: 'Stretch 2026' })).getByText('2 active weeks')).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Workout 2026' })).getByText('1 active week')).toBeInTheDocument();
    expect(screen.getByTestId('year-months').children).toHaveLength(12);
    expect(screen.getByText(/each square = one week/)).toBeInTheDocument();
  });

  it('shows an inline error and logs when loading fails', async () => {
    const { s } = await seed();
    const spy = vi.spyOn(logger, 'error').mockImplementation(() => {});
    vi.spyOn(s.habits, 'logsBetween').mockRejectedValue(new Error('boom'));
    renderScreen(s);
    expect(await screen.findByRole('alert')).toHaveTextContent(/Could not load/);
    expect(spy).toHaveBeenCalled();
  });
});

describe('HistoryScreen — after deleting things', () => {
  it('a past workout keeps its routine and exercise names', async () => {
    const { s, dips } = await seed();
    const [routine] = await s.routines.list();
    await s.routines.remove(routine.id);
    await s.exercises.update(dips.id, { main_muscles: 'chest' });
    await s.exercises.remove(dips.id);
    renderScreen(s);
    await userEvent.setup().click(await screen.findByRole('button', { name: /42 min/ }));
    expect(await screen.findByRole('heading', { name: 'Push day' })).toBeInTheDocument();
    const moves = within(await screen.findByTestId('move-list')).getAllByRole('listitem');
    expect(within(moves[0]).getByText('Dips')).toBeInTheDocument();
    expect(within(moves[0]).queryByText(/swapped from/)).toBeNull();
    expect(within(moves[1]).getByText('swapped from Dips')).toBeInTheDocument();
    // The deleted move still counts on the map.
    expect((await screen.findByTestId('summary-muscles')).textContent).toBe('ChestDips1 set');
  });

  it('taking a move out of a routine keeps the swap note on past sets', async () => {
    const { s } = await seed();
    const [routine] = await s.routines.list();
    await s.routines.removeItem((await s.routines.get(routine.id)).items[0].id);
    renderScreen(s);
    await userEvent.setup().click(await screen.findByRole('button', { name: /42 min/ }));
    expect(await screen.findByText('swapped from Dips')).toBeInTheDocument();
  });
});

describe('HistoryScreen — one workout', () => {
  // Pull-ups and Rows as a superset (two rounds, set by set), then one Plank.
  async function openPullDay(before?: (s: AppServices, routineId: string) => Promise<unknown>) {
    const { s } = await seed();
    const make = (name: string, kind: 'reps' | 'time', main_muscles: string) =>
      s.exercises.create({ name, kind, notes: '', has_photo: false, main_muscles });
    const pull = await make('Pull-ups', 'reps', 'lats');
    const rows = await make('Rows', 'reps', 'lats,traps');
    const plank = await make('Plank', 'time', 'abs');
    const routine = await s.routines.create('Pull day');
    const slots: { id: string }[] = [];
    for (const e of [pull, rows, plank]) slots.push(await s.routines.addItem(routine.id, repsItem(e.id)));
    await s.routines.groupSuperset([slots[0].id, slots[1].id], 2);
    const session = await s.sessions.create(routine.id, at(2026, 11, 10, 9, 0));
    await s.sessions.end(session.id, at(2026, 11, 10, 9, 30));
    let minute = 0;
    const log = (i: number, exercise_id: string, set_number: number, reps: number | null, rest: number | null) => s.sessions.addSet({
      session_id: session.id, exercise_id, routine_exercise_id: slots[i].id, set_number, reps,
      target_reps: reps === null ? null : 8, target_seconds: reps === null ? 45 : null, duration_seconds: reps === null ? 40 : null,
      right_duration_seconds: null, rest_taken_seconds: rest, weight_kg: null, completed_at: at(2026, 11, 10, 9, ++minute),
    });
    await log(0, pull.id, 1, 8, 5);
    await log(1, rows.id, 1, 10, 90);
    await log(0, pull.id, 2, 7, 5);
    await log(1, rows.id, 2, 10, 90);
    await log(2, plank.id, 1, null, null);
    await before?.(s, routine.id);
    renderScreen(s);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Pull day/ }));
    return { s, user, list: await screen.findByTestId('move-list') };
  }

  it('shows one row per move, superset partners together', async () => {
    const { list } = await openPullDay();
    expect(within(list).getAllByRole('button').map((b) => b.textContent)).toEqual([
      expect.stringContaining('Pull-ups8 · 7 reps'), expect.stringContaining('Rows2 × 10 reps'), expect.stringContaining('Plank40s'),
    ]);
    const box = within(list).getByTestId('superset-block');
    expect(within(box).getAllByRole('button')).toHaveLength(2);
    expect(within(box).queryByText('Plank')).toBeNull();
  });

  it('every move starts closed; a tap opens its sets with target and rest, another closes it', async () => {
    const { user, list } = await openPullDay();
    expect(within(list).queryByText(/Set 1/)).toBeNull();
    const pull = within(list).getByRole('button', { name: /Pull-ups/ });
    expect(pull).toHaveAttribute('aria-expanded', 'false');

    await user.click(pull);
    expect(pull).toHaveAttribute('aria-expanded', 'true');
    const sets = within(within(list).getByRole('list', { name: 'Pull-ups sets' })).getAllByRole('listitem').map((li) => li.textContent);
    expect(sets).toEqual(['Set 18 repsTarget 8 reps · Rest 5s', 'Set 27 repsTarget 8 reps · Rest 5s']);
    expect(within(list).getByRole('button', { name: /Rows/ })).toHaveAttribute('aria-expanded', 'false');

    await user.click(within(list).getByRole('button', { name: /Plank/ }));
    expect(within(list).getByRole('list', { name: 'Plank sets' }).textContent).toBe('Set 140sTarget 45s');

    await user.click(pull);
    expect(within(list).queryByRole('list', { name: 'Pull-ups sets' })).toBeNull();
  });

  it('shows the muscles trained, like the end of a workout', async () => {
    await openPullDay();
    expect(await screen.findByRole('heading', { name: 'Muscles you trained most' })).toBeInTheDocument();
    const rows = within(screen.getByTestId('summary-muscles')).getAllByRole('listitem').map((li) => li.textContent);
    expect(rows).toEqual(['LatsPull-ups, Rows4 sets', 'TrapsRows2 sets', 'AbsPlank1 set']);
  });

  it('keeps the superset after its routine is deleted', async () => {
    const { list } = await openPullDay((s, routineId) => s.routines.remove(routineId));
    expect(within(list).getByTestId('superset-block')).toBeInTheDocument();
  });

  it('a muscle failure still shows the workout', async () => {
    const { list } = await openPullDay(async (s) => { vi.spyOn(s.exercises, 'listEver').mockRejectedValue(new Error('boom')); });
    expect(within(list).getByText('Plank')).toBeInTheDocument();
    await vi.waitFor(() => expect(vi.mocked(console.error).mock.calls.flat().join(' ')).toContain('MuscleSummary.load'));
    expect(screen.queryByText('Muscles you trained most')).toBeNull();
  });
});

describe('sharing a past workout', () => {
  // Three workouts on Mon, Tue and Wed; only Tuesday's beat the one before.
  async function open(day: number) {
    const s = createAppServices(makeTestDb(), clock);
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    const dips = await s.exercises.create({ name: 'Dips', kind: 'reps', notes: 'my private note', has_photo: false });
    for (const [d, reps] of [[9, 8], [10, 12], [11, 5]]) {
      const routine = await s.routines.create(`Day ${d}`);
      const w = await s.sessions.create(routine.id, at(2026, 11, d));
      await s.sessions.addSet({
        session_id: w.id, exercise_id: dips.id, routine_exercise_id: null, set_number: 1, target_reps: null, target_seconds: null, reps,
        duration_seconds: null, rest_taken_seconds: null, completed_at: at(2026, 11, d), weight_kg: null, right_duration_seconds: null,
      });
      await s.sessions.end(w.id, at(2026, 11, d, 10, 42));
    }
    renderScreen(s);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: new RegExp(`Day ${day}`) }));
    await user.click(await screen.findByRole('button', { name: 'Share' }));
    return { user, names: (await screen.findAllByRole('img')).map((i) => i.getAttribute('alt')!) };
  }

  it('shows the records of that day, also when a later workout came after', async () => {
    const { user, names } = await open(10);
    expect(names[0]).toBe('Day 10, 10 Nov. 42 min time, 1 set, 1 new record. Dips 1 × 12');
    expect(names.join()).not.toContain('private');
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('heading', { name: 'Day 10' })).toBeInTheDocument();
  });

  it('has no records on a day without', async () => {
    expect((await open(11)).names[0]).toBe('Day 11, 11 Nov. 42 min time, 1 set. Dips 1 × 5');
  });

  it('a workout without sets has nothing to share', async () => {
    const { s } = await seed();
    renderScreen(s);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Previous period' }));
    await user.click(await screen.findByRole('button', { name: /Quick workout/ }));
    expect(await screen.findByText('No sets logged')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Share' })).toBeNull();
  });
});

describe('deleting a past workout', () => {
  // A delete starts a sync in the background; a real one would outlive the test and call the network.
  async function seedNoSync() {
    const seeded = await seed();
    return { ...seeded, syncNow: vi.spyOn(seeded.s.sync!, 'syncNow').mockResolvedValue({ pushed: 0, pulled: 0, photosUploaded: 0, photosDownloaded: 0 }) };
  }

  async function open(name: RegExp = /Push day/) {
    const { s, dips, syncNow } = await seedNoSync();
    renderScreen(s);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name }));
    await screen.findByTestId('move-list');
    return { s, dips, syncNow, user };
  }

  it('asks first, then deletes it and goes back to a week without it', async () => {
    const { s, syncNow, user } = await open();
    await user.click(screen.getByRole('button', { name: 'Delete workout' }));
    expect(screen.getByRole('dialog', { name: 'Delete this workout?' })).toHaveTextContent('2 sets');
    expect(await s.sessions.list()).toHaveLength(2);

    await user.click(screen.getByRole('button', { name: 'Yes, delete' }));
    expect(await screen.findByText('No workouts this week')).toBeInTheDocument();
    expect(screen.getByLabelText('Workout 2026-11-09 not done')).toBeInTheDocument();
    expect(await s.sessions.list()).toHaveLength(1);
    expect(syncNow).toHaveBeenCalledTimes(1);
  });

  it('its sets no longer count for progress', async () => {
    const { s, dips, user } = await open();
    const countsDips = async () => (await s.progress.load()).has(dips.id);
    expect(await countsDips()).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Delete workout' }));
    await user.click(screen.getByRole('button', { name: 'Yes, delete' }));
    await screen.findByText('No workouts this week');
    expect(await countsDips()).toBe(false);
  });

  it('Keep workout closes the question and changes nothing', async () => {
    const { s, user } = await open();
    await user.click(screen.getByRole('button', { name: 'Delete workout' }));
    await user.click(screen.getByRole('button', { name: 'Keep workout' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('move-list')).toBeInTheDocument();
    expect(await s.sessions.list()).toHaveLength(2);
  });

  it('says so when it cannot be deleted, and stays on the workout', async () => {
    const { s, user } = await open();
    vi.spyOn(s.workouts, 'remove').mockRejectedValue(new Error('boom'));
    await user.click(screen.getByRole('button', { name: 'Delete workout' }));
    await user.click(screen.getByRole('button', { name: 'Yes, delete' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't delete the workout. Try again.");
    expect(screen.getByRole('button', { name: 'Yes, delete' })).toBeEnabled();
    expect(vi.mocked(console.error).mock.calls.flat().join(' ')).toContain('DeleteWorkout.remove');
  });

  it('the workout open on this phone says it is not saved, and offers Resume instead of Delete', async () => {
    const { s } = await seedNoSync();
    await s.session.getState().startQuick();
    renderScreen(s);
    const user = userEvent.setup();
    const row = await screen.findByRole('button', { name: /Quick workout/ });
    expect(row).toHaveTextContent('not saved');
    await user.click(row);
    expect(await screen.findByRole('link', { name: 'Resume workout' })).toHaveAttribute('href', '/session');
    expect(screen.getByText(/not saved/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete workout' })).toBeNull();
  });

  it('an unsaved workout that is no longer open can be deleted', async () => {
    const { s } = await seedNoSync();
    await s.sessions.create(null, at(2026, 11, 11, 11));
    renderScreen(s);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Quick workout/ }));
    await user.click(await screen.findByRole('button', { name: 'Delete workout' }));
    await user.click(screen.getByRole('button', { name: 'Yes, delete' }));
    expect(await screen.findByRole('button', { name: /Push day/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Quick workout/ })).toBeNull();
  });
});
