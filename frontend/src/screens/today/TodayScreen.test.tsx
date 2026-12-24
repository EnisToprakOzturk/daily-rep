import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ServicesProvider, createAppServices } from '../../services/container';
import { makeTestDb } from '../../../test/fixtures';
import { addDays, parseLocalDate, todayLocal } from '../../lib/dates';
import TodayScreen from './TodayScreen';
import SleepNoteCard from './SleepNoteCard';
import HabitChecklist from './HabitChecklist';
import { dayTitle } from './DayNav';

// WHY: inputs are disabled until the day's log loads; typing earlier would drop the save.
async function enabled(label: string) {
  const el = await screen.findByLabelText(label);
  await vi.waitFor(() => expect(el).toBeEnabled());
  return el;
}

function setup() {
  const services = createAppServices(makeTestDb());
  const startRoutine = vi.fn().mockResolvedValue(undefined);
  const startQuick = vi.fn().mockResolvedValue(undefined);
  services.session.setState({ startRoutine, startQuick });
  render(
    <ServicesProvider services={services}>
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<TodayScreen />} />
          <Route path="/session" element={<div>session page</div>} />
          <Route path="/routines" element={<div>routines page</div>} />
        </Routes>
      </MemoryRouter>
    </ServicesProvider>,
  );
  return { services, startRoutine, startQuick };
}

