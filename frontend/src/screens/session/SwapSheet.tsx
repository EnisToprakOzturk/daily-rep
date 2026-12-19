import { useState } from 'react';
import { useStore } from 'zustand';
import { useServices } from '../../services/container';
import type { SessionStep } from '../../services/sequencer';
import type { SwapScope, SwapTarget } from '../../services/sessionStore';
import type { Exercise, Local } from '../../db/types';
import ExerciseSearchList from './ExerciseSearchList';
import ErrorLine from './ErrorLine';
import { useSessionAction } from './useSessionAction';

interface Props {
  step: SessionStep;
  onClose(): void;
}

const POSITIVE_INT = /^[1-9]\d*$/;

export default function SwapSheet({ step, onClose }: Props) {
  const { session } = useServices();
  const quick = useStore(session, (s) => s.quick);
  const [picked, setPicked] = useState<Local<Exercise> | null>(null);
  const [target, setTarget] = useState('');
  const [scope, setScope] = useState<SwapScope>('set');
  const [invalid, setInvalid] = useState(false);
  const { pending, error, run } = useSessionAction('SwapSheet');

  // Same kind keeps the slot's existing target; a different kind has no meaningful target to keep.
  const needsTarget = picked !== null && picked.kind !== step.kind;
  const targetLabel = picked?.kind === 'time' ? 'Target seconds' : 'Target reps';

  async function confirm() {
    if (!picked) return;
    let swapTarget: SwapTarget | undefined;
    if (needsTarget) {
      if (!POSITIVE_INT.test(target.trim())) {
        setInvalid(true);
        return;
      }
      const n = Number(target.trim());
      swapTarget = picked.kind === 'time' ? { seconds: n } : { reps: n };
    }
    const ok = await run('swap', () => session.getState().swap(picked.id, quick ? 'set' : scope, swapTarget));
    if (ok) onClose();
  }

  return (
    <div className="sheet-backdrop">
      <div className="sheet" role="dialog" aria-modal="true" aria-label="Swap exercise">
        <div className="sheet-head">
          <button type="button" className="sheet-back" onClick={onClose}>
            <span aria-hidden="true">‹ </span>Back
          </button>
          <h2 className="sheet-title">Swap exercise</h2>
        </div>
        <ExerciseSearchList
          excludeId={step.exerciseId}
          selectedId={picked?.id ?? null}
          disabled={pending}
          onPick={(ex) => {
            setPicked(ex);
            setInvalid(false);
          }}
        />
        {needsTarget && (
          <label className="sheet-field">
            {targetLabel}
            <input
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              required
              value={target}
              onChange={(e) => {
                setTarget(e.target.value);
                setInvalid(false);
              }}
            />
          </label>
        )}
        {invalid && <p className="session-error" role="alert">Enter a whole number above 0</p>}
        <fieldset className="sheet-scope">
          <span className="sheet-scope-title" aria-hidden="true">Swap for</span>
          <legend className="sr-only">Swap scope</legend>
          <label>
            <input type="radio" name="swap-scope" checked={scope === 'set'} onChange={() => setScope('set')} />
            This set
          </label>
          {/* A quick workout has no planned sets after this one, so there is nothing more to swap. */}
          {!quick && (
            <label>
              <input type="radio" name="swap-scope" checked={scope === 'exercise'} onChange={() => setScope('exercise')} />
              Rest of this exercise
            </label>
          )}
        </fieldset>
        <ErrorLine error={error} />
        <div className="sheet-actions">
          <button type="button" className="session-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="session-btn primary" disabled={!picked || pending} onClick={() => void confirm()}>
            Confirm
          </button>
        </div>
      </div>
    </div>
  );
}
