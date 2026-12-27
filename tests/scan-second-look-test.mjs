// Which staves Scan & Fix reads a second time, and which bars of that reading it keeps
// (tools/browser-scan/homr/secondLookRules.ts).
//   jsc -m tests/scan-second-look-test.mjs
import { doubtfulStaves, repairedBars, usualLengths } from '../tools/browser-scan/homr/secondLookRules.ts';

let passed = 0, failed = 0;
function check(label, got, want) {
  if (JSON.stringify(got) === JSON.stringify(want)) passed++;
  else { failed++; print(`FAIL [${label}]: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`); }
}

const LENGTHS = { h: 0.5, q: 0.25, e: 0.125, w: 1 };
// 'C4q D4q E4h' as a bar of one voice; '-w' is a whole rest. more overrides what the notes say.
function bar(text, more) {
  const notes = text.split(' ').map(note => ({ pitch: note.slice(0, -1), voice: 'upper', length: note.at(-1), marks: '' }));
  const end = text === '-w' ? null : notes.reduce((sum, { length }) => sum + LENGTHS[length], 0);
  return { ends: [end], voices: { upper: end }, signs: 'barline .', marks: '', notes: end === null ? [] : notes, newTime: false, ...more };
}
const GOOD = 'C4q D4q E4q F4q';
const staff = (system, ...bars) => ({ system, bars: bars.map(b => typeof b === 'string' ? bar(b) : b) });
const doubts = (staves, limit = 3) => doubtfulStaves(staves, limit).map(({ index, wrong }) => [index, wrong]);

// A normal page is never read again.
const clean = [staff(0, GOOD, GOOD, GOOD), staff(0, GOOD, '-w', GOOD), staff(1, GOOD, GOOD), staff(1, 'G4h A4h', GOOD)];
check('clean page', doubts(clean), []);
check('usual length', [...usualLengths(clean)], [[0, 1]]);
check('pickup and last bar, in every part', doubts([staff(0, 'C4q', GOOD, GOOD, 'C4h D4q'), staff(0, 'E4q', GOOD, GOOD, 'E4h F4q')]), []);
check('pickup of a melody on its own', doubts([staff(0, 'C4q', GOOD, GOOD, GOOD, 'C4h D4q')]), []);
check('bar split by a repeat', doubts([staff(0, GOOD, GOOD, 'C4q', 'D4h E4q', GOOD, GOOD)]), []);
check('new time signature in both parts', doubts([staff(0, GOOD, GOOD, 'C4h E4q'), staff(0, GOOD, GOOD, 'C4q D4h')]), []);
check('empty page', doubts([]), []);
check('staff with no bars', doubts([{ system: 0, bars: [] }]), []);

// A bar that doesn't fit is doubted.
const short = 'C4q D4q F4q';
check('one part short', doubts([staff(0, GOOD, short, GOOD), staff(0, GOOD, GOOD, GOOD)]), [[0, [1]]]);
check('melody on its own', doubts([staff(0, GOOD, GOOD, short, GOOD, GOOD)]), [[0, [2]]]);
check('piano hands disagree', doubts([staff(0, GOOD, GOOD, GOOD), staff(0, GOOD, bar(GOOD, { ends: [1, 0.75] }), GOOD)]), [[1, [1]]]);
check('no clear length', doubts([staff(0, GOOD, short), staff(0, GOOD, 'C4h')]), []);
check('missed bar line', doubts([staff(0, GOOD, GOOD, GOOD), staff(0, GOOD, 'C4w D4w')]), []);
const bad = i => staff(i, GOOD, short, GOOD), fine = i => staff(i, GOOD, GOOD, GOOD);
const manyBad = [0, 1, 2, 3, 4].flatMap(i => [bad(i), fine(i)]);
check('never more than the limit', doubts(manyBad), [[0, [1]], [2, [1]], [4, [1]]]);
check('slow computer', doubts(manyBad, 1), [[0, [1]]]);
check('worst first', doubts([bad(0), fine(0), staff(1, short, 'C4h', GOOD, GOOD, GOOD), staff(1, GOOD, GOOD, GOOD, GOOD, GOOD)], 1), [[2, [0, 1]]]);

// A line in another time signature is right, whether its sign was read or not.
const three = 'C4h D4q';
const newTime = bar(three, { newTime: true });
check('new time signature', doubts([staff(0, GOOD, GOOD, GOOD, GOOD, GOOD, GOOD), staff(1, newTime, three, three, three, 'C4h', three)]), [[1, [4]]]);
check('missed time signature', doubts([staff(0, GOOD, GOOD, GOOD, GOOD, GOOD, GOOD), staff(1, three, three, three, three)]), []);
check('whole rest in one hand', doubts([staff(0, ...Array(5).fill(three)), staff(0, three, bar(three, { ends: [0.75, null] }), three, three, three)]), []);

// A second reading only replaces the bar when all of it fits.
const first = [GOOD, short, 'G4h A4h'].map(b => bar(b));
const doubt = { expected: [1, 1, 1], wrong: [1] };
const repaired = (middle, rest = {}) =>
  repairedBars(first, [bar(rest.before || GOOD), typeof middle === 'string' ? bar(middle) : middle, bar(rest.after || 'G4h A4h')], doubt);
check('missing note found', repaired('C4q D4q E4q F4q'), [1]);
check('wrong length fixed', repaired('C4q D4q F4h'), [1]);
check('a note dropped', repaired('C4h D4h'), []);
check('still too short', repaired(short), []);
check('other notes', repaired('A5q B5q E4q F4q'), []);
check('only a rest', repaired('-w'), []);
check('music around it differs', repaired(GOOD, { before: 'A5q B5q E4q F4q' }), []);
check('other signs', repaired(bar(GOOD, { signs: 'clef_F4 .,barline .' })), []);
check('a tie left open', repaired(bar(GOOD, { marks: 'slurStart' })), []);
check('a bar more', repairedBars(first, [...first, bar(GOOD)], doubt), []);
check('nothing read', repairedBars(first, [], doubt), []);
check('good bars are never offered', repairedBars(first, [GOOD, GOOD, 'G4q A4h'].map(b => bar(b)), doubt), [1]);
check('a hand that went missing', repairedBars([bar(short, { ends: [0.75, 1], voices: { upper: 0.75, lower: 1 } })], [bar(GOOD, { ends: [1, 0] })], { expected: [1], wrong: [0] }), []);

print(`scan-second-look-test: ${passed} passed, ${failed} failed`);
if (failed) quit(1);
