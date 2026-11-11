import { describe, expect, it } from 'vitest';
import { dailyLogId, habitLogId } from './ids';

describe('ids', () => {
  // Hardcoded on purpose: ids already on the server depend on these values never changing.
  it('habitLogId is stable for a known input', () => {
    expect(habitLogId('h1', '2026-11-11')).toBe('713b1113-f230-57be-89b9-af0672b2fa7a');
    expect(habitLogId('h1', '2026-11-11')).toBe(habitLogId('h1', '2026-11-11'));
  });

  it('dailyLogId is stable for a known input', () => {
    expect(dailyLogId('2026-11-11')).toBe('d434d208-18f5-5424-a751-f1354d842cf9');
  });

  it('different dates give different ids', () => {
    expect(habitLogId('h1', '2026-11-11')).not.toBe(habitLogId('h1', '2026-11-12'));
    expect(dailyLogId('2026-11-11')).not.toBe(dailyLogId('2026-11-12'));
  });

  it('different habits give different ids', () => {
    expect(habitLogId('h1', '2026-11-11')).not.toBe(habitLogId('h2', '2026-11-11'));
  });

  it('a habit log and a daily log for the same date never share an id', () => {
    expect(habitLogId('', '2026-11-11')).not.toBe(dailyLogId('2026-11-11'));
  });
});
