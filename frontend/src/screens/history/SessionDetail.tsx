import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useStore } from 'zustand';
import BackButton from '../../components/BackButton';
import DeleteWorkout from './DeleteWorkout';
import ShareButton from '../../components/ShareButton';
import SharePreview from '../../components/SharePreview';
import { loadWorkoutPictures } from '../../services/pictures/loadWorkout';
import type { Picture } from '../../services/pictures/picture';
import { useServices } from '../../services/container';
import { logger } from '../../lib/logger';
import { toLocalDate } from '../../lib/dates';
import { withWeight } from '../../lib/weight';
import type { SetLog, WorkoutSession } from '../../db/types';
import { draftOf, workoutMinutes } from '../../lib/workoutDraft';
import { useViewScroll } from '../../hooks/useViewScroll';
import { dayMonth } from './format';
import WorkoutEditor from './WorkoutEditor';
import type { PlannedSlot } from '../../db/repos/routineRepo';
import { groupBlocks, groupMoves, holdValue, setsText, type MoveGroup } from '../session/format';
import MuscleSummary from '../session/MuscleSummary';

interface Loaded {
  sets: SetLog[];
  exerciseNames: Map<string, string>;
  // By routine_exercise_id, for spotting swapped moves and supersets.
  plannedBySlot: Map<string, PlannedSlot>;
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

function MoveItem({ move, name, swappedFrom }: { move: MoveGroup; name: string; swappedFrom: string | null }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <button type="button" className="move-row" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="move-name">
          <b>{name}</b>
          {swappedFrom !== null && <span className="muted set-meta">swapped from {swappedFrom}</span>}
        </span>
        <span className="set-value">{setsText(move.sets)}</span>
        <span className="move-chev" aria-hidden="true">›</span>
      </button>
      {open && (
        <ul className="move-sets" aria-label={`${name} sets`}>
          {move.sets.map((s) => {
            const details = [targetText(s), s.rest_taken_seconds !== null ? `Rest ${s.rest_taken_seconds}s` : ''].filter(Boolean);
            return (
              <li key={s.id}>
                <span>Set {s.set_number}</span>
                <b>{valueText(s)}</b>
                <span>{details.join(' · ')}</span>
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}

function MoveList({ loaded }: { loaded: Loaded }) {
  const nameOf = (id: string) => loaded.exerciseNames.get(id) ?? DELETED;
  const slotOf = (m: MoveGroup) => (m.routineExerciseId === null ? undefined : loaded.plannedBySlot.get(m.routineExerciseId));
  return (
    <ul className="history-card move-list" data-testid="move-list">
      {groupBlocks(groupMoves(loaded.sets), (m) => slotOf(m)?.supersetGroup ?? null).map((block) => {
        const rows = block.map((m) => {
          const planned = slotOf(m)?.exerciseId;
          const swappedFrom = planned !== undefined && planned !== m.exerciseId ? nameOf(planned) : null;
          return <MoveItem key={m.key} move={m} name={nameOf(m.exerciseId)} swappedFrom={swappedFrom} />;
        });
        if (block.length === 1) return rows;
        return (
          <li key={`ss|${block[0].key}`} className="superset-block" data-testid="superset-block">
            <span className="superset-label">Superset</span>
            <ul>{rows}</ul>
          </li>
        );
      })}
    </ul>
  );
}

export default function SessionDetail({ session, routineName, onBack, onEdited }: {
  session: WorkoutSession; routineName: string; onBack: () => void; onEdited: (session: WorkoutSession) => void;
}) {
  const services = useServices();
  const isOpen = useStore(services.session, (s) => s.sessionId === session.id);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [pictures, setPictures] = useState<Picture[] | null>(null);
  const [shareError, setShareError] = useState(false);
  // A ref, not state: the second tap of a double tap arrives before React re-renders.
  const sharing = useRef(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [sets, exerciseNames, plannedBySlot] = await Promise.all([
          services.sessions.setsFor(session.id),
          services.exercises.namesEver(),
          session.routine_id !== null ? services.routines.plannedEver(session.routine_id) : new Map<string, PlannedSlot>(),
        ]);
        if (!cancelled) setLoaded({ sets, exerciseNames, plannedBySlot });
      } catch (err) {
        logger.error('SessionDetail.load', err, { sessionId: session.id });
        if (!cancelled) setFailed(true);
      }
    })();
    return () => { cancelled = true; };
  }, [services, session]);

  const [editing, setEditing] = useState(false);
  const rememberScroll = useViewScroll(editing);
  const mins = workoutMinutes(session);
  const sets = loaded?.sets ?? [];

  async function share() {
    if (sharing.current) return;
    sharing.current = true;
    setShareError(false);
    try {
      setPictures(await loadWorkoutPictures(services, session, sets, mins));
    } catch (err) {
      logger.error('SessionDetail.share', err, { sessionId: session.id });
      setShareError(true);
    } finally {
      sharing.current = false;
    }
  }

  if (pictures) return <SharePreview pictures={pictures} date={toLocalDate(session.started_at)} onClose={() => setPictures(null)} />;
  if (editing && loaded) {
    return (
      <WorkoutEditor title="Edit workout" subtitle={`${routineName} · ${dayMonth(toLocalDate(session.started_at))}`}
        initial={draftOf(session, loaded.sets)} nameOf={(id) => loaded.exerciseNames.get(id) ?? DELETED}
        supersetOf={(m) => (m.routineExerciseId === null ? null : loaded.plannedBySlot.get(m.routineExerciseId)?.supersetGroup ?? null)}
        onSave={async (draft) => {
          const saved = await services.workouts.saveEdit(session.id, draft);
          setLoaded(null);
          setEditing(false);
          // A copy, so the page loads the sets again also when only they changed.
          onEdited({ ...saved });
        }}
        onClose={() => setEditing(false)} />
    );
  }
  return (
    <div className="session-detail">
      <div className="screen-top">
        <BackButton onClick={onBack}>Back</BackButton>
        {sets.length > 0 && (
          <div className="screen-actions">
            {session.ended_at !== null && !isOpen && (
              <button type="button" className="edit-btn" onClick={() => { rememberScroll(); setEditing(true); }}>Edit</button>
            )}
            <ShareButton onClick={() => void share()} />
          </div>
        )}
      </div>
      {shareError && <p role="alert" className="history-error">Couldn&apos;t make the picture. Try again.</p>}
      <header className="detail-head">
        <h2>{routineName}</h2>
        <p className="muted">
          <span>{dayMonth(toLocalDate(session.started_at))}</span>
          {mins !== null && <span>{` · ${mins} min`}</span>}
          {session.ended_at === null && <span> · not saved</span>}
        </p>
      </header>
      {failed && <p role="alert" className="history-error">Could not load this workout. Try again.</p>}
      {!failed && loaded === null && <p className="muted">Loading…</p>}
      {loaded !== null && loaded.sets.length === 0 && <p className="muted">No sets logged</p>}
      {loaded !== null && loaded.sets.length > 0 && (
        <>
          <MoveList loaded={loaded} />
          <MuscleSummary sets={loaded.sets} />
        </>
      )}
      {/* The live workout screen still writes to an open workout, so it is finished there, not deleted here. */}
      {isOpen && <Link to="/session" className="session-btn primary detail-resume">Resume workout</Link>}
      {loaded !== null && !isOpen && (
        <DeleteWorkout sessionId={session.id} setCount={loaded.sets.length} onDeleted={onBack} />
      )}
    </div>
  );
}
