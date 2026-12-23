// Fill the white specks that copiers leave inside solid black notes, before notes are read.
// The same steps and limits as tools/omr-service/speckle.py, which says why; change both together.
import type { Image } from './image.ts';
import { pyRound } from './python.ts';

const MAX_SPECK = 0.065;
const MAX_JOINED = 0.25;
const SMOOTH = 0.78;
const THIN = 0.12;
const MIN_CROWD = 3;
const MIN_PAGE_SPECKS = 400;
const INK = 160;
const MIN_STAFF_SPACE = 10;
const MAX_RING = 130;
const MIN_CONTRAST = 45;
const MIN_PAPER = 200;

interface Hole {
  area: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  sumX: number;
  sumY: number;
  gray: number;
}

/** Distance between staff lines, or 0 when the page doesn't clearly show staves. */
function staffUnit(gray: Uint8Array, width: number, height: number): number {
  const steps = new Array<number>(200).fill(0);
  let columns = 0;
  for (let x = 0; x < width; x += 7) {
    columns++;
    const starts: number[] = [];
    for (let y = 1; y < height; y++)
      if (gray[y * width + x] < INK && gray[(y - 1) * width + x] >= INK) starts.push(y);
    const gaps = starts.slice(1).map((y, i) => y - starts[i]);
    for (let i = 0; i + 4 <= gaps.length; i++) {
      const four = gaps.slice(i, i + 4);
      const low = Math.min(...four);
      const high = Math.max(...four);
      if (high - low <= 2 && low >= 4 && high < 80) steps[pyRound((four[0] + four[1] + four[2] + four[3]) / 4)]++;
    }
  }
  const near = steps.map((v, i) => (steps[i - 1] ?? 0) + v + (steps[i + 1] ?? 0));
  const peak = near.indexOf(Math.max(...near));
  if (near[peak] < columns * 0.2) return 0;
  let votes = 0;
  let sum = 0;
  for (let i = Math.max(peak - 1, 0); i < Math.min(peak + 2, steps.length); i++) {
    votes += steps[i];
    sum += i * steps[i];
  }
  return sum / votes;
}

/** Every patch of light pixels no bigger than maxArea, and which one each pixel is in (0 for none). */
function findHoles(gray: Uint8Array, width: number, height: number, maxArea: number) {
  const labels = new Int32Array(gray.length);
  const stack = new Int32Array(gray.length);
  const holes: Hole[] = [];
  for (let start = 0; start < gray.length; start++) {
    if (labels[start] || gray[start] < INK) continue;
    // The stack also keeps the pixels already visited, so a small patch can be labeled at the end.
    const hole: Hole = { area: 0, x0: width, y0: height, x1: 0, y1: 0, sumX: 0, sumY: 0, gray: 0 };
    let end = 1;
    stack[0] = start;
    labels[start] = -1;
    for (let next = 0; next < end; next++) {
      const at = stack[next];
      const x = at % width;
      const y = (at - x) / width;
      hole.x0 = Math.min(hole.x0, x);
      hole.x1 = Math.max(hole.x1, x);
      hole.y0 = Math.min(hole.y0, y);
      hole.y1 = Math.max(hole.y1, y);
      hole.sumX += x;
      hole.sumY += y;
      hole.gray += gray[at];
      if (x > 0 && !labels[at - 1] && gray[at - 1] >= INK) labels[(stack[end++] = at - 1)] = -1;
      if (x < width - 1 && !labels[at + 1] && gray[at + 1] >= INK) labels[(stack[end++] = at + 1)] = -1;
      if (y > 0 && !labels[at - width] && gray[at - width] >= INK) labels[(stack[end++] = at - width)] = -1;
      if (y < height - 1 && !labels[at + width] && gray[at + width] >= INK) labels[(stack[end++] = at + width)] = -1;
    }
    hole.area = end;
    if (end > maxArea) continue;
    holes.push(hole);
    for (let i = 0; i < end; i++) labels[stack[i]] = holes.length;
  }
  return { labels, holes };
}

/** The furthest any spot in a hole is from ink, measured as cv2.distanceTransform(DIST_L2, 5) does. */
function deepest(hole: Uint8Array, width: number, height: number): number {
  const [a, b, c] = [1, 1.4, 2.1969];
  const steps = [
    [-1, 0, a],
    [0, -1, a],
    [-1, -1, b],
    [1, -1, b],
    [-2, -1, c],
    [2, -1, c],
    [-1, -2, c],
    [1, -2, c],
  ];
  const far = new Float64Array(hole.length);
  const pass = (from: number, to: number, sign: 1 | -1) => {
    for (let i = from; i !== to; i += sign) {
      if (!hole[i]) continue;
      const x = i % width;
      const y = (i - x) / width;
      let best = sign === 1 ? Number.POSITIVE_INFINITY : far[i];
      for (const [dx, dy, cost] of steps) {
        const px = x + dx * sign;
        const py = y + dy * sign;
        if (px >= 0 && px < width && py >= 0 && py < height) best = Math.min(best, far[py * width + px] + cost);
      }
      far[i] = best;
    }
  };
  pass(0, hole.length, 1);
  pass(hole.length - 1, -1, -1);
  return far.reduce((p, q) => Math.max(p, q), 0);
}

