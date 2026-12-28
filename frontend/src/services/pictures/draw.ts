import { HEAD, VIEW_BOX, VIEWS } from '../../components/muscleShapes';
import { logger } from '../../lib/logger';
import type { MuscleLevels } from '../../lib/muscles';
import type { BestPicture, LinePicture, MoveLine, Picture, WorkoutPicture } from './picture';

// 4:5, the tallest picture Instagram shows whole; WhatsApp shows it whole too.
export const WIDTH = 1080;
export const HEIGHT = 1350;
const EDGE = 72;
const INNER = WIDTH - 2 * EDGE;
const RIGHT = WIDTH - EDGE;

// The app's colours (theme.css). Written out: a canvas can't use CSS variables, and a sent picture never changes theme.
const BG = '#17191C';
const TEXT = '#ECE8DF';
const SOFT = '#A3A8AE'; // lighter than the app's grey: a picture in a chat is seen small
const LINE = '#2E3338';
const YELLOW = '#E8C547';
const FAINT = 'rgba(23, 25, 28, 0.35)'; // lines on yellow
const BODY = { main: YELLOW, helper: '#86742F', rest: '#4B525A', body: '#2C3137' };

const DISPLAY = "'Big Shoulders Display', -apple-system, system-ui, sans-serif";
const PLAIN = "-apple-system, system-ui, 'Segoe UI', sans-serif";
type Face = 'display' | 'bold' | 'plain';
const fontOf = (face: Face, px: number) =>
  (face === 'display' ? `800 ${px}px ${DISPLAY}` : `${face === 'bold' ? 600 : 400} ${px}px ${PLAIN}`);

type Measure = (text: string, px: number) => number;

/** Smaller until it fits; at the smallest size, cut with "…". */
export function fitText(measure: Measure, text: string, px: number, minPx: number, width: number): { text: string; px: number } {
  const full = measure(text, px);
  if (full <= width) return { text, px };
  // Step by step from there: not every font shrinks evenly.
  for (let size = Math.max(minPx, Math.floor((px * width) / full)); size >= minPx; size--) {
    if (measure(text, size) <= width) return { text, px: size };
  }
  const letters = [...text]; // by character, so an emoji is never cut in half
  while (letters.length > 1 && measure(`${letters.join('').trimEnd()}…`, minPx) > width) letters.pop();
  return { text: `${letters.join('').trimEnd()}…`, px: minPx };
}

/** `room` counts rows; "+3 more" takes one itself. */
export function fitMoves(moves: MoveLine[], room: number): { shown: MoveLine[]; more: number } {
  if (moves.length <= room) return { shown: moves, more: 0 };
  return { shown: moves.slice(0, room - 1), more: moves.length - room + 1 };
}

type Ctx = CanvasRenderingContext2D;
interface TextStyle { face: Face; px: number; color: string; minPx?: number; width?: number; right?: boolean }

const measureIn = (ctx: Ctx, face: Face): Measure => (text, px) => {
  ctx.font = fontOf(face, px);
  return ctx.measureText(text).width;
};

/** Returns the width used. */
function write(ctx: Ctx, text: string, x: number, y: number, s: TextStyle): number {
  const measure = measureIn(ctx, s.face);
  const fit = fitText(measure, text, s.px, s.minPx ?? s.px, s.width ?? INNER);
  const width = measure(fit.text, fit.px);
  ctx.font = fontOf(s.face, fit.px);
  ctx.fillStyle = s.color;
  ctx.textAlign = s.right ? 'right' : 'left';
  ctx.fillText(fit.text, x, y);
  return width;
}

/** Strokes drawn in a 24 × 24 box, like the app's icons. */
function icon(ctx: Ctx, d: string, x: number, y: number, size: number, color: string, strokeWidth: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 24, size / 24);
  ctx.strokeStyle = color;
  ctx.lineWidth = strokeWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke(new Path2D(d));
  ctx.restore();
}
const TROPHY = 'M8 4h8v5a4 4 0 0 1-8 0z M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 20h8M10 17h4';
const trophy = (ctx: Ctx, x: number, y: number, size: number, color: string) => icon(ctx, TROPHY, x, y, size, color, 2);

