import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderHook } from '@testing-library/react';
import { useWakeLock } from './useWakeLock';
import { logger } from '../lib/logger';

type Nav = { wakeLock?: unknown };
const nav = navigator as unknown as Nav;

const originalVisibility = Object.getOwnPropertyDescriptor(Document.prototype, 'visibilityState');

afterEach(() => {
  // WHY: unmount before restoreAllMocks, which would otherwise strip the mocked release() the hook calls on cleanup.
  cleanup();
  delete nav.wakeLock;
  // WHY: the test overrides an own property on document; remove it so later tests see jsdom's real value.
  delete (document as unknown as Record<string, unknown>).visibilityState;
  if (originalVisibility) Object.defineProperty(Document.prototype, 'visibilityState', originalVisibility);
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
});
