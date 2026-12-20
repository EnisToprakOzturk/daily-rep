import type { ISO, SyncMeta, TableName } from '../../db/types';

// Contract with the FastAPI backend ("How sync works" in backend/README.md). Keep in sync with backend/app/schemas.py.
export const TABLES: readonly TableName[] = [
  'exercises', 'routines', 'routine_exercises', 'workout_sessions',
  'set_logs', 'habits', 'habit_logs', 'daily_logs',
] as const;

export type SyncChanges = Partial<Record<TableName, SyncMeta[]>>;
export interface SyncRequest { last_synced_at: ISO | null; changes: SyncChanges }
export interface SyncResponse { server_time: ISO; changes: SyncChanges }

export interface SyncResult {
  pushed: number;
  pulled: number;
  photosUploaded: number;
  photosDownloaded: number;
}

export type SyncState = 'syncing' | 'ok' | 'offline' | 'error';
export interface SyncStatus {
  state: SyncState;
  at: ISO;
  pushed?: number;
  pulled?: number;
  message?: string;
}
export type SyncStatusListener = (status: SyncStatus) => void;

export interface SyncService {
  syncNow(): Promise<SyncResult>;
  isSyncing(): boolean;
  // Returns an unsubscribe function so React effects can clean up.
  onStatus(listener: SyncStatusListener): () => void;
}

export interface ApiClient {
  sync(body: SyncRequest): Promise<SyncResponse>;
  putPhoto(id: string, blob: Blob): Promise<void>;
  getPhoto(id: string): Promise<Blob | null>;
}
