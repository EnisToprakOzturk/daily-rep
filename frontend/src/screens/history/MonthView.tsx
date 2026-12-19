import { useState } from 'react';
import { useServices } from '../../services/container';
import { parseLocalDate } from '../../lib/dates';
import { useToday } from '../../hooks/useToday';
import { monthActivities, monthStats } from '../../services/history';
import { useHistoryData } from './useHistoryData';
import LoadState from './LoadState';
import { activityDetail, dayMonth, formatDuration, formatKmTotal, formatSleep } from './format';

const WEEKDAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

// month is 'YYYY-MM'.
export default function MonthView({ month }: { month: string }) {
  const services = useServices();
  const [y, m] = month.split('-').map(Number);
  const length = new Date(y, m, 0).getDate();
  const state = useHistoryData(`${month}-01`, `${month}-${String(length).padStart(2, '0')}`, false);
  const [habitId, setHabitId] = useState<string | null>(null);
  const today = useToday(services.clock);

  return (
    <LoadState state={state}>
      {({ habits, logs, daily }) => {
        // WHY: archived habits stay viewable for months where they still have activity.
        const choices = habits.filter((h) => !h.archived || logs.some((l) => l.habit_id === h.id && l.done && l.deleted_at === null));
        // WHY: a remembered choice may have been archived since; fall back instead of showing an empty select.
        const selected = choices.find((h) => h.id === habitId) ?? choices.find((h) => !h.archived) ?? choices[0];
        if (!selected) return <p className="muted">No habits yet</p>;

        const workoutHabitId = habits.find((h) => h.kind === 'workout')?.id ?? null;
        const stats = monthStats(month, selected.id, logs, workoutHabitId, daily, new Date(services.clock()));
        const acts = selected.kind === 'activity' ? monthActivities(month, selected.id, logs) : null;
        const totals = acts && [
          acts.totalDistanceM > 0 ? formatKmTotal(acts.totalDistanceM) : '',
          acts.totalMinutes > 0 ? formatDuration(acts.totalMinutes) : '',
        ].filter(Boolean).join(' · ');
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
                  const when = d === today ? ' today' : d > today ? ' future' : '';
                  return (
                    <i key={d} className={`cal-day${done ? ' done' : ''}${when}${done && selected.kind === 'bad' ? ' bad' : ''}`} aria-label={`${d} ${done ? 'done' : 'not done'}`}>
                      {Number(d.slice(8))}
                    </i>
                  );
                })}
              </div>
              <p className="cal-caption">{selected.name}: {stats.habitDays} / {stats.daysElapsed} days</p>
            </div>
            {acts && (
              <>
              <h2 className="history-title">Activities</h2>
              <div className="history-card history-list">
                {acts.entries.length === 0 && <p className="muted history-empty">No activities this month</p>}
                {acts.entries.map((l) => {
                  const detail = activityDetail(l);
                  return (
                    <div key={l.id} className="history-row-plain">
                      <span>{dayMonth(l.date)} · {l.note || selected.name}{detail ? ` · ${detail}` : ''}</span>
                    </div>
                  );
                })}
                {totals && <div className="history-row-plain"><b>Total {totals}</b></div>}
              </div>
              </>
            )}
            <h2 className="history-title">This month</h2>
            <div className="history-stats">
              <div className="history-stat"><b>{stats.workouts}</b><span>Workouts</span></div>
              <div className="history-stat"><b>{formatSleep(stats.avgSleepMinutes)}</b><span>Avg sleep</span></div>
            </div>
          </>
        );
      }}
    </LoadState>
  );
}
