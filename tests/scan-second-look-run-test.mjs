// The second look at doubtful staves, run inside the real music reader with made-up readings instead of its models
// (tools/browser-scan/homr/secondLook.ts and its place in homr-web.patch).
//   node tests/scan-second-look-run-test.mjs   (needs the reader's parts, as tools/browser-scan/add-runtime.sh does)
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

const recipe = join(import.meta.dirname, '../tools/browser-scan');
const vendor = join(process.env.SCAN_READER_PARTS || join(homedir(), 'Rehearsal-Backups/browser-scan-test'), 'vendor/homr-web');
if (!existsSync(join(vendor, 'node_modules'))) {
  console.log('scan-second-look-run-test skipped (the music reader’s parts are not on this computer)');
  process.exit(0);
}
if (!process.argv[2]) {
  // Node can only run the reader's TypeScript with this option.
  const { status } = spawnSync(process.execPath, ['--experimental-transform-types', '--no-warnings', import.meta.filename, 'run'], { stdio: 'inherit' });
  process.exit(status ?? 1);
}

const scratch = mkdtempSync(join(tmpdir(), 'second-look-'));
process.on('exit', () => rmSync(scratch, { recursive: true, force: true }));
const revision = /^revision=(\w+)$/m.exec(readFileSync(join(recipe, 'build-homr.sh'), 'utf8'))[1];
execFileSync('tar', ['-x', '-C', scratch], { input: execFileSync('git', ['-C', vendor, 'archive', revision, 'src', 'package.json'], { maxBuffer: 1e9 }) });
execFileSync('patch', ['-s', '-d', scratch, '-p1', '--no-backup-if-mismatch'], { input: readFileSync(join(recipe, 'homr/homr-web.patch')) });
for (const file of readdirSync(join(recipe, 'homr'))) if (file.endsWith('.ts')) cpSync(join(recipe, 'homr', file), join(scratch, 'src/homr', file));
symlinkSync(join(vendor, 'node_modules'), join(scratch, 'node_modules'));

const load = file => import(join(scratch, 'src/homr', file));
const { secondLook } = await load('secondLook.ts');
const { EncodedSymbol } = await load('transformer/vocabulary.ts');
const { parseStaffs } = await load('staffParsing.ts');
const { MultiStaff, Staff, StaffPoint } = await load('model.ts');
const { loadCv, setCvLoader } = await load('cv.ts');

// "c4:8 e4/2:4+f4:8 r:4 |": notes and rests with their lengths; /2 is the second singer, L the left hand, + joins
// what starts together, ( ) start and stop a slur, ! is a staccato. T3/4 is a time signature.
const sign = rhythm => new EncodedSymbol(rhythm);
const staff = text => text.trim().split(/\s+/).flatMap(moment => {
  if (moment === '|') return [sign('barline')];
  if (moment[0] === 'T') return [sign(`timeSignature${moment.slice(1)}`)];
  return moment.split('+').flatMap((note, i) => {
    const [, pitch, left, second, length, marks] = /^([a-gr]\d?)(L)?(\/2)?:([\d.]+)([()!]*)$/.exec(note);
    const symbol = new EncodedSymbol(`${pitch === 'r' ? 'rest' : 'note'}_${length}`, pitch === 'r' ? '_' : pitch.toUpperCase(), '_',
      marks.includes('!') ? 'staccato' : '_', marks.includes('(') ? 'slurStart' : marks.includes(')') ? 'slurStop' : '_',
      (left ? 'lower' : 'upper') + (second ? '2' : ''));
    return i ? [sign('chord'), symbol] : [symbol];
  });
});
const text = symbols => symbols.map(String).join('\n');

const GOOD = 'c4:4 d4:4 e4:4 f4:4 |', SHORT = 'c4:4 d4:4 e4:4 |';
const THREE = 'c4:4 d4:4 e4:4 |';
const bars = (...list) => list.join(' ');
const plenty = { staves: 3, time: 60_000, perRead: 0 };

