import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ServicesProvider, createAppServices, type AppServices } from '../../services/container';
import type { SyncService } from '../../services/sync/types';
import { DEFAULT_SETTINGS } from '../../services/sessionStore';
import { makeTestDb } from '../../../test/fixtures';
import * as backup from '../../services/backup';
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
const make = (sync: SyncService | null = null): AppServices => ({ ...createAppServices(makeTestDb(), () => NOW), sync });

describe('SettingsScreen', () => {
  it('offers only 3, 5, 10 for countdown and saves to meta', async () => {
    const s = make();
    renderScreen(s);
    const select = await screen.findByLabelText('Hold countdown');
    await waitFor(() => expect(select).toBeEnabled());
    const opts = Array.from((select as HTMLSelectElement).options).map((o) => o.value);
    expect(opts).toEqual(['3', '5', '10']);
    await userEvent.selectOptions(select, '5');
    await waitFor(async () => expect((await s.meta.get('settings', DEFAULT_SETTINGS)).holdCountdown).toBe(5));
  });

  it('saves quick rest on blur, clamped to 10-600', async () => {
    const s = make();
    renderScreen(s);
    const input = await screen.findByLabelText('Quick workout rest (s)');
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

  it('does not archive when confirm is declined', async () => {
    const s = make();
    await s.habits.create('Stretch');
    renderScreen(s);
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    await userEvent.click(await screen.findByRole('button', { name: 'Archive Stretch' }));
    expect(await s.habits.list({ includeArchived: false })).toHaveLength(1);
  });

  it('workout habit is read-only but archivable', async () => {
    const s = make();
    await s.habits.ensureWorkoutHabit();
    renderScreen(s);
    const field = await screen.findByDisplayValue('Workout');
    expect(field).toHaveAttribute('readonly');
    expect(screen.getByText('(auto)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Archive Workout' })).toBeInTheDocument();
  });

  it('Export backup builds the blob and saves it with the dated filename', async () => {
    const s = make();
    const blob = new Blob(['{}']);
    vi.spyOn(backup, 'exportBackup').mockResolvedValue(blob);
    const save = vi.spyOn(backup, 'saveBackup').mockResolvedValue(undefined);
    renderScreen(s);
    await userEvent.click(await screen.findByRole('button', { name: 'Export backup' }));
    await waitFor(() => expect(save).toHaveBeenCalledWith(blob, 'daily-rep-backup-2026-11-11.json'));
  });

  it('shows an error when export fails', async () => {
    const s = make();
    vi.spyOn(backup, 'exportBackup').mockRejectedValue(new Error('disk full'));
    renderScreen(s);
    await userEvent.click(await screen.findByRole('button', { name: 'Export backup' }));
    expect(await screen.findByText(/disk full/)).toBeInTheDocument();
  });

  it('sync section: never + disabled when sync is null', async () => {
    renderScreen(make());
    expect(await screen.findByText('Last synced: never')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sync now' })).toBeDisabled();
    expect(screen.getByText('Sync not configured')).toBeInTheDocument();
  });

  it('sync now reports pushed/pulled and shows stored last sync', async () => {
    const s = make({ syncNow: vi.fn().mockResolvedValue({ pushed: 2, pulled: 3 }), isSyncing: () => false });
    await s.meta.set('last_synced_at', '2026-11-10T10:00:00.000Z');
    renderScreen(s);
    expect(await screen.findByText(/Last synced: (?!never)/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Sync now' }));
    expect(await screen.findByText('Pushed 2, pulled 3')).toBeInTheDocument();
  });

  it('sync now shows the error message on failure', async () => {
    const s = make({ syncNow: vi.fn().mockRejectedValue(new Error('unreachable')), isSyncing: () => false });
    renderScreen(s);
    await userEvent.click(await screen.findByRole('button', { name: 'Sync now' }));
    expect(await screen.findByText(/unreachable/)).toBeInTheDocument();
  });

  it('has a back link to Today', async () => {
    renderScreen(make());
    expect(await screen.findByRole('link', { name: /back/i })).toHaveAttribute('href', '/');
  });
});
