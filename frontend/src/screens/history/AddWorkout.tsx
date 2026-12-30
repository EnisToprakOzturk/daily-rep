import { useEffect, useState } from 'react';
import BackButton from '../../components/BackButton';
import type { Exercise, LocalDate, Routine, RoutineExercise } from '../../db/types';
import { useToday } from '../../hooks/useToday';
import { logger } from '../../lib/logger';
import { draftFromRoutine, EMPTY_DRAFT, type WorkoutDraft } from '../../lib/workoutDraft';
import { useServices, type AppServices } from '../../services/container';
import { nextRoutine } from '../../services/rotation';
import WorkoutEditor from './WorkoutEditor';

interface Options { routines: Routine[]; items: Map<string, RoutineExercise[]>; exercises: Map<string, Exercise>; suggested: string | null }

// Everything at once: a personal library is small, and picking another routine then needs no waiting.
async function loadOptions({ routines, sessions, exercises }: AppServices): Promise<Options> {
  const [list, last, library] = await Promise.all([routines.list(), sessions.lastRoutineSession(), exercises.listEver()]);
  const items = await Promise.all(list.map(async (r) => [r.id, (await routines.get(r.id)).items] as const));
  return {
    routines: list, items: new Map(items), exercises: new Map(library.map((e) => [e.id, e])),
    suggested: nextRoutine(list, last?.routine_id ?? null)?.id ?? null,
  };
}

interface Choice { routineId: string | null; initial: WorkoutDraft }

export default function AddWorkout({ onClose, onAdded }: { onClose: () => void; onAdded: (date: LocalDate) => void }) {
  const services = useServices();
  const today = useToday(services.clock);
  const [options, setOptions] = useState<Options | null>(null);
  const [failed, setFailed] = useState(false);
  const [choice, setChoice] = useState<Choice | null>(null);
  // null follows today, also past midnight.
  const [picked, setPicked] = useState<LocalDate | null>(null);
  // A routine waiting for a yes, because it would replace changed sets.
  const [waiting, setWaiting] = useState<Choice | null>(null);
  const date = picked ?? today;

  const choose = (o: Options, routineId: string | null, minutes: number | null): Choice => ({
    routineId, initial: { ...(routineId === null ? EMPTY_DRAFT : draftFromRoutine(o.items.get(routineId) ?? [], o.exercises)), minutes },
  });

  useEffect(() => {
    let cancelled = false;
    loadOptions(services)
      .then((o) => {
        if (cancelled) return;
        setOptions(o);
        setChoice(choose(o, o.suggested, null));
      })
      .catch((err: unknown) => {
        logger.error('AddWorkout.load', err);
        if (!cancelled) setFailed(true);
      });
    return () => { cancelled = true; };
  }, [services]);

  if (!options || !choice) {
    return (
      <>
        <BackButton onClick={onClose}>Back</BackButton>
        {failed ? <p role="alert" className="history-error">Could not load your routines. Try again.</p> : <p className="muted">Loading…</p>}
      </>
    );
  }

  const slots = new Map([...options.items.values()].flat().map((i) => [i.id, i]));
  const replace = (next: Choice) => {
    setWaiting(null);
    setChoice(next);
  };

  return (
    <WorkoutEditor
      // Another routine is another draft, so the page starts over with it.
      key={choice.routineId ?? 'none'}
      title="Add workout"
      subtitle={choice.routineId === null ? '' : 'Filled in from the routine. Change only what was different.'}
      initial={choice.initial}
      nameOf={(id) => options.exercises.get(id)?.name ?? 'Deleted exercise'}
      supersetOf={(m) => (m.routineExerciseId === null ? null : slots.get(m.routineExerciseId)?.superset_group ?? null)}
      onSave={async (draft) => {
        await services.workouts.add({ date, routineId: choice.routineId }, draft);
        onAdded(date);
      }}
      onClose={onClose}
      header={({ minutes, setsChanged }) => (
        <>
          <label className="edit-field">
            Day
            <input type="date" max={today} value={date}
              onChange={(e) => { if (e.target.value) setPicked(e.target.value >= today ? null : e.target.value); }} />
          </label>
          <label className="edit-field">
            Routine
            <select value={choice.routineId ?? ''} onChange={(e) => {
              const next = choose(options, e.target.value || null, minutes);
              if (setsChanged) setWaiting(next);
              else replace(next);
            }}>
              {options.routines.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              <option value="">No routine</option>
            </select>
          </label>
          {waiting && (
            <div className="dialog-backdrop" onClick={() => setWaiting(null)}>
              <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="replace-title" onClick={(e) => e.stopPropagation()}>
                <h2 id="replace-title" className="dialog-title">Replace your changes?</h2>
                <button type="button" className="session-btn primary" autoFocus onClick={() => setWaiting(null)}>Keep my changes</button>
                <button type="button" className="session-btn danger" onClick={() => replace({ ...waiting, initial: { ...waiting.initial, minutes } })}>Replace</button>
              </div>
            </div>
          )}
        </>
      )}
    />
  );
}
