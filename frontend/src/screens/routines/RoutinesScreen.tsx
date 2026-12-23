import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useServices } from '../../services/container';
import { nextRoutine } from '../../services/rotation';
import { useViewScroll } from '../../hooks/useViewScroll';
import { logger } from '../../lib/logger';
import type { Local, Routine } from '../../db/types';
import ExampleDetail from './ExampleDetail';
import ExamplesSection from './ExamplesSection';
import RoutineEditor from './RoutineEditor';
import { useStartWorkout } from './useStartWorkout';
import './RoutinesScreen.css';

export default function RoutinesScreen() {
  const { routines, sessions, sync } = useServices();
  // null until loaded, so a list with routines never flashes the "None yet" view first.
  const [list, setList] = useState<Local<Routine>[] | null>(null);
  const [next, setNext] = useState<Routine | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [exampleKey, setExampleKey] = useState<string | null>(null);
  const [unfolded, setUnfolded] = useState(false);
  const rememberScroll = useViewScroll(openId !== null || exampleKey !== null);
  const [newName, setNewName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const { busy, error: startError, start } = useStartWorkout();
  const location = useLocation();
  const navigate = useNavigate();
  // A one-time message from another screen (e.g. "Imported 2 routines").
  const [flash] = useState<string | null>(() => (location.state as { flash?: string } | null)?.flash ?? null);

  useEffect(() => {
    // Clear the state so going back or reloading doesn't show the message again.
    if (flash) navigate(location.pathname, { replace: true, state: null });
  }, [flash, navigate, location.pathname]);

  const reload = useCallback(async (isStale: () => boolean = () => false) => {
    try {
      const [rows, last] = await Promise.all([routines.list(), sessions.lastRoutineSession()]);
      if (isStale()) return;
      setList(rows);
      setNext(nextRoutine(rows, last?.routine_id ?? null));
    } catch (err) {
      logger.error('RoutinesScreen.reload', err);
      if (!isStale()) setError('Could not load routines');
    }
  }, [routines, sessions]);

  useEffect(() => {
    let stale = false;
    void reload(() => stale);
    return () => { stale = true; };
  }, [reload]);

  // The first sync of a new phone brings the PC's routines, maybe while "None yet" is on screen.
  useEffect(() => sync?.onStatus(({ state }) => {
    if (state === 'ok') void reload();
  }), [sync, reload]);

  async function create(e: FormEvent) {
    e.preventDefault();
    const name = newName.trim();
    if (!name) {
      setError('Name is required');
      return;
    }
    try {
      await routines.create(name);
      setNewName('');
      setError(null);
      await reload();
    } catch (err) {
      logger.error('RoutinesScreen.create', err, { name });
      setError(err instanceof Error ? err.message : 'Could not create routine');
    }
  }

  if (openId) {
    return (
      <RoutineEditor
        routineId={openId}
        onClose={() => {
          setOpenId(null);
          void reload();
        }}
      />
    );
  }

  if (exampleKey) {
    return (
      <ExampleDetail
        exampleKey={exampleKey}
        onClose={() => {
          setExampleKey(null);
          void reload();
        }}
      />
    );
  }

  return (
    <section className="routines">
      <header className="routines-header">
        <h1>Routines</h1>
        <Link to="/exercises" className="header-link">Exercises</Link>
      </header>
      {flash && <p className="flash" role="status">{flash}</p>}

      <div className="start-card">
        {busy && (
          // WHY: after iOS kills the app the session is restored at boot; this is the way back to it.
          <Link to="/session" className="primary start-main">Resume workout</Link>
        )}
        {next && (
          <button type="button" className={busy ? 'start-main' : 'primary start-main'} disabled={busy}
            onClick={() => void start(next.id)}>
            Start: {next.name}
          </button>
        )}
        <button type="button" disabled={busy} onClick={() => void start(null)}>Quick workout</button>
        {startError && <p role="alert" className="form-error">{startError}</p>}
      </div>

      <h2 className="routines-title">Your routines</h2>
      {list?.length === 0 && <p className="routines-empty">None yet. Add an example or create your own.</p>}
      <ul className="routine-list">
        {list?.map((r) => (
          <li key={r.id} className="routine-item">
            <button type="button" className="routine-row" onClick={() => { rememberScroll(); setOpenId(r.id); }}>{r.name}</button>
            <button type="button" className="routine-start" aria-label={`Start ${r.name}`} disabled={busy}
              onClick={() => void start(r.id)}><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15a1 1 0 0 0 1.5.9l12-7.5a1 1 0 0 0 0-1.8l-12-7.5A1 1 0 0 0 7 4.5z" /></svg>Start</button>
          </li>
        ))}
        <li className="routine-item routine-add">
          <form className="routines-new" onSubmit={(e) => void create(e)}>
            <input aria-label="New routine name" placeholder="New routine" value={newName}
              onChange={(e) => setNewName(e.target.value)} />
            <button type="submit" className="primary">Create</button>
          </form>
        </li>
      </ul>
      {error && <p className="form-error" role="alert">{error}</p>}
      {list && list.length > 0 && <p className="routines-note">Tap a routine to edit it.</p>}
      {list && (
        <ExamplesSection routines={list} unfolded={unfolded} onUnfold={setUnfolded}
          onOpen={(key) => {
            // Adding one from there makes this no longer a new phone, which would fold the section on return.
            setUnfolded(true);
            rememberScroll();
            setExampleKey(key);
          }} />
      )}
    </section>
  );
}
