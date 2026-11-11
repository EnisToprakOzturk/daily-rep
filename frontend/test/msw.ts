import { afterAll, afterEach, beforeAll } from 'vitest';
import { setupServer } from 'msw/node';
import { http, HttpResponse } from 'msw';
import type { TableName } from '../src/db/types';
import type { SyncRequest, SyncResponse } from '../src/services/sync/types';

// Absolute base: Node's fetch cannot resolve the app's relative '/api'.
export const API = 'http://localhost/api';

export const server = setupServer();

// WHY: 'error' makes an unexpected request fail the test instead of silently hitting nothing.
export function setupMswServer(): void {
  beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
  afterEach(() => server.resetHandlers());
  afterAll(() => server.close());
}

type WireRow = Record<string, unknown>;

// Mirrors the backend's unique constraints (docs/backend-handoff.md B1). Postgres checks them per statement
// and counts tombstones too, so a soft-deleted row still blocks a second row with the same key.
const UNIQUE_KEYS: Partial<Record<TableName, (r: WireRow) => string>> = {
  habit_logs: (r) => `${String(r.habit_id)}|${String(r.date)}`,
  daily_logs: (r) => String(r.date),
};

// A last-write-wins server that follows the handoff contract closely enough to catch contract bugs:
// one transaction per request (any unique violation rejects the whole batch with 409 + detail),
// upsert by id only when strictly newer, and rows written by a request are not echoed back to it.
export function fakeSyncServer() {
  const store = new Map<string, Map<string, WireRow>>();
  let seq = 0;
  const stamp = () => new Date(Date.parse('2026-11-12T00:00:00.000Z') + (seq += 1) * 1000).toISOString();
  const tableIn = (s: Map<string, Map<string, WireRow>>, t: string) => {
    const table = s.get(t) ?? new Map<string, WireRow>();
    s.set(t, table);
    return table;
  };
  const rejected: string[] = [];

  const handler = http.post(`${API}/sync`, async ({ request }) => {
    const body = (await request.json()) as SyncRequest;
    // Like now() in Postgres: one instant for the whole transaction, also used as server_time.
    const txTime = stamp();
    const draft = new Map([...store].map(([t, rows]) => [t, new Map(rows)]));
    const written = new Set<string>();
    for (const [t, rows] of Object.entries(body.changes)) {
      const table = tableIn(draft, t);
      const keyOf = UNIQUE_KEYS[t as TableName];
      for (const row of rows as unknown as WireRow[]) {
        const id = row.id as string;
        const stored = table.get(id);
        if (stored && Date.parse(row.updated_at as string) <= Date.parse(stored.updated_at as string)) continue;
        if (keyOf) {
          const clash = [...table.values()].find((r) => r.id !== id && keyOf(r) === keyOf(row));
          if (clash) {
            const detail = `duplicate key value violates unique constraint on ${t} (${keyOf(row)}): ${id} vs ${String(clash.id)}`;
            rejected.push(detail);
            return HttpResponse.json({ detail }, { status: 409 });
          }
        }
        table.set(id, { ...row, server_updated_at: txTime });
        written.add(`${t}/${id}`);
      }
    }
    store.clear();
    for (const [t, rows] of draft) store.set(t, rows);

    const since = body.last_synced_at ? Date.parse(body.last_synced_at) : -Infinity;
    const changes: Record<string, WireRow[]> = {};
    for (const [t, table] of store) {
      const out = [...table.values()]
        .filter((r) => Date.parse(r.server_updated_at as string) > since && !written.has(`${t}/${String(r.id)}`))
        .map((r) => {
          const copy = { ...r };
          delete copy.server_updated_at;
          return copy;
        });
      if (out.length > 0) changes[t] = out;
    }
    return HttpResponse.json({ server_time: txTime, changes } as unknown as SyncResponse);
  });

  const seed = (t: TableName, row: WireRow) => {
    const copy = { ...row };
    delete copy._dirty;
    tableIn(store, t).set(row.id as string, { ...copy, server_updated_at: stamp() });
  };
  const rows = (t: TableName) => [...tableIn(store, t).values()];
  const live = (t: TableName) => rows(t).filter((r) => r.deleted_at === null);
  return { handler, seed, rows, live, rejected };
}
