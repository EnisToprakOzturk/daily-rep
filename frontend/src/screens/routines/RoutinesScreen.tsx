import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useServices } from '../../services/container';
import { logger } from '../../lib/logger';
import type { Local, Routine } from '../../db/types';
import RoutineEditor from './RoutineEditor';
import './RoutinesScreen.css';

export default function RoutinesScreen() {
  const { routines } = useServices();
  const [list, setList] = useState<Local<Routine>[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async (isStale: () => boolean = () => false) => {
    try {
      const rows = await routines.list();
      if (!isStale()) setList(rows);
    } catch (err) {
      logger.error('RoutinesScreen.reload', err);
      if (!isStale()) setError('Could not load routines');
    }
  }, [routines]);

  useEffect(() => {
    let stale = false;
    void reload(() => stale);
    return () => { stale = true; };
  }, [reload]);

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

  return (
    <section className="routines">
      <h1>Routines</h1>
      <form className="routines-new" onSubmit={(e) => void create(e)}>
        <input aria-label="New routine name" placeholder="New routine" value={newName}
          onChange={(e) => setNewName(e.target.value)} />
        <button type="submit" className="primary">Create</button>
      </form>
      {error && <p className="form-error" role="alert">{error}</p>}
      <ul className="routine-list">
        {list.map((r) => (
          <li key={r.id}>
            <button type="button" className="routine-row" onClick={() => setOpenId(r.id)}>{r.name}</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
