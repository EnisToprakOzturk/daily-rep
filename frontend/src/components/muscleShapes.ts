// The body drawing as data. Every shape is our own, drawn for this app (owner-approved mockup v3).
// Points are [distance from the centre line, y] for one half of the body; the other half is mirrored.
import type { MuscleKey, MuscleView } from '../lib/muscles';

type Point = readonly [number, number];
type Shape = readonly Point[];
// An area can be several shapes (three for the quads); they always light up together.
type Areas = Partial<Record<MuscleKey, readonly Shape[]>>;

const OUTLINE: Shape = [[10, 46], [12, 57], [28, 64], [48, 68], [62, 78], [69, 94], [71, 110], [76, 126], [78, 140], [84, 160], [88, 182], [90, 196], [94, 210], [90, 222], [83, 220], [79, 204], [70, 186], [60, 164], [55, 146], [50, 126], [47, 115], [45, 128], [40, 146], [33, 164], [33, 174], [40, 188], [46, 206], [48, 228], [45, 256], [38, 282], [37, 296], [43, 316], [40, 342], [31, 374], [29, 392], [36, 403], [33, 410], [18, 409], [16, 398], [16, 376], [13, 346], [11, 318], [14, 298], [11, 274], [5, 238], [1, 212]];
const SIDE_DELTOID: Shape = [[50, 73], [61, 80], [67, 94], [68, 108], [61, 107], [56, 97], [55, 84]];
const FOREARM: readonly Shape[] = [[[71, 146], [77, 145], [83, 162], [87, 182], [87, 196], [83, 193], [77, 172]], [[59, 146], [67, 147], [74, 172], [81, 197], [77, 198], [69, 181], [61, 163]]];

const FRONT: Areas = {
  traps: [[[11, 57], [29, 66], [13, 70]]],
  shoulders: [[[36, 70], [46, 72], [52, 84], [52, 98], [45, 91], [39, 80]], SIDE_DELTOID],
  chest: [[[1.5, 79], [16, 74], [34, 77], [46, 95], [44, 106], [32, 114], [13, 115], [1.5, 108]]],
  biceps: [[[64, 111], [69, 112], [75, 127], [75, 141], [70, 141], [66, 126]], [[53, 106], [61, 110], [63, 126], [67, 142], [59, 141], [54, 124]]],
  forearms: FOREARM,
  abs: [[[2, 119], [13, 119], [14.5, 125], [13.5, 132], [2, 132]], [[2, 136.5], [13.5, 136.5], [14.5, 143], [13.5, 150], [2, 150]], [[2, 154.5], [13.5, 154.5], [14.5, 161], [14, 168], [2, 168]], [[2, 172.5], [15, 172.5], [14.5, 183], [9, 195], [2, 203]]],
  obliques: [[[20, 122], [41, 115], [39, 130], [34, 147], [28, 163], [30, 176], [21, 184], [19, 162], [19, 140]]],
  quads: [[[36, 187], [43, 206], [45, 228], [42, 254], [35, 278], [34, 254], [36, 228], [34, 206]], [[30, 190], [32.5, 210], [32.5, 234], [31, 258], [27, 270], [21, 246], [19, 220], [22, 204]], [[15, 212], [17, 240], [24, 270], [22, 286], [16, 280], [11, 254], [7, 224]]],
  calves: [[[27, 302], [35, 300], [41, 318], [37, 344], [30, 370], [26, 344]], [[16, 303], [23, 303], [23, 340], [24, 372], [18, 372], [15, 344], [13, 320]]],
};

const BACK: Areas = {
  traps: [[[1.5, 54], [11, 58], [30, 67], [20, 84], [10, 106], [1.5, 130]]],
  shoulders: [[[33, 71], [46, 72], [52, 84], [52, 96], [44, 89], [28, 82]], SIDE_DELTOID],
  lats: [[[24, 86], [46, 101], [44, 126], [37, 146], [25, 164], [10, 150], [4, 134], [14, 108]]],
  triceps: [[[63, 110], [69, 111], [75, 126], [76, 140], [71, 137], [66, 126]], [[53, 104], [60, 109], [63, 126], [67, 136], [60, 140], [54, 122]]],
  forearms: FOREARM,
  lower_back: [[[1.5, 140], [7, 154], [19, 170], [14, 183], [1.5, 189]]],
  glutes: [[[1.5, 193], [16, 187], [33, 186], [44, 205], [43, 222], [24, 233], [3, 227]]],
  hamstrings: [[[26, 238], [44, 230], [43, 256], [36, 285], [29, 286], [26, 262]], [[6, 236], [21, 239], [23, 262], [24, 287], [17, 286], [11, 262]]],
  calves: [[[26, 300], [35, 299], [42, 318], [38, 340], [31, 353], [26, 338]], [[15, 301], [23, 301], [23, 338], [20, 355], [15, 343], [11, 320]]],
};

export const VIEW_BOX = '-8 2 416 432';
export const HEAD = { cy: 27, rx: 16.5, ry: 21.5 };
export const LABEL_Y = 431;

function ease(y: number, from: number, to: number): number {
  const t = Math.min(1, Math.max(0, (y - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

// Final proportions: broader top, slimmer hips, eased between the two so no edge jumps. Arms (x > 52) just move out.
function fit(x: number, y: number): number {
  if (x > 52 && y > 125) return x + 5;
  return x * (1 + 0.085 * ease(y, 58, 80) - 0.02 * ease(y, 125, 160) - 0.185 * ease(y, 166, 196) + 0.08 * ease(y, 285, 320));
}

const half = (centre: number, side: 1 | -1, shape: Shape): Point[] => shape.map(([x, y]) => [centre + side * fit(x, y), y]);

// A closed, smooth curve through the points (Catmull-Rom as cubic Beziers); a higher tension bends more.
function curve(points: readonly Point[], tension: number): string {
  const n = points.length;
  const f = (v: number) => v.toFixed(1);
  let d = `M${f(points[0][0])} ${f(points[0][1])}`;
  for (let i = 0; i < n; i++) {
    const [prev, from, to, next] = [points[(i - 1 + n) % n], points[i], points[(i + 1) % n], points[(i + 2) % n]];
    d += `C${f(from[0] + (to[0] - prev[0]) * tension)} ${f(from[1] + (to[1] - prev[1]) * tension)}`
      + ` ${f(to[0] - (next[0] - from[0]) * tension)} ${f(to[1] - (next[1] - from[1]) * tension)} ${f(to[0])} ${f(to[1])}`;
  }
  return `${d}Z`;
}

export interface BodyView { view: MuscleView; centre: number; body: string; areas: { key: MuscleKey; d: string }[] }

function build(view: MuscleView, centre: number, areas: Areas): BodyView {
  return {
    view,
    centre,
    body: curve([...half(centre, 1, OUTLINE), ...half(centre, -1, OUTLINE).reverse()], 1 / 6),
    areas: (Object.entries(areas) as [MuscleKey, readonly Shape[]][]).flatMap(([key, shapes]) =>
      shapes.flatMap((shape) => ([1, -1] as const).map((side) => ({ key, d: curve(half(centre, side, shape), 1 / 7) })))),
  };
}

// Built once: the paths never change, only their colours do.
export const VIEWS: readonly BodyView[] = [build('front', 96, FRONT), build('back', 304, BACK)];
