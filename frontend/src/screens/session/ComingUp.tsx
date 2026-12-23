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

// WHY the up-next set is counted: in a superset the next round is both moves back to back, so
// leaving it out made the first move look one set short of its partner.
export function RemainingButton({ left, onOpen }: { left: SessionStep[]; onOpen: () => void }) {
  // Only the up-next set left: Up next already says everything.
  if (left.length <= 1) return null;
  const moves = groupRemaining(left).length;
  return (
    <button type="button" className="remaining-btn" aria-haspopup="dialog" onClick={onOpen}>
      {`Show remaining (${moves} ${moves === 1 ? 'move' : 'moves'} · ${left.length} sets)`}
    </button>
  );
}

// WHY a sheet over the page: opened inside the page, the list shrank the photo and scrolled, so its button
// jumped away from the thumb and the next tap hit something else.
export default function RemainingSheet({ left, onClose }: { left: SessionStep[]; onClose: () => void }) {
  const groups = groupRemaining(left);
  return (
    <div className="sheet-backdrop">
      <div className="sheet remaining-sheet" role="dialog" aria-modal="true" aria-label="Remaining">
        <h2 className="sheet-title">Remaining</h2>
        <ul className="coming-up-list" data-testid="coming-up">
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
        <button type="button" className="session-btn remaining-close" onClick={onClose}>Close</button>
      </div>
    </div>
  );
}
