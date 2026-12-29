import { useState } from 'react';
import type { KeyboardEvent } from 'react';
import { parseKg } from '../lib/weight';
import './NumberStepper.css';

interface Props {
  label: string;
  value: number;
  unit: string;
  max: number;
  step?: number;
  decimal?: boolean;
  onChange: (value: number) => void;
}

// null = not a usable number. A slip while typing must never turn a set into 0.
function parse(text: string, max: number, decimal: boolean): number | null {
  const n = decimal ? parseKg(text) : /^\d+$/.test(text.trim()) ? Number(text) : null;
  return typeof n === 'number' && n <= max ? n : null;
}

/** − number +, and a tap on the number to type it. */
export default function NumberStepper({ label, value, unit, max, step = 1, decimal = false, onChange }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  // Rounded, so 12.3 + 2.5 doesn't show as 14.799999.
  const stepped = (dir: 1 | -1) => Math.min(max, Math.max(0, Math.round((value + step * dir) * 100) / 100));

  function commit() {
    if (draft === null) return;
    setDraft(null);
    const next = parse(draft, max, decimal);
    if (next !== null && next !== value) onChange(next);
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') commit();
    if (e.key === 'Escape') setDraft(null);
  }

  return (
    <div className="stepper" role="group" aria-label={label}>
      <button type="button" className="stepper-btn" aria-label={`Less, ${label}`} disabled={value <= 0} onClick={() => onChange(stepped(-1))}>−</button>
      {draft === null ? (
        <button type="button" className="stepper-value" aria-label={`${label}: ${value} ${unit}, tap to type`} onClick={() => setDraft(String(value))}>
          {value}<small>{unit}</small>
        </button>
      ) : (
        <input className="stepper-input" type="text" inputMode={decimal ? 'decimal' : 'numeric'} aria-label={label} autoFocus
          value={draft} onFocus={(e) => e.target.select()} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={onKey} />
      )}
      <button type="button" className="stepper-btn" aria-label={`More, ${label}`} disabled={value >= max} onClick={() => onChange(stepped(1))}>+</button>
    </div>
  );
}
