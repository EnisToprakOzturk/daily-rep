import { useRef, useState } from 'react';
import { useServices } from '../../services/container';
import { logger } from '../../lib/logger';
import { parseDistance, parseDuration, parseNote, type Parsed } from '../../lib/activityInput';
import type { ActivityFields, HabitLog, LocalDate } from '../../db/types';

interface Props { date: LocalDate; log: HabitLog }

type Field = 'note' | 'duration' | 'distance';

const initialDistance = (log: HabitLog): string => {
  if (log.distance_m === null) return '';
  return log.distance_unit === 'km' ? String(log.distance_m / 1000) : String(log.distance_m);
};

// The parent mounts this with key={date}, so typed-but-unsaved text can never carry over to another day.
export default function ActivityEditor({ date, log }: Props) {
  const { activity } = useServices();
  const [note, setNote] = useState(log.note);
  const [hours, setHours] = useState(log.duration_minutes === null ? '' : String(Math.floor(log.duration_minutes / 60)));
  const [minutes, setMinutes] = useState(log.duration_minutes === null ? '' : String(log.duration_minutes % 60));
  const [distance, setDistance] = useState(initialDistance(log));
  const [unit, setUnit] = useState<'km' | 'm'>(log.distance_unit ?? 'km');
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  // Set while a unit button is being pressed. Keyboard focus (Tab) does not set it, so tabbing still saves.
  const pressingUnit = useRef(false);

  async function save<T>(field: Field, parsed: Parsed<T>, toPatch: (v: T) => Partial<ActivityFields>) {
    if (!parsed.ok) {
      setErrors((e) => ({ ...e, [field]: parsed.error }));
      return;
    }
    setErrors((e) => ({ ...e, [field]: undefined }));
    try {
      await activity.update(date, toPatch(parsed.value));
    } catch (err) {
      logger.error('ActivityEditor.save', err, { date, field });
      setErrors((e) => ({ ...e, [field]: 'Could not save. Try again.' }));
    }
  }

  const saveDuration = () => save('duration', parseDuration(hours, minutes), (v) => ({ duration_minutes: v }));
  const saveDistance = (u: 'km' | 'm') =>
    save('distance', parseDistance(distance, u), (v) => v ?? { distance_m: null, distance_unit: null });

  function onDistanceBlur() {
    // WHY: tapping a unit button blurs the field first; validating against the old unit would flash
    // "too large" for 1500 typed while km was selected. The button's own save covers it.
    if (pressingUnit.current) return;
    void saveDistance(unit);
  }

  function pickUnit(u: 'km' | 'm') {
    pressingUnit.current = false;
    setUnit(u);
    void saveDistance(u);
  }

  const error = (f: Field) => errors[f] && <p role="alert" className="activity-error">{errors[f]}</p>;

  return (
    <div className="activity-editor">
      <input aria-label="Activity name" placeholder="Swim, run, tennis…" value={note}
        onChange={(e) => setNote(e.target.value)}
        onBlur={() => void save('note', parseNote(note), (v) => ({ note: v }))} />
      {error('note')}
      <div className="activity-line">
        <span className="muted">Duration</span>
        <input type="number" inputMode="numeric" min={0} max={23} placeholder="h" aria-label="Duration hours"
          value={hours} onChange={(e) => setHours(e.target.value)} onBlur={() => void saveDuration()} />
        <span>h</span>
        <input type="number" inputMode="numeric" min={0} max={59} placeholder="m" aria-label="Duration minutes"
          value={minutes} onChange={(e) => setMinutes(e.target.value)} onBlur={() => void saveDuration()} />
        <span>m</span>
      </div>
      {error('duration')}
      <div className="activity-line">
        <span className="muted">Distance</span>
        <input aria-label="Distance" inputMode="decimal" className="activity-distance"
          value={distance} onChange={(e) => setDistance(e.target.value)} onBlur={onDistanceBlur} />
        <div role="radiogroup" aria-label="Distance unit" className="activity-unit">
          {(['km', 'm'] as const).map((u) => (
            <button key={u} type="button" role="radio" aria-checked={unit === u} data-unit={u}
              className={unit === u ? 'on' : ''}
              onPointerDown={() => { pressingUnit.current = true; }}
              onPointerCancel={() => { pressingUnit.current = false; }}
              onPointerLeave={() => { pressingUnit.current = false; }}
              onClick={() => pickUnit(u)}>{u}</button>
          ))}
        </div>
      </div>
      {error('distance')}
    </div>
  );
}
