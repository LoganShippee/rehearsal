// Non-lyric label filtering, collectRows single-word survival, and intra-song repeated-phrase lyric consensus
// (tools/browser-scan/lyric-place.js).
//   jsc -m tests/lyric-improve-test.mjs
import { collectRows, findStaffs, groupRows, harmonizeRepeatedLyrics, headsAt, matchRow, snapToHeads, staffY, withoutChords } from '../tools/browser-scan/lyric-place.js';

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) passed++;
  else { failed++; print(`FAIL [${label}]: ${detail}`); }
}

// 1. Non-lyric labels & publisher footers are dropped, while real sung lyrics (including "The voice I hear") survive.
const labelCases = [
  ['Treble II', ''],
  ['Voice I', ''],
  ['PP sempre sim', ''],
  ['ad Pedal', ''],
  ['a tempo', ''],
  ['ISBN FISCHER UPC', ''],
  ['All voices in unison', ''],
  ['The voice I hear', 'The voice I hear'],
  ['That voice, I know', 'That voice, I know'],
  ['In the dim light', 'In the dim light'],
  ["Al shlo- sha d' va- rim ha- o- lam ka- yam", "Al shlo- sha d' va- rim ha- o- lam ka- yam"],
  ['Am I a soldier of the cross', 'Am I a soldier of the cross']
];
for (const [line, want] of labelCases) {
  const got = withoutChords(line.split(' ').map(text => ({ text }))).map(h => h.text).join(' ');
  check(`filter "${line}"`, got === want, `got "${got}", wanted "${want}"`);
}

// 2. collectRows must keep English "I", "dim", accented single-char vowels ("É"), and elided syllables ("d'", "v'").
{
  const staff = { y: 400, x: 1000, height: 80, slope: 0, sung: true, notes: [{ x: 500 }], lower: [], hits: [], aboveHits: [], marks: [] };
  const sampleWords = [
    { text: 'I', raw: 'I', x: 500, y: 500, width: 8, height: 26, hyphen: false, confidence: 95 },
    { text: 'dim', raw: 'dim', x: 620, y: 500, width: 42, height: 26, hyphen: false, confidence: 95 },
    { text: "d'", raw: "d'", x: 740, y: 500, width: 9, height: 26, hyphen: false, confidence: 95 },
    { text: "v'", raw: "v'", x: 840, y: 500, width: 9, height: 26, hyphen: false, confidence: 95 },
    { text: 'É', raw: 'É', x: 940, y: 500, width: 9, height: 26, hyphen: true, confidence: 95 }
  ];
  collectRows(sampleWords, [], [staff], 2500, 3300);
  const kept = staff.hits.map(h => h.text).join(' ');
  check("collectRows keeps I, dim, d', v', É", kept === "I dim d' v' É", `got "${kept}"`);
}

