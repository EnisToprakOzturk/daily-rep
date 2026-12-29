import { useEffect, useRef, useState } from 'react';
import BackButton from '../../components/BackButton';
import MuscleButtons from '../../components/MuscleButtons';
import MuscleMap from '../../components/MuscleMap';
import type { Exercise, Local } from '../../db/types';
import { muscleName, type MuscleKey } from '../../lib/muscles';
import { filterMoves } from './filterMoves';

interface Props {
  library: Local<Exercise>[];
  onPick: (ex: Local<Exercise>) => void;
  onClose: () => void;
  // Where Back goes: the page this was opened from.
  backLabel?: string;
}

const LEVEL_TEXT = { main: 'Main muscle', helper: 'Also helps' } as const;

export default function MovePicker({ library, onPick, onClose, backLabel = 'Edit routine' }: Props) {
  const [search, setSearch] = useState('');
  const [muscle, setMuscle] = useState<MuscleKey | null>(null);
  const top = useRef<HTMLElement>(null);
  const title = useRef<HTMLHeadingElement>(null);

  // "Add exercise" sits below the moves, so on a long routine this view would open scrolled past the body.
  // The tapped button is gone too, so a keyboard or screen reader starts again from the title.
  useEffect(() => {
    top.current?.scrollIntoView?.({ block: 'start' });
    title.current?.focus({ preventScroll: true });
  }, []);

  const tap = (key: MuscleKey) => setMuscle((prev) => (prev === key ? null : key));
  const levels = muscle ? { [muscle]: 'main' as const } : {};
  const name = muscle ? muscleName(muscle).toLowerCase() : '';
  const matches = filterMoves(library, search, muscle);
  const query = search.trim();
  const none = query ? `No moves match “${query}”${muscle ? ` for ${name}` : ''}` : muscle ? `No moves for ${name} yet` : 'No moves yet';
  // The list starts near the bottom of a phone screen, so the result of a tap is also said here.
  const found = matches.length === 0 ? none
    : `${matches.length} ${matches.length === 1 ? 'move' : 'moves'}${muscle ? ` for ${name}` : ''}${query ? ` matching “${query}”` : ''}, listed below`;

  return (
    <section className="routine-editor move-picker" ref={top}>
      <BackButton onClick={onClose}>{backLabel}</BackButton>
      <h1 ref={title} tabIndex={-1}>Add a move</h1>
      <MuscleMap levels={levels} onTap={tap} label={muscle ? `Showing moves for ${name}` : 'Body, front and back'} />
      <p className="muscle-hint" role="status">{muscle || query ? found : 'Tap a muscle to see the moves that train it.'}</p>
      <MuscleButtons levels={levels} onTap={tap} filter />
      <div className="picker">
        <label>
          <span className="sr-only">Search exercises</span>
          <input type="search" placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        {matches.length === 0 && (
          <div className="picker-empty">
            <p>{none}</p>
            {(muscle || query) && (
              <button type="button" className="text-btn" onClick={() => { setMuscle(null); setSearch(''); }}>Show all</button>
            )}
          </div>
        )}
        <ul className="picker-list">
          {matches.map(({ exercise: ex, level }) => (
            <li key={ex.id}>
              <button type="button" className="picker-row" onClick={() => onPick(ex)}>
                <span>{ex.name}</span> <span className="kind-badge">{level ? LEVEL_TEXT[level] : ex.kind}</span>
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14M5 12h14" /></svg>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
