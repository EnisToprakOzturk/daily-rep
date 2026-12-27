import { useState } from 'react';
import type { Exercise, Local, RoutineExercise } from '../../db/types';
import { effectiveWeight, parseKg } from '../../lib/weight';

interface NumberFieldProps {
  label: string;
  value: number;
  min: number;
  disabled: boolean;
  onCommit: (value: number) => Promise<boolean>; // false when it could not be saved
}

// WHY: the draft is a string so the user can clear the field while typing; on blur we clamp
// and re-show the stored value (same pattern as the Today sleep fields).
export function NumberField({ label, value, min, disabled, onCommit }: NumberFieldProps) {
  const [draft, setDraft] = useState(String(value));
  // WHY: resync during render, not in an effect: a mount-time effect can fire after the user's first
  // keystroke and overwrite it with the stored value.
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setDraft(String(value));
  }

  function commit() {
    const parsed = Math.floor(Number(draft));
    const next = draft.trim() === '' || !Number.isFinite(parsed) ? value : Math.max(min, parsed);
    setDraft(String(next));
    // A number that was not saved must not stay on screen. NaN differs from every value, so the stored one is shown again.
    if (next !== value) void onCommit(next).then((ok) => { if (!ok) setSeen(NaN); });
  }

  return (
    <label className="item-field">
      <span>{label}</span>
      <input type="number" inputMode="numeric" min={min} disabled={disabled} value={draft}
        onChange={(e) => setDraft(e.target.value)} onBlur={commit} />
    </label>
  );
}

// Same draft-then-commit-on-blur pattern as NumberField, but decimal and comma-tolerant.
// Blank or junk reverts: removing a weight is done by switching the exercise to Bodyweight.
export function WeightField({ value, disabled, onCommit }: { value: number; disabled: boolean; onCommit: (kg: number) => Promise<boolean> }) {
  const [draft, setDraft] = useState(String(value));
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setDraft(String(value));
  }

  function commit() {
    const parsed = parseKg(draft);
    if (typeof parsed !== 'number') {
      setDraft(String(value));
      return;
    }
    setDraft(String(parsed));
    if (parsed !== value) void onCommit(parsed).then((ok) => { if (!ok) setSeen(NaN); });
  }

  return (
    <label className="item-field">
      <span>Kg</span>
      <input type="text" inputMode="decimal" aria-label="Weight (kg)" disabled={disabled} value={draft}
        onChange={(e) => setDraft(e.target.value)} onBlur={commit} />
    </label>
  );
}

export interface ItemRowProps {
  item: Local<RoutineExercise>;
  exercise: Local<Exercise> | undefined;
  disabled: boolean;
  inGroup: boolean;
  isLastInGroup: boolean;
  selected: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onSelect: (selected: boolean) => void;
  onChange: (patch: Partial<RoutineExercise>) => Promise<boolean>;
  // Apart from onChange: the first weight of a new gym move is also saved on the exercise.
  onWeightChange: (kg: number) => Promise<boolean>;
  onMove: (direction: -1 | 1) => void;
  onRemove: () => void;
}

export default function ItemRow(p: ItemRowProps) {
  const name = p.exercise?.name ?? 'Deleted exercise';
  // A deleted exercise falls back to reps so the row stays editable.
  const isTime = p.exercise?.kind === 'time';
  const kg = effectiveWeight(p.exercise, p.item);

  return (
    <li className="item-row" aria-label={name}>
      <div className="item-head">
        <input type="checkbox" aria-label={`Select ${name}`} checked={p.selected} disabled={p.disabled}
          onChange={(e) => p.onSelect(e.target.checked)} />
        <span className="item-name" data-testid="item-name">{name}</span>
        <button type="button" aria-label={`Move ${name} up`} disabled={p.disabled || !p.canMoveUp} className="icon-btn" onClick={() => p.onMove(-1)}><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M6 15l6-6 6 6" /></svg></button>
        <button type="button" aria-label={`Move ${name} down`} disabled={p.disabled || !p.canMoveDown} className="icon-btn" onClick={() => p.onMove(1)}><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg></button>
        <button type="button" className="icon-btn danger" aria-label="Remove" title={`Remove ${name}`} disabled={p.disabled} onClick={p.onRemove}><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
      </div>
      <div className="item-fields">
        {!p.inGroup && (
          <NumberField label="Sets" min={1} disabled={p.disabled} value={p.item.target_sets}
            onCommit={(v) => p.onChange({ target_sets: v })} />
        )}
        {isTime ? (
          <NumberField label="Seconds" min={0} disabled={p.disabled} value={p.item.target_seconds ?? 0}
            onCommit={(v) => p.onChange({ target_seconds: v })} />
        ) : (
          <NumberField label="Reps" min={0} disabled={p.disabled} value={p.item.target_reps ?? 0}
            onCommit={(v) => p.onChange({ target_reps: v })} />
        )}
        {!p.inGroup && (
          <NumberField label="Rest (s)" min={0} disabled={p.disabled} value={p.item.rest_seconds}
            onCommit={(v) => p.onChange({ rest_seconds: v })} />
        )}
        {p.inGroup && p.isLastInGroup && (
          <NumberField label="Rest after round (s)" min={0} disabled={p.disabled} value={p.item.rest_seconds}
            onCommit={(v) => p.onChange({ rest_seconds: v })} />
        )}
        {p.inGroup && !p.isLastInGroup && <span className="muted">No rest (superset)</span>}
        {kg !== null && (
          <WeightField value={kg} disabled={p.disabled} onCommit={p.onWeightChange} />
        )}
      </div>
    </li>
  );
}
