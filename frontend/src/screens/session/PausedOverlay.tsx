import { useStore } from 'zustand';
import { useServices } from '../../services/container';
import ErrorLine from './ErrorLine';
import { formatClock } from './format';
import { useNow } from './useNow';
import { useSessionAction } from './useSessionAction';

// Covers the whole workout so nothing underneath (Done set, Skip, Swap) can be tapped while paused.
export default function PausedOverlay() {
  const { session, clock } = useServices();
  const pausedAt = useStore(session, (s) => s.pausedAt);
  const now = useNow(clock, pausedAt !== null);
  const { pending, error, run } = useSessionAction('PausedOverlay');
  if (pausedAt === null) return null;
  const pausedFor = Math.max(0, Math.floor((now - pausedAt) / 1000));

  return (
    <div className="dialog-backdrop paused-backdrop">
      <div className="dialog paused" role="dialog" aria-modal="true" aria-labelledby="paused-title">
        <h2 id="paused-title" className="dialog-title">Paused</h2>
        <div className="paused-timer" role="timer" aria-live="off">{formatClock(pausedFor)}</div>
        <ErrorLine error={error} />
        <button type="button" className="session-btn primary" autoFocus disabled={pending}
          onClick={() => void run('unpause', () => session.getState().unpause())}>
          Resume
        </button>
        <button type="button" className="session-btn danger" disabled={pending}
          onClick={() => void run('requestEnd', () => session.getState().requestEnd())}>
          End workout
        </button>
      </div>
    </div>
  );
}
