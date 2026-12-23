import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ServicesProvider, createAppServices, type AppServices } from '../../services/container';
import type { SyncService, SyncStatusListener } from '../../services/sync/types';
import { DEFAULT_SETTINGS } from '../../services/sessionStore';
import { makeTestDb } from '../../../test/fixtures';
import SettingsScreen from './SettingsScreen';

const NOW = new Date(2026, 10, 11, 12, 0, 0).getTime();

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

function renderScreen(s: AppServices) {
  render(
    <ServicesProvider services={s}>
      <MemoryRouter>
        <SettingsScreen />
      </MemoryRouter>
    </ServicesProvider>,
  );
}
const RESULT = { pushed: 2, pulled: 3, photosUploaded: 0, photosDownloaded: 0 };
const fakeSync = (syncNow: SyncService['syncNow'], listeners = new Set<SyncStatusListener>()): SyncService => ({
  syncNow,
  isSyncing: () => false,
  onStatus: (l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  },
});
const make = (sync: SyncService | null = null): AppServices => ({ ...createAppServices(makeTestDb(), () => NOW), sync });

describe('SettingsScreen phone-only', () => {
  it('hides Sync in phone-only', async () => {
    renderScreen(createAppServices(makeTestDb(), () => NOW, { phoneOnly: true }));
    expect(await screen.findByRole('heading', { name: 'Backup' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Sync' })).toBeNull();
  });
});

describe('SettingsScreen', () => {
  it('offers only 3, 5, 10 for countdown and saves to meta', async () => {
    const s = make();
    renderScreen(s);
    const group = await screen.findByRole('radiogroup', { name: 'Countdown before a hold' });
    const radios = within(group).getAllByRole('radio');
    await waitFor(() => expect(radios[0]).toBeEnabled());
    expect(radios.map((r) => r.getAttribute('aria-label') ?? r.closest('label')!.textContent)).toEqual(['3 s', '5 s', '10 s']);
    expect(within(group).getByRole('radio', { name: '3 s' })).toBeChecked();
    await userEvent.click(within(group).getByRole('radio', { name: '5 s' }));
    await waitFor(() => expect(within(group).getByRole('radio', { name: '5 s' })).toBeChecked());
    await waitFor(async () => expect((await s.meta.get('settings', DEFAULT_SETTINGS)).holdCountdown).toBe(5));
  });

  it('saves quick rest on blur, clamped to 10-600', async () => {
    const s = make();
    renderScreen(s);
    const input = await screen.findByLabelText('Rest in quick workouts (seconds)');
    await waitFor(() => expect(input).toBeEnabled());
    expect(input).toHaveValue(90);
    await userEvent.clear(input);
    await userEvent.type(input, '120');
    await userEvent.tab();
    await waitFor(async () => expect((await s.meta.get('settings', DEFAULT_SETTINGS)).quickRestSeconds).toBe(120));
    await userEvent.clear(input);
    await userEvent.type(input, '5000');
    await userEvent.tab();
    await waitFor(async () => expect((await s.meta.get('settings', DEFAULT_SETTINGS)).quickRestSeconds).toBe(600));
    expect(input).toHaveValue(600);
    expect((await s.meta.get('settings', DEFAULT_SETTINGS)).holdCountdown).toBe(3);
  });

  it('saves how many days a week you want to work out', async () => {
    const s = make();
    renderScreen(s);
    const goal = await screen.findByRole('combobox', { name: 'Workout days a week' });
    await waitFor(() => expect(goal).toBeEnabled());
    expect(goal).toHaveValue('4');
    expect(within(goal).getAllByRole('option').map((o) => o.textContent)).toEqual(['1', '2', '3', '4', '5', '6', '7']);
    await userEvent.selectOptions(goal, '3');
    await waitFor(async () => expect((await s.meta.get('settings', DEFAULT_SETTINGS)).weeklyGoal).toBe(3));
    expect(goal).toHaveValue('3');
    expect((await s.meta.get('settings', DEFAULT_SETTINGS)).quickRestSeconds).toBe(90);
  });

  it('adds, renames and archives habits', async () => {
    const s = make();
    const stretch = await s.habits.create('Stretch');
    renderScreen(s);
    const add = await screen.findByLabelText('New habit name');
    await waitFor(() => expect(add).toBeEnabled());
    await userEvent.type(add, 'Read');
    await userEvent.click(screen.getByRole('button', { name: 'Add habit' }));
    expect(await screen.findByDisplayValue('Read')).toBeInTheDocument();

    const field = await screen.findByDisplayValue('Stretch');
    await userEvent.clear(field);
    await userEvent.type(field, 'Mobility');
    await userEvent.tab();
    await waitFor(async () => expect((await s.habits.list({ includeArchived: false })).some((h) => h.name === 'Mobility')).toBe(true));

    const renamed = await screen.findByDisplayValue('Mobility');
    await userEvent.clear(renamed);
    await userEvent.tab();
    expect(await screen.findByText('Name is required')).toBeInTheDocument();

    await userEvent.type(renamed, 'Mobility');
    await userEvent.tab();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await userEvent.click(await screen.findByRole('button', { name: 'Archive Mobility' }));
    await waitFor(async () => expect((await s.habits.list({ includeArchived: false })).some((h) => h.id === stretch.id)).toBe(false));
  });

  it('adds a bad habit with the Bad habit box and tags it bad', async () => {
    const s = make();
    renderScreen(s);
    const add = await screen.findByLabelText('New habit name');
    await waitFor(() => expect(add).toBeEnabled());
    await userEvent.type(add, 'Smoking');
    await userEvent.click(screen.getByLabelText('Bad habit'));
    await userEvent.click(screen.getByRole('button', { name: 'Add habit' }));
    await waitFor(async () => expect((await s.habits.list({ includeArchived: false })).find((h) => h.name === 'Smoking')?.kind).toBe('bad'));
    const row = (await screen.findByDisplayValue('Smoking')).closest('li')!;
    expect(row).toHaveTextContent('bad');
    expect(screen.getByLabelText('Bad habit')).not.toBeChecked();
  });

  it('does not archive when confirm is declined', async () => {
    const s = make();
    await s.habits.create('Stretch');
    renderScreen(s);
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    await userEvent.click(await screen.findByRole('button', { name: 'Archive Stretch' }));
    expect(await s.habits.list({ includeArchived: false })).toHaveLength(1);
  });

  it('activity habit can be renamed but has no Archive button', async () => {
    const s = make();
    const activity = await s.habits.ensureActivityHabit();
    renderScreen(s);
    const field = await screen.findByDisplayValue('Activity');
    expect(field).not.toHaveAttribute('readonly');
    expect(screen.queryByRole('button', { name: 'Archive Activity' })).toBeNull();
    await userEvent.clear(field);
    await userEvent.type(field, 'Sport');
    await userEvent.tab();
    await vi.waitFor(async () => {
      expect((await s.habits.list({ includeArchived: true })).find((h) => h.id === activity.id)?.name).toBe('Sport');
    });
  });

  it('workout habit is read-only but archivable', async () => {
    const s = make();
    await s.habits.ensureWorkoutHabit();
    renderScreen(s);
    const field = await screen.findByDisplayValue('Workout');
    expect(field).toHaveAttribute('readonly');
    expect(screen.getByText('ticks itself')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Archive Workout' })).toBeInTheDocument();
  });

  // Reversed on 2026-12-22: the phone-only option needs an on-device backup, and the owner chose to show
  // Back up in the PC version too (restore stays phone-only).
  it('has an on-device Back up', async () => {
    renderScreen(make());
    expect(await screen.findByRole('heading', { name: 'Backup' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back up' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Restore/ })).toBeNull();
  });

  it('sync section: never + disabled when sync is null', async () => {
    renderScreen(make());
    expect(await screen.findByText('Last synced: never')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sync now' })).toBeDisabled();
    expect(screen.getByText('Sync not configured')).toBeInTheDocument();
  });

  it('sync now reports pushed/pulled and shows stored last sync', async () => {
    const s = make(fakeSync(vi.fn().mockResolvedValue(RESULT)));
    await s.meta.set('last_synced_at', '2026-11-10T10:00:00.000Z');
    renderScreen(s);
    expect(await screen.findByText(/Last synced: (?!never)/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Sync now' }));
    expect(await screen.findByText('Pushed 2, pulled 3')).toBeInTheDocument();
  });

  it('sync now shows the error message on failure', async () => {
    const s = make(fakeSync(vi.fn().mockRejectedValue(new Error('unreachable'))));
    renderScreen(s);
    await userEvent.click(await screen.findByRole('button', { name: 'Sync now' }));
    expect(await screen.findByText(/unreachable/)).toBeInTheDocument();
  });

  it('last synced updates when a background sync succeeds', async () => {
    const listeners = new Set<SyncStatusListener>();
    const s = make(fakeSync(vi.fn().mockResolvedValue(RESULT), listeners));
    renderScreen(s);
    // Wait for the initial load so it cannot be what picks up the new value.
    await waitFor(() => expect(screen.getByRole('radio', { name: '3 s' })).toBeEnabled());
    expect(screen.getByText('Last synced: never')).toBeInTheDocument();
    await s.meta.set('last_synced_at', '2026-11-11T09:00:00.000Z');
    act(() => listeners.forEach((l) => l({ state: 'ok', at: '2026-11-11T09:00:00.000Z', pushed: 1, pulled: 0 })));
    expect(await screen.findByText(/Last synced: (?!never)/)).toBeInTheDocument();
  });

  it('pairing: unpaired phone saves a typed code, cleaned up, then syncs to check it', async () => {
    const syncNow = vi.fn().mockResolvedValue(RESULT);
    const s = make(fakeSync(syncNow));
    renderScreen(s);
    expect(await screen.findByText('Not paired with the PC')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Pairing code'), 'ABCD-EF01-2345-6789-abcd-ef01-2345-6789');
    await userEvent.click(screen.getByRole('button', { name: 'Pair' }));
    expect(await screen.findByText('Paired with the PC')).toBeInTheDocument();
    expect(await s.meta.get('sync_token', null)).toBe('abcdef0123456789abcdef0123456789');
    expect(syncNow).toHaveBeenCalled();
  });

  it('pairing: rejects a code that is not 32 characters', async () => {
    const s = make(fakeSync(vi.fn().mockResolvedValue(RESULT)));
    renderScreen(s);
    await userEvent.type(await screen.findByLabelText('Pairing code'), 'abcd-ef01');
    await userEvent.click(screen.getByRole('button', { name: 'Pair' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('32 characters');
    expect(await s.meta.get('sync_token', null)).toBeNull();
  });

  it('pairing: a paired phone can change its code', async () => {
    const s = make(fakeSync(vi.fn().mockResolvedValue(RESULT)));
    await s.meta.set('sync_token', 'abcdef0123456789abcdef0123456789');
    renderScreen(s);
    expect(await screen.findByText('Paired with the PC')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Change code' }));
    expect(screen.getByLabelText('Pairing code')).toBeInTheDocument();
  });

  it('has a back link to Today', async () => {
    renderScreen(make());
    expect(await screen.findByRole('link', { name: /back/i })).toHaveAttribute('href', '/');
  });
});

describe('SettingsScreen: send everything again', () => {
  it('marks all rows dirty and syncs', async () => {
    const syncNow = vi.fn().mockResolvedValue({ ...RESULT, pushed: 1 });
    const s = make(fakeSync(syncNow));
    const ex = await s.exercises.create({ name: 'Pull-up', kind: 'reps', notes: '', has_photo: false });
    await s.db.exercises.update(ex.id, { _dirty: 0 });
    renderScreen(s);
    await userEvent.click(await screen.findByRole('button', { name: 'Send everything again' }));
    await waitFor(() => expect(syncNow).toHaveBeenCalled());
    expect((await s.db.exercises.get(ex.id))?._dirty).toBe(1);
    expect(await screen.findByText('Sending everything: pushed 1')).toBeInTheDocument();
  });
});
