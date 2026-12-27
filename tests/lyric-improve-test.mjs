// Non-lyric label filtering, collectRows single-word survival, and intra-song repeated-phrase lyric consensus,
// syllables held over several notes (tools/browser-scan/lyric-place.js),
// and words printed between two staves that are the lower one's.
//   jsc -m tests/lyric-improve-test.mjs
import { attachLyrics, collectRows, extenderEnd, findStaffs, groupRows, harmonizeRepeatedLyrics, headsAt, leadingNotes, matchRow, pageStaffs, snapToHeads, staffY, VerseNumbers, withoutChords } from '../tools/browser-scan/lyric-place.js';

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

// 7. A syllable held over several notes. Positions are those of real printed hymns (Amazing Grace, A Mighty Fortress).
{
  const pitched = (step, marks = [], { voice = '1', staff = '1', chord = false, beats = 1 } = {}) => {
    const note = makeEl('note'), pitch = makeEl('pitch');
    if (chord) note.append(makeEl('chord'));
    pitch.append(makeEl('step', {}, step), makeEl('octave', {}, '4'));
    note.append(pitch, makeEl('duration', {}, String(beats)), makeEl('voice', {}, voice), makeEl('staff', {}, staff));
    note.querySelectorAll = sel => marks.filter(mark => sel.includes(mark.name))
      .map(({ type }) => makeEl('mark', { type }));
    return note;
  };
  const slur = type => ({ name: 'slur', type }), tie = type => ({ name: 'tie', type });
  const docOf = (...measures) => {
    const doc = { createElement: tag => makeEl(tag), documentElement: makeEl('score-partwise') };
    const part = makeEl('part', { id: 'P1' });
    part.append(...measures.map(notes => { const m = makeEl('measure'); m.append(...notes); return m; }));
    doc.documentElement.append(part);
    return doc;
  };
  const line = (xs, marks) => {
    const notes = xs.map((x, i) => ({ note: pitched('C', marks[i]), x, voice: '1' }));
    return { notes, leads: leadingNotes(docOf(notes.map(n => n.note))) };
  };
  const word = (text, left, right, more = {}) => ({
    text, x: (left + right) / 2, width: right - left, height: 40, tolerance: Math.min(82, (right - left) * 0.32 + 38),
    hyphen: false, uncertain: false, ...more
  });
  const placed = (row, { notes, leads }) => matchRow(row, notes, null, leads).map(m => `${m.text}@${m.x}`).join(' ');

  // "sing God's praise": the word starts under the first slurred note, with its middle nearer the second.
  const gods = [word('sing', 1011, 1083), word('God’s', 1201, 1298), word('praise', 1337, 1446)];
  const slurred = line([1022, 1212, 1279, 1365], [[], [slur('start')], [slur('stop')], []]);
  check('slurred syllable starts on the first note', placed(gods, slurred) === 'sing@1022 God’s@1212 praise@1365', placed(gods, slurred));
  const plain = line([1022, 1212, 1279, 1365], [[], [], [], []]);
  check('without a slur the nearest note still wins', placed(gods, plain) === 'sing@1022 God’s@1279 praise@1365', placed(gods, plain));

  // The same two slurred notes with a syllable each, as in another verse: both keep their note.
  const both = [word('sing', 1011, 1083), word('of', 1196, 1230), word('his', 1258, 1302), word('praise', 1337, 1446)];
  check('slur over two syllables keeps both', placed(both, slurred) === 'sing@1022 of@1212 his@1279 praise@1365', placed(both, slurred));
  // Only the second syllable was read: it must not slide back onto the first note.
  const missed = [word('sing', 1011, 1083), word('his', 1258, 1302), word('praise', 1337, 1446)];
  check('unread first syllable leaves the second in place', placed(missed, slurred) === 'sing@1022 his@1279 praise@1365', placed(missed, slurred));
  // Each slurred note has its own syllable, and the second one is printed a little late (a choir study): it must not
  // be pushed past the slur onto the next note.
  const pushed = line([1735, 1831, 1976, 2121, 2182], [[slur('start')], [], [], [slur('stop')], []]);
  const late = [word('let', 1710, 1760), word('the', 1946, 2008), word('win', 2108, 2180)];
  check('slurred syllable is not pushed past the slur', placed(late, pushed) === 'let@1735 the@1976 win@2121', placed(late, pushed));
  // A phrase mark over a whole syllabic line changes nothing.
  const phrase = line([300, 400, 500, 600], [[slur('start')], [], [], [slur('stop')]]);
  const four = [word('now', 270, 330), word('thank', 355, 445), word('we', 480, 522), word('all', 578, 624)];
  check('phrase mark over a syllabic line suppresses nothing', placed(four, phrase) === 'now@300 thank@400 we@500 all@600', placed(four, phrase));

  // What a slur says, and when it says nothing.
  const leadsOf = (doc, ...notes) => { const leads = leadingNotes(doc); return notes.map(note => leads.has(note) ? 'lead' : '-').join(' '); };
  const a = pitched('C', [slur('start')]), b = pitched('D'), c = pitched('E', [slur('stop')]);
  const across = docOf([a, b], [c]);
  check('slur across a barline', leadsOf(across, a, b, c) === 'lead - -', leadsOf(across, a, b, c));
  const d = pitched('C', [slur('start')]), e = pitched('E', [slur('stop')]);
  check('slur over a rest is ignored', leadsOf(docOf([d, makeRest(), e]), d, e) === '- -', 'got a lead');
  const f = pitched('C', [slur('start')]), g = pitched('D');
  check('slur that never ends is ignored', leadsOf(docOf([f, g]), f, g) === '- -', 'got a lead');
  const h = pitched('C', [slur('start')]), low = pitched('A', [slur('stop')], { voice: '2' });
  check('the other voice cannot end the slur', leadsOf(docOf([h, low]), h, low) === '- -', 'wrong voice');
  const j = pitched('C'), top = pitched('E', [slur('start')], { chord: true }), k = pitched('D', [slur('stop')]);
  check('slur on a chord’s upper note counts for the chord', leadsOf(docOf([j, top, k]), j, top, k) === 'lead - -', leadsOf(docOf([j, top, k]), j, top, k));
  const l = pitched('C', [slur('start')]), m = pitched('D', [slur('stop'), slur('start')]), n = pitched('E', [slur('stop')]);
  check('one slur ends where the next starts', leadsOf(docOf([l, m, n]), l, m, n) === 'lead lead -', leadsOf(docOf([l, m, n]), l, m, n));
  const held = pitched('C', [tie('start')]);
  check('tie start leads', leadsOf(docOf([held, pitched('C', [tie('stop')])]), held) === 'lead', 'missed');

  // The printed line after a held word, on a slightly tilted scan, and things that only look like one.
  const W = 900, H = 200;
  const page = draw => {
    const data = new Uint8ClampedArray(W * H * 4).fill(255);
    draw((x0, x1, y0, y1 = y0, tilt = 0) => {
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
        const at = ((y + Math.round((x - x0) * tilt)) * W + x) * 4;
        data[at] = data[at + 1] = data[at + 2] = 60;
      }
    });
    return { data, width: W, height: H };
  };
  const earth = { ...word('earth', 100, 200), y: 100 };
  const near = (got, want) => got !== null && Math.abs(got - want) <= 2;
  check('extender found', near(extenderEnd(page(ink => ink(204, 520, 114, 115)), earth), 520), 'missed');
  check('tilted extender found', near(extenderEnd(page(ink => ink(204, 520, 112, 113, 0.02)), earth), 520), 'missed');
  check('staff line under the word is no extender', extenderEnd(page(ink => ink(20, 880, 118, 119)), earth) === null, 'false line');
  check('hyphen is no extender', extenderEnd(page(ink => ink(215, 232, 102, 104)), earth) === null, 'false line');
  const arc = page(ink => { for (let x = 204; x <= 420; x++) { const y = Math.round(110 + 22 * Math.sin((x - 204) / 216 * Math.PI)); ink(x, x, y, y + 1); } });
  check('slur beside the word is no extender', extenderEnd(arc, earth) === null, `got ${extenderEnd(arc, earth)}`);
  check('thick beam is no extender', extenderEnd(page(ink => ink(204, 520, 104, 122)), earth) === null, 'false line');

  const page2 = page(ink => ink(204, 520, 114, 115));
  const sang = { y: 20, x: 450, height: 40, slope: 0, notes: [{ x: 110 }], lower: [], hits: [], aboveHits: [], marks: [], pixels: page2 };
  collectRows([{ ...earth, y: 100, height: 20, hyphen: false, confidence: 95 }], [], [sang], W, 1200);
  check('collectRows notes where the line ends', near(sang.hits[0]?.extendTo ?? null, 520), `got ${sang.hits[0]?.extendTo}`);

  // A line after "can" holds it over the moving notes, for its own verse only.
  const moving = line([300, 360, 420, 480], [[], [], [], []]);
  const can = more => [word('I', 200, 212), word('can', 296, 364, more), word('go', 462, 500)];
  check('extender holds the word on its first note', placed(can({ extendTo: 430 }), moving) === 'can@300 go@480', placed(can({ extendTo: 430 }), moving));
  check('a verse without the line is unaffected', placed(can(), moving) === placed(can({ extendTo: null }), moving) &&
    placed([word('can', 278, 322), word('you', 338, 382), word('all', 398, 442), word('go', 462, 500)], moving) === 'can@300 you@360 all@420 go@480', placed(can(), moving));

  // The note before the held word is free (the tail of an earlier run), near the word's left edge. The word's middle is
  // nearest its own note, however far off centre, and must stay there.
  const staysCentred = (label, held, next, before, tail = []) => {
    const wrong = [];
    for (let own = 374; own - 400 < Math.min(42, 400 - before); own += 2) {
      const notes = line([200, before, own, ...tail, 700], [[], [], [], [], []]);
      const got = matchRow([word('la', 185, 215), held, next], notes.notes, null, notes.leads).find(m => m.text === held.text)?.x;
      if (got !== own) wrong.push(`${own}->${got}`);
    }
    check(label, !wrong.length, wrong.join(' '));
  };
  const goOn = word('go', 680, 720), ing = word('ening', 670, 730);
  for (const before of [330, 345, 360]) {
    staysCentred(`line after a centred word, free note at ${before}`, word('strength', 330, 470, { extendTo: 620 }), goOn, before);
    staysCentred(`wide hyphen gap after a centred word, free note at ${before}`, word('strength-', 330, 470, { hyphen: true }), ing, before);
    staysCentred(`centred word held over a later note, free note at ${before}`, word('strength-', 330, 470, { hyphen: true }), ing, before, [540]);
  }
  staysCentred('short centred word, free note at 365', word('glo-', 360, 440, { hyphen: true }), ing, 365);
  staysCentred('short centred word held over a later note, free note at 365', word('glo-', 360, 440, { hyphen: true }), ing, 365, [540]);
  // A tie starts on that free note, but the centred note is not part of it.
  const beforeTie = line([200, 345, 404, 700], [[], [tie('start')], [], []]);
  const afterTie = [word('la', 185, 215), word('strength', 330, 470), goOn];
  check('a tie on the note before does not pull a centred word back', placed(afterTie, beforeTie) === 'la@200 strength@404 go@700', placed(afterTie, beforeTie));

  // One voice holds a tied note while the other moves under it (A Beautiful Life): there the word is the tied note's.
  const long = pitched('C', [tie('start')], { beats: 2 }), over = pitched('C', [tie('stop')]);
  const back = makeEl('backup');
  back.append(makeEl('duration', {}, '3'));
  const under = [0, 1, 2].map(() => pitched('E', [], { voice: '2' })), later = pitched('E', [], { voice: '2' });
  const twoVoices = leadingNotes(docOf([long, over, back, ...under], [later]));
  check('a tie covers the other voice only while it lasts', under.map(n => twoVoices.get(long)?.has(n)).join() === 'false,true,true' &&
    !twoVoices.get(long).has(later), 'wrong notes');
  const hand = matchRow([word('hand.', 2137, 2235, { extendTo: 2354 })],
    [long, under[1], under[2]].map((note, i) => ({ note, x: [2148, 2196, 2243][i] })), null, twoVoices).map(m => m.x).join();
  check('word on a tied note over a moving voice', hand === '2148', hand);

  // Both a tie and a printed line say so here, even with the word centred on the moving note ("speak.").
  const speak = matchRow([word('speak.', 2142, 2250, { extendTo: 2354 })],
    [long, under[1], under[2]].map((note, i) => ({ note, x: [2148, 2197, 2243][i] })), null, twoVoices).map(m => m.x).join();
  check('centred word under a tie and a line', speak === '2148', speak);

  // The line after a glued word belongs to its last piece only.
  const glued = {
    ...word('moonhome', 452, 606, { extendTo: 760 }), height: 30, tolerance: 68, charXs: [460, 476, 492, 508, 550, 566, 582, 598]
  };
  const pieces = matchRow([glued], line([484, 574, 700], [[], [], []]).notes);
  check('glued word before a line still splits', pieces.map(m => `${m.text}@${m.x}`).join(' ') === 'moon@484 home@574', pieces.map(m => `${m.text}@${m.x}`).join(' '));

  // "sing O____": the line is O's, not sing's.
  const singer = { ...sang, notes: [{ x: 110 }, { x: 214 }], hits: [] };
  singer.pixels = page(ink => ink(232, 520, 114, 115));
  collectRows([['sing', 100, 200], ['O', 206, 226]].map(([text, left, right]) =>
    ({ ...word(text, left, right), y: 100, confidence: 95 })), [], [singer], W, 2000);
  const ends = singer.hits.map(h => `${h.text}:${h.extendTo}`).join(' ');
  check('a line belongs to the word it follows', ends === 'sing:null O:520', ends);
  const touching = extenderEnd(page(ink => ink(204, 520, 114, 115)), earth, 423);
  check('a line stops where the next word starts', touching === 423, `got ${touching}`);

  // Through attachLyrics: verse 1 holds one syllable while verse 2 sings two.
  const notes = [pitched('C', [slur('start')]), pitched('D', [slur('stop')]), pitched('E', [tie('start')]), pitched('F')];
  const doc = docOf(notes);
  const row = (at, ...words) => words.map(w => ({ ...w, at }));
  const staff = {
    y: 100, x: 500, height: 80, slope: 0, textHeight: 40, sung: true, lower: [], aboveHits: [], marks: [],
    notes: [212, 279, 400, 600].map((x, i) => ({ note: notes[i], x, voice: '1' })),
    hits: [...row(80, word('God’s', 201, 298), word('own', 370, 430), word('love', 570, 640)),
      ...row(130, word('of', 196, 230), word('his', 258, 302), word('good', 365, 440), word('name', 565, 645))]
  };
  attachLyrics(doc, [staff], 2500, new VerseNumbers());
  const sung = verse => notes.map(note => note.children.find(c => c.localName === 'lyric' && c.getAttribute('number') === verse)
    ?.children.find(c => c.localName === 'text').textContent || '-').join(' ');
  check('verse 1 holds the slur', sung('1') === 'God’s - own love', sung('1'));
  check('verse 2 sings both slurred notes', sung('2') === 'of his good name', sung('2'));

  // An unslurred run after "Glo-": only the wide gap before the next syllable shows that it is held.
  const run = line([300, 350, 400, 700], [[], [], [], []]);
  const glory = [word('Glo-', 290, 372, { hyphen: true }), word('ri', 685, 715)];
  check('wide hyphen gap holds the syllable', placed(glory, run) === 'Glo-@300 ri@700', placed(glory, run));
  const lined = [word('Glo', 290, 372, { extendTo: 640 }), word('ri', 685, 715)];
  check('printed line holds the syllable over a run', placed(lined, run) === 'Glo@300 ri@700', placed(lined, run));
  // Notes far enough apart for a syllable each are no run, so the word is the nearest note's.
  const apart = line([300, 350, 480, 700], [[], [], [], []]);
  check('no run, no pull', placed(glory, apart) === 'Glo-@350 ri@700', placed(glory, apart));

  // A tied-over note never takes a word, however close the word is; the slurred note beside it still can.
  const printed = (step, x, marks) => {
    const note = pitched(step, marks);
    note.childNodes = [{ nodeType: 8, data: `imgpos: ${x},100` }];
    return note;
  };
  const tied = [printed('C', 300, [tie('start')]), printed('C', 400, [tie('stop'), slur('start')]), printed('D', 500, [slur('stop')])];
  const tiedDoc = docOf(tied);
  const bar = tiedDoc.documentElement.children[0].children[0];
  bar.querySelectorAll = () => tied;
  const [tiedStaff] = pageStaffs(tiedDoc, [{ measure: 0, top: 0.4, bottom: 0.6 }], [], 1000, 400);
  check('tied-over note is not offered to words', tiedStaff.notes.map(n => n.x).join() === '300,500', tiedStaff.notes.map(n => n.x).join());
  const stays = matchRow([word('can', 278, 322), word('you', 380, 420), word('go', 480, 520)], tiedStaff.notes, null, leadingNotes(tiedDoc));
  check('no word lands on the tied-over note', stays.every(m => m.note !== tied[1]), stays.map(m => m.x).join());
}

