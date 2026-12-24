import { useCallback, useEffect, useRef, useState } from 'react';
import { useServices } from '../../services/container';
import { useLongPress } from '../../hooks/useLongPress';
import { logger } from '../../lib/logger';
import { moved, reordered } from '../../lib/reorder';
import { ReorderRows, ReorderToggle } from '../../components/Reorder';
import type { Habit, HabitLog, LocalDate } from '../../db/types';
import type { Settings } from '../../db/repos/metaRepo';
import ActivityEditor from './ActivityEditor';
import { lastSeenText } from '../../lib/dates';
import { cleanDays, dailyStreak, DEFAULT_WEEKLY_GOAL, weeklyGoalOf, workoutStreak } from '../../services/streaks';
import WeekGrid, { weekDays } from './WeekGrid';
import Tally from './Tally';

interface Props { date: LocalDate; today: LocalDate }

// last: per bad habit, the most recent day it happened on or before `date`.
// past: per habit, the done days BEFORE `date`; the shown day's tick is merged in at render so streaks follow taps instantly.
// after: done days later in the same week (only when looking back), for the week grid; never counted in streaks.
interface DayState { date: LocalDate; done: Record<string, boolean>; logs: Record<string, HabitLog>; last: Record<string, LocalDate | null>; past: Record<string, Set<LocalDate>>; after: Record<string, Set<LocalDate>> }