describe('TodayScreen', () => {
  it('saves 7h 30m as 450 minutes on blur', async () => {
    const { services } = setup();
    const user = userEvent.setup();
    await user.type(await enabled('Sleep hours'), '7');
    await user.type(screen.getByLabelText('Sleep minutes'), '30');
    await user.tab();
    await vi.waitFor(async () => {
      expect((await services.dailyLogs.get(todayLocal()))?.sleep_minutes).toBe(450);
    });
  });

  it('saves the note on blur', async () => {
    const { services } = setup();
    const user = userEvent.setup();
    await user.type(await enabled('Note'), 'Felt strong');
    await user.tab();
    await vi.waitFor(async () => {
      expect((await services.dailyLogs.get(todayLocal()))?.note).toBe('Felt strong');
    });
  });

  it('toggles a habit', async () => {
    const services = createAppServices(makeTestDb());
    const h = await services.habits.create('Stretch');
    services.session.setState({ startRoutine: vi.fn(), startQuick: vi.fn() });
    render(
      <ServicesProvider services={services}>
        <MemoryRouter><TodayScreen /></MemoryRouter>
      </ServicesProvider>,
    );
    const user = userEvent.setup();
    const box = await screen.findByLabelText('Stretch');
    await user.click(box);
    await vi.waitFor(async () => {
      const logs = await services.habits.logsBetween(todayLocal(), todayLocal());
      expect(logs.find((l) => l.habit_id === h.id)?.done).toBe(true);
    });
    expect(box).toBeChecked();
  });

  it('lists bad habits in their own red group with when it last happened; ticking does not touch Workout', async () => {
    const services = createAppServices(makeTestDb());
    const workout = await services.habits.ensureWorkoutHabit();
    await services.habits.create('Stretch');
    const smoking = await services.habits.create('Smoking', 'bad');
    await services.habits.create('Alcohol', 'bad');
    await services.habits.setDone(smoking.id, addDays(todayLocal(), -2), true);
    render(
      <ServicesProvider services={services}>
        <MemoryRouter><TodayScreen /></MemoryRouter>
      </ServicesProvider>,
    );
    const bad = (await screen.findByRole('heading', { name: 'Bad habits' })).closest('section')!;
    const good = screen.getByRole('heading', { name: 'Habits' }).closest('section')!;
    expect(good).toHaveTextContent('Stretch');
    expect(good).not.toHaveTextContent('Smoking');
    expect(bad).toHaveTextContent('Smoking');
    expect(bad).toHaveTextContent('2 days clean');
    expect(bad).not.toHaveTextContent('last: 2 days ago');
    expect(bad).toHaveTextContent('last: never');
    expect(screen.getByLabelText('Smoking').closest('label')).toHaveClass('bad');

    await userEvent.setup().click(screen.getByLabelText('Smoking'));
    await vi.waitFor(async () => expect((await services.habits.getLog(smoking.id, todayLocal()))?.done).toBe(true));
    await vi.waitFor(() => expect(bad).toHaveTextContent('last: today'));
    expect(await services.habits.getLog(workout.id, todayLocal())).toBeNull();
  });

  it('shows a daily streak from 2 days, counting yesterday while today is unticked', async () => {
    const services = createAppServices(makeTestDb());
    const stretch = await services.habits.create('Stretch');
    const read = await services.habits.create('Read');
    for (const n of [1, 2, 3]) await services.habits.setDone(stretch.id, addDays(todayLocal(), -n), true);
    await services.habits.setDone(read.id, todayLocal(), true);
    render(<ServicesProvider services={services}><MemoryRouter><TodayScreen /></MemoryRouter></ServicesProvider>);
    const row = (await screen.findByLabelText('Stretch')).closest('.habit-item')!;
    await vi.waitFor(() => expect(row).toHaveTextContent('3 days in a row'));
    expect(screen.getByLabelText('Read').closest('.habit-item')).not.toHaveTextContent('in a row');
  });

  it('shows the workout week toward 4 and the weekly streak', async () => {
    const services = createAppServices(makeTestDb());
    const workout = await services.habits.ensureWorkoutHabit();
    await services.habits.setDone(workout.id, todayLocal(), true);
    render(<ServicesProvider services={services}><MemoryRouter><TodayScreen /></MemoryRouter></ServicesProvider>);
    const row = (await screen.findByRole('checkbox', { name: /Workout/ })).closest('.habit-line')!;
    await vi.waitFor(() => expect(row).toHaveTextContent('1/4'));
    expect(within(row as HTMLElement).getByRole('img', { name: '1 of 4 workouts this week' })).toBeInTheDocument();
    expect(row).not.toHaveTextContent('weeks in a row');
  });

  it('counts the week toward the goal set in Settings', async () => {
    const services = createAppServices(makeTestDb());
    await services.meta.set('settings', { holdCountdown: 3, quickRestSeconds: 90, weeklyGoal: 1 });
    const workout = await services.habits.ensureWorkoutHabit();
    for (const n of [0, 7]) await services.habits.setDone(workout.id, addDays(todayLocal(), -n), true);
    render(<ServicesProvider services={services}><MemoryRouter><TodayScreen /></MemoryRouter></ServicesProvider>);
    expect(await screen.findByRole('img', { name: '1 of 1 workouts this week' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Workout/ }).closest('.habit-item')).toHaveTextContent('2 weeks in a row');
  });

  it('shows this week as a grid: done days filled, the shown day marked, later days empty', async () => {
    const services = createAppServices(makeTestDb());
    const stretch = await services.habits.create('Stretch');
    const today = todayLocal();
    await services.habits.setDone(stretch.id, today, true);
    render(<ServicesProvider services={services}><MemoryRouter><TodayScreen /></MemoryRouter></ServicesProvider>);
    const grid = await screen.findByRole('table', { name: 'This week' });
    const row = (await within(grid).findByRole('rowheader', { name: 'Stretch' })).closest('tr')!;
    const weekday = parseLocalDate(today).toLocaleDateString('en-GB', { weekday: 'long' });
    await vi.waitFor(() => expect(within(row).getByLabelText(`${weekday}, done`)).toBeInTheDocument());
    // Monday-first, seven days.
    expect(within(grid).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['', 'M', 'T', 'W', 'T', 'F', 'S', 'S']);
  });

  it('says the workout habit ticks itself, and disables it', async () => {
    const services = createAppServices(makeTestDb());
    await services.habits.ensureWorkoutHabit();
    render(
      <ServicesProvider services={services}>
        <MemoryRouter><TodayScreen /></MemoryRouter>
      </ServicesProvider>,
    );
    expect(await screen.findByText('Ticks itself after a workout')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Workout/ })).toBeDisabled();
  });

  it('has no start buttons: starting a workout lives on Routines', async () => {
    const services = createAppServices(makeTestDb());
    await services.routines.create('Push');
    render(
      <ServicesProvider services={services}>
        <MemoryRouter><TodayScreen /></MemoryRouter>
      </ServicesProvider>,
    );
    await screen.findByRole('button', { name: 'Previous day' });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('button', { name: /^Start/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Quick workout' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Choose another routine' })).toBeNull();
  });

  it('clamps out-of-range sleep, saves 1439 and re-syncs the inputs', async () => {
    const { services } = setup();
    const user = userEvent.setup();
    await user.type(await enabled('Sleep hours'), '25');
    await user.type(screen.getByLabelText('Sleep minutes'), '75');
    await user.tab();
    await vi.waitFor(async () => {
      expect((await services.dailyLogs.get(todayLocal()))?.sleep_minutes).toBe(1439);
    });
    // Focus left both fields, so the card shows what was stored; opening it shows the clamped inputs.
    await user.click(await screen.findByRole('button', { name: 'Edit sleep, slept 23 h 59 m' }));
    expect(screen.getByLabelText('Sleep hours')).toHaveValue(23);
    expect(screen.getByLabelText('Sleep minutes')).toHaveValue(59);
  });

  it('saves null when both sleep fields are emptied', async () => {
    const { services } = setup();
    const user = userEvent.setup();
    const h = await enabled('Sleep hours');
    await user.type(h, '7');
    await user.tab();
    await vi.waitFor(async () => {
      expect((await services.dailyLogs.get(todayLocal()))?.sleep_minutes).toBe(420);
    });
    await user.clear(h);
    await user.clear(screen.getByLabelText('Sleep minutes'));
    await user.tab();
    await vi.waitFor(async () => {
      expect((await services.dailyLogs.get(todayLocal()))?.sleep_minutes).toBeNull();
    });
  });

  it('shows Resume workout when a session is active and navigates to /session', async () => {
    const services = createAppServices(makeTestDb());
    await services.session.getState().startQuick();
    expect(services.session.getState().mode).not.toBe('idle');
    render(
      <ServicesProvider services={services}>
        <MemoryRouter>
          <Routes>
            <Route path="/" element={<TodayScreen />} />
            <Route path="/session" element={<div>session page</div>} />
          </Routes>
        </MemoryRouter>
      </ServicesProvider>,
    );
    await userEvent.setup().click(await screen.findByRole('link', { name: 'Resume workout' }));
    expect(await screen.findByText('session page')).toBeInTheDocument();
  });

  it('SleepNoteCard clears yesterday values on date change and writes nothing to the new date', async () => {
    const services = createAppServices(makeTestDb());
    await services.dailyLogs.upsert('2026-11-11', { sleep_minutes: 450, note: 'old' });
    const ui = (d: string) => (
      <ServicesProvider services={services}><SleepNoteCard date={d} /></ServicesProvider>
    );
    const { rerender } = render(ui('2026-11-11'));
    expect(await screen.findByRole('button', { name: 'Edit sleep, slept 7 h 30 m' })).toBeInTheDocument();
    expect(screen.getByLabelText('Note')).toHaveValue('old');
    rerender(ui('2026-11-12'));
    await vi.waitFor(() => expect(screen.getByLabelText('Note')).toHaveValue(''));
    expect(screen.getByLabelText('Sleep hours')).toHaveValue(null);
    expect(screen.getByLabelText('Sleep minutes')).toHaveValue(null);
    const user = userEvent.setup();
    await user.click(await enabled('Note'));
    await user.tab();
    // An empty blur may create an empty row, but yesterday's values must never reach the new date.
    const next = await services.dailyLogs.get('2026-11-12');
    expect(next?.note ?? '').toBe('');
    expect(next?.sleep_minutes ?? null).toBeNull();
  });

  it('HabitChecklist shows the new date ticks, not yesterday', async () => {
    const services = createAppServices(makeTestDb());
    const h = await services.habits.create('Stretch');
    await services.habits.setDone(h.id, '2026-11-11', true);
    const ui = (d: string) => (
      <ServicesProvider services={services}><HabitChecklist date={d} today={d} /></ServicesProvider>
    );
    const { rerender } = render(ui('2026-11-11'));
    await vi.waitFor(() => expect(screen.getByLabelText('Stretch')).toBeChecked());
    rerender(ui('2026-11-12'));
    await vi.waitFor(() => expect(screen.getByLabelText('Stretch')).not.toBeChecked());
  });

  describe('Activity', () => {
    const D = '2026-11-11';
    async function renderActivity(seed?: (s: ReturnType<typeof createAppServices>) => Promise<unknown>, date = D) {
      const services = createAppServices(makeTestDb());
      await services.habits.ensureWorkoutHabit();
      await services.habits.ensureActivityHabit();
      await seed?.(services);
      const ui = (d: string) => (
        <ServicesProvider services={services}><HabitChecklist date={d} today={d} /></ServicesProvider>
      );
      const view = render(ui(date));
      return { services, rerender: (d: string) => view.rerender(ui(d)), user: userEvent.setup() };
    }
    const stored = async (services: ReturnType<typeof createAppServices>, date = D) => (await services.activity.today(date)).log;

    it('ticking Activity shows the editor and ticks Workout', async () => {
      const { user } = await renderActivity();
      expect(screen.queryByLabelText('Activity name')).toBeNull();
      await user.click(await screen.findByRole('checkbox', { name: 'Activity' }));
      expect(await screen.findByLabelText('Activity name')).toBeInTheDocument();
      await vi.waitFor(() => expect(screen.getByRole('checkbox', { name: /Workout/ })).toBeChecked());
    });

    it('saves name, duration and distance on blur', async () => {
      const { services, user } = await renderActivity();
      await user.click(await screen.findByRole('checkbox', { name: 'Activity' }));
      await user.type(await screen.findByLabelText('Activity name'), 'Swim');
      await user.type(screen.getByLabelText('Duration hours'), '1');
      await user.type(screen.getByLabelText('Duration minutes'), '5');
      await user.click(screen.getByRole('radio', { name: 'm' }));
      await user.type(screen.getByLabelText('Distance'), '1500');
      await user.tab();
      await vi.waitFor(async () => {
        expect(await stored(services)).toMatchObject({ note: 'Swim', duration_minutes: 65, distance_m: 1500, distance_unit: 'm' });
      });
    });

    it('typing 1500 then switching to m saves 1500 m with no error', async () => {
      const { services, user } = await renderActivity();
      await user.click(await screen.findByRole('checkbox', { name: 'Activity' }));
      await user.type(await screen.findByLabelText('Distance'), '1500');
      await user.click(screen.getByRole('radio', { name: 'm' }));
      await vi.waitFor(async () => expect(await stored(services)).toMatchObject({ distance_m: 1500, distance_unit: 'm' }));
      await user.click(screen.getByLabelText('Distance'));
      await user.tab();
      await vi.waitFor(async () => expect(await stored(services)).toMatchObject({ distance_m: 1500, distance_unit: 'm' }));
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('invalid distance shows the error and saves nothing', async () => {
      const { services, user } = await renderActivity();
      await user.click(await screen.findByRole('checkbox', { name: 'Activity' }));
      await user.type(await screen.findByLabelText('Distance'), '1.255');
      await user.tab();
      expect(await screen.findByRole('alert')).toHaveTextContent('Use up to 2 decimals for km');
      expect((await stored(services))?.distance_m).toBeNull();
    });

    it('unticking hides the editor and clears the entry', async () => {
      const { services, user } = await renderActivity((s) => s.activity.update(D, { note: 'Run', distance_m: 5200, distance_unit: 'km' }));
      const box = await screen.findByRole('checkbox', { name: 'Activity' });
      await vi.waitFor(() => expect(box).toBeChecked());
      expect(await screen.findByLabelText('Activity name')).toHaveValue('Run');
      await user.click(box);
      await vi.waitFor(() => expect(screen.queryByLabelText('Activity name')).toBeNull());
      expect(await stored(services)).toMatchObject({ done: false, note: '', distance_m: null });
    });

    it('on date change the editor shows the new day and never writes yesterday text', async () => {
      const { services, rerender, user } = await renderActivity((s) => s.activity.update(D, { note: 'Swim' }));
      await user.type(await screen.findByLabelText('Activity name'), ' laps');
      rerender('2026-11-12');
      await vi.waitFor(() => expect(screen.getByRole('checkbox', { name: 'Activity' })).not.toBeChecked());
      expect(await stored(services, '2026-11-12')).toBeNull();
      await user.click(screen.getByRole('checkbox', { name: 'Activity' }));
      expect(await screen.findByLabelText('Activity name')).toHaveValue('');
      // The unsaved draft is flushed to the day it was typed on, never onto the new day.
      await vi.waitFor(async () => expect((await stored(services))?.note).toBe('Swim laps'));
      expect((await stored(services, '2026-11-12'))?.note).toBe('');
    });

    it('saves typed text when the app goes to the background without a blur', async () => {
      const { services, user } = await renderActivity((s) => s.activity.tick(D));
      await user.type(await screen.findByLabelText('Activity name'), 'Swim');
      const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      act(() => { document.dispatchEvent(new Event('visibilitychange')); });
      await vi.waitFor(async () => expect((await stored(services))?.note).toBe('Swim'));
      visibility.mockRestore();
    });

    it('unticking with unsaved text (no blur) stays unticked: the flush never re-ticks the day', async () => {
      const { services, user } = await renderActivity((s) => s.activity.update(D, { note: 'Swim' }));
      await user.type(await screen.findByLabelText('Activity name'), ' laps');
      // fireEvent does not move focus, like an iOS tap that skips the blur.
      fireEvent.click(screen.getByRole('checkbox', { name: 'Activity' }));
      await vi.waitFor(() => expect(screen.queryByLabelText('Activity name')).toBeNull());
      await new Promise((r) => setTimeout(r, 50));
      expect(await stored(services)).toMatchObject({ done: false, note: '' });
    });

    it('a blur without changes writes nothing', async () => {
      const { services, user } = await renderActivity((s) => s.activity.update(D, { note: 'Run' }));
      const before = await stored(services);
      await user.click(await screen.findByLabelText('Activity name'));
      await user.click(screen.getByLabelText('Duration hours'));
      await user.click(screen.getByLabelText('Distance'));
      await user.tab();
      await new Promise((r) => setTimeout(r, 50));
      expect((await stored(services))?.updated_at).toBe(before?.updated_at);
    });

    it('tapping a unit button on touch never saves the typed number in the old unit', async () => {
      const { services, user } = await renderActivity((s) => s.activity.tick(D));
      const update = vi.spyOn(services.activity, 'update');
      await user.type(await screen.findByLabelText('Distance'), '500');
      await user.pointer({ keys: '[TouchA]', target: screen.getByRole('radio', { name: 'm' }) });
      await vi.waitFor(async () => expect(await stored(services)).toMatchObject({ distance_m: 500, distance_unit: 'm' }));
      expect(update.mock.calls.some(([, patch]) => patch.distance_unit === 'km')).toBe(false);
      expect(screen.queryByRole('alert')).toBeNull();
    });
  });

  describe('day navigation', () => {
    // Wednesday 11 Nov 2026, local noon. The clock is mutable so tests can cross midnight.
    let now = new Date(2026, 10, 11, 12, 0, 0).getTime();
    const clock = () => now;
    const setNow = (d: Date) => act(() => { now = d.getTime(); window.dispatchEvent(new Event('focus')); });
    const shownDate = () => document.querySelector('time')?.getAttribute('datetime');

    async function renderDays(seed?: (s: ReturnType<typeof createAppServices>) => Promise<unknown>) {
      now = new Date(2026, 10, 11, 12, 0, 0).getTime();
      const services = createAppServices(makeTestDb(), clock);
      await seed?.(services);
      render(
        <ServicesProvider services={services}>
          <MemoryRouter><TodayScreen /></MemoryRouter>
        </ServicesProvider>,
      );
      await screen.findByRole('button', { name: 'Previous day' });
      return { services, user: userEvent.setup() };
    }

    it('dayTitle names today, yesterday, then weekdays', () => {
      expect(dayTitle('2026-11-11', '2026-11-11')).toBe('Today');
      expect(dayTitle('2026-11-10', '2026-11-11')).toBe('Yesterday');
      expect(dayTitle('2026-11-09', '2026-11-11')).toBe('Monday');
    });

    it('Previous day shows yesterday and saves a habit tick to that date', async () => {
      const { services, user } = await renderDays((s) => s.habits.create('Stretch'));
      await user.click(screen.getByRole('button', { name: 'Previous day' }));
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Yesterday');
      expect(shownDate()).toBe('2026-11-10');
      await user.click(await screen.findByLabelText('Stretch'));
      await vi.waitFor(async () => expect((await services.habits.logsBetween('2026-11-10', '2026-11-10'))[0]?.done).toBe(true));
      expect(await services.habits.logsBetween('2026-11-11', '2026-11-11')).toHaveLength(0);
    });

    it('sleep entered on a past day is saved to that day', async () => {
      const { services, user } = await renderDays();
      await user.click(screen.getByRole('button', { name: 'Previous day' }));
      await vi.waitFor(() => expect(shownDate()).toBe('2026-11-10'));
      await user.type(await enabled('Sleep hours'), '7');
      await user.tab();
      await vi.waitFor(async () => expect((await services.dailyLogs.get('2026-11-10'))?.sleep_minutes).toBe(420));
      expect(await services.dailyLogs.get('2026-11-11')).toBeNull();
    });

    it('Previous day is disabled 6 days back; Next day is disabled on today', async () => {
      const { user } = await renderDays();
      expect(screen.getByRole('button', { name: 'Next day' })).toBeDisabled();
      for (let i = 0; i < 6; i += 1) await user.click(screen.getByRole('button', { name: 'Previous day' }));
      expect(shownDate()).toBe('2026-11-05');
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Thursday');
      expect(screen.getByRole('button', { name: 'Previous day' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Next day' })).toBeEnabled();
    });

    it('a past day still shows Resume workout when a session is active', async () => {
      const { services, user } = await renderDays();
      await user.click(screen.getByRole('button', { name: 'Previous day' }));
      await act(() => services.session.getState().startQuick());
      expect(await screen.findByRole('link', { name: 'Resume workout' })).toBeInTheDocument();
    });

    it('Back to today returns to today', async () => {
      const { user } = await renderDays();
      expect(screen.queryByRole('button', { name: 'Back to today' })).toBeNull();
      await user.click(screen.getByRole('button', { name: 'Previous day' }));
      await user.click(screen.getByRole('button', { name: 'Previous day' }));
      await user.click(screen.getByRole('button', { name: 'Back to today' }));
      expect(shownDate()).toBe('2026-11-11');
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Today');
    });

    it('a picked past day survives midnight; following today moves to the new day', async () => {
      const { user } = await renderDays();
      setNow(new Date(2026, 10, 12, 0, 0, 5));
      await vi.waitFor(() => expect(shownDate()).toBe('2026-11-12'));
      await user.click(screen.getByRole('button', { name: 'Previous day' }));
      expect(shownDate()).toBe('2026-11-11');
      setNow(new Date(2026, 10, 13, 0, 0, 5));
      // Today is now 13 Nov, so the still-picked 11 Nov is two days back.
      await vi.waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Wednesday'));
      expect(shownDate()).toBe('2026-11-11');
    });

    it('a picked day that leaves the window clamps to the oldest allowed day', async () => {
      const { user } = await renderDays();
      for (let i = 0; i < 6; i += 1) await user.click(screen.getByRole('button', { name: 'Previous day' }));
      expect(shownDate()).toBe('2026-11-05');
      setNow(new Date(2026, 10, 12, 0, 0, 5));
      await vi.waitFor(() => expect(shownDate()).toBe('2026-11-06'));
      expect(screen.getByRole('button', { name: 'Previous day' })).toBeDisabled();
    });
  });
});

describe('TodayScreen — swipe between days', () => {
  const swipe = (el: Element, from: [number, number], to: [number, number]) => {
    fireEvent.touchStart(el, { touches: [{ clientX: from[0], clientY: from[1] }] });
    fireEvent.touchEnd(el, { changedTouches: [{ clientX: to[0], clientY: to[1] }] });
  };
  const heading = () => screen.getByRole('heading', { level: 1 });

  it('swipe right shows yesterday, swipe left comes back', async () => {
    setup();
    const root = (await screen.findByRole('heading', { level: 1 })).closest('.today')!;
    swipe(root, [200, 300], [300, 305]);
    await vi.waitFor(() => expect(heading()).toHaveTextContent('Yesterday'));
    swipe(root, [300, 300], [200, 300]);
    await vi.waitFor(() => expect(heading()).toHaveTextContent('Today'));
  });

  it('swiping while typing a note saves it to the day it was typed on', async () => {
    const { services } = setup();
    const user = userEvent.setup();
    await user.type(await enabled('Note'), 'Felt strong');
    swipe(screen.getByRole('heading', { level: 1 }).closest('.today')!, [200, 300], [300, 300]);
    await vi.waitFor(() => expect(heading()).toHaveTextContent('Yesterday'));
    await vi.waitFor(async () => expect((await services.dailyLogs.get(todayLocal()))?.note).toBe('Felt strong'));
  });

  it('a sideways drag inside a text field does not change the day', async () => {
    setup();
    swipe(await enabled('Note'), [200, 300], [300, 300]);
    expect(heading()).toHaveTextContent('Today');
  });

  it('swipe left on today stays on today', async () => {
    setup();
    const root = (await screen.findByRole('heading', { level: 1 })).closest('.today')!;
    swipe(root, [300, 300], [150, 300]);
    expect(heading()).toHaveTextContent('Today');
  });

  it('a diagonal or short drag does nothing', async () => {
    setup();
    const root = (await screen.findByRole('heading', { level: 1 })).closest('.today')!;
    swipe(root, [200, 300], [280, 360]);
    swipe(root, [200, 300], [240, 300]);
    expect(heading()).toHaveTextContent('Today');
  });

  it('stops at 6 days back like the arrows', async () => {
    setup();
    const root = (await screen.findByRole('heading', { level: 1 })).closest('.today')!;
    for (let i = 0; i < 8; i += 1) swipe(root, [100, 300], [300, 300]);
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Previous day' })).toBeDisabled());
    expect(heading()).toHaveTextContent(dayTitle(addDays(todayLocal(), -6), todayLocal()));
  });
});

describe('SleepNoteCard — collapsed sleep line', () => {
  const D = '2026-11-11';
  async function renderCard(seed?: { sleep_minutes: number | null }, date = D) {
    const services = createAppServices(makeTestDb());
    if (seed) await services.dailyLogs.upsert(date, seed);
    const ui = (d: string) => <ServicesProvider services={services}><SleepNoteCard date={d} /></ServicesProvider>;
    const view = render(ui(date));
    return { services, rerender: (d: string) => view.rerender(ui(d)) };
  }
  const line = (text: string) => screen.findByRole('button', { name: `Edit sleep, slept ${text}` });

  it('collapses a stored sleep to one line', async () => {
    await renderCard({ sleep_minutes: 450 });
    expect(await line('7 h 30 m')).toHaveTextContent('Slept 7 h 30 m');
    expect(screen.queryByLabelText('Sleep hours')).not.toBeInTheDocument();
  });

  it('tapping the line opens the inputs with the stored values', async () => {
    await renderCard({ sleep_minutes: 450 });
    await userEvent.setup().click(await line('7 h 30 m'));
    expect(screen.getByLabelText('Sleep hours')).toHaveValue(7);
    expect(screen.getByLabelText('Sleep minutes')).toHaveValue(30);
    expect(screen.getByLabelText('Sleep hours')).toHaveFocus();
  });

  it('collapses after entering sleep once focus leaves both fields', async () => {
    const { services } = await renderCard();
    const user = userEvent.setup();
    await user.type(await enabled('Sleep hours'), '7');
    await user.tab();
    await user.type(screen.getByLabelText('Sleep minutes'), '30');
    await user.click(screen.getByLabelText('Note'));
    expect(await line('7 h 30 m')).toBeInTheDocument();
    expect((await services.dailyLogs.get(D))?.sleep_minutes).toBe(450);
  });

  it('does not collapse while moving from hours to minutes', async () => {
    await renderCard();
    const user = userEvent.setup();
    await user.type(await enabled('Sleep hours'), '7');
    await user.tab();
    // Give the hours save time to land; the card must still be open.
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(screen.getByLabelText('Sleep minutes')).toHaveFocus();
    expect(screen.queryByRole('button', { name: /Edit sleep/ })).not.toBeInTheDocument();
  });

  it('emptying both fields keeps the inputs', async () => {
    const { services } = await renderCard({ sleep_minutes: 420 });
    const user = userEvent.setup();
    await user.click(await line('7 h 0 m'));
    await user.clear(screen.getByLabelText('Sleep hours'));
    await user.clear(screen.getByLabelText('Sleep minutes'));
    await user.click(screen.getByLabelText('Note'));
    await vi.waitFor(async () => expect((await services.dailyLogs.get(D))?.sleep_minutes).toBeNull());
    expect(screen.getByLabelText('Sleep hours')).toBeInTheDocument();
  });

  // The line must show what was just typed, not wait for the save: a slow save once flashed the old value.
  it('while the save is still running, the card shows what was typed', async () => {
    const { services } = await renderCard({ sleep_minutes: 450 });
    const user = userEvent.setup();
    await user.click(await line('7 h 30 m'));
    vi.spyOn(services.dailyLogs, 'upsert').mockImplementation(() => new Promise(() => {}));
    await user.clear(screen.getByLabelText('Sleep hours'));
    await user.type(screen.getByLabelText('Sleep hours'), '8');
    await user.click(screen.getByLabelText('Note'));
    expect(screen.getByRole('button', { name: 'Edit sleep, slept 8 h 30 m' })).toBeInTheDocument();
  });

  it('emptied fields stay open even before the save lands', async () => {
    const { services } = await renderCard({ sleep_minutes: 420 });
    const user = userEvent.setup();
    await user.click(await line('7 h 0 m'));
    vi.spyOn(services.dailyLogs, 'upsert').mockImplementation(() => new Promise(() => {}));
    await user.clear(screen.getByLabelText('Sleep hours'));
    await user.clear(screen.getByLabelText('Sleep minutes'));
    await user.click(screen.getByLabelText('Note'));
    expect(screen.queryByRole('button', { name: /Edit sleep/ })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Sleep hours')).toBeInTheDocument();
  });

  // iOS opens the keyboard only for a focus() made during the tap itself, not in a later effect.
  it('tapping the line focuses hours during the tap', async () => {
    await renderCard({ sleep_minutes: 450 });
    const button = await line('7 h 30 m');
    let focusedDuringTap: string | null = null;
    // Runs after React's root listener in the same click dispatch, before any effect is flushed.
    const spy = () => { focusedDuringTap = (document.activeElement as HTMLElement | null)?.getAttribute('aria-label') ?? null; };
    window.addEventListener('click', spy);
    try {
      fireEvent.click(button);
    } finally {
      window.removeEventListener('click', spy);
    }
    expect(focusedDuringTap).toBe('Sleep hours');
  });

  // Locking the phone or switching apps doesn't reliably blur on iOS: the note typed at night must not be lost.
  it('a typed note is saved when the app is hidden, without a blur', async () => {
    const { services } = await renderCard();
    await userEvent.setup().type(await enabled('Note'), 'Good day');
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    try {
      act(() => { document.dispatchEvent(new Event('visibilitychange')); });
      await vi.waitFor(async () => expect((await services.dailyLogs.get(D))?.note).toBe('Good day'));
    } finally {
      hidden.mockRestore();
    }
  });

  it('typed sleep is saved when the app is hidden, without a blur', async () => {
    const { services } = await renderCard();
    await userEvent.setup().type(await enabled('Sleep hours'), '6');
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    try {
      act(() => { document.dispatchEvent(new Event('visibilitychange')); });
      await vi.waitFor(async () => expect((await services.dailyLogs.get(D))?.sleep_minutes).toBe(360));
    } finally {
      hidden.mockRestore();
    }
  });

  it('hiding the app with nothing typed writes nothing', async () => {
    const { services } = await renderCard();
    await enabled('Note');
    const upsert = vi.spyOn(services.dailyLogs, 'upsert');
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    try {
      act(() => { document.dispatchEvent(new Event('visibilitychange')); });
      await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
      expect(upsert).not.toHaveBeenCalled();
    } finally {
      hidden.mockRestore();
    }
  });

  it('stored 0 minutes collapses to Slept 0 h 0 m', async () => {
    await renderCard({ sleep_minutes: 0 });
    expect(await line('0 h 0 m')).toBeInTheDocument();
  });

  it("date change shows each day's own state", async () => {
    const { rerender } = await renderCard({ sleep_minutes: 450 });
    await line('7 h 30 m');
    rerender('2026-11-12');
    expect(await enabled('Sleep hours')).toBeInTheDocument();
    rerender(D);
    expect(await line('7 h 30 m')).toBeInTheDocument();
  });
});

describe('TodayScreen — Day card position', () => {
  function renderToday(services: ReturnType<typeof createAppServices>) {
    render(
      <ServicesProvider services={services}>
        <MemoryRouter><TodayScreen /></MemoryRouter>
      </ServicesProvider>,
    );
  }

  // The owner forgot the day's note because it sat below the habits, under the fold.
  it('sleep and note come before the habits', async () => {
    const services = createAppServices(makeTestDb());
    await services.habits.create('Stretch');
    renderToday(services);
    const habits = await screen.findByRole('heading', { name: 'Habits' });
    const note = screen.getByLabelText('Note');
    expect(note.compareDocumentPosition(habits) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('the card shows with no habits at all', async () => {
    renderToday(createAppServices(makeTestDb()));
    expect(await screen.findByLabelText('Note')).toBeInTheDocument();
  });
});

describe('HabitChecklist — change the order', () => {
  const HINT = 'Hold a habit to change the order.';
  async function habitsOn() {
    const services = createAppServices(makeTestDb());
    await services.habits.create('Stretch');
    await services.habits.create('Smoking', 'bad');
    await services.habits.create('Read');
    await services.habits.create('Snacks', 'bad');
    const d = todayLocal();
    const view = render(<ServicesProvider services={services}><HabitChecklist date={d} today={d} /></ServicesProvider>);
    await screen.findByText(HINT);
    return { services, view, d };
  }
  const saved = async (s: ReturnType<typeof createAppServices>) => (await s.habits.list({ includeArchived: false })).map((h) => h.name);

  it('hold, move, Done: saved, the week follows, nothing is ticked, and the hint is gone for good', async () => {
    const { services, view, d } = await habitsOn();
    const user = userEvent.setup();
    fireEvent.pointerDown(screen.getByLabelText('Read').closest('label')!);
    await screen.findByRole('button', { name: 'Done' }, { timeout: 2000 });
    fireEvent.pointerUp(document.body);
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Move Read up' }));
    await user.click(screen.getByRole('button', { name: 'Move Snacks up' }));
    await vi.waitFor(async () => expect(await saved(services)).toEqual(['Read', 'Snacks', 'Stretch', 'Smoking']));
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getAllByRole('checkbox').every((c) => !(c as HTMLInputElement).checked)).toBe(true);
    expect(screen.getAllByRole('rowheader').map((r) => r.textContent)).toEqual(['Read', 'Snacks', 'Stretch', 'Smoking']);
    expect(await services.habits.logsBetween('2000-01-01', '2100-01-01')).toHaveLength(0);

    view.unmount();
    render(<ServicesProvider services={services}><HabitChecklist date={d} today={d} /></ServicesProvider>);
    await screen.findByLabelText('Read');
    expect(screen.queryByText(HINT)).not.toBeInTheDocument();
  });

  it('screen readers get a Reorder button', async () => {
    await habitsOn();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Reorder habits' }));
    expect(screen.getByRole('button', { name: 'Move Stretch up' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move Smoking up' })).toBeDisabled();
  });
});
