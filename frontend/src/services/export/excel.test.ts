import { describe, it, expect } from 'vitest';
import { buildWorkbook } from './excel';

describe('buildWorkbook', () => {
  it('returns a non-empty xlsx blob', async () => {
    const blob = await buildWorkbook({
      daily: [], habits: [], activities: [], sets: [],
      workouts: [{ date: '2026-11-10', start_time: '11:00', routine: 'Pull Day', duration_minutes: 40, sets: 9 }],
    });
    expect(blob.size).toBeGreaterThan(0);
    // xlsx is a zip: it starts with "PK".
    // jsdom's Blob has no arrayBuffer(); FileReader works everywhere.
    const buf = await new Promise<ArrayBuffer>((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result as ArrayBuffer);
      r.readAsArrayBuffer(blob.slice(0, 2));
    });
    const head = new Uint8Array(buf);
    expect(String.fromCharCode(...head)).toBe('PK');
  });
});
