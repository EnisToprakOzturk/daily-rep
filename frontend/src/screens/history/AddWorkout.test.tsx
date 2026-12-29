import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ServicesProvider, createAppServices } from '../../services/container';
import { makeTestDb } from '../../../test/fixtures';
import HistoryScreen from './HistoryScreen';

// Wednesday 11 Nov 2026.
const NOW = new Date(2026, 10, 11, 18).getTime();

beforeEach(() => {
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

// Push day was done last, so Pull day (a superset) is the one suggested next.
async function open({ routines = true } = {}) {
  const s = createAppServices(makeTestDb(), () => NOW);
  vi.spyOn(s.sync!, 'syncNow').mockResolvedValue({ pushed: 0, pulled: 0, photosUploaded: 0, photosDownloaded: 0 });
  const make = (name: string) => s.exercises.create({ name, kind: 'reps', notes: '', has_photo: false });
  const [dips, pull, row] = [await make('Dips'), await make('Pull-up'), await make('Row')];
  if (routines) {
    const push = await s.routines.create('Push day');
    const pullDay = await s.routines.create('Pull day');
    const item = (exercise_id: string, target_reps: number) =>
      ({ exercise_id, target_sets: 2, target_reps, target_seconds: null, rest_seconds: 60, superset_group: null });
    await s.routines.addItem(push.id, item(dips.id, 10));
    const slots = [await s.routines.addItem(pullDay.id, item(pull.id, 5)), await s.routines.addItem(pullDay.id, item(row.id, 12))];
    await s.routines.groupSuperset(slots.map((i) => i.id), 2);
    const last = await s.sessions.create(push.id, new Date(2026, 10, 2, 10).toISOString());
    await s.sessions.end(last.id, new Date(2026, 10, 2, 11).toISOString());
  }
  render(<ServicesProvider services={s}><MemoryRouter><HistoryScreen /></MemoryRouter></ServicesProvider>);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Add workout' }));
  await screen.findByRole('heading', { name: 'Add workout' });
  return { s, user };
}
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const day = () => screen.getByLabelText('Day');
const routine = () => screen.getByRole('combobox', { name: 'Routine' });
const moveNames = () => screen.queryAllByRole('heading', { level: 3 }).map((h) => h.textContent);

describe('adding a workout that was not logged', () => {
  it('starts with today and the suggested routine; Save is enough', async () => {
    const { s, user } = await open();
    expect(day()).toHaveValue('2026-11-11');
    expect(within(routine()).getByRole('option', { name: 'Pull day' })).toHaveProperty('selected', true);
    expect(within(screen.getByRole('group', { name: 'Superset' })).getAllByRole('heading').map((h) => h.textContent)).toEqual(['Pull-up', 'Row']);
    await user.click(button('Save'));
    await user.click(await screen.findByRole('button', { name: /Pull day/ }));
    const list = await screen.findByTestId('move-list');
    expect(within(list).getByTestId('superset-block')).toHaveTextContent('2 × 5 reps');
    expect(await s.sessions.list()).toHaveLength(2);
  });

  it('shows the week of the day it was added to, ticked', async () => {
    const { user } = await open();
    fireEvent.change(day(), { target: { value: '2026-11-05' } });
    await user.click(button('Save'));
    expect(await screen.findByLabelText('Workout 2026-11-05 done')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /Pull day/ })).toHaveTextContent('Thu');
  });

  it('a day to come turns into today, and an empty day is ignored', async () => {
    await open();
    expect(day()).toHaveAttribute('max', '2026-11-11');
    fireEvent.change(day(), { target: { value: '2026-11-20' } });
    expect(day()).toHaveValue('2026-11-11');
    fireEvent.change(day(), { target: { value: '' } });
    expect(day()).toHaveValue('2026-11-11');
  });

  it('another routine fills in its own sets and keeps the minutes', async () => {
    const { user } = await open();
    await user.type(screen.getByRole('textbox', { name: 'Minutes' }), '45');
    await user.selectOptions(routine(), 'Push day');
    await vi.waitFor(() => expect(moveNames()).toEqual(['Dips']));
    expect(screen.getByRole('textbox', { name: 'Minutes' })).toHaveValue('45');
    await user.click(button('Save'));
    expect(await screen.findByRole('button', { name: /Push day/ })).toHaveTextContent('45 min');
  });

  it('asks before another routine replaces changed sets', async () => {
    const { user } = await open();
    await user.click(button('More, Pull-up set 1'));
    await user.selectOptions(routine(), 'Push day');
    await user.click(within(screen.getByRole('dialog', { name: 'Replace your changes?' })).getByRole('button', { name: 'Keep my changes' }));
    expect(moveNames()).toEqual(['Pull-up', 'Row']);
    expect(within(routine()).getByRole('option', { name: 'Pull day' })).toHaveProperty('selected', true);
    expect(screen.getByRole('group', { name: 'Pull-up set 1' })).toHaveTextContent('6');

    await user.selectOptions(routine(), 'Push day');
    await user.click(button('Replace'));
    await vi.waitFor(() => expect(moveNames()).toEqual(['Dips']));
  });

  it('No routine starts empty, and needs a move before it can be saved', async () => {
    const { s, user } = await open();
    await user.selectOptions(routine(), 'No routine');
    await vi.waitFor(() => expect(moveNames()).toEqual([]));
    expect(button('Save')).toBeDisabled();
    await user.click(button('Add move'));
    await user.click(await screen.findByRole('button', { name: /^Dips/ }));
    await user.click(button('Save'));
    expect(await screen.findByRole('button', { name: /Quick workout/ })).toBeInTheDocument();
    expect((await s.sessions.list())[0].routine_id).toBeNull();
  });

  it('works without any routines', async () => {
    await open({ routines: false });
    expect(within(routine()).getAllByRole('option').map((o) => o.textContent)).toEqual(['No routine']);
  });

  it('Cancel goes back to History and adds nothing', async () => {
    const { s, user } = await open();
    await user.click(button('Cancel'));
    expect(await screen.findByRole('heading', { name: 'History' })).toBeInTheDocument();
    expect(await s.sessions.list()).toHaveLength(1);
  });

  it('a failed save says so and keeps the page', async () => {
    const { s, user } = await open();
    vi.spyOn(s.workouts, 'add').mockRejectedValue(new Error('boom'));
    await user.click(button('Save'));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't save the workout. Try again.");
    expect(moveNames()).toEqual(['Pull-up', 'Row']);
  });
});
