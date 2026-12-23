import { useState } from 'react';
import { useStore } from 'zustand';
import { useServices } from '../../services/container';
import type { SessionStep } from '../../services/sequencer';
import SessionHeader from './SessionHeader';
import ExercisePhoto from './ExercisePhoto';
import NextLine from './NextLine';
import ErrorLine from './ErrorLine';
import SwapSheet from './SwapSheet';
import SetTools from './SetTools';
import WeightControl from './WeightControl';
import SetBars from './SetBars';
import { exerciseName, useExercise } from './exerciseHooks';
import { setLabel, targetLine } from './format';
import { useSessionAction } from './useSessionAction';

export default function SetView({ step }: { step: SessionStep }) {
  const { session } = useServices();
  const quick = useStore(session, (s) => s.quick);
  const next = useStore(session, (s) => s.steps[s.index + 1]);
  const ex = useExercise(step.exerciseId);
  const name = exerciseName(ex);
  const { pending, error, run } = useSessionAction('SetView');
  // Keyed by the step object so a swapped target or a new set re-seeds the counter.
  const [counter, setCounter] = useState<{ step: SessionStep; count: number }>({ step, count: step.targetReps ?? 0 });
  const count = counter.step === step ? counter.count : step.targetReps ?? 0;
  const setCount = (n: number) => setCounter({ step, count: Math.max(0, n) });
  const [swapping, setSwapping] = useState(false);
  const line = quick ? '' : targetLine(step, next === undefined);

  return (
    <div className="session">
      <SessionHeader />
      <ExercisePhoto className="session-photo" exerciseId={step.exerciseId} name={name} />
      <div className="session-title">
        <h1 className="session-name">{name}</h1>
        <p className="session-set">{setLabel(step)}</p>
      </div>
      <SetBars setNumber={step.setNumber} totalSets={step.totalSets} />
      {line && <p className="session-target">{line}</p>}
      <WeightControl exerciseId={step.exerciseId} disabled={pending} />
      <SetTools exercise={ex} onSwap={() => setSwapping(true)} disabled={pending} />
      <div className="rep-counter">
        <button type="button" className="counter-btn" aria-label="Decrease reps" disabled={count <= 0} onClick={() => setCount(count - 1)}>
          −
        </button>
        <output className="counter-value" aria-label="Reps">{count}</output>
        <button type="button" className="counter-btn" aria-label="Increase reps" onClick={() => setCount(count + 1)}>
          +
        </button>
      </div>
      <button
        type="button"
        className="session-btn primary"
        disabled={pending}
        onClick={() => void run('completeReps', () => session.getState().completeReps(count))}
      >
        {/* WHY: the button says exactly what it saves, so a mis-set counter is noticed before the tap. */}
        Log {count} {count === 1 ? 'rep' : 'reps'}
      </button>
      <ErrorLine error={error} />
      <NextLine step={next} quick={quick} restSeconds={step.restAfterSeconds} />
      {swapping && <SwapSheet step={step} onClose={() => setSwapping(false)} />}
    </div>
  );
}
