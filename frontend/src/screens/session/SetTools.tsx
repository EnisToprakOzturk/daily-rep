import { useState } from 'react';
import { useStore } from 'zustand';
import { useServices } from '../../services/container';
import { useSessionAction } from './useSessionAction';
import ErrorLine from './ErrorLine';
import HowToSheet from './HowToSheet';
import type { Exercise } from '../../db/types';

// Small secondary actions, placed high on the screen on purpose: next to the big Done set button
// they were being hit by mistake.
interface Props { exercise: Exercise | null | undefined; onSwap(): void; disabled: boolean }

export default function SetTools({ exercise, onSwap, disabled }: Props) {
  const { session } = useServices();
  const quick = useStore(session, (s) => s.quick);
  const { pending, error, run } = useSessionAction('SetTools');
  const [reading, setReading] = useState(false);

  return (
    <>
      <div className="session-tools">
        {exercise?.notes.trim() && (
          <button type="button" className="session-btn tool" onClick={() => setReading(true)}>How to</button>
        )}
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
      {reading && exercise && <HowToSheet name={exercise.name} notes={exercise.notes} onClose={() => setReading(false)} />}
    </>
  );
}
