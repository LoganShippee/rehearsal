// Duplets and quintuplets in 6/8, 9/8 and 12/8. HOMR sees that notes are grouped under a number but knows only
// triplets well: it reads a duplet as two beamed notes of a triplet, and a quintuplet as five dotted sixteenths.
// One wrong length moves everything after it in the bar, so this runs before the notes are given their times.
import { Fraction } from './fraction.ts';
import { DUPLET_EIGHTH, EncodedSymbol } from './transformer/vocabulary.ts';

/** One voice's notes that start together, all of the same written length, or a rest. */
type Beat = EncodedSymbol[];
type Change = Partial<Pick<EncodedSymbol, 'rhythm' | 'position'>>;
type Changes = Map<EncodedSymbol, Change>;

const CHORD = new EncodedSymbol('chord');
const isBarline = ({ rhythm }: EncodedSymbol) => rhythm.includes('barline') || rhythm.includes('repeat');
const isTimed = ({ rhythm }: EncodedSymbol) => /^(note|rest)_/.test(rhythm) && !rhythm.includes('G') && !rhythm.endsWith('m');
const beamOf = (beat: Beat) => /beam(Start|Continue|Stop)/.exec(beat.map((s) => s.slur).join('_'))?.[1] ?? null;
const lengthOf = (rhythm: string, symbol: EncodedSymbol) => {
  const copy = symbol.copy();
  copy.rhythm = rhythm;
  copy._duration = null;
  return copy.getDuration().fraction;
};

type Time = readonly string[];
/** Beats and beat type of a printed time signature; null for other symbols, and where HOMR couldn't read the beats. */
const timeOf = ({ rhythm }: EncodedSymbol): Time | null => /^timeSignature(\d+)\/(\d+)$/.exec(rhythm)?.slice(1) ?? null;
const isTime = ({ rhythm }: EncodedSymbol) => rhythm.startsWith('timeSignature');
const barLength = ([beats, beatType]: Time) => new Fraction(Number(beats), Number(beatType));
/** Whether the beat is a dotted quarter. */
const isCompound = ([beats, beatType]: Time) => beatType === '8' && Number(beats) >= 6 && Number(beats) % 3 === 0;

/** The voices of a bar, each as what it plays in a row. */
function voicesOf(bar: EncodedSymbol[], changes: Changes): Map<string, Beat[]> {
  const voices = new Map<string, Beat[]>();
  let joined = false;
  let moment = new Map<string, Beat>();
  for (const symbol of bar) {
    if (symbol.rhythm === 'chord') {
      joined = true;
      continue;
    }
    if (!joined) moment = new Map();
    joined = false;
    if (!isTimed(symbol)) continue;
    const position = changes.get(symbol)?.position ?? symbol.position;
    const beat = moment.get(position);
    if (beat) beat.push(symbol);
    else {
      moment.set(position, [symbol]);
      voices.set(position, [...(voices.get(position) ?? []), moment.get(position)!]);
    }
  }
  return voices;
}

/** How long a voice plays. The shortest note of a chord says when the next one starts. */
const totalOf = (voice: Beat[], changes: Changes) =>
  voice.reduce((sum, beat) => {
    const lengths = beat.map((s) => lengthOf(changes.get(s)?.rhythm ?? s.rhythm, s));
    return sum.add(lengths.reduce((a, b) => (b.compare(a) < 0 ? b : a)));
  }, Fraction.ZERO);

/** Notes in the middle or at the end of a beam that began in the other voice of the same hand belong to that voice. */
function strayBeams(bar: EncodedSymbol[], hand: string): Changes {
  const changes: Changes = new Map();
  const open = new Map<string, boolean>();
  for (const symbol of bar) {
    const beam = beamOf([symbol]);
    if (!beam || !isTimed(symbol) || !symbol.position.startsWith(hand)) continue;
    const other = symbol.position === hand ? `${hand}2` : hand;
    if (beam === 'Start') open.set(symbol.position, true);
    else if (!open.get(symbol.position) && open.get(other)) {
      changes.set(symbol, { position: other });
      if (beam === 'Stop') open.set(other, false);
    } else if (beam === 'Stop') open.set(symbol.position, false);
  }
  return changes;
}

const valueOf = (beat: Beat) => new Set(beat.map((s) => s.rhythm.split('_')[1]));
const isAll = (beat: Beat, ...values: string[]) => [...valueOf(beat)].every((value) => values.includes(value));

/**
 * What the notes under one beam must have been printed as, or null: together they last one beat. Two plain eighths are
 * a duplet only where the bar shows other numbers, because a rest may just have been missed beside them.
 */
