import { useCallback, useEffect, useState } from 'react';
import { useServices } from '../../services/container';
import { backupAgeDays } from '../../services/foregroundSync';
import { logger } from '../../lib/logger';

const HINT = 'Open the app at home with the PC on.';

// The phone is the main copy of the data; this nudges the user when the PC copy is falling behind.
export default function BackupNotice() {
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
