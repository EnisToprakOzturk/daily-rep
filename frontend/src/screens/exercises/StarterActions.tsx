import { useCallback, useEffect, useRef, useState } from 'react';
import { useServices } from '../../services/container';
import type { StarterStatus } from '../../services/starters/starterService';
import type { Exercise, Local } from '../../db/types';
import { ValidationError } from '../../lib/errors';
import { logger } from '../../lib/logger';

interface Props {
  /** The list on screen; a new one means the counts may have changed. */
  moves: Local<Exercise>[];
  onChanged: () => Promise<void>;
}

const kept = (n: number) => (n === 0 ? '' : ` ${n} you already have ${n === 1 ? 'is' : 'are'} kept.`);
const count = (n: number) => `${n} ${n === 1 ? 'move' : 'moves'}`;

// Each button is only there while it has something to do.
export default function StarterActions({ moves, onChanged }: Props) {
  const { starters } = useServices();
  const [state, setState] = useState<(StarterStatus & { canAdd: boolean }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const doneText = useRef<HTMLParagraphElement>(null);
  // Also a ref: the second click of a double click arrives before React has re-rendered.
  const busy = useRef(false);

  const load = useCallback(async (isStale: () => boolean = () => false) => {
    try {
      const [status, canAdd] = await Promise.all([starters.status(), starters.canAdd()]);
      if (!isStale()) setState({ ...status, canAdd });
    } catch (err) {
      logger.error('StarterActions.load', err);
    }
  }, [starters]);

  useEffect(() => {
    let stale = false;
    void load(() => stale);
    return () => {
      stale = true;
    };
  }, [load, moves]);

  // The tapped button is gone by now, and the keyboard's place in the page with it.
  useEffect(() => {
    if (done) doneText.current?.focus({ preventScroll: true });
  }, [done]);

  async function run(question: string, action: () => Promise<number>, result: (n: number) => string, failed: string) {
    if (busy.current) return;
    busy.current = true;
    setError(null);
    setDone(null);
    try {
      if (!window.confirm(question)) return;
      setWorking(true);
      const changed = await action();
      await onChanged();
      await load();
      setDone(result(changed));
    } catch (err) {
      logger.error('StarterActions.run', err, { question });
      setError(err instanceof ValidationError ? err.message : failed);
    } finally {
      setWorking(false);
      busy.current = false;
    }
  }

  if (!state || (state.missing === 0 && state.fillable === 0 && !done)) return null;
  const why = state.canAdd ? undefined : 'starter-wait';
  return (
    <div className="starter-actions">
      {state.missing > 0 && (
        <button type="button" disabled={!state.canAdd || working} aria-describedby={why}
          onClick={() => void run(`Add ${count(state.missing)}?${kept(state.present)}`, starters.addMissing, (n) => `Added ${count(n)}`, "Couldn't add the moves. Try again.")}>
          Add starter moves
        </button>
      )}
      {state.fillable > 0 && (
        <button type="button" disabled={!state.canAdd || working} aria-describedby={why}
          onClick={() => void run(`Set muscles on ${state.fillable} of your moves?`, starters.fillMuscles, (n) => `Set muscles on ${count(n)}`, "Couldn't set the muscles. Try again.")}>
          Fill in muscles
        </button>
      )}
      {!state.canAdd && <p id="starter-wait">Sync with your PC first</p>}
      {working && <p role="status">One moment…</p>}
      {done && <p role="status" ref={doneText} tabIndex={-1}>{done}</p>}
      {error && <p role="alert" className="form-error">{error}</p>}
    </div>
  );
}
