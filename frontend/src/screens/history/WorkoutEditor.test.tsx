import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ServicesProvider, createAppServices } from '../../services/container';
import { makeTestDb } from '../../../test/fixtures';
import type { SetLog } from '../../db/types';
import HistoryScreen from './HistoryScreen';

const NOW = new Date(2026, 10, 11, 12).getTime();
const at = (h: number, min = 0) => new Date(2026, 10, 9, h, min).toISOString();

beforeEach(() => {
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

// Dips 8 and 8, a weighted row, and a plank held on each side.
async function open({ saved = true, superset = false } = {}) {
  const s = createAppServices(makeTestDb(), () => NOW);
  const syncNow = vi.spyOn(s.sync!, 'syncNow').mockResolvedValue({ pushed: 0, pulled: 0, photosUploaded: 0, photosDownloaded: 0 });
  const make = (name: string, kind: 'reps' | 'time' = 'reps') => s.exercises.create({ name, kind, notes: '', has_photo: false });
  const [dips, row, plank] = [await make('Dips'), await make('Row'), await make('Side plank', 'time')];
  await make('Pull-up');
  const routine = superset ? await s.routines.create('Quick workout') : null;
  const slots = new Map<string, string>();
  if (routine) {
    for (const e of [dips, row]) {
      slots.set(e.id, (await s.routines.addItem(routine.id, {
        exercise_id: e.id, target_sets: 2, target_reps: 8, target_seconds: null, rest_seconds: 60, superset_group: null,
      })).id);
    }
    await s.routines.groupSuperset([...slots.values()], 2);
  }
  const session = await s.sessions.create(routine?.id ?? null, at(10));
  const log = (minute: number, over: Partial<SetLog>) => s.sessions.addSet({
    session_id: session.id, exercise_id: dips.id, routine_exercise_id: null, set_number: 1, target_reps: null, target_seconds: null, reps: 8,
    duration_seconds: null, rest_taken_seconds: null, completed_at: at(10, minute), weight_kg: null, right_duration_seconds: null, ...over,
    ...(routine ? { routine_exercise_id: slots.get(over.exercise_id ?? dips.id) ?? null } : {}),
  });
  await log(1, {});
  await log(2, { set_number: 2 });
  await log(3, { exercise_id: row.id, weight_kg: 20 });
  await log(4, { exercise_id: plank.id, reps: null, duration_seconds: 30, right_duration_seconds: 25 });
  if (saved) await s.sessions.end(session.id, at(10, 40));
  render(<ServicesProvider services={s}><MemoryRouter><HistoryScreen /></MemoryRouter></ServicesProvider>);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: /Quick workout/ }));
  await screen.findByTestId('move-list');
  return { s, user, syncNow, id: session.id };
}
async function edit(opts?: Parameters<typeof open>[0]) {
  const opened = await open(opts);
  await opened.user.click(screen.getByRole('button', { name: 'Edit' }));
  await screen.findByRole('heading', { name: 'Edit workout' });
  return opened;
}
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const moves = async () => within(await screen.findByTestId('move-list')).getAllByRole('button').map((b) => b.textContent);
const back = () => act(async () => {
  window.history.back();
  await new Promise((r) => window.addEventListener('popstate', r, { once: true }));
});

