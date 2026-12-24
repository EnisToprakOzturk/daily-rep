import { useEffect, useRef } from 'react';
import { useServices } from '../../services/container';

const BEEP_FROM = 3;
// Enough time to repair stalled audio before the first beep.
const PREPARE_FROM = 8;

// Checks the sound once as a countdown (or a hold's target) comes close. Rests and holds follow each other
// without a tap, so this is often the only chance to notice that the iPhone went silent.
export function usePrepareSound(secondsLeft: number | null, active: boolean): void {
  const { beeper } = useServices();
  const prepared = useRef(false);
  const near = secondsLeft !== null && secondsLeft <= PREPARE_FROM;

  useEffect(() => {
    if (!near) {
      prepared.current = false;
      return;
    }
    if (!active || prepared.current) return;
    prepared.current = true;
    beeper.prepare();
  }, [near, active, beeper]);
}

// Beeps once as the countdown reaches 3, 2 and 1. The view re-renders four times a second, so the
// last beeped value is remembered to never beep twice for the same second.
export function useCountdownBeeps(secondsLeft: number | null, active: boolean): void {
  const { beeper } = useServices();
  const last = useRef<number | null>(null);
  usePrepareSound(secondsLeft, active);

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
