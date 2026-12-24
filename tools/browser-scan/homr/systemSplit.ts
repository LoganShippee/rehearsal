// Take apart systems that HOMR joined by mistake, before their notes are read.
// The same steps as tools/omr-service/system_split.py, which says why; change both together.
import type { Image } from './image.ts';
import { MultiStaff, type Staff } from './model.ts';
import { pyRound } from './python.ts';

// The longest stretch without the joining line, in staff spaces.
const JOINED = 2;
const APART = 10;
// How much darker than the paper beside it the line must be.
const MIN_CONTRAST = 25;

/** Longest stretch between two staves, in staff spaces, without a vertical line at their left edge. */
function longestBreak(upper: Staff, lower: Staff, image: Image): number {
  const unit = Math.min(upper.averageUnitSize, lower.averageUnitSize);
  const first = upper.grid[0];
  const last = lower.grid[0];
  const top = pyRound(first.y[first.y.length - 1]);
  const bottom = pyRound(last.y[0]);
  if (bottom - top < 2 * unit || bottom > image.height || top < 0) return 0;
  // From one left end to the other, and straight down from each in case the other was found wrongly.
  const paths = [
    [first.x, last.x],
    [first.x, first.x],
    [last.x, last.x],
  ];
  return Math.min(...paths.map(([startX, endX]) => breakAlong(image, top, bottom, startX, endX, unit)));
}

/** The longest stretch without a line near the path from (startX, top) to (endX, bottom). */
function breakAlong(image: Image, top: number, bottom: number, startX: number, endX: number, unit: number): number {
  const { width, channels, data } = image;
  const reach = Math.max(3, pyRound(unit * 1.5));
  const side = Math.max(3, pyRound(unit * 0.5));
  const gray = (x: number, y: number) => {
    const at = (y * width + Math.min(width - 1, Math.max(0, x))) * channels;
    return channels === 1 ? data[at] : (data[at] + data[at + 1] + data[at + 2]) / 3;
  };
  const offsets = 2 * reach + 1;
  // Look at one staff space at a time: a line fills its height, words and noise only part of it.
  const band = Math.max(3, pyRound(unit));
  let longest = 0;
  let run = 0;
  for (let start = top + 1; start < bottom; start += band) {
    const end = Math.min(bottom, start + band);
    const hits = new Array(offsets).fill(0);
    for (let y = start; y < end; y++) {
      const middle = pyRound(startX + ((endX - startX) * (y - top)) / (bottom - top));
      const dark = Array.from({ length: offsets }, (_, i) => {
        const x = middle - reach + i;
        return Math.min(gray(x - side, y), gray(x + side, y)) - gray(x, y) > MIN_CONTRAST;
      });
      // The page may be bent or crooked, so the line can drift a little from row to row.
      for (let i = 0; i < offsets; i++)
        if (dark[i] || dark[(i + offsets - 1) % offsets] || dark[(i + 1) % offsets]) hits[i]++;
    }
    run = Math.max(...hits) / (end - start) >= 0.8 ? 0 : run + 1;
    longest = Math.max(longest, run);
  }
  return (longest * band) / unit;
}

/** Split systems at gaps without a printed line. Returns the systems, the same list when nothing changed. */
export function splitJoinedSystems(systems: MultiStaff[], image: Image): MultiStaff[] {
  const breaks = systems.map(({ staffs }) => staffs.slice(1).map((lower, i) => longestBreak(staffs[i], lower, image)));
  // On a page where the line can't be seen anywhere, its absence means nothing.
  if (!breaks.flat().some((gap) => gap <= JOINED) || !breaks.flat().some((gap) => gap >= APART)) return systems;
  return systems.flatMap((system, row) => {
    const cuts = breaks[row].flatMap((gap, i) => (gap >= APART ? [i + 1] : []));
    if (!cuts.length) return [system];
    const edges = [0, ...cuts, system.staffs.length];
    return edges.slice(1).map((end, i) => new MultiStaff(system.staffs.slice(edges[i], end), []));
  });
}
