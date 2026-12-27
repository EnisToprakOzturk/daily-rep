import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import App from '../../App';
import { ServicesProvider, createAppServices, type AppServices } from '../../services/container';
import { decodeRoutine, encodeRoutine } from '../../services/share/routineLink';
import type { ImportItem } from '../../services/import/parse';
import { makeTestDb } from '../../../test/fixtures';

const NOW = new Date(2026, 11, 19, 12, 0, 0).getTime();
const newServices = (phoneOnly = false) => createAppServices(makeTestDb(), () => NOW, { phoneOnly });

function renderApp(s: AppServices, entry = '/routines') {
  render(<ServicesProvider services={s}><MemoryRouter initialEntries={[entry]}><App /></MemoryRouter></ServicesProvider>);
}

const move = (exercise: string, extra: Partial<ImportItem> = {}): ImportItem =>
  ({ exercise, sets: 3, reps: 8, seconds: null, rest_seconds: 90, superset: null, weight_kg: null, per_side: false, muscles: {}, weighted: false, ...extra });
const pushDay = (...items: ImportItem[]) => encodeRoutine({ name: 'Push Day', items: items.length ? items : [move('Bench press', { weighted: true }), move('My dip')] });

// userEvent.setup() installs its own clipboard, so each test replaces it afterwards.
function clipboard(parts: Partial<Clipboard>) {
  vi.stubGlobal('ClipboardItem', undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: parts });
}
const setShare = (share: unknown) => Object.defineProperty(navigator, 'share', { configurable: true, value: share });
const setInstalled = (on: boolean) => Object.defineProperty(navigator, 'standalone', { configurable: true, value: on });

