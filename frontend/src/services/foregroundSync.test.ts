import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { backupAgeDays, startForegroundSync } from './foregroundSync';
import type { SyncService } from './sync/types';

const RESULT = { pushed: 0, pulled: 0, photosUploaded: 0, photosDownloaded: 0 };
const DAY = 86_400_000;

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

function setup(opts: { syncing?: boolean; fail?: boolean } = {}) {
  let now = 1_000_000;
  const syncNow = vi.fn(() => (opts.fail ? Promise.reject(new Error('offline')) : Promise.resolve(RESULT)));
  const sync: SyncService = { syncNow, isSyncing: () => !!opts.syncing, onStatus: () => () => {} };
  let visibility: DocumentVisibilityState = 'hidden';
  const doc = Object.assign(new EventTarget(), {}) as unknown as Document;
  Object.defineProperty(doc, 'visibilityState', { get: () => visibility });
  const stop = startForegroundSync({ sync, clock: () => now, doc });
  const show = () => {
    visibility = 'visible';
    doc.dispatchEvent(new Event('visibilitychange'));
  };
  const hide = () => {
    visibility = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
  };
  return { syncNow, show, hide, stop, advance: (ms: number) => { now += ms; } };
}

describe('startForegroundSync', () => {
  it('syncs when the app becomes visible', () => {
    const t = setup();
    t.show();
    expect(t.syncNow).toHaveBeenCalledTimes(1);
  });

  it('does not sync when the app is hidden', () => {
    const t = setup();
    t.hide();
    expect(t.syncNow).not.toHaveBeenCalled();
  });

  it('does not sync again within 5 minutes', () => {
    const t = setup();
    t.show();
    t.advance(299_999);
    t.show();
    expect(t.syncNow).toHaveBeenCalledTimes(1);
  });

  it('syncs again after 5 minutes', () => {
    const t = setup();
    t.show();
    t.advance(300_000);
    t.show();
    expect(t.syncNow).toHaveBeenCalledTimes(2);
  });

  it('skips while a sync is running', () => {
    const t = setup({ syncing: true });
    t.show();
    expect(t.syncNow).not.toHaveBeenCalled();
  });

  it('logs and swallows sync errors', async () => {
    const t = setup({ fail: true });
    t.show();
    await vi.waitFor(() => expect(console.error).toHaveBeenCalledWith(expect.stringContaining('foregroundSync'), ));
  });

  it('unsubscribe stops listening', () => {
    const t = setup();
    t.stop();
    t.show();
    expect(t.syncNow).not.toHaveBeenCalled();
  });
});

describe('backupAgeDays', () => {
  const now = Date.parse('2026-12-19T12:00:00.000Z');
  it('is null at 7 days', () => {
    expect(backupAgeDays(new Date(now - 7 * DAY).toISOString(), now)).toBeNull();
  });
  it('counts whole days past 7', () => {
    expect(backupAgeDays(new Date(now - 9 * DAY - 3_600_000).toISOString(), now)).toBe(9);
  });
  it('is Infinity when never synced', () => {
    expect(backupAgeDays(null, now)).toBe(Infinity);
  });
});
