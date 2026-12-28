import { describe, expect, it } from 'vitest';
import { axisFits, HEIGHT, numberSpots } from './chartLabels';

const points = (values: number[], text: (v: number) => string = String) =>
  values.map((v, i) => ({ value: v, text: text(v), record: i > 0 && v > Math.max(...values.slice(0, i)) }));
const spots = (values: number[], { picked = values.length - 1, width = 358, columns = values.length, text = String as (v: number) => string } = {}) =>
  numberSpots(points(values, text), picked, { width, columns, max: Math.max(...values) });

describe('numberSpots', () => {
  it('gives every point its number when there is room', () => {
    expect(spots([8, 10, 9, 12]).every((s) => s !== null)).toBe(true);
    expect(spots([6, 7, 7, 8, 6, 9, 9, 8, 10, 11, 10, 12], { columns: 13 }).every((s) => s !== null)).toBe(true);
  });
  it('writes a dip below its point, so the line does not cross the number', () => {
    const [, , dip] = spots([8, 10, 9, 12]);
    const y = (9 / 12) * 0.76 * HEIGHT;
    expect(dip!).toBeLessThan(y);
    expect(spots([8, 10, 9, 12])[1]!).toBeGreaterThan((10 / 12) * 0.76 * HEIGHT);
  });
  it('when it is tight, keeps the picked, newest and first number, and records before the rest', () => {
    const values = Array.from({ length: 60 }, (_, i) => 100 + Math.floor(i / 10));
    const shown = spots(values, { picked: 31 });
    expect([shown[0], shown[31], shown[59]].every((s) => s !== null)).toBe(true);
    expect(shown.filter((s) => s === null).length).toBeGreaterThan(30);
    expect([20, 50].every((i) => shown[i] !== null)).toBe(true);
  });
  it('never lets two numbers touch', () => {
    const text = (v: number) => `${v}.5`;
    const flat = spots(Array(30).fill(77), { text });
    const kept = flat.flatMap((s, i) => (s === null ? [] : [i]));
    const column = 358 / 30;
    for (let k = 1; k < kept.length; k++) expect((kept[k] - kept[k - 1]) * column).toBeGreaterThan(26);
  });
});

describe('axisFits', () => {
  it('needs room for every text in its column', () => {
    expect(axisFits(['J', 'F', 'M'], 358, 12)).toBe(true);
    expect(axisFits(['20 Dec', '23 Dec'], 358, 4)).toBe(true);
    expect(axisFits(['20 Dec', '23 Dec'], 358, 12)).toBe(false);
  });
});
