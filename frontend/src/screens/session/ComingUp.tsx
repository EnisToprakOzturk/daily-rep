import { useState } from 'react';
import type { SessionStep } from '../../services/sequencer';
import { exerciseName, useExercise } from './exerciseHooks';
import { groupRemaining, type RemainingGroup } from './format';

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
export default function ComingUp({ after }: { after: SessionStep[] }) {
  const [open, setOpen] = useState(false);
  if (after.length === 0) return null;
  const groups = groupRemaining(after);
  const moves = `${groups.length} ${groups.length === 1 ? 'move' : 'moves'}`;
  const sets = `${after.length} ${after.length === 1 ? 'set' : 'sets'}`;
  const label = open ? 'Hide remaining' : `Show remaining (${moves} · ${sets})`;
  return (
    <div className="coming-up">
      <button type="button" className="session-btn ghost" aria-expanded={open} onClick={() => setOpen(!open)}>
        {label}
      </button>
      {open && (
        <ul className="coming-up-list" data-testid="coming-up">
          {groups.map((g) => <Row key={`${g.step.routineExerciseId}|${g.step.exerciseId}`} group={g} />)}
        </ul>
      )}
    </div>
  );
}
