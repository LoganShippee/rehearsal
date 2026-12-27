// Duplets and quintuplets in 6/8, 9/8 and 12/8, run inside the real music reader with made-up readings
// (tools/browser-scan/homr/compoundTuplets.ts and its place in homr-web.patch).
//   node tests/compound-tuplets-test.mjs   (needs the reader's parts, as tools/browser-scan/add-runtime.sh does)
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

const recipe = join(import.meta.dirname, '../tools/browser-scan');
const vendor = join(process.env.SCAN_READER_PARTS || join(homedir(), 'Rehearsal-Backups/browser-scan-test'), 'vendor/homr-web');
if (!existsSync(join(vendor, 'node_modules'))) {
  console.log('compound-tuplets-test skipped (the music reader’s parts are not on this computer)');
  process.exit(0);
}
if (!process.argv[2]) {
  // Node can only run the reader's TypeScript with this option.
  const { status } = spawnSync(process.execPath, ['--experimental-transform-types', '--no-warnings', import.meta.filename, 'run'], { stdio: 'inherit' });
  process.exit(status ?? 1);
}
const scratch = mkdtempSync(join(tmpdir(), 'compound-tuplets-'));
process.on('exit', () => rmSync(scratch, { recursive: true, force: true }));
const revision = /^revision=(\w+)$/m.exec(readFileSync(join(recipe, 'build-homr.sh'), 'utf8'))[1];
execFileSync('tar', ['-x', '-C', scratch], { input: execFileSync('git', ['-C', vendor, 'archive', revision, 'src', 'package.json'], { maxBuffer: 1e9 }) });
execFileSync('patch', ['-s', '-d', scratch, '-p1', '--no-backup-if-mismatch'], { input: readFileSync(join(recipe, 'homr/homr-web.patch')) });
for (const file of readdirSync(join(recipe, 'homr'))) if (file.endsWith('.ts')) cpSync(join(recipe, 'homr', file), join(scratch, 'src/homr', file));
symlinkSync(join(vendor, 'node_modules'), join(scratch, 'node_modules'));
const load = file => import(join(scratch, 'src/homr', file));
const { notesThatFit, restoreCompoundTuplets } = await load('compoundTuplets.ts');
const { EncodedSymbol, removeDuplicatedSymbols } = await load('transformer/vocabulary.ts');
const { generateXml } = await load('musicXmlGenerator.ts');
const { serialize } = await load('xml.ts');

// "12[ 12]": lengths as HOMR writes them; [ - ] begin, carry on and end a beam; /2 is the hand's second voice, L the
// left hand; + joins what starts together; r is a rest.
const read = text => text.trim().split(/\s+/).flatMap(moment => {
  if (moment === '|') return [new EncodedSymbol('barline')];
  if (moment[0] === 'T') return [new EncodedSymbol(`timeSignature${moment.slice(1)}`)];
  return moment.split('+').flatMap((note, i) => {
    const [, rest, length, left, second, beam] = /^(r?)([\dDG.]+)(L)?(\/2)?([[\]-])?$/.exec(note);
    const symbol = new EncodedSymbol(`${rest ? 'rest' : 'note'}_${length}`, rest ? '_' : left ? 'C3' : 'C4', '_', '_',
      { '[': 'beamStart', '-': 'beamContinue', ']': 'beamStop' }[beam] ?? '_', (left ? 'lower' : 'upper') + (second ? '2' : ''));
    return i ? [new EncodedSymbol('chord'), symbol] : [symbol];
  });
});
const show = symbols => symbols.filter(s => /^(note|rest)/.test(s.rhythm))
  .map(s => s.rhythm.replace('note_', '').replace('rest_', 'r') + (s.position.startsWith('lower') ? 'L' : '') + (s.position.endsWith('2') ? '/2' : '')).join(' ');
let passed = 0;
function check(name, text, wanted, time) {
  const symbols = read(text), before = symbols.map(String).join();
  const got = restoreCompoundTuplets(symbols, time);
  assert.equal(show(got), wanted ?? show(symbols), name);
  assert.equal(symbols.map(String).join(), before, `${name}: the reading itself was changed`);
  assert.deepEqual(got.map(s => s.pitch), symbols.map(s => s.pitch), `${name}: a note was added, lost or moved`);
  if (!wanted) assert.equal(got, symbols, `${name}: unchanged should be the same list`);
  passed++;
}

