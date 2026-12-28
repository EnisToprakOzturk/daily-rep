// What every picture is drawn with: its size, colours, letters and small signs.

// 4:5, the tallest picture Instagram shows whole; WhatsApp shows it whole too.
export const WIDTH = 1080;
export const HEIGHT = 1350;
export const EDGE = 72;
export const INNER = WIDTH - 2 * EDGE;
export const RIGHT = WIDTH - EDGE;

// The app's colours (theme.css). Written out: a canvas can't use CSS variables, and a sent picture never changes theme.
export const BG = '#17191C';
export const TEXT = '#ECE8DF';
export const SOFT = '#A3A8AE'; // lighter than the app's grey: a picture in a chat is seen small
export const LINE = '#2E3338';
export const YELLOW = '#E8C547';
export const REST = '#4B525A';

const DISPLAY = "'Big Shoulders Display', -apple-system, system-ui, sans-serif";
const PLAIN = "-apple-system, system-ui, 'Segoe UI', sans-serif";
type Face = 'display' | 'bold' | 'plain';
export const fontOf = (face: Face, px: number) =>
  (face === 'display' ? `800 ${px}px ${DISPLAY}` : `${face === 'bold' ? 600 : 400} ${px}px ${PLAIN}`);

export type Measure = (text: string, px: number) => number;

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

export type Ctx = CanvasRenderingContext2D;
interface TextStyle { face: Face; px: number; color: string; minPx?: number; width?: number; right?: boolean }

export const measureIn = (ctx: Ctx, face: Face): Measure => (text, px) => {
  ctx.font = fontOf(face, px);
  return ctx.measureText(text).width;
};

/** Returns the width used. */
export function write(ctx: Ctx, text: string, x: number, y: number, s: TextStyle): number {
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
export const trophy = (ctx: Ctx, x: number, y: number, size: number, color: string) => icon(ctx, TROPHY, x, y, size, color, 2);

export function footer(ctx: Ctx, color: string, slash: string) {
  icon(ctx, 'M6 5v14M10 5v14M14 5v14M18 5v14', EDGE, 1220, 58, color, 2.2);
  icon(ctx, 'M3 16L21 8', EDGE, 1220, 58, slash, 2.2);
  write(ctx, 'Daily Rep', EDGE + 74, 1260, { face: 'bold', px: 32, color });
}

export function rule(ctx: Ctx, y: number, color: string) {
  ctx.fillStyle = color;
  ctx.fillRect(EDGE, y, INNER, 2);
}
