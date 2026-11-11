import { beforeEach, describe, expect, it } from 'vitest';
import { makeTestDb } from '../../../test/fixtures';
import { createDailyLogRepo } from './dailyLogRepo';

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
  it('between is inclusive', async () => {
    for (const d of ['2026-11-09', '2026-11-10', '2026-11-11']) await repo.upsert(d, { note: d });
    expect((await repo.between('2026-11-10', '2026-11-11')).map((l) => l.date).sort()).toEqual(['2026-11-10', '2026-11-11']);
  });
});