function beamedValue(group: Beat[], showsTuplets: boolean): string | null {
  if (group.length === 2 && group.every((beat) => isAll(beat, '12', ...(showsTuplets ? ['8'] : [])))) return DUPLET_EIGHTH;
  if (group.length === 3 && group.every((beat) => isAll(beat, '8.', '12.'))) return '12.';
  if (group.length === 5 && group.filter((beat) => isAll(beat, '16.')).length >= 3) return '20.';
  return null;
}

function beamGroups(voice: Beat[]): Beat[][] {
  const groups: Beat[][] = [];
  let start = -1;
  for (const [i, beat] of voice.entries()) {
    const beam = beamOf(beat);
    if (beam === 'Start') start = i;
    else if (beam === 'Stop' && start >= 0) {
      groups.push(voice.slice(start, i + 1));
      start = -1;
    }
  }
  return groups;
}

/** The notes of a voice that can't be what they were read as, with the length they must have been printed with. */
function misreadLengths(voice: Beat[], showsTuplets: boolean): Changes {
  const changes: Changes = new Map();
  const change = (beats: Beat[], value: string) => {
    for (const symbol of beats.flat()) changes.set(symbol, { rhythm: `${symbol.rhythm.split('_')[0]}_${value}` });
  };
  for (const group of beamGroups(voice)) {
    const value = beamedValue(group, showsTuplets);
    if (value) change(group, value);
  }
  // A long note under a triplet in another voice, read as part of it.
  for (const beat of voice) if (!beamOf(beat) && isAll(beat, '6.')) change([beat], '4.');
  return changes;
}

/** What to change in one hand of a bar: only what makes a voice that didn't fill the bar fill it exactly. */
function changesIn(bar: EncodedSymbol[], hand: string, length: Fraction): Changes {
  const before = voicesOf(bar, new Map());
  const showsTuplets = [...before.values()].some((voice) => beamGroups(voice).some((group) => beamedValue(group, false)));
  const moved = strayBeams(bar, hand);
  const after = voicesOf(bar, moved);
  const accepted: Changes = new Map(moved);
  const fills = [hand, `${hand}2`].map((position) => {
    const voice = after.get(position);
    if (!voice) return !before.has(position);
    if (totalOf(voice, moved).equals(length)) return true;
    const lengths = misreadLengths(voice, showsTuplets);
    if (!lengths.size || !totalOf(voice, lengths).equals(length)) return false;
    for (const [symbol, change] of lengths) accepted.set(symbol, { ...accepted.get(symbol), ...change });
    return true;
  });
  // Moving notes between the voices changes both, so then both have to come out right.
  return moved.size && !fills.every(Boolean) ? new Map() : accepted;
}

/**
 * The symbols of one voice of a page with such notes put right. inherited is the time signature the page before ends in.
 * Returns the same list when nothing changes.
 */
export function restoreCompoundTuplets(symbols: EncodedSymbol[], inherited: Time | null = null): EncodedSymbol[] {
  let time = inherited;
  const changes: Changes = new Map();
  let bar: EncodedSymbol[] = [];
  const finish = () => {
    if (time && isCompound(time))
      for (const hand of ['upper', 'lower'])
        for (const [symbol, change] of changesIn(bar, hand, barLength(time))) changes.set(symbol, change);
    bar = [];
  };
  for (const symbol of symbols) {
    if (isTime(symbol)) time = timeOf(symbol);
    if (isBarline(symbol)) finish();
    else bar.push(symbol);
  }
  finish();
  if (!changes.size) return symbols;
  return symbols.map((symbol) => {
    const change = changes.get(symbol);
    if (!change) return symbol;
    const result = Object.assign(symbol.copy(), change);
    result._duration = null;
    return result;
  });
}

/**
 * Asked about each bar in order, gives the notes of the voices that fill it just as they were read. HOMR takes the
 * triplets out of bars that are shorter than most, as ones it made up, but where the meter changes they are real.
 */
export function notesThatFit(inherited: Time | null = null): (bar: EncodedSymbol[][]) => Set<EncodedSymbol> {
  let time = inherited;
  return (bar) => {
    for (const symbol of bar.flat()) if (isTime(symbol)) time = timeOf(symbol);
    if (!time) return new Set();
    const length = barLength(time);
    const none: Changes = new Map();
    const symbols = bar.flatMap((chord) => chord.flatMap((s, i) => (i ? [CHORD, s] : [s])));
    const voices = [...voicesOf(symbols, none).values()];
    return new Set(voices.filter((voice) => totalOf(voice, none).equals(length)).flat(2));
  };
}