// Minimal DOM shim for jsc to test harmonizeRepeatedLyrics without a browser.
function makeEl(tag, attrs = {}, text = '') {
  const el = {
    localName: tag,
    attrs: { ...attrs },
    children: [],
    textContent: text,
    getAttribute(k) { return this.attrs[k] ?? null; },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    append(...nodes) { this.children.push(...nodes); },
    appendChild(node) { this.children.push(node); return node; },
    insertBefore(node, ref) {
      const i = this.children.indexOf(ref);
      if (i >= 0) this.children.splice(i, 0, node);
      else this.children.push(node);
      return node;
    },
    get firstChild() { return this.children[0] || null; },
    querySelectorAll(sel) {
      const out = [];
      const walk = node => {
        for (const c of node.children) {
          if (sel === 'note > lyric' && node.localName === 'note' && c.localName === 'lyric') out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
  };
  return el;
}

function makeNote(text, syllabic = 'single', { verse = '1', voice = '1', staff = '1', uncertain = false, placement = null } = {}) {
  const note = makeEl('note');
  note.append(makeEl('pitch'), makeEl('voice', {}, voice), makeEl('staff', {}, staff));
  if (text !== null) {
    const attrs = { number: verse };
    if (placement) attrs.placement = placement;
    if (uncertain) attrs['data-uncertain'] = '1';
    const lyr = makeEl('lyric', attrs);
    lyr.append(makeEl('syllabic', {}, syllabic), makeEl('text', {}, text));
    note.append(lyr);
  }
  return note;
}

function makeRest(voice = '1', staff = '1') {
  const note = makeEl('note');
  note.append(makeEl('rest'), makeEl('voice', {}, voice), makeEl('staff', {}, staff));
  return note;
}

function makePhraseMeasure(items, opts = {}) {
  const m = makeEl('measure');
  for (const it of items) {
    if (it === null) m.append(makeNote(null, 'single', opts));
    else m.append(makeNote(it[0], it[1], { ...opts, ...(it[2] || {}) }));
  }
  m.append(makeRest(opts.voice || '1', opts.staff || '1'));
  return m;
}

// 3. Repeated-phrase consensus: fixes uncertain outlier ("AI" -> "Al"), fills missing hole (null -> "ka"),
//    propagates dropped hyphen ("shlo" single -> "shlo" begin), and updates middle/end syllabic tags.
{
  const doc = { createElement: tag => makeEl(tag), documentElement: makeEl('score-partwise') };
  const p1 = makeEl('part', { id: 'P1' });
  p1.append(
    makePhraseMeasure([['Al', 'single'], ['shlo', 'begin'], ['sha', 'end'], ['ha', 'begin'], ['o', 'middle'], ['lam', 'end'], ['ka', 'begin'], ['yam', 'end']], { placement: 'above' }),
    makePhraseMeasure([['Al', 'single'], ['shlo', 'begin'], ['sha', 'end'], ['ha', 'begin'], ['o', 'middle'], ['lam', 'end'], ['ka', 'begin'], ['yam', 'end']], { placement: 'above' }),
    makePhraseMeasure([['AI', 'single'], ['shlo', 'single'], ['sha', 'single'], ['ha', 'single'], ['o', 'begin'], ['lam', 'end'], null, ['yam', 'single']], { placement: 'above', uncertain: true })
  );
  // Keep reliable variants even when two other occurrences agree.
  p1.append(
    makePhraseMeasure([['In', 'single'], ['the', 'single'], ['si', 'begin'], ['lent', 'end'], ['night', 'single']]),
    makePhraseMeasure([['In', 'single'], ['the', 'single'], ['si', 'begin'], ['lent', 'end'], ['night', 'single']]),
    makePhraseMeasure([['In', 'single'], ['the', 'single'], ['si', 'single'], ['lent', 'single'], ['light', 'single']])
  );
  doc.documentElement.append(p1);

  const fixes = harmonizeRepeatedLyrics(doc);
  const readM = idx => p1.children[idx].children
    .filter(n => n.children.some(c => c.localName === 'pitch'))
    .map(n => {
      const l = n.children.find(c => c.localName === 'lyric');
      const t = l?.children.find(c => c.localName === 'text')?.textContent || '';
      const s = l?.children.find(c => c.localName === 'syllabic')?.textContent || '';
      return `${t}[${s}]`;
    });
  const m3 = readM(2);
  check('harmonize applied fixes', fixes >= 4, `fixes=${fixes}`);
  check('lone outlier AI -> Al', m3[0] === 'Al[single]', `got ${m3[0]}`);
  check('hyphen restored on shlo', m3[1] === 'shlo[begin]', `got ${m3[1]}`);
  check('syllabic updated begin -> middle on o', m3[4] === 'o[middle]', `got ${m3[4]}`);
  check('missing syllable filled ka', m3[6] === 'ka[begin]', `got ${m3[6]}`);
  const filledLyr = p1.children[2].children.filter(n => n.children.some(c => c.localName === 'pitch'))[6].children.find(c => c.localName === 'lyric');
  check('filled syllable preserves placement="above"', filledLyr?.getAttribute('placement') === 'above', `got ${filledLyr?.getAttribute('placement')}`);
  check('yam updated to end', m3[7] === 'yam[end]', `got ${m3[7]}`);
  check('reliable night preserved', readM(3)[4] === 'night[single]', `got ${readM(3)[4]}`);
  check('reliable variation preserves text and hyphenation', readM(5)[4] === 'light[single]' &&
    readM(5)[2] === 'si[single]' && readM(5)[3] === 'lent[single]', `got ${readM(5)}`);
}

// 4. Note-guided glued-word splitting (2-note, 3-note, elided apostrophe, same-page vocab, and negative melisma guards).
{
  const makeHit = (text, charXs, { hyphen = false, height = 30, tolerance = 68, inkGaps = undefined } = {}) => {
    const x0 = charXs[0] - 8, x1 = charXs.at(-1) + 8;
    return { text, x: (x0 + x1) / 2, width: x1 - x0, height, tolerance, hyphen, uncertain: false, charXs, inkGaps };
  };
  const notesAt = (...xs) => xs.map((x, i) => ({ note: { id: `n${i}` }, x }));

  // 4a. 2-note CTC-gap glued words: "moonhome", "Bringme", "themoon"
  const mh = matchRow([makeHit('moonhome', [460, 476, 492, 508, 550, 566, 582, 598])], notesAt(484, 574));
  check('splits 2-note moonhome via CTC gap', mh.map(m => m.text).join('|') === 'moon|home', `got ${mh.map(m => m.text).join('|')}`);

  const bm = matchRow([makeHit('Bringme', [460, 474, 488, 502, 516, 556, 570])], notesAt(488, 563));
  check('splits 2-note Bringme via CTC gap', bm.map(m => m.text).join('|') === 'Bring|me', `got ${bm.map(m => m.text).join('|')}`);

  const tm = matchRow([makeHit('themoon', [460, 475, 490, 530, 545, 560, 575])], notesAt(475, 552));
  check('splits 2-note themoon via CTC gap', tm.map(m => m.text).join('|') === 'the|moon', `got ${tm.map(m => m.text).join('|')}`);

  // 4b. 3-note iterative CTC-gap glued word: "youaregone,"
  const yag = matchRow(
    [makeHit('youaregone,', [1658, 1676, 1699, 1740, 1757, 1774, 1809, 1832, 1855, 1873, 1890])],
    notesAt(1676, 1731, 1818)
  );
  check('splits 3-note youaregone, iteratively', yag.map(m => m.text).join('|') === 'you|are|gone,', `got ${yag.map(m => m.text).join('|')}`);

  // 4c. Zero-space 3-note & 2-note glued words via same-page standalone vocabulary (no CTC gap spike)
  const vocab = new Set(['the', 'moon', 'home', 'ver', 'raindrops']);
  const tmhUniform = Array.from({ length: 11 }, (_, i) => 400 + i * 18); // uniform 18px spacing
  const tmh = matchRow([makeHit('themoonhome', tmhUniform)], notesAt(418, 481, 553), vocab);
  check('splits 3-note zero-space themoonhome via page vocab', tmh.map(m => m.text).join('|') === 'the|moon|home', `got ${tmh.map(m => m.text).join('|')}`);

  const vrUniform = Array.from({ length: 12 }, (_, i) => 600 + i * 16);
  const vr = matchRow([makeHit('verraindrops', vrUniform)], notesAt(616, 712), vocab);
  check('splits 2-note zero-space verraindrops via page vocab', vr.map(m => m.text).join('|') === 'ver|raindrops', `got ${vr.map(m => m.text).join('|')}`);

  // 4d. Elided apostrophe syllable "d'va" (hyphen carried onto second piece only)
  const dva = matchRow([makeHit("d'va", [1370, 1384, 1412, 1428], { hyphen: true })], notesAt(1378, 1420));
  check("splits elided d'va preserving hyphen on va",
    dva.map(m => `${m.text}:${m.hyphen}`).join('|') === "d':false|va:true",
    `got ${dva.map(m => `${m.text}:${m.hyphen}`).join('|')}`);

  // 4e. Negative guards: single long word under 1 note, 2-note melisma with no visual gap, and claimed neighbor note
  const singleLong = matchRow([makeHit('generously', Array.from({ length: 10 }, (_, i) => 500 + i * 14))], notesAt(563));
  check('never splits single long word under 1 note', singleLong.map(m => m.text).join('|') === 'generously', `got ${singleLong.map(m => m.text).join('|')}`);

  const melisma = matchRow(
    [makeHit('floods', [1645, 1658, 1668, 1684, 1704, 1716], { inkGaps: [1, 1, 1, 1, 1] })],
    notesAt(1643, 1715)
  );
  check('never false-splits melisma with tight inkGaps', melisma.map(m => m.text).join('|') === 'floods', `got ${melisma.map(m => m.text).join('|')}`);

  const claimed = matchRow(
    [
      makeHit('takes', [734, 748, 762, 784, 796], { inkGaps: [1, 1, 1, 1] }),
      { text: 'a', x: 804, width: 18, height: 28, tolerance: 45, hyphen: false, uncertain: false }
    ],
    notesAt(748, 804)
  );
  check('never steals note already claimed by adjacent word', claimed.map(m => m.text).join('|') === 'takes|a', `got ${claimed.map(m => m.text).join('|')}`);
}

// 5. Curved-page row stitching (groupRows) & piecewise curved staffY, plus faint-scan findStaffs.
{
  // Non-overlapping curved continuation (drifts from at=90 to at=145 across x) stitches into 1 row,
  // while horizontally overlapping Verse 2 (at=160..165) stays a separate row.
  const curvedHits = [
    { at: 90, x: 200, text: 'seal', height: 30 },
    { at: 96, x: 400, text: 'upon', height: 30 },
    { at: 120, x: 750, text: 'your', height: 30 },
    { at: 145, x: 1100, text: 'arm,', height: 30 }
  ];
  const stitched = groupRows(curvedHits, { height: 70, textHeight: 30 }, 1);
  check('curved non-overlapping hits stitch into 1 row',
    stitched.length === 1 && stitched[0].length === 4,
    `rows=${stitched.length}, lens=${stitched.map(r => r.length).join(',')}`);

  const twoVerses = [
    { at: 90, x: 200, text: 'Praise', height: 30 },
    { at: 90, x: 500, text: 'God', height: 30 },
    { at: 150, x: 200, text: 'Bless', height: 30 },
    { at: 150, x: 500, text: 'His', height: 30 }
  ];
  const stacked = groupRows(twoVerses, { height: 70, textHeight: 30 }, 1);
  check('overlapping stacked verses stay separate', stacked.length === 2, `rows=${stacked.length}`);

  // Piecewise staffY tracks a bowed staff accurately across left, middle, and right.
  const bowed = { y: 318, x: 960, height: 70, slope: -0.02, points: [{ x: 200, y: 350 }, { x: 960, y: 318 }, { x: 1700, y: 430 }] };
  check('curved staffY interpolates midpoint accurately', Math.abs(staffY(bowed, 1330) - 374) < 1, `got ${staffY(bowed, 1330)}`);

  // Faint-scan findStaffs detects gray (luminance ~205) 5-line staves on white (250) background.
  const W = 1200, H = 600;
  const data = new Uint8ClampedArray(W * H * 4).fill(250);
  const drawStaff = cy => {
    for (let l = -2; l <= 2; l++) {
      const y = cy + l * 10;
      for (let x = 80; x < W - 80; x++) {
        const idx = (y * W + x) * 4;
        data[idx] = data[idx + 1] = data[idx + 2] = 205;
      }
    }
  };
  drawStaff(180);
  drawStaff(400);
  const detected = findStaffs({ data, width: W, height: H });
  check('findStaffs detects faint gray staves',
    detected.length === 2 && Math.abs(detected[0].y - 180) <= 1 && Math.abs(detected[1].y - 400) <= 1,
    `found=${detected.length} ys=${detected.map(s => s.y).join(',')}`);
}

// 6. snapToHeads + headsAt: snaps left-biased HOMR imgpos onto printed filled noteheads and propagates to
//    simultaneous hollow notes on the same onset so words do not shift +1 note to the right.
{
  const W = 800, H = 240;
  const data = new Uint8ClampedArray(W * H * 4).fill(255);
  const staff = { y: 120, x: 400, height: 80, slope: 0 }; // space = 20px, half-step = 10px
  const drawHead = (cx, step) => {
    const cy = Math.round(staff.y - step * 10);
    for (let y = cy - 8; y <= cy + 8; y++) {
      for (let x = cx - 12; x <= cx + 12; x++) {
        const idx = (y * W + x) * 4;
        data[idx] = data[idx + 1] = data[idx + 2] = 20;
      }
    }
  };
  // Draw three filled noteheads on steps -1, 0, -2 at true printed xs 240, 320, 410 (and a thin vertical stem at 252).
  drawHead(240, -1);
  drawHead(320, 0);
  drawHead(410, -2);
  for (let y = 50; y <= 140; y++) { const idx = (y * W + 252) * 4; data[idx] = data[idx + 1] = data[idx + 2] = 20; }

  const pixels = { data, width: W, height: H };
  const foundAt0 = headsAt(pixels, staff, 0, 150, 500);
  check('headsAt finds filled head center and ignores thin stems',
    foundAt0.length === 1 && Math.abs(foundAt0[0] - 320) <= 1,
    `got ${foundAt0.join(',')}`);

  // Simulate HOMR imgpos shifted ~45px to the left of each notehead, plus a hollow half note on onset 2.000
  // sharing a beat with the filled quarter note at x=410.
  const n0 = { id: 'n0' }, n1 = { id: 'n1' }, n2Hollow = { id: 'n2h' }, n2Filled = { id: 'n2f' };
  const barItems = [
    { note: n0, x: 195, voice: '1' },
    { note: n1, x: 275, voice: '1' },
    { note: n2Hollow, x: 350, voice: '1' },
    { note: n2Filled, x: 365, voice: '2' }
  ];
  const bars = new Map([[0, barItems]]);
  const heads = new Map([[0, [
    { note: n0, x: 195, voice: '1', step: -1, onset: '0.000', filled: true },
    { note: n1, x: 275, voice: '1', step: 0, onset: '1.000', filled: true },
    { note: n2Hollow, x: 350, voice: '1', step: 2, onset: '2.000', filled: false },
    { note: n2Filled, x: 365, voice: '2', step: -2, onset: '2.000', filled: true }
  ]]]);
  snapToHeads(bars, heads, staff, pixels);
  check('snapToHeads moves filled notes from left-biased imgpos onto printed heads',
    Math.abs(barItems[0].x - 240) <= 1 && Math.abs(barItems[1].x - 320) <= 1 && Math.abs(barItems[3].x - 410) <= 1,
    `xs=${barItems.map(i => i.x).join(',')}`);
  check('snapToHeads propagates onset x to simultaneous hollow half note',
    Math.abs(barItems[2].x - 410) <= 1,
    `hollow x=${barItems[2].x}`);

  // Verify words centered under the printed noteheads now match their true notes (0 rightward shift).
  const rowWords = [
    { text: 'Lead', x: 240, width: 48, height: 28, tolerance: 55, hyphen: false, uncertain: false },
    { text: 'Thou', x: 320, width: 52, height: 28, tolerance: 55, hyphen: false, uncertain: false },
    { text: 'me', x: 410, width: 32, height: 28, tolerance: 50, hyphen: false, uncertain: false }
  ];
  const matched = matchRow(rowWords, barItems.slice(0, 3));
  check('words match true notes after snapToHeads without +1 rightward shift',
    matched.length === 3 && matched[0].note === n0 && matched[1].note === n1 && matched[2].note === n2Hollow,
    `matched=${matched.map(m => `${m.text}->${m.note.id}`).join(',')}`);
}

print(`lyric-improve-test: ${passed} passed, ${failed} failed`);
if (failed) quit(1);
