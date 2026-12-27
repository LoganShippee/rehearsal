// @ts-nocheck: plain JavaScript, so tests/scan-second-look-test.mjs can run it with macOS's own jsc.
// Which staves of a page are worth reading a second time, and which bars of that second reading may be kept.
// Nothing here looks at the picture. A bar is only doubted when other staves or the rest of the page say how long it
// should be, and only replaced when the new reading fits that and is otherwise the same music.
//
// A staff is {system, bars}. A bar is {ends, full, signs, notes}: ends is how long the music on each of its staves
// is, in whole notes (two for a piano); full, that it is only a rest that fills any bar; signs, its clefs, bar lines
// and other signs; slurs, how many more slurs and ties start in it than stop; notes, its notes and rests as
// [pitch, length].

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
  const ends = bar.full ? [] : bar.ends.filter((end) => end > 0);
  return ends.length && ends.every((end) => same(end, ends[0])) ? ends[0] : null;
}

/** The length most bars of the page have, or null when there is no clear one. */
export function usualLength(staves) {
  const lengths = staves.flatMap(({ bars }) => bars.map(lengthOf)).filter((length) => length !== null);
  const { value, votes } = commonest(lengths);
  return votes >= 4 && votes >= 0.6 * lengths.length ? value : null;
}

/** How long bar i of a staff should be, or null when nothing says so clearly. */
function expectedLength(staff, i, neighbours, usual) {
  const lengths = neighbours.map(({ bars }) => lengthOf(bars[i])).filter((length) => length !== null);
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

const fits = (bar, length) => bar.full || bar.ends.every((end) => end === 0 || same(end, length));

/**
 * The staves to read again, the most doubtful first, as {index, expected, wrong}: how long each bar should be
 * (null: unknown) and which bars aren't.
 */
export function doubtfulStaves(staves, limit) {
  const usual = usualLength(staves);
  return staves.flatMap((staff, index) => {
    const neighbours = staves.filter((other) => other !== staff && other.system === staff.system &&
      other.bars.length === staff.bars.length);
    const inSystem = staves.filter((other) => other.system === staff.system).length;
    // A bar line was missed or made up somewhere, so the bars can't be compared.
    if (inSystem > 1 && !neighbours.length) return [];
    const expected = staff.bars.map((_, i) => expectedLength(staff, i, neighbours, usual));
    const wrong = staff.bars.flatMap((bar, i) => expected[i] !== null && !fits(bar, expected[i]) ? [i] : []);
    return wrong.length ? [{ index, expected, wrong }] : [];
  }).sort((a, b) => b.wrong.length - a.wrong.length || a.index - b.index).slice(0, limit);
}

/** How many notes two bars have in common, in order, as a share of the longer one. Only pitches count. */
function shared(a, b) {
  const [from, to] = [a, b].map(({ notes }) => notes.map(([pitch]) => pitch));
  let row = Array(to.length + 1).fill(0);
  for (const pitch of from) {
    const next = [0];
    for (const [j, other] of to.entries()) next.push(pitch === other ? row[j] + 1 : Math.max(next[j], row[j + 1]));
    row = next;
  }
  return row[to.length] / Math.max(from.length, to.length, 1);
}

/** The wrong bars of a staff that a second reading of it gets right, with the rest of the music around them the same. */
export function repairedBars(bars, again, { expected, wrong }) {
  if (again.length !== bars.length) return [];
  return wrong.filter((i) => {
    const [before, after] = [bars[i], again[i]];
    return !after.full && fits(after, expected[i]) &&
      before.ends.every((end, hand) => (end > 0) === (after.ends[hand] > 0)) &&
      before.signs === after.signs && before.slurs === after.slurs &&
      [i - 1, i, i + 1].every((j) => !bars[j] || shared(bars[j], again[j]) >= MIN_SHARED);
  });
}

/** Whether two readings of a bar say the same notes and lengths. */
export const sameBar = (a, b) => JSON.stringify([a.notes, a.signs]) === JSON.stringify([b.notes, b.signs]);