/** The area inside a string pulled around the points. */
function hullArea(points: [number, number][]): number {
  points.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const half = (list: [number, number][]) => {
    const line: [number, number][] = [];
    for (const p of list) {
      while (line.length > 1) {
        const [u, v] = [line[line.length - 2], line[line.length - 1]];
        if ((v[0] - u[0]) * (p[1] - u[1]) - (v[1] - u[1]) * (p[0] - u[0]) > 0) break;
        line.pop();
      }
      line.push(p);
    }
    return line.slice(0, -1);
  };
  const hull = [...half(points), ...half([...points].reverse())];
  let twice = 0;
  for (const [i, [x, y]] of hull.entries()) {
    const [nx, ny] = hull[(i + 1) % hull.length];
    twice += x * ny - nx * y;
  }
  return Math.abs(twice) / 2;
}

/** Whether a hole is several specks run together, not the hole in a half note. */
function isJoined(labels: Int32Array, width: number, label: number, hole: Hole, unit: number): boolean {
  const w = hole.x1 - hole.x0 + 3;
  const h = hole.y1 - hole.y0 + 3;
  const shape = new Uint8Array(w * h);
  const corners: [number, number][] = [];
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      if (labels[(hole.y0 + y - 1) * width + hole.x0 + x - 1] !== label) continue;
      shape[y * w + x] = 1;
      corners.push([x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]);
    }
  return deepest(shape, w, h) <= THIN * unit && hole.area < SMOOTH * hullArea(corners);
}

/** The sum of value over a square of side size around each spot; outside the page counts as 0. */
function around(
  value: (at: number) => number,
  size: number,
  spots: [number, number][],
  width: number,
  height: number,
): number[] {
  // Running totals from the top left corner. A page's total stays under 2^32.
  const w = width + 1;
  const totals = new Uint32Array(w * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += value(y * width + x);
      totals[(y + 1) * w + x + 1] = totals[y * w + x + 1] + row;
    }
  }
  const half = size >> 1;
  return spots.map(([x, y]) => {
    const [x0, x1] = [Math.max(0, x - half), Math.min(width, x + half + 1)];
    const [y0, y1] = [Math.max(0, y - half), Math.min(height, y + half + 1)];
    return totals[y1 * w + x1] - totals[y0 * w + x1] - totals[y1 * w + x0] + totals[y0 * w + x0];
  });
}

function grayOf({ channels, data }: Image): Uint8Array {
  if (channels === 1) return data;
  const gray = new Uint8Array(data.length / 3);
  for (let i = 0, j = 0; i < gray.length; i++, j += 3)
    gray[i] = (data[j] * 1868 + data[j + 1] * 9617 + data[j + 2] * 4899 + 8192) >> 14;
  return gray;
}

/** The page with its specks filled, or the very same page when it isn't speckled. */
export function fillSpecks(page: Image): Image {
  const { width, height } = page;
  const gray = grayOf(page);
  const unit = staffUnit(gray, width, height);
  if (unit < MIN_STAFF_SPACE) return page;
  const square = unit * unit;
  const { labels, holes } = findHoles(gray, width, height, MAX_JOINED * square);
  const small = (hole: Hole) => hole.area / square <= MAX_SPECK;
  if (holes.filter(small).length < MIN_PAGE_SPECKS) return page;

  const specks = holes
    .map((hole, i) => ({ hole, label: i + 1 }))
    .filter(({ hole, label }) => small(hole) || isJoined(labels, width, label, hole, unit));
  const spots = specks.map(({ hole }): [number, number] => [
    pyRound(hole.sumX / hole.area),
    pyRound(hole.sumY / hole.area),
  ]);
  // One joined hole is several specks, so it counts for more in a crowd.
  const dots = new Uint8Array(gray.length);
  for (const [i, [x, y]] of spots.entries())
    dots[y * width + x] += small(specks[i].hole) ? 1 : 1 + Math.floor(specks[i].hole.area / square / MAX_SPECK);

  const sums = (value: (at: number) => number, size: number) => around(value, size, spots, width, height);
  const dark = (at: number) => gray[at] < INK;
  const ringSize = Math.trunc(unit * 0.6) | 1;
  const wide = Math.trunc(unit * 3) | 1;
  const crowd = sums((at) => dots[at], Math.trunc(unit * 1.2) | 1);
  const ringInk = sums((at) => (dark(at) ? gray[at] : 0), ringSize);
  const ringCount = sums((at) => (dark(at) ? 1 : 0), ringSize);
  const paperLight = sums((at) => (dark(at) ? 0 : gray[at]), wide);
  const paperCount = sums((at) => (dark(at) ? 0 : 1), wide);

  const fill = new Uint8Array(holes.length + 1);
  let filled = 0;
  for (const [i, { hole, label }] of specks.entries()) {
    const ring = ringInk[i] / Math.max(ringCount[i], 1);
    const paper = paperLight[i] / Math.max(paperCount[i], 1);
    if (crowd[i] < MIN_CROWD || ring > MAX_RING || hole.gray / hole.area - ring < MIN_CONTRAST || paper < MIN_PAPER)
      continue;
    fill[label] = 1;
    filled++;
  }
  if (filled < MIN_PAGE_SPECKS) return page;
  const data = new Uint8Array(gray.length * 3);
  for (let i = 0, j = 0; i < gray.length; i++, j += 3)
    data.fill(labels[i] > 0 && fill[labels[i]] ? 0 : gray[i], j, j + 3);
  return { width, height, channels: 3, data };
}
