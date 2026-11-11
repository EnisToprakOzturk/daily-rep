import { useEffect } from 'react';
import { logger } from '../lib/logger';

interface WakeLockSentinelLike { release(): Promise<void> }
interface WakeLockLike { request(type: 'screen'): Promise<WakeLockSentinelLike> }

// WHY: release() may be absent, throw synchronously or return a non-promise on odd WebKit builds;
// the hook must never throw, so every release goes through here.
function releaseSafely(s: WakeLockSentinelLike): void {
  try {
    void Promise.resolve(s.release()).catch((err) =>
      logger.debug('useWakeLock', 'release failed', { err: String(err) }),
    );
  } catch (err) {
    logger.debug('useWakeLock', 'release threw', { err: String(err) });
  }
}

function getWakeLock(): WakeLockLike | null {
  const wl = (navigator as unknown as { wakeLock?: WakeLockLike }).wakeLock;
  return wl ?? null;
}

export function useWakeLock(active: boolean): { supported: boolean } {
  const supported = getWakeLock() !== null;

  useEffect(() => {
    const wl = getWakeLock();
    if (!wl) {
      logger.debug('useWakeLock', 'Screen Wake Lock API unsupported');
      return;
    }
    if (!active) return;

    let cancelled = false;
    let sentinel: WakeLockSentinelLike | null = null;

    const acquire = async (): Promise<void> => {
      try {
        const s = await wl.request('screen');
        if (cancelled) {
          releaseSafely(s);
          return;
        }
        sentinel = s;
      } catch (err) {
        logger.debug('useWakeLock', 'wake lock request failed', { err: String(err) });
      }
    };

    // WHY: iOS drops the lock whenever the page is backgrounded, so it must be re-acquired on return.
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') void acquire();
    };

    void acquire();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      const s = sentinel;
      sentinel = null;
      if (s) releaseSafely(s);
    };
  }, [active]);

  return { supported };
}
