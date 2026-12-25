import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { makeTestDb } from '../../../test/fixtures';
import { createAppServices, ServicesProvider } from '../../services/container';
import type { SyncStatusListener } from '../../services/sync/types';
import RoutinesScreen from './RoutinesScreen';

afterEach(() => vi.restoreAllMocks());

const NONE = 'None yet. Add an example or create your own.';
const button = (name: string | RegExp) => screen.queryByRole('button', { name });

async function open({ phoneOnly = true, routine = '' } = {}) {
  const services = createAppServices(makeTestDb(), undefined, { phoneOnly });
  if (routine) await services.routines.create(routine);
  render(<ServicesProvider services={services}><MemoryRouter><RoutinesScreen /></MemoryRouter></ServicesProvider>);
  await screen.findByText('Examples');
  return { services, user: userEvent.setup() };
}

describe('example routines', () => {
  it('without routines, says so and shows both groups; none can be started yet', async () => {
    await open();
    expect(screen.getByText(NONE)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Gym' })).toBeInTheDocument();
    expect(button(/^Full body/)).toBeInTheDocument();
    expect(button(/^Start/)).toBeNull();
  });

  it('with a routine, Examples is folded and opens on tap', async () => {
    const { user } = await open({ routine: 'Mine' });
    expect(screen.queryByText(NONE)).toBeNull();
    expect(button('Examples')).toHaveAttribute('aria-expanded', 'false');
    expect(button(/^Full body/)).toBeNull();
    await user.click(button('Examples')!);
    expect(button('Examples')).toHaveAttribute('aria-expanded', 'true');
    expect(button(/^Full body/)).toBeInTheDocument();
  });

  it("shows an example's moves with the user's own settings, and its muscles", async () => {
    const { services, user } = await open();
    await services.exercises.create({ name: 'Lunge', kind: 'reps', notes: '', has_photo: false, weight_kg: 12, per_side: true, main_muscles: 'quads' });
    await user.click(button(/^Legs and core/)!);
    expect(await screen.findByRole('heading', { name: 'Legs and core' })).toBeInTheDocument();
    await screen.findAllByRole('listitem');
    const rows = [...document.querySelectorAll('.example-move')].map((row) => row.textContent);
    expect(rows).toEqual([
      'Squat3 × 12', 'Lunge3 × 8 per side · 12 kg', 'Calf raise3 × 15', 'Side plank3 × 20 s per side', 'Lying leg raise3 × 10',
    ]);
    expect(screen.getByRole('img', { name: /^Main: abs, obliques, glutes, quads, calves\./ })).toBeInTheDocument();
    expect(await services.routines.list()).toEqual([]);
    await user.click(button(/Routines/)!);
    expect(await screen.findByText(NONE)).toBeInTheDocument();
  });

  it('tapping a move shows how to do it; a move without notes has nothing to open', async () => {
    const { services, user } = await open();
    await services.exercises.create({ name: 'Lunge', kind: 'reps', notes: '', has_photo: false });
    await user.click(button(/^Legs and core/)!);
    const squat = (await screen.findByText('Squat')).closest('details')!;
    expect(squat).not.toHaveAttribute('open');
    await user.click(screen.getByText('Squat'));
    expect(squat).toHaveAttribute('open');
    expect(squat.querySelector('p')!.textContent!.length).toBeGreaterThan(20);
    expect(screen.getByText('Lunge').closest('details')).toBeNull();
  });

  it('says to set a weight instead of showing 0 kg', async () => {
    const { user } = await open();
    await user.click(button(/^Gym push/)!);
    expect((await screen.findAllByText(/ · set your weight$/)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/ 0 kg/)).toBeNull();
  });

  it('Examples stays open after looking at one', async () => {
    const { user } = await open({ routine: 'Mine' });
    expect(screen.getByRole('heading', { name: 'Examples' })).toBeInTheDocument();
    await user.click(button('Examples')!);
    await user.click(button(/^Full body/)!);
    await user.click(await screen.findByRole('button', { name: /Routines/ }));
    expect(await screen.findByRole('button', { name: /^Full body/ })).toBeInTheDocument();
  });

  it('Add adds it once; it reads Added until the routine is deleted', async () => {
    const { services, user } = await open();
    await user.click(button(/^Full body/)!);
    await user.dblClick(await screen.findByRole('button', { name: 'Add to your routines' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Added');
    expect(screen.getByRole('status')).toHaveFocus();
    expect(button('Add to your routines')).toBeNull();
    const [added, ...more] = await services.routines.list();
    expect(more).toEqual([]);

    await user.click(button(/Routines/)!);
    expect(await screen.findByRole('button', { name: 'Start: Full body' })).toBeInTheDocument();
    if (button('Examples')!.getAttribute('aria-expanded') === 'false') await user.click(button('Examples')!);
    // \s*: the test library trims the space between inline elements when it builds a button's name; browsers keep it.
    const addedRow = /^Full body No equipment\s*Added$/;
    expect(button(addedRow)).toBeInTheDocument();

    await services.routines.remove(added.id);
    await user.click(button(addedRow)!);
    expect(await screen.findByRole('button', { name: 'Add to your routines' })).toBeEnabled();
  });

  it('with a PC, Add waits for the first sync and says so', async () => {
    const { user } = await open({ phoneOnly: false });
    await user.click(button(/^Gym push/)!);
    expect(await screen.findByRole('button', { name: 'Add to your routines' })).toBeDisabled();
    expect(button('Add to your routines')).toHaveAccessibleDescription('Sync with your PC first');
    expect(screen.getByText('Sync with your PC first')).toBeInTheDocument();
  });

  describe('with a PC, when the first sync arrives', () => {
    async function openUnsynced() {
      const services = createAppServices(makeTestDb(), undefined, { phoneOnly: false });
      const listeners = new Set<SyncStatusListener>();
      vi.spyOn(services.sync!, 'onStatus').mockImplementation((l) => { listeners.add(l); return () => listeners.delete(l); });
      render(<ServicesProvider services={services}><MemoryRouter><RoutinesScreen /></MemoryRouter></ServicesProvider>);
      await screen.findByText(NONE);
      const synced = async () => {
        await services.routines.create('My plan');
        await services.meta.set('last_synced_at', '2026-12-25T10:00:00.000Z');
        act(() => listeners.forEach((l) => l({ state: 'ok', at: '2026-12-25T10:00:00.000Z' })));
      };
      return { user: userEvent.setup(), synced };
    }

    it('the list shows the routines from the PC', async () => {
      const { synced } = await openUnsynced();
      await synced();
      expect(await screen.findByRole('button', { name: 'My plan' })).toBeInTheDocument();
      expect(screen.queryByText(NONE)).toBeNull();
    });

    it('an open example can be added', async () => {
      const { user, synced } = await openUnsynced();
      await user.click(button(/^Full body/)!);
      expect(await screen.findByRole('button', { name: 'Add to your routines' })).toBeDisabled();
      await synced();
      await vi.waitFor(() => expect(button('Add to your routines')).toBeEnabled());
      expect(screen.queryByText('Sync with your PC first')).toBeNull();
    });
  });

  it('opens at the top of the page and returns to where the list was', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    vi.spyOn(window, 'scrollY', 'get').mockReturnValue(400);
    const { user } = await open();
    await user.click(button(/^Gym legs/)!);
    await screen.findByRole('heading', { name: 'Gym legs' });
    await user.click(button(/Routines/)!);
    await screen.findByText(NONE);
    expect(scrollTo.mock.calls).toEqual([[0, 0], [0, 400]]);
  });

  it('a failed add says so and can be tried again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { services, user } = await open();
    vi.spyOn(services.starters, 'addExample').mockRejectedValueOnce(new Error('disk full'));
    await user.click(button(/^Full body/)!);
    await user.click(await screen.findByRole('button', { name: 'Add to your routines' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't add this routine. Try again.");
    expect(button('Add to your routines')).toBeEnabled();
  });
});
