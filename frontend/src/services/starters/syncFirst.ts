import { logger } from '../../lib/logger';
import type { SyncResult } from '../sync/types';

const WAIT_MS = 3000;

/**
 * Catch up with the PC before starters change anything: a move deleted or edited on another phone would otherwise
 * be used as it was. Never fails and never waits long, because adding must also work at the gym; says whether the
 * sync finished, for changes that must not be made on old data.
 */
export function createSyncFirst(syncNow: () => Promise<SyncResult>, waitMs = WAIT_MS): () => Promise<boolean> {
  return async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<string>((resolve) => { timer = setTimeout(() => resolve('timed out'), waitMs); });
    // The sync service already logs and reports its own failures.
    const synced = syncNow().then(() => 'synced', () => 'failed');
    const outcome = await Promise.race([synced, timeout]);
    clearTimeout(timer);
    logger.debug('syncFirst', 'going on', { outcome });
    return outcome === 'synced';
  };
}
