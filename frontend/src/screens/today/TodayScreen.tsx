import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useStore } from 'zustand';
import { useServices } from '../../services/container';
import { nextRoutine } from '../../services/rotation';
import { useToday } from '../../hooks/useToday';
import { logger } from '../../lib/logger';
import type { Routine } from '../../db/types';
import SleepNoteCard from './SleepNoteCard';
import HabitChecklist from './HabitChecklist';
import './TodayScreen.css';

export default function TodayScreen() {
  const services = useServices();
  const navigate = useNavigate();
  const date = useToday(services.clock);
  const [routines, setRoutines] = useState<Routine[] | null>(null);
  const [next, setNext] = useState<Routine | null>(null);
  const [choosing, setChoosing] = useState(false);
  // WHY: subscribing keeps the buttons honest if a workout is already active (start would throw).
  const mode = useStore(services.session, (s) => s.mode);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [list, last] = await Promise.all([services.routines.list(), services.sessions.lastRoutineSession()]);
        if (cancelled) return;
        setRoutines(list);
        setNext(nextRoutine(list, last?.routine_id ?? null));
      } catch (err) {
        logger.error('TodayScreen.load', err);
        if (!cancelled) setRoutines([]);
      }
    })();
    return () => { cancelled = true; };
  }, [services]);

  async function start(routineId: string | null) {
    try {
      const st = services.session.getState();
      if (routineId) await st.startRoutine(routineId);
      else await st.startQuick();
      navigate('/session');
    } catch (err) {
      // WHY: ValidationError means a session is already running; log it rather than crash the screen.
      logger.error('TodayScreen.start', err, { routineId });
    }
  }

  const label = new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  const busy = mode !== 'idle';

  return (
    <div className="today">
      <header className="today-header">
        <h1>Today <span className="muted">{label}</span></h1>
        <Link to="/settings" aria-label="Settings" className="gear">&#9881;</Link>
      </header>

      <SleepNoteCard date={date} />
      <HabitChecklist date={date} />

      {busy && (
        // WHY: after iOS kills the app, the session is restored at boot; the user must be able to get back to it.
        <div className="today-actions">
          <Link to="/session" className="primary">Resume workout</Link>
        </div>
      )}

      {routines !== null && (
        <div className="today-actions">
          {next ? (
            <button className="primary" disabled={busy} onClick={() => void start(next.id)}>
              Start: {next.name}
            </button>
          ) : (
            <Link to="/routines" className="primary">Create your first routine</Link>
          )}
          {routines.length > 0 && (
            <button onClick={() => setChoosing((c) => !c)}>Choose another routine</button>
          )}
          {choosing && routines.map((r) => (
            <button key={r.id} disabled={busy} onClick={() => void start(r.id)}>{r.name}</button>
          ))}
          <button disabled={busy} onClick={() => void start(null)}>Quick workout</button>
        </div>
      )}
    </div>
  );
}
