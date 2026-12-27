import { describe, expect, it } from 'vitest';
import { effectiveWeight, formatKg, parseKg, stepKg, withWeight } from './weight';

describe('formatKg', () => {
  it('drops a trailing .0 and keeps halves', () => {
    expect(formatKg(12.5)).toBe('12.5 kg');
    expect(formatKg(10)).toBe('10 kg');
    expect(formatKg(14.8)).toBe('14.8 kg');
  });
});

describe('stepKg', () => {
  it('moves by 2.5 kg', () => {
    expect(stepKg(10, 1)).toBe(12.5);
  });
  it('never goes below 0', () => {
    expect(stepKg(0, -1)).toBe(0);
    expect(stepKg(1, -1)).toBe(0);
  });
  it('rounds away float drift', () => {
    expect(stepKg(12.3, 1)).toBe(14.8);
  });
});

describe('parseKg', () => {
  it('blank means unweighted', () => {
    expect(parseKg('')).toBeNull();
    expect(parseKg('   ')).toBeNull();
  });
  it('accepts 0 and decimals', () => {
    expect(parseKg(' 7.5 ')).toBe(7.5);
    expect(parseKg('0')).toBe(0);
  });
  it('accepts a comma decimal (Turkish iOS keypad has no dot)', () => {
    expect(parseKg('12,5')).toBe(12.5);
  });
  it('rejects values above 1000 kg so sync never overflows the server column', () => {
    expect(parseKg('1000')).toBe(1000);
    expect(parseKg('1000.5')).toBe('invalid');
    expect(parseKg('1e5')).toBe('invalid');
  });
  it('rejects negatives and junk', () => {
    expect(parseKg('-5')).toBe('invalid');
    expect(parseKg('abc')).toBe('invalid');
  });
});

describe('withWeight', () => {
  it('appends the weight only when there is one', () => {
    expect(withWeight('8 reps', null)).toBe('8 reps');
    expect(withWeight('8 reps', 0)).toBe('8 reps @ 0 kg');
    expect(withWeight('40s', 10)).toBe('40s @ 10 kg');
  });
});

describe('effectiveWeight', () => {
  it.each([
    [{ weight_kg: 80 }, { weight_kg: 60 }, 60],
    [{ weight_kg: 80 }, { weight_kg: 0 }, 0],
    [{ weight_kg: 80 }, { weight_kg: null }, 80],
    [{ weight_kg: 80 }, {}, 80], // saved before the field existed
    [{ weight_kg: 80 }, null, 80],
    [{ weight_kg: null }, { weight_kg: 60 }, null], // bodyweight never shows a weight
    [null, { weight_kg: 60 }, null],
  ])('effectiveWeight(%o, %o) is %s', (exercise, item, kg) => {
    expect(effectiveWeight(exercise, item)).toBe(kg);
  });
});
