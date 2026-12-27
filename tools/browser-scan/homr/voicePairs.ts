// Which singer a note belongs to, where HOMR's reading mixes two of them up: two singers' staves taken for a piano,
// and a chord on a staff two singers share taken for two separate lines.
import { MultiStaff } from './model.ts';
import { readingOrder } from './staffParsing.ts';
import type { EncodedSymbol } from './transformer/vocabulary.ts';

/*
 * Two singers' staves joined as a piano. Whether two staves are a pair is a close call on scanned pages, and once
 * joined their notes and words mix.
 */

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

/** Fewer shared stems than this on a page don't show how its singers are written. */
const ENOUGH_SHARED = 8;
/** Shared stems for each moment the singers have their own, on a staff that normally shares them. */
const MOSTLY_SHARED = 4;

/** Symbols that start together: HOMR puts "chord" between them. */
function moments(symbols: EncodedSymbol[]): EncodedSymbol[][] {
  const result: EncodedSymbol[][] = [];
  let joins = false;
  for (const symbol of symbols) {
    if (symbol.rhythm === 'chord') joins = true;
    else if (joins && result.length) result[result.length - 1].push(symbol);
    else result.push([symbol]);
    if (symbol.rhythm !== 'chord') joins = false;
  }
  return result;
}

/** Steps from C0, so that written heights compare; NaN for a rest. */
const height = ({ pitch }: EncodedSymbol) => 'CDEFGAB'.indexOf(pitch[0]) + 7 * Number(pitch.slice(1) || Number.NaN);
const isFullNote = (s: EncodedSymbol) => s.rhythm.startsWith('note') && !s.rhythm.includes('G') && height(s) >= 0;
/** A slur, tie or beam of its own shows that a singer has a separate line. */
const hasOwnLine = (s: EncodedSymbol) => !['.', '_', ''].includes(s.slur);

/** The two singers' notes where each has exactly one at this moment, the first singer's first. */
function singersOf(moment: EncodedSymbol[]): [EncodedSymbol, EncodedSymbol] | null {
  if (moment.length !== 2 || !moment.every(isFullNote)) return null;
  const first = moment.find((s) => s.position === 'upper');
  const second = moment.find((s) => s.position === 'upper2');
  return first && second ? [first, second] : null;
}

/** Whether two singers on this staff normally share a stem. A unison always has two, so it says nothing. */
function sharesStems(all: EncodedSymbol[][]): boolean {
  let shared = 0;
  let apart = 0;
  for (const moment of all) {
    const singers = singersOf(moment);
    if (singers) apart += Number(height(singers[0]) > height(singers[1]));
    else if (moment.length === 2 && moment.every((s) => isFullNote(s) && s.position === 'upper'))
      shared += Number(moment.every((s) => !/^note_[01](\D|$)/.test(s.rhythm)));
  }
  return shared >= ENOUGH_SHARED && shared >= MOSTLY_SHARED * apart;
}

/**
 * Puts a chord read as two singers back on one stem. HOMR gives itself away by swapping them, with the first singer
 * below the second. Singers do cross, so this only counts where the staff's singers normally share a stem and neither
 * note has a slur or beam. No note is added, removed or moved, and staves with a lower staff (a piano) are left alone.
 * Returns the same list when nothing changes.
 */
export function joinSharedStems(symbols: EncodedSymbol[]): EncodedSymbol[] {
  if (symbols.some((s) => s.position.startsWith('lower'))) return symbols;
  const all = moments(symbols);
  if (!sharesStems(all)) return symbols;
  const swapped = new Set<EncodedSymbol>();
  for (const moment of all) {
    const singers = singersOf(moment);
    if (!singers || singers.some(hasOwnLine) || singers[0].rhythm !== singers[1].rhythm) continue;
    if (height(singers[0]) < height(singers[1])) swapped.add(singers[1]);
  }
  if (!swapped.size) return symbols;
  return symbols.map((symbol) => {
    if (!swapped.has(symbol)) return symbol;
    const joined = symbol.copy();
    joined.position = 'upper';
    return joined;
  });
}
