import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { useServices } from '../../services/container';
import { restRemainingMs } from '../../services/timer';
import SessionHeader from './SessionHeader';
import ExercisePhoto from './ExercisePhoto';
import ErrorLine from './ErrorLine';
import SwapSheet from './SwapSheet';
import RemainingSheet, { RemainingButton } from './ComingUp';
import { exerciseName, useExercise } from './exerciseHooks';
import { formatClock, setLabel, targetText } from './format';
import { useNow } from './useNow';
import { useSessionAction } from './useSessionAction';
import { canUndo } from '../../services/sessionStore';
import { useCountdownBeeps } from './useCountdownBeeps';

const UNDO_ARM_MS = 3000;
// A second tap sooner than this is a double-tap or a bump, not a decision.
const UNDO_MIN_GAP_MS = 400;

export default function RestView() {
  const { session, clock } = useServices();
  const rest = useStore(session, (s) => s.rest);
  const pausedAt = useStore(session, (s) => s.pausedAt);
  const quick = useStore(session, (s) => s.quick);
  const undoable = useStore(session, canUndo);
  // steps[index] is the upcoming step during rest (store invariant); absent in a quick workout.
  const upcoming = useStore(session, (s) => s.steps[s.index]);
  const steps = useStore(session, (s) => s.steps);
  const index = useStore(session, (s) => s.index);
  // While paused the timer shows the moment the pause began, so it never visibly runs on.
  const now = useNow(clock, rest !== null && pausedAt === null);
  const ex = useExercise(upcoming?.exerciseId);
  const name = exerciseName(ex);
  const { pending, error, run } = useSessionAction('RestView');
  const [swapping, setSwapping] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const left = steps.slice(index);
  // Undo is two taps: the first arms it for UNDO_ARM_MS, so a stray tap mid-rest can never delete a set.
  const [undoArmedAt, setUndoArmedAt] = useState<number | null>(null);
  const undoArmed = undoArmedAt !== null && now - undoArmedAt < UNDO_ARM_MS;
  const tapUndo = () => {
    const at = clock();
    if (undoArmedAt !== null && at - undoArmedAt < UNDO_MIN_GAP_MS) return;
    if (undoArmedAt !== null && at - undoArmedAt < UNDO_ARM_MS) {
      setUndoArmedAt(null);
      call('undoLastSet', () => session.getState().undoLastSet());
    } else {
      setUndoArmedAt(at);
    }
  };

  const remaining = rest ? restRemainingMs(rest, pausedAt ?? now) : 0;
  const done = remaining <= 0;
  // ceil while counting down so "0:00" only shows at the real end; overtime (quick only) counts whole seconds up.
  const display = done ? `+${formatClock(Math.floor(-remaining / 1000))}` : formatClock(Math.ceil(remaining / 1000));
  const call = (action: string, fn: () => unknown) => void run(action, fn);
  const nextSet = () => call('nextSet', () => session.getState().nextSet());

  // A routine rest moves on by itself. `now` is a dependency on purpose: if the call was refused
  // (another action still running), the next tick tries again instead of leaving the rest stuck at 0.
  useCountdownBeeps(done ? null : Math.ceil(remaining / 1000), pausedAt === null);

  // Never while the swap sheet is open: switching screens would throw away a half-made choice.
  const autoAdvance = !quick && done && rest !== null && pausedAt === null && !swapping;
  useEffect(() => {
    if (autoAdvance) void run('finishRest', () => session.getState().finishRest());
  }, [autoAdvance, now, run, session]);

  return (
    <div className={done ? 'session session-rest done' : 'session session-rest'} data-testid="rest-view">
      <SessionHeader />
      {/* Kept apart from the action row, top right, so thumbs reaching for Next set don't land on it. */}
      {undoable && (
        <button type="button" className={undoArmed ? 'undo-btn armed' : 'undo-btn'} disabled={pending} onClick={tapUndo}>
          {undoArmed ? 'Tap again to undo' : 'Undo set'}
        </button>
      )}
      <p className="rest-label">Rest</p>
      <div className="rest-timer" role="timer" aria-live="off">{display}</div>
      <div className="rest-actions">
        <button type="button" className="session-btn rest-btn" disabled={pending} onClick={() => call('extendRest', () => session.getState().extendRest())}>
          +15s
        </button>
        {!quick && (
          <button type="button" className="session-btn rest-btn" disabled={pending} onClick={nextSet}>
            Skip
          </button>
        )}
      </div>
      <ErrorLine error={error} />
      {quick ? (
        <div className="rest-quick">
          <button type="button" className="session-btn primary" disabled={pending} onClick={nextSet}>
            Next set
          </button>
          <button type="button" className="session-btn rest-btn" disabled={pending} onClick={() => call('quickNextExercise', () => session.getState().quickNextExercise())}>
            Next exercise
          </button>
          <button type="button" className="session-btn rest-btn" disabled={pending} onClick={() => call('finishQuick', () => session.getState().finishQuick())}>
            Finish
          </button>
        </div>
      ) : upcoming ? (
        <section className="rest-next" aria-label="Up next">
          {/* Up here, not below the photo: photo and name change height per move, and pushed the button off small screens. */}
          <div className="rest-next-head">
            <p className="rest-label">Up next</p>
            <RemainingButton left={left} onOpen={() => setListOpen(true)} />
          </div>
          <ExercisePhoto className="rest-photo" exerciseId={upcoming.exerciseId} name={name} />
          <h2 className="rest-next-name">{name}</h2>
          <p className="rest-next-detail">{`${setLabel(upcoming)} · ${targetText(upcoming)}`}</p>
          <button type="button" className="session-btn rest-btn" disabled={pending} onClick={() => setSwapping(true)}>
            Swap exercise
          </button>
        </section>
      ) : null}
      {/* Doesn't hold up the workout like swapping does: when the rest ends, the next set comes up. */}
      {listOpen && upcoming && <RemainingSheet left={left} onClose={() => setListOpen(false)} />}
      {swapping && upcoming && <SwapSheet step={upcoming} onClose={() => setSwapping(false)} />}
    </div>
  );
}
