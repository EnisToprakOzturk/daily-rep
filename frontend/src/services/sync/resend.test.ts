import { describe, it, expect } from 'vitest';
import { makeTestDb } from '../../../test/fixtures';
import { newRow } from '../../db/rows';
import type { Exercise, Routine } from '../../db/types';
import { markAllForResend } from './resend';

describe('markAllForResend', () => {
  it('marks every row and photo for sending again without changing updated_at', async () => {
    const db = makeTestDb();
    const e = { ...newRow<Exercise>({ name: 'Pull-up', kind: 'reps', notes: '', has_photo: true, weight_kg: null, per_side: false, main_muscles: '', helper_muscles: '' }), _dirty: 0 as const };
    const r = { ...newRow<Routine>({ name: 'A', position: 0 }), _dirty: 0 as const, deleted_at: '2026-12-01T00:00:00.000Z' };
    await db.exercises.add(e);
    await db.routines.add(r);
    await db.photos.put({ exercise_id: e.id, blob: new Blob(['x']), uploaded: 1 });

    expect(await markAllForResend(db)).toBe(2);
    expect(await db.exercises.get(e.id)).toEqual({ ...e, _dirty: 1 });
    expect((await db.routines.get(r.id))?._dirty).toBe(1); // tombstones too, so deletions reach a restored PC
    expect((await db.photos.get(e.id))?.uploaded).toBe(0);
  });
});
