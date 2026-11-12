import { useEffect, useRef, useState } from 'react';
import { useServices } from '../../services/container';
import { logger } from '../../lib/logger';
import { parseDistance, parseDuration, parseNote } from '../../lib/activityInput';
import type { ActivityFields, HabitLog, LocalDate } from '../../db/types';

interface Props { date: LocalDate; log: HabitLog }

type Field = 'note' | 'duration' | 'distance';
interface Draft { note: string; hours: string; minutes: string; distance: string; unit: 'km' | 'm' }

const initialDraft = (log: HabitLog): Draft => ({
  note: log.note,
  hours: log.duration_minutes === null ? '' : String(Math.floor(log.duration_minutes / 60)),
  minutes: log.duration_minutes === null ? '' : String(log.duration_minutes % 60),
  distance: log.distance_m === null ? '' : log.distance_unit === 'km' ? String(log.distance_m / 1000) : String(log.distance_m),
  unit: log.distance_unit ?? 'km',
});

// The parent mounts this with key={date}, so `date` never changes for one instance: every save, including the
// flush on unmount, lands on the day the text was typed on, never on a new day after midnight.
export default function ActivityEditor({ date, log }: Props) {
  const { activity } = useServices();
  const [draft, setDraft] = useState<Draft>(() => initialDraft(log));
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  // WHY refs: the unmount and background flushes run outside render, where state would be stale.
  const latest = useRef(draft);
  latest.current = draft;
  // Only fields edited since their last save are written, so focusing a field never bumps updated_at and
  // overwrites a newer entry from another device under last-write-wins.
  const dirty = useRef(new Set<Field>());

  function edit(patch: Partial<Draft>, field: Field) {
    dirty.current.add(field);
    setDraft((d) => ({ ...d, ...patch }));
  }

  function patchFor(field: Field, d: Draft): { ok: true; patch: Partial<ActivityFields> } | { ok: false; error: string } {
    if (field === 'note') {
      const p = parseNote(d.note);
      return p.ok ? { ok: true, patch: { note: p.value } } : p;
    }
    if (field === 'duration') {
      const p = parseDuration(d.hours, d.minutes);
      return p.ok ? { ok: true, patch: { duration_minutes: p.value } } : p;
    }
    const p = parseDistance(d.distance, d.unit);
    return p.ok ? { ok: true, patch: p.value ?? { distance_m: null, distance_unit: null } } : p;
  }

  async function save(field: Field, d: Draft = latest.current, late = false) {
    if (!dirty.current.has(field)) return;
    const result = patchFor(field, d);
    if (!result.ok) {
      setErrors((e) => ({ ...e, [field]: result.error }));
      return;
    }
    dirty.current.delete(field);
    setErrors((e) => ({ ...e, [field]: undefined }));
    try {
      await activity.update(date, result.patch, { onlyIfTicked: late });
    } catch (err) {
      dirty.current.add(field);
      logger.error('ActivityEditor.save', err, { date, field });
      setErrors((e) => ({ ...e, [field]: 'Could not save. Try again.' }));
    }
  }

  // iOS often skips blur when the app is backgrounded (and may then kill it), and the editor can unmount
  // without a blur (midnight, untick, leaving the screen). Flush anything still unsaved in those moments.
  const flush = useRef<() => void>(() => {});
  flush.current = () => { for (const f of [...dirty.current]) void save(f, latest.current, true); };
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') flush.current(); };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      flush.current();
    };
  }, []);

  function pickUnit(unit: 'km' | 'm') {
    const next = { ...latest.current, unit };
    latest.current = next;
    setDraft(next);
    if (next.distance.trim() !== '') dirty.current.add('distance');
    void save('distance', next);
  }

  const error = (f: Field) => errors[f] && <p role="alert" className="activity-error">{errors[f]}</p>;

  return (
    <div className="activity-editor">
      <input aria-label="Activity name" placeholder="Swim, run, tennis…" value={draft.note}
        onChange={(e) => edit({ note: e.target.value }, 'note')} onBlur={() => void save('note')} />
      {error('note')}
      <div className="activity-line">
        <span className="muted">Duration</span>
        <input type="number" inputMode="numeric" min={0} max={23} placeholder="h" aria-label="Duration hours"
          value={draft.hours} onChange={(e) => edit({ hours: e.target.value }, 'duration')} onBlur={() => void save('duration')} />
        <span>h</span>
        <input type="number" inputMode="numeric" min={0} max={59} placeholder="m" aria-label="Duration minutes"
          value={draft.minutes} onChange={(e) => edit({ minutes: e.target.value }, 'duration')} onBlur={() => void save('duration')} />
        <span>m</span>
      </div>
      {error('duration')}
      <div className="activity-line">
        <span className="muted">Distance</span>
        <input aria-label="Distance" inputMode="decimal" className="activity-distance"
          value={draft.distance} onChange={(e) => edit({ distance: e.target.value }, 'distance')} onBlur={() => void save('distance')} />
        <div role="radiogroup" aria-label="Distance unit" className="activity-unit">
          {(['km', 'm'] as const).map((u) => (
            <button key={u} type="button" role="radio" aria-checked={draft.unit === u}
              className={draft.unit === u ? 'on' : ''}
              // WHY: keeps focus in the distance field, so tapping a unit never blurs it and saves the number
              // in the old unit first ("1500 km is too large"). Tab still moves focus and saves normally.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pickUnit(u)}>{u}</button>
          ))}
        </div>
      </div>
      {error('distance')}
    </div>
  );
}
