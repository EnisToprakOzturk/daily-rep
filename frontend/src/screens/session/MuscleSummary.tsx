import { useEffect, useMemo, useState } from 'react';
import MuscleMap from '../../components/MuscleMap';
import type { Exercise, SetLog } from '../../db/types';
import { logger } from '../../lib/logger';
import { muscleName } from '../../lib/muscles';
import { useServices } from '../../services/container';
import { setsPerMuscle } from '../../services/muscles';

// Loads its own exercises: like records, this is a bonus, and failing must never hide the workout or block Save.
export default function MuscleSummary({ sets }: { sets: SetLog[] }) {
  const { exercises } = useServices();
  const [byId, setById] = useState<Map<string, Exercise>>(new Map());

  useEffect(() => {
    let cancelled = false;
    // Deleted moves too: a past workout still trained their muscles.
    exercises.listEver()
      .then((list) => { if (!cancelled) setById(new Map(list.map((e) => [e.id, e]))); })
      .catch((err: unknown) => logger.error('MuscleSummary.load', err, { sets: sets.length }));
    return () => { cancelled = true; };
  }, [exercises, sets]);

  const { rows, levels } = useMemo(() => setsPerMuscle(sets, byId), [sets, byId]);
  if (rows.length === 0) return null;
  return (
    <section className="summary-muscle-section">
      <h2>Muscles you trained most</h2>
      <MuscleMap levels={levels} />
      <ul className="summary-list" data-testid="summary-muscles">
        {rows.map((r) => (
          <li key={r.key} className="summary-row">
            <span className="summary-muscle">{muscleName(r.key)}</span>
            <span className="summary-muscle-moves">{r.moves.join(', ')}</span>
            <span className="summary-muscle-sets">{r.sets} {r.sets === 1 ? 'set' : 'sets'}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
