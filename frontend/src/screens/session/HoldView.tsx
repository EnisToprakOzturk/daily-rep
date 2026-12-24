import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { useServices } from '../../services/container';
import type { SessionStep } from '../../services/sequencer';
import { holdPhase } from '../../services/timer';
import SessionHeader from './SessionHeader';
import SetBars from './SetBars';
import ExercisePhoto from './ExercisePhoto';
import NextLine from './NextLine';
import ErrorLine from './ErrorLine';
import SwapSheet from './SwapSheet';
import SetTools from './SetTools';
import WeightControl from './WeightControl';
import { exerciseName, useExercise } from './exerciseHooks';
import { formatClock, setLabel, targetLine } from './format';
import { useNow } from './useNow';
import { useSessionAction } from './useSessionAction';
import { useCountdownBeeps, usePrepareSound } from './useCountdownBeeps';

function HoldTimer({ target, onTarget }: { target: number | null; onTarget: () => void }) {
  const { session, clock, beeper } = useServices();
  const hold = useStore(session, (s) => s.hold);
  const pausedAt = useStore(session, (s) => s.pausedAt);
  const mode = useStore(session, (s) => s.mode);
  const now = useNow(clock, hold !== null && pausedAt === null);
  const phase = hold ? holdPhase(hold, pausedAt ?? now) : null;
  useCountdownBeeps(phase?.phase === 'countdown' ? phase.secondsLeft : null, pausedAt === null);
  // The chime at the target needs working sound too.
  usePrepareSound(phase?.phase === 'holding' && target !== null ? target - phase.elapsedMs / 1000 : null, pausedAt === null);

  // No target (quick workout) means the owner decides when to stop, so it never ends by itself.
  // Not while the End dialog is open (the timer stays mounted behind it): the owner hasn't decided yet,
  // and Cancel brings mode back to 'hold', which fires this then.
  const reached = mode === 'hold' && hold !== null && pausedAt === null && target !== null
    && phase?.phase === 'holding' && phase.elapsedMs >= target * 1000;
  // Keyed by the hold's start so a re-render or StrictMode's double effect can't end the same hold twice.
  const endedFor = useRef<number | null>(null);
  useEffect(() => {
    if (!reached || endedFor.current === hold.startedAt) return;
    endedFor.current = hold.startedAt;
    // A locked phone catches up on wake: the set still saves the target, but a late chime would only confuse.
    if (document.visibilityState === 'visible') beeper.done();
    onTarget();
  }, [reached, hold, beeper, onTarget]);
  if (!phase) return null;

  if (phase.phase === 'countdown') {
    return (
      <div className="hold-timer countdown" role="timer" aria-live="off">
        {phase.secondsLeft}
      </div>
    );
  }
  const elapsedS = Math.floor(phase.elapsedMs / 1000);
  const over = target !== null && phase.elapsedMs > target * 1000;
  const pct = target ? Math.min(100, (phase.elapsedMs / (target * 1000)) * 100) : 0;
  return (
    <>
      <div className="hold-timer" role="timer" aria-live="off">{formatClock(elapsedS)}</div>
      {/* A quick workout has no target, so there is nothing to make progress toward. */}
      {target !== null && (
        <div
          className={over ? 'hold-bar over-target' : 'hold-bar'}
          role="progressbar"
          aria-label="Hold progress"
          aria-valuemin={0}
          aria-valuemax={target}
          aria-valuenow={Math.min(elapsedS, target)}
        >
          <i style={{ width: `${pct}%` }} />
        </div>
      )}
    </>
  );
}

export default function HoldView({ step, running }: { step: SessionStep; running: boolean }) {
  const { session } = useServices();
  const quick = useStore(session, (s) => s.quick);
  const next = useStore(session, (s) => s.steps[s.index + 1]);
  const leftSeconds = useStore(session, (s) => s.leftSeconds);
  const ex = useExercise(step.exerciseId);
  const name = exerciseName(ex);
  const { pending, error, run } = useSessionAction('HoldView');
  const [swapping, setSwapping] = useState(false);
  const line = quick ? '' : targetLine(step, next === undefined);
  const finish = useCallback(() => void run('finishHold', () => session.getState().finishHold()), [run, session]);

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
      {step.perSide && (
        <p className="session-side">{leftSeconds === null ? 'Left side' : 'Right side'}</p>
      )}
      <WeightControl exerciseId={step.exerciseId} disabled={pending} />
      {running ? (
        <>
          <HoldTimer target={step.targetSeconds} onTarget={finish} />
          <button
            type="button"
            className="session-btn stop"
            disabled={pending}
            onClick={() => void run('stopHold', () => session.getState().stopHold())}
          >
            Stop
          </button>
        </>
      ) : (
        <>
          <SetTools exercise={ex} onSwap={() => setSwapping(true)} disabled={pending} />
          <button
            type="button"
            className="session-btn primary start"
            aria-label="Start hold"
            disabled={pending}
            onClick={() => void run('startHold', () => session.getState().startHold())}
          >
            Start
          </button>
        </>
      )}
      <ErrorLine error={error} />
      <NextLine step={next} quick={quick} restSeconds={step.restAfterSeconds} />
      {swapping && <SwapSheet step={step} onClose={() => setSwapping(false)} />}
    </div>
  );
}
