import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useStore } from 'zustand';
import { useServices } from '../../services/container';
import { useToday } from '../../hooks/useToday';
import type { LocalDate } from '../../db/types';
import SleepNoteCard from './SleepNoteCard';
import HabitChecklist from './HabitChecklist';
import DayNav, { clampDay } from './DayNav';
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

  return (
    <div className="today">
      <header className={isToday ? 'today-header' : 'today-header past'}>
        <DayNav date={date} today={today} onChange={setPicked} />
        <Link to="/settings" aria-label="Settings" className="gear">&#9881;</Link>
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

      <SleepNoteCard date={date} />
      <HabitChecklist date={date} />
    </div>
  );
}