describe('editing a past workout', () => {
  it('changes a number and shows it in History after Save', async () => {
    const { user, syncNow } = await edit();
    await user.click(button('Less, Dips set 2'));
    await user.click(button('Save'));
    expect((await moves())[0]).toContain('Dips8 · 7 reps');
    expect(syncNow).toHaveBeenCalledTimes(1);
  });

  it('shows kg only for a weighted move, and both sides of a per-side hold', async () => {
    const { user } = await edit();
    expect(screen.queryByRole('group', { name: 'Dips set 1 weight' })).toBeNull();
    await user.click(button('More, Row set 1 weight'));
    await user.click(button('More, Side plank set 1 right'));
    expect(screen.getByRole('group', { name: 'Side plank set 1 left' })).toHaveTextContent('30');
    await user.click(button('Save'));
    const [, row, plank] = await moves();
    expect(row).toContain('22.5 kg');
    expect(plank).toContain('30s / 26s');
  });

  it('adds and removes sets and moves', async () => {
    const { user } = await edit();
    await user.click(button('Add a set of Dips'));
    await user.click(button('Remove Row'));
    await user.click(button('Remove Side plank set 1'));
    await user.click(button('Add move'));
    await user.click(await screen.findByRole('button', { name: /^Pull-up/ }));
    await user.click(button('Save'));
    expect(await moves()).toEqual([expect.stringContaining('Dips3 × 8 reps'), expect.stringContaining('Pull-up8 reps')]);
  });

  it('corrects the minutes; empty means not known', async () => {
    const { user } = await edit();
    const minutes = screen.getByRole('textbox', { name: 'Minutes' });
    expect(minutes).toHaveValue('40');
    await user.clear(minutes);
    await user.type(minutes, '25');
    await user.click(button('Save'));
    expect(await screen.findByText(/25 min/)).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    await user.clear(screen.getByRole('textbox', { name: 'Minutes' }));
    await user.click(button('Save'));
    await screen.findByTestId('move-list');
    expect(screen.queryByText(/ min/)).toBeNull();
    await user.click(button('Back'));
    expect(await screen.findByTestId('session-row')).not.toHaveTextContent('min');
  });

  it('keeps superset partners together, and their sets can be changed', async () => {
    const { user } = await edit({ superset: true });
    const box = screen.getByRole('group', { name: 'Superset' });
    expect(within(box).getAllByRole('heading').map((h) => h.textContent)).toEqual(['Dips', 'Row']);
    await user.click(within(box).getByRole('button', { name: 'More, Row set 1' }));
    await user.click(within(box).getByRole('button', { name: 'Add a set of Dips' }));
    await user.click(button('Save'));
    await moves();
    const saved = within(screen.getByTestId('superset-block')).getAllByRole('button').map((b) => b.textContent);
    expect(saved).toEqual([expect.stringContaining('Dips3 × 8 reps'), expect.stringContaining('Row9 reps')]);
  });

  it('a superset left with one move is no longer shown as one', async () => {
    const { user } = await edit({ superset: true });
    await user.click(button('Remove Row'));
    expect(screen.queryByRole('group', { name: 'Superset' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Dips' })).toBeInTheDocument();
  });

  it('Cancel closes at once when nothing changed', async () => {
    const { user } = await edit();
    await user.click(button('Cancel'));
    expect(await screen.findByTestId('move-list')).toBeInTheDocument();
  });

  it('Cancel asks when something changed, and Discard leaves history as it was', async () => {
    const { user, syncNow } = await edit();
    await user.click(button('Less, Dips set 1'));
    await user.click(button('Cancel'));
    await user.click(within(screen.getByRole('dialog', { name: 'Discard changes?' })).getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByRole('group', { name: 'Dips set 1' })).toHaveTextContent('7');
    await user.click(button('Cancel'));
    await user.click(button('Discard'));
    expect((await moves())[0]).toContain('Dips2 × 8 reps');
    expect(syncNow).not.toHaveBeenCalled();
  });

  it("the phone's Back asks too, every time", async () => {
    const { user } = await edit();
    await user.click(button('Less, Dips set 1'));
    await back();
    expect(await screen.findByRole('dialog', { name: 'Discard changes?' })).toBeInTheDocument();
    await user.click(button('Keep editing'));
    await back();
    await user.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(await screen.findByTestId('move-list')).toBeInTheDocument();
  });

  it("the phone's Back closes the move list first", async () => {
    const { user } = await edit();
    await user.click(button('Add move'));
    await screen.findByRole('heading', { name: 'Add a move' });
    await back();
    expect(await screen.findByRole('heading', { name: 'Edit workout' })).toBeInTheDocument();
  });

  it('cannot be saved without sets', async () => {
    const { user } = await edit();
    for (const name of ['Dips', 'Row', 'Side plank']) await user.click(button(`Remove ${name}`));
    expect(button('Save')).toBeDisabled();
  });

  it('a failed save says so and keeps the numbers', async () => {
    const { s, user } = await edit();
    vi.spyOn(s.workouts, 'saveEdit').mockRejectedValue(new Error('boom'));
    await user.click(button('Less, Dips set 1'));
    await user.click(button('Save'));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't save the workout. Try again.");
    expect(screen.getByRole('group', { name: 'Dips set 1' })).toHaveTextContent('7');
    expect(button('Save')).toBeEnabled();
  });

  it('a double tap on Save saves once', async () => {
    const { s, user } = await edit();
    const save = vi.spyOn(s.workouts, 'saveEdit');
    await user.click(button('Less, Dips set 1'));
    await user.dblClick(button('Save'));
    await screen.findByTestId('move-list');
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  });

  it('a workout that is not saved has no Edit', async () => {
    await open({ saved: false });
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });
});
