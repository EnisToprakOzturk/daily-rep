import { useCallback, useRef, useState } from 'react';
import { ValidationError } from '../../lib/errors';
import { logger } from '../../lib/logger';

export interface SessionAction {
  pending: boolean;
  error: string | null;
  run(name: string, fn: () => unknown): Promise<boolean>;
}

// Every store call from the session UI goes through here so a store error can never crash the
// screen mid-workout. The store throws ValidationError for wrong-mode / while-busy calls, which
// from a sweaty double-tap is expected noise, so it is logged at debug and otherwise ignored.
export function useSessionAction(where: string): SessionAction {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The disabled attribute only lands on the next render; the ref closes the gap for two taps
  // inside the same frame.
  const inFlight = useRef(false);

  const run = useCallback(async (name: string, fn: () => unknown): Promise<boolean> => {
    if (inFlight.current) {
      logger.debug(where, `${name} ignored: another action is still running`);
      return false;
    }
    inFlight.current = true;
    setPending(true);
    setError(null);
    try {
      await fn();
      return true;
    } catch (err) {
      if (err instanceof ValidationError) {
        logger.debug(where, `${name} ignored`, { reason: err.message });
        return false;
      }
      logger.error(`${where}.${name}`, err);
      setError(err instanceof Error && err.message ? err.message : 'Something went wrong. Try again.');
      return false;
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }, [where]);

  return { pending, error, run };
}
