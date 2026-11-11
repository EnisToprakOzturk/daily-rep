export interface Rest {
  startedAt: number;
  durationMs: number;
}

export interface Hold {
  startedAt: number;
  countdownMs: number;
}

export type Clock = () => number;

export const systemClock: Clock = () => Date.now();

export type HoldPhase =
  | { phase: 'countdown'; secondsLeft: number }
  | { phase: 'holding'; elapsedMs: number };

const EXTEND_MS = 15000;

// WHY: all times are derived from wall-clock timestamps rather than tick counts, so a
// backgrounded/locked phone (where timers are throttled) still shows the correct remaining time.
export function restRemainingMs(r: Rest, now: number): number {
  return r.startedAt + r.durationMs - now;
}

// WHY: returns a new object so React state holding the rest stays immutable and change-detectable.
export function extendRest(r: Rest, ms: number = EXTEND_MS): Rest {
  return { ...r, durationMs: r.durationMs + ms };
}

export function holdPhase(h: Hold, now: number): HoldPhase {
  const elapsed = now - h.startedAt;
  if (elapsed >= h.countdownMs) {
    return { phase: 'holding', elapsedMs: elapsed - h.countdownMs };
  }
  // WHY: ceil keeps the displayed number at 3 for the whole first second and never shows 0;
  // the switch to 'holding' takes over at exactly countdownMs.
  return { phase: 'countdown', secondsLeft: Math.ceil((h.countdownMs - elapsed) / 1000) };
}