function footer(ctx: Ctx, color: string, slash: string) {
  icon(ctx, 'M6 5v14M10 5v14M14 5v14M18 5v14', EDGE, 1220, 58, color, 2.2);
  icon(ctx, 'M3 16L21 8', EDGE, 1220, 58, slash, 2.2);
  write(ctx, 'Daily Rep', EDGE + 74, 1260, { face: 'bold', px: 32, color });
}

function rule(ctx: Ctx, y: number, color: string) {
  ctx.fillStyle = color;
  ctx.fillRect(EDGE, y, INNER, 2);
}

function drawBody(ctx: Ctx, levels: MuscleLevels, top: number, height: number, middle = WIDTH / 2) {
  const [x, y, w, h] = VIEW_BOX.split(' ').map(Number);
  const scale = height / h;
  ctx.save();
  ctx.translate(middle - (w * scale) / 2 - x * scale, top - y * scale);
  ctx.scale(scale, scale);
  for (const { centre, body, areas } of VIEWS) {
    ctx.fillStyle = BODY.body;
    ctx.fill(new Path2D(body));
    ctx.beginPath();
    ctx.ellipse(centre, HEAD.cy, HEAD.rx, HEAD.ry, 0, 0, 2 * Math.PI);
    ctx.fill();
    for (const { key, d } of areas) {
      ctx.fillStyle = BODY[levels[key] ?? 'rest'];
      ctx.fill(new Path2D(d));
    }
  }
  ctx.restore();
}

function drawStats(ctx: Ctx, stats: WorkoutPicture['stats'], y: number, px: number, color: string, soft: string, width = INNER) {
  const minGap = 48;
  const value = measureIn(ctx, 'display');
  const label = measureIn(ctx, 'plain');
  const widths = (size: number) => stats.map((s) => Math.max(value(s.value, size), label(s.label, 32)));
  const total = (ws: number[]) => ws.reduce((a, b) => a + b, 0);
  let size = px; // one size for all of them
  while (size > 40 && total(widths(size)) + minGap * (stats.length - 1) > width) size -= 2;
  const used = widths(size);
  const gap = (width - total(used)) / Math.max(1, stats.length - 1);
  let x = EDGE;
  stats.forEach((s, i) => {
    write(ctx, s.value, x, y, { face: 'display', px: size, color });
    write(ctx, s.label, x, y + 42, { face: 'plain', px: 32, color: soft });
    x += used[i] + gap;
  });
}

const ROW = 62; // the lowest row, for text of 36
const MOVE_PX = 36; // smaller is hard to read in a chat

function drawMoves(ctx: Ctx, moves: MoveLine[], top: number, bottom: number, maxPx: number, c: { text: string; soft: string; line: string; cup: string }) {
  const { shown, more } = fitMoves(moves, Math.floor((bottom - top) / ROW));
  const space = (bottom - top) / (shown.length + (more ? 1 : 0));
  const gap = 24;
  const plain = measureIn(ctx, 'plain');
  const bold = measureIn(ctx, 'bold');
  const cup = (m: MoveLine, px: number) => (m.record ? px * 1.5 : 0);
  // Few moves are written bigger, but only while every name and its sets still fit: numbers matter more than size.
  let px = Math.max(MOVE_PX, Math.min(maxPx, Math.floor(space / 2)));
  while (px > MOVE_PX && shown.some((m) => bold(m.name, px) + cup(m, px) + gap + plain(m.text, px) > INNER)) px--;
  const row = Math.min(space, px * 2.6);
  const baseline = (i: number) => Math.round(top + i * row + row / 2 + px * 0.36);
  shown.forEach((m, i) => {
    rule(ctx, top + i * row, c.line);
    // A long name gives way first, down to half the line. Sets that still don't fit are only counted.
    const fits = plain(m.text, px) + gap + Math.min(bold(m.name, px) + cup(m, px), INNER / 2) <= INNER;
    const used = write(ctx, fits ? m.text : m.short, RIGHT, baseline(i), { face: 'plain', px, color: c.soft, right: true });
    const width = INNER - used - gap - cup(m, px);
    const end = write(ctx, m.name, EDGE, baseline(i), { face: 'bold', px, minPx: 30, width, color: c.text });
    if (m.record) trophy(ctx, EDGE + end + px * 0.39, baseline(i) - px * 0.89, px * 1.11, c.cup);
  });
  if (more) {
    rule(ctx, top + shown.length * row, c.line);
    write(ctx, `+${more} more`, EDGE, baseline(shown.length), { face: 'plain', px, color: c.soft });
  }
}

