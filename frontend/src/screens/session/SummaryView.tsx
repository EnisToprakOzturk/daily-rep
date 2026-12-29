import { useEffect, useRef, useState } from 'react';
import ShareButton from '../../components/ShareButton';
import SharePreview from '../../components/SharePreview';
import TrophyIcon from '../../components/TrophyIcon';
import { useStore } from 'zustand';
import { useNavigate } from 'react-router-dom';
import { useServices } from '../../services/container';
import { logger } from '../../lib/logger';
import type { Local, SetLog, WorkoutSession } from '../../db/types';
import { toLocalDate } from '../../lib/dates';
import { loadWorkoutPictures } from '../../services/pictures/loadWorkout';
import type { Picture } from '../../services/pictures/picture';
import ErrorLine from './ErrorLine';
import MuscleSummary from './MuscleSummary';
import { formatClock, groupBlocks, groupMoves, setsText, type MoveGroup } from './format';
import { useSessionAction } from './useSessionAction';
import { recordsBeatenIn, type BeatenRecord } from '../../services/progress/views';

interface MoveRow extends MoveGroup<Local<SetLog>> {
  name: string;
  swapped: boolean;
  supersetGroup: string | null;
}

interface Summary {
  session: Local<WorkoutSession> | null;
  durationS: number | null;
  sets: Local<SetLog>[];
  moves: MoveRow[];
}

function sum(values: (number | null)[]): number {
  return values.reduce<number>((acc, v) => acc + (v ?? 0), 0);
}

function MoveItem({ move, record }: { move: MoveRow; record: boolean }) {
  return (
    <li className="summary-row">
      <span className="summary-ex">{move.name}{record && <span className="trophy"> <TrophyIcon label="new record" /></span>}</span>
      {move.swapped && <span className="summary-swapped">swapped</span>}
      <span className="summary-val">{setsText(move.sets)}</span>
    </li>
  );
}

export default function SummaryView() {
  const services = useServices();
  const { session, sessions, routines, exercises, clock, progress } = services;
  const sessionId = useStore(session, (s) => s.sessionId);
  const endedAt = useStore(session, (s) => s.endedAt);
  const pausedMs = useStore(session, (s) => s.pausedMs);
  const navigate = useNavigate();
  const { pending, error, run } = useSessionAction('SummaryView');
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [records, setRecords] = useState<BeatenRecord[]>([]);
  const [pictures, setPictures] = useState<Picture[] | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);
  // A ref, not state: the second tap of a double tap arrives before React re-renders.
  const sharing = useRef(false);

  // Separate from the summary load: records are a bonus, and failing to derive them must never
  // hide the workout itself or block Save.
  useEffect(() => {
    if (!sessionId) return;
    let cancelled = false;
    progress.load({ includeSessionId: sessionId })
      .then((hs) => {
        const beaten = recordsBeatenIn(hs, sessionId);
        logger.debug('SummaryView.records', 'records derived', { sessionId, beaten: beaten.length });
        if (!cancelled) setRecords(beaten);
      })
      .catch((err: unknown) => logger.error('SummaryView.records', err, { sessionId }));
    return () => { cancelled = true; };
  }, [sessionId, progress]);
  const recordExercises = new Set(records.map((r) => r.exerciseId));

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

        // Planned exercise and superset per routine slot, to flag swaps and box supersets.
        // A deleted routine just loses the markers.
        const planned = new Map<string, { exerciseId: string; supersetGroup: string | null }>();
        if (row?.routine_id) {
          try {
            for (const item of (await routines.get(row.routine_id)).items) {
              planned.set(item.id, { exerciseId: item.exercise_id, supersetGroup: item.superset_group });
            }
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

        const moves = groupMoves(sets).map((g): MoveRow => {
          const slot = g.routineExerciseId ? planned.get(g.routineExerciseId) : undefined;
          return {
            ...g, name: names.get(g.exerciseId)!,
            swapped: slot !== undefined && slot.exerciseId !== g.exerciseId,
            supersetGroup: slot?.supersetGroup ?? null,
          };
        });
        if (!cancelled) setSummary({ session: row, durationS, sets, moves });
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

  async function share() {
    if (!summary?.session || sharing.current) return;
    sharing.current = true;
    setShareError(null);
    try {
      const minutes = summary.durationS === null ? null : Math.round(summary.durationS / 60);
      setPictures(await loadWorkoutPictures(services, summary.session, summary.sets, minutes));
    } catch (err) {
      logger.error('SummaryView.share', err, { sessionId });
      setShareError("Couldn't make the picture. Try again.");
    } finally {
      sharing.current = false;
    }
  }

  // In place of the summary, not a page of its own: the finished workout stays as it is, saved or not.
  if (pictures && summary?.session) {
    return (
      <div className="session">
        <SharePreview pictures={pictures} date={toLocalDate(summary.session.started_at)} onClose={() => setPictures(null)} />
      </div>
    );
  }

  const sets = summary?.sets ?? [];
  const repSets = sets.filter((s) => s.reps !== null);
  const holdSets = sets.filter((s) => s.duration_seconds !== null);
  const plannedReps = sum(repSets.map((s) => s.target_reps));
  // A per-side set held both sides, so it counts both times and twice the per-side target.
  const sides = (s: SetLog) => ((s.right_duration_seconds ?? null) === null ? 1 : 2);
  const plannedSecs = sum(holdSets.map((s) => (s.target_seconds === null ? null : s.target_seconds * sides(s))));
  const heldSecs = sum(holdSets.map((s) => (s.duration_seconds ?? 0) + (s.right_duration_seconds ?? 0)));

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
                <dt>{plannedReps > 0 ? 'Reps done / planned' : 'Reps'}</dt>
                <dd data-testid="summary-reps">
                  {plannedReps > 0 ? `${sum(repSets.map((s) => s.reps))} / ${plannedReps}` : sum(repSets.map((s) => s.reps))}
                </dd>
              </div>
            )}
            {holdSets.length > 0 && (
              <div>
                <dt>{plannedSecs > 0 ? 'Seconds held / planned' : 'Hold seconds'}</dt>
                <dd data-testid="summary-holds">
                  {plannedSecs > 0 ? `${heldSecs} / ${plannedSecs}` : heldSecs}
                </dd>
              </div>
            )}
          </dl>
          {records.length > 0 && (
            <p className="record-banner"><TrophyIcon /> {records.length} new {records.length === 1 ? 'record' : 'records'}</p>
          )}
          <ul className="summary-list" data-testid="summary-list">
            {groupBlocks(summary.moves, (m) => m.supersetGroup).map((block) => {
              const rows = block.map((m) => <MoveItem key={m.key} move={m} record={recordExercises.has(m.exerciseId)} />);
              if (block.length === 1) return rows;
              return (
                <li key={`ss|${block[0].key}`} className="superset-block" data-testid="superset-block">
                  <span className="superset-label">Superset</span>
                  <ul>{rows}</ul>
                </li>
              );
            })}
          </ul>
          {records.length > 0 && (
            <p className="summary-records" data-testid="summary-records">{records.map((r) => r.text).join(' · ')}</p>
          )}
          <MuscleSummary sets={summary.sets} />
        </>
      )}
      <ErrorLine error={error ?? shareError} />
      <div className="summary-actions">
        {summary?.session && sets.length > 0 && <ShareButton disabled={pending} onClick={() => void share()} />}
        <button type="button" className="session-btn primary" disabled={pending} onClick={() => void save()}>
          Save
        </button>
      </div>
    </div>
  );
}
