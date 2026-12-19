import { addDays, parseLocalDate } from '../../lib/dates';
import type { LocalDate } from '../../db/types';

export interface WeekRow { id: string; name: string; bad: boolean; days: Set<LocalDate> }

const LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

// Monday-first, to match the Mon–Sun workout week used by the streaks.
export function weekDays(date: LocalDate): LocalDate[] {
  const offset = (parseLocalDate(date).getDay() + 6) % 7;
  const monday = addDays(date, -offset);
  return LETTERS.map((_, i) => addDays(monday, i));
}

type Cell = 'done' | 'shown' | 'later' | 'missed';

function cellState(day: LocalDate, row: WeekRow, date: LocalDate, today: LocalDate): Cell {
  if (row.days.has(day)) return 'done';
  if (day === date) return 'shown';
  return day > today ? 'later' : 'missed';
}

function cellLabel(day: LocalDate, state: Cell, bad: boolean): string {
  const weekday = parseLocalDate(day).toLocaleDateString('en-GB', { weekday: 'long' });
  const word = { done: bad ? 'slipped' : 'done', shown: 'not yet', later: 'still to come', missed: bad ? 'clean' : 'not done' }[state];
  return `${weekday}, ${word}`;
}

// The week at a glance under the habits: filled = done (red for a bad habit's slip), ringed = the day on screen.
export default function WeekGrid({ rows, date, today }: { rows: WeekRow[]; date: LocalDate; today: LocalDate }) {
  if (rows.length === 0) return null;
  const days = weekDays(date);
  return (
    <table className="today-week">
      <caption>This week</caption>
      <thead>
        <tr>
          <th scope="col" />
          {days.map((d, i) => <th key={d} scope="col" className={d === date ? 'shown' : undefined}>{LETTERS[i]}</th>)}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id} className={row.bad ? 'bad' : undefined}>
            <th scope="row">{row.name}</th>
            {days.map((d) => {
              const state = cellState(d, row, date, today);
              return <td key={d}><span className={`wk-dot ${state}`} role="img" aria-label={cellLabel(d, state, row.bad)} /></td>;
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
