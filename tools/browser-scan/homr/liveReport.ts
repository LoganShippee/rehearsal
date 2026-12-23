// What Rehearsal's scanning screen draws while a page is read: the staves found, then the notes and bar lines of each
// staff as it is finished. As wrap_parse_staffs and wrap_parse_staff_image in tools/omr-service/homr_vision.py.
import type { Image } from './image.ts';
import type { MultiStaff } from './model.ts';
import type { PointMapping } from './pointMapping.ts';
import type { EncodedSymbol } from './transformer/vocabulary.ts';

/** In shares of the page, from its top left corner. */
export interface StaffBox {
  x: number;
  y: number;
  w: number;
  h: number;
  grand: boolean;
}

export type LiveEvent =
  | { kind: 'staffs'; staffBoxes: StaffBox[] }
  | { kind: 'staff'; staffIndex: number; staffTotal: number }
  | {
      kind: 'staffDone';
      staffDone: number;
      staffTotal: number;
      staffNotes: { x: number; y: number; s: number }[];
      staffBars: { x: number; s: number }[];
    };

export interface StaffWatcher {
  start(index: number, total: number): void;
  done(index: number, total: number, symbols: EncodedSymbol[]): void;
}

const share = (value: number, size: number) => Math.round(Math.max(0, Math.min(1, value / size)) * 1e4) / 1e4;

export function staffBoxesOf(systems: MultiStaff[], page: Image, toInputImage: PointMapping): StaffBox[] {
  return systems.flatMap(({ staffs }) =>
    staffs.map((staff) => {
      const [left, top] = toInputImage([staff.minX, staff.minY]);
      const [right, bottom] = toInputImage([staff.maxX, staff.maxY]);
      const x = share(Math.min(left, right), page.width);
      const y = share(Math.min(top, bottom), page.height);
      const w = share(Math.max(left, right), page.width) - x;
      const h = share(Math.max(top, bottom), page.height) - y;
      return { x, y, w, h, grand: staff.isGrandstaff };
    }),
  );
}

export function watchStaffs(report: (event: LiveEvent) => void, page: Image): StaffWatcher {
  return {
    start: (index, total) => report({ kind: 'staff', staffIndex: index + 1, staffTotal: total }),
    done(index, total, symbols) {
      const notes: { x: number; y: number; s: number }[] = [];
      const bars: { x: number; s: number }[] = [];
      for (const { rhythm, imageCoordinates } of symbols) {
        if (!imageCoordinates) continue;
        const x = share(imageCoordinates[0], page.width);
        const y = share(imageCoordinates[1], page.height);
        if (rhythm.startsWith('note')) notes.push({ x, y, s: index });
        else if (rhythm.includes('barline')) bars.push({ x, s: index });
      }
      report({ kind: 'staffDone', staffDone: index + 1, staffTotal: total, staffNotes: notes, staffBars: bars });
    },
  };
}
