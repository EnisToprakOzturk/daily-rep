import { describe, expect, it, vi } from 'vitest';
import { drawPicture, fitMoves, fitText, HEIGHT, WIDTH } from './draw';
import type { MoveLine, Picture, WorkoutPicture } from './picture';

// Every letter half as wide as it is tall: enough to see whether things fit.
const measure = (text: string, px: number) => text.length * px * 0.5;
const move = (name: string, extra: Partial<MoveLine> = {}): MoveLine => ({ name, text: '4 × 8 · 80 kg', short: '4 sets', record: false, ...extra });
const LONG = 'Single-arm dumbbell overhead press with a slow three second lower';

/** A canvas that only remembers which text went where. */
function recorder() {
  const texts: { text: string; left: number; right: number; y: number; px: number }[] = [];
  vi.stubGlobal('Path2D', class {});
  const own = {
    font: '', textAlign: 'left',
    measureText: (t: string) => ({ width: measure(t, Number(/(\d+(\.\d+)?)px/.exec(own.font)![1])) }),
    fillText: (text: string, x: number, y: number) => {
      const { width } = own.measureText(text);
      const left = own.textAlign === 'right' ? x - width : x;
      texts.push({ text, left, right: left + width, y, px: Number(/(\d+(\.\d+)?)px/.exec(own.font)![1]) });
    },
  };
  const ctx = new Proxy(own as Record<string, unknown>, { get: (t, k: string) => t[k] ?? (() => {}) });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, texts };
}

type Texts = ReturnType<typeof recorder>['texts'];
function expectTidy(texts: Texts) {
  for (const t of texts) {
    expect(t.left, t.text).toBeGreaterThanOrEqual(72);
    expect(t.right, t.text).toBeLessThanOrEqual(WIDTH - 72);
    expect(t.y, t.text).toBeLessThanOrEqual(HEIGHT - 72);
    expect(t.y - t.px * 0.75, t.text).toBeGreaterThanOrEqual(36);
  }
  // A letter reaches about 3/4 of its size up; only some reach down, about 1/5.
  const bottom = (t: Texts[number]) => t.y + (/[gjpqy,]/.test(t.text) ? t.px * 0.2 : 0);
  for (const [i, a] of texts.entries()) {
    for (const b of texts.slice(i + 1)) {
      const apart = a.right <= b.left || b.right <= a.left || bottom(a) <= b.y - b.px * 0.75 || bottom(b) <= a.y - a.px * 0.75;
      expect(apart, `${a.text} | ${b.text}`).toBe(true);
    }
  }
}

describe('fitText', () => {
  it('keeps, shrinks, then cuts', () => {
    expect(fitText(measure, 'Push Day', 100, 50, 400)).toEqual({ text: 'Push Day', px: 100 });
    expect(fitText(measure, 'Push Day', 100, 50, 300).px).toBeLessThanOrEqual(75);
    const cut = fitText(measure, LONG, 100, 50, 400);
    expect(cut.px).toBe(50);
    expect(cut.text.endsWith('…')).toBe(true);
    expect(measure(cut.text, 50)).toBeLessThanOrEqual(400);
  });
  it('does not cut a name that fits, in a font that shrinks unevenly', () => {
    // Small sizes of the iPhone's own font are spaced a little wider.
    const uneven = (text: string, px: number) => text.length * (px * 0.5 + 6);
    for (let n = 5; n < 60; n++) {
      const fit = fitText(uneven, 'a'.repeat(n), 36, 30, 500);
      if (uneven('a'.repeat(n), 30) <= 500) expect(fit.text).toBe('a'.repeat(n));
      expect(uneven(fit.text, fit.px)).toBeLessThanOrEqual(500);
    }
  });
  it('never cuts an emoji in half', () => {
    expect(fitText(measure, '💪💪💪💪💪💪', 100, 100, 260).text).not.toMatch(/\p{Surrogate}/u);
  });
});

describe('fitMoves', () => {
  it('shows all that fit, otherwise says how many are left', () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => move(`M${i}`));
    expect(fitMoves(many(6), 6)).toMatchObject({ more: 0, shown: { length: 6 } });
    expect(fitMoves(many(15), 6)).toMatchObject({ more: 10, shown: { length: 5 } });
  });
});

