import { useEffect, useRef, useState } from 'react';
import MuscleMap from '../../components/MuscleMap';
import { logger } from '../../lib/logger';
import { combineLevels, describeLevels } from '../../lib/muscles';
import { useServices } from '../../services/container';
import { nameKey } from '../../services/import/parse';
import { EXAMPLE_ROUTINES } from '../../services/starters/exampleRoutines';
import type { ExampleMove } from '../../services/starters/starterService';

function targetOf(m: ExampleMove): string {
  const target = `${m.sets} × ${m.target}${m.kind === 'time' ? ' s' : ''}${m.perSide ? ' per side' : ''}`;
  return m.weightKg === null ? target : `${target} · ${m.weightKg} kg`;
}

interface Loaded { moves: ExampleMove[]; added: boolean; canAdd: boolean }

export default function ExampleDetail({ exampleKey, onClose }: { exampleKey: string; onClose: () => void }) {
  const { starters, routines } = useServices();
  const example = EXAMPLE_ROUTINES.find((e) => e.key === exampleKey)!;
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  // A ref, not state: the second click of a double click arrives before React has re-rendered.
  const busy = useRef(false);

  useEffect(() => {
    let stale = false;
    Promise.all([starters.previewExample(exampleKey), routines.list(), starters.canAdd()])
      .then(([moves, list, canAdd]) => {
        if (!stale) setData({ moves, canAdd, added: list.some((r) => nameKey(r.name) === nameKey(example.name)) });
      })
      .catch((err: unknown) => {
        logger.error('ExampleDetail.load', err, { exampleKey });
        if (!stale) setError('Could not load this example');
      });
    return () => { stale = true; };
  }, [starters, routines, exampleKey, example.name]);

  async function add() {
    if (busy.current) return;
    busy.current = true;
    setError(null);
    try {
      await starters.addExample(exampleKey);
      setData((prev) => prev && { ...prev, added: true });
    } catch (err) {
      logger.error('ExampleDetail.add', err, { exampleKey });
      setError("Couldn't add this routine. Try again.");
    } finally {
      busy.current = false;
    }
  }

  const levels = combineLevels(data?.moves.map((m) => m.levels) ?? []);
  return (
    <section className="routines example-detail">
      <button type="button" className="back-btn" onClick={onClose}><span className="chev" aria-hidden="true">‹</span>Routines</button>
      <h1>{example.name}</h1>
      <p className="example-info">{example.info} · {example.rest} s rest between sets</p>
      {data && (
        <>
          <MuscleMap levels={levels} />
          <p className="muscle-summary">{describeLevels(levels)}</p>
          <ul className="routine-list">
            {data.moves.map((m) => (
              <li key={m.name} className="example-move"><span>{m.name}</span><span>{targetOf(m)}</span></li>
            ))}
          </ul>
          {data.added
            ? <p role="status" className="example-added">Added to your routines</p>
            : <button type="button" className="primary" disabled={!data.canAdd} onClick={() => void add()}>Add to your routines</button>}
          {!data.canAdd && !data.added && <p className="example-wait">Sync with your PC first</p>}
        </>
      )}
      {error && <p role="alert" className="form-error">{error}</p>}
    </section>
  );
}
