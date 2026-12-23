import { useCallback, useEffect, useRef, useState } from 'react';
import MuscleMap from '../../components/MuscleMap';
import { logger } from '../../lib/logger';
import { combineLevels, describeLevels } from '../../lib/muscles';
import { useServices } from '../../services/container';
import { nameKey } from '../../services/import/parse';
import { EXAMPLE_ROUTINES } from '../../services/starters/exampleRoutines';
import type { ExampleMove } from '../../services/starters/starterService';

function targetOf(m: ExampleMove): string {
  const target = `${m.sets} × ${m.target}${m.kind === 'time' ? ' s' : ''}${m.perSide ? ' per side' : ''}`;
  if (m.weightKg === null) return target;
  // A gym starter comes without a weight, because only the user knows theirs.
  return `${target} · ${m.weightKg === 0 ? 'set your weight' : `${m.weightKg} kg`}`;
}

interface Loaded { moves: ExampleMove[]; added: boolean; canAdd: boolean }

export default function ExampleDetail({ exampleKey, onClose }: { exampleKey: string; onClose: () => void }) {
  const { starters, routines, sync } = useServices();
  const example = EXAMPLE_ROUTINES.find((e) => e.key === exampleKey)!;
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  // Also a ref: the second click of a double click arrives before React has re-rendered.
  const busy = useRef(false);
  const addedText = useRef<HTMLParagraphElement>(null);
  const [justAdded, setJustAdded] = useState(false);
  // The Add button is gone by then, and the keyboard's place in the page with it.
  useEffect(() => {
    if (justAdded) addedText.current?.focus({ preventScroll: true });
  }, [justAdded]);

  const load = useCallback(async (isStale: () => boolean) => {
    try {
      const [moves, list, canAdd] = await Promise.all([starters.previewExample(exampleKey), routines.list(), starters.canAdd()]);
      if (!isStale()) setData({ moves, canAdd, added: list.some((r) => nameKey(r.name) === nameKey(example.name)) });
    } catch (err) {
      logger.error('ExampleDetail.load', err, { exampleKey });
      if (!isStale()) setError('Could not load this example');
    }
  }, [starters, routines, exampleKey, example.name]);

  // Again after each sync: the first one allows adding, and any can bring the user's own version of a move.
  useEffect(() => {
    let stale = false;
    const isStale = () => stale;
    void load(isStale);
    const stop = sync?.onStatus(({ state }) => {
      if (state === 'ok') void load(isStale);
    });
    return () => {
      stale = true;
      stop?.();
    };
  }, [load, sync]);

  async function add() {
    if (busy.current) return;
    busy.current = true;
    setWorking(true);
    setError(null);
    try {
      await starters.addExample(exampleKey);
      setData((prev) => prev && { ...prev, added: true });
      setJustAdded(true);
    } catch (err) {
      logger.error('ExampleDetail.add', err, { exampleKey });
      setError("Couldn't add this routine. Try again.");
    } finally {
      setWorking(false);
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
              <li key={m.name}>
                {m.notes ? (
                  <details>
                    <summary className="example-move"><span>{m.name}</span><span>{targetOf(m)}</span></summary>
                    <p className="example-notes">{m.notes}</p>
                  </details>
                ) : <div className="example-move"><span>{m.name}</span><span>{targetOf(m)}</span></div>}
              </li>
            ))}
          </ul>
          {data.moves.some((m) => m.notes) && <p className="example-wait">Tap a move to see how to do it.</p>}
          {data.added
            ? <p role="status" className="example-added" ref={addedText} tabIndex={-1}>Added to your routines</p>
            : <button type="button" className="primary" disabled={!data.canAdd || working}
              aria-describedby={data.canAdd ? undefined : 'example-wait'} onClick={() => void add()}>{working ? 'Adding…' : 'Add to your routines'}</button>}
          {!data.canAdd && !data.added && <p className="example-wait" id="example-wait">Sync with your PC first</p>}
        </>
      )}
      {error && <p role="alert" className="form-error">{error}</p>}
    </section>
  );
}
