import { useEffect, useState } from 'react';
import { useServices } from '../../services/container';
import { logger } from '../../lib/logger';
import type { Exercise, Local } from '../../db/types';

interface Props {
  excludeId?: string;
  selectedId?: string | null;
  disabled?: boolean;
  onPick(exercise: Local<Exercise>): void;
}

export default function ExerciseSearchList({ excludeId, selectedId = null, disabled = false, onPick }: Props) {
  const { exercises } = useServices();
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<Local<Exercise>[] | null>(null);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    // Ignore a slower earlier search resolving after a newer one.
    let stale = false;
    exercises
      .list(search)
      .then((rows) => {
        if (stale) return;
        setItems(rows);
        setLoadError(false);
      })
      .catch((err) => {
        logger.error('ExerciseSearchList.load', err, { search });
        if (!stale) setLoadError(true);
      });
    return () => {
      stale = true;
    };
  }, [exercises, search]);

  const visible = (items ?? []).filter((e) => e.id !== excludeId);

  return (
    <div className="exercise-search">
      <input
        type="search"
        aria-label="Search exercises"
        placeholder="Search exercises"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      {loadError && <p className="session-error" role="alert">Could not load exercises</p>}
      {items !== null && visible.length === 0 && !loadError && <p className="session-muted">No exercises found</p>}
      <ul className="exercise-pick-list">
        {visible.map((ex) => (
          <li key={ex.id}>
            <button
              type="button"
              className={ex.id === selectedId ? 'exercise-pick selected' : 'exercise-pick'}
              aria-pressed={ex.id === selectedId}
              disabled={disabled}
              onClick={() => onPick(ex)}
            >
              <span className="pick-name">{ex.name}</span>
              <span className="kind-badge" aria-hidden="true">{ex.kind === 'reps' ? 'reps' : 'time'}</span>
              <svg className="pick-check" aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
