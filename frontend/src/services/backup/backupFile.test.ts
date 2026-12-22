import { Blob as NodeBlob } from 'node:buffer';
import { describe, expect, it } from 'vitest';
import { makeTestDb } from '../../../test/fixtures';
import { createMetaRepo } from '../../db/repos/metaRepo';
import { todayLocal } from '../../lib/dates';
import { readBytes } from '../../lib/readBytes';
import { base64ToBlob, blobToBase64, buildBackup, backupFileName, recordBackup, BACKUP_FORMAT } from './backupFile';

const NOW = new Date('2026-12-22T21:30:00');

async function seeded() {
  const db = makeTestDb();
  const meta = createMetaRepo(db);
  const stamp = { updated_at: '2026-12-20T10:00:00.000Z', _dirty: 1 as const };
  await db.exercises.put({ id: 'e1', name: 'Dips', kind: 'reps', deleted_at: null, ...stamp } as never);
  await db.habits.put({ id: 'h1', name: 'Smoking', kind: 'bad', deleted_at: '2026-12-21T00:00:00.000Z', ...stamp } as never);
  await db.daily_logs.put({ id: 'd1', date: '2026-12-20', sleep_minutes: 420, note: 'ok', deleted_at: null, ...stamp } as never);
  return { db, meta };
}

describe('buildBackup', () => {
  it('includes every data table, soft-deleted rows, and no _dirty', async () => {
    const { db, meta } = await seeded();
    const backup = await buildBackup(db, meta, NOW, 'pc');
    expect(backup.format).toBe(BACKUP_FORMAT);
    expect(backup.app.build).toBe('pc');
    expect(Object.keys(backup.tables).sort()).toEqual(
      ['daily_logs', 'exercises', 'habit_logs', 'habits', 'routine_exercises', 'routines', 'set_logs', 'workout_sessions'],
    );
    expect(backup.tables.exercises).toHaveLength(1);
    expect(backup.tables.habits[0].deleted_at).toBe('2026-12-21T00:00:00.000Z');
    expect(backup.tables.daily_logs[0].note).toBe('ok');
    for (const rows of Object.values(backup.tables)) for (const row of rows) expect(row).not.toHaveProperty('_dirty');
  });

  it('settings are included; sync_token and last_synced_at are not', async () => {
    const { db, meta } = await seeded();
    await meta.set('settings', { holdCountdown: 5, quickRestSeconds: 60 });
    await meta.set('sync_token', 'secret-token');
    await meta.set('last_synced_at', '2026-12-21T00:00:00.000Z');
    const backup = await buildBackup(db, meta, NOW, 'phone');
    expect(backup.settings).toEqual({ holdCountdown: 5, quickRestSeconds: 60 });
    const text = JSON.stringify(backup);
    expect(text).not.toContain('secret-token');
    expect(text).not.toContain('last_synced_at');
  });

  it('photos round-trip through base64', async () => {
    const { db, meta } = await seeded();
    const bytes = new Uint8Array(300_000).map((_, i) => (i * 31) % 256);
    // fake-indexeddb clones jsdom's Blob into an empty object; Node's Blob survives, as a Blob does in real IndexedDB.
    await db.photos.put({ exercise_id: 'e1', blob: new NodeBlob([bytes], { type: 'image/jpeg' }) as unknown as Blob, uploaded: 1 });
    const backup = await buildBackup(db, meta, NOW, 'phone');
    expect(backup.photos).toHaveLength(1);
    expect(backup.photos[0]).toMatchObject({ exercise_id: 'e1', type: 'image/jpeg' });
    const back = new Uint8Array(await readBytes(base64ToBlob(backup.photos[0].data, 'image/jpeg')));
    expect(back).toEqual(bytes);
  });

  it('blobToBase64 matches btoa for small input', async () => {
    expect(await blobToBase64(new Blob(['hello']))).toBe(btoa('hello'));
  });
});

describe('backupFileName', () => {
  it('file name uses the local date', () => {
    expect(backupFileName(NOW)).toBe(`daily-rep-backup-${todayLocal(NOW)}.json`);
  });
});

describe('recordBackup', () => {
  it('sets last_backup_at and clears pre_restore_backup', async () => {
    const db = makeTestDb();
    const meta = createMetaRepo(db);
    await meta.set('pre_restore_backup', { saved_at: 'x', backup: {} });
    await recordBackup(meta, NOW);
    expect(await meta.get('last_backup_at', null)).toBe(NOW.toISOString());
    expect(await meta.get('pre_restore_backup', 'missing')).toBeNull();
  });
});
