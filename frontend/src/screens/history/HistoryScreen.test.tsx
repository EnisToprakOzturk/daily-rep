import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ServicesProvider, createAppServices, type AppServices } from '../../services/container';
import { makeTestDb } from '../../../test/fixtures';
import { logger } from '../../lib/logger';
import HistoryScreen from './HistoryScreen';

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

  it('week view shows the habit grid, sleep and sessions; tapping one lists every set with swaps marked', async () => {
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
    const sets = await screen.findAllByRole('listitem');
    expect(sets).toHaveLength(2);
    expect(within(sets[0]).getByText('Dips')).toBeInTheDocument();
    expect(within(sets[0]).getByText('Set 1')).toBeInTheDocument();
    expect(within(sets[0]).getByText('10 reps')).toBeInTheDocument();
    expect(within(sets[0]).queryByText(/swapped from/)).toBeNull();
    expect(within(sets[1]).getByText('Pike push-ups')).toBeInTheDocument();
    expect(within(sets[1]).getByText('swapped from Dips')).toBeInTheDocument();
    expect(within(sets[1]).getByText('8 reps @ 12.5 kg')).toBeInTheDocument();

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
    await s.exercises.remove(dips.id);
    renderScreen(s);
    await userEvent.setup().click(await screen.findByRole('button', { name: /42 min/ }));
    expect(await screen.findByRole('heading', { name: 'Push day' })).toBeInTheDocument();
    const sets = await screen.findAllByRole('listitem');
    expect(within(sets[0]).getByText('Dips')).toBeInTheDocument();
    expect(within(sets[0]).queryByText(/swapped from/)).toBeNull();
    expect(within(sets[1]).getByText('swapped from Dips')).toBeInTheDocument();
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
