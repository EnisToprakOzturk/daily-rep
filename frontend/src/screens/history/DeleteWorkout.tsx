import { useState } from 'react';
import { useServices } from '../../services/container';
import { logger } from '../../lib/logger';

interface Props {
  sessionId: string;
  setCount: number;
  onDeleted: () => void;
}

export default function DeleteWorkout({ sessionId, setCount, onDeleted }: Props) {
  const { workouts } = useServices();
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  const close = () => {
    if (pending) return;
    setAsking(false);
    setFailed(false);
  };

  async function remove() {
    setPending(true);
    setFailed(false);
    try {
      await workouts.remove(sessionId);
      onDeleted();
    } catch (err) {
      logger.error('DeleteWorkout.remove', err, { sessionId });
      setFailed(true);
      setPending(false);
    }
  }

  return (
    <>
      <button type="button" className="session-btn danger detail-delete" onClick={() => setAsking(true)}>Delete workout</button>
      {asking && (
        // A mis-tap outside the dialog must never delete, so the backdrop means "Keep workout".
        <div className="dialog-backdrop" onClick={close}>
          <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="delete-workout-title" onClick={(e) => e.stopPropagation()}>
            <h2 id="delete-workout-title" className="dialog-title">Delete this workout?</h2>
            <p className="dialog-sub">{`${setCount} ${setCount === 1 ? 'set' : 'sets'}. This can't be undone.`}</p>
            {failed && <p role="alert" className="history-error">Couldn&apos;t delete the workout. Try again.</p>}
            <button type="button" className="session-btn primary" autoFocus disabled={pending} onClick={close}>Keep workout</button>
            <button type="button" className="session-btn danger" disabled={pending} onClick={() => void remove()}>Yes, delete</button>
          </div>
        </div>
      )}
    </>
  );
}
