import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { makeTestDb } from '../../test/fixtures';
import { createAppServices } from './container';
import { exportBackup, backupFilename, saveBackup } from './backup';

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const readBlob = (b: Blob) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(r.error);
    r.readAsText(b);
  });

describe('exportBackup', () => {
  it('includes every table, soft-deleted and dirty rows', async () => {
    const s = createAppServices(makeTestDb());
    const keep = await s.habits.create('Keep');
    const gone = await s.habits.create('Gone');
    await s.db.habits.put({ ...gone, deleted_at: '2026-11-01T00:00:00.000Z' });
    const blob = await exportBackup(s.db);
    const json = JSON.parse(await readBlob(blob));
    expect(json.version).toBe(1);
    expect(typeof json.exported_at).toBe('string');
    expect(Object.keys(json.tables).sort()).toEqual(
      ['daily_logs', 'exercises', 'habit_logs', 'habits', 'routine_exercises', 'routines', 'set_logs', 'workout_sessions'],
    );
    const ids = json.tables.habits.map((h: { id: string }) => h.id);
    expect(ids).toContain(keep.id);
    expect(ids).toContain(gone.id);
    expect(json.tables.habits.find((h: { id: string }) => h.id === keep.id)._dirty).toBeDefined();
  });
});

describe('backupFilename', () => {
  it('uses the local date', () => {
    expect(backupFilename(new Date(2026, 10, 11, 23, 59))).toBe('daily-rep-backup-2026-11-11.json');
  });
});

describe('saveBackup', () => {
  const blob = new Blob(['{}'], { type: 'application/json' });

  it('shares the file when canShare allows it', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { canShare: () => true, share });
    await saveBackup(blob, 'b.json');
    expect(share).toHaveBeenCalledOnce();
    expect(share.mock.calls[0][0].files[0].name).toBe('b.json');
  });

  it('falls back to an anchor download when share is unavailable', async () => {
    vi.stubGlobal('navigator', {});
    const create = vi.fn().mockReturnValue('blob:x');
    const revoke = vi.fn();
    URL.createObjectURL = create;
    URL.revokeObjectURL = revoke;
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('b.json');
    });
    await saveBackup(blob, 'b.json');
    expect(click).toHaveBeenCalledOnce();
    expect(revoke).toHaveBeenCalledWith('blob:x');
  });

  it('falls back to download when share throws a non-abort error', async () => {
    const share = vi.fn().mockRejectedValue(new Error('boom'));
    vi.stubGlobal('navigator', { canShare: () => true, share });
    URL.createObjectURL = () => 'blob:y';
    URL.revokeObjectURL = () => {};
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await saveBackup(blob, 'b.json');
    expect(click).toHaveBeenCalledOnce();
  });

  it('treats AbortError as a cancel, not an error or fallback', async () => {
    const share = vi.fn().mockRejectedValue(new DOMException('cancelled', 'AbortError'));
    vi.stubGlobal('navigator', { canShare: () => true, share });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await saveBackup(blob, 'b.json');
    expect(click).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
  });
});
