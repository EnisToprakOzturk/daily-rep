import { useRef, useState, type ReactNode } from 'react';
import NumberStepper from '../../components/NumberStepper';
import type { Exercise, Local } from '../../db/types';
import { useBackGuard } from '../../hooks/useBackGuard';
import { useViewScroll } from '../../hooks/useViewScroll';
import { logger } from '../../lib/logger';
import { MAX_WEIGHT_KG, WEIGHT_STEP_KG } from '../../lib/weight';
import {
  sameDraft, withAddedSet, withMove, withoutMove, withoutSet, withSet, type DraftMove, type DraftSet, type WorkoutDraft,
} from '../../lib/workoutDraft';
import { useServices } from '../../services/container';
import { groupBlocks } from '../session/format';
import MovePicker from '../routines/MovePicker';
import './WorkoutEditor.css';

const MAX_REPS = 999;
const MAX_SECONDS = 5999;
const MAX_MINUTES = 1440;

interface Props {
  title: string;
  subtitle: string;
  initial: WorkoutDraft;
  nameOf: (exerciseId: string) => string;
  // The superset a move was done in, or null.
  supersetOf: (move: DraftMove) => string | null;
  // Extra fields above Minutes.
  header?: (state: { minutes: number | null; setsChanged: boolean }) => ReactNode;
  onSave: (draft: WorkoutDraft) => Promise<void>;
  onClose: () => void;
}

const Cross = () => (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
);

function SetRow({ label, number, set, onChange, onRemove }: {
  label: string; number: number; set: DraftSet; onChange: (patch: Partial<DraftSet>) => void; onRemove: () => void;
}) {
  return (
    <li className="edit-set">
      <span className="edit-set-number">Set {number}</span>
      <div className="edit-set-values">
        {set.reps !== null && <NumberStepper label={label} unit="reps" max={MAX_REPS} value={set.reps} onChange={(reps) => onChange({ reps })} />}
        {set.left !== null && (
          <NumberStepper label={set.right === null ? label : `${label} left`} unit={set.right === null ? 's' : 's left'} max={MAX_SECONDS}
            value={set.left} onChange={(left) => onChange({ left })} />
        )}
        {set.right !== null && (
          <NumberStepper label={`${label} right`} unit="s right" max={MAX_SECONDS} value={set.right} onChange={(right) => onChange({ right })} />
        )}
        {set.kg !== null && (
          <NumberStepper label={`${label} weight`} unit="kg" decimal step={WEIGHT_STEP_KG} max={MAX_WEIGHT_KG} value={set.kg}
            onChange={(kg) => onChange({ kg })} />
        )}
      </div>
      <button type="button" className="edit-remove" aria-label={`Remove ${label}`} onClick={onRemove}><Cross /></button>
    </li>
  );
}

