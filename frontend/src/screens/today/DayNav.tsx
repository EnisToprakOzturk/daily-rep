import { addDays, parseLocalDate } from '../../lib/dates';
import type { LocalDate } from '../../db/types';

// Today plus the six days before: long enough to catch up after a busy week, short enough that History
// stays the place for anything older.
export const MAX_DAYS_BACK = 6;

export function dayTitle(date: LocalDate, today: LocalDate): string {
  if (date === today) return 'Today';
  if (date === addDays(today, -1)) return 'Yesterday';
  return parseLocalDate(date).toLocaleDateString('en-GB', { weekday: 'long' });
}

// A picked day that midnight pushed out of the window falls back to the oldest day still editable.
export function clampDay(picked: LocalDate | null, today: LocalDate): LocalDate {
  if (picked === null || picked > today) return today;
  const oldest = addDays(today, -MAX_DAYS_BACK);
  return picked < oldest ? oldest : picked;
}

interface Props {
  date: LocalDate;
  today: LocalDate;
  // null means "follow today", so the screen keeps moving to the new day at midnight.
  onChange: (picked: LocalDate | null) => void;
}

export default function DayNav({ date, today, onChange }: Props) {
  const oldest = addDays(today, -MAX_DAYS_BACK);
  const go = (d: LocalDate) => onChange(d === today ? null : d);
  const label = parseLocalDate(date).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

  return (
    <div className="day-nav">
      <div className="day-title">
        <h1>{dayTitle(date, today)}</h1>
        <time className="muted" dateTime={date}>{label}</time>
      </div>
      <div className="day-arrows">
        <button type="button" aria-label="Previous day" className="day-arrow" disabled={date <= oldest}
          onClick={() => go(addDays(date, -1))}>
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
        </button>
        <button type="button" aria-label="Next day" className="day-arrow" disabled={date >= today}
          onClick={() => go(addDays(date, 1))}>
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M9 5l7 7-7 7" /></svg>
        </button>
      </div>
    </div>
  );
}
