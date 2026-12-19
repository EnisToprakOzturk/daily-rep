import { useEffect, useState } from 'react';
import { useServices } from '../../services/container';
import { logger } from '../../lib/logger';
import type { LocalDate } from '../../db/types';

interface Props { date: LocalDate }

export default function SleepNoteCard({ date }: Props) {
  const { dailyLogs } = useServices();
  const [hours, setHours] = useState('');
  const [minutes, setMinutes] = useState('');
  const [note, setNote] = useState('');

  // WHY: saves are blocked until the current date's log has loaded, so stale text from the
  // previous day can never be written onto a new date after midnight.
  const [loadedDate, setLoadedDate] = useState<LocalDate | null>(null);
  const ready = loadedDate === date;

  useEffect(() => {
    let cancelled = false;
    setHours('');
    setMinutes('');
    setNote('');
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
    try {
      // WHY: both fields empty means "not recorded", which must stay distinct from 0 minutes.
      if (hours.trim() === '' && minutes.trim() === '') {
        await dailyLogs.upsert(date, { sleep_minutes: null });
        return;
      }
      const h = Math.min(23, Math.max(0, Math.floor(Number(hours) || 0)));
      const m = Math.min(59, Math.max(0, Math.floor(Number(minutes) || 0)));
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
    try {
      await dailyLogs.upsert(date, { note });
    } catch (err) {
      logger.error('SleepNoteCard.saveNote', err, { date });
    }
  }

  return (
    <section className="today-card sleep-note">
      <div className="today-sleep">
        <span aria-hidden="true">Sleep</span>
        <input type="number" inputMode="numeric" min={0} max={23} placeholder="h" aria-label="Sleep hours" disabled={!ready}
          value={hours} onChange={(e) => setHours(e.target.value)} onBlur={() => void saveSleep()} />
        <span className="muted">h</span>
        <input type="number" inputMode="numeric" min={0} max={59} placeholder="m" aria-label="Sleep minutes" disabled={!ready}
          value={minutes} onChange={(e) => setMinutes(e.target.value)} onBlur={() => void saveSleep()} />
        <span className="muted">m</span>
      </div>
      <textarea aria-label="Note" disabled={!ready} placeholder="Note for the day" rows={2}
        value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => void saveNote()} />
    </section>
  );
}
