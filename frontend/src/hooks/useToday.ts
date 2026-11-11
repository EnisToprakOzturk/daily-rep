import { useEffect, useState } from 'react';
import { todayLocal } from '../lib/dates';
import { systemClock, type Clock } from '../services/timer';
import type { LocalDate } from '../db/types';

// WHY: a PWA can stay open overnight; holding the date in state (refreshed on wake and at midnight)
// stops edits landing on yesterday and stops incidental re-renders from silently flipping the day.
export function useToday(clock: Clock = systemClock): LocalDate {
  const [today, setToday] = useState<LocalDate>(() => todayLocal(new Date(clock())));

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => setToday(todayLocal(new Date(clock())));
    const arm = () => {
      const now = new Date(clock());
      const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
      // +1s margin so the timer never fires just before the date flips.
      timer = setTimeout(() => { refresh(); arm(); }, Math.max(1000, nextMidnight - now.getTime() + 1000));
    };
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    arm();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', refresh);
    return () => {
      if (timer !== undefined) clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', refresh);
    };
  }, [clock]);

  return today;
}