export default function HabitChecklist({ date, today }: Props) {
  const { habits, activity, meta } = useServices();
  const [goal, setGoal] = useState(DEFAULT_WEEKLY_GOAL);
  const [list, setList] = useState<Habit[]>([]);
  // WHY: ticks are keyed by date so yesterday's state is never shown (or reused) for a new day.
  const [day, setDay] = useState<DayState>({ date, done: {}, logs: {}, last: {}, past: {}, after: {} });
  const fresh = day.date === date;
  const done = fresh ? day.done : {};
  const logs = fresh ? day.logs : {};
  const last = fresh ? day.last : {};
  const past = fresh ? day.past : {};
  const after = fresh ? day.after : {};
  const latest = useRef(0);
  const [reordering, setReordering] = useState(false);
  const [orderError, setOrderError] = useState(false);
  // True until loaded, so the hint never flashes for someone who already knows.
  const [knowsHold, setKnowsHold] = useState(true);
  const good = list.filter((h) => h.kind !== 'bad');
  const bad = list.filter((h) => h.kind === 'bad');
  const canReorder = good.length > 1 || bad.length > 1;
  const hold = useLongPress(() => { if (canReorder) reorder(true); });

  const load = useCallback(async () => {
    const token = ++latest.current;
    try {
      // All history up to the shown day: streaks need it, and years of daily ticks are only a few thousand rows.
      const sunday = weekDays(date)[6];
      const [hs, all, settings] = await Promise.all([
        habits.list({ includeArchived: false }), habits.logsBetween('2000-01-01', sunday), meta.get<Partial<Settings>>('settings', {}),
      ]);
      const rows = all.filter((l) => l.date === date);
      const pastDone: Record<string, Set<LocalDate>> = {};
      const afterDone: Record<string, Set<LocalDate>> = {};
      for (const l of all) {
        if (!l.done || l.date === date) continue;
        (l.date < date ? (pastDone[l.habit_id] ??= new Set()) : (afterDone[l.habit_id] ??= new Set())).add(l.date);
      }
      const bad = hs.filter((h) => h.kind === 'bad');
      const lastDays = await Promise.all(bad.map((h) => habits.lastDoneOnOrBefore(h.id, date)));
      // Ignore responses from a superseded load (e.g. the previous date's).
      if (token !== latest.current) return;
      setGoal(weeklyGoalOf(settings));
      setList(hs);
      setDay({
        date,
        done: Object.fromEntries(rows.map((l) => [l.habit_id, l.done])),
        logs: Object.fromEntries(rows.map((l) => [l.habit_id, l])),
        last: Object.fromEntries(bad.map((h, i) => [h.id, lastDays[i]])),
        past: pastDone,
        after: afterDone,
      });
    } catch (err) {
      logger.error('HabitChecklist.load', err, { date });
    }
  }, [habits, meta, date]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    let stale = false;
    meta.get('habit_reorder_known', false)
      .then((known) => { if (!stale) setKnowsHold(known); })
      .catch((err: unknown) => logger.error('HabitChecklist.loadHint', err));
    return () => { stale = true; };
  }, [meta]);

  function reorder(on: boolean) {
    setReordering(on);
    if (!on) setOrderError(false);
    if (!on || knowsHold) return;
    setKnowsHold(true);
    meta.set('habit_reorder_known', true).catch((err: unknown) => logger.error('HabitChecklist.saveHint', err));
  }

  // Good and bad habits are separate lists on screen, so each one is reordered on its own.
  async function move(group: Habit[], index: number, direction: -1 | 1) {
    const ids = moved(group.map((h) => h.id), index, direction);
    const token = ++latest.current;
    setList(reordered(list, ids));
    try {
      await habits.reorder(ids);
      setOrderError(false);
    } catch (err) {
      logger.error('HabitChecklist.move', err, { index, direction });
      setOrderError(true);
    }
    // Quick taps: only the last one reloads, or the list would jump back in between.
    if (token === latest.current) await load();
  }

  async function toggle(habit: Habit, next: boolean) {
    // WHY: optimistic update keeps the tap instant; reload on failure restores the true state.
    setDay((s) => (s.date === date ? { ...s, done: { ...s.done, [habit.id]: next } } : { date, done: { [habit.id]: next }, logs: {}, last: {}, past: {}, after: {} }));
    try {
      if (habit.kind === 'activity') {
        // The service also changes the Workout tick; reload to show it and to hand the editor its log.
        await (next ? activity.tick(date) : activity.untick(date));
        await load();
      } else {
        await habits.setDone(habit.id, date, next);
        // "last: …" depends on this tick.
        if (habit.kind === 'bad') await load();
      }
    } catch (err) {
      logger.error('HabitChecklist.toggle', err, { habitId: habit.id, date, next });
      void load();
    }
  }

  const doneDays = (id: string): Set<LocalDate> => {
    const days = new Set(past[id]);
    if (done[id]) days.add(date);
    return days;
  };
  const streakText = (h: Habit, days: Set<LocalDate>): string | null => {
    if (h.kind === 'workout') {
      const { weeks } = workoutStreak(days, date, goal);
      return weeks >= 2 ? `${weeks} weeks in a row` : null;
    }
    const n = dailyStreak(days, date);
    return n >= 2 ? `${n} days in a row` : null;
  };
  // A clean run of 2+ days says the same as "last: N days ago", but as something to keep going.
  const badText = (h: Habit, lastDay: LocalDate | null): string => {
    const clean = cleanDays(doneDays(h.id), date);
    if (clean !== null && clean >= 2) return `${clean} days clean`;
    return h.id in last ? `last: ${lastSeenText(lastDay, date)}` : '';
  };

  if (list.length === 0) return null;
  const toggleOrder = (canReorder || reordering) && <ReorderToggle what="habits" on={reordering} onChange={reorder} />;
  const weekRows = list.map((h) => ({
    id: h.id, name: h.name, bad: h.kind === 'bad',
    days: new Set([...doneDays(h.id), ...(after[h.id] ?? [])]),
  }));

  return (
    <>
      {good.length > 0 && (
        <section className="habit-list">
          <div className="reorder-head"><h2>Habits</h2>{toggleOrder}</div>
          {reordering && <ReorderRows rows={good} rowClass="habit-order" onMove={(i, d) => void move(good, i, d)} />}
          {!reordering && good.map((h) => {
            const auto = h.kind === 'workout';
            const log = logs[h.id];
            const days = doneDays(h.id);
            return (
              <div key={h.id} className="habit-item">
                {/* Streak and tally sit outside the label so the checkbox's name stays just the habit's name. */}
                <div className="habit-line holdable" {...hold}>
                  <label className="habit-row">
                    <input type="checkbox" checked={done[h.id] ?? false} disabled={auto}
                      onChange={(e) => void toggle(h, e.target.checked)} />
                    <span className="habit-name">{h.name}</span>
                  </label>
                  {auto && fresh && (
                    <span className="habit-goal">
                      <Tally count={workoutStreak(days, date, goal).thisWeek} goal={goal} />
                      <span className="habit-count">{workoutStreak(days, date, goal).thisWeek}<span className="of">/{goal}</span></span>
                    </span>
                  )}
                </div>
                {(auto || fresh) && (
                  <p className="habit-sub">
                    {auto ? 'Ticks itself after a workout' : ''}
                    <Streak text={fresh ? streakText(h, days) : null} lead={auto} />
                  </p>
                )}
                {h.kind === 'activity' && done[h.id] && log?.done && <ActivityEditor key={date} date={date} log={log} />}
              </div>
            );
          })}
        </section>
      )}
      {bad.length > 0 && (
        // Ticked means "it happened": a slip log, kept apart from (and never counted with) good habits.
        <section className="habit-list">
          <div className="reorder-head"><h2>Bad habits</h2>{good.length === 0 && toggleOrder}</div>
          {reordering && <ReorderRows rows={bad} rowClass="habit-order bad" onMove={(i, d) => void move(bad, i, d)} />}
          {!reordering && bad.map((h) => (
            // The "last" line sits outside the label so the checkbox's name is just the habit's name.
            <div key={h.id} className="habit-item">
              <div className="habit-line holdable" {...hold}>
                <label className="habit-row bad">
                  <input type="checkbox" checked={done[h.id] ?? false} onChange={(e) => void toggle(h, e.target.checked)} />
                  <span className="habit-name">{h.name}</span>
                </label>
                <span className="muted habit-last">{fresh ? badText(h, last[h.id] ?? null) : ''}</span>
              </div>
            </div>
          ))}
        </section>
      )}
      {orderError && <p className="form-error" role="alert">Could not save the new order</p>}
      {canReorder && !knowsHold && !reordering && <p className="reorder-hint">Hold a habit to change the order.</p>}
      {fresh && <WeekGrid rows={weekRows} date={date} today={today} />}
    </>
  );
}

// lead: a separator before it when it follows the "Ticks itself" line.
function Streak({ text, lead }: { text: string | null; lead: boolean }) {
  return text ? <span className="habit-streak">{lead ? ', ' : ''}{text}</span> : null;
}
