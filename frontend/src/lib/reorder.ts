import { ValidationError } from './errors';

interface Ordered { id: string; position: number }

// The rows named in `ids` take that order, using only the places they already had: a partial list (just the
// good habits, say) never moves the rows left out. Every row is numbered again from 0, which also repairs
// rows that share a position after two devices each added one.
export function reordered<T extends Ordered>(rows: T[], ids: string[]): T[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const queue = ids.map((id) => {
    const row = byId.get(id);
    if (!row) throw new ValidationError(`Cannot reorder: ${id} is not in the list`);
    return row;
  });
  const moving = new Set(ids);
  let next = 0;
  return rows.map((r, position) => ({ ...(moving.has(r.id) ? queue[next++] : r), position }));
}

export function moved(ids: string[], index: number, direction: -1 | 1): string[] {
  const target = index + direction;
  if (target < 0 || target >= ids.length) return ids;
  const next = [...ids];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}
