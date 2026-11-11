import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import SyncToast from './SyncToast';
import type { SyncService, SyncStatus, SyncStatusListener } from '../services/sync/types';

function fakeSync() {
  const listeners = new Set<SyncStatusListener>();
  const sync: SyncService = {
    syncNow: vi.fn(),
    isSyncing: () => false,
    onStatus: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
  const emit = (s: SyncStatus) => act(() => listeners.forEach((l) => l(s)));
  return { sync, emit, listeners };
}

const AT = '2026-11-11T19:00:00.000Z';

afterEach(() => vi.useRealTimers());

describe('SyncToast', () => {
  it('shows "Synced ✓" on ok and hides it after ~3 s', () => {
    vi.useFakeTimers();
    const { sync, emit } = fakeSync();
    render(<SyncToast sync={sync} />);
    emit({ state: 'ok', at: AT, pushed: 1, pulled: 0 });
    expect(screen.getByRole('status')).toHaveTextContent('Synced ✓');
    act(() => vi.advanceTimersByTime(3100));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('shows the offline message', () => {
    const { sync, emit } = fakeSync();
    render(<SyncToast sync={sync} />);
    emit({ state: 'offline', at: AT, message: 'Server unreachable' });
    expect(screen.getByRole('status')).toHaveTextContent('Offline, will sync later');
  });

  it('shows the error message', () => {
    const { sync, emit } = fakeSync();
    render(<SyncToast sync={sync} />);
    emit({ state: 'error', at: AT, message: 'db down' });
    expect(screen.getByRole('status')).toHaveTextContent('Sync failed: db down');
  });

  it('shows nothing while syncing, and nothing without a sync service', () => {
    const { sync, emit } = fakeSync();
    const { unmount } = render(<SyncToast sync={sync} />);
    emit({ state: 'syncing', at: AT });
    expect(screen.queryByRole('status')).toBeNull();
    unmount();
    render(<SyncToast sync={null} />);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('unsubscribes on unmount', () => {
    const { sync, listeners } = fakeSync();
    const { unmount } = render(<SyncToast sync={sync} />);
    expect(listeners.size).toBe(1);
    unmount();
    expect(listeners.size).toBe(0);
  });
});