/** rows are [system, voice, text, piano?]. again gives what a staff reads as the second and third time. */
async function look(rows, again, limits = plenty, helpers = []) {
  const read = rows.map(row => staff(row[2]));
  const before = read.map(text);
  const asked = [];
  const result = await secondLook({
    order: rows.map(([staffIndex, voice, , isGrandstaff = false]) => ({ staffIndex, voice, staff: { isGrandstaff } })),
    read, tidy: symbols => symbols
  }, helpers, async (index, treatment, helper) => {
    asked.push(index);
    const answer = await again(index, treatment, helper);
    return typeof answer === 'string' ? staff(answer) : answer;
  }, limits);
  assert.deepEqual(read.map(text), before, 'the first reading must stay as it was');
  return { asked, changed: result.flatMap((symbols, i) => symbols === read[i] ? [] : [i]), result };
}

let passed = 0;
async function test(name, run) {
  try { await run(); passed++; } catch (error) { console.error(`FAIL ${name}: ${error.message}`); process.exitCode = 1; }
}
/** One staff with a doubtful second bar, next to one that shows how long it should be. */
async function repair(first, second, third = second) {
  const rows = [[0, 0, bars(GOOD, first, GOOD)], [0, 1, bars(GOOD, GOOD, GOOD)]];
  return look(rows, (_, treatment) => bars(GOOD, treatment === 'smooth' ? second : third, GOOD));
}
const kept = async (...readings) => assert.deepEqual((await repair(...readings)).changed, []);

await test('a missing note is put back, and nothing else changes', async () => {
  const { asked, changed, result } = await repair(SHORT, GOOD);
  assert.deepEqual([asked, changed], [[0, 0], [0]]);
  assert.equal(text(result[0]), text(staff(bars(GOOD, GOOD, GOOD))));
});
await test('only the wrong bar is taken from the new reading', async () => {
  const { result } = await look([[0, 0, bars(GOOD, SHORT, GOOD)], [0, 1, bars(GOOD, GOOD, GOOD)]],
    () => bars('c4:4 d4:4 e4:4 g4:4 |', GOOD, GOOD));
  assert.equal(text(result[0]), text(staff(bars(GOOD, GOOD, GOOD))));
});
await test('the two readings must agree', () => kept(SHORT, GOOD, 'c4:4 d4:4 e4:2 |'));
await test('the two readings must agree on who sings a note', () =>
  kept('c4:4+c3/2:4 d4:4+d3/2:4 e4:4 |', 'c4:4+c3/2:4 d4:4+d3/2:4 e4:4 f4:4 |', 'c4:4+c3/2:4 d4:4+d3/2:4 e4:4 f4/2:4 |'));
await test('a clean page is not read again', async () => {
  const { asked } = await look([[0, 0, bars(GOOD, GOOD)], [0, 1, bars(GOOD, GOOD)]], () => GOOD);
  assert.deepEqual(asked, []);
});

const EIGHTHS = 'c5:8 d5:8 e5:8 f5:8 g5:8 a5:8 b5:8';
await test('the second singer’s only note is never lost', () =>
  kept(EIGHTHS.replace('c5:8', 'c5:8+c4/2:2') + ' |', `${EIGHTHS} c6:8 |`));
await test('one of the second singer’s notes is never lost', () =>
  kept(EIGHTHS.replace('c5:8', 'c5:8+c4/2:4').replace('e5:8', 'e5:8+d4/2:4') + ' |', `${EIGHTHS.replace('c5:8', 'c5:8+c4/2:4')} c6:8 |`));
await test('a note is not dropped to make a long bar fit', () => kept('c4:4 d4:4 e4:4 f4:4 g4:4 |', GOOD));
await test('a note is not swapped for another', () => kept(SHORT, 'c4:4 d4:4 g4:4 f4:4 |'));
await test('two singers’ stems that were swapped are put right', async () => {
  const { changed } = await repair('a4:4.+c4/2:8 e4/2:4 d4:8+f4/2:8 e4/2:4 e4/2:8 a3/2:8 |', 'a4:4.+c4/2:8 e4/2:4 d4:8+f4/2:8 e4:4+e4/2:8 a3/2:8 |');
  // In 3/4 this fits; beside 4/4 bars it must not.
  assert.deepEqual(changed, []);
  const three = await look([[0, 0, bars(THREE, 'a4:4.+c4/2:8 e4/2:4 d4:8+f4/2:8 e4/2:4 e4/2:8 a3/2:8 |', THREE)], [0, 1, bars(THREE, THREE, THREE)]],
    () => bars(THREE, 'a4:4.+c4/2:8 e4/2:4 d4:8+f4/2:8 e4:4+e4/2:8 a3/2:8 |', THREE));
  assert.deepEqual(three.changed, [0]);
});
await test('a slur is never lost', () => kept('c4:4( d4:4) e4:4 |', GOOD));
await test('a slur is never made up', () => kept(SHORT, 'c4:4( d4:4) e4:4 f4:4 |'));
await test('a staccato is never lost', () => kept('c4:4! d4:4 e4:4 |', GOOD));
await test('marks that are in both stay', async () => {
  const { changed } = await repair('c4:4(! d4:4) e4:4 |', 'c4:4(! d4:4) e4:4 f4:4 |');
  assert.deepEqual(changed, [0]);
});

