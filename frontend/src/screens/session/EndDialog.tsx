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

  const message = quick ? `End workout? ${logged} sets done` : `End workout? ${logged} of ${total} sets done`;
  const cont = () => void run('cancelEnd', () => session.getState().cancelEnd());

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
        <h2 id="end-dialog-title" className="dialog-title">{message}</h2>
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
      </div>
    </div>
  );
}
