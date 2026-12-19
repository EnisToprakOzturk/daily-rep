import { useStore } from 'zustand';
import { useServices } from '../../services/container';
import { useSessionAction } from './useSessionAction';

export default function SessionHeader() {
  const { session } = useServices();
  const quick = useStore(session, (s) => s.quick);
  const index = useStore(session, (s) => s.index);
  const total = useStore(session, (s) => s.steps.length);
  const logged = useStore(session, (s) => s.loggedSetCount);
  const paused = useStore(session, (s) => s.pausedAt !== null);
  const { run } = useSessionAction('SessionHeader');

  // index can equal steps.length for a moment while the final set lands; never show "6 / 5".
  const progress = quick ? `${logged} sets` : `${Math.min(index + 1, total)} / ${total}`;

  return (
    <header className="session-header">
      <span className="session-progress">{progress}</span>
      <button
        type="button"
        className="session-close session-pause"
        aria-label="Pause workout"
        disabled={paused}
        onClick={() => void run('pause', () => session.getState().pause())}
      >
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16" rx="1" /><rect x="14" y="4" width="4" height="16" rx="1" /></svg>
      </button>
      <button
        type="button"
        className="session-close"
        aria-label="End workout"
        onClick={() => void run('requestEnd', () => session.getState().requestEnd())}
      >
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
    </header>
  );
}
