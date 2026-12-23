import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useServices } from '../../services/container';
import { DEFAULT_SETTINGS } from '../../services/sessionStore';
import { WEEKLY_GOALS, weeklyGoalOf } from '../../services/streaks';
import { logger } from '../../lib/logger';
import type { Habit, Local } from '../../db/types';
import type { Settings } from '../../db/repos/metaRepo';
import './SettingsScreen.css';
import ExportSection from './ExportSection';
import BackupSection from './BackupSection';
import { markAllForResend } from '../../services/sync/resend';
import { normalizePairingCode, PAIRING_CODE_LENGTH } from '../../lib/pairing';

const REST_MIN = 10;
const REST_MAX = 600;
const COUNTDOWNS: Settings['holdCountdown'][] = [3, 5, 10];

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

// The PC refuses data requests without this code (backend/app/pairing.py), so another device on the Wi-Fi can't read or change the data.
function PairingRow({ onPaired }: { onPaired: () => Promise<void> }) {
  const { meta } = useServices();
  const [paired, setPaired] = useState<boolean | null>(null);
  const [editing, setEditing] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    meta.get<string | null>('sync_token', null)
      .then((t) => { if (!stale) setPaired(t !== null); })
      .catch((err: unknown) => {
        logger.error('PairingRow.load', err);
        if (!stale) setError(`Could not read the pairing code: ${message(err)}`);
      });
    return () => { stale = true; };
  }, [meta]);

  async function pair() {
    const clean = normalizePairingCode(code);
    if (clean.length !== PAIRING_CODE_LENGTH) {
      setError(`The code has ${PAIRING_CODE_LENGTH} characters (0-9, a-f); this one has ${clean.length}. Run show-token.ps1 on the PC to see it.`);
      return;
    }
    try {
      await meta.set('sync_token', clean);
    } catch (err) {
      logger.error('PairingRow.pair', err, { length: clean.length });
      setError(`Could not save the code: ${message(err)}`);
      return;
    }
    setError(null);
    setCode('');
    setEditing(false);
    setPaired(true);
    // Sync straight away: a wrong code shows up as "Sync failed: The pairing code is wrong…".
    await onPaired();
  }

  if (paired === null) return null;
  return (
    <>
      {paired && !editing ? (
        <div className="set-row">
          <span className="set-label">Paired with the PC</span>
          <button type="button" className="set-text-btn" onClick={() => setEditing(true)}>Change code</button>
        </div>
      ) : (
        <div className="set-row set-add">
          {!paired && <span className="set-label">Not paired with the PC</span>}
          <input
            className="set-add-name"
            aria-label="Pairing code"
            placeholder="abcd-ef01-… (run show-token.ps1 on the PC)"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <div className="set-add-actions">
            {paired && <button type="button" className="set-text-btn" onClick={() => { setEditing(false); setError(null); }}>Cancel</button>}
            <button type="button" className="set-primary" onClick={() => void pair()}>Pair</button>
          </div>
        </div>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
    </>
  );
}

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
    <li className="set-row set-habit">
      {/* Looks like plain text until tapped: renaming is rare, reading the list is not. */}
      <input
        className="set-habit-name"
        aria-label={`Habit name ${habit.name}`}
        value={name}
        readOnly={isWorkout}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => void saveName()}
      />
      {isWorkout && <span className="set-tag">ticks itself</span>}
      {habit.kind === 'bad' && <span className="set-tag bad">bad</span>}
      {/* WHY: there is no unarchive, so archiving Activity would remove activity logging for good. */}
      {habit.kind !== 'activity' && (
        <button type="button" className="set-text-btn" onClick={() => void archive()} aria-label={`Archive ${habit.name}`}>Archive</button>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
    </li>
  );
}

// "today, 23:47" for the usual case; a date only when it has been a while.
function syncedText(iso: string | null): string {
  if (!iso) return 'never';
  const d = new Date(iso);
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString()
    ? `today, ${time}`
    : `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}, ${time}`;
}

