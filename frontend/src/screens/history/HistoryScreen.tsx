import { useState } from 'react';
import { useServices } from '../../services/container';
import { useToday } from '../../hooks/useToday';
import { addDays, parseLocalDate, todayLocal } from '../../lib/dates';
import type { LocalDate, WorkoutSession } from '../../db/types';
import WeekView from './WeekView';
import MonthView from './MonthView';
import YearView from './YearView';
import SessionDetail from './SessionDetail';
import AddWorkout from './AddWorkout';
import { useViewScroll } from '../../hooks/useViewScroll';
import { dayMonth } from './format';
import './HistoryScreen.css';

type View = 'week' | 'month' | 'year';
const VIEWS: { id: View; label: string }[] = [
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'year', label: 'Year' },
];

const mondayOf = (date: LocalDate): LocalDate => addDays(date, -((parseLocalDate(date).getDay() + 6) % 7));

function shift(anchor: LocalDate, view: View, dir: 1 | -1): LocalDate {
  if (view === 'week') return addDays(anchor, 7 * dir);
  const d = parseLocalDate(anchor);
  // WHY: stepping from the 1st of the month avoids day-overflow (31 Oct + 1 month would land in December).
  return todayLocal(view === 'month' ? new Date(d.getFullYear(), d.getMonth() + dir, 1) : new Date(d.getFullYear() + dir, d.getMonth(), 1));
}

function periodLabel(anchor: LocalDate, view: View): string {
  if (view === 'week') {
    const start = mondayOf(anchor);
    return `${dayMonth(start)} – ${dayMonth(addDays(start, 6))}`;
  }
  if (view === 'month') return parseLocalDate(anchor).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  return anchor.slice(0, 4);
}

export default function HistoryScreen() {
  const services = useServices();
  const today = useToday(services.clock);
  const [view, setView] = useState<View>('week');
  const [anchor, setAnchor] = useState<LocalDate>(today);
  const [open, setOpen] = useState<{ session: WorkoutSession; routineName: string } | null>(null);

  const [adding, setAdding] = useState(false);
  const rememberScroll = useViewScroll(adding);

  if (adding) {
    return (
      <div className="history">
        <AddWorkout onClose={() => setAdding(false)} onAdded={(date) => { setAnchor(date); setAdding(false); }} />
      </div>
    );
  }

  if (open) {
    return (
      <div className="history">
        <SessionDetail session={open.session} routineName={open.routineName} onBack={() => setOpen(null)}
          onEdited={(session) => setOpen({ ...open, session })} />
      </div>
    );
  }

  return (
    <div className="history">
      <h1>History</h1>
      <div className="seg" role="group" aria-label="Period">
        {VIEWS.map((v) => (
          <button key={v.id} type="button" aria-pressed={view === v.id} className={view === v.id ? 'on' : ''} onClick={() => setView(v.id)}>
            {v.label}
          </button>
        ))}
      </div>
      <div className="history-nav">
        <button type="button" aria-label="Previous period" onClick={() => setAnchor((a) => shift(a, view, -1))}><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M15 5l-7 7 7 7" /></svg></button>
        <b data-testid="period-label">{periodLabel(anchor, view)}</b>
        <button type="button" aria-label="Next period" onClick={() => setAnchor((a) => shift(a, view, 1))}><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M9 5l7 7-7 7" /></svg></button>
      </div>
      {view === 'week' && <WeekView weekStart={mondayOf(anchor)} onOpenSession={(session, routineName) => setOpen({ session, routineName })} />}
      {view === 'week' && <button type="button" className="session-btn add-workout" onClick={() => { rememberScroll(); setAdding(true); }}>Add workout</button>}
      {view === 'month' && <MonthView month={anchor.slice(0, 7)} />}
      {view === 'year' && <YearView year={Number(anchor.slice(0, 4))} />}
    </div>
  );
}
