import { useEffect, useRef } from 'react';
import './Reorder.css';

interface Row { id: string; name: string }

// Up/down arrows for each row, shown while the order is being changed.
export function ReorderRows({ rows, rowClass, onMove }: { rows: Row[]; rowClass: string; onMove: (index: number, direction: -1 | 1) => void }) {
  const box = useRef<HTMLUListElement>(null);
  const last = useRef<{ id: string; direction: -1 | 1 } | null>(null);

  // Moving a row makes the browser drop its focus, and at the end of the list its arrow is disabled.
  // Keyboard and VoiceOver users would lose their place without this.
  useEffect(() => {
    if (!last.current) return;
    const { id, direction } = last.current;
    last.current = null;
    const arrows = [...(box.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])].filter((b) => b.dataset.row === id && !b.disabled);
    (arrows.find((b) => b.dataset.direction === String(direction)) ?? arrows[0])?.focus({ preventScroll: true });
  }, [rows]);

  const arrow = (row: Row, index: number, direction: -1 | 1) => (
    <button type="button" className="reorder-arrow" data-row={row.id} data-direction={direction}
      aria-label={`Move ${row.name} ${direction === -1 ? 'up' : 'down'}`}
      disabled={direction === -1 ? index === 0 : index === rows.length - 1}
      onClick={() => { last.current = { id: row.id, direction }; onMove(index, direction); }}>
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <path d={direction === -1 ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'} />
      </svg>
    </button>
  );

  return (
    <ul className="reorder-rows" ref={box}>
      {rows.map((row, i) => (
        <li key={row.id} className={`reorder-row ${rowClass}`}>
          <span className="reorder-name">{row.name}</span>
          {arrow(row, i, -1)}
          {arrow(row, i, 1)}
        </li>
      ))}
    </ul>
  );
}

// Done while reordering. Otherwise a button nobody sees: holding a row is hard with VoiceOver or a keyboard.
export function ReorderToggle({ what, on, onChange }: { what: string; on: boolean; onChange: (on: boolean) => void }) {
  return on
    ? <button type="button" className="reorder-done" onClick={() => onChange(false)}>Done</button>
    : <button type="button" className="reorder-open" onClick={() => onChange(true)}>Reorder {what}</button>;
}
