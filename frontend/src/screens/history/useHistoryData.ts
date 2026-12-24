import { useEffect, useState } from 'react';
import { useServices } from '../../services/container';
import { localDayRangeToIso, toLocalDate } from '../../lib/dates';
import { logger } from '../../lib/logger';
import type { DailyLog, Habit, HabitLog, LocalDate, WorkoutSession } from '../../db/types';

export interface HistoryData {
  habits: Habit[];
  logs: HabitLog[];
  daily: DailyLog[];
  sessions: WorkoutSession[];
  // Deleted routines included, so past workouts keep their name.
  routineNames: Map<string, string>;
}

export type HistoryState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; data: HistoryData };

// Loads one visible period [from, to] (inclusive local dates). The result is keyed by the period so a
// slow response for a period the user already left can never overwrite the current one.
export function useHistoryData(from: LocalDate, to: LocalDate, withSessions: boolean): HistoryState {
  const services = useServices();
  const key = `${from}|${to}|${withSessions}`;
  const [result, setResult] = useState<{ key: string; state: HistoryState } | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { fromIso, toIso } = localDayRangeToIso(from, to);
        const [habits, logs, daily, sessions, routineNames] = await Promise.all([
          services.habits.list({ includeArchived: true }),
          services.habits.logsBetween(from, to),
          services.dailyLogs.between(from, to),
          withSessions ? services.sessions.list(fromIso, toIso) : Promise.resolve([]),
          withSessions ? services.routines.namesEver() : Promise.resolve(new Map<string, string>()),
        ]);
        // WHY: sessions.list has an inclusive upper bound, so a session starting exactly at the next
        // period's midnight comes back; the local-date check drops it.
        const inRange = sessions.filter((s) => {
          const d = toLocalDate(s.started_at);
          return d >= from && d <= to;
        });
        if (!cancelled) setResult({ key, state: { status: 'ready', data: { habits, logs, daily, sessions: inRange, routineNames } } });
      } catch (err) {
        logger.error('useHistoryData.load', err, { from, to });
        if (!cancelled) setResult({ key, state: { status: 'error' } });
      }
    })();
    return () => { cancelled = true; };
  }, [services, key, from, to, withSessions]);

  return result !== null && result.key === key ? result.state : { status: 'loading' };
}