// 8. Words printed between two staves that are the lower staff's. Positions are those of real printed hymns.
{
  const page = (words, up, low, { gap = 315, at = 178, sung = true, system = 0, verses = [], under = [], underHeight = 42 } = {}) => {
    const measure = makeEl('measure');
    const notesAt = xs => xs.map(at => {
      const { x, slur } = typeof at === 'number' ? { x: at } : at, note = makeNote(null);
      note.append(makeEl('duration', {}, '1'));
      note.querySelectorAll = sel => slur && sel.includes('slur') ? [makeEl('slur', { type: slur })] : [];
      return { note, x, voice: '1' };
    });
    const staff = (y, xs, more) => ({
      y, x: 1250, height: 74, slope: 0, textHeight: 42, sung: true, system: 0, lower: [], hits: [], aboveHits: [], marks: [], notes: notesAt(xs), ...more
    });
    const top = staff(1000, up), bottom = staff(1000 + gap, low[0], { lower: notesAt(low[1] || []), sung, system });
    const hitsAt = at => ([text, x, width]) => ({
      text: text.replace('-', ''), hyphen: text.endsWith('-'), x, width, height: 42, at, tolerance: Math.min(82, width * 0.32 + 38), uncertain: false
    });
    top.hits = [...verses.flatMap((verse, i) => verse.map(hitsAt(at - 47 * (verses.length - i)))), ...words.map(hitsAt(at))];
    bottom.hits = under.map(hitsAt(120)).map(hit => ({ ...hit, height: underHeight }));
    const doc = { createElement: tag => makeEl(tag), documentElement: makeEl('score-partwise') };
    const part = makeEl('part');
    measure.append(...top.notes.map(({ note }) => note));
    part.append(measure);
    doc.documentElement.append(part);
    attachLyrics(doc, [top, bottom], 2550, new VerseNumbers());
    const textOf = notes => notes.flatMap(({ note }) => note.children.filter(c => c.localName === 'lyric')
      .map(lyric => (verses.length ? lyric.getAttribute('number') + ':' : '') + lyric.children.find(c => c.localName === 'text').textContent)).join(' ');
    return { top: textOf(top.notes), low: textOf(bottom.notes), under: textOf(bottom.lower) };
  };
  const show = got => JSON.stringify(got);

  // Make Me Clean: the men answer while the sopranos rest.
  const clean = [['Make', 606, 79], ['me', 684, 39], ['clean,', 766, 82], ['make', 1172, 80], ['me', 1252, 40], ['clean,', 1334, 82]];
  const sopranos = [302, 396, 482, 866, 960, 1062, 1435, 1542, 1646, 1751, 1827, 1902, 2007, 2083, 2172];
  const men = [604, 680, 762, 1169, 1249, 1330, 1435, 1542, 1646, 1751, 1827, 1901, 2007, 2083, 2183];
  const answer = page(clean, sopranos, [men]);
  check('answer goes to the men', answer.low === 'Make me clean, make me clean,' && !answer.top, show(answer));

  // A Beautiful Life: the basses have the tune under offbeat chords in the other voices.
  const chords = [602, 660, 718, 775, 1133, 1190, 1248, 1306, 1667, 1725, 1783, 1840, 2168, 2227, 2285, 2341];
  const evening = [['Life’s', 281, 93], ['eve-', 376, 60], ['ning', 466, 80], ['sun', 565, 64], ['is', 834, 29], ['sink-', 904, 74],
    ['ing', 991, 55], ['low,', 1100, 74], ['A', 1364, 26], ['few', 1428, 65], ['more', 1526, 94], ['days,', 1643, 90],
    ['and', 1899, 66], ['I', 1957, 13], ['must', 2027, 89], ['go', 2120, 42]];
  const tune = [552, 832, 903, 989, 1062, 1363, 1426, 1524, 1614, 1898, 1955, 2025, 2108];
  const bass = page(evening, chords, [[279, 375, 466, ...chords], tune], { gap: 268, at: 119 });
  check('bass tune goes to the basses', bass.under === 'sun is sink ing low, A few more days, and I must go' && !bass.top, show(bass));

  // Endearing Lord: the last verse, whose words happen to stand a little nearer the men's notes. It is everyone's.
  const verse = [['Let', 343, 56], ['men', 523, 78], ['and', 628, 66], ['an-', 746, 43], ['gel', 891, 52], ['voic-', 1065, 73],
    ['es', 1170, 38], ['blend,', 1293, 109], ['Thy', 1434, 68], ['roy-', 1607, 60], ['al', 1714, 31], ['name', 1827, 98], ['a-', 1971, 20], ['dore.', 2148, 91]];
  const women = [371, 521, 626, 745, 890, 1020, 1168, 1287, 1384, 1605, 1713, 1825, 1970, 2066];
  const lord = page(verse, women, [[348, 521, 626, 745, 890, 1063, 1168, 1287, 1432, 1604, 1713, 1825, 1970, 2132]], { gap: 451, at: 224 });
  check('a shared last verse stays on the upper staff', lord.top.startsWith('Let men and an gel') && !lord.low, show(lord));

  // The same notes on both staves: nothing tells whose words they are, wherever they are printed.
  const same = page(clean, men, [men], { at: 250 });
  check('same rhythm on both staves stays', same.top === 'Make me clean, make me clean,' && !same.low, show(same));
  const piano = page(clean, sopranos, [men], { sung: false });
  check('nothing moves to the piano', !piano.low, show(piano));
  const next = page(clean, sopranos, [men], { system: 1 });
  check('nothing moves to the next line of music', !next.low, show(next));
  const few = page(clean.slice(0, 3), sopranos, [men]);
  check('three words are too few to tell', !few.low, show(few));

  // Only the lowest line moves; the verse above it keeps its place.
  const verseOne = [['Now', 302, 60], ['in', 396, 40], ['Cal-', 482, 60], ['va-', 866, 50], ['ry’s', 960, 60], ['stream', 1062, 90]];
  const both = page(clean, sopranos, [men], { verses: [verseOne] });
  check('the verse above the answer stays', both.top === '1:Now 1:in 1:Cal 1:va 1:ry’s 1:stream' &&
    both.low === '1:Make 1:me 1:clean, 1:make 1:me 1:clean,', show(both));

  // The lower staff has words of its own under it: nothing may push them out, in one voice or two.
  const wash = [['Wash', 604, 80], ['us', 680, 40], ['Lord,', 762, 80], ['wash', 1169, 80], ['us', 1249, 40], ['Lord,', 1330, 80]];
  const oneVoice = page(clean, sopranos, [men], { under: wash });
  check('words under the lower staff are kept', oneVoice.low === 'Wash us Lord, wash us Lord,', show(oneVoice));
  const basses = [604, 700, 790, 1169, 1270, 1360];
  const bassWords = [['Lord', 604, 60], ['wash', 700, 60], ['me', 790, 40], ['Lord', 1169, 60], ['make', 1270, 60], ['whole', 1360, 70]];
  const twoVoices = page(clean, sopranos, [men, basses], { under: bassWords });
  const kept = `${twoVoices.low} ${twoVoices.under}`.split(' ').filter(Boolean).sort().join(' ');
  check('basses keep their words under a tenor line', kept === 'Lord Lord make me wash whole', show(twoVoices));

  const credits = [['MUSIC:', 677, 80], ['Barney', 773, 80], ['E.', 842, 20], ['Warren,', 917, 90], ['Public', 1149, 70], ['Domain.', 1251, 90]];
  const small = page(clean, sopranos, [men], { under: credits, underHeight: 24 });
  check('small print under the music does not stop the move', small.low === 'Make me clean, make me clean,', show(small));

  // The reader missed some of the sopranos' notes. The words are still everyone's, in their own verse.
  const twelve = Array.from({ length: 12 }, (_, i) => 300 + 150 * i);
  const verseAt = letter => twelve.map((x, i) => [`${letter}${'abcdefghijkl'[i]}`, x, 60]);
  const [one, two, three] = ['x', 'y', 'z'].map(verseAt);
  for (const lost of [[2, 5, 8, 10], [2, 3, 5, 8, 10], [3, 4, 5, 6, 7], [0, 1, 2, 3, 4, 5]]) {
    const left = twelve.filter((_, i) => !lost.includes(i));
    const verses = page(three, left, [twelve], { verses: [one, two] });
    const third = left.map(x => `3:${three[twelve.indexOf(x)][0]}`);
    check(`${lost.length} missed notes from ${lost[0]}: verse 3 stays`, !verses.low && third.every(word => verses.top.split(' ').includes(word)), show(verses));
    const chorus = page(three, left, [twelve]);
    check(`${lost.length} missed notes from ${lost[0]}: a single line stays`, !chorus.low && chorus.top.split(' ').length === left.length, show(chorus));
  }
  // "Glo-ria": the sopranos hold a syllable over slurred notes, some of them missed, while the men sing on.
  const gloria = [['Glo-', 604, 60], ['ri-', 1169, 40], ['a', 1249, 20], ['in', 1330, 40]];
  const slurredRun = [604, 700, 860, 960, 1060].map((x, i, xs) => ({ x, slur: i === 0 ? 'start' : i === xs.length - 1 ? 'stop' : null }));
  const heldLine = page(gloria, slurredRun, [[604, 1169, 1249, 1330]]);
  check('held notes are no sign of other words', !heldLine.low, show(heldLine));

  // The sopranos' notes were read in the wrong places, so no verse fits them.
  const misplaced = page(three, twelve.map(x => x + 75), [twelve], { verses: [one, two] });
  check('verses over misread notes stay', !misplaced.low, show(misplaced));
}

print(`lyric-improve-test: ${passed} passed, ${failed} failed`);
if (failed) quit(1);
