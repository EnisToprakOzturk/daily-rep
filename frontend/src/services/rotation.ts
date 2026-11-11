import type { Routine } from '../db/types';

export function nextRoutine(routines: Routine[], lastSessionRoutineId: string | null): Routine | null {
  const ordered = routines.filter(r => r.deleted_at === null).sort((a, b) => a.position - b.position);
  if (ordered.length === 0) return null;
  const idx = lastSessionRoutineId === null ? -1 : ordered.findIndex(r => r.id === lastSessionRoutineId);
  // WHY: an unknown/deleted last routine gives idx -1, which naturally restarts the cycle at the first routine.
  return ordered[(idx + 1) % ordered.length];
}
