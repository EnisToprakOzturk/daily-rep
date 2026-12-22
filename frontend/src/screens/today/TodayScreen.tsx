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
import { BROWSER_WARNING, useInBrowser } from '../../lib/installed';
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
  const inBrowser = useInBrowser();
  const swipe = useSwipe({ onLeft: () => goTo(addDays(date, 1)), onRight: () => goTo(addDays(date, -1)) });

  return (
    <div className="today" {...swipe}>
      <header className={isToday ? 'today-header' : 'today-header past'}>
        <DayNav date={date} today={today} onChange={setPicked} />
        <Link to="/settings" aria-label="Settings" className="gear">
          <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><path d="M19.42 10.34 L21.92 10.70 L21.92 13.30 L19.42 13.66 L18.42 16.07 L19.93 18.09 L18.09 19.93 L16.07 18.42 L13.66 19.42 L13.30 21.92 L10.70 21.92 L10.34 19.42 L7.93 18.42 L5.91 19.93 L4.07 18.09 L5.58 16.07 L4.58 13.66 L2.08 13.30 L2.08 10.70 L4.58 10.34 L5.58 7.93 L4.07 5.91 L5.91 4.07 L7.93 5.58 L10.34 4.58 L10.70 2.08 L13.30 2.08 L13.66 4.58 L16.07 5.58 L18.09 4.07 L19.93 5.91 L18.42 7.93 Z" /><circle cx="12" cy="12" r="3.2" /></svg>
        </Link>
      </header>
      <BackupNotice />
      {inBrowser && <p className="browser-warning" role="note">{BROWSER_WARNING}</p>}
      {!isToday && (
        <button type="button" className="back-today" onClick={() => setPicked(null)}>Back to today</button>
      )}

      {busy && (
        // WHY: after iOS kills the app, the session is restored at boot; the user must be able to get back to it.
        <div className="today-actions">
          <Link to="/session" className="primary">Resume workout</Link>
        </div>
      )}

      {/* On top: sleep is filled in the morning and the note at night, and below the habits the note was forgotten. */}
      <SleepNoteCard date={date} />
      <HabitChecklist date={date} today={today} />
    </div>
  );
}
