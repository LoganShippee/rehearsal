// Tests for web/band-fingerings.js and web/band-audio.js (runs under macOS JavaScriptCore).
// Usage:
//   /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc tests/band-fingerings-test.js -- web/band-fingerings.js
const [FING_PATH] = arguments;
var window = this;
var document = { addEventListener() {}, getElementById() { return null; }, createElement() { return {}; }, head: { appendChild() {} } };

// The woodwind drawings live in their own file, loaded first (as the pages do).
load('web/band-woodwind-art.js');
load(FING_PATH || 'web/band-fingerings.js');

print('==== band-fingerings-test');

let passed = 0, failed = 0;
function check(cond, msg) {
  if (cond) passed++;
  else { failed++; if (failed <= 40) print('FAIL: ' + msg); }
}
function sameKeys(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  const sb = new Set(b);
  return a.every(k => sb.has(k));
}
function hasAlt(entry, keys) {
  return entry && entry.alts && entry.alts.some(a => sameKeys(a.keys, keys));
}

const BF = window.BAND_FING;
check(!!BF, 'window.BAND_FING is defined');

// 1. Cross-check all 15 instruments against web/gate-instruments.js
const giSrc = readFile('web/gate-instruments.js');
const rcSrc = readFile('web/rhythm-core.js');
const srSrc = readFile('web/sight-gen.js') + '\n' + readFile('web/sight-build.js') + '\n' + readFile('web/sight.js');
check(!!giSrc && !!rcSrc && !!srSrc, 'read gate-instruments.js, rhythm-core.js and sight.js');
{
  const scope = {};
  const fn = new Function('window', 'document', rcSrc + '\n' + srSrc + '\n' + giSrc + '\nreturn { GI_INSTRUMENTS, GI_CONCERT_KEYS, giWrittenKey, giSpell };');
  const gi = fn(scope, document);

  check(BF.INSTRUMENTS.length === 15, '15 instruments defined');
  check(gi.GI_INSTRUMENTS.length === 15, 'gate-instruments has 15 instruments');
  for (const g of gi.GI_INSTRUMENTS) {
    const b = BF.BY_ID[g.id];
    check(!!b, `BY_ID has ${g.id}`);
    if (!b) continue;
    check(b.name === g.name && b.clef === g.clef && b.t === g.t && b.lo === g.lo && b.hi === g.hi,
      `${g.id} matches gate-instruments metadata`);
    check(typeof b.family === 'string' && typeof b.transLabel === 'string', `${g.id} has family & transLabel`);
  }
  check(JSON.stringify(BF.CONCERT_KEYS) === JSON.stringify(gi.GI_CONCERT_KEYS), 'CONCERT_KEYS matches gate-instruments');

  // Verify writtenKeyFor & scaleFor match giWrittenKey & giSpell across all 14 instruments x 12 keys x major/minor
  for (const g of gi.GI_INSTRUMENTS) {
    for (const ck of BF.CONCERT_KEYS) {
      for (const mode of ['major', 'minor']) {
        const wkB = BF.writtenKeyFor(g.id, ck, mode);
        const wkG = gi.giWrittenKey(g, ck, mode);
        check(wkB.concert === wkG.concert && wkB.written === wkG.written && wkB.octShift === wkG.octShift,
          `writtenKeyFor(${g.id}, ${ck}, ${mode}) matches giWrittenKey (${wkB.written}/${wkB.octShift} vs ${wkG.written}/${wkG.octShift})`);
        const sc = BF.scaleFor(g.id, ck, mode, 'oct1');
        const sp0 = gi.giSpell(g, wkG, mode, 0);
        check(sc[0].writtenMidi === sp0.midi && sc[0].soundingMidi === sp0.sounding,
          `scaleFor(${g.id}, ${ck}, ${mode}) tonic MIDI matches giSpell`);
      }
    }
  }
}

// 2. Verify all 14 x 12 x 2 x 5 combinations resolve 100% with zero missing notes
const v = BF.verifyAll();
check(v.ok, `verifyAll() passed (${v.totalChecks} checks; errors: ${v.errors.slice(0, 5).join('; ')})`);

// 3. Canonical fingering accuracy checks
const byMidi = id => Object.fromEntries(BF.allNotesFor(id).map(n => [n.writtenMidi, n.entry]));

// Flute
{
  const fl = byMidi('flute');
  check(!fl[72].keys.includes('T') && fl[72].keys.includes('L1') && fl[72].keys.includes('REb'), 'Flute C5 has no left thumb');
  check(fl[74].keys.includes('T') && !fl[74].keys.includes('L1') && !fl[74].keys.includes('REb'), 'Flute D5 has no L1 and no REb');
  check(sameKeys(fl[70].keys, ['T', 'L1', 'R1', 'REb']) && hasAlt(fl[70], ['TBb', 'L1', 'REb']) && hasAlt(fl[70], ['T', 'L1', 'BbLev', 'REb']), 'Flute Bb4 alternates (1+1, Thumb Bb, Bb Lever)');
  check(sameKeys(fl[82].keys, ['T', 'L1', 'R1', 'REb']) && hasAlt(fl[82], ['TBb', 'L1', 'REb']) && hasAlt(fl[82], ['T', 'L1', 'BbLev', 'REb']), 'Flute Bb5 alternates');
  check(fl[66].keys.includes('R3') && hasAlt(fl[66], ['T', 'L1', 'L2', 'L3', 'R2', 'REb']), 'Flute F#4 R3 vs R2');
  check(fl[78].keys.includes('R3') && hasAlt(fl[78], ['T', 'L1', 'L2', 'L3', 'R2', 'REb']), 'Flute F#5 R3 vs R2');
  check(sameKeys(fl[85].keys, ['REb']) && hasAlt(fl[85], ['R1', 'R2', 'R3']), 'Flute C#6 primary REb + flatter R1-R2-R3 alt');
  check(sameKeys(fl[86].keys, ['T', 'L2', 'L3', 'REb']), 'Flute D6 includes REb pinky (WFG Basic)');
}

// Oboe
{
  const ob = byMidi('oboe');
  check(ob[73].keys.includes('L1h') && ob[74].keys.includes('L1h') && ob[75].keys.includes('L1h'), 'Oboe C#5/D5/Eb5 use L1h half-hole');
  check(hasAlt(ob[73], ['R1']), 'Oboe C#5 Open R1 alt');
  check(sameKeys(ob[65].keys, ['L1', 'L2', 'L3', 'R1', 'R2', 'RF']) && hasAlt(ob[65], ['L1', 'L2', 'L3', 'LF', 'R1', 'R2']) && hasAlt(ob[65], ['L1', 'L2', 'L3', 'R1', 'R3', 'REb']), 'Oboe F4 Regular (no R3) vs Left F (no R3) vs Forked F');
  check(sameKeys(ob[77].keys, ['I', 'L1', 'L2', 'L3', 'R1', 'R2', 'RF']) && hasAlt(ob[77], ['I', 'L1', 'L2', 'L3', 'LF', 'R1', 'R2']) && hasAlt(ob[77], ['I', 'L1', 'L2', 'L3', 'R1', 'R3', 'REb']), 'Oboe F5 Regular (no R3) vs Left F (no R3) vs Forked F');
  check(sameKeys(ob[85].keys, ['L2', 'L3', 'R1', 'RC']) && hasAlt(ob[85], ['II', 'R1']), 'Oboe C#6 WFG Basic');
  check(sameKeys(ob[86].keys, ['L1h', 'L2', 'L3', 'RC']) && hasAlt(ob[86], ['L1h', 'L2', 'L3', 'R2', 'RC']), 'Oboe D6 WFG Basic');
  check(sameKeys(ob[87].keys, ['L1h', 'L2', 'L3', 'LB', 'R2', 'R3']) && hasAlt(ob[87], ['L1h', 'L2', 'L3', 'R2', 'R3', 'REb']), 'Oboe Eb6 WFG Basic');
  check(sameKeys(ob[88].keys, ['I', 'L1h', 'L2', 'L3', 'LG#', 'R2', 'R3', 'REb']) && hasAlt(ob[88], ['I', 'L1h', 'L2', 'L3', 'LG#', 'LEb', 'R2', 'R3']), 'Oboe E6 WFG Basic');
  check(sameKeys(ob[89].keys, ['I', 'L1h', 'L2', 'LG#', 'R2', 'R3', 'REb']) && hasAlt(ob[89], ['I', 'L1h', 'L2', 'LG#', 'LEb', 'R2', 'R3']), 'Oboe F6 WFG Basic');
}