/** The two lines whose longer one is shortest, or null for a single word. */
function inTwo(measure: Measure, text: string): [string, string] | null {
  const words = text.split(/\s+/);
  const splits = words.slice(1).map((_, i): [string, string] => [words.slice(0, i + 1).join(' '), words.slice(i + 1).join(' ')]);
  const longer = (s: [string, string]) => Math.max(measure(s[0], 100), measure(s[1], 100));
  return splits.reduce<[string, string] | null>((best, s) => (best === null || longer(s) < longer(best) ? s : best), null);
}

interface TitleSizes { y: number; width: number; color: string; px: number; minPx: number; two: { px: number; minPx: number; from: number } }

/** One line, or two when it would become smaller than `two.from`. `y` is the last line's. */
function drawTitle(ctx: Ctx, title: string, { y, width, color, px, minPx, two }: TitleSizes) {
  const measure = measureIn(ctx, 'display');
  const style = { face: 'display' as const, color, width };
  const lines = fitText(measure, title, px, 1, width).px < two.from ? inTwo(measure, title) : null;
  if (!lines) {
    write(ctx, title, EDGE, y, { ...style, px, minPx });
    return;
  }
  const size = Math.max(two.minPx, Math.min(...lines.map((t) => fitText(measure, t, two.px, 1, width).px)));
  write(ctx, lines[0], EDGE, y - Math.round(size * 0.98), { ...style, px: size });
  write(ctx, lines[1], EDGE, y, { ...style, px: size });
}

const SHORT = 5; // up to this many moves there is room for a large title or body

function drawWorkout(ctx: Ctx, p: WorkoutPicture) {
  const short = p.moves.length <= SHORT;
  if (p.look === 'dark') {
    const colors = { text: TEXT, soft: SOFT, line: LINE, cup: YELLOW };
    if (short) {
      const date = write(ctx, p.date, RIGHT, 156, { face: 'plain', px: 32, color: SOFT, right: true });
      drawTitle(ctx, p.title, { y: 160, width: INNER - date - 32, color: TEXT, px: 110, minPx: 64, two: { px: 68, minPx: 52, from: 68 } });
      drawBody(ctx, p.levels, 200, 450);
      drawStats(ctx, p.stats, 748, 88, TEXT, SOFT);
      drawMoves(ctx, p.moves, 830, 1200, 48, colors);
    } else {
      // The body stands beside the title and the numbers, so the moves get the rest.
      const left = 540;
      write(ctx, p.date, EDGE, 84, { face: 'plain', px: 32, color: SOFT });
      drawTitle(ctx, p.title, { y: 212, width: left, color: TEXT, px: 110, minPx: 60, two: { px: 64, minPx: 48, from: 68 } });
      drawStats(ctx, p.stats, 336, 76, TEXT, SOFT, left);
      drawBody(ctx, p.levels, 62, 340, 830);
      drawMoves(ctx, p.moves, 436, 1200, 48, colors);
    }
    footer(ctx, TEXT, YELLOW);
    return;
  }
  const colors = { text: BG, soft: BG, line: FAINT, cup: BG };
  if (short) {
    write(ctx, `Workout done · ${p.date}`, EDGE, 108, { face: 'bold', px: 36, color: BG });
    drawTitle(ctx, p.title, { y: 306, width: INNER, color: BG, px: 180, minPx: 90, two: { px: 100, minPx: 72, from: 110 } });
    drawStats(ctx, p.stats, 500, 130, BG, BG);
    drawMoves(ctx, p.moves, 640, 1196, 54, colors);
  } else {
    const date = write(ctx, p.date, RIGHT, 156, { face: 'bold', px: 36, color: BG, right: true });
    drawTitle(ctx, p.title, { y: 160, width: INNER - date - 32, color: BG, px: 110, minPx: 64, two: { px: 68, minPx: 52, from: 68 } });
    drawStats(ctx, p.stats, 272, 84, BG, BG);
    drawMoves(ctx, p.moves, 350, 1200, 54, colors);
  }
  footer(ctx, BG, BG);
}

