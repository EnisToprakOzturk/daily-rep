import { useEffect, useRef, useState, type FocusEvent } from 'react';
import { flushSync } from 'react-dom';
import { useServices } from '../../services/container';
import { logger } from '../../lib/logger';
import type { LocalDate } from '../../db/types';

interface Props { date: LocalDate }

function clampSleep(hours: string, minutes: string): { h: number; m: number } {
  return {
    h: Math.min(23, Math.max(0, Math.floor(Number(hours) || 0))),
    m: Math.min(59, Math.max(0, Math.floor(Number(minutes) || 0))),
  };
}

export default function SleepNoteCard({ date }: Props) {
  const { dailyLogs } = useServices();
  const [hours, setHours] = useState('');
  const [minutes, setMinutes] = useState('');
  const [note, setNote] = useState('');
  // True while the sleep inputs have focus, or after the line was tapped; it keeps them open mid-entry.
  const [editing, setEditing] = useState(false);
  const hoursRef = useRef<HTMLInputElement>(null);
  // Typed but not yet saved: iOS doesn't reliably blur when the phone locks or the app is switched,
  // so these are saved when the page is hidden instead.
  const sleepDirty = useRef(false);
  const noteDirty = useRef(false);

  // WHY: saves are blocked until the current date's log has loaded, so stale text from the
  // previous day can never be written onto a new date after midnight.
  const [loadedDate, setLoadedDate] = useState<LocalDate | null>(null);
  const ready = loadedDate === date;

  useEffect(() => {
    let cancelled = false;
    setHours('');
    setMinutes('');
    setNote('');
    setEditing(false);
    sleepDirty.current = false;
    noteDirty.current = false;
    dailyLogs.get(date).then((log) => {
      if (cancelled) return;
      if (log) {
        if (log.sleep_minutes !== null) {
          setHours(String(Math.floor(log.sleep_minutes / 60)));
          setMinutes(String(log.sleep_minutes % 60));
        }
        setNote(log.note);
      }
      setLoadedDate(date);
    }).catch((err) => logger.error('SleepNoteCard.load', err, { date }));
    return () => { cancelled = true; };
  }, [dailyLogs, date]);

  async function saveSleep() {
    if (!ready) return;
    sleepDirty.current = false;
    try {
      // WHY: both fields empty means "not recorded", which must stay distinct from 0 minutes.
      if (hours.trim() === '' && minutes.trim() === '') {
        await dailyLogs.upsert(date, { sleep_minutes: null });
        return;
      }
      const { h, m } = clampSleep(hours, minutes);
      await dailyLogs.upsert(date, { sleep_minutes: h * 60 + m });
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
    noteDirty.current = false;
    try {
      await dailyLogs.upsert(date, { note });
    } catch (err) {
      logger.error('SleepNoteCard.saveNote', err, { date });
    }
  }

  const latest = useRef({ saveSleep, saveNote });
  latest.current = { saveSleep, saveNote };
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState !== 'hidden') return;
      if (sleepDirty.current) void latest.current.saveSleep();
      if (noteDirty.current) void latest.current.saveNote();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, []);

  // WHY flushSync: iOS opens the keyboard only for a focus() made during the tap itself, so the inputs
  // must be on screen before the handler returns, not after a later effect.
  function openSleep() {
    flushSync(() => setEditing(true));
    hoursRef.current?.focus();
  }

  // Moving from hours to minutes keeps focus inside, so only leaving both fields closes the card.
  function leaveSleep(e: FocusEvent<HTMLDivElement>) {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setEditing(false);
  }

  // WHY from the fields, not the last save: the save is async, and waiting for it flashed the old value.
  const empty = hours.trim() === '' && minutes.trim() === '';
  const showInputs = editing || empty;
  const { h, m } = clampSleep(hours, minutes);

  return (
    <section className="today-card sleep-note">
      {!showInputs && (
        <button type="button" className="sleep-line" aria-label={`Edit sleep, slept ${h} h ${m} m`}
          onClick={openSleep}>
          <span>Slept</span> <b>{h}</b> h <b>{m}</b> m
          <span className="sleep-edit" aria-hidden="true">✎</span>
        </button>
      )}
      {showInputs && (
        <div className="today-sleep" onFocus={() => setEditing(true)} onBlur={leaveSleep}>
          <span aria-hidden="true">Sleep</span>
          <input ref={hoursRef} type="number" inputMode="numeric" min={0} max={23} placeholder="h" aria-label="Sleep hours" disabled={!ready}
            value={hours} onChange={(e) => { sleepDirty.current = true; setHours(e.target.value); }} onBlur={() => void saveSleep()} />
          <span className="muted">h</span>
          <input type="number" inputMode="numeric" min={0} max={59} placeholder="m" aria-label="Sleep minutes" disabled={!ready}
            value={minutes} onChange={(e) => { sleepDirty.current = true; setMinutes(e.target.value); }} onBlur={() => void saveSleep()} />
          <span className="muted">m</span>
        </div>
      )}
      <textarea aria-label="Note" disabled={!ready} placeholder="Note for the day" rows={2}
        value={note} onChange={(e) => { noteDirty.current = true; setNote(e.target.value); }} onBlur={() => void saveNote()} />
    </section>
  );
}