// Clarinet & Bass Clarinet
for (const cid of ['clarinet', 'bassclar']) {
  const cl = byMidi(cid);
  for (let m = 52; m <= 65; m++) {
    check(sameKeys(cl[m + 19].keys, ['Reg', ...cl[m].keys]), `${cid} ${m}+Reg = ${m + 19}`);
  }
  check(hasAlt(cl[52], ['T', 'L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'RE']), `${cid} E3 L vs R pinky (no RF on RE alt)`);
  check(hasAlt(cl[53], ['T', 'L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'LF']), `${cid} F3 L vs R pinky`);
  check(hasAlt(cl[59], ['T', 'L1', 'L2', 'L3', 'R1', 'RSliv']), `${cid} B3 chromatic RH sliver alt`);
  check(sameKeys(cl[63].keys, ['T', 'L1', 'L2', 'S4']) && hasAlt(cl[63], ['T', 'L1', 'L2', 'Sliv']) && hasAlt(cl[63], ['T', 'L1', 'R1']), `${cid} Eb4 S4 primary + Sliv & 1+1 alts`);
  check(hasAlt(cl[71], ['Reg', 'T', 'L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'RE']), `${cid} B4 L vs R pinky (no RF on RE alt)`);
  check(hasAlt(cl[72], ['Reg', 'T', 'L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'LF']), `${cid} C5 L vs R pinky`);
  check(sameKeys(cl[66].keys, ['L1']) && hasAlt(cl[66], ['T', 'S3', 'S4']), `${cid} F#4 L1 vs T+S3+S4`);
  check(sameKeys(cl[70].keys, ['Reg', 'A']) && hasAlt(cl[70], ['A', 'S2']) && hasAlt(cl[70], ['Reg', 'A', 'L3', 'R1', 'R3', 'RF']), `${cid} Bb4 Reg+A vs A+S2 & resonance`);
  check(hasAlt(cl[78], ['Reg', 'T', 'L1', 'L2', 'L3', 'R1', 'RSliv']), `${cid} F#5 chromatic RH sliver alt`);
  check(sameKeys(cl[82].keys, ['Reg', 'T', 'L1', 'L2', 'S4']) && hasAlt(cl[82], ['Reg', 'T', 'L1', 'L2', 'Sliv']) && hasAlt(cl[82], ['Reg', 'T', 'L1', 'R1']), `${cid} Bb5 S4 primary + Sliv & 1+1 alts`);
}
{
  const cl = byMidi('clarinet');
  check(sameKeys(cl[85].keys, ['Reg', 'T', 'L2', 'L3', 'R1', 'R2']) && hasAlt(cl[85], ['Reg', 'T', 'S3', 'S4']), 'Clarinet altissimo C#6');
  check(sameKeys(cl[86].keys, ['Reg', 'T', 'L2', 'L3', 'R1', 'RAb']), 'Clarinet altissimo D6');
  check(sameKeys(cl[87].keys, ['Reg', 'T', 'L2', 'L3', 'R1', 'RSliv', 'RAb']), 'Clarinet altissimo Eb6');
  check(sameKeys(cl[88].keys, ['Reg', 'T', 'L2', 'L3', 'RAb']), 'Clarinet altissimo E6');
  check(sameKeys(cl[89].keys, ['Reg', 'T', 'L2', 'L3', 'LCs', 'RAb']), 'Clarinet altissimo F6');
  check(sameKeys(cl[90].keys, ['Reg', 'T', 'L2', 'RAb']) && hasAlt(cl[90], ['Reg', 'T', 'L1', 'L2', 'S4', 'RAb']), 'Clarinet altissimo F#6');
  check(sameKeys(cl[91].keys, ['Reg', 'T', 'L2', 'R1', 'R2', 'RAb']), 'Clarinet altissimo G6');

  const bc = byMidi('bassclar');
  for (let m = 85; m <= 91; m++) {
    check(bc[m].keys.includes('Reg') && bc[m].keys.includes('T') && bc[m].keys.includes('L1h'), `Bass clarinet altissimo ${m} uses Reg+T+L1h`);
  }
  check(sameKeys(bc[90].keys, ['Reg', 'T', 'L1h', 'L2', 'RSliv', 'RAb']), 'Bass clarinet altissimo F#6');
}

// Bassoon
{
  const bn = byMidi('bassoon');
  for (let m = 34; m <= 40; m++) {
    check(bn[m].keys.includes('RE') && bn[m].keys.includes('RF'), `Bassoon low note ${m} includes RE + RF`);
  }
  check(bn[37].keys.includes('CsTr') && !bn[37].keys.includes('LCs'), 'Bassoon low C#2 uses CsTr (not thumb LCs)');
  check(bn[40].keys.includes('W') && !bn[40].keys.includes('LD'), 'Bassoon low E2 uses W without LD');
  check(sameKeys(bn[42].keys, ['W', 'L1', 'L2', 'L3', 'TFs', 'R1', 'R2', 'R3', 'RF']) && hasAlt(bn[42], ['W', 'L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'RF', 'RF#']), 'Bassoon F#2 TFs+RF primary & RF+RF# alt');
  check(sameKeys(bn[46].keys, ['W', 'L1', 'L2', 'L3', 'RBb', 'R1', 'R2']), 'Bassoon Bb2 includes R2');
  check(sameKeys(bn[49].keys, ['LD', 'LCs', 'W', 'L1', 'L2', 'L3']), 'Bassoon C#3 includes LD+LCs+W');
  check(hasAlt(bn[51], ['W', 'L1', 'L3', 'RBb', 'R2']) && hasAlt(bn[51], ['LCs', 'W', 'L1', 'L2']), 'Bassoon Eb3 resonant & trill alts');
  check(bn[54].keys.includes('L1h') && bn[55].keys.includes('L1h') && bn[56].keys.includes('L1h'), 'Bassoon F#3/G3/Ab3 use L1h half-hole');
  check(bn[54].keys.includes('W') && bn[55].keys.includes('W') && bn[56].keys.includes('W'), 'Bassoon half-hole 54-56 keep W on (WFG Basic)');
  check(sameKeys(bn[54].keys, ['W', 'L1h', 'L2', 'L3', 'TFs', 'R1', 'R2', 'R3', 'RF']) && sameKeys(bn[55].keys, ['W', 'L1h', 'L2', 'L3', 'LEb', 'R1', 'R2', 'R3']), 'Bassoon F#3/G3 WFG Basic');
  check(bn[57].keys.includes('a') && bn[60].keys.includes('b') && bn[62].keys.includes('d'), 'Bassoon flick keys a/b/d');
  check(sameKeys(bn[58].keys, ['a', 'L1', 'L2', 'L3', 'RBb', 'R1', 'R2']) && hasAlt(bn[58], ['b', 'L1', 'L2', 'L3', 'RBb', 'R1', 'R2']), 'Bassoon Bb3 includes R2 + C-flick alt');
  check(sameKeys(bn[61].keys, ['LD', 'LCs', 'L1', 'L2', 'L3']), 'Bassoon C#4 WFG Basic');
  check(sameKeys(bn[63].keys, ['L1', 'L2', 'R1', 'R2', 'R3']), 'Bassoon Eb4 WFG Basic');
  check(sameKeys(bn[64].keys, ['L1', 'L3', 'LEb', 'R1', 'R2', 'R3']), 'Bassoon E4 WFG Basic');
  check(sameKeys(bn[65].keys, ['L1', 'L3', 'LEb', 'R1', 'R2']), 'Bassoon F4 WFG Basic');
  check(sameKeys(bn[66].keys, ['L2', 'L3', 'LEb', 'RBb', 'R1', 'R2']), 'Bassoon F#4 WFG Basic');
  check(sameKeys(bn[67].keys, ['W', 'L1h', 'L2', 'L3', 'LEb', 'R1', 'RF']), 'Bassoon G4 WFG Basic');
  check(sameKeys(bn[68].keys, ['W', 'L1h', 'L2', 'L3', 'LEb', 'R3']), 'Bassoon Ab4 WFG Basic');
  check(sameKeys(bn[69].keys, ['a', 'LCs', 'L1', 'L2', 'L3', 'LEb', 'R3']), 'Bassoon A4 WFG Basic');
  check(sameKeys(bn[70].keys, ['a', 'LCs', 'L1', 'L2', 'L3', 'LEb', 'R1', 'R2', 'RF']), 'Bassoon Bb4 WFG Basic');
}

// Saxophones
for (const sid of ['altosax', 'tenorsax', 'barisax']) {
  const sx = byMidi(sid);
  check(sameKeys(sx[70].keys, ['L1', 'L2', 'SBb']) && hasAlt(sx[70], ['L1', 'Bis']) && hasAlt(sx[70], ['L1', 'R1']), `${sid} Bb4 Side Bb (WFG Basic) vs Bis vs 1+1`);
  check(sameKeys(sx[82].keys, ['Oct', 'L1', 'L2', 'SBb']) && hasAlt(sx[82], ['Oct', 'L1', 'Bis']) && hasAlt(sx[82], ['Oct', 'L1', 'R1']), `${sid} Bb5 Side Bb (WFG Basic) vs Bis vs 1+1`);
  check(sameKeys(sx[72].keys, ['L2']) && hasAlt(sx[72], ['L1', 'SC']), `${sid} C5 L2 vs Side C`);
  check(sameKeys(sx[66].keys, ['L1', 'L2', 'L3', 'R2']) && hasAlt(sx[66], ['L1', 'L2', 'L3', 'R1', 'TF']), `${sid} F#4 R2 vs R1+TF`);
  check(sameKeys(sx[78].keys, ['Oct', 'L1', 'L2', 'L3', 'R2']) && hasAlt(sx[78], ['Oct', 'L1', 'L2', 'L3', 'R1', 'TF']), `${sid} F#5 R2 vs R1+TF`);
  check(hasAlt(sx[88], ['Oct', 'FF', 'L2', 'L3']) && hasAlt(sx[89], ['Oct', 'FF', 'L2']) && hasAlt(sx[90], ['Oct', 'FF', 'L2', 'SBb']), `${sid} Front F alts on E6/F6/F#6`);
}

// Trumpet
{
  const tp = byMidi('trumpet');
  check(sameKeys(tp[54].keys, ['1', '2', '3']) && /slide/i.test(tp[54].cue), 'Trumpet F#3 1-2-3 + 3rd slide cue');
  check(sameKeys(tp[55].keys, ['1', '3']) && /slide/i.test(tp[55].cue), 'Trumpet G3 1-3 + 3rd slide cue');
  check(sameKeys(tp[61].keys, ['1', '2', '3']) && /slide/i.test(tp[61].cue), 'Trumpet C#4 1-2-3 + 3rd slide cue');
  check(sameKeys(tp[62].keys, ['1', '3']) && /slide/i.test(tp[62].cue), 'Trumpet D4 1-3 + 3rd slide cue');
  check(sameKeys(tp[76].keys, []) && hasAlt(tp[76], ['1', '2']), 'Trumpet E5 open vs 1-2');
}

// French Horn
{
  const hn = byMidi('horn');
  check(sameKeys(hn[60].keys, []) && !hn[60].keys.includes('0'), 'Horn open F-side C4 is [] (never "0")');
  check(sameKeys(hn[64].keys, []) && sameKeys(hn[67].keys, []), 'Horn open F-side E4/G4 are []');
  const bbSpec = {
    60: ['T', '1', '3'], 62: ['T', '1', '2'], 63: ['T', '1'], 64: ['T', '2'], 65: ['T'],
    67: ['T', '1'], 69: ['T'], 70: ['T', '1'], 71: ['T', '2'], 72: ['T'],
    74: ['T', '1', '2'], 76: ['T', '2'], 77: ['T'],
  };
  for (const [mStr, keys] of Object.entries(bbSpec)) {
    const m = Number(mStr);
    const ok = sameKeys(hn[m].keys, keys) || hasAlt(hn[m], keys);
    check(ok, `Horn MIDI ${m} supports Bb-side [${keys.join(',')}]`);
  }
}

// Trombone
{
  const tb = byMidi('trombone');
  check(sameKeys(tb[41].keys, ['pos6']) && hasAlt(tb[41], ['T', 'pos1']), 'Trombone F2 pos6 vs T,pos1');
  check(sameKeys(tb[48].keys, ['pos6']) && hasAlt(tb[48], ['T', 'pos1']), 'Trombone C3 pos6 vs T,pos1');
  check(sameKeys(tb[40].keys, ['pos7']) && hasAlt(tb[40], ['T', 'pos2']), 'Trombone E2 pos7 vs T,pos2');
  check(sameKeys(tb[47].keys, ['pos7']) && hasAlt(tb[47], ['T', 'pos2']), 'Trombone B2 pos7 vs T,pos2');
  check(sameKeys(tb[55].keys, ['pos4']) && hasAlt(tb[55], ['T', 'pos3']), 'Trombone G3 pos4 vs T,pos3');
  check(/Bell rim/i.test(tb[55].cue) && /5th partial/i.test(tb[60].cue) && /5th partial/i.test(tb[62].cue), 'Trombone bell rim & 5th-partial cues');
}

// Euphonium & Tuba 4th valve
for (const bid of ['euph', 'tuba']) {
  const b = byMidi(bid);
  const shift = bid === 'tuba' ? -12 : 0;
  check(sameKeys(b[41 + shift].keys, ['1', '3']) && hasAlt(b[41 + shift], ['4']), `${bid} 1-3 vs 4`);
  check(sameKeys(b[40 + shift].keys, ['1', '2', '3']) && hasAlt(b[40 + shift], ['2', '4']), `${bid} 1-2-3 vs 2-4`);
  check(sameKeys(b[48 + shift].keys, ['1', '3']) && hasAlt(b[48 + shift], ['4']), `${bid} upper 1-3 vs 4`);
  check(sameKeys(b[47 + shift].keys, ['1', '2', '3']) && hasAlt(b[47 + shift], ['2', '4']), `${bid} upper 1-2-3 vs 2-4`);
}

// Bells
{
  const bl = BF.allNotesFor('bells');
  check(bl.length === 30 && bl[0].writtenMidi === 55 && bl[bl.length - 1].writtenMidi === 84, 'Bells covers 2.5 octaves G3..C6 (30 bars)');
  const sc = BF.scaleFor('bells', 'Bb', 'major', 'oct1');
  check(sc.every((n, i) => n.entry.stick === (i % 2 === 0 ? 'R' : 'L')), 'Bells alternates R/L sticking');
}

// Bass guitar (4-string E–A–D–G & 5-string B–E–A–D–G)
{
  const bg4 = BF.allNotesFor('bassguitar', { strings: 4 });
  const bg5 = BF.allNotesFor('bassguitar', { strings: 5 });
  check(bg4.length === 28 && bg4[0].writtenMidi === 40 && bg4[bg4.length - 1].writtenMidi === 67, 'Bass guitar 4-string covers E2..G4 (28 notes)');
  check(bg5.length === 33 && bg5[0].writtenMidi === 35 && bg5[bg5.length - 1].writtenMidi === 67, 'Bass guitar 5-string covers B1..G4 (33 notes)');
  check(bg4[0].soundingMidi === 28 && bg5[0].soundingMidi === 23, 'Bass guitar sounds 1 octave lower than written (-12)');
  const m4 = Object.fromEntries(bg4.map(n => [n.writtenMidi, n.entry]));
  const m5 = Object.fromEntries(bg5.map(n => [n.writtenMidi, n.entry]));
  check(sameKeys(m4[40].keys, ['E0']) && sameKeys(m4[45].keys, ['A0']) && sameKeys(m4[50].keys, ['D0']) && sameKeys(m4[55].keys, ['G0']), 'Bass guitar 4-string open strings E0/A0/D0/G0');
  check(sameKeys(m4[41].keys, ['E1']) && sameKeys(m4[46].keys, ['A1']) && sameKeys(m4[48].keys, ['A3']) && sameKeys(m4[67].keys, ['G12']), 'Bass guitar fretted primary positions');
  check(hasAlt(m4[45], ['E5']) && hasAlt(m4[50], ['A5']) && hasAlt(m4[55], ['D5']), 'Bass guitar closed 5th-fret alternates');
  check(sameKeys(m5[35].keys, ['B0']) && sameKeys(m5[36].keys, ['B1']) && hasAlt(m5[40], ['B5']), 'Bass guitar 5-string low B0/B1 + E2 B5 alternate');
  check(BF.formatKeysReadable('bassguitar', ['A0']) === 'A string · Open (0)' && BF.formatKeysReadable('bassguitar', ['D3']) === 'D string · Fret 3', 'formatKeysReadable bass guitar');
  const svg4 = BF.renderFingeringSVG('bassguitar', ['A3'], { strings: 4, prevKeys: ['A0'], showDiff: true });
  const svg5 = BF.renderFingeringSVG('bassguitar', ['B0'], { strings: 5 });
  check(svg4.startsWith('<svg') && svg4.includes('4-String Bass') && svg4.includes('#15803d') && svg4.includes('stroke-dasharray="4 3"'), 'Bass guitar 4-string fretboard SVG + showDiff');
  check(svg5.startsWith('<svg') && svg5.includes('5-String Bass') && BF.keyLegendFor('bassguitar', { strings: 5 }).length === BF.keyLegendFor('bassguitar', { strings: 4 }).length + 1, 'Bass guitar 5-string fretboard SVG + legend');
  // Octave selector & ascendingUnique checks
  const clarOcts = BF.octavesFor('clarinet', 'Bb', 'major', 'oct1');
  check(clarOcts.length >= 2 && clarOcts.some(o => o.shift === 0), 'octavesFor returns multiple playable octaves for Clarinet Concert Bb');
  const asc8 = BF.ascendingUnique(BF.scaleFor('clarinet', 'Bb', 'major', 'oct1'));
  check(asc8.length === 8 && asc8[7].writtenMidi === asc8[0].writtenMidi + 12, 'ascendingUnique returns 8 ascending notes (1 -> 8) without descending duplicates');
}

// 4. Helper APIs, SVGs
check(BF.prettyNote('Bb4') === 'B♭4' && BF.prettyKey('F#') === 'F♯', 'prettyNote / prettyKey');
check(BF.parseNoteStep('Cb5').midi === 71 && BF.parseNoteStep('F♯4').midi === 66, 'parseNoteStep');

const scBb = BF.scaleFor('clarinet', 'Bb', 'major', 'oct1');
const staffSvg = BF.renderStaffSVG({ clef: 'treble', keySig: 'C', notes: scBb, activeIdx: 2, marks: { 0: 'ok', 1: 'timing' }, onClickAttr: 'data-n' });
check(staffSvg.startsWith('<svg') && staffSvg.includes('data-n="2"') && staffSvg.includes('#1b7a2a'), 'renderStaffSVG builds clickable SVG with marks');

const fingSvg = BF.renderFingeringSVG('flute', ['L1', 'REb', 'R1'], { prevKeys: ['T', 'L1', 'REb'], showDiff: true, interactive: true, onToggleAttr: 'data-k' });
check(fingSvg.startsWith('<svg')
  && fingSvg.includes('data-k="T"')
  && fingSvg.includes('#3b6cf6')
  && fingSvg.includes('#15803d')
  && fingSvg.includes('stroke-dasharray="4 3"')
  && !fingSvg.includes('#d9822b')
  && !fingSvg.includes('#fef3c7'),
  'renderFingeringSVG interactive + calm showDiff colors');

// Key names, formatKeysReadable, keyLegendFor, and <title> tooltips
check(!!BF.KEY_NAMES && typeof BF.formatKeysReadable === 'function' && typeof BF.keyLegendFor === 'function',
  'KEY_NAMES, formatKeysReadable, keyLegendFor exported');
check(BF.formatKeysReadable('clarinet', ['Reg', 'T', 'L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'LE']) === 'Register (Speaker) Key · Thumb Hole · LH 1–3 · RH 4–6 · LH Pinky E/B',
  'formatKeysReadable clarinet B4 full readable label');
check(BF.formatKeysReadable('clarinet', []) === 'Open', 'formatKeysReadable clarinet open');
check(BF.formatKeysReadable('horn', []) === 'Open (F side)', 'formatKeysReadable horn open');
check(BF.formatKeysReadable('horn', ['T', '1', '2']) === 'B♭ Thumb Trigger · Valves 1–2', 'formatKeysReadable horn Bb trigger');
check(BF.formatKeysReadable('trombone', ['T', 'pos1']) === 'F-Attachment Trigger · Slide Pos 1', 'formatKeysReadable trombone trigger');
check(BF.formatKeysReadable('trumpet', ['1', '3']) === 'Valves 1–3', 'formatKeysReadable trumpet valves');
check(BF.formatKeysReadable('flute', ['TBb', 'L1', 'REb']).includes('B♭ Thumb Lever (Briccialdi)'), 'formatKeysReadable flute TBb');
check(BF.formatKeysReadable('oboe', ['I', 'L1h', 'L2', 'L3', 'RF']).includes('1st Octave Key (Back)') && BF.formatKeysReadable('oboe', ['I', 'L1h', 'L2', 'L3', 'RF']).includes('Half-Hole (LH 1)'), 'formatKeysReadable oboe');
check(BF.formatKeysReadable('bassoon', ['W', 'L1', 'L2', 'L3']).includes('Whisper Key'), 'formatKeysReadable bassoon');
check(BF.formatKeysReadable('altosax', ['Oct', 'L1', 'Bis']).includes('Bis B♭ Key'), 'formatKeysReadable sax');
for (const ins of BF.INSTRUMENTS) {
  const leg = BF.keyLegendFor(ins.id);
  check(Array.isArray(leg) && leg.length > 0 && leg.every(item => item.code && item.name && item.group),
    `${ins.id} keyLegendFor returns valid {code, name, group}[]`);
}
check(BF.renderFingeringSVG('clarinet', ['Reg']).includes('<title>Register (Speaker) Key</title>'), 'clarinet SVG includes <title> tooltip');
check(BF.renderFingeringSVG('bells', ['Bb4']).includes('<title>B♭4 Bar</title>'), 'bells SVG includes <title> tooltip');

// renderVexStaff fallback (no window.Vex) + real VexFlow path (with vendor/vexflow.js)
{
  const listeners = [];
  const mockHost = {
    innerHTML: '',
    querySelectorAll(sel) {
      if (sel !== '[data-vnote]') return [];
      const matches = [...this.innerHTML.matchAll(/data-vnote="(\d+)"/g)];
      return matches.map(m => ({
        getAttribute: () => m[1],
        addEventListener: (_ev, fn) => listeners.push(fn),
      }));
    },
  };
  let fallbackClicked = -1;
  BF.renderVexStaff(mockHost, { clef: 'treble', keySig: 'Bb', notes: scBb, activeIdx: 1, marks: { 0: 'ok' }, onClick: i => { fallbackClicked = i; } });
  check(mockHost.innerHTML.startsWith('<svg') && listeners.length === scBb.length, 'renderVexStaff fallback renders SVG when Vex absent');
  if (listeners[3]) listeners[3]();
  check(fallbackClicked === 3, 'renderVexStaff fallback onClick fires with note index');

  const vexSrc = readFile('web/vendor/vexflow.js');
  if (vexSrc) {
    function mkNode(tag) {
      const attrs = {};
      const nodeListeners = {};
      let _html = '';
      return {
        tagName: tag, style: {}, children: [], parentNode: null,
        get innerHTML() { return _html; },
        set innerHTML(v) { _html = String(v); if (!v) this.children = []; },
        setAttribute(k, v) { attrs[k] = String(v); },
        setAttributeNS(_ns, k, v) { attrs[k] = String(v); },
        getAttribute(k) { return k in attrs ? attrs[k] : null; },
        getAttributeNS(_ns, k) { return k in attrs ? attrs[k] : null; },
        appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
        insertBefore(c, ref) {
          c.parentNode = this;
          const i = ref ? this.children.indexOf(ref) : -1;
          if (i >= 0) this.children.splice(i, 0, c);
          else this.children.unshift(c);
          return c;
        },
        addEventListener(ev, fn) { (nodeListeners[ev] ||= []).push(fn); },
        dispatchEvent(ev) { (nodeListeners[ev.type] || []).forEach(fn => fn(ev)); },
        closest(sel) {
          const parts = sel.split(',').map(s => s.trim().replace(/^\[|\]$/g, ''));
          for (const p of parts) if (p in attrs) return this;
          return this.parentNode && this.parentNode.closest ? this.parentNode.closest(sel) : null;
        },
        querySelector(sel) {
          const tagM = /^[a-z]+$/i.test(sel);
          for (const c of this.children) {
            if (tagM && c.tagName === sel) return c;
            const found = c.querySelector && c.querySelector(sel);
            if (found) return found;
          }
          return null;
        },
        querySelectorAll(sel) {
          const out = [];
          const attrName = sel.startsWith('[') ? sel.slice(1, -1) : null;
          const clsName = sel.startsWith('.') ? sel.slice(1) : null;
          const walk = n => {
            for (const c of n.children || []) {
              const cls = c.getAttribute('class') || '';
              if (attrName ? (c.getAttribute(attrName) !== null) : clsName ? cls.split(/\s+/).includes(clsName) : (c.tagName === sel)) out.push(c);
              walk(c);
            }
          };
          walk(this);
          return out;
        },
        getBBox() { return { x: 0, y: 0, width: 10, height: 10 }; },
        getComputedTextLength() { return 8; },
      };
    }
    const vDoc = {
      createElement: mkNode,
      createElementNS: (_ns, tag) => mkNode(tag),
      addEventListener() {},
      getElementById() { return null; },
      head: { appendChild() {} },
    };
    const vWin = { console: { log() {}, warn() {}, error() {} } };
    vWin.window = vWin;
    vWin.self = vWin;
    const fingSrc = readFile('web/band-fingerings.js');
    new Function('window', 'self', 'document', 'console', vexSrc + '\n' + fingSrc)(vWin, vWin, vDoc, vWin.console);
    const vBF = vWin.BAND_FING;
    const hostEl = mkNode('div');
    let vexClicked = -1;
    const scBbWrittenC = vBF.scaleFor('clarinet', 'Bb', 'major', 'oct1');
    const resC = vBF.renderVexStaff(hostEl, {
      clef: 'treble', keySig: 'C', notes: scBbWrittenC, activeIdx: 2,
      marks: { 0: 'ok', 1: 'timing', 2: 'pitch', 3: 'miss' },
      onClick: i => { vexClicked = i; },
    });
    check(!!resC && !!resC.svg && resC.svg.style.width === '100%' && resC.svg.style.maxHeight === '148px',
      'renderVexStaff VexFlow responsive SVG & viewBox');
    check(hostEl.querySelectorAll('[data-vnote]').length === scBbWrittenC.length,
      'renderVexStaff creates clickable data-vnote for every note');
    const vNotes = hostEl.querySelectorAll('[data-vnote]');
    resC.svg.dispatchEvent({ type: 'click', target: vNotes[4] });
    check(vexClicked === 4, 'renderVexStaff click listener invokes onClick(idx)');
    const modEls = hostEl.querySelectorAll('.vf-modifiers');
    check(modEls.every(m => m.children.length === 0), 'renderVexStaff omits redundant accidentals in matching keySig');

    // Chromatic scale in Bb major should show accidentals on chromatic pitches only
    const chromBb = vBF.scaleFor('flute', 'Bb', 'major', 'chrom');
    vBF.renderVexStaff(hostEl, { clef: 'treble', keySig: 'Bb', notes: chromBb, activeIdx: 0 });
    const chromMods = hostEl.querySelectorAll('.vf-modifiers').filter(m => m.children.length > 0);
    check(hostEl.querySelectorAll('[data-vnote]').length === chromBb.length && chromMods.length > 0,
      'renderVexStaff draws accidentals on chromatic out-of-key notes');

    // Extended scales render cleanly in VexFlow (including double-sharp G# harmonic/melodic minor)
    for (const [ck, m] of [['Gb', 'harmonic'], ['Gb', 'melodic'], ['Bb', 'dorian'], ['E', 'lydian'], ['Db', 'locrian'], ['Bb', 'blues'], ['Bb', 'dim_wh'], ['Bb', 'chromatic']]) {
      const wk = vBF.writtenKeyFor('clarinet', ck, m);
      const sc = vBF.scaleFor('clarinet', ck, m, 'oct1');
      const res = vBF.renderVexStaff(hostEl, { clef: 'treble', keySig: wk.keySig, notes: sc, activeIdx: 0 });
      check(!!res && !!res.svg && hostEl.querySelectorAll('[data-vnote]').length === sc.length,
        `renderVexStaff renders clarinet ${ck} ${m} (sig=${wk.keySig}) cleanly`);
    }
  }
}

// 4b. Expanded SCALE_TYPES, scaleLabel, modal key signatures, melodic minor asc/desc, and non-7-note scales
{
  const expectedScales = [
    ['major',      'Major',                   'Major & Minor'],
    ['minor',      'Natural Minor',           'Major & Minor'],
    ['harmonic',   'Harmonic Minor',          'Major & Minor'],
    ['melodic',    'Melodic Minor',           'Major & Minor'],
    ['dorian',     'Dorian',                  'Modes'],
    ['phrygian',   'Phrygian',                'Modes'],
    ['lydian',     'Lydian',                  'Modes'],
    ['mixolydian', 'Mixolydian',              'Modes'],
    ['locrian',    'Locrian',                 'Modes'],
    ['pent_maj',   'Major Pentatonic',        'Jazz & Special'],
    ['pent_min',   'Minor Pentatonic',        'Jazz & Special'],
    ['blues',      'Blues',                   'Jazz & Special'],
    ['wholetone',  'Whole Tone',              'Jazz & Special'],
    ['dim_wh',     'Diminished (Whole–Half)', 'Jazz & Special'],
    ['dim_hw',     'Diminished (Half–Whole)', 'Jazz & Special'],
    ['chromatic',  'Chromatic',               'Jazz & Special'],
  ];
  check(Array.isArray(BF.SCALE_TYPES) && BF.SCALE_TYPES.length === expectedScales.length,
    `SCALE_TYPES exports all ${expectedScales.length} scales`);
  expectedScales.forEach(([id, label, group], i) => {
    const st = BF.SCALE_TYPES[i];
    check(!!st && st.id === id && st.label === label && st.group === group,
      `SCALE_TYPES[${i}] matches ${id} / ${label} / ${group}`);
    check(BF.scaleLabel(id) === label, `scaleLabel('${id}') === '${label}'`);
  });
  check(BF.scaleLabel('unknown') === 'Major' && BF.scaleLabel('') === 'Major' && BF.scaleLabel() === 'Major',
    'scaleLabel defaults to Major for unknown/empty mode');

  // Interval formulas for every scale (ascending 1 octave, including octave tonic)
  const expectedAscIntervals = {
    major:      [0, 2, 4, 5, 7, 9, 11, 12],
    minor:      [0, 2, 3, 5, 7, 8, 10, 12],
    harmonic:   [0, 2, 3, 5, 7, 8, 11, 12],
    melodic:    [0, 2, 3, 5, 7, 9, 11, 12],
    dorian:     [0, 2, 3, 5, 7, 9, 10, 12],
    phrygian:   [0, 1, 3, 5, 7, 8, 10, 12],
    lydian:     [0, 2, 4, 6, 7, 9, 11, 12],
    mixolydian: [0, 2, 4, 5, 7, 9, 10, 12],
    locrian:    [0, 1, 3, 5, 6, 8, 10, 12],
    pent_maj:   [0, 2, 4, 7, 9, 12],
    pent_min:   [0, 3, 5, 7, 10, 12],
    blues:      [0, 3, 5, 6, 7, 10, 12],
    wholetone:  [0, 2, 4, 6, 8, 10, 12],
    dim_wh:     [0, 2, 3, 5, 6, 8, 9, 11, 12],
    dim_hw:     [0, 1, 3, 4, 6, 7, 9, 10, 12],
    chromatic:  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  };
  const diatonicModes = new Set(['major', 'minor', 'harmonic', 'melodic', 'dorian', 'phrygian', 'lydian', 'mixolydian', 'locrian']);
  const cKeySigModes = new Set(['blues', 'wholetone', 'dim_wh', 'dim_hw', 'chromatic']);

  const testInsts = ['clarinet', 'flute', 'trumpet', 'altosax', 'bassoon', 'bells'];
  const allPatterns = Object.keys(BF.PATTERNS);
  for (const instId of testInsts) {
    const ins = BF.BY_ID[instId];
    for (const st of BF.SCALE_TYPES) {
      const wk = BF.writtenKeyFor(instId, 'Bb', st.id);
      check(!!wk && !!wk.written && !!wk.keySig, `${instId} ${st.id} writtenKeyFor valid`);
      if (cKeySigModes.has(st.id)) {
        check(wk.keySig === 'C', `${instId} ${st.id} uses C keySig (got ${wk.keySig})`);
      }
      const oct1 = BF.scaleFor(instId, 'Bb', st.id, 'oct1');
      const expInt = expectedAscIntervals[st.id];
      const ascLen = expInt.length;
      check(oct1.length === ascLen * 2 - 1, `${instId} ${st.id} oct1 length is ${ascLen * 2 - 1}`);
      const tonic = oct1[0].writtenMidi;
      const gotAsc = oct1.slice(0, ascLen).map(n => n.writtenMidi - tonic);
      check(JSON.stringify(gotAsc) === JSON.stringify(expInt),
        `${instId} ${st.id} ascending intervals match (${gotAsc.join(',')})`);
      if (diatonicModes.has(st.id)) {
        const letters = new Set(oct1.slice(0, 7).map(n => BF.parseNoteStep(n.note).letter));
        check(letters.size === 7, `${instId} ${st.id} spells 7 distinct diatonic letters`);
      }
      if (instId === 'bells') {
        check(oct1.every((n, i) => n.entry && n.entry.stick === (i % 2 === 0 ? 'R' : 'L')),
          `bells ${st.id} alternates R/L sticking`);
      }
      for (const pat of allPatterns) {
        const seq = BF.scaleFor(instId, 'Bb', st.id, pat);
        check(seq.length > 0 && seq.every(n => {
          const p = BF.parseNoteStep(n.note);
          return !!p && p.midi === n.writtenMidi && n.soundingMidi === n.writtenMidi + ins.t && n.entry && Array.isArray(n.entry.keys);
        }), `${instId} ${st.id} ${pat} produces valid notes & entries`);
      }
    }
  }

  // Modal & key signature accuracy checks (flute = concert C, so concertKey === written)
  check(BF.writtenKeyFor('flute', 'C', 'dorian').keySig === 'Bb', 'C Dorian keySig is Bb');
  check(BF.writtenKeyFor('flute', 'C', 'phrygian').keySig === 'Ab', 'C Phrygian keySig is Ab');
  check(BF.writtenKeyFor('flute', 'C', 'lydian').keySig === 'G', 'C Lydian keySig is G');
  check(BF.writtenKeyFor('flute', 'C', 'mixolydian').keySig === 'F', 'C Mixolydian keySig is F');
  check(BF.writtenKeyFor('flute', 'C', 'locrian').keySig === 'Db', 'C Locrian keySig is Db');
  check(BF.writtenKeyFor('flute', 'D', 'dorian').keySig === 'C', 'D Dorian keySig is C');
  check(BF.writtenKeyFor('flute', 'E', 'phrygian').keySig === 'C', 'E Phrygian keySig is C');
  check(BF.writtenKeyFor('flute', 'F', 'lydian').keySig === 'C', 'F Lydian keySig is C');
  check(BF.writtenKeyFor('flute', 'G', 'mixolydian').keySig === 'C', 'G Mixolydian keySig is C');
  check(BF.writtenKeyFor('flute', 'B', 'locrian').keySig === 'C', 'B Locrian keySig is C');
  check(BF.writtenKeyFor('flute', 'Bb', 'pent_maj').keySig === 'Bb', 'Bb Major Pentatonic keySig is Bb');
  check(BF.writtenKeyFor('flute', 'G', 'pent_min').keySig === 'Bb', 'G Minor Pentatonic keySig is relative major Bb');
  check(BF.writtenKeyFor('flute', 'C', 'harmonic').keySig === 'Eb', 'C Harmonic Minor keySig is relative major Eb');
  check(BF.writtenKeyFor('flute', 'C', 'melodic').keySig === 'Eb', 'C Melodic Minor keySig is relative major Eb');

  // Melodic minor ascending (raised 6th & 7th) vs descending (natural minor)
  const cMel = BF.scaleFor('clarinet', 'Bb', 'melodic', 'oct1').map(n => n.note);
  check(JSON.stringify(cMel) === JSON.stringify([
    'C4', 'D4', 'Eb4', 'F4', 'G4', 'A4', 'B4', 'C5',
    'Bb4', 'Ab4', 'G4', 'F4', 'Eb4', 'D4', 'C4',
  ]), `C melodic minor asc vs desc (${cMel.join(' ')})`);

  const gsMel = BF.scaleFor('clarinet', 'Gb', 'melodic', 'oct1').map(n => n.note);
  check(gsMel[5] === 'E#5' && gsMel[6] === 'F##5' && gsMel[8] === 'F#5' && gsMel[9] === 'E5',
    `G# melodic minor raises E#/F## ascending and lowers F#/E descending (${gsMel.join(' ')})`);

  // 2-octave all-state melodic minor raises asc in both octaves & lowers desc in both octaves
  const aMel2 = BF.scaleFor('flute', 'A', 'melodic', 'allstate');
  if (aMel2.length === 29) {
    const t0 = aMel2[0].writtenMidi;
    const asc2 = aMel2.slice(0, 15).map(n => n.writtenMidi - t0);
    const desc2 = aMel2.slice(14).map(n => n.writtenMidi - t0);
    check(asc2[5] === 9 && asc2[6] === 11 && asc2[12] === 21 && asc2[13] === 23, '2-oct melodic minor raises 6th & 7th in both ascending octaves');
    check(desc2[1] === 22 && desc2[2] === 20 && desc2[8] === 10 && desc2[9] === 8, '2-oct melodic minor lowers 7th & 6th in both descending octaves');
  }

  // Chromatic scale uses sharps ascending and flats descending (matching pattern === 'chrom')
  const chromMode = BF.scaleFor('clarinet', 'Bb', 'chromatic', 'oct1').map(n => n.note);
  const chromPat  = BF.scaleFor('clarinet', 'Bb', 'major', 'chrom').map(n => n.note);
  check(JSON.stringify(chromMode) === JSON.stringify(chromPat),
    'chromatic scale oct1 matches pattern === chrom (sharps asc, flats desc)');
}

// Reverse Lookup was removed from the Fingering Chart
check(BF.reverseLookup === undefined, 'reverseLookup removed');

// Horn & trombone without a trigger: no fingering uses T, the high horn notes use the F side, no T key drawn
for (const tid of ['horn', 'trombone']) {
  const all = BF.allNotesFor(tid), plain = BF.allNotesFor(tid, { trigger: false });
  check(plain.length === all.length && plain.every(n => !n.entry.keys.includes('T') && n.entry.alts.every(a => !a.keys.includes('T'))), `${tid} no-trigger chart never uses the trigger`);
  check(!BF.renderFingeringSVG(tid, [], { trigger: false }).includes('>T<') && BF.renderFingeringSVG(tid, []).includes('>T<'), `${tid} no-trigger diagram has no trigger key`);
}
check(sameKeys(BF.allNotesFor('horn', { trigger: false }).find(n => n.writtenMidi === 69).entry.keys, ['1', '2']), 'single F horn A4 is 1-2');
check(BF.allNotesFor('horn', { trigger: false }).every(n => !/\bT\b/.test(n.entry.label)), 'single F horn labels never say T');

// Horn Bb-side alternates land on the right note (Bb horn open notes written F3, C4, F4, A4, C5; valves 1=2, 2=1, 3=3 half steps)
{
  const hornAlt = m => BF.allNotesFor('horn').find(n => n.writtenMidi === m).entry.alts.find(a => a.keys.includes('T')).keys;
  check(sameKeys(hornAlt(54), ['T', '1', '2', '3']), 'horn F#3 Bb side is T 1-2-3');
  check(sameKeys(hornAlt(55), ['T', '1', '3']), 'horn G3 Bb side is T 1-3');
  check(sameKeys(hornAlt(66), ['T', '1', '2']), 'horn F#4 Bb side is T 1-2');
}

// Chromatic scales keep the tonic's key name; bells scale labels follow the key
{
  for (const mode of ['major', 'chromatic']) {
    const ch = BF.scaleFor('flute', 'Bb', mode, mode === 'major' ? 'chrom' : 'oct1').map(n => n.note);
    check(/^Bb/.test(ch[0]) && /^Bb/.test(ch[12]) && /^Bb/.test(ch[ch.length - 1]) && ch.includes('C#5'), `Concert Bb chromatic (${mode}) starts, peaks and ends on Bb, sharps going up`);
  }
  const fs = BF.scaleFor('altosax', 'A', 'major', 'chrom').map(n => n.note);   // written F#
  check(/^F#/.test(fs[0]) && /^F#/.test(fs[fs.length - 1]), 'F# chromatic ends on F#, not Gb');
  const g = BF.scaleFor('bells', 'G', 'major', 'oct1');
  check(g.some(n => /^F#/.test(n.entry.label)) && !g.some(n => /^Gb/.test(n.entry.label)), 'bells G major labels say F#, not Gb');
}

// Euphonium & tuba 3-valve vs 4-valve fingerings and diagrams
for (const bid of ['euph', 'tuba']) {
  const sh = bid === 'tuba' ? -12 : 0;
  const by = valves => Object.fromEntries(BF.allNotesFor(bid, { valves }).map(n => [n.writtenMidi, n.entry]));
  const v3 = by(3), v4 = by(4);
  check(sameKeys(v3[41 + sh].keys, ['1', '3']) && sameKeys(v3[40 + sh].keys, ['1', '2', '3']), `${bid} 3-valve uses 1-3 and 1-2-3`);
  check(sameKeys(v4[41 + sh].keys, ['4']) && sameKeys(v4[40 + sh].keys, ['2', '4']) && sameKeys(v4[48 + sh].keys, ['4']) && sameKeys(v4[47 + sh].keys, ['2', '4']), `${bid} 4-valve uses compensating 4 and 2-4`);
  check(Object.values(v3).every(en => !en.keys.includes('4') && en.alts.every(a => !a.keys.includes('4'))), `${bid} 3-valve chart never uses valve 4`);
  // Count outlined circles only: each key also has a soft shadow circle under it.
  const valveCount = svg => svg.split('<circle').slice(1).filter(c => c.split('>')[0].includes('stroke=')).length;
  check(valveCount(BF.renderFingeringSVG(bid, [], { valves: 3 })) === 3, `${bid} 3-valve diagram draws 3 valves`);
  check(valveCount(BF.renderFingeringSVG(bid, [], { valves: 4 })) === 4, `${bid} 4-valve diagram draws 4 valves`);
  check(BF.keyLegendFor(bid, { valves: 3 }).length === 3 && BF.keyLegendFor(bid, { valves: 4 }).length === 4, `${bid} legend follows valve count`);
}

// Enharmonic spelling for the chart
{
  const fl = BF.allNotesFor('clarinet', { spelling: 'flat' }).find(n => n.writtenMidi === 66);
  const sh = BF.allNotesFor('clarinet', { spelling: 'sharp' }).find(n => n.writtenMidi === 66);
  check(fl.note === 'Gb4' && fl.enharm === 'F#4' && sh.note === 'F#4' && sh.enharm === 'Gb4', 'allNotesFor spelling toggle + enharm');
  check(BF.allNotesFor('clarinet').find(n => n.writtenMidi === 67).enharm === '', 'natural notes have no enharmonic');
}

// Legend codes match the labels drawn on the diagram exactly, and every key id is drawn.
for (const ins of BF.INSTRUMENTS) {
  if (ins.id === 'bells' || ins.id === 'bassguitar') continue;
  const leg = BF.keyLegendFor(ins.id);
  const svg = BF.renderFingeringSVG(ins.id, [], { interactive: true });
  const drawn = new Set([...svg.matchAll(/data-key="([^"]+)"[^>]*>(?:<title>[^<]*<\/title>)?(?:<[^t][^>]*>)+<text[^>]*>([^<]*)<\/text>/g)].map(m => m[1] + '=' + m[2]));
  for (const item of leg) {
    check(!!item.keyId, `${ins.id} legend ${item.code} has keyId`);
    check(drawn.has(item.keyId + '=' + item.code),`${ins.id} legend ${item.keyId} label "${item.code}" matches the diagram`);
  }
}

// Print/legend extras never leak: no pad drawn without a legend entry
for (const ins of BF.INSTRUMENTS) {
  if (ins.id === 'bells' || ins.id === 'bassguitar') continue;
  const ids = new Set(BF.keyLegendFor(ins.id).map(i => i.keyId));
  const svg = BF.renderFingeringSVG(ins.id, [], { interactive: true });
  for (const m of svg.matchAll(/data-key="([^"]+)"/g)) check(ids.has(m[1]), `${ins.id} drawn key ${m[1]} is in the legend`);
}

// Verify every instrument's SVG renders cleanly and exposes every key ID referenced in its chart
for (const ins of BF.INSTRUMENTS) {
  const notes = BF.allNotesFor(ins.id);
  const interactiveSvg = BF.renderFingeringSVG(ins.id, notes[0].entry.keys, { interactive: true, showDiff: true, prevKeys: notes[1]?.entry.keys || [], stick: 'R' });
  check(interactiveSvg.startsWith('<svg') && interactiveSvg.endsWith('</svg>'), `${ins.id} renderFingeringSVG valid`);
  const keySet = new Set();
  notes.forEach(n => {
    n.entry.keys.forEach(k => keySet.add(k));
    (n.entry.alts || []).forEach(a => a.keys.forEach(k => keySet.add(k)));
  });
  for (const k of keySet) {
    check(interactiveSvg.includes(`data-key="${k}"`), `${ins.id} SVG includes interactive key ${k}`);
  }
}

// 5. Syntax & runtime smoke-check of web/band-audio.js
{
  const audioSrc = readFile('web/band-audio.js');
  check(!!audioSrc, 'web/band-audio.js exists');
  if (audioSrc) {
    new Function(audioSrc);
    const filterPeaks = [];
    let oscStarts = 0;
    const noopNode = () => ({
      gain: { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} },
      frequency: {
        value: 0,
        setValueAtTime() {},
        linearRampToValueAtTime(v) { filterPeaks.push(v); },
        exponentialRampToValueAtTime() {},
      },
      detune: { value: 0 },
      Q: { value: 0 },
      threshold: { value: 0 }, knee: { value: 0 }, ratio: { value: 0 }, attack: { value: 0 }, release: { value: 0 },
      playbackRate: { value: 1 },
      connect() { return this; }, disconnect() {}, start() { oscStarts++; }, stop() {}, setPeriodicWave() {},
    });
    const fetchCalls = [];
    const mockFetch = url => {
      fetchCalls.push(url);
      return Promise.resolve({ arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) });
    };
    const mockWin = {
      MIDI: {
        Soundfont: {
          acoustic_grand_piano: { C4: 'data:piano-C4', D4: 'data:piano-D4', E4: 'data:piano-E4' },
        },
      },
      AudioContext: function () {
        return {
          currentTime: 0, sampleRate: 44100, state: 'running',
          destination: {},
          resume: () => Promise.resolve(),
          createGain: noopNode, createDynamicsCompressor: noopNode,
          createOscillator: noopNode, createBiquadFilter: noopNode,
          createBufferSource: noopNode, createPeriodicWave: () => ({}),
          createBuffer: (ch, len, sr) => ({ sampleRate: sr, getChannelData: () => new Float32Array(len) }),
          decodeAudioData: (_ab, res) => res({ sampleRate: 44100, getChannelData: () => new Float32Array(64) }),
        };
      },
    };
    const timers = [];
    new Function('window', 'document', 'fetch', 'setTimeout', 'clearTimeout', audioSrc)(
      mockWin, document, mockFetch, (fn) => { timers.push(fn); return timers.length; }, () => {}
    );
    const BA = mockWin.BAND_AUDIO;
    check(!!BA && typeof BA.playNote === 'function' && typeof BA.preloadScale === 'function' && typeof BA.playVocabDemo === 'function', 'BAND_AUDIO exports including preloadScale');

    BA.setTimbre('piano');
    check(BA.getTimbre() === 'piano', 'setTimbre/getTimbre');
    const preP = BA.preloadScale([60, 62, 64, 60], 'clarinet');
    check(preP && typeof preP.then === 'function' && fetchCalls.length === 3, 'preloadScale deduplicates and fetches every scale note');

    const beforePlayOsc = oscStarts;
    BA.playNote(60, { inst: 'clarinet', dur: 0.3 });
    check(oscStarts === beforePlayOsc, 'piano mode awaits buffer decode instead of falling back to synth mid-scale');

    BA.setTimbre('instrument');
    filterPeaks.length = 0;
    BA.playNote(29, { inst: 'tuba', dur: 0.3 }); // ~43.65 Hz * 3.8 ≈ 166 Hz
    const tubaPeak = filterPeaks[filterPeaks.length - 1];
    filterPeaks.length = 0;
    BA.playNote(28, { inst: 'bassguitar', dur: 0.3 }); // ~41.2 Hz * 5.2 ≈ 214 Hz
    const bassPeak = filterPeaks[filterPeaks.length - 1];
    filterPeaks.length = 0;
    BA.playNote(84, { inst: 'flute', dur: 0.3 }); // ~1046.5 Hz * 4.5 ≈ 4709 Hz
    const flutePeak = filterPeaks[filterPeaks.length - 1];
    check(tubaPeak > 100 && tubaPeak < 300 && bassPeak > 150 && bassPeak < 350 && flutePeak > 3500, `pitch-uniform lowpass filter (tuba=${Math.round(tubaPeak)}Hz, bassguitar=${Math.round(bassPeak)}Hz, flute=${Math.round(flutePeak)}Hz)`);

    check(BA.toggleDrone(true, 'Bb') === true && BA.isDroneOn() === true, 'toggleDrone on');
    check(BA.toggleDrone(false) === false && BA.isDroneOn() === false, 'toggleDrone off');
    const demos = ['pp', 'p', 'mp', 'mf', 'f', 'ff', 'cresc', 'decresc', 'sfz', 'fp', 'largo', 'adagio', 'andante', 'moderato', 'allegro', 'presto', 'rit', 'accel', 'atempo', 'staccato', 'legato', 'accent', 'tenuto', 'fermata', 'trans_bb', 'trans_eb', 'trans_f'];
    demos.forEach(d => BA.playVocabDemo(d));
    ['ok', 'bad', 'win', 'tick'].forEach(k => BA.playFeedback(k));
    BA.stopAll();
    check(true, 'all 27 vocab demos + 4 feedback sounds + stopAll ran cleanly');
  }
}

print(`band-fingerings: ${passed} passed, ${failed} failed`);
if (failed > 0) throw new Error(`${failed} test(s) failed`);
