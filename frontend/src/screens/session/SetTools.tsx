import { useStore } from 'zustand';
import { useServices } from '../../services/container';
import { useSessionAction } from './useSessionAction';
import ErrorLine from './ErrorLine';

// Small secondary actions, placed high on the screen on purpose: next to the big Done set button
// they were being hit by mistake.
export default function SetTools({ onSwap, disabled }: { onSwap(): void; disabled: boolean }) {
  const { session } = useServices();
  const quick = useStore(session, (s) => s.quick);
  const { pending, error, run } = useSessionAction('SetTools');

  return (
    <>
      <div className="session-tools">
        <button type="button" className="session-btn tool" disabled={disabled || pending} onClick={onSwap}>
          Swap exercise
        </button>
        {!quick && (
          <button type="button" className="session-btn tool" disabled={disabled || pending}
            onClick={() => void run('skipSet', () => session.getState().skipSet())}>
            Skip set
          </button>
        )}
      </div>
      <ErrorLine error={error} />
    </>
  );
}
