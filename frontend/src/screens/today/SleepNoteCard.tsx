import { useEffect, useRef, useState, type FocusEvent } from 'react';
import { useServices } from '../../services/container';
import { logger } from '../../lib/logger';
import type { LocalDate } from '../../db/types';

interface Props { date: LocalDate }

export default function SleepNoteCard({ date }: Props) {
  const { dailyLogs } = useServices();
  const [hours, setHours] = useState('');
  const [minutes, setMinutes] = useState('');
  const [note, setNote] = useState('');
  // What is saved, so a filled sleep can collapse to one line; null = not recorded.
  const [stored, setStored] = useState<number | null>(null);
  // True while the sleep inputs have focus, or after the line was tapped; it keeps them open mid-entry.
  const [editing, setEditing] = useState(false);
  const hoursRef = useRef<HTMLInputElement>(null);
  const focusHours = useRef(false);

  // WHY: saves are blocked until the current date's log has loaded, so stale text from the
  // previous day can never be written onto a new date after midnight.
  const [loadedDate, setLoadedDate] = useState<LocalDate | null>(null);
  const ready = loadedDate === date;

  useEffect(() => {
    let cancelled = false;
    setHours('');
    setMinutes('');
    setNote('');
    setStored(null);
    setEditing(false);
    dailyLogs.get(date).then((log) => {
      if (cancelled) return;
      if (log) {
        if (log.sleep_minutes !== null) {
          setHours(String(Math.floor(log.sleep_minutes / 60)));
          setMinutes(String(log.sleep_minutes % 60));
        }
        setNote(log.note);
        setStored(log.sleep_minutes);
      }
      setLoadedDate(date);
    }).catch((err) => logger.error('SleepNoteCard.load', err, { date }));
    return () => { cancelled = true; };
  }, [dailyLogs, date]);

  async function saveSleep() {
    if (!ready) return;
    try {
      // WHY: both fields empty means "not recorded", which must stay distinct from 0 minutes.
      if (hours.trim() === '' && minutes.trim() === '') {
        await dailyLogs.upsert(date, { sleep_minutes: null });
        setStored(null);
        return;
      }
      const h = Math.min(23, Math.max(0, Math.floor(Number(hours) || 0)));
      const m = Math.min(59, Math.max(0, Math.floor(Number(minutes) || 0)));
      await dailyLogs.upsert(date, { sleep_minutes: h * 60 + m });
      setStored(h * 60 + m);
      // WHY: show what was stored, not the out-of-range value the user typed.
      // Only touch fields the user filled in; filling an empty one would fight their typing.
      if (hours.trim() !== '' && String(h) !== hours) setHours(String(h));
      if (minutes.trim() !== '' && String(m) !== minutes) setMinutes(String(m));
    } catch (err) {
      logger.error('SleepNoteCard.saveSleep', err, { date, hours, minutes });
    }
  }

  async function saveNote() {
    if (!ready) return;
    try {
      await dailyLogs.upsert(date, { note });
    } catch (err) {
      logger.error('SleepNoteCard.saveNote', err, { date });
    }
  }

  useEffect(() => {
    if (editing && focusHours.current) {
      focusHours.current = false;
      hoursRef.current?.focus();
    }
  }, [editing]);

  // Moving from hours to minutes keeps focus inside, so only leaving both fields closes the card.
  function leaveSleep(e: FocusEvent<HTMLDivElement>) {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setEditing(false);
  }

  const showInputs = editing || stored === null;
  const h = stored === null ? 0 : Math.floor(stored / 60);
  const m = stored === null ? 0 : stored % 60;

  return (
    <section className="today-card sleep-note">
      {!showInputs && (
        <button type="button" className="sleep-line" aria-label={`Edit sleep, slept ${h} h ${m} m`}
          onClick={() => { focusHours.current = true; setEditing(true); }}>
          <span>Slept</span> <b>{h}</b> h <b>{m}</b> m
          <span className="sleep-edit" aria-hidden="true">✎</span>
        </button>
      )}
      {showInputs && (
        <div className="today-sleep" onFocus={() => setEditing(true)} onBlur={leaveSleep}>
          <span aria-hidden="true">Sleep</span>
          <input ref={hoursRef} type="number" inputMode="numeric" min={0} max={23} placeholder="h" aria-label="Sleep hours" disabled={!ready}
            value={hours} onChange={(e) => setHours(e.target.value)} onBlur={() => void saveSleep()} />
          <span className="muted">h</span>
          <input type="number" inputMode="numeric" min={0} max={59} placeholder="m" aria-label="Sleep minutes" disabled={!ready}
            value={minutes} onChange={(e) => setMinutes(e.target.value)} onBlur={() => void saveSleep()} />
          <span className="muted">m</span>
        </div>
      )}
      <textarea aria-label="Note" disabled={!ready} placeholder="Note for the day" rows={2}
        value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => void saveNote()} />
    </section>
  );
}