// As HOMR reads them from printed 6/8, 9/8 and 12/8.
check('duplet', 'T6/8 12[ 12] 4. |', '8D 8D 4.');
check('quintuplet', 'T6/8 4. 16.[ 16.- 16.- 16.- 16.] |', '4. 20. 20. 20. 20. 20.');
check('quintuplet with two notes read otherwise', 'T6/8 4. 16.[ 12.- 16.- 16.- 24] |', '4. 20. 20. 20. 20. 20.');
check('triplet of dotted notes without its 3', 'T6/8 4. 8.[ 8.- 8.] |', '4. 12. 12. 12.');
check('plain pair beside a printed number', 'T6/8 8[ 8] 8.[ 8.- 8.] |', '8D 8D 12. 12. 12.');
check('long note under a triplet', 'T6/8 12.[+6./2 12.- 12.] 4.+4./2 |', '12. 4./2 12. 12. 4. 4./2');
check('beam that wandered into the other voice', 'T6/8 12.L[+6.L/2 12.L/2- 12.L] 4.L+4.L/2 |', '12.L 4.L/2 12.L 12.L 4.L 4.L/2');
check('meter from the page before', '12[ 12] 4. |', '8D 8D 4.', ['6', '8']);
check('only the voice that is wrong', 'T6/8 12[+8/2[ 8/2- 8/2] 12] 4.+4./2 |'.replace('8/2] 12]', '12]+8/2]'), '8D 8/2 8/2 8D 8/2 4. 4./2');

// Left alone.
check('a full 6/8 bar', 'T6/8 8[ 8- 8] 4 8 |');
check('a pair beside a rest that was missed is no duplet', 'T6/8 8[ 8] 4. |');
check('a duplet that would not fill the bar', 'T6/8 12[ 12] 4 |');
check('triplets in 4/4', 'T4/4 12[ 12] 12 4 2 |');
check('3/8 has one beat', 'T3/8 12[ 12] |');
check('unknown meter', '12[ 12] 4. |');
check('a meter whose beats were not read', 'T/8 12[ 12] 4. |', null, ['6', '8']);
check('a change to 4/4 ends it', 'T6/8 4. 4. | T4/4 12[ 12] 4. |');
check('both hands stay when a moved beam does not come out right', 'T6/8 12.L[+6.L/2 12.L/2- 12.L] 4.L+4L/2 |');

// HOMR takes triplets out of bars shorter than most. Where the meter changes, those that fit are real.
const line = 'T4/4 4 4 4 4 | 4 4 4 4 | 4 4 4 4 | T2/4 12[ 12- 12] 4 |';
assert.match(show(removeDuplicatedSymbols(read(line), true, notesThatFit())), / 12 12 12 4$/);
assert.match(show(removeDuplicatedSymbols(read(line))), / 8 8 8 4$/, 'without the check they were lost');
assert.match(show(removeDuplicatedSymbols(read(line.replace('4 |', '8 |').replace('T2/4', '').replace('12] 4', '12]')), true, notesThatFit())), / 8 8 8$/, 'made-up ones still go');
passed += 3;

// One bracket for each tuplet, not one for each note.
const brackets = text => {
  const xml = serialize(generateXml({}, [restoreCompoundTuplets(read(text))], '', null), { declaration: true });
  return [...xml.matchAll(/<note\b.*?<\/note>/gs)].map(([note]) => (note.includes('<tuplet type="start"') ? '[' : '') + (note.includes('<tuplet type="stop"') ? ']' : '') || '.').join('');
};
assert.equal(brackets('T6/8 12[ 12] 12.[ 12.- 12.] |'), '[][.]');
assert.equal(brackets('T6/8 12[ 12] 16.[ 16.- 16.- 16.- 16.] |'), '[][...]');
assert.equal(brackets('T6/8 12[ 12] 12[ 12] |'), '[][]');
assert.equal(brackets('T4/4 12[ 12- 12] 12[ 12- 12] 6 12 4 |'), '[.][.][].');
passed += 4;
console.log(`compound-tuplets-test: ${passed} passed`);
