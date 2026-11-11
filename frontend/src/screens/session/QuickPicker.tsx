import { useStore } from 'zustand';
import { useServices } from '../../services/container';
import SessionHeader from './SessionHeader';
import ExerciseSearchList from './ExerciseSearchList';
import ErrorLine from './ErrorLine';
import { useSessionAction } from './useSessionAction';

export default function QuickPicker() {
  const { session } = useServices();
  const logged = useStore(session, (s) => s.loggedSetCount);
  const { pending, error, run } = useSessionAction('QuickPicker');

  return (
    <div className="session">
      <SessionHeader />
      <h1 className="session-name">Pick an exercise</h1>
      <ErrorLine error={error} />
      <ExerciseSearchList
        disabled={pending}
        onPick={(ex) => void run('pickQuickExercise', () => session.getState().pickQuickExercise(ex.id))}
      />
      {logged > 0 && (
        <button
          type="button"
          className="session-btn ghost"
          disabled={pending}
          onClick={() => void run('finishQuick', () => session.getState().finishQuick())}
        >
          Finish
        </button>
      )}
    </div>
  );
}
