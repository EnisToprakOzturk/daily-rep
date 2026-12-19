import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useServices } from '../../services/container';
import { DEFAULT_SETTINGS } from '../../services/sessionStore';
import { logger } from '../../lib/logger';
import type { Habit, Local } from '../../db/types';
import type { Settings } from '../../db/repos/metaRepo';
import './SettingsScreen.css';
import ExportSection from './ExportSection';
import { markAllForResend } from '../../services/sync/resend';

const REST_MIN = 10;
const REST_MAX = 600;
const COUNTDOWNS: Settings['holdCountdown'][] = [3, 5, 10];

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

function HabitRow({ habit, onChanged }: { habit: Local<Habit>; onChanged: () => Promise<void> }) {
  const { habits } = useServices();
  const [name, setName] = useState(habit.name);
  const [error, setError] = useState<string | null>(null);
  const isWorkout = habit.kind === 'workout';

  async function saveName() {
    const trimmed = name.trim();
    if (trimmed === habit.name) {
      setError(null);
      return;
    }
    if (!trimmed) {
      setError('Name is required');
      return;
    }
    try {
      await habits.rename(habit.id, trimmed);
      setError(null);
      await onChanged();
    } catch (err) {
      logger.error('HabitRow.rename', err, { id: habit.id });
      setError(`Could not rename: ${message(err)}`);
    }
  }

  async function archive() {
    if (!window.confirm(`Archive "${habit.name}"? Past logs are kept.`)) return;
    try {
      await habits.archive(habit.id);
      await onChanged();
    } catch (err) {
      logger.error('HabitRow.archive', err, { id: habit.id });
      setError(`Could not archive: ${message(err)}`);
    }
  }

  return (
    <li className="habit-row">
      <input
        aria-label={`Habit name ${habit.name}`}
        value={name}
        readOnly={isWorkout}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => void saveName()}
      />
      {isWorkout && <span className="muted">(auto)</span>}
      {habit.kind === 'bad' && <span className="bad-tag">bad</span>}
      {/* WHY: there is no unarchive, so archiving Activity would remove activity logging for good. */}
      {habit.kind !== 'activity' && (
        <button type="button" onClick={() => void archive()} aria-label={`Archive ${habit.name}`}>Archive</button>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
    </li>
  );
}

export default function SettingsScreen() {
  const { meta, habits, sync, db } = useServices();
  const [loaded, setLoaded] = useState(false);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [restText, setRestText] = useState(String(DEFAULT_SETTINGS.quickRestSeconds));
  const [habitList, setHabitList] = useState<Local<Habit>[]>([]);
  const [newHabit, setNewHabit] = useState('');
  const [newIsBad, setNewIsBad] = useState(false);
  const [habitError, setHabitError] = useState<string | null>(null);
  const [lastSynced, setLastSynced] = useState<string | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  const reloadHabits = useCallback(async () => {
    try {
      setHabitList(await habits.list({ includeArchived: false }));
    } catch (err) {
      logger.error('SettingsScreen.reloadHabits', err);
      setHabitError(`Could not load habits: ${message(err)}`);
    }
  }, [habits]);

  useEffect(() => {
    let stale = false;
    (async () => {
      try {
        // Merge with defaults: older saved objects may lack newer keys.
        const saved = { ...DEFAULT_SETTINGS, ...(await meta.get<Partial<Settings>>('settings', {})) };
        const synced = await meta.get<string | null>('last_synced_at', null);
        const list = await habits.list({ includeArchived: false });
        if (stale) return;
        setSettings(saved);
        setRestText(String(saved.quickRestSeconds));
        setLastSynced(synced);
        setHabitList(list);
      } catch (err) {
        logger.error('SettingsScreen.load', err);
        if (!stale) setSettingsError(`Could not load settings: ${message(err)}`);
      } finally {
        if (!stale) setLoaded(true);
      }
    })();
    return () => {
      stale = true;
    };
  }, [meta, habits]);

  useEffect(() => {
    if (!sync) return;
    let stale = false;
    // Background syncs (boot, after a workout) also advance last_synced_at; keep the label honest.
    const off = sync.onStatus((s) => {
      if (s.state !== 'ok') return;
      meta.get<string | null>('last_synced_at', null)
        .then((v) => { if (!stale) setLastSynced(v); })
        .catch((err: unknown) => logger.error('SettingsScreen.onSyncStatus', err));
    });
    return () => {
      stale = true;
      off();
    };
  }, [sync, meta]);

  async function persist(next: Settings) {
    try {
      // Re-read so a concurrent change to another key is not overwritten with stale state.
      const current = { ...DEFAULT_SETTINGS, ...(await meta.get<Partial<Settings>>('settings', {})) };
      await meta.set('settings', { ...current, ...next });
      setSettings(next);
      setSettingsError(null);
    } catch (err) {
      logger.error('SettingsScreen.persist', err);
      setSettingsError(`Could not save settings: ${message(err)}`);
    }
  }

  async function saveRest() {
    const parsed = Math.round(Number(restText));
    const value = Number.isFinite(parsed) && restText.trim() !== ''
      ? Math.min(REST_MAX, Math.max(REST_MIN, parsed))
      : settings.quickRestSeconds;
    setRestText(String(value));
    if (value !== settings.quickRestSeconds) await persist({ ...settings, quickRestSeconds: value });
  }

  async function addHabit() {
    const trimmed = newHabit.trim();
    if (!trimmed) {
      setHabitError('Name is required');
      return;
    }
    try {
      await habits.create(trimmed, newIsBad ? 'bad' : 'check');
      setNewHabit('');
      setNewIsBad(false);
      setHabitError(null);
      await reloadHabits();
    } catch (err) {
      logger.error('SettingsScreen.addHabit', err);
      setHabitError(`Could not add habit: ${message(err)}`);
    }
  }


  async function doSync() {
    if (!sync) return;
    setSyncing(true);
    setSyncMsg(null);
    try {
      const r = await sync.syncNow();
      setSyncMsg(`Pushed ${r.pushed}, pulled ${r.pulled}`);
      setLastSynced(await meta.get<string | null>('last_synced_at', null));
    } catch (err) {
      logger.error('SettingsScreen.sync', err);
      setSyncMsg(`Sync failed: ${message(err)}`);
    } finally {
      setSyncing(false);
    }
  }

  // Used after restoring the PC database from a backup: rows synced since that backup must be sent again.
  async function resendAll() {
    if (!sync) return;
    setSyncing(true);
    setSyncMsg(null);
    try {
      await markAllForResend(db);
      const r = await sync.syncNow();
      setSyncMsg(`Sending everything: pushed ${r.pushed}`);
      setLastSynced(await meta.get<string | null>('last_synced_at', null));
    } catch (err) {
      logger.error('SettingsScreen.resendAll', err);
      setSyncMsg(`Sync failed: ${message(err)}`);
    } finally {
      setSyncing(false);
    }
  }

  return (
    <main className="settings">
      <Link to="/" className="back-btn"><span className="chev" aria-hidden="true">‹</span>Back</Link>
      <h1>Settings</h1>

      <section>
        <h2>Workout</h2>
        <label>
          Hold countdown
          <select
            disabled={!loaded}
            value={settings.holdCountdown}
            onChange={(e) => void persist({ ...settings, holdCountdown: Number(e.target.value) as Settings['holdCountdown'] })}
          >
            {COUNTDOWNS.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <label>
          Quick workout rest (s)
          <input
            type="number"
            inputMode="numeric"
            min={REST_MIN}
            max={REST_MAX}
            disabled={!loaded}
            value={restText}
            onChange={(e) => setRestText(e.target.value)}
            onBlur={() => void saveRest()}
          />
        </label>
        {settingsError && <p className="form-error" role="alert">{settingsError}</p>}
      </section>

      <section>
        <h2>Habits</h2>
        <ul className="habit-list">
          {habitList.map((h) => <HabitRow key={`${h.id}:${h.updated_at}`} habit={h} onChanged={reloadHabits} />)}
        </ul>
        <div className="habit-add">
          <input
            aria-label="New habit name"
            disabled={!loaded}
            value={newHabit}
            onChange={(e) => setNewHabit(e.target.value)}
          />
          <label className="bad-toggle">
            <input type="checkbox" disabled={!loaded} checked={newIsBad} onChange={(e) => setNewIsBad(e.target.checked)} />
            Bad habit
          </label>
          <button type="button" disabled={!loaded} onClick={() => void addHabit()}>Add habit</button>
        </div>
        {habitError && <p className="form-error" role="alert">{habitError}</p>}
      </section>

      <ExportSection />

      <section>
        <h2>Sync</h2>
        <p>Last synced: {lastSynced ? new Date(lastSynced).toLocaleString() : 'never'}</p>
        <button type="button" disabled={!sync || syncing} onClick={() => void doSync()}>Sync now</button>
        <button type="button" disabled={!sync || syncing} onClick={() => void resendAll()}>Send everything again</button>
        {!sync && <p className="muted">Sync not configured</p>}
        {syncMsg && <p role="status">{syncMsg}</p>}
      </section>
    </main>
  );
}
