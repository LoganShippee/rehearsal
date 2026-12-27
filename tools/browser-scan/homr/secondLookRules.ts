// @ts-nocheck: plain JavaScript, so tests/scan-second-look-test.mjs can run it with macOS's own jsc.
// Which staves of a page are worth reading a second time, and which bars of that second reading may be kept.
// Nothing here looks at the picture. A bar is only doubted when other staves or the rest of the page say how long it
// should be. It is only replaced by a reading that fits and still has every note, voice and mark of the first one:
// a wrong bar that is left alone gets flagged for the teacher, but a singer's note that goes missing doesn't.
//
// A staff is {system, bars}, with the systems numbered down the page. A bar is
//   ends     how long the music on each of its staves is, in whole notes (two for a piano): 0 for none at all, null for
//            a rest that fills any bar
//   voices   how long each voice's own music is, by voice: {upper: 1, upper2: null}
//   notes    its notes, without rests, as {pitch, voice, length, marks}
//   marks    every slur, tie and articulation in it
//   signs    its clefs, bar lines and other signs
//   newTime  whether a time signature comes before its music
//   text     all of its symbols

/** How much of a bar has to be the same notes in both readings. */
const MIN_SHARED = 0.75;

const same = (a, b) => Math.abs(a - b) < 1e-4;

/** The commonest number, with how many there are and how many differ. */
function commonest(values) {
  let best = { value: null, votes: 0, others: 0 };
  for (const value of values) {
    const votes = values.filter((other) => same(other, value)).length;
    if (votes > best.votes) best = { value, votes, others: values.length - votes };
  }
  return best;
}

/** What one staff says about a bar's length: nothing if it is empty, a rest, or a piano whose hands disagree. */
function lengthOf(bar) {
  const ends = bar.ends.filter((end) => end);
  return ends.length && ends.every((end) => same(end, ends[0])) ? ends[0] : null;
}
const lengthsOf = (bars) => bars.map(lengthOf).filter((length) => length !== null);

/** For every system, which time signature of the page each bar is in. One staff that shows a new one is enough. */
function sectionsOf(staves) {
  const sections = new Map();
  let section = 0;
  for (const system of [...new Set(staves.map((staff) => staff.system))].sort((a, b) => a - b)) {
    const rows = staves.filter((staff) => staff.system === system).map(({ bars }) => bars);
    const count = Math.max(...rows.map((bars) => bars.length));
    sections.set(system, Array.from({ length: count }, (_, i) => {
      if (rows.some((bars) => bars[i]?.newTime)) section++;
      return section;
    }));
  }
  return sections;
}

/** The length most bars have under each time signature. One without a clear length is left out. */
export function usualLengths(staves, sections = sectionsOf(staves)) {
  const found = new Map();
  for (const { system, bars } of staves)
    for (const [i, bar] of bars.entries()) {
      const length = lengthOf(bar), section = sections.get(system)[i];
      if (length !== null) found.set(section, [...(found.get(section) ?? []), length]);
    }
  const usual = new Map();
  for (const [section, lengths] of found) {
    const { value, votes } = commonest(lengths);
    if (votes >= 4 && votes >= 0.6 * lengths.length) usual.set(section, value);
  }
  return usual;
}

/** How long bar i of a staff should be, or null when nothing says so clearly. */
function expectedLength(staff, i, neighbours, usual) {
  const lengths = lengthsOf(neighbours.map(({ bars }) => bars[i]));
  if (lengths.length) {
    const { value, votes, others } = commonest(lengths);
    if (votes >= 2 && !others) return value;
    return usual !== null && same(value, usual) && votes > others ? value : null;
  }
  // On its own, a short bar at either end of a line can be a pickup or a bar that carries on below, and two short
  // bars in the middle can be one bar with a repeat sign in it.
  if (usual === null || i === 0 || i === staff.bars.length - 1) return null;
  const length = lengthOf(staff.bars[i]);
  const isSplit = [i - 1, i + 1].some((j) => {
    const other = lengthOf(staff.bars[j]);
    return length !== null && other !== null && same(length + other, usual);
  });
  return isSplit ? null : usual;
}

const fits = (bar, length) => bar.ends.every((end) => !end || same(end, length));