/** Changes a draft only. What saving means is up to the caller, so a new workout can use the same page. */
export default function WorkoutEditor({ title, subtitle, initial, nameOf, supersetOf, header, onSave, onClose }: Props) {
  const { exercises } = useServices();
  const [draft, setDraft] = useState(initial);
  const [minutesText, setMinutesText] = useState(initial.minutes === null ? '' : String(initial.minutes));
  const [library, setLibrary] = useState<Local<Exercise>[] | null>(null);
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A ref, not state: the second tap of a double tap can arrive before React re-renders.
  const saving = useRef(false);
  const rememberScroll = useViewScroll(library !== null);
  const changed = !sameDraft(initial, draft);

  const release = useBackGuard(() => {
    // A save on its way decides by itself whether the page closes.
    if (saving.current) return true;
    if (library) setLibrary(null);
    else if (asking) setAsking(false);
    else if (changed) setAsking(true);
    else {
      onClose();
      return false;
    }
    return true;
  });

  const close = () => {
    release();
    onClose();
  };

  function changeMinutes(text: string) {
    const digits = text.replace(/\D/g, '');
    const minutes = Math.min(MAX_MINUTES, Number(digits));
    setMinutesText(digits === '' ? '' : String(minutes));
    setDraft((d) => ({ ...d, minutes: minutes || null }));
  }

  async function pickMove() {
    setError(null);
    try {
      const all = await exercises.list('');
      rememberScroll();
      setLibrary(all);
    } catch (err) {
      logger.error('WorkoutEditor.pickMove', err);
      setError("Couldn't load your moves. Try again.");
    }
  }

  async function save() {
    if (saving.current) return;
    saving.current = true;
    setPending(true);
    setError(null);
    try {
      await onSave(draft);
      release();
    } catch (err) {
      logger.error('WorkoutEditor.save', err, { moves: draft.moves.length });
      saving.current = false;
      setPending(false);
      setError("Couldn't save the workout. Try again.");
    }
  }

  if (library) {
    return (
      // The class keeps the tab bar away here too: a stray tap on it would lose the changes.
      <div className="workout-editor">
        <MovePicker library={library} backLabel={title} onClose={() => setLibrary(null)}
          onPick={(ex) => { setDraft((d) => withMove(d, ex)); setLibrary(null); }} />
      </div>
    );
  }

  const moveCard = (m: DraftMove) => {
    const name = nameOf(m.exerciseId);
    return (
      <section key={m.key} className="history-card edit-move" aria-label={name}>
        <div className="edit-move-head">
          <h3>{name}</h3>
          <button type="button" className="edit-remove" aria-label={`Remove ${name}`} onClick={() => setDraft((d) => withoutMove(d, m.key))}><Cross /></button>
        </div>
        <ul>
          {m.sets.map((s, i) => (
            <SetRow key={s.key} label={`${name} set ${i + 1}`} number={i + 1} set={s}
              onChange={(patch) => setDraft((d) => withSet(d, m.key, s.key, patch))}
              onRemove={() => setDraft((d) => withoutSet(d, m.key, s.key))} />
          ))}
        </ul>
        <button type="button" className="edit-add-set" aria-label={`Add a set of ${name}`} onClick={() => setDraft((d) => withAddedSet(d, m.key))}>+ Add set</button>
      </section>
    );
  };

  return (
    <div className="workout-editor">
      <button type="button" className="edit-cancel" disabled={pending} onClick={() => (changed ? setAsking(true) : close())}>Cancel</button>
      <header className="detail-head">
        <h2>{title}</h2>
        {subtitle && <p className="muted">{subtitle}</p>}
      </header>
      <div className="history-card edit-fields">
        {header?.({ minutes: draft.minutes, setsChanged: !sameDraft({ ...initial, minutes: draft.minutes }, draft) })}
        <label className="edit-field">
          Minutes
          <input type="text" inputMode="numeric" placeholder="optional" value={minutesText} onChange={(e) => changeMinutes(e.target.value)} />
        </label>
      </div>
      {groupBlocks(draft.moves, supersetOf).map((block) => {
        const cards = block.map(moveCard);
        if (block.length === 1) return cards;
        return (
          <div key={`ss|${block[0].key}`} role="group" aria-label="Superset" className="superset-block edit-superset">
            <span className="superset-label">Superset</span>
            {cards}
          </div>
        );
      })}
      <button type="button" className="session-btn edit-add-move" onClick={() => void pickMove()}>Add move</button>
      {error && <p role="alert" className="history-error">{error}</p>}
      <button type="button" className="session-btn primary" disabled={pending || draft.moves.length === 0} onClick={() => void save()}>Save</button>

      {asking && (
        // A mis-tap outside the dialog must never lose work, so the backdrop means "Keep editing".
        <div className="dialog-backdrop" onClick={() => setAsking(false)}>
          <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="discard-title" onClick={(e) => e.stopPropagation()}>
            <h2 id="discard-title" className="dialog-title">Discard changes?</h2>
            <button type="button" className="session-btn primary" autoFocus onClick={() => setAsking(false)}>Keep editing</button>
            <button type="button" className="session-btn danger" onClick={close}>Discard</button>
          </div>
        </div>
      )}
    </div>
  );
}
