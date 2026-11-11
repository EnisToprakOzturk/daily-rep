import { NotFoundError } from '../../lib/errors';

// Soft-deleted rows must look absent to callers, so every get-by-id goes through here.
export function requireLive<T extends { deleted_at: string | null }>(row: T | undefined, what: string, id: string): T {
  if (!row || row.deleted_at !== null) throw new NotFoundError(`${what} not found: ${id}`);
  return row;
}

export const isLive = <T extends { deleted_at: string | null }>(row: T): boolean => row.deleted_at === null;
