import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useStore } from 'zustand';
import { useServices } from '../../services/container';
import { logger } from '../../lib/logger';
import { EmptyRoutineError, MissingExerciseError } from '../../lib/errors';

// Failures the user can fix get a pointer to the fix (the routine list is right below on this screen);
// anything else is unexpected and gets a generic retry hint.
function startErrorText(err: unknown): string {
  if (err instanceof EmptyRoutineError) return 'This routine has no exercises — tap it below to add some';
  if (err instanceof MissingExerciseError) return 'This routine uses a deleted exercise — tap it below to fix it';
  return 'Could not start the workout. Try again.';
}

export function useStartWorkout() {
  const services = useServices();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  // WHY: subscribing keeps the buttons honest if a workout is already active (start would throw).
  const busy = useStore(services.session, (s) => s.mode !== 'idle');

  async function start(routineId: string | null) {
    setError(null);
    try {
      const st = services.session.getState();
      if (routineId) await st.startRoutine(routineId);
      else await st.startQuick();
      navigate('/session');
    } catch (err) {
      logger.error('useStartWorkout.start', err, { routineId });
      setError(startErrorText(err));
    }
  }

  return { busy, error, start };
}
