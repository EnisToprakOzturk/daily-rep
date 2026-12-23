import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SyncService, SyncState, SyncStatusListener } from '../sync/types';
import { seedAfterSync } from './seedAfterSync';
import type { StarterService } from './starterService';

const RESULT = { pushed: 0, pulled: 0, photosUploaded: 0, photosDownloaded: 0 };
let logged: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  logged = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

// Behaves like the real service: 'ok' is reported while the sync still runs, and syncNow() then joins that run.
function setup(seedIfNew: () => Promise<number>) {
  const listeners = new Set<SyncStatusListener>();
  let running: Promise<typeof RESULT> | null = null;
  let finish = () => {};
  const started = vi.fn();
  const sync: SyncService = {
    isSyncing: () => running !== null,
    onStatus: (l) => { listeners.add(l); return () => listeners.delete(l); },
    syncNow: () => {
      if (running) return running;
      started();
      running = new Promise<typeof RESULT>((resolve) => { finish = () => resolve(RESULT); }).finally(() => { running = null; });
      return running;
    },
  };
  const seed = vi.fn(seedIfNew);
  const stop = seedAfterSync({ sync, starters: { seedIfNew: seed } as unknown as StarterService });
  const report = (state: SyncState) => listeners.forEach((l) => l({ state, at: '2026-12-25T10:00:00.000Z' }));
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  return { sync, seed, started, report, stop, settle, finish: () => finish() };
}

describe('seedAfterSync', () => {
  it('seeds after the first ok sync, then syncs again once that one has finished', async () => {
    const t = setup(() => Promise.resolve(38));
    void t.sync.syncNow();
    t.report('ok');
    await t.settle();
    expect(t.seed).toHaveBeenCalledTimes(1);
    expect(t.started).toHaveBeenCalledTimes(1);
    t.finish();
    await t.settle();
    expect(t.started).toHaveBeenCalledTimes(2);
  });

  it('does not sync again when nothing was added', async () => {
    const t = setup(() => Promise.resolve(0));
    void t.sync.syncNow();
    t.report('ok');
    t.finish();
    await t.settle();
    expect(t.seed).toHaveBeenCalledTimes(1);
    expect(t.started).toHaveBeenCalledTimes(1);
  });

  it('an offline or error status seeds nothing', async () => {
    const t = setup(() => Promise.resolve(38));
    (['syncing', 'offline', 'error'] as const).forEach(t.report);
    await t.settle();
    expect(t.seed).not.toHaveBeenCalled();
  });

  it('a failed seed is logged, does not throw, and is tried again after the next sync', async () => {
    const t = setup(() => Promise.reject(new Error('disk full')));
    t.report('ok');
    await t.settle();
    expect(String(logged.mock.calls[0][0])).toContain('disk full');
    t.report('ok');
    await t.settle();
    expect(t.seed).toHaveBeenCalledTimes(2);
  });
});
