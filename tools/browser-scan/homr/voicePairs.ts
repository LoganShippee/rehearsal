// Two singers' staves that HOMR took for a piano, such as Alto and Tenor above the real piano.
// Whether two staves are a pair is a close call on scanned pages, and once joined their notes and words mix.
import { MultiStaff } from './model.ts';
import { readingOrder } from './staffParsing.ts';
import type { EncodedSymbol } from './transformer/vocabulary.ts';

/** Every clef printed on both staves is a treble clef, so nothing on this pair is a left hand. */
function onlyTreble(symbols: EncodedSymbol[]): boolean {
  const clefs = symbols.filter((s) => s.rhythm.startsWith('clef'));
  return (
    ['upper', 'lower'].every((position) => clefs.some((s) => s.position === position)) &&
    clefs.every((s) => s.rhythm.startsWith('clef_G2'))
  );
}

/**
 * The page's staves with such pairs taken apart, or null when there are none. voices is what parseStaffs read from
 * them. Only a pair with a real pair further down is taken apart: alone, it may be a piano playing high.
 */
export function splitVoicePairs(systems: MultiStaff[], voices: EncodedSymbol[][]): MultiStaff[] | null {
  const { staffs: rows, parts } = readingOrder(systems);
  const isPair = voices.map((_, voice) =>
    rows.some((row, i) => parts[i].includes(voice) && row.staffs[parts[i].indexOf(voice)].isGrandstaff),
  );
  const piano = isPair.findLastIndex((pair, voice) => pair && !onlyTreble(voices[voice]));
  const singers = voices.map((symbols, voice) => voice < piano && isPair[voice] && onlyTreble(symbols));
  if (!singers.some(Boolean)) return null;
  return rows.map(
    (row, i) =>
      new MultiStaff(
        row.staffs.flatMap((staff, k) => (singers[parts[i][k]] && staff.isGrandstaff && staff.split()) || [staff]),
        row.connections,
        row.certain,
      ),
  );
}