export default function SettingsScreen() {
  const { meta, habits, sync, db, phoneOnly } = useServices();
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
        <div className="set-group">
          <div className="set-row">
            <label className="set-label" htmlFor="weekly-goal">Workout days a week</label>
            <select id="weekly-goal" className="set-num" disabled={!loaded} value={weeklyGoalOf(settings)}
              onChange={(e) => void persist({ ...settings, weeklyGoal: Number(e.target.value) })}>
              {WEEKLY_GOALS.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
          <div className="set-row">
            <span className="set-label" id="countdown-label">Countdown before a hold</span>
            <div className="set-seg" role="radiogroup" aria-labelledby="countdown-label">
              {COUNTDOWNS.map((n) => (
                <label key={n} className={settings.holdCountdown === n ? 'on' : undefined}>
                  <input type="radio" name="countdown" disabled={!loaded} checked={settings.holdCountdown === n}
                    onChange={() => void persist({ ...settings, holdCountdown: n })} />
                  {n} s
                </label>
              ))}
            </div>
          </div>
          <div className="set-row">
            <label className="set-label" htmlFor="quick-rest">Rest in quick workouts</label>
            <span className="set-unit">
              <input
                id="quick-rest"
                className="set-num"
                aria-label="Rest in quick workouts (seconds)"
                type="number"
                inputMode="numeric"
                min={REST_MIN}
                max={REST_MAX}
                disabled={!loaded}
                value={restText}
                onChange={(e) => setRestText(e.target.value)}
                onBlur={() => void saveRest()}
              />
              s
            </span>
          </div>
        </div>
        <p className="set-note">Workout days a week is your goal on Today. Changing it also recounts your past weeks in a row.</p>
        {settingsError && <p className="form-error" role="alert">{settingsError}</p>}
      </section>

      <section>
        <h2>Habits</h2>
        <ul className="set-group">
          {habitList.map((h) => <HabitRow key={`${h.id}:${h.updated_at}`} habit={h} onChanged={reloadHabits} />)}
          <li className="set-row set-add">
            <input
              className="set-add-name"
              aria-label="New habit name"
              placeholder="New habit"
              disabled={!loaded}
              value={newHabit}
              onChange={(e) => setNewHabit(e.target.value)}
            />
            <div className="set-add-actions">
              {/* A bad habit is one you log when it happens (a slip), shown in red and never counted as done. */}
              <div className="set-seg" role="radiogroup" aria-label="Habit type">
                <label className={!newIsBad ? 'on' : undefined}>
                  <input type="radio" name="habit-type" disabled={!loaded} checked={!newIsBad} onChange={() => setNewIsBad(false)} />
                  Good habit
                </label>
                <label className={newIsBad ? 'on bad' : undefined}>
                  <input type="radio" name="habit-type" disabled={!loaded} checked={newIsBad} onChange={() => setNewIsBad(true)} />
                  Bad habit
                </label>
              </div>
              <button type="button" className="set-primary" disabled={!loaded} onClick={() => void addHabit()}>Add habit</button>
            </div>
          </li>
        </ul>
        <p className="set-note">Tap a name to rename it.</p>
        {habitError && <p className="form-error" role="alert">{habitError}</p>}
      </section>

      <BackupSection />
      <ExportSection />

      {!phoneOnly && (
        <section>
          <h2>Sync</h2>
          <div className="set-group">
            {sync && <PairingRow onPaired={doSync} />}
            <div className="set-row">
              <span className="set-label">Last synced: {syncedText(lastSynced)}</span>
              <button type="button" className="set-text-btn" disabled={!sync || syncing} onClick={() => void doSync()}>Sync now</button>
            </div>
            <button type="button" className="set-row set-row-btn" disabled={!sync || syncing} onClick={() => void resendAll()}
              aria-label="Send everything again" aria-describedby="resend-why">
              <span className="set-label">Send everything again</span>
              <span className="set-sub" id="resend-why">Only needed after restoring the PC from a backup</span>
            </button>
          </div>
          {!sync && <p className="set-note">Sync not configured</p>}
          {syncMsg && <p className="set-note" role="status">{syncMsg}</p>}
        </section>
      )}
    </main>
  );
}