const PIANO = 'c5:4+c3L:2. d5:4 e5:4 |', RESTING = 'c5:4+rL:1 d5:4 e5:4 |';
await test('a whole rest in one hand fills a bar of 3/4', async () => {
  const { asked } = await look([0, 1, 2].map(i => [i, 0, bars(PIANO, RESTING, RESTING, PIANO), true]), () => '');
  assert.deepEqual(asked, []);
});
await test('a whole rest of one singer fills a bar of 3/4', async () => {
  const { asked } = await look([0, 1, 2].map(i => [i, 0, bars(THREE, 'c5:4+r/2:1 d5:4 e5:4 |', THREE, THREE)]), () => '');
  assert.deepEqual(asked, []);
});
await test('those rests don’t use up the limit', async () => {
  const rows = [0, 1, 2].map(i => [i, 0, bars(PIANO, RESTING, RESTING, PIANO), true]);
  const { asked, changed } = await look([...rows, [3, 0, bars(PIANO, 'c5:4+c3L:2. d5:4 |', PIANO, PIANO), true]],
    () => bars(PIANO, PIANO, PIANO, PIANO), { ...plenty, staves: 1 });
  assert.deepEqual([asked, changed], [[3, 3], [3]]);
});

const lines = (count, bar) => Array.from({ length: count }, () => bars(bar, bar, bar, bar));
for (const [name, start] of [['printed', 'T3/4 '], ['missed by the reader', '']]) {
  await test(`a new time signature (${name}) doesn’t use up the limit`, async () => {
    const texts = [...lines(3, GOOD), bars(GOOD, SHORT, GOOD, GOOD), start + lines(1, THREE)[0]];
    const { asked, changed } = await look(texts.map((t, i) => [i, 0, t]), () => lines(1, GOOD)[0], { ...plenty, staves: 1 });
    assert.deepEqual([asked, changed], [[3, 3], [3]]);
  });
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const oneBad = [[0, 0, bars(GOOD, SHORT, GOOD)], [0, 1, bars(GOOD, GOOD, GOOD)]];
const slowly = async () => { await wait(60); return bars(GOOD, GOOD, GOOD); };
await test('no reading starts without time for both', async () => {
  const { asked } = await look(oneBad, slowly, { staves: 3, time: 100, perRead: 60 });
  assert.deepEqual(asked, []);
});
await test('a reading slower than expected is the last one', async () => {
  const { asked, changed } = await look(oneBad, slowly, { staves: 3, time: 100, perRead: 10 });
  assert.deepEqual([asked, changed], [[0], []]);
});
await test('never more staves than the limit', async () => {
  const rows = [0, 1, 2, 3, 4].flatMap(i => [[i, 0, bars(GOOD, SHORT, GOOD)], [i, 1, bars(GOOD, GOOD, GOOD)]]);
  const { changed } = await look(rows, () => bars(GOOD, GOOD, GOOD));
  assert.deepEqual(changed, [0, 2, 4]);
});
await test('a staff that fails stays, and the next is still repaired', async () => {
  const rows = [0, 1].flatMap(i => [[i, 0, bars(GOOD, SHORT, GOOD)], [i, 1, bars(GOOD, GOOD, GOOD)]]);
  const { changed } = await look(rows, (index, treatment) => {
    if (index === 0 && treatment === 'thick') throw new Error('the graphics chip stopped');
    return bars(GOOD, GOOD, GOOD);
  });
  assert.deepEqual(changed, [2]);
});
await test('an empty reading changes nothing', async () => assert.deepEqual((await look(oneBad, () => [])).changed, []));
await test('works without Array.with (Safari 15)', async () => {
  const original = Array.prototype.with;
  delete Array.prototype.with;
  try { assert.deepEqual((await repair(SHORT, GOOD)).changed, [0]); } finally {
    Object.defineProperty(Array.prototype, 'with', { value: original, writable: true, configurable: true });
  }
});

// The same inside parseStaffs, with real staff pictures and a stand-in for the models.
const opencv = createRequire(join(vendor, 'package.json'))('@techstark/opencv-js');
setCvLoader(() => new Promise(done => opencv.then(cv => done({ cv }))));
await loadCv();
const picture = { width: 1200, height: 900, channels: 1, data: new Uint8Array(1200 * 900).fill(255) };
const staffAt = top => {
  const ys = [0, 1, 2, 3, 4].map(line => top + line * 10);
  for (const y of ys) picture.data.fill(0, y * 1200 + 100, y * 1200 + 1100);
  return new Staff(Array.from({ length: 21 }, (_, i) => new StaffPoint(100 + i * 50, ys, 0)));
};
const systems = [100, 300, 500, 700].map(top => new MultiStaff([staffAt(top), staffAt(top + 80)], []));
/** Eight staves in four systems. The first and third systems have a short bar until they are read again. */
async function parse({ looksAgain, helpers = [], encodesHere = true, isSettled }) {
  let reads = 0;
  const staff2score = {
    helpers, encodesHere, ...(looksAgain !== undefined && { looksAgain }),
    async predict() {
      const place = ++reads;
      await wait(place <= 8 ? 80 : 1);
      return staff(place === 1 || place === 3 ? bars(GOOD, SHORT, GOOD, GOOD) : bars(GOOD, GOOD, GOOD, GOOD));
    }
  };
  const numbers = { read: async crops => crops.map(() => ({})) };
  const voices = await parseStaffs(systems, picture, { staff2score, numbers }, p => p, undefined, isSettled);
  const missing = 8 * 16 - voices.flat().filter(s => s.rhythm.startsWith('note')).length;
  return { again: reads - 8, missing };
}
await test('off unless asked for', async () => assert.deepEqual(await parse({}), { again: 0, missing: 2 }));
await test('off when set to off', async () => assert.deepEqual(await parse({ looksAgain: false }), { again: 0, missing: 2 }));
await test('on when asked for', async () => assert.deepEqual(await parse({ looksAgain: true }), { again: 4, missing: 0 }));
await test('not before the staves are grouped right', async () =>
  assert.deepEqual(await parse({ looksAgain: true, isSettled: () => false }), { again: 0, missing: 2 }));
await test('a slow computer reads one staff again', async () =>
  assert.deepEqual(await parse({ looksAgain: true, encodesHere: false }), { again: 2, missing: 1 }));
await test('helpers that stopped don’t make a computer fast', async () =>
  assert.deepEqual(await parse({ looksAgain: true, encodesHere: false, helpers: [{ failed: true }] }), { again: 2, missing: 1 }));
await test('the reader and the app leave it off', () => {
  const source = file => readFileSync(join(import.meta.dirname, '..', file), 'utf8');
  assert.match(source('tools/browser-scan/reader.js'), /onEvent, secondLook = false \}/);
  assert.match(readFileSync(join(scratch, 'src/reader.ts'), 'utf8'), /secondLook = false/);
  assert.match(readFileSync(join(scratch, 'src/worker.ts'), 'utf8'), /data\.secondLook === true/);
  assert.doesNotMatch(source('web/scan-local-client.js'), /secondLook/);
});
await test('shared stems are still joined afterwards', () =>
  assert.match(readFileSync(join(scratch, 'src/homr/processImage.ts'), 'utf8'), /readStaffs\(\);\n  \}\n  voices = voices\.map\(joinSharedStems\);/));

console.log(`scan-second-look-run-test: ${passed} passed${process.exitCode ? ', with failures above' : ', 0 failed'}`);
