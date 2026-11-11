import { useState } from 'react';
import { useServices } from '../../services/container';
import { parseLocalDate } from '../../lib/dates';
import { monthStats } from '../../services/history';
import { useHistoryData } from './useHistoryData';
import LoadState from './LoadState';
import { formatSleep } from './format';

const WEEKDAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

// month is 'YYYY-MM'.
export default function MonthView({ month }: { month: string }) {
  const services = useServices();
  const [y, m] = month.split('-').map(Number);
  const length = new Date(y, m, 0).getDate();
  const state = useHistoryData(`${month}-01`, `${month}-${String(length).padStart(2, '0')}`, true);
  const [habitId, setHabitId] = useState<string | null>(null);

  return (
    <LoadState state={state}>
      {({ habits, logs, daily, sessions }) => {
        // WHY: archived habits stay viewable for months where they still have activity.
        const choices = habits.filter((h) => !h.archived || logs.some((l) => l.habit_id === h.id && l.done && l.deleted_at === null));
        // WHY: a remembered choice may have been archived since; fall back instead of showing an empty select.
        const selected = choices.find((h) => h.id === habitId) ?? choices.find((h) => !h.archived) ?? choices[0];
        if (!selected) return <p className="muted">No habits yet</p>;

        const stats = monthStats(month, selected.id, logs, sessions, daily, new Date(services.clock()));
        const lead = (parseLocalDate(`${month}-01`).getDay() + 6) % 7;
        const days = Array.from({ length }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
        return (
          <>
            <div className="history-card">
              <div className="history-row-plain">
                <label className="muted" htmlFor="history-habit">Habit</label>
                <select id="history-habit" value={selected.id} onChange={(e) => setHabitId(e.target.value)}>
                  {choices.map((h) => <option key={h.id} value={h.id}>{h.archived ? `${h.name} (archived)` : h.name}</option>)}
                </select>
              </div>
              <div className="cal">
                {WEEKDAY_LETTERS.map((l, i) => <span key={i} className="muted cal-head">{l}</span>)}
                {Array.from({ length: lead }, (_, i) => <i key={`b${i}`} className="cal-blank" />)}
                {days.map((d) => {
                  const done = stats.doneDates.has(d);
                  return (
                    <i key={d} className={done ? 'cal-day done' : 'cal-day'} aria-label={`${d} ${done ? 'done' : 'not done'}`}>
                      {Number(d.slice(8))}
                    </i>
                  );
                })}
              </div>
            </div>
            <div className="history-card">
              <h2 className="history-card-title">This month</h2>
              <div className="history-row-plain"><span>Workouts</span><b>{stats.workouts}</b></div>
              <div className="history-row-plain"><span>{selected.name}: {stats.habitDays} / {stats.daysElapsed} days</span></div>
              <div className="history-row-plain"><span>Avg sleep</span><b>{formatSleep(stats.avgSleepMinutes)}</b></div>
            </div>
          </>
        );
      }}
    </LoadState>
  );
}
