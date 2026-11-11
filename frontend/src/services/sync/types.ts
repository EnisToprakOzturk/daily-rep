export interface SyncService {
  syncNow(): Promise<{ pushed: number; pulled: number }>;
  isSyncing(): boolean;
}
