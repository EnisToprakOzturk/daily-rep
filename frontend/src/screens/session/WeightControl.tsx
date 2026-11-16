import { useState } from 'react';
import type { KeyboardEvent } from 'react';
import { useServices } from '../../services/container';
import { ValidationError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { formatKg, parseKg, stepKg } from '../../lib/weight';
import { useExercise } from './exerciseHooks';
import ErrorLine from './ErrorLine';

// Not routed through useSessionAction: that hook drops a tap while another call is in flight,
// and fast +/+ taps must all count. The store chains the writes in order instead.
export default function WeightControl({ exerciseId, disabled }: { exerciseId: string; disabled: boolean }) {
  const { session } = useServices();
  const ex = useExercise(exerciseId);
  // Tagged by exercise id so a swap re-seeds from the new exercise, while later sets of the same
  // exercise keep the value just changed.
  const [local, setLocal] = useState<{ id: string; kg: number } | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const stored = ex?.weight_kg ?? null;
  const kg = local && local.id === exerciseId ? local.kg : stored;
  if (kg === null) return null;

  function change(next: number) {
    setLocal({ id: exerciseId, kg: next });
    setError(null);
    session
      .getState()
      .setWeight(next)
      .catch((err: unknown) => {
        if (err instanceof ValidationError) {
          logger.debug('WeightControl.change', 'setWeight ignored', { reason: err.message, exerciseId, next });
          return;
        }
        logger.error('WeightControl.change', err, { exerciseId, next });
        setError(err instanceof Error && err.message ? err.message : 'Could not save weight');
      });
  }

  function commitDraft() {
    if (draft === null) return;
    const parsed = parseKg(draft);
    setDraft(null);
    // Blank or junk reverts: clearing a weight mid-workout would turn the exercise unweighted by accident.
    if (typeof parsed === 'number' && parsed !== kg) change(parsed);
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') commitDraft();
    if (e.key === 'Escape') setDraft(null);
  }

  return (
    <>
      <div className="weight-control" role="group" aria-label="Weight">
        <button type="button" className="weight-btn" aria-label="Decrease weight" disabled={disabled || kg <= 0}
          onClick={() => change(stepKg(kg, -1))}>
          −
        </button>
        {draft === null ? (
          <button type="button" className="weight-value" disabled={disabled} aria-label={`${formatKg(kg)}, tap to type`}
            onClick={() => setDraft(String(kg))}>
            {formatKg(kg)}
          </button>
        ) : (
          <input className="weight-input" type="text" inputMode="decimal" aria-label="Weight in kg" autoFocus
            value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commitDraft} onKeyDown={onKey} />
        )}
        <button type="button" className="weight-btn" aria-label="Increase weight" disabled={disabled}
          onClick={() => change(stepKg(kg, 1))}>
          +
        </button>
      </div>
      <ErrorLine error={error} />
    </>
  );
}
