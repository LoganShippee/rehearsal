// Two singers on one staff: a chord read as two voices goes back on one stem, and real second voices, unisons,
// crossings, chords and pianos stay as read (tools/browser-scan/homr/voicePairs.ts).
//   node tests/voice-pairs-test.mjs   (Node 22.13 or newer)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

// The rest of the reader isn't in this repository, so its two imports are stood in for.
const source = readFileSync(new URL('../tools/browser-scan/homr/voicePairs.ts', import.meta.url), 'utf8');
const alone = stripTypeScriptTypes(source)
  .replace(/^import \{ MultiStaff \}.*$/m, 'class MultiStaff { constructor(staffs) { this.staffs = staffs; } }')
  .replace(/^import \{ readingOrder \}.*$/m, 'const readingOrder = systems => ({ staffs: systems, parts: systems.map(s => s.staffs.map((_, i) => i)) });');
assert(!/^import /m.test(alone), 'voicePairs.ts has an import this test does not know');
const { joinSharedStems, splitVoicePairs } = await import('data:text/javascript,' + encodeURIComponent(alone));

const symbol = (rhythm, pitch = '.', position = '.', slur = pitch === '.' ? '.' : '_') =>
  ({ rhythm, pitch, position, slur, copy() { return { ...this }; } });
/** "F3 A3/2:8" is one moment: F3 for the first singer, A3 an eighth for the second. "~" marks a slur or beam. */
const staff = (text, lower = false) => text.split(',').map(moment => moment.trim()).filter(Boolean).flatMap(moment => moment === '|' ? [symbol('barline')] :
  moment.split(' ').flatMap((note, i) => {
    const [, pitch, second, length = '4', own] = /^([A-GR]\d?)(\/2)?(?::([\dG.]+))?(~)?$/.exec(note);
    const made = symbol(`${pitch === 'R' ? 'rest' : 'note'}_${length}`, pitch === 'R' ? '_' : pitch,
      (lower ? 'lower' : 'upper') + (second ? '2' : ''), own ? 'beamStart' : '_');
    return i ? [symbol('chord'), made] : [made];
  }));
const voices = symbols => symbols.filter(s => s.pitch !== '.').map(s => s.pitch + (s.position.endsWith('2') ? '/2' : '')).join(' ');
const hymn = Array(10).fill('F3 A3').join(', ') + ', |, ';
let passed = 0;
function check(name, text, wanted, options = {}) {
  const symbols = staff((options.before ?? hymn) + text, options.lower);
  const before = JSON.stringify(symbols), got = joinSharedStems(symbols);
  assert.equal(voices(got).slice(voices(staff(options.before ?? hymn, options.lower)).length).trim(), wanted, name);
  assert.equal(JSON.stringify(symbols), before, `${name}: the reading itself was changed`);
  const notes = list => list.map(s => [s.rhythm, s.pitch, s.slur].join(' '));
  assert.deepEqual(notes(got), notes(symbols), `${name}: a note was added, lost or moved`);
  if (voices(got) === voices(symbols)) assert.equal(got, symbols, `${name}: unchanged should be the same list`);
  passed++;
}

// Read this way from real hymns, whose answer keys have one voice at these moments.
check('It Is Well, bar 2', 'D4:2 D3:2, C3 A3/2, A3 D3/2:8, F3/2:8', 'D4 D3 C3 A3 A3 D3/2 F3/2');
check('Patiently Waiting, bar 11: chords, then real unisons', 'F3 A3/2, F3 A3/2, B3 B3/2, B3 B3/2', 'F3 A3 F3 A3 B3 B3/2 B3 B3/2');
check('Second singer listed first', 'A3/2 F3', 'A3 F3');

// Real second voices.
check('Unison before and after a chord', 'B3 B3/2, F3 A3, B3 B3/2', 'B3 B3/2 F3 A3 B3 B3/2');
check('First singer above', 'A3 D3/2, G3 C3/2', 'A3 D3/2 G3 C3/2');
check('Different lengths', 'F3:2 A3/2', 'F3 A3/2');
check('A beam or slur of its own', 'F3 A3/2:4~, F3:4~ A3/2', 'F3 A3/2 F3 A3/2');
check('A rest is not a chord note', 'R A3/2', '_ A3/2');
check('Three notes', 'F3 C4 A3/2', 'F3 C4 A3/2');
check('Grace notes', 'F3:G A3/2:G', 'F3 A3/2');
// Glass Lake, bar 12: the singers cross, on a staff where each has their own stems.
check('Singers crossing', 'B2:8 C3/2:8, E3:8 A2/2:8', 'B2 C3/2 E3 A2/2', { before: Array(10).fill('E3 C3/2').join(', ') + ', |, ' });
check('Crossing where stems are only sometimes shared', 'B2 C3/2', 'B2 C3/2',
  { before: hymn + Array(3).fill('E3 C3/2').join(', ') + ', |, ' });
check('Too few chords to tell', 'F3 A3/2', 'F3 A3/2', { before: Array(7).fill('F3 A3').join(', ') + ', |, ' });
check('Whole notes have no stem to go by', 'F3 A3/2', 'F3 A3/2', { before: Array(10).fill('F3:1 A3:1').join(', ') + ', |, ' });
check('Piano left hand', 'F3 A3/2', 'F3 A3/2', { lower: true });
// A right hand with a left hand on the same part.
{
  const piano = [...staff(hymn + 'F3 A3/2'), symbol('chord'), symbol('note_4', 'C2', 'lower', '_')];
  assert.equal(joinSharedStems(piano), piano, 'Piano right hand'); passed++;
}

// Alto and Tenor above a piano still come apart, and a piano on its own never does.
{
  const pair = () => ({ isGrandstaff: true, split: () => ['top', 'bottom'] });
  const clefs = lower => [symbol('clef_G2', '_', 'upper'), symbol(lower, '_', 'lower')];
  const piano = pair(), row = { staffs: [pair(), piano] };
  assert.deepEqual(splitVoicePairs([row], [clefs('clef_G2'), clefs('clef_F4')])[0].staffs, ['top', 'bottom', piano]);
  assert.equal(splitVoicePairs([{ staffs: [pair()] }], [clefs('clef_G2')]), null);
  passed += 2;
}
console.log(`voice-pairs-test: ${passed} passed`);
