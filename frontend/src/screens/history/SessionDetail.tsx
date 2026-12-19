import { useEffect, useState } from 'react';
import { useServices } from '../../services/container';
import { NotFoundError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { toLocalDate } from '../../lib/dates';
import { withWeight } from '../../lib/weight';
import type { SetLog, WorkoutSession } from '../../db/types';
import { dayMonth, durationMinutes } from './format';
import { holdValue } from '../session/format';

interface Loaded {
  sets: SetLog[];
  exerciseNames: Map<string, string>;
  // routine_exercise_id -> planned exercise_id, for spotting swapped sets.
  plannedBySlot: Map<string, string>;
}

const DELETED = 'Deleted exercise';

function valueText(s: SetLog): string {
  // ?? null: rows synced before weight_kg existed lack the field.
  if (s.duration_seconds !== null) return withWeight(holdValue(s), s.weight_kg ?? null);
  return s.reps !== null ? withWeight(`${s.reps} reps`, s.weight_kg ?? null) : '—';
}

function targetText(s: SetLog): string {
  if (s.target_reps !== null) return `Target ${s.target_reps} reps`;
  if (s.target_seconds !== null) return `Target ${s.target_seconds}s`;
  return '';
}

export default function SessionDetail({ session, routineName, onBack }: { session: WorkoutSession; routineName: string; onBack: () => void }) {
  const services = useServices();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [sets, exercises] = await Promise.all([services.sessions.setsFor(session.id), services.exercises.list()]);
        const plannedBySlot = new Map<string, string>();
        if (session.routine_id !== null) {
          try {
            for (const item of (await services.routines.get(session.routine_id)).items) plannedBySlot.set(item.id, item.exercise_id);
          } catch (err) {
            // WHY: a routine deleted after the workout is expected; the sets are still worth showing, just without swap marks.
            if (!(err instanceof NotFoundError)) throw err;
          }
        }
        if (!cancelled) setLoaded({ sets, exerciseNames: new Map(exercises.map((e) => [e.id, e.name])), plannedBySlot });
      } catch (err) {
        logger.error('SessionDetail.load', err, { sessionId: session.id });
        if (!cancelled) setFailed(true);
      }
    })();
    return () => { cancelled = true; };
  }, [services, session]);

  const mins = durationMinutes(session.started_at, session.ended_at, session.paused_seconds ?? 0);
  return (
    <div className="session-detail">
      <button type="button" aria-label="Back" className="back-btn" onClick={onBack}><span className="chev" aria-hidden="true">‹</span>Back</button>
      <header className="detail-head">
        <h2>{routineName}</h2>
        <p className="muted">
          <span>{dayMonth(toLocalDate(session.started_at))}</span>
          {mins !== null && <span>{` · ${mins} min`}</span>}
        </p>
      </header>
      {failed && <p role="alert" className="history-error">Could not load this workout. Try again.</p>}
      {!failed && loaded === null && <p className="muted">Loading…</p>}
      {loaded !== null && loaded.sets.length === 0 && <p className="muted">No sets logged</p>}
      {loaded !== null && loaded.sets.length > 0 && (
        <ol className="history-card set-list">
          {loaded.sets.map((s) => {
            const planned = s.routine_exercise_id === null ? undefined : loaded.plannedBySlot.get(s.routine_exercise_id);
            const swapped = planned !== undefined && planned !== s.exercise_id;
            const target = targetText(s);
            return (
              <li key={s.id} className="set-item">
                <div className="history-row-plain">
                  <b>{loaded.exerciseNames.get(s.exercise_id) ?? DELETED}</b>
                  <span className="set-value">{valueText(s)}</span>
                </div>
                <div className="muted set-meta">
                  <span>Set {s.set_number}</span>
                  {target && <span> · {target}</span>}
                  {s.rest_taken_seconds !== null && <span> · Rest {s.rest_taken_seconds}s</span>}
                </div>
                {swapped && <div className="muted set-meta">swapped from {loaded.exerciseNames.get(planned) ?? DELETED}</div>}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
