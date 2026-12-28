// Which numbers fit on the chart, and where. Worked out here and not by the browser, so it can be tested without one.

export const HEIGHT = 210;
/** The highest point, in percent of the height: above it is room for its number and the "Next" label. */
export const TOP = 76;

const LINE = 15; // px one line of numbers takes
const GAP = 3; // px between two numbers next to each other
const ABOVE = 8;
const BELOW = -24;
// The dot of the picked point is bigger, so its number stands a little further away.
const PICKED = 3;

// Widths at 13px bold in the system font, rounded up. Narrow characters matter: "1:15" is not twice as wide as "15".
const widthOf = (text: string, size = 13) =>
  [...text].reduce((sum, c) => sum + (/[.:’ ]/.test(c) ? 0.33 : /[mMW]/.test(c) ? 0.92 : 0.62), 0) * size;

interface Numbered { value: number; text: string; record: boolean }
interface Room { width: number; columns: number; max: number }

export const heightOf = (value: number, max: number) => (max > 0 ? (value / max) * TOP : 0);

/** For each point the px from the bottom for its number, or null where there is no room. */
export function numberSpots(points: Numbered[], picked: number, { width, columns, max }: Room): (number | null)[] {
  const last = points.length - 1;
  const column = width / columns;
  const boxes = points.map((p, i) => {
    // Below a dip, or the line would run through the number.
    const dip = i > 0 && i < last && points[i - 1].value > p.value && points[i + 1].value >= p.value;
    const y = (heightOf(p.value, max) / 100) * HEIGHT;
    const away = i === picked ? PICKED : 0;
    const half = widthOf(p.text) / 2;
    const center = (i + 0.5) * column;
    // Close to the bottom there is no room below.
    const bottom = dip && y + BELOW - away >= 0 ? y + BELOW - away : y + ABOVE + away;
    return { left: center - half, right: center + half, bottom };
  });
  const apart = (a: number, b: number) =>
    boxes[a].left >= boxes[b].right + GAP || boxes[a].right + GAP <= boxes[b].left || Math.abs(boxes[a].bottom - boxes[b].bottom) >= LINE;

  const newestFirst = points.map((_, i) => i).reverse();
  const shown = new Set([picked]);
  for (const i of [last, 0, ...newestFirst.filter((k) => points[k].record), ...newestFirst]) {
    if ([...shown].every((k) => k === i || apart(i, k))) shown.add(i);
  }
  return boxes.map((b, i) => (shown.has(i) ? b.bottom : null));
}

export const axisFits = (texts: string[], width: number, columns: number) => texts.every((t) => widthOf(t, 12) + GAP <= width / columns);
