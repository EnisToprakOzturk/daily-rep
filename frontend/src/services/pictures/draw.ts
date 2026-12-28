import { HEAD, VIEW_BOX, VIEWS } from '../../components/muscleShapes';
import { logger } from '../../lib/logger';
import type { MuscleLevels } from '../../lib/muscles';
import {
  BG, EDGE, fitText, footer, fontOf, HEIGHT, INNER, LINE, measureIn, REST, RIGHT, rule, SOFT, TEXT, trophy, WIDTH, write, YELLOW, type Ctx, type Measure,
} from './canvas';
import { drawBars, drawLine } from './drawProgress';
import type { BestPicture, MoveLine, Picture, WorkoutPicture } from './picture';

const FAINT = 'rgba(23, 25, 28, 0.35)'; // lines on yellow
const BODY = { main: YELLOW, helper: '#86742F', rest: REST, body: '#2C3137' };

/** `room` counts rows; "+3 more" takes one itself. */
export function fitMoves(moves: MoveLine[], room: number): { shown: MoveLine[]; more: number } {
  if (moves.length <= room) return { shown: moves, more: 0 };
  return { shown: moves.slice(0, room - 1), more: moves.length - room + 1 };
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

function drawBest(ctx: Ctx, p: BestPicture) {
  trophy(ctx, EDGE, 74, 64, BG);
  write(ctx, p.heading, EDGE + 84, 124, { face: 'bold', px: 48, width: INNER - 84, color: BG });
  write(ctx, p.date, EDGE + 84, 178, { face: 'plain', px: 40, color: BG });
  write(ctx, p.big, EDGE, 690, { face: 'display', px: 560, minPx: 200, color: BG });
  write(ctx, p.unit, EDGE, 826, { face: 'display', px: 150, minPx: 70, color: BG });
  write(ctx, p.title, EDGE, 1048, { face: 'display', px: 130, minPx: 72, color: BG });
  if (p.note) write(ctx, p.note, EDGE, 1112, { face: 'plain', px: 44, minPx: 28, color: BG });
  footer(ctx, BG, BG);
}

export function drawPicture(ctx: Ctx, p: Picture): void {
  ctx.fillStyle = p.look === 'dark' ? BG : YELLOW;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.textBaseline = 'alphabetic';
  if (p.kind === 'workout') drawWorkout(ctx, p);
  else if (p.kind === 'line') drawLine(ctx, p);
  else if (p.kind === 'bars') drawBars(ctx, p);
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
