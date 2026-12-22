import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useServices } from '../../services/container';
import { backupAgeDays } from '../../services/foregroundSync';
import { logger } from '../../lib/logger';

const HINT = 'Open the app at home with the PC on.';
const REMIND_AFTER_DAYS = 7;
const DAY_MS = 86_400_000;

export default function BackupNotice() {
  const { phoneOnly } = useServices();
  return phoneOnly ? <PhoneBackupNotice /> : <PcBackupNotice />;
}

// Phone-only: the backup file is the only copy off the phone, so a week without one gets a nudge.
// A fresh install with nothing logged has nothing to lose, so it stays quiet.
function PhoneBackupNotice() {
  const { meta, db, clock } = useServices();
  const [text, setText] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const last = await meta.get<string | null>('last_backup_at', null);
        let next: string | null = null;
        if (last === null) {
          const rows = (await db.workout_sessions.count()) + (await db.habit_logs.count()) + (await db.daily_logs.count());
          if (rows > 0) next = 'No backup yet';
        } else {
          const days = Math.floor((clock() - Date.parse(last)) / DAY_MS);
          if (days >= REMIND_AFTER_DAYS) next = `Last backup ${days} days ago`;
        }
        if (live) setText(next);
      } catch (err) {
        logger.error('BackupNotice.phone', err);
      }
    })();
    return () => {
      live = false;
    };
  }, [meta, db, clock]);

  if (text === null) return null;
  return (
    <p className="backup-notice" role="status">
      {text} · <Link to="/settings">Back up</Link>
    </p>
  );
}

// The phone is the main copy of the data; this nudges the user when the PC copy is falling behind.
function PcBackupNotice() {
  const { meta, sync, clock } = useServices();
  const [days, setDays] = useState<number | null>(null);

  const reload = useCallback(async () => {
    try {
      setDays(backupAgeDays(await meta.get<string | null>('last_synced_at', null), clock()));
    } catch (err) {
      logger.error('BackupNotice.reload', err);
    }
  }, [meta, clock]);

  useEffect(() => {
    if (!sync) return;
    void reload();
    return sync.onStatus((status) => {
      if (status.state === 'ok') void reload();
    });
  }, [sync, reload]);

  if (!sync || days === null) return null;
  const text = days === Infinity ? `Not backed up yet. ${HINT}` : `Not backed up for ${days} days. ${HINT}`;
  return <p className="backup-notice" role="status">{text}</p>;
}
