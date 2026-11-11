import { addDays, toLocalDate } from '../../lib/dates';
import { sessionsByDate, weekGrid } from '../../services/history';
import type { LocalDate, WorkoutSession } from '../../db/types';
import { useHistoryData } from './useHistoryData';
import LoadState from './LoadState';
import { durationMinutes, formatSleepShort, weekdayShort } from './format';

interface Props {
  weekStart: LocalDate;
  onOpenSession: (session: WorkoutSession, routineName: string) => void;
}

export default function WeekView({ weekStart, onOpenSession }: Props) {
  const dates = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const state = useHistoryData(weekStart, dates[6], true);

  return (
    <LoadState state={state}>
      {({ habits, logs, daily, sessions, routines }) => {
        const grid = weekGrid(weekStart, habits, logs, daily);
        const names = new Map(routines.map((r) => [r.id, r.name]));
        const nameOf = (s: WorkoutSession) => (s.routine_id === null ? 'Quick workout' : names.get(s.routine_id) ?? 'Workout');
        const list = [...sessionsByDate(sessions).values()].flat();
        return (
          <>
            <div className="history-card">
              <div role="grid" aria-label="Habits this week" className="week-grid">
                <div role="row" className="week-row">
                  <span role="columnheader" className="week-name" />
                  {dates.map((d) => <span key={d} role="columnheader" className="muted week-day">{weekdayShort(d).slice(0, 1)}</span>)}
                </div>
                {grid.habitRows.map(({ habit, days }) => (
                  <div role="row" className="week-row" key={habit.id}>
                    <span role="rowheader" className="week-name">{habit.name}</span>
                    {days.map((done, i) => (
                      <span
                        key={dates[i]}
                        role="gridcell"
                        className={done ? 'week-cell done' : 'week-cell'}
                        aria-label={`${habit.name} ${dates[i]} ${done ? 'done' : 'not done'}`}
                      />
                    ))}
                  </div>
                ))}
                <div role="row" className="week-row">
                  <span role="rowheader" className="week-name muted">Sleep</span>
                  {grid.sleepMinutes.map((m, i) => (
                    <span key={dates[i]} role="gridcell" className="week-sleep">{formatSleepShort(m)}</span>
                  ))}
                </div>
              </div>
            </div>
            <div className="history-card">
              <h2 className="history-card-title">Workouts this week</h2>
              {list.length === 0 && <p className="muted">No workouts this week</p>}
              {list.map((s) => {
                const mins = durationMinutes(s.started_at, s.ended_at);
                return (
                  <button key={s.id} type="button" data-testid="session-row" className="history-row" onClick={() => onOpenSession(s, nameOf(s))}>
                    <b>{nameOf(s)}</b>
                    <span className="muted">{weekdayShort(toLocalDate(s.started_at))}{mins === null ? '' : ` · ${mins} min`}</span>
                  </button>
                );
              })}
            </div>
          </>
        );
      }}
    </LoadState>
  );
}
