import { logger } from '../lib/logger';
import type { Clock } from './timer';
import type { SyncService } from './sync/types';

const DAY_MS = 86_400_000;
const STALE_AFTER_DAYS = 7;

export interface ForegroundSyncDeps {
  sync: SyncService;
  clock: Clock;
  doc?: Document;
  minIntervalMs?: number;
}

// WHY: an installed iOS web app usually resumes rather than relaunches, so the boot-time sync
// alone can go days without running. Returning to the app is the moment the user is likely home.
export function startForegroundSync({ sync, clock, doc = document, minIntervalMs = 300_000 }: ForegroundSyncDeps): () => void {
  let lastAttempt = -Infinity;
  const onChange = () => {
    if (doc.visibilityState !== 'visible') return;
    const now = clock();
    if (now - lastAttempt < minIntervalMs || sync.isSyncing()) return;
    lastAttempt = now;
    logger.debug('foregroundSync', 'app visible, syncing');
    // Failures away from home are normal; the sync service already reports status, so stay silent here.
    sync.syncNow().catch((err: unknown) => logger.error('foregroundSync', err));
  };
  doc.addEventListener('visibilitychange', onChange);
  return () => doc.removeEventListener('visibilitychange', onChange);
}

/** Whole days since the last successful sync, or null while it is recent enough not to warn. */
export function backupAgeDays(lastSyncedAt: string | null, now: number): number | null {
  if (lastSyncedAt === null) return Infinity;
  const days = Math.floor((now - Date.parse(lastSyncedAt)) / DAY_MS);
  return days > STALE_AFTER_DAYS ? days : null;
}
