import { describe, expect, it } from 'vitest';
import { parseDistance, parseDuration, parseNote } from './activityInput';

describe('parseDistance', () => {
  it('accepts a decimal comma from iOS keyboards', () => {
    expect(parseDistance('5,2', 'km')).toEqual({ ok: true, value: { distance_m: 5200, distance_unit: 'km' } });
  });
  it('stores meters as entered', () => {
    expect(parseDistance('1500', 'm')).toEqual({ ok: true, value: { distance_m: 1500, distance_unit: 'm' } });
  });
  it('blank means not measured', () => {
    expect(parseDistance('  ', 'km')).toEqual({ ok: true, value: null });
  });
  it.each([
    ['1.255', 'km', 'Use up to 2 decimals for km'],
    ['1500.5', 'm', 'Use whole meters'],
    ['1001', 'km', 'Distance is too large'],
    ['0', 'km', 'Distance must be more than 0'],
    ['-3', 'm', 'Distance must be more than 0'],
    ['abc', 'km', 'Distance must be more than 0'],
  ] as const)('rejects %s %s', (text, unit, error) => {
    expect(parseDistance(text, unit)).toEqual({ ok: false, error });
  });
});

describe('parseDuration', () => {
  it('both blank means not measured', () => {
    expect(parseDuration('', '')).toEqual({ ok: true, value: null });
  });
  it('combines hours and minutes; a blank field counts as 0', () => {
    expect(parseDuration('1', '5')).toEqual({ ok: true, value: 65 });
    expect(parseDuration('', '45')).toEqual({ ok: true, value: 45 });
  });
  it('rejects a zero duration', () => {
    expect(parseDuration('0', '0')).toEqual({ ok: false, error: 'Duration must be more than 0' });
  });
  it.each([['24', '0'], ['1', '60'], ['1.5', '0']])('rejects out-of-range %s h %s m', (h, m) => {
    expect(parseDuration(h, m)).toEqual({ ok: false, error: 'Hours 0–23, minutes 0–59' });
  });
});

describe('parseNote', () => {
  it('trims the name', () => {
    expect(parseNote('  Swim ')).toEqual({ ok: true, value: 'Swim' });
  });
  it('rejects names over 60 characters', () => {
    expect(parseNote('x'.repeat(61))).toEqual({ ok: false, error: 'Name is too long (max 60)' });
  });
});