beforeEach(() => {
  sessionStorage.clear();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  setShare(undefined);
  setInstalled(false);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Share on a routine', () => {
  async function open(withMove = true, prepare?: (s: AppServices) => void) {
    const s = newServices();
    const bench = await s.exercises.create({ name: 'Bench press', kind: 'reps', notes: 'secret', has_photo: false, weight_kg: 80 });
    const r = await s.routines.create('Push Day');
    if (withMove) await s.routines.addItem(r.id, { exercise_id: bench.id, target_sets: 4, target_reps: 8, target_seconds: null, rest_seconds: 90, superset_group: null });
    prepare?.(s);
    renderApp(s);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Push Day' }));
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Share' })).toBeEnabled());
    return user;
  }

  it('opens the share sheet with a message a friend can add', async () => {
    const user = await open();
    const share = vi.fn().mockResolvedValue(undefined);
    setShare(share);
    await user.click(screen.getByRole('button', { name: 'Share' }));
    await vi.waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    const { text } = share.mock.calls[0][0] as { text: string };
    expect(text).toContain('1. Bench press · 4 × 8');
    expect(text).not.toMatch(/80|secret/);
    expect((await decodeRoutine(text)).ok).toBe(true);
  });

  it('sends a number typed just before the tap', async () => {
    const user = await open();
    const share = vi.fn().mockResolvedValue(undefined);
    setShare(share);
    for (const [focusKept, reps] of [[false, '12'], [true, '15']] as const) {
      share.mockClear();
      const field = screen.getByLabelText('Reps');
      await user.clear(field);
      await user.type(field, reps);
      // An iPhone can leave the field focused while a button is tapped; fireEvent does the same.
      if (focusKept) fireEvent.click(screen.getByRole('button', { name: 'Share' }));
      else await user.click(screen.getByRole('button', { name: 'Share' }));
      await vi.waitFor(() => expect(share).toHaveBeenCalledTimes(1));
      expect((share.mock.calls[0][0] as { text: string }).text).toContain(`4 × ${reps}`);
    }
  });

  it('still shares after an earlier change could not be saved', async () => {
    const user = await open(true, (s) => { vi.spyOn(s.routines, 'updateItem').mockRejectedValueOnce(new Error('disk')); });
    const share = vi.fn().mockResolvedValue(undefined);
    setShare(share);
    await user.clear(screen.getByLabelText('Reps'));
    await user.type(screen.getByLabelText('Reps'), '12');
    await user.tab();
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save exercise');
    // The number that is really saved, so the friend gets what the screen shows.
    await vi.waitFor(() => expect(screen.getByLabelText('Reps')).toHaveValue(8));
    await user.click(screen.getByRole('button', { name: 'Share' }));
    await vi.waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect((share.mock.calls[0][0] as { text: string }).text).toContain('4 × 8');
    // Long enough for Share to finish: it used to clear the message.
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByRole('alert')).toHaveTextContent('Could not save exercise');
  });

  it('a weight that could not be saved goes back too', async () => {
    const user = await open(true, (s) => { vi.spyOn(s.routines, 'updateItem').mockRejectedValueOnce(new Error('disk')); });
    const field = screen.getByLabelText('Weight (kg)');
    const before = (field as HTMLInputElement).value;
    await user.clear(field);
    await user.type(field, '95');
    await user.tab();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await vi.waitFor(() => expect(screen.getByLabelText('Weight (kg)')).toHaveValue(before));
  });

  it('a share that works clears the message of a share that did not', async () => {
    const user = await open();
    const share = vi.fn().mockRejectedValueOnce(new Error('no')).mockResolvedValue(undefined);
    setShare(share);
    await user.click(screen.getByRole('button', { name: 'Share' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not share this routine');
    await user.click(screen.getByRole('button', { name: 'Share' }));
    await vi.waitFor(() => expect(share).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('copies the message where there is no share sheet, and says so', async () => {
    const user = await open();
    const writeText = vi.fn().mockResolvedValue(undefined);
    clipboard({ writeText } as never);
    await user.click(screen.getByRole('button', { name: 'Share' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Copied. Paste it into a chat.');
    expect(writeText.mock.calls[0][0]).toContain('Push Day');
  });

  it('closing the share sheet is not an error', async () => {
    const user = await open();
    const share = vi.fn().mockRejectedValue(new DOMException('x', 'AbortError'));
    setShare(share);
    await user.click(screen.getByRole('button', { name: 'Share' }));
    await vi.waitFor(() => expect(share).toHaveBeenCalled());
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('an empty routine cannot be shared', async () => {
    const user = await open(false);
    await user.click(screen.getByRole('button', { name: 'Share' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Add a move before sharing');
  });
});

describe('Paste a routine', () => {
  async function paste(s: AppServices, text: string | Error) {
    renderApp(s);
    const user = userEvent.setup();
    clipboard({ readText: vi.fn(() => (text instanceof Error ? Promise.reject(text) : Promise.resolve(text))) } as never);
    await user.click(await screen.findByRole('button', { name: 'Paste a routine' }));
    return user;
  }

  it('shows the moves first, and adds them only on Add', async () => {
    const s = newServices();
    const user = await paste(s, `Try this!\n${await pushDay()}`);
    expect(await screen.findByRole('heading', { name: 'Push Day' })).toBeInTheDocument();
    const moves = await screen.findByRole('list', { name: 'Moves' });
    expect(within(moves).getAllByRole('listitem').map((l) => l.textContent)).toEqual(['Bench press3 × 8 · set your weight', 'My dip3 × 8']);
    expect(await s.routines.list()).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Add to your routines' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Push Day added. Set your weights before you start.');
    expect(screen.getByRole('button', { name: 'Push Day' })).toBeInTheDocument();
    expect((await s.exercises.list()).find((e) => e.name === 'Bench press')!.weight_kg).toBe(0);
  });

  it('shows only the rests that are taken: none inside a superset', async () => {
    await paste(newServices(), await pushDay(move('A', { superset: 'A', rest_seconds: 90 }), move('B', { superset: 'A', rest_seconds: 120 })));
    expect(await screen.findByText('120 s rest between sets')).toBeInTheDocument();
  });

  it("shows the friend's own weight on a move they have, with no reminder", async () => {
    const s = newServices();
    await s.exercises.create({ name: 'Bench press', kind: 'reps', notes: '', has_photo: false, weight_kg: 50 });
    const user = await paste(s, await pushDay());
    expect(await screen.findByText('3 × 8 · 50 kg')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add to your routines' }));
    expect(await screen.findByRole('status')).toHaveTextContent(/^Push Day added\.$/);
  });

  it('a new move can be matched to one of the same kind', async () => {
    const s = newServices();
    const dip = await s.exercises.create({ name: 'Dips', kind: 'reps', notes: '', has_photo: false });
    await s.exercises.create({ name: 'Hold', kind: 'time', notes: '', has_photo: false });
    const user = await paste(s, await pushDay(move('My dip')));
    await user.click(await screen.findByText('Already have one of these moves?'));
    const pick = screen.getByRole('combobox', { name: 'Match My dip' });
    expect(within(pick).getAllByRole('option').map((o) => o.textContent)).toEqual(['Create new', 'Dips']);
    await user.selectOptions(pick, 'Dips');
    await user.click(screen.getByRole('button', { name: 'Add to your routines' }));
    await screen.findByRole('status');
    const [r] = await s.routines.list();
    expect((await s.routines.get(r.id)).items[0].exercise_id).toBe(dip.id);
  });

  it('opens a text box when the clipboard cannot be read', async () => {
    const user = await paste(newServices(), new Error('NotAllowedError'));
    const box = await screen.findByRole('textbox', { name: 'Message or link' });
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.change(box, { target: { value: await pushDay() } });
    await user.click(screen.getByRole('button', { name: 'Check' }));
    expect(await screen.findByRole('button', { name: 'Add to your routines' })).toBeInTheDocument();
  });

  it('says what is wrong when the copied text has no routine', async () => {
    await paste(newServices(), 'hello');
    expect(await screen.findByRole('alert')).toHaveTextContent('No Daily Rep routine found.');
    expect(screen.getByRole('textbox', { name: 'Message or link' })).toBeInTheDocument();
  });

  it('a double tap adds it once', async () => {
    const s = newServices();
    await paste(s, await pushDay());
    const add = await screen.findByRole('button', { name: 'Add to your routines' });
    fireEvent.click(add);
    fireEvent.click(add);
    await screen.findByRole('status');
    expect(await s.routines.list()).toHaveLength(1);
  });
});

describe('opening the link', () => {
  const entry = (link: string) => `/${link.slice(link.indexOf('#'))}`;

  it('in a browser shows the routine before the install page, and copies the link', async () => {
    const s = newServices(true);
    const link = await pushDay();
    renderApp(s, entry(link));
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    clipboard({ writeText } as never);
    expect(await screen.findByRole('heading', { name: 'Push Day' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).toBeNull();
    await user.click(await screen.findByRole('button', { name: 'Copy routine' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Copied');
    expect(writeText).toHaveBeenCalledWith(link);
    expect(await s.routines.list()).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Get Daily Rep (free)' }));
    expect(await screen.findByRole('heading', { name: 'Add Daily Rep to your Home Screen' })).toBeInTheDocument();
  });

  it('in the installed app goes straight to adding it', async () => {
    setInstalled(true);
    const s = newServices(true);
    renderApp(s, entry(await pushDay()));
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Add to your routines' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Push Day added.');
    expect(await s.routines.list()).toHaveLength(1);
  });

  it('a damaged link says so', async () => {
    const link = await pushDay();
    renderApp(newServices(true), entry(link.slice(0, -8)));
    expect(await screen.findByRole('alert')).toHaveTextContent('This link is incomplete. Ask for it again.');
    expect(screen.queryByRole('button', { name: 'Copy routine' })).toBeNull();
  });
});
