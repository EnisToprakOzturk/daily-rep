import { logger } from '../../lib/logger';
import type { SyncService } from '../sync/types';
import type { StarterService } from './starterService';

/** PC setup: a new phone gets the starter moves only after a sync showed what the PC already has. */
export function seedAfterSync({ sync, starters }: { sync: SyncService; starters: StarterService }): () => void {
  async function seed(): Promise<void> {
    if ((await starters.seedIfNew()) === 0) return;
    // WHY wait first: 'ok' is reported while that sync is still running, and syncNow() would only join it,
    // leaving the new moves unsent. If it fails after all, the next one still sends them.
    if (sync.isSyncing()) await sync.syncNow().catch(() => undefined);
    await sync.syncNow();
  }

  return sync.onStatus(({ state }) => {
    if (state === 'ok') seed().catch((err: unknown) => logger.error('seedAfterSync', err));
  });
}
