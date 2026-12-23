// Stretch staves that HOMR only partly detected, before their notes are read.
// The same steps as tools/omr-service/staff_extend.py, which says why; change both together.
import type { Image } from './image.ts';
import { type MultiStaff, Staff, StaffPoint } from './model.ts';
import { median, pyRound } from './python.ts';

// How far short of its system a staff must stop, as a share of the system's width.
const MIN_SHORTFALL = 0.05;
// How much of the missing stretch must show printed staff lines.
const MIN_LINE_INK = 0.6;

const yAt = (grid: StaffPoint[], x: number) =>
  grid.reduce((best, p) => (Math.abs(p.x - x) < Math.abs(best.x - x) ? p : best)).y;

/** Share of the staff lines at these points that are darker than the gaps beside them. */
function lineInk(image: Image, points: StaffPoint[], unit: number): number {
  const { width, height, channels, data } = image;
  const reach = Math.max(1, pyRound(unit * 0.3));
  const half = Math.max(2, pyRound(unit * 0.5));
  const rowMean = (row: number, from: number, to: number) => {
    let sum = 0;
    for (let i = (row * width + from) * channels; i < (row * width + to) * channels; i++) sum += data[i];
    return sum / ((to - from) * channels);
  };
  let hits = 0;
  let total = 0;
  for (const point of points) {
    const x = pyRound(point.x);
    const from = Math.max(0, x - half);
    const to = Math.min(width, x + half + 1);
    for (const line of point.y) {
      const y = pyRound(line);
      if (y - half - 1 < 0 || y + half + 2 > height || to <= from) continue;
      let ink = 255;
      for (let row = y - reach; row <= y + reach; row++) ink = Math.min(ink, rowMean(row, from, to));
      const gap = Math.max(rowMean(y - half - 1, from, to), rowMean(y + half + 1, from, to));
      total++;
      if (gap - ink > 25) hits++;
    }
  }
  return total ? hits / total : 0;
}

/** New grid points from the staff's end out to edge, or none when no staff is printed there. */
function stretch(staff: Staff, others: Staff[], edge: number, step: number, image: Image): StaffPoint[] {
  const { grid } = staff;
  const end = edge < grid[0].x ? grid[0] : grid[grid.length - 1];
  // Follow the neighbors' tilt, so the added part stays on the lines of a crooked page.
  const guide = others.reduce((best, o) =>
    Math.abs(o.minY - staff.minY) < Math.abs(best.minY - staff.minY) ? o : best,
  );
  const guideEnd = yAt(guide.grid, end.x)[0];
  const count = Math.max(1, pyRound(Math.abs(edge - end.x) / step));
  const points: StaffPoint[] = [];
  for (let i = 1; i <= count; i++) {
    const x = end.x + ((edge - end.x) * i) / count;
    const shift = yAt(guide.grid, x)[0] - guideEnd;
    points.push(
      new StaffPoint(
        x,
        end.y.map((y) => y + shift),
        end.angle,
      ),
    );
  }
  return lineInk(image, points, staff.averageUnitSize) < MIN_LINE_INK ? [] : points;
}

/** Stretch partly detected staves to the width of their system. Returns how many changed. */
export function extendShortStaffs(systems: MultiStaff[], image: Image): number {
  let changed = 0;
  for (const { staffs } of systems) {
    if (staffs.length < 3) continue;
    for (const [index, staff] of staffs.entries()) {
      const others = staffs.filter((other) => other !== staff);
      const left = median(others.map((o) => o.minX));
      const right = median(others.map((o) => o.maxX));
      const slack = MIN_SHORTFALL * (right - left);
      // A neighbor must span the missing part to show where the lines run.
      const guides = others.filter((o) => o.minX <= left + slack && o.maxX >= right - slack);
      if (!guides.length || staff.grid.length < 2) continue;
      const step = Math.max(1, median(staff.grid.slice(1).map((p, i) => p.x - staff.grid[i].x)));
      const before = staff.minX - left > slack ? stretch(staff, guides, left, step, image) : [];
      const after = right - staff.maxX > slack ? stretch(staff, guides, right, step, image) : [];
      if (!before.length && !after.length) continue;
      const wider = new Staff([...before.reverse(), ...staff.grid, ...after]);
      wider.symbols = staff.symbols;
      wider.isGrandstaff = staff.isGrandstaff;
      staffs[index] = wider;
      changed++;
    }
  }
  return changed;
}
