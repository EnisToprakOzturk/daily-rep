import { useEffect, useRef, useState } from 'react';
import type { SessionStep } from '../../services/sequencer';
import { exerciseName, useExercise } from './exerciseHooks';
import { groupBlocks, groupRemaining, type RemainingGroup } from './format';

function Row({ group }: { group: RemainingGroup }) {
  const ex = useExercise(group.step.exerciseId);
  const { step, sets } = group;
  const target = step.kind === 'reps' ? `${step.targetReps ?? '?'}` : `${step.targetSeconds ?? '?'}s`;
  return (
    <li className="coming-up-row">
      <span>{exerciseName(ex)}</span>
      <span className="coming-up-sets">{`${sets} × ${target}`}</span>
    </li>
  );
}

// Collapsed by default: the rest screen's job is the next exercise; the full list is on request.
// WHY the up-next set is counted: in a superset the next round is both moves back to back, so
// leaving it out made the first move look one set short of its partner.
export default function ComingUp({ left }: { left: SessionStep[] }) {
  const [open, setOpen] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);
  // WHY: on an iPhone the toggle sits at the bottom edge of the rest screen, so the list opened below the
  // screen and the tap looked like it did nothing. 'nearest' scrolls only as far as needed.
  useEffect(() => {
    if (open) listRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
  }, [open]);
  // Only the up-next set left: Up next already says everything.
  if (left.length <= 1) return null;
  const groups = groupRemaining(left);
  const moves = `${groups.length} ${groups.length === 1 ? 'move' : 'moves'}`;
  const sets = `${left.length} sets`;
  const label = open ? 'Hide remaining' : `Show remaining (${moves} · ${sets})`;
  return (
    <div className="coming-up">
      <button type="button" className="coming-up-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        {label}
        <svg className="chev" aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && (
        <ul ref={listRef} className="coming-up-list" data-testid="coming-up">
          {groupBlocks(groups, (g) => g.step.supersetGroup).map((block) => {
            const rows = block.map((g) => <Row key={`${g.step.routineExerciseId}|${g.step.exerciseId}`} group={g} />);
            if (block.length === 1) return rows;
            return (
              <li key={`ss|${block[0].step.routineExerciseId}`} className="superset-block" data-testid="superset-block">
                <span className="superset-label">Superset</span>
                <ul>{rows}</ul>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
