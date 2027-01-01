import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { ServicesProvider, createAppServices, type AppServices } from '../../services/container';
import type { SyncService, SyncStatusListener } from '../../services/sync/types';
import { makeTestDb } from '../../../test/fixtures';
import { MemoryRouter } from 'react-router-dom';
import BackupNotice from './BackupNotice';
import { hasOwnData } from '../../services/backup/ownData';

// Still the real check; spied on so a test can tell when it has finished.
vi.mock('../../services/backup/ownData', { spy: true });

const NOW = Date.parse('2026-12-19T12:00:00.000Z');
const DAY = 86_400_000;

beforeEach(() => {
  vi.mocked(hasOwnData).mockClear();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

function make(withSync = true) {
  const listeners = new Set<SyncStatusListener>();
  const sync: SyncService = {
    syncNow: vi.fn(),
    isSyncing: () => false,
    onStatus: (l) => { listeners.add(l); return () => listeners.delete(l); },
  };
  const s: AppServices = { ...createAppServices(makeTestDb(), () => NOW), sync: withSync ? sync : null };
  const emitOk = () => listeners.forEach((l) => l({ state: 'ok', at: new Date(NOW).toISOString() }));
  return { s, emitOk };
}

const renderNotice = (s: AppServices) => render(<ServicesProvider services={s}><BackupNotice /></ServicesProvider>);

// "Still loading" and "nothing to show" look the same on screen, so a test that expects no notice
// has to wait for the read that decides it, then let React render the result.
async function finished(read: unknown) {
  await waitFor(() => expect(read).toHaveResolved());
  await act(async () => {});
}

describe('BackupNotice', () => {
  it('shows how many days since the last backup', async () => {
    const { s } = make();
    await s.meta.set('last_synced_at', new Date(NOW - 9 * DAY).toISOString());
    renderNotice(s);
    expect(await screen.findByText('Not backed up for 9 days. Open the app at home with the PC on.')).toBeInTheDocument();
  });

  it('shows "not backed up yet" when never synced', async () => {
    const { s } = make();
    renderNotice(s);
    expect(await screen.findByText('Not backed up yet. Open the app at home with the PC on.')).toBeInTheDocument();
  });

  it('shows nothing when the last backup is recent', async () => {
    const { s } = make();
    await s.meta.set('last_synced_at', new Date(NOW - DAY).toISOString());
    const read = vi.spyOn(s.meta, 'get');
    const { container } = renderNotice(s);
    await finished(read);
    expect(container).toBeEmptyDOMElement();
  });

  it('hides after a successful sync', async () => {
    const { s, emitOk } = make();
    await s.meta.set('last_synced_at', new Date(NOW - 9 * DAY).toISOString());
    renderNotice(s);
    await screen.findByText(/Not backed up for 9 days/);
    await s.meta.set('last_synced_at', new Date(NOW).toISOString());
    act(() => emitOk());
    await waitFor(() => expect(screen.queryByText(/Not backed up/)).not.toBeInTheDocument());
  });

  it('shows nothing when sync is not configured', async () => {
    const { s } = make(false);
    const { container } = renderNotice(s);
    await new Promise((r) => setTimeout(r, 20));
    expect(container).toBeEmptyDOMElement();
  });
});

describe('BackupNotice phone-only', () => {
  const T = '2026-12-10T10:00:00.000Z';
  const phone = () => createAppServices(makeTestDb(), () => NOW, { phoneOnly: true });
  const renderPhone = (s: AppServices) =>
    render(<ServicesProvider services={s}><MemoryRouter><BackupNotice /></MemoryRouter></ServicesProvider>);
  const addData = (s: AppServices) =>
    s.db.daily_logs.put({ id: 'd1', date: '2026-12-10', sleep_minutes: 400, note: '', updated_at: T, deleted_at: null, _dirty: 0 } as never);

  it('phone-only: no notice before 7 days', async () => {
    const s = phone();
    await addData(s);
    await s.meta.set('last_backup_at', new Date(NOW - 6 * DAY).toISOString());
    const read = vi.spyOn(s.meta, 'get');
    renderPhone(s);
    await finished(read);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('8 days shows Last backup 8 days ago with a link to Settings', async () => {
    const s = phone();
    await addData(s);
    await s.meta.set('last_backup_at', new Date(NOW - 8 * DAY).toISOString());
    renderPhone(s);
    expect(await screen.findByRole('status')).toHaveTextContent('Last backup 8 days ago · Back up');
    expect(screen.getByRole('link', { name: 'Back up' })).toHaveAttribute('href', '/settings');
  });

  it('a fresh install, with only what the app adds itself, shows nothing', async () => {
    const s = phone();
    await s.habits.ensureWorkoutHabit();
    await s.habits.ensureActivityHabit();
    expect(await s.starters.seedIfNew()).toBeGreaterThan(0);
    renderPhone(s);
    await finished(hasOwnData);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('only deleted data shows nothing', async () => {
    const s = phone();
    await addData(s);
    await s.db.daily_logs.update('d1', { deleted_at: T });
    renderPhone(s);
    await finished(hasOwnData);
    expect(screen.queryByRole('status')).toBeNull();
  });

  const row = { updated_at: T, deleted_at: null, _dirty: 0 };
  it.each<[string, (s: AppServices) => Promise<unknown>]>([
    ['a routine', (s) => s.db.routines.put({ id: 'r1', name: 'Push', position: 0, ...row } as never)],
    ['an own exercise', (s) => s.db.exercises.put({ id: 'e1', name: 'Dips', kind: 'reps', ...row } as never)],
    ['an own habit', (s) => s.habits.create('Read')],
    ['an edited starter move', async (s) => {
      await s.starters.seedIfNew();
      const first = (await s.db.exercises.toArray())[0];
      await s.db.exercises.update(first.id, { notes: 'mine', updated_at: T });
    }],
  ])('%s alone is worth a backup', async (_what, add) => {
    const s = phone();
    await add(s);
    renderPhone(s);
    expect(await screen.findByRole('status')).toHaveTextContent('No backup yet · Back up');
  });

  it('no backup and no data shows nothing', async () => {
    renderPhone(phone());
    await finished(hasOwnData);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('no backup with data shows No backup yet', async () => {
    const s = phone();
    await addData(s);
    renderPhone(s);
    expect(await screen.findByRole('status')).toHaveTextContent('No backup yet · Back up');
    expect(screen.getByRole('link', { name: 'Back up' })).toHaveAttribute('href', '/settings');
  });
});
