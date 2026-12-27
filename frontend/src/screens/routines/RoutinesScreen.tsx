import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useServices } from '../../services/container';
import { nextRoutine } from '../../services/rotation';
import { useLongPress } from '../../hooks/useLongPress';
import { useViewScroll } from '../../hooks/useViewScroll';
import { logger } from '../../lib/logger';
import { moved, reordered } from '../../lib/reorder';
import { ReorderRows, ReorderToggle } from '../../components/Reorder';
import type { Local, Routine } from '../../db/types';
import ExampleDetail from './ExampleDetail';
import ExamplesSection from './ExamplesSection';
import type { ImportDoc } from '../../services/import/parse';
import { decodeRoutine } from '../../services/share/routineLink';
import PasteRoutine from './PasteRoutine';
import ReviewRoutine from './ReviewRoutine';
import RoutineEditor from './RoutineEditor';
import { useStartWorkout } from './useStartWorkout';
import './RoutinesScreen.css';

export default function RoutinesScreen() {
  const { routines, sessions, sync } = useServices();
  // null until loaded, so a list with routines never flashes the "None yet" view first.
  const [list, setList] = useState<Local<Routine>[] | null>(null);
  const [lastId, setLastId] = useState<string | null>(null);
  // Worked out from the list on screen, so the suggestion follows every tap on an arrow.
  const next: Routine | null = nextRoutine(list ?? [], lastId);
  const [reordering, setReordering] = useState(false);
  const canReorder = (list?.length ?? 0) > 1;
  const hold = useLongPress(() => { if (canReorder) setReordering(true); });
  // Newest load or move; an older load finishing late must not undo what the arrows just showed.
  const latest = useRef(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [exampleKey, setExampleKey] = useState<string | null>(null);
  // The text box for a routine from a friend, with what was wrong with the text already tried.
  const [pasting, setPasting] = useState<{ problem: string | null } | null>(null);
  const [shared, setShared] = useState<ImportDoc | null>(null);
  const [unfolded, setUnfolded] = useState(false);
  const rememberScroll = useViewScroll(openId !== null || exampleKey !== null || pasting !== null || shared !== null);
  const [newName, setNewName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const { busy, error: startError, start } = useStartWorkout();
  const location = useLocation();
  const navigate = useNavigate();
  // A one-time message from another screen (e.g. "Imported 2 routines").
  const [flash, setFlash] = useState<string | null>(() => (location.state as { flash?: string } | null)?.flash ?? null);

  useEffect(() => {
    // Clear the state so going back or reloading doesn't show the message again.
    if (location.state) navigate(location.pathname, { replace: true, state: null });
  }, [navigate, location.pathname, location.state]);

  const reload = useCallback(async (isStale: () => boolean = () => false) => {
    const token = ++latest.current;
    try {
      const [rows, last] = await Promise.all([routines.list(), sessions.lastRoutineSession()]);
      if (isStale() || token !== latest.current) return;
      setList(rows);
      setLastId(last?.routine_id ?? null);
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

  async function paste() {
    rememberScroll();
    let text: string;
    try {
      text = await navigator.clipboard.readText();
    } catch (err) {
      // Refused, or an older browser: not a failure, the text box does the same job.
      logger.debug('RoutinesScreen.paste', 'clipboard not readable', { err: String(err) });
      setPasting({ problem: null });
      return;
    }
    const result = await decodeRoutine(text);
    if (result.ok) setShared(result.doc);
    else setPasting({ problem: result.errors[0] });
  }

  async function move(index: number, direction: -1 | 1) {
    if (!list) return;
    const ids = moved(list.map((r) => r.id), index, direction);
    const token = ++latest.current;
    setList(reordered(list, ids));
    try {
      await routines.reorderRoutines(ids);
      setError(null);
    } catch (err) {
      logger.error('RoutinesScreen.move', err, { index, direction });
      setError('Could not save the new order');
    }
    // Quick taps: only the last one reloads, or the list would jump back in between.
    if (token === latest.current) await reload();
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

  if (shared) {
    return (
      <ReviewRoutine doc={shared} onClose={() => setShared(null)}
        onAdded={(message) => {
          setFlash(message);
          setShared(null);
          void reload();
          // The message is at the top, and may ask to set the weights.
          window.scrollTo(0, 0);
        }} />
    );
  }

  if (pasting) {
    return <PasteRoutine problem={pasting.problem} onClose={() => setPasting(null)} onRead={(doc) => { setPasting(null); setShared(doc); }} />;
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

      <div className="reorder-head">
        <h2 className="routines-title">Your routines</h2>
        {(canReorder || reordering) && <ReorderToggle what="routines" on={reordering} onChange={setReordering} />}
      </div>
      {list?.length === 0 && <p className="routines-empty">None yet. Add an example or create your own.</p>}
      {reordering && list && (
        <div className="routine-list">
          <ReorderRows rows={list} rowClass="routine-item" onMove={(i, d) => void move(i, d)} />
        </div>
      )}
      {!reordering && <ul className="routine-list">
        {list?.map((r) => (
          <li key={r.id} className="routine-item">
            <button type="button" className="routine-row holdable" {...hold} onClick={() => { rememberScroll(); setOpenId(r.id); }}>{r.name}</button>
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
        <li className="routine-item">
          <button type="button" className="routine-row routine-paste" onClick={() => void paste()}>
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 4V2.5h6V4M12 9v7M9 13l3 3 3-3" /></svg>
            Paste a routine
          </button>
        </li>
      </ul>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {!reordering && list && list.length > 0 && <p className="routines-note">{canReorder ? 'Tap to edit. Hold to reorder.' : 'Tap to edit.'}</p>}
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
