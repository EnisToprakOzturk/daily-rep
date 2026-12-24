import { Navigate } from 'react-router-dom';
import { useStore } from 'zustand';
import { useServices } from '../../services/container';
import type { Mode } from '../../services/sessionStore';
import { useWakeLock } from '../../hooks/useWakeLock';
import SetView from './SetView';
import HoldView from './HoldView';
import RestView from './RestView';
import EndDialog from './EndDialog';
import SummaryView from './SummaryView';
import QuickPicker from './QuickPicker';
import PausedOverlay from './PausedOverlay';
import './SessionScreen.css';

function ActiveView({ mode }: { mode: Mode | null }) {
  const { session } = useServices();
  const step = useStore(session, (s) => s.steps[s.index]);

  switch (mode) {
    case 'set':
    case 'hold':
      if (!step) {
        // Should be impossible (store invariant), but a blank screen mid-workout is worse than a message.
        return (
          <div className="session">
            <p className="session-error" role="alert">No exercise to show. End the workout to save your sets.</p>
          </div>
        );
      }
      if (mode === 'hold') return <HoldView step={step} running />;
      return step.kind === 'reps' ? <SetView step={step} /> : <HoldView step={step} running={false} />;
    case 'rest':
      return <RestView />;
    case 'pick-exercise':
      return <QuickPicker />;
    default:
      return null;
  }
}

export default function SessionScreen() {
  const { session, beeper } = useServices();
  const mode = useStore(session, (s) => s.mode);
  const prevMode = useStore(session, (s) => s.prevMode);
  useWakeLock(mode !== 'idle' && mode !== 'summary');

  if (mode === 'idle') return <Navigate to="/" replace />;
  if (mode === 'summary') return <SummaryView />;
  // Any tap during the workout unlocks audio, so the countdown beeps can play later without one.
  // WHY click as well: for a finger, the browser may only count the end of the tap as permission to play sound.
  const unlock = () => beeper.unlock();
  if (mode === 'confirm-end') {
    // The workout stays visible (and its timers keep running) behind the confirmation.
    return (
      <div onPointerDownCapture={unlock} onClickCapture={unlock}>
        <ActiveView mode={prevMode} />
        <EndDialog />
      </div>
    );
  }
  return (
    <div onPointerDownCapture={unlock} onClickCapture={unlock}>
      <ActiveView mode={mode} />
      <PausedOverlay />
    </div>
  );
}
