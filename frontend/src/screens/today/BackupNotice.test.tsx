import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { ServicesProvider, createAppServices, type AppServices } from '../../services/container';
import type { SyncService, SyncStatusListener } from '../../services/sync/types';
import { makeTestDb } from '../../../test/fixtures';
import { MemoryRouter } from 'react-router-dom';
import BackupNotice from './BackupNotice';

const NOW = Date.parse('2026-12-19T12:00:00.000Z');
const DAY = 86_400_000;

beforeEach(() => {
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
    const { container } = renderNotice(s);
    await new Promise((r) => setTimeout(r, 20));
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
  const settle = () => new Promise((r) => setTimeout(r, 30));

  it('phone-only: no notice before 7 days', async () => {
    const s = phone();
    await addData(s);
    await s.meta.set('last_backup_at', new Date(NOW - 6 * DAY).toISOString());
    renderPhone(s);
    await settle();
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

  it('no backup and no data shows nothing', async () => {
    renderPhone(phone());
    await settle();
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
