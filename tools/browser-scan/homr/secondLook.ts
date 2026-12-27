/**
 * A second look at the few staves whose bars don't add up. The page is not read again: the staves' own pictures are
 * prepared differently, read, and compared bar by bar (secondLookRules.ts). What isn't clearly better stays as it was.
 */
import { type Helper, shareOut } from './helpers.ts';
import type { Image } from './image.ts';
import { groupIntoChords } from './musicXml/tokens.ts';
import { doubtfulStaves, repairedBars } from './secondLookRules.ts';
import { BEAMS, EncodedSymbol, nonote, splitArticulations } from './transformer/vocabulary.ts';

/** secondLookRules.ts says what each of these is. */
interface Bar {
  ends: (number | null)[];
  voices: Record<string, number | null>;
  notes: { pitch: string; voice: string; length: string; marks: string }[];
  marks: string;
  signs: string;
  newTime: boolean;
  text: string;
  symbols: EncodedSymbol[];
}

interface Doubt {
  index: number;
  expected: (number | null)[];
  wrong: number[];
}

const endsBar = ({ rhythm }: EncodedSymbol) => rhythm.includes('barline') || rhythm.includes('repeat');
const isTimed = ({ rhythm }: EncodedSymbol) => /^(note|rest|measureRest)/.test(rhythm);

const fillsAnyBar = ({ rhythm }: EncodedSymbol) => /^(measureRest|rest_[01]|rest_\d+m)$/.test(rhythm);
/** Slurs, ties and articulations. A beam isn't one: it changes with the lengths of the notes. */
const marksOf = ({ slur, articulation }: EncodedSymbol) =>
  [...slur.split('_').filter((mark) => !BEAMS.includes(mark)), ...splitArticulations(articulation)]
    .filter((mark) => mark && mark !== nonote)
    .sort()
    .join('_');

/** A staff's symbols cut after each bar line. Signs without music of their own go with the bar after them. */
function cutIntoBars(symbols: EncodedSymbol[]): EncodedSymbol[][] {
  const bars: EncodedSymbol[][] = [[]];
  for (const symbol of symbols) {
    bars[bars.length - 1].push(symbol);
    if (endsBar(symbol) && bars[bars.length - 1].some(isTimed)) bars.push([]);
  }
  const last = bars[bars.length - 1];
  if (!last.some(isTimed)) {
    bars.pop();
    if (bars.length) bars[bars.length - 1].push(...last);
  }
  return bars;
}

/** How long each voice's music is: null for only a rest that fills any bar, whatever length it is written with. */
function voicesOf(symbols: EncodedSymbol[]): Record<string, number | null> {
  const timed = symbols.filter(isTimed);
  const voices: Record<string, number | null> = {};
  for (const { position } of timed)
    voices[position] = timed.every((symbol) => symbol.position !== position || fillsAnyBar(symbol)) ? null : 0;
  for (const group of groupIntoChords(symbols))
    if (group.isNotes())
      for (const symbol of group.timed()) {
        const end = voices[symbol.position];
        if (end !== null)
          voices[symbol.position] = Math.max(end, group.start.add(symbol.getDuration().fraction).valueOf());
      }
  return voices;
}

/** How long the music of one hand is: its longest voice. */
function endOf(voices: Record<string, number | null>, hand: string): number | null {
  const ends = Object.keys(voices).flatMap((voice) => (voice.startsWith(hand) ? [voices[voice]] : []));
  if (!ends.length) return 0;
  const lengths = ends.filter((end) => end !== null);
  return lengths.length ? Math.max(...lengths) : null;
}

/** cleaned is the same staff after homr's own tidying, which finds triplets printed without their 3. */
function barsOf(symbols: EncodedSymbol[], cleaned: EncodedSymbol[], isGrandstaff: boolean): Bar[] {
  const tidy = cutIntoBars(cleaned);
  return cutIntoBars(symbols).map((bar, i) => {
    const timed = bar.filter(isTimed);
    const voices = voicesOf(tidy[i] ?? bar);
    const time = bar.findIndex(({ rhythm }) => rhythm.startsWith('timeSignature'));
    return {
      symbols: bar,
      voices,
      ends: (isGrandstaff ? ['upper', 'lower'] : ['']).map((hand) => endOf(voices, hand)),
      notes: timed
        .filter(({ rhythm }) => rhythm.startsWith('note'))
        .map((s) => ({ pitch: s.pitch + s.lift, voice: s.position, length: s.rhythm, marks: marksOf(s) })),
      marks: timed.map(marksOf).filter(Boolean).sort().join(),
      signs: bar
        .filter((s) => !isTimed(s) && s.rhythm !== 'chord')
        .map((s) => `${s.rhythm} ${s.position} ${s.articulation}`)
        .join(),
      newTime: time >= 0 && time < bar.findIndex(isTimed),
      text: bar.map((s) => `${s.rhythm} ${s.pitch}${s.lift} ${s.position} ${marksOf(s)}`).join(),
    };
  });
}

