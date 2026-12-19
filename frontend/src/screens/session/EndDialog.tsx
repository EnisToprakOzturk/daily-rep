import { useState } from 'react';
import { useStore } from 'zustand';
import { useServices } from '../../services/container';
import ErrorLine from './ErrorLine';
import { useSessionAction } from './useSessionAction';

export default function EndDialog() {
  const { session } = useServices();
  const quick = useStore(session, (s) => s.quick);
  const logged = useStore(session, (s) => s.loggedSetCount);
  const total = useStore(session, (s) => s.steps.length);
  const { pending, error, run } = useSessionAction('EndDialog');
  // Discarding logged sets cannot be undone, so it takes a second, explicit tap.
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const done = quick ? `${logged} ${logged === 1 ? 'set' : 'sets'} done` : `${logged} of ${total} sets done`;
  const cont = () => void run('cancelEnd', () => session.getState().cancelEnd());
  const discard = () => void run('discard', () => session.getState().discard());
  // An accidental start has nothing logged: nothing to lose, so no second question.
  const askDiscard = () => (logged === 0 ? discard() : setConfirmDiscard(true));

  return (
    // A mis-tap outside the dialog must never end a workout, so the backdrop means "Continue".
    <div className="dialog-backdrop" data-testid="end-backdrop" onClick={cont}>
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="end-dialog-title"
        onClick={(e) => e.stopPropagation()}
      >
        {confirmDiscard ? (
          <>
            <h2 id="end-dialog-title" className="dialog-title">
              {`Discard ${logged} ${logged === 1 ? 'set' : 'sets'}? It will not be saved.`}
            </h2>
            <ErrorLine error={error} />
            <button type="button" className="session-btn primary" autoFocus onClick={() => setConfirmDiscard(false)}>
              Back
            </button>
            <button type="button" className="session-btn danger" disabled={pending} onClick={discard}>
              Yes, discard
            </button>
          </>
        ) : (
          <>
            <h2 id="end-dialog-title" className="dialog-title">End workout?</h2>{' '}
            <p className="dialog-sub">{done}</p>
            <ErrorLine error={error} />
            {/* Continue is the default and the bigger target: ending is the irreversible choice. */}
            <button type="button" className="session-btn primary" autoFocus onClick={cont}>
              Continue workout
            </button>
            <button
              type="button"
              className="session-btn danger"
              disabled={pending}
              onClick={() => void run('confirmEnd', () => session.getState().confirmEnd())}
            >
              End &amp; save
            </button>
            <button type="button" className="session-btn quiet" disabled={pending} onClick={askDiscard}>
              Discard workout
            </button>
          </>
        )}
      </div>
    </div>
  );
}
