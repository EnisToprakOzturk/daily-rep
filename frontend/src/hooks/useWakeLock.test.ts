import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useWakeLock } from './useWakeLock';
import { logger } from '../lib/logger';

type Nav = { wakeLock?: unknown };
const nav = navigator as unknown as Nav;

afterEach(() => {
  delete nav.wakeLock;
  // WHY: the test overrides an own property on document; remove it so later tests see jsdom's real value.
  delete (document as unknown as Record<string, unknown>).visibilityState;
  vi.restoreAllMocks();
});

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('useWakeLock', () => {
  it('re-requests wake lock on visibilitychange', async () => {
    const release = vi.fn().mockResolvedValue(undefined);
    const request = vi.fn().mockResolvedValue({ release });
    nav.wakeLock = { request };
    renderHook(() => useWakeLock(true));
    await flush();
    expect(request).toHaveBeenCalledTimes(1);
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    await flush();
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('releases the sentinel when inactive', async () => {
    const release = vi.fn().mockResolvedValue(undefined);
    nav.wakeLock = { request: vi.fn().mockResolvedValue({ release }) };
    const { rerender } = renderHook(({ a }) => useWakeLock(a), { initialProps: { a: true } });
    await flush();
    rerender({ a: false });
    await flush();
    expect(release).toHaveBeenCalled();
  });

  it('reports unsupported without throwing and logs', () => {
    const spy = vi.spyOn(logger, 'debug').mockImplementation(() => {});
    const { result } = renderHook(() => useWakeLock(true));
    expect(result.current.supported).toBe(false);
    expect(spy).toHaveBeenCalled();
  });

  it('does not throw on unmount when release throws synchronously', async () => {
    nav.wakeLock = { request: vi.fn().mockResolvedValue({ release: () => { throw new Error('boom'); } }) };
    const { unmount } = renderHook(() => useWakeLock(true));
    await flush();
    expect(() => unmount()).not.toThrow();
  });

  it('does not throw on unmount when release returns undefined', async () => {
    nav.wakeLock = { request: vi.fn().mockResolvedValue({ release: () => undefined }) };
    const { unmount } = renderHook(() => useWakeLock(true));
    await flush();
    expect(() => unmount()).not.toThrow();
  });
});
