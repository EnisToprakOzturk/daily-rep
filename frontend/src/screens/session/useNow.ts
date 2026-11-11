import { useEffect, useState } from 'react';
import type { Clock } from '../../services/timer';

const TICK_MS = 250;

// Re-renders every 250ms while active and returns the clock's current time. The time is read
// fresh on every render (not held in state) so a view that just became active never paints a
// stale "now" for a frame, and a phone woken from the lock screen jumps straight to the truth.
export function useNow(clock: Clock, active: boolean): number {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setTick((t) => t + 1), TICK_MS);
    return () => clearInterval(id);
  }, [active]);
  return clock();
}
