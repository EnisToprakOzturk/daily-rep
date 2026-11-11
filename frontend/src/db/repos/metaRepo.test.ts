import { describe, expect, it } from 'vitest';
import { makeTestDb } from '../../../test/fixtures';
import { createMetaRepo } from './metaRepo';

describe('metaRepo', () => {
  it('returns fallback then stored value', async () => {
    const repo = createMetaRepo(makeTestDb());
    expect(await repo.get('last_synced_at', null)).toBeNull();
    await repo.set('settings', { holdCountdown: 5, quickRestSeconds: 30 });
    expect(await repo.get('settings', { holdCountdown: 3, quickRestSeconds: 60 })).toEqual({ holdCountdown: 5, quickRestSeconds: 30 });
  });
});
