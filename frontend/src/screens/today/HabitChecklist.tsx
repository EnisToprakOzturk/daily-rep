import { useCallback, useEffect, useRef, useState } from 'react';
import { useServices } from '../../services/container';
import { logger } from '../../lib/logger';
import type { Habit, LocalDate } from '../../db/types';

interface Props { date: LocalDate }

export default function HabitChecklist({ date }: Props) {
  const { habits } = useServices();
  const [list, setList] = useState<Habit[]>([]);
  // WHY: ticks are keyed by date so yesterday's state is never shown (or reused) for a new day.
  const [doneState, setDoneState] = useState<{ date: LocalDate; map: Record<string, boolean> }>({ date, map: {} });
  const done = doneState.date === date ? doneState.map : {};
  const latest = useRef(0);

  const load = useCallback(async () => {
    const token = ++latest.current;
    try {
      const [hs, logs] = await Promise.all([habits.list({ includeArchived: false }), habits.logsBetween(date, date)]);
      // Ignore responses from a superseded load (e.g. the previous date's).
      if (token !== latest.current) return;
      setList(hs);
      setDoneState({ date, map: Object.fromEntries(logs.map((l) => [l.habit_id, l.done])) });
    } catch (err) {
      logger.error('HabitChecklist.load', err, { date });
    }
  }, [habits, date]);

  useEffect(() => { void load(); }, [load]);

  async function toggle(habitId: string, next: boolean) {
    // WHY: optimistic update keeps the tap instant; reload on failure restores the true state.
    setDoneState((s) => ({ date, map: { ...(s.date === date ? s.map : {}), [habitId]: next } }));
    try {
      await habits.setDone(habitId, date, next);
    } catch (err) {
      logger.error('HabitChecklist.toggle', err, { habitId, date, next });
      void load();
    }
  }

  if (list.length === 0) return null;

  return (
    <section className="today-card">
      <h2>Habits</h2>
      {list.map((h) => {
        const auto = h.kind === 'workout';
        return (
          <label key={h.id} className="habit-row">
            <input type="checkbox" checked={done[h.id] ?? false} disabled={auto}
              onChange={(e) => void toggle(h.id, e.target.checked)} />
            <span>{h.name}</span>
            {auto && <span className="muted">(auto)</span>}
          </label>
        );
      })}
    </section>
  );
}
