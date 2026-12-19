import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { ServicesProvider, createAppServices, type AppServices } from '../../services/container';
import type { SyncService, SyncStatusListener } from '../../services/sync/types';
import { makeTestDb } from '../../../test/fixtures';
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
