import type { Local, SyncMeta } from './types';

// Client-generated UUIDs let rows be created offline without server round-trips. Callers pass `id` only for
// rows whose id must be derived from their unique key (see ids.ts); everything else stays random.
export function newRow<T extends SyncMeta>(
  fields: Omit<T, keyof SyncMeta>,
  now: Date = new Date(),
  id: string = crypto.randomUUID(),
): Local<T> {
  return {
    ...fields,
    id,
    updated_at: now.toISOString(),
    deleted_at: null,
    _dirty: 1,
  } as unknown as Local<T>;
}

// updated_at drives last-write-wins during sync, so every mutation must bump it.
export function touch<T extends SyncMeta>(row: Local<T>, patch: Partial<T>, now: Date = new Date()): Local<T> {
  return { ...row, ...patch, updated_at: now.toISOString(), _dirty: 1 };
}

// Soft delete (tombstone) so the deletion can propagate to the server.
export function softDelete<T extends SyncMeta>(row: Local<T>, now: Date = new Date()): Local<T> {
  return touch(row, { deleted_at: now.toISOString() } as unknown as Partial<T>, now);
}
