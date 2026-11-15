import { useState } from 'react';
import type { SessionStep } from '../../services/sequencer';
import { exerciseName, useExercise } from './exerciseHooks';
import { groupRemaining, targetText, type RemainingGroup } from './format';

function Row({ group }: { group: RemainingGroup }) {
  const ex = useExercise(group.step.exerciseId);
  const { fromSet, toSet, step } = group;
  const sets = fromSet === toSet ? `set ${fromSet}` : `sets ${fromSet}–${toSet}`;
  const target = targetText(step);
  return <li>{`${exerciseName(ex)} · ${sets} of ${step.totalSets}${target ? ` · ${target}` : ''}`}</li>;
}

// Collapsed by default: the rest screen's job is the next exercise; the full list is on request.
export default function ComingUp({ after }: { after: SessionStep[] }) {
  const [open, setOpen] = useState(false);
  if (after.length === 0) return null;
  const label = open ? 'Hide remaining' : `Show remaining (${after.length} ${after.length === 1 ? 'set' : 'sets'})`;
  return (
    <div className="coming-up">
      <button type="button" className="session-btn ghost" aria-expanded={open} onClick={() => setOpen(!open)}>
        {label}
      </button>
      {open && (
        <ul className="coming-up-list" data-testid="coming-up">
          {groupRemaining(after).map((g) => <Row key={`${g.step.routineExerciseId}-${g.fromSet}`} group={g} />)}
        </ul>
      )}
    </div>
  );
}
