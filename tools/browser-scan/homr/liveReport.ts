// What Rehearsal's scanning screen draws while a page is read: the staves found, then the notes and bar lines of each
// staff as it is finished. As wrap_parse_staffs and wrap_parse_staff_image in tools/omr-service/homr_vision.py.
import type { Image } from './image.ts';
import { BarLine, type MultiStaff, type Staff } from './model.ts';
import type { PointMapping } from './pointMapping.ts';
import type { EncodedSymbol } from './transformer/vocabulary.ts';

/** In shares of the page, from its top left corner. */
export interface StaffBox {
  x: number;
  y: number;
  w: number;
  h: number;
  grand: boolean;
  system: number;
  bars: number[];
}

export type LiveEvent =
  | { kind: 'staffs'; staffBoxes: StaffBox[] }
  | { kind: 'staff'; staffIndex: number; staffTotal: number }
  | {
      kind: 'staffDone';
      staffDone: number;
      staffTotal: number;
      staffNotes: { x: number; y: number; s: number; p: number }[];
      staffBars: { x: number; s: number }[];
    };

export interface StaffWatcher {
  start(index: number, total: number): void;
  done(index: number, total: number, symbols: EncodedSymbol[], staff: Staff, part: number): void;
}

const share = (value: number, size: number) => Math.round(Math.max(0, Math.min(1, value / size)) * 1e4) / 1e4;

export function staffBoxesOf(systems: MultiStaff[], page: Image, toInputImage: PointMapping): StaffBox[] {
  return systems.flatMap(({ staffs }, system) =>
    staffs.map((staff) => {
      const [left, top] = toInputImage([staff.minX, staff.minY]);
      const [right, bottom] = toInputImage([staff.maxX, staff.maxY]);
      const x = share(Math.min(left, right), page.width);
      const y = share(Math.min(top, bottom), page.height);
      const w = share(Math.max(left, right), page.width) - x;
      const h = share(Math.max(top, bottom), page.height) - y;
      const bars = staff.symbols.flatMap(symbol => symbol instanceof BarLine
        ? [share(toInputImage(symbol.center)[0], page.width)] : []);
      return { x, y, w, h, grand: staff.isGrandstaff, system, bars };
    }),
  );
}

export function watchStaffs(report: (event: LiveEvent) => void, page: Image, toInputImage: PointMapping): StaffWatcher {
  return {
    start: (index, total) => report({ kind: 'staff', staffIndex: index + 1, staffTotal: total }),
    done(index, total, symbols, staff, part) {
      // The transformer estimates symbol positions. For the picture, use the actual noteheads found in the ink.
      const notes = staff.getNotes().map(({ center }) => {
        const [x, y] = toInputImage(center);
        return { x: share(x, page.width), y: share(y, page.height), s: index, p: part };
      });
      const bars: { x: number; s: number }[] = [];
      for (const { rhythm, imageCoordinates } of symbols) {
        if (!imageCoordinates) continue;
        if (rhythm.includes('barline')) bars.push({ x: share(imageCoordinates[0], page.width), s: index });
      }
      report({ kind: 'staffDone', staffDone: index + 1, staffTotal: total, staffNotes: notes, staffBars: bars });
    },
  };
}
