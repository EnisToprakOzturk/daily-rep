import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSyncFirst } from './syncFirst';

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

const RESULT = { pushed: 0, pulled: 0, photosUploaded: 0, photosDownloaded: 0 };

describe('syncFirst', () => {
  it('waits for the sync', async () => {
    let finish = () => {};
    const done = vi.fn();
    void createSyncFirst(() => new Promise((resolve) => { finish = () => resolve(RESULT); }), 3000)().then(done);
    await vi.advanceTimersByTimeAsync(1000);
    expect(done).not.toHaveBeenCalled();
    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toHaveBeenCalledWith(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('goes on when away from home, and after 3 seconds of a slow connection', async () => {
    expect(await createSyncFirst(() => Promise.reject(new Error('offline')), 3000)()).toBe(false);
    const done = vi.fn();
    void createSyncFirst(() => new Promise(() => {}), 3000)().then(done);
    await vi.advanceTimersByTimeAsync(2999);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toHaveBeenCalledWith(false);
  });
});
