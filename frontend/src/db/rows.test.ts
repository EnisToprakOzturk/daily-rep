import { describe, it, expect } from 'vitest';
import { newRow, touch, softDelete } from './rows';
import type { Routine } from './types';
import { makeTestDb } from '../../test/fixtures';

const T0 = new Date('2026-01-01T10:00:00.000Z');
const T1 = new Date('2026-01-02T10:00:00.000Z');

describe('rows', () => {
  it('newRow fills sync metadata', () => {
    const r = newRow<Routine>({ name: 'Push', position: 0 }, T0);
    expect(r.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(r.updated_at).toBe(T0.toISOString());
    expect(r.deleted_at).toBeNull();
    expect(r._dirty).toBe(1);
    expect(r.name).toBe('Push');
  });

  it('newRow uses a caller-supplied id with identical sync metadata', () => {
    const r = newRow<Routine>({ name: 'Push', position: 0 }, T0, 'fixed-id');
    expect(r.id).toBe('fixed-id');
    expect(r.updated_at).toBe(T0.toISOString());
    expect(r.deleted_at).toBeNull();
    expect(r._dirty).toBe(1);
  });

  it('touch bumps updated_at and marks dirty', () => {
    const r = { ...newRow<Routine>({ name: 'Push', position: 0 }, T0), _dirty: 0 as const };
    const t = touch(r, { name: 'Pull' }, T1);
    expect(t.name).toBe('Pull');
    expect(t.updated_at).toBe(T1.toISOString());
    expect(t._dirty).toBe(1);
    expect(r.name).toBe('Push');
  });

  it('softDelete sets deleted_at and marks dirty', () => {
    const r = { ...newRow<Routine>({ name: 'Push', position: 0 }, T0), _dirty: 0 as const };
    const d = softDelete(r, T1);
    expect(d.deleted_at).toBe(T1.toISOString());
    expect(d.updated_at).toBe(T1.toISOString());
    expect(d._dirty).toBe(1);
  });

  it('persists rows through a fresh db', async () => {
    const db = makeTestDb();
    const r = newRow<Routine>({ name: 'Legs', position: 1 }, T0);
    await db.routines.put(r);
    expect(await db.routines.where('_dirty').equals(1).count()).toBe(1);
    db.close();
  });
});
