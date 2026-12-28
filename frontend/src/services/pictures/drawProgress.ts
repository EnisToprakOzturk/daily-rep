import { EDGE, footer, INNER, LINE, measureIn, REST, RIGHT, rule, SOFT, TEXT, write, YELLOW, type Ctx } from './canvas';
import type { BarsPicture, LinePicture } from './picture';

/** "60 → 80 kg", shrunk together so the two numbers keep their proportion. `size` 1 is the largest. */
function headline(ctx: Ctx, from: string, to: string, y: number, size: number) {
  const measure = measureIn(ctx, 'display');
  const [fromPx, toPx, arrow, gap] = [150, 300, 84, 36].map((n) => n * size);
  const scale = Math.min(1, (INNER - arrow - 2 * gap - 4) / (measure(from, fromPx) + measure(to, toPx)));
  const x = EDGE + write(ctx, from, EDGE, y, { face: 'display', px: Math.floor(fromPx * scale), color: SOFT }) + gap;
  const middle = y - 32 * size;
  const head = 22 * size;
  ctx.strokeStyle = SOFT;
  ctx.lineWidth = 7 * size;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x, middle);
  ctx.lineTo(x + arrow, middle);
  ctx.moveTo(x + arrow - head, middle - head);
  ctx.lineTo(x + arrow, middle);
  ctx.lineTo(x + arrow - head, middle + head);
  ctx.stroke();
  write(ctx, to, x + arrow + gap, y, { face: 'display', px: Math.floor(toPx * scale), color: YELLOW });
}

function dates(ctx: Ctx, start: string, end: string, y: number) {
  write(ctx, start, EDGE, y, { face: 'plain', px: 32, color: SOFT });
  write(ctx, end, RIGHT, y, { face: 'plain', px: 32, color: SOFT, right: true });
}

interface Label { left: number; width: number }
const inside = (left: number, width: number) => Math.min(Math.max(left, EDGE), RIGHT - width);

/** Which numbers to write: the first and the last always, the others from the newest back while there is room. */
function withRoom(labels: Label[], wanted: (i: number) => boolean): number[] {
  const last = labels.length - 1;
  const kept = [0, last];
  const free = (a: Label) => kept.every((k) => a.left >= labels[k].left + labels[k].width + 10 || a.left + a.width + 10 <= labels[k].left);
  for (let i = last - 1; i > 0; i--) if (wanted(i) && free(labels[i])) kept.push(i);
  return kept;
}

export function drawLine(ctx: Ctx, p: LinePicture) {
  write(ctx, p.title, EDGE, 172, { face: 'display', px: 120, minPx: 64, color: TEXT });
  headline(ctx, p.from, p.to, 490, 1);

  const values = p.points.map((x) => x.value);
  const low = Math.min(...values);
  const span = Math.max(...values) - low || 1;
  const step = 880 / Math.max(1, values.length - 1);
  const last = values.length - 1;
  const at = values.map((v, i): [number, number] => [100 + i * step, 952 - ((v - low) / span) * 290]);
  rule(ctx, 996, LINE);
  ctx.strokeStyle = TEXT;
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  at.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.stroke();

  /** How high the line is at `x`, between two workouts too. */
  const heightAt = (x: number) => {
    const i = Math.min(last - 1, Math.max(0, Math.floor((x - 100) / step)));
    return at[i][1] + ((at[i + 1][1] - at[i][1]) * (x - at[i][0])) / step;
  };
  const measure = measureIn(ctx, 'bold');
  const labels = p.points.map(({ text }, i) => {
    const [x, y] = at[i];
    const px = i === last ? 42 : 34;
    const width = measure(text, px);
    if (i === last) return { left: inside(x - width / 2, width), y: y - 40, width, px };
    const left = inside(x - width / 2 - (i === 0 ? 0 : 12), width);
    if (heightAt(left + width) > y - 10) return { left, y: y - 28, width, px };
    // The line jumps up here and would run through the number: beside the first dot, left of any other.
    return i === 0 ? { left: x + 24, y: y + 32, width, px } : { left: inside(x - width, width), y: y - 28, width, px };
  });
  const dot = ([x, y]: [number, number], r: number, color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fill();
  };
  for (const i of withRoom(labels, (n) => values[n] > values[n - 1])) {
    dot(at[i], i === last ? 24 : i === 0 ? 14 : 12, i === last ? YELLOW : TEXT);
    write(ctx, p.points[i].text, labels[i].left, labels[i].y, { face: 'bold', px: labels[i].px, color: TEXT });
  }
  dates(ctx, p.points[0].date, p.points[last].date, 1040);
  write(ctx, p.caption, EDGE, 1148, { face: 'bold', px: 44, minPx: 30, color: TEXT });
  footer(ctx, TEXT, YELLOW);
}

/** Rounded at the top only. Not roundRect: iPhones before iOS 16 don't have it. */
function bar(ctx: Ctx, x: number, top: number, width: number, bottom: number, color: string) {
  const r = Math.min(8, width / 2);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, bottom);
  ctx.arcTo(x, top, x + r, top, r);
  ctx.arcTo(x + width, top, x + width, bottom, r);
  ctx.lineTo(x + width, bottom);
  ctx.fill();
}

export function drawBars(ctx: Ctx, p: BarsPicture) {
  write(ctx, p.title, EDGE, 150, { face: 'display', px: 104, minPx: 60, color: TEXT });
  headline(ctx, p.from, p.to, 372, 0.7);

  const bottom = 990;
  const step = INNER / p.bars.length;
  // A share of the step, so even hundreds of bars keep some width.
  const width = Math.min(96, step - Math.min(16, step * 0.22));
  const most = Math.max(...p.bars.map((b) => b.value));
  const middle = (i: number) => EDGE + (i + 0.5) * step;
  // From zero: cut off, the first bars would look like almost nothing was lifted.
  const top = (i: number) => bottom - (p.bars[i].value / most) * 460;
  p.bars.forEach((b, i) => bar(ctx, middle(i) - width / 2, top(i), width, bottom, b.best ? YELLOW : REST));

  const px = 30;
  const measure = measureIn(ctx, 'bold');
  const labels = p.bars.map((b, i) => {
    const w = measure(b.text, px);
    return { left: inside(middle(i) - w / 2, w), width: w };
  });
  const all = withRoom(labels, () => true);
  for (const i of all.length === labels.length ? all : withRoom(labels, (n) => p.bars[n].best)) {
    const { left, width: w } = labels[i];
    // Above every bar it reaches over, not only its own.
    const under = p.bars.map((_, n) => n).filter((n) => middle(n) + width / 2 > left && middle(n) - width / 2 < left + w);
    const { best, text } = p.bars[i];
    write(ctx, text, left, Math.min(...under.map(top)) - 14, { face: best ? 'bold' : 'plain', px, color: best ? TEXT : SOFT });
  }
  rule(ctx, bottom, LINE);
  dates(ctx, p.start, p.end, 1036);
  write(ctx, p.caption, EDGE, 1120, { face: 'bold', px: 44, minPx: 30, color: TEXT });
  write(ctx, p.note, EDGE, 1172, { face: 'plain', px: 34, color: SOFT });
  footer(ctx, TEXT, YELLOW);
}
