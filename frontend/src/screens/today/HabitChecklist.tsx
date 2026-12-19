import { useCallback, useEffect, useRef, useState } from 'react';
import { useServices } from '../../services/container';
import { logger } from '../../lib/logger';
import type { Habit, HabitLog, LocalDate } from '../../db/types';
import ActivityEditor from './ActivityEditor';
import { lastSeenText } from '../../lib/dates';
import { cleanDays, dailyStreak, workoutStreak, WORKOUT_WEEKLY_GOAL } from '../../services/streaks';

interface Props { date: LocalDate }

// last: per bad habit, the most recent day it happened on or before `date`.
// past: per habit, the done days BEFORE `date`; the shown day's tick is merged in at render so streaks follow taps instantly.
interface DayState { date: LocalDate; done: Record<string, boolean>; logs: Record<string, HabitLog>; last: Record<string, LocalDate | null>; past: Record<string, Set<LocalDate>> }

export default function HabitChecklist({ date }: Props) {
  const { habits, activity } = useServices();
  const [list, setList] = useState<Habit[]>([]);
  // WHY: ticks are keyed by date so yesterday's state is never shown (or reused) for a new day.
  const [day, setDay] = useState<DayState>({ date, done: {}, logs: {}, last: {}, past: {} });
  const fresh = day.date === date;
  const done = fresh ? day.done : {};
  const logs = fresh ? day.logs : {};
  const last = fresh ? day.last : {};
  const past = fresh ? day.past : {};
  const latest = useRef(0);

  const load = useCallback(async () => {
    const token = ++latest.current;
    try {
      // All history up to the shown day: streaks need it, and years of daily ticks are only a few thousand rows.
      const [hs, all] = await Promise.all([habits.list({ includeArchived: false }), habits.logsBetween('2000-01-01', date)]);
      const rows = all.filter((l) => l.date === date);
      const pastDone: Record<string, Set<LocalDate>> = {};
      for (const l of all) if (l.done && l.date < date) (pastDone[l.habit_id] ??= new Set()).add(l.date);
      const bad = hs.filter((h) => h.kind === 'bad');
      const lastDays = await Promise.all(bad.map((h) => habits.lastDoneOnOrBefore(h.id, date)));
      // Ignore responses from a superseded load (e.g. the previous date's).
      if (token !== latest.current) return;
      setList(hs);
      setDay({
        date,
        done: Object.fromEntries(rows.map((l) => [l.habit_id, l.done])),
        logs: Object.fromEntries(rows.map((l) => [l.habit_id, l])),
        last: Object.fromEntries(bad.map((h, i) => [h.id, lastDays[i]])),
        past: pastDone,
      });
    } catch (err) {
      logger.error('HabitChecklist.load', err, { date });
    }
  }, [habits, date]);

  useEffect(() => { void load(); }, [load]);

  async function toggle(habit: Habit, next: boolean) {
    // WHY: optimistic update keeps the tap instant; reload on failure restores the true state.
    setDay((s) => (s.date === date ? { ...s, done: { ...s.done, [habit.id]: next } } : { date, done: { [habit.id]: next }, logs: {}, last: {}, past: {} }));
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
  const goodStreak = (h: Habit, days: Set<LocalDate>): string | null => {
    if (h.kind === 'workout') {
      const { weeks, thisWeek } = workoutStreak(days, date);
      return `${weeks >= 2 ? `🔥 ${weeks} wk  ` : ''}${thisWeek}/${WORKOUT_WEEKLY_GOAL}`;
    }
    const n = dailyStreak(days, date);
    return n >= 2 ? `🔥 ${n}` : null;
  };
  // A clean run of 2+ days says the same as "last: N days ago", but as something to keep going.
  const badText = (h: Habit, lastDay: LocalDate | null): string => {
    const clean = cleanDays(doneDays(h.id), date);
    if (clean !== null && clean >= 2) return `🔥 ${clean} days clean`;
    return h.id in last ? `last: ${lastSeenText(lastDay, date)}` : '';
  };

  if (list.length === 0) return null;
  const good = list.filter((h) => h.kind !== 'bad');
  const bad = list.filter((h) => h.kind === 'bad');

  return (
    <>
      {good.length > 0 && (
        <section className="today-card">
          <h2>Habits</h2>
          {good.map((h) => {
            const auto = h.kind === 'workout';
            const log = logs[h.id];
            return (
              <div key={h.id}>
                {/* The streak sits outside the label so the checkbox's name stays just the habit's name. */}
                <div className="habit-line">
                  <label className="habit-row">
                    <input type="checkbox" checked={done[h.id] ?? false} disabled={auto}
                      onChange={(e) => void toggle(h, e.target.checked)} />
                    <span>{h.name}</span>
                    {auto && <span className="muted">(auto)</span>}
                  </label>
                  <Streak text={fresh ? goodStreak(h, doneDays(h.id)) : null} />
                </div>
                {h.kind === 'activity' && done[h.id] && log?.done && <ActivityEditor key={date} date={date} log={log} />}
              </div>
            );
          })}
        </section>
      )}
      {bad.length > 0 && (
        // Ticked means "it happened": a slip log, kept apart from (and never counted with) good habits.
        <section className="today-card">
          <h2>Bad habits</h2>
          {bad.map((h) => (
            // The "last" line sits outside the label so the checkbox's name is just the habit's name.
            <div key={h.id} className="habit-line">
              <label className="habit-row bad">
                <input type="checkbox" checked={done[h.id] ?? false} onChange={(e) => void toggle(h, e.target.checked)} />
                <span>{h.name}</span>
              </label>
              <span className="muted habit-last">{fresh ? badText(h, last[h.id] ?? null) : ''}</span>
            </div>
          ))}
        </section>
      )}
    </>
  );
}

function Streak({ text }: { text: string | null }) {
  return text ? <span className="habit-streak">{text}</span> : null;
}