describe('drawPicture', () => {
  const workout = (look: 'dark' | 'yellow', extra: Partial<WorkoutPicture> = {}): Picture => ({
    kind: 'workout', look, title: LONG, date: '27 Dec', levels: { chest: 'main' },
    stats: [{ value: '1052 min', label: 'Time' }, { value: '116', label: 'Sets' }, { value: '12', label: 'New records' }],
    moves: Array.from({ length: 15 }, (_, i) => move(`${i} ${LONG}`, { record: true, text: '8 @ 60 kg, 8 @ 62.5 kg, 8 @ 65 kg, 6 @ 70 kg, 5 @ 72.5 kg' })), ...extra,
  });
  const all: [string, Picture][] = [
    ['dark workout', workout('dark')], ['yellow workout', workout('yellow')],
    ['line', { kind: 'line', look: 'dark', title: LONG, from: '102.5', to: '112.5 kg', points: [{ date: '3 Oct', value: 102.5 }, { date: '27 Dec', value: 112.5 }], caption: '10 kg heavier in 12 weeks' }],
    ['best', { kind: 'best', look: 'yellow', heading: 'New personal best', big: '112.5', unit: 'kg · 12 reps', title: LONG, note: 'Before: 110 kg · started at 102.5 kg on 3 Oct' }],
  ];

  it.each(all)('%s: nothing leaves the picture or runs into its neighbour', (_, p) => {
    const { ctx, texts } = recorder();
    drawPicture(ctx, p);
    expect(texts.length).toBeGreaterThan(3);
    expectTidy(texts);
  });

  describe('a workout of any length', () => {
    const moves = (n: number, extra: Partial<MoveLine> = {}) => Array.from({ length: n }, (_, i) => move(`Move ${i + 1}`, extra));
    const draw = (look: 'dark' | 'yellow', extra: Partial<WorkoutPicture>) => {
      const { ctx, texts } = recorder();
      drawPicture(ctx, workout(look, extra));
      return texts;
    };
    const looks = ['dark', 'yellow'] as const;

    it.each(looks)('%s: stays tidy with short and long names', (look) => {
      for (const n of [1, 3, 5, 6, 12, 15]) {
        for (const title of ['Push Day', 'Upper body strength and core', LONG]) {
          expectTidy(draw(look, { title, moves: moves(n, { record: true }) }));
          expectTidy(draw(look, { title, moves: moves(n).map((m) => ({ ...m, name: LONG })) }));
        }
      }
    });
    it.each(looks)('%s: shows 12 moves, and counts what is left of 20', (look) => {
      const names = draw(look, { title: 'Push Day', moves: moves(12) }).map((t) => t.text);
      expect(names).toEqual(expect.arrayContaining(['Move 1', 'Move 12']));
      expect(names.some((t) => t.endsWith('more'))).toBe(false);
      const many = draw(look, { title: 'Push Day', moves: moves(20) }).map((t) => t.text);
      const shown = many.filter((t) => t.startsWith('Move ')).length;
      expect(many).toContain(`+${20 - shown} more`);
    });
    it.each(looks)('%s: a short workout gets bigger rows, but not when the sets would no longer fit', (look) => {
      const px = (extra: Partial<MoveLine>) => draw(look, { title: 'Push Day', moves: moves(3, extra) }).find((t) => t.text === 'Move 1')!.px;
      expect(px({})).toBeGreaterThanOrEqual(48);
      expect(px({ text: '8 @ 60 kg, 8 @ 62.5 kg, 8 @ 65 kg, 6 @ 70 kg, 5 @ 72.5 kg' })).toBe(36);
    });
    it.each(looks)('%s: the title gives room to a long workout', (look) => {
      const px = (n: number) => draw(look, { title: 'Push Day', moves: moves(n) }).find((t) => t.text === 'Push Day')!.px;
      expect(px(12)).toBeLessThanOrEqual(110);
      expect(px(3)).toBeLessThanOrEqual(180);
    });
  });

  it('gives a long name two lines on yellow before cutting it', () => {
    const draw = (title: string) => {
      const { ctx, texts } = recorder();
      drawPicture(ctx, workout('yellow', { title }));
      return texts;
    };
    expect(draw('Upper body strength and core').map((t) => t.text)).toEqual(expect.arrayContaining(['Upper body', 'strength and core']));
    expect(draw('Push Day').map((t) => t.text)).toContain('Push Day');
    // One word can't be split, so it is cut.
    expect(draw('A'.repeat(60)).some((t) => /^A+…$/.test(t.text))).toBe(true);
  });

  it('gives a long name two lines on dark too', () => {
    const { ctx, texts } = recorder();
    drawPicture(ctx, workout('dark', { title: 'Upper body strength and core' }));
    expect(texts.map((t) => t.text)).toEqual(expect.arrayContaining(['Upper body', 'strength and core']));
  });

  it('draws the numbers of a workout all the same size, with space between them', () => {
    const { ctx, texts } = recorder();
    drawPicture(ctx, workout('yellow'));
    const [a, b, c] = ['1052 min', '116', '12'].map((v) => texts.find((t) => t.text === v)!);
    expect(new Set([a.px, b.px, c.px]).size).toBe(1);
    expect(b.left - a.right).toBeGreaterThanOrEqual(48);
    expect(c.left - b.right).toBeGreaterThanOrEqual(48);
  });

  it('uses the short text for sets that do not fit, and counts the moves left out', () => {
    const { ctx, texts } = recorder();
    drawPicture(ctx, workout('dark'));
    expect(texts.filter((t) => t.text === '4 sets')).toHaveLength(11);
    expect(texts.some((t) => t.text === '+4 more')).toBe(true);
  });

  it('writes the full text where there is room', () => {
    const { ctx, texts } = recorder();
    drawPicture(ctx, workout('yellow', { title: 'Push Day', moves: [move('Bench press')] }));
    expect(texts.map((t) => t.text)).toEqual(expect.arrayContaining(['Push Day', 'Workout done · 27 Dec', 'Bench press', '4 × 8 · 80 kg', 'Daily Rep']));
  });
});
