import { useEffect, useRef, useState } from 'react';
import MatchMoves from '../../components/MatchMoves';
import type { Exercise, Local } from '../../db/types';
import { ValidationError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { useServices } from '../../services/container';
import { nameKey, type ImportDoc } from '../../services/import/parse';
import type { ExerciseChoice, ImportPlan } from '../../services/import/plan';
import SharedMoves from './SharedMoves';

interface Props {
  doc: ImportDoc; // one routine, from a friend's link
  onClose: () => void;
  onAdded: (message: string) => void;
}

export default function ReviewRoutine({ doc, onClose, onAdded }: Props) {
  const { importer, exercises } = useServices();
  const [routine] = doc.routines;
  const [library, setLibrary] = useState<Local<Exercise>[]>([]);
  const [choices, setChoices] = useState<ExerciseChoice>({});
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [unmatched, setUnmatched] = useState<{ key: string; name: string }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  // Also a ref: the second tap of a double tap arrives before React has re-rendered.
  const busy = useRef(false);

  useEffect(() => {
    let stale = false;
    Promise.all([importer.plan(doc, choices), exercises.list()])
      .then(([p, lib]) => {
        if (stale) return;
        setPlan(p);
        setLibrary(lib);
        setUnmatched((prev) => prev ?? p.newExercises.map(({ key, name }) => ({ key, name })));
      })
      .catch((err: unknown) => {
        logger.error('ReviewRoutine.plan', err);
        if (!stale) setError('Could not check this routine');
      });
    return () => { stale = true; };
  }, [importer, exercises, doc, choices]);

  async function add() {
    if (busy.current || !plan) return;
    busy.current = true;
    setWorking(true);
    setError(null);
    try {
      const { routineIds } = await importer.apply(doc, choices);
      logger.debug('ReviewRoutine.add', 'added a shared routine', { routineId: routineIds[0] });
      onAdded(`${plan.routines[0].savedName} added.${plan.weights[0].includes(0) ? ' Set your weights before you start.' : ''}`);
    } catch (err) {
      logger.error('ReviewRoutine.add', err);
      setError(err instanceof ValidationError ? err.message : "Couldn't add this routine. Try again.");
      setWorking(false);
      busy.current = false;
    }
  }

  const kindOf = (key: string): Exercise['kind'] =>
    routine.items.find((i) => nameKey(i.exercise) === key)?.seconds === null ? 'reps' : 'time';
  const optionsFor = (key: string) => library.filter((e) => e.kind === kindOf(key));
  const canMatch = plan !== null && unmatched !== null && unmatched.some((u) => optionsFor(u.key).length > 0);
  const problem = error ?? plan?.errors[0];

  return (
    <section className="routines example-detail">
      <button type="button" className="back-btn" onClick={onClose}><span className="chev" aria-hidden="true">‹</span>Routines</button>
      <h1>{routine.name}</h1>
      {plan && <SharedMoves routine={routine} weights={plan.weights[0]} />}
      {canMatch && (
        <details className="match-moves">
          <summary>Already have one of these moves?</summary>
          <MatchMoves unmatched={unmatched} choices={choices} onChoose={setChoices} optionsFor={optionsFor} plan={plan} />
        </details>
      )}
      {plan && (
        <button type="button" className="primary" disabled={working || plan.errors.length > 0} onClick={() => void add()}>
          {working ? 'Adding…' : 'Add to your routines'}
        </button>
      )}
      {problem && <p role="alert" className="form-error">{problem}</p>}
    </section>
  );
}
