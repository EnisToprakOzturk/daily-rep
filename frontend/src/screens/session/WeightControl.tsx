import { useEffect, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { useStore } from 'zustand';
import { useServices } from '../../services/container';
import type { SessionStep } from '../../services/sequencer';
import { ValidationError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { formatKg, parseKg, stepKg } from '../../lib/weight';
import ErrorLine from './ErrorLine';

// Not routed through useSessionAction: that hook drops a tap while another call is in flight,
// and fast +/+ taps must all count. The store chains the writes in order instead.
export default function WeightControl({ step, disabled }: { step: SessionStep; disabled: boolean }) {
  const { session } = useServices();
  // Tagged by step, so a swap or the next set never shows the previous weight.
  const kg = useStore(session, (s) => (s.weight?.step === step ? s.weight.kg : null));
  // Tagged for the same reason: a superset goes straight to its partner, and a half-typed weight must not follow.
  const [typed, setTyped] = useState<{ step: SessionStep; text: string } | null>(null);
  const draft = typed?.step === step ? typed.text : null;
  const setDraft = (text: string | null) => setTyped(text === null ? null : { step, text });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    session
      .getState()
      .loadWeight()
      .then(() => {
        // An error from the set before must not stay next to a weight that loaded.
        if (!stale) setError(null);
      })
      .catch((err: unknown) => {
        logger.error('WeightControl.load', err, { exerciseId: step.exerciseId });
        if (!stale) setError('Could not load weight');
      });
    return () => {
      stale = true;
    };
  }, [session, step]);

  if (kg === null) return <ErrorLine error={error} />;

  function change(next: number) {
    setError(null);
    session
      .getState()
      .setWeight(next)
      .catch((err: unknown) => {
        if (err instanceof ValidationError) {
          logger.debug('WeightControl.change', 'setWeight ignored', { reason: err.message, exerciseId: step.exerciseId, next });
          return;
        }
        logger.error('WeightControl.change', err, { exerciseId: step.exerciseId, next });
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