/**
 * How a staff's picture is prepared the second and third time. smooth: shrunk by averaging, so thin lines and small
 * dots don't fall between the pixels that are kept. thick: also with darker, slightly wider ink, for faint print.
 */
export type Treatment = 'smooth' | 'thick';
const TREATMENTS: readonly Treatment[] = ['smooth', 'thick'];

/** Every dark pixel spreads halfway into the pixel to its left and above. */
export function thickenInk(image: Image): Image {
  const { width, height, data } = image;
  const thick = data.slice();
  for (let y = 0; y < height - 1; y++)
    for (let x = 0; x < width - 1; x++) {
      const at = y * width + x;
      const darkest = Math.min(data[at], data[at + 1], data[at + width], data[at + width + 1]);
      thick[at] = (data[at] + darkest) >> 1;
    }
  return { ...image, data: thick };
}

/** A page's staves as they were read, in reading order. */
export interface FirstLook {
  order: { staffIndex: number; voice: number; staff: { isGrandstaff: boolean } }[];
  read: EncodedSymbol[][];
  tidy(voice: EncodedSymbol[]): EncodedSymbol[];
}

/** The staves of one voice after homr's tidying, which looks at all of them together, by their place in the order. */
function tidied({ order, read, tidy }: FirstLook, voice: number): Map<number, EncodedSymbol[]> {
  const line = order.flatMap((staff, i) => (staff.voice === voice ? [i] : []));
  const staves: EncodedSymbol[][] = [[]];
  for (const symbol of tidy(line.flatMap((i) => [...read[i], new EncodedSymbol('newline')])))
    if (symbol.rhythm === 'newline') staves.push([]);
    else staves[staves.length - 1].push(symbol);
  return new Map(line.map((i, k) => [i, staves[k]]));
}

export interface SecondLookLimits {
  staves: number;
  /** All of the second look, and about how long one reading takes, in milliseconds. */
  time: number;
  perRead: number;
}

/**
 * The staves again, with the bars two more readings agree on in place of bars that didn't add up. again reads one
 * staff. Anything unclear, and any failure, leaves a staff as it was first read.
 */
export async function secondLook(
  page: FirstLook,
  helpers: readonly Helper[],
  again: (index: number, treatment: Treatment, helper?: Helper) => Promise<EncodedSymbol[]>,
  limits: SecondLookLimits,
): Promise<EncodedSymbol[][]> {
  const { order, read } = page;
  const result = [...read];
  const started = performance.now();
  const barsWith = (index: number, symbols: EncodedSymbol[]) => {
    const { voice, staff } = order[index];
    const changed = read.slice();
    changed[index] = symbols;
    const tidy = tidied({ ...page, read: changed }, voice).get(index)!;
    return barsOf(symbols, tidy, staff.isGrandstaff);
  };
  const look = async (staves: { bars: Bar[] }[], doubt: Doubt, helper?: Helper) => {
    const { index } = doubt;
    // A reading can't be stopped halfway, and one on its own changes nothing: only start what there is time for.
    let perRead = limits.perRead;
    const hasTime = (reads: number) => performance.now() - started + reads * perRead <= limits.time;
    const { bars } = staves[index];
    let agreed: { i: number; bar: Bar }[] | null = null;
    for (const [done, treatment] of TREATMENTS.entries()) {
      if (!hasTime(TREATMENTS.length - done)) return;
      const start = performance.now();
      const reading = barsWith(index, await again(index, treatment, helper));
      perRead = Math.max(perRead, performance.now() - start);
      const repaired: number[] = repairedBars(bars, reading, doubt);
      agreed = (agreed ?? repaired.map((i) => ({ i, bar: reading[i] })))
        .filter(({ i, bar }) => repaired.includes(i) && bar.text === reading[i].text);
      if (!agreed.length) return;
    }
    const better = bars.map(({ symbols }) => symbols);
    for (const { i, bar } of agreed ?? []) better[i] = bar.symbols;
    result[index] = better.flat();
  };
  try {
    const voices = new Map([...new Set(order.map(({ voice }) => voice))].map((voice) => [voice, tidied(page, voice)]));
    const staves = order.map(({ staffIndex, voice, staff }, i) => ({
      system: staffIndex,
      bars: barsOf(read[i], voices.get(voice)!.get(i)!, staff.isGrandstaff),
    }));
    const doubts: Doubt[] = doubtfulStaves(staves, limits.staves);
    // A staff that can't be read again stays as it was, and the others are still tried.
    const one = (i: number, helper?: Helper) => look(staves, doubts[i], helper).catch(() => {});
    await shareOut(doubts.length, helpers, (i) => one(i), one);
  } catch {
    // The page as it was first read is still good.
  }
  return result;
}
