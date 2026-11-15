import { useEffect, useRef } from 'react';
import { useServices } from '../../services/container';

const BEEP_FROM = 3;

// Beeps once as the countdown reaches 3, 2 and 1. The view re-renders four times a second, so the
// last beeped value is remembered to never beep twice for the same second.
export function useCountdownBeeps(secondsLeft: number | null, active: boolean): void {
  const { beeper } = useServices();
  const last = useRef<number | null>(null);

  useEffect(() => {
    if (secondsLeft === null || secondsLeft > BEEP_FROM) {
      last.current = null;
      return;
    }
    if (!active || secondsLeft < 1 || last.current === secondsLeft) return;
    last.current = secondsLeft;
    beeper.beep();
  }, [secondsLeft, active, beeper]);
}
