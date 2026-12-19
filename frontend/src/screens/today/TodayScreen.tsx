import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useStore } from 'zustand';
import { useServices } from '../../services/container';
import { useToday } from '../../hooks/useToday';
import type { LocalDate } from '../../db/types';
import SleepNoteCard from './SleepNoteCard';
import HabitChecklist from './HabitChecklist';
import DayNav, { clampDay } from './DayNav';
import { useSwipe } from '../../hooks/useSwipe';
import { addDays } from '../../lib/dates';
import BackupNotice from './BackupNotice';
import './TodayScreen.css';

// Today is for logging the day; starting a workout lives on the Routines screen.
export default function TodayScreen() {
  const services = useServices();
  const today = useToday(services.clock);
  // null follows today across midnight; a picked past day stays put (clamped to the editable window).
  const [picked, setPicked] = useState<LocalDate | null>(null);
  const date = clampDay(picked, today);
  const isToday = date === today;
  const busy = useStore(services.session, (s) => s.mode !== 'idle');
  // Swipe like turning pages: left = the next (newer) day, right = the day before. clampDay keeps it
  // inside the same window as the arrows; reaching today goes back to following today.
  const goTo = (d: LocalDate) => {
    const next = clampDay(d, today);
    // Fields save on blur, and iOS doesn't blur when you touch plain page: blur first, so a half-typed
    // note or sleep time is saved to the day it was typed on before the day changes.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    setPicked(next === today ? null : next);
  };
  const swipe = useSwipe({ onLeft: () => goTo(addDays(date, 1)), onRight: () => goTo(addDays(date, -1)) });

  return (
    <div className="today" {...swipe}>
      <header className={isToday ? 'today-header' : 'today-header past'}>
        <DayNav date={date} today={today} onChange={setPicked} />
        <Link to="/settings" aria-label="Settings" className="gear">
          <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" /></svg>
        </Link>
      </header>
      <BackupNotice />
      {!isToday && (
        <button type="button" className="back-today" onClick={() => setPicked(null)}>Back to today</button>
      )}

      {busy && (
        // WHY: after iOS kills the app, the session is restored at boot; the user must be able to get back to it.
        <div className="today-actions">
          <Link to="/session" className="primary">Resume workout</Link>
        </div>
      )}

      <HabitChecklist date={date} today={today}>
        <SleepNoteCard date={date} />
      </HabitChecklist>
    </div>
  );
}
