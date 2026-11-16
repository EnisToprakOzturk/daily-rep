import { useEffect, useState } from 'react';
import { withWeight } from '../../lib/weight';
import { useStore } from 'zustand';
import { useNavigate } from 'react-router-dom';
import { useServices } from '../../services/container';
import { logger } from '../../lib/logger';
import type { Local, SetLog } from '../../db/types';
import ErrorLine from './ErrorLine';
import { formatClock } from './format';
import { useSessionAction } from './useSessionAction';

interface SummaryRow {
  set: Local<SetLog>;
  name: string;
  swapped: boolean;
}

interface Summary {
  durationS: number | null;
  rows: SummaryRow[];
}

function sum(values: (number | null)[]): number {
  return values.reduce<number>((acc, v) => acc + (v ?? 0), 0);
}

export default function SummaryView() {
  const services = useServices();
  const { session, sessions, routines, exercises, clock } = services;
  const sessionId = useStore(session, (s) => s.sessionId);
  const endedAt = useStore(session, (s) => s.endedAt);
  const pausedMs = useStore(session, (s) => s.pausedMs);
  const navigate = useNavigate();
  const { pending, error, run } = useSessionAction('SummaryView');
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!sessionId) return;
    let cancelled = false;
    (async () => {
      try {
        const sets = (await sessions.setsFor(sessionId)).sort((a, b) => a.completed_at.localeCompare(b.completed_at));
        const row = (await sessions.list()).find((s) => s.id === sessionId) ?? null;
        // Same end instant that save() stamps as ended_at, so the summary and history agree.
        const end = endedAt ? Date.parse(endedAt) : clock();
        // Paused time is left out, matching paused_seconds that save() stores.
        const durationS = row ? Math.max(0, end - Date.parse(row.started_at) - pausedMs) / 1000 : null;

        // Planned exercise per routine slot, to flag swaps. A deleted routine just loses the markers.
        const planned = new Map<string, string>();
        if (row?.routine_id) {
          try {
            for (const item of (await routines.get(row.routine_id)).items) planned.set(item.id, item.exercise_id);
          } catch (err) {
            logger.debug('SummaryView.load', 'routine unavailable; swap markers omitted', { routineId: row.routine_id, err: String(err) });
          }
        }

        const names = new Map<string, string>();
        for (const id of new Set(sets.map((s) => s.exercise_id))) {
          try {
            names.set(id, (await exercises.get(id)).name);
          } catch (err) {
            logger.debug('SummaryView.load', 'exercise unavailable', { id, err: String(err) });
            names.set(id, 'Unknown exercise');
          }
        }

        const rows = sets.map((set) => {
          const plannedId = set.routine_exercise_id ? planned.get(set.routine_exercise_id) : undefined;
          return { set, name: names.get(set.exercise_id)!, swapped: plannedId !== undefined && plannedId !== set.exercise_id };
        });
        if (!cancelled) setSummary({ durationS, rows });
      } catch (err) {
        logger.error('SummaryView.load', err, { sessionId });
        if (!cancelled) setLoadError('Could not load the workout summary. Your sets are still saved.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sessionId, endedAt, pausedMs, sessions, routines, exercises, clock]);

  async function save() {
    const ok = await run('save', () => session.getState().save());
    if (ok) navigate('/', { replace: true });
  }

  const sets = summary?.rows.map((r) => r.set) ?? [];
  const repSets = sets.filter((s) => s.reps !== null);
  const holdSets = sets.filter((s) => s.duration_seconds !== null);
  const plannedReps = sum(repSets.map((s) => s.target_reps));
  const plannedSecs = sum(holdSets.map((s) => s.target_seconds));

  return (
    <div className="session summary">
      <h1 className="session-name">Workout complete</h1>
      {loadError && <p className="session-error" role="alert">{loadError}</p>}
      {summary && (
        <>
          <dl className="summary-stats">
            <div>
              <dt>Duration</dt>
              <dd>{summary.durationS === null ? '–' : formatClock(summary.durationS)}</dd>
            </div>
            <div>
              <dt>Sets done</dt>
              <dd data-testid="summary-sets">{sets.length}</dd>
            </div>
            {repSets.length > 0 && (
              <div>
                <dt>{plannedReps > 0 ? 'Reps (actual / planned)' : 'Reps'}</dt>
                <dd data-testid="summary-reps">
                  {plannedReps > 0 ? `${sum(repSets.map((s) => s.reps))} / ${plannedReps}` : sum(repSets.map((s) => s.reps))}
                </dd>
              </div>
            )}
            {holdSets.length > 0 && (
              <div>
                <dt>{plannedSecs > 0 ? 'Hold seconds (actual / planned)' : 'Hold seconds'}</dt>
                <dd data-testid="summary-holds">
                  {plannedSecs > 0
                    ? `${sum(holdSets.map((s) => s.duration_seconds))} / ${plannedSecs}`
                    : sum(holdSets.map((s) => s.duration_seconds))}
                </dd>
              </div>
            )}
          </dl>
          <ul className="summary-list">
            {summary.rows.map(({ set, name, swapped }) => (
              <li key={set.id}>
                <span className="summary-ex">{name}</span>
                {swapped && <span className="summary-swapped">swapped</span>}
                <span className="summary-val">{withWeight(set.reps !== null ? `${set.reps} reps` : `${set.duration_seconds ?? 0}s`, set.weight_kg ?? null)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <ErrorLine error={error} />
      <button type="button" className="session-btn primary summary-save" disabled={pending} onClick={() => void save()}>
        Save
      </button>
    </div>
  );
}
