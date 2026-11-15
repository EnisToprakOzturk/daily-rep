import { addDays, toLocalDate } from '../../lib/dates';
import { weekFeed, weekGrid } from '../../services/history';
import type { LocalDate, WorkoutSession } from '../../db/types';
import { useHistoryData } from './useHistoryData';
import LoadState from './LoadState';
import { activityDetail, durationMinutes, formatSleepShort, weekdayShort } from './format';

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
        const activityIds = new Set(habits.filter((h) => h.kind === 'activity').map((h) => h.id));
        const habitName = new Map(habits.map((h) => [h.id, h.name]));
        const feed = weekFeed(sessions, logs, activityIds);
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
                        className={`week-cell${done ? ' done' : ''}${done && habit.kind === 'bad' ? ' bad' : ''}`}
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
              {feed.length === 0 && <p className="muted">No workouts this week</p>}
              {feed.map((item) => {
                if (item.type === 'activity') {
                  const detail = activityDetail(item.log);
                  return (
                    <div key={item.log.id} data-testid="activity-row" className="history-row">
                      <b>{item.log.note || habitName.get(item.log.habit_id)}</b>
                      <span className="muted">{weekdayShort(item.date)}{detail ? ` · ${detail}` : ''}</span>
                    </div>
                  );
                }
                const s = item.session;
                const mins = durationMinutes(s.started_at, s.ended_at, s.paused_seconds ?? 0);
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
