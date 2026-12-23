import { Link } from 'react-router-dom';
import { useCallback, useEffect, useState } from 'react';
import { useServices } from '../../services/container';
import { useViewScroll } from '../../hooks/useViewScroll';
import { logger } from '../../lib/logger';
import { muscleName, parseMuscles } from '../../lib/muscles';
import type { Exercise, Local } from '../../db/types';
import ExerciseForm from './ExerciseForm';
import StarterActions from './StarterActions';
import './ExercisesScreen.css';

function Thumb({ exercise }: { exercise: Local<Exercise> }) {
  const { exercises } = useServices();
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!exercise.has_photo) return;
    let cancelled = false;
    let created: string | null = null;
    exercises
      .getPhoto(exercise.id)
      .then((blob) => {
        if (cancelled || !blob) return;
        created = URL.createObjectURL(blob);
        setUrl(created);
      })
      .catch((err) => logger.error('Thumb.load', err, { id: exercise.id }));
    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL(created);
    };
  }, [exercises, exercise.id, exercise.has_photo, exercise.updated_at]);

  // No placeholder square: most exercises have no photo, and a column of empty boxes read as broken.
  if (!exercise.has_photo || !url) return null;
  return <img className="thumb" src={url} alt={exercise.name} />;
}

function subtitle(ex: Local<Exercise>): string {
  const parts = [
    ex.kind === 'time' ? 'Timed' : 'Reps',
    parseMuscles(ex.main_muscles).map(muscleName).join(', '),
    ex.per_side ? 'per side' : '',
    ex.weight_kg != null ? `${ex.weight_kg} kg` : '',
  ];
  return parts.filter(Boolean).join(' · ');
}

type Editing = { exercise: Local<Exercise> | null } | null;

export default function ExercisesScreen() {
  const { exercises, sync } = useServices();
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<Local<Exercise>[]>([]);
  const [editing, setEditing] = useState<Editing>(null);
  const rememberScroll = useViewScroll(editing !== null);

  function open(exercise: Local<Exercise> | null) {
    rememberScroll();
    setEditing({ exercise });
  }

  const reload = useCallback(async (isStale: () => boolean = () => false) => {
    try {
      const rows = await exercises.list(search);
      if (!isStale()) setItems(rows);
    } catch (err) {
      logger.error('ExercisesScreen.reload', err, { search });
    }
  }, [exercises, search]);

  useEffect(() => {
    // Ignore results that resolve after unmount or after a newer search started.
    let stale = false;
    void reload(() => stale);
    return () => {
      stale = true;
    };
  }, [reload]);

  // The first sync of a new phone brings the PC's moves, or the starters, while this screen may be open. Also after
  // a failed one: starters are added after the first sync, and the sync that sends them may not get through.
  useEffect(() => sync?.onStatus(({ state }) => {
    if (state !== 'syncing') void reload();
  }), [sync, reload]);

  if (editing) {
    return (
      <ExerciseForm
        exercise={editing.exercise}
        onCancel={() => setEditing(null)}
        onDone={() => {
          setEditing(null);
          void reload();
        }}
      />
    );
  }

  return (
    <section className="exercises">
      <Link to="/routines" className="back-btn"><span className="chev" aria-hidden="true">‹</span>Routines</Link>
      <header className="exercises-header">
        <h1>Exercises</h1>
        <button type="button" className="primary" onClick={() => open(null)}>
          Add exercise
        </button>
      </header>
      <label className="exercises-search">
        <span className="sr-only">Search exercises</span>
        <input type="search" placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} />
      </label>
      <ul className="exercise-list">
        {items.map((ex) => (
          <li key={ex.id}>
            <button type="button" className="exercise-row" onClick={() => open(ex)}>
              <Thumb exercise={ex} />
              <span className="exercise-text">
                <span className="exercise-name">{ex.name}</span>
                <span className="exercise-sub">{subtitle(ex)}</span>
              </span>
              <svg className="row-chev" aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M9 5l7 7-7 7" /></svg>
            </button>
          </li>
        ))}
      </ul>
      <StarterActions moves={items} onChanged={reload} />
    </section>
  );
}