/** Most of a staff's bars having one other length is a time signature that was missed, not a row of mistakes. */
function agreesOnAnother({ bars }, expected) {
  const lengths = lengthsOf(bars);
  const { value, votes } = commonest(lengths);
  return votes >= 2 && votes > lengths.length / 2 &&
    bars.some((bar, i) => expected[i] !== null && lengthOf(bar) !== null && same(lengthOf(bar), value) && !same(value, expected[i]));
}

/**
 * The staves to read again, the most doubtful first, as {index, expected, wrong}: how long each bar should be
 * (null: unknown) and which bars aren't.
 */
export function doubtfulStaves(staves, limit) {
  const sections = sectionsOf(staves);
  const usual = usualLengths(staves, sections);
  return staves.flatMap((staff, index) => {
    const inSystem = staves.filter((other) => other !== staff && other.system === staff.system);
    const neighbours = inSystem.filter((other) => other.bars.length === staff.bars.length);
    // A bar line was missed or made up somewhere, so the bars can't be compared.
    if (inSystem.length && !neighbours.length) return [];
    const expected = staff.bars.map((_, i) =>
      expectedLength(staff, i, neighbours, usual.get(sections.get(staff.system)[i]) ?? null));
    const wrong = staff.bars.flatMap((bar, i) => expected[i] !== null && !fits(bar, expected[i]) ? [i] : []);
    return wrong.length && !agreesOnAnother(staff, expected) ? [{ index, expected, wrong }] : [];
  }).sort((a, b) => b.wrong.length - a.wrong.length || a.index - b.index).slice(0, limit);
}

/** How many notes of two bars match, in order. */
function matches(from, to, isMatch) {
  let row = Array(to.length + 1).fill(0);
  for (const note of from) {
    const next = [0];
    for (const [j, other] of to.entries()) next.push(Math.max(next[j], row[j + 1], isMatch(note, other) ? row[j] + 1 : 0));
    row = next;
  }
  return row[to.length];
}

/** The notes two bars have in common, as a share of the longer one. */
const shared = (a, b) => a.notes.length + b.notes.length === 0 ? 1
  : matches(a.notes, b.notes, (from, to) => from.pitch === to.pitch) / Math.max(a.notes.length, b.notes.length);

const handOf = (voice) => voice.replace(/\d+$/, '');

/**
 * Whether every note of the first reading is still there with its marks. One note may turn out to be the other voice's
 * on the same staff, if it is as long as before: two singers' stems are easily swapped.
 */
function keepsNotes({ notes }, after) {
  const isKept = (from, to) => from.pitch === to.pitch && from.marks === to.marks &&
    (from.voice === to.voice || (handOf(from.voice) === handOf(to.voice) && from.length === to.length));
  const count = (list, voice) => list.filter((note) => note.voice === voice).length;
  const moved = [...new Set(notes.map(({ voice }) => voice))]
    .reduce((sum, voice) => sum + Math.max(0, count(notes, voice) - count(after.notes, voice)), 0);
  return moved <= 1 && matches(notes, after.notes, isKept) === notes.length;
}

/** Whether the same voices sing, and each now fills the bar or is as long as it was. */
function keepsVoices(before, after, length) {
  const voices = Object.keys(before.voices);
  return voices.length === Object.keys(after.voices).length && voices.every((voice) => {
    const [was, is] = [before.voices[voice], after.voices[voice]];
    if (is === undefined || (was === null) !== (is === null)) return false;
    return is === null || same(is, length) || same(is, was);
  });
}

/** The wrong bars of a staff that a second reading of it gets right, with the rest of the music around them the same. */
export function repairedBars(bars, again, { expected, wrong }) {
  if (again.length !== bars.length) return [];
  return wrong.filter((i) => {
    const [before, after] = [bars[i], again[i]];
    return lengthOf(after) !== null && fits(after, expected[i]) && before.signs === after.signs && before.marks === after.marks &&
      keepsVoices(before, after, expected[i]) && keepsNotes(before, after) &&
      [i - 1, i, i + 1].every((j) => !bars[j] || shared(bars[j], again[j]) >= MIN_SHARED);
  });
}