function drawLine(ctx: Ctx, p: LinePicture) {
  write(ctx, p.title, EDGE, 172, { face: 'display', px: 120, minPx: 64, color: TEXT });

  // "60 → 80 kg", shrunk together so the two numbers keep their proportion.
  const measure = measureIn(ctx, 'display');
  const arrow = 84;
  const gap = 36;
  const wide = measure(p.from, 150) + measure(p.to, 300);
  const scale = Math.min(1, (INNER - arrow - 2 * gap - 4) / wide);
  const after = EDGE + write(ctx, p.from, EDGE, 490, { face: 'display', px: Math.floor(150 * scale), color: SOFT }) + gap;
  ctx.strokeStyle = SOFT;
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(after, 458);
  ctx.lineTo(after + arrow, 458);
  ctx.moveTo(after + arrow - 22, 436);
  ctx.lineTo(after + arrow, 458);
  ctx.lineTo(after + arrow - 22, 480);
  ctx.stroke();
  write(ctx, p.to, after + arrow + gap, 490, { face: 'display', px: Math.floor(300 * scale), color: YELLOW });

  const values = p.points.map((x) => x.value);
  const low = Math.min(...values);
  const span = Math.max(...values) - low || 1;
  const at = p.points.map((x, i): [number, number] => [100 + (i * 880) / Math.max(1, p.points.length - 1), 952 - ((x.value - low) / span) * 290]);
  rule(ctx, 996, LINE);
  ctx.strokeStyle = TEXT;
  ctx.lineWidth = 10;
  ctx.beginPath();
  at.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.stroke();
  const dot = ([x, y]: [number, number], r: number, color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fill();
  };
  dot(at[0], 14, TEXT);
  dot(at[at.length - 1], 24, YELLOW);
  write(ctx, p.points[0].date, EDGE, 1040, { face: 'plain', px: 32, color: SOFT });
  write(ctx, p.points[p.points.length - 1].date, RIGHT, 1040, { face: 'plain', px: 32, color: SOFT, right: true });
  write(ctx, p.caption, EDGE, 1148, { face: 'bold', px: 44, minPx: 30, color: TEXT });
  footer(ctx, TEXT, YELLOW);
}

function drawBest(ctx: Ctx, p: BestPicture) {
  trophy(ctx, EDGE, 74, 64, BG);
  write(ctx, p.heading, EDGE + 84, 124, { face: 'bold', px: 48, width: INNER - 84, color: BG });
  write(ctx, p.big, EDGE, 680, { face: 'display', px: 560, minPx: 200, color: BG });
  write(ctx, p.unit, EDGE, 816, { face: 'display', px: 150, minPx: 70, color: BG });
  write(ctx, p.title, EDGE, 1048, { face: 'display', px: 130, minPx: 72, color: BG });
  write(ctx, p.note, EDGE, 1112, { face: 'plain', px: 44, minPx: 28, color: BG });
  footer(ctx, BG, BG);
}

export function drawPicture(ctx: Ctx, p: Picture): void {
  ctx.fillStyle = p.look === 'dark' ? BG : YELLOW;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.textBaseline = 'alphabetic';
  if (p.kind === 'workout') drawWorkout(ctx, p);
  else if (p.kind === 'line') drawLine(ctx, p);
  else drawBest(ctx, p);
}

export async function pictureFile(p: Picture, name: string): Promise<File> {
  try {
    // A canvas doesn't wait for fonts: without this the first picture could come out in another one.
    // The title decides which letters are needed: the Turkish ones are in a file of their own.
    await document.fonts.load(fontOf('display', 100), `0Aa${p.title}`);
  } catch (err) {
    logger.error('pictureFile.font', err);
  }
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No 2D canvas available');
  drawPicture(ctx, p);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('The canvas gave no picture');
  return new File([blob], name, { type: 'image/png' });
}
