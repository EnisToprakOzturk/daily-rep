import { beforeEach, describe, expect, it } from 'vitest';
import { makeTestDb } from '../../../test/fixtures';
import { createDailyLogRepo } from './dailyLogRepo';
import { dailyLogId } from '../ids';
import { newRow, softDelete } from '../rows';
import type { DailyLog } from '../types';

let db: ReturnType<typeof makeTestDb>;
let repo: ReturnType<typeof createDailyLogRepo>;
beforeEach(() => { db = makeTestDb(); repo = createDailyLogRepo(db); });

describe('dailyLogRepo', () => {
  it('get returns null when absent', async () => {
    expect(await repo.get('2026-11-11')).toBeNull();
  });
  it('upsert keeps one row per date and merges fields', async () => {
    await repo.upsert('2026-11-11', { sleep_minutes: 420 });
    const r = await repo.upsert('2026-11-11', { note: 'ok' });
    expect(await db.daily_logs.where('date').equals('2026-11-11').count()).toBe(1);
    expect(r.sleep_minutes).toBe(420);
    expect(r.note).toBe('ok');
    expect(r._dirty).toBe(1);
  });
  it('upsert twice for the same date gives one row with the deterministic id', async () => {
    const a = await repo.upsert('2026-11-11', { sleep_minutes: 420 });
    const b = await repo.upsert('2026-11-11', { note: 'ok' });
    expect(a.id).toBe(dailyLogId('2026-11-11'));
    expect(b.id).toBe(a.id);
    expect(await db.daily_logs.count()).toBe(1);
  });
  it('upsert after a soft delete revives the same id, without the deleted values', async () => {
    const row = await repo.upsert('2026-11-11', { sleep_minutes: 420, note: 'old' });
    await db.daily_logs.put({ ...softDelete(row), _dirty: 0 });
    expect(await repo.get('2026-11-11')).toBeNull();
    const revived = await repo.upsert('2026-11-11', { note: 'new' });
    expect(revived).toMatchObject({ id: row.id, note: 'new', sleep_minutes: null, deleted_at: null, _dirty: 1 });
    expect(await db.daily_logs.count()).toBe(1);
  });
  it('upsert reuses a legacy random-id row for the same date', async () => {
    // Rows made before deterministic ids may already be on the server; a second row would break UNIQUE(date).
    const legacy = { ...newRow<DailyLog>({ date: '2026-11-11', sleep_minutes: 400, note: '' }), _dirty: 0 as const };
    await db.daily_logs.put(legacy);
    const row = await repo.upsert('2026-11-11', { note: 'x' });
    expect(row).toMatchObject({ id: legacy.id, sleep_minutes: 400, note: 'x' });
    expect(await db.daily_logs.count()).toBe(1);
  });
  it('between is inclusive', async () => {
    for (const d of ['2026-11-09', '2026-11-10', '2026-11-11']) await repo.upsert(d, { note: d });
    expect((await repo.between('2026-11-10', '2026-11-11')).map((l) => l.date).sort()).toEqual(['2026-11-10', '2026-11-11']);
  });
});
