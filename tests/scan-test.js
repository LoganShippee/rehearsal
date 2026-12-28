'use strict';
// Automated tests for Rehearsal Scan & Fix score model, flags, tap mapper, history, and save gate.
// Runs under macOS JavaScriptCore with zero external dependencies:
//   /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc tests/scan-test.js

let passed = 0;
let failed = 0;

function check(name, cond, detail) {
  if (cond) {
    passed++;
  } else {
    failed++;
    print(`FAIL: ${name}${detail ? ' — ' + detail : ''}`);
  }
}

function approx(a, b, eps) {
  return Math.abs(a - b) <= (eps || 1e-6);
}

function tryRead(path) {
  try { return readFile(path); } catch (e) { return null; }
}

const SCAN_UI_MODULES = [
  'web/scan-ui-helpers.js',
  'web/scan-ui-popovers.js',
  'web/scan-ui-bar-popovers.js',
  'web/scan-ui-save.js',
  'web/scan-ui-live-model.js',
  'web/scan-ui-live-preview.js',
  'web/scan-ui-live-qc.js',
  'web/scan-ui-live-screen.js',
  'web/scan-ui-flags.js',
  'web/scan-ui.js'
];

function readScanUiSources() {
  return SCAN_UI_MODULES.map(p => tryRead(p) || '').join('\n');
}

print('==== scan-test');

// 1. Syntax-check Scan & Fix scripts
const requiredScripts = ['web/scan-model.js', 'web/scan-wordlist.js', 'web/scan-consensus.js', 'web/scan-flags.js', 'web/scan-preflight.js', 'web/scan-layout.js', 'web/scan-page-layout.js', 'web/scan-page-fit.js'];
const optionalScripts = ['web/scan-client.js', ...SCAN_UI_MODULES];

for (const f of requiredScripts) {
  const src = tryRead(f);
  check(`required script exists: ${f}`, src !== null);
  if (src !== null) {
    try {
      new Function(src);
      check(`syntax ok: ${f}`, true);
    } catch (e) {
      check(`syntax ok: ${f}`, false, String(e));
    }
  }
}

for (const f of optionalScripts) {
  const src = tryRead(f);
  if (src !== null) {
    try {
      new Function(src);
      check(`syntax ok: ${f}`, true);
    } catch (e) {
      check(`syntax ok: ${f}`, false, String(e));
    }
  }
}

// Load scan-model.js, scan-wordlist.js, scan-consensus.js, and scan-flags.js into global scope
load('tests/load-scan-model.js');
if (typeof sfIsKnownChoirWord === 'undefined') load('web/scan-wordlist.js');
if (typeof sfAnalyzeCrossPartConsensus === 'undefined') load('web/scan-consensus.js');
load('web/scan-flags.js');
load('web/scan-preflight.js');

// Verify required global API exports
const requiredGlobals = [
  'sfParseMusicXml', 'sfUnzipMxlSync', 'sfParseMxl', 'sfParseScoreInput',
  'sfExportMusicXml', 'sfExportMxl', 'sfModelToPlaybackScore', 'sfFindEntry',
  'sfEditPitchDiatonic', 'sfEditPitchSemitone', 'sfEditDuration', 'sfToggleDot',
  'sfDeleteOrMakeRest', 'sfToggleAccidental', 'sfCanTieNext', 'sfToggleTie', 'sfRemoveTie',
  'sfRestToNote', 'sfSetPitchLetter', 'sfEditPitchOctave', 'sfRespellEnharmonic', 'sfInsertAfter',
  'sfGetNoteLyric', 'sfSetNoteLyric', 'sfAddDirectionText', 'sfGetDirectionText', 'sfEditDirectionText',
  'sfRemoveEntry', 'sfGetAdjacentEntryId',
  'sfNormalizeMusicalMarkings', 'sfClearPartMeasure', 'sfToggleSpoken',
  'sfPartNameAliasMatch', 'sfMergeParts', 'sfMergeSplitParts',
  'sfCopyMeasures', 'sfPasteMeasures',
  'sfCopyStaves', 'sfPasteStaves',
  'sfGetNextEntryAfterDelete',
  'sfGetMeasureGaps', 'sfFillGapWithRests', 'sfRemoveGap',
  'sfGetLyricPlacement', 'sfSetLyricPlacement', 'sfGetDirectionPlacement', 'sfSetDirectionPlacement',
  'sfSwapMeasureVoices', 'sfNormalizeStaffVoices', 'sfMoveEntryToVoice',
  'sfStaffStepToPitch', 'sfPlaceNoteAt', 'sfStackChordNote',
  'sfCleanOcrLyrics', 'sfAlignPartSignatures', 'sfSuggestRhythmFixes', 'sfApplyRhythmFix',
  'sfFilterScoreByMode', 'sfGetHeaderTexts', 'sfRemoveHeaderText', 'sfClearHeaderCredits',
  'sfExtractMeasureBoxes',
  'sfGetEffectiveTimeSig', 'sfSetMeasureTimeSig', 'sfRemoveMeasureTimeSig', 'sfSuggestTimeSigChanges', 'sfAutoInferTimeSigChanges',
  'sfDeleteMeasure', 'sfInsertMeasure', 'sfMergeMeasures', 'sfDetectSplitMeasures', 'sfAppendPageToModel', 'sfSyncMeasureBarlines',
  'sfGetMeasureRoadmap', 'sfSetMeasureEnding', 'sfSetMeasureRoadmapMark', 'sfClearMeasureRoadmap',
  'sfGetMeasureTempo', 'sfSetMeasureTempo', 'sfRemoveMeasureTempo',
  'sfGetEffectiveKeySig', 'sfSetMeasureKeySig', 'sfRemoveMeasureKeySig',
  'sfGetMeasureClefChanges', 'sfRemoveMeasureClef',
  'sfCloneModel', 'SfHistory', 'sfBuildTapMap',
  'SF_INSTRUMENT_RANGES', 'sfDetectInstrument', 'sfAnalyzeFlags', 'SfSaveGate',
  'SF_CHOIR_WORDLIST', 'sfIsKnownChoirWord',
  'sfDetectChoirPart', 'sfGetChoirVoiceRange',
  'sfRuleTenorOctaveClef', 'sfRuleChoirVoiceRange',
  'sfRuleVocalLeaps', 'sfRuleLyricChecks', 'sfRuleVoiceCrossing',
  'sfAnalyzeCrossPartConsensus', 'sfCompareOcrRuns',
  'sfDefaultScanHints', 'sfNormalizeScanHints', 'sfHasCustomHints',
  'sfParsePageRange', 'sfFormatPageRange', 'sfRenderPreflightScreen', 'sfSummarizePageForFeed'
];
for (const g of requiredGlobals) {
  let exists = false;
  try { exists = eval('typeof ' + g) !== 'undefined'; } catch (e) { exists = false; }
  check(`global exported: ${g}`, exists);
}

// Helper to build minimal MusicXML fixtures quickly
function makeXml(measuresBody, opts) {
  const o = opts || {};
  const partName = o.partName || 'Bb Trumpet 1';
  const fifths = o.fifths != null ? o.fifths : 0;
  const beats = o.beats != null ? o.beats : 4;
  const beatType = o.beatType != null ? o.beatType : 4;
  const clefSign = o.clefSign || 'G';
  const clefLine = o.clefLine || (clefSign === 'F' ? 4 : 2);
  const divs = o.divisions || 4;
  const transposeXml = o.transpose
    ? `<transpose><diatonic>${o.transpose.diatonic || 0}</diatonic><chromatic>${o.transpose.chromatic || 0}</chromatic></transpose>`
    : '';
  const attrs = `<attributes><divisions>${divs}</divisions><key><fifths>${fifths}</fifths></key><time><beats>${beats}</beats><beat-type>${beatType}</beat-type></time><clef><sign>${clefSign}</sign><line>${clefLine}</line></clef>${transposeXml}</attributes>`;
  const ms = measuresBody.map((body, idx) => {
    const num = (o.firstMeasureNumber != null && idx === 0) ? o.firstMeasureNumber : String(idx + 1);
    const imp = (o.firstImplicit && idx === 0) ? ' implicit="yes"' : '';
    return `<measure number="${num}"${imp}>${idx === 0 ? attrs : ''}${body}</measure>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <work><work-title>${o.title || 'Test'}</work-title></work>
  <part-list><score-part id="P1"><part-name>${partName}</part-name></score-part></part-list>
  <part id="P1">${ms}</part>
</score-partwise>`;
}

// =========================================================================
// 2. Parser, Mutations, XML & .mxl ZIP Round-Trip (using real band fixture)
// =========================================================================
const bandXml = tryRead('tests/fixtures/scan-band-part.musicxml');
check('band fixture exists', bandXml !== null && bandXml.length > 500);

const bandModel = sfParseMusicXml(bandXml);
check('band workTitle parsed', bandModel.workTitle === 'March of the Lions');
check('band composer parsed', bandModel.composer === 'Rehearsal Band Fixture');
check('band part count == 1', bandModel.parts.length === 1);
check('band part name parsed', bandModel.parts[0].name === 'Bb Trumpet 1');
check('band transpose parsed (-2 chromatic)', bandModel.parts[0].transpose.chromatic === -2 && bandModel.parts[0].transpose.diatonic === -1);
check('band measure count == 12', bandModel.parts[0].measures.length === 12);
check('band tempo parsed (116)', bandModel.parts[0].measures[0].tempos.length === 1 && bandModel.parts[0].measures[0].tempos[0].bpm === 116);
check('band forward repeat on M5 (idx 4)', bandModel.parts[0].measures[4].repeats.fwd === true);
check('band 1st ending + backward repeat on M8 (idx 7)',
  bandModel.parts[0].measures[7].repeats.back === 2 &&
  Array.isArray(bandModel.parts[0].measures[7].repeats.ending) &&
  bandModel.parts[0].measures[7].repeats.ending[0] === 1 &&
  bandModel.parts[0].measures[7].repeats.endClose === true);
check('band 2nd ending on M9 (idx 8)',
  Array.isArray(bandModel.parts[0].measures[8].repeats.ending) &&
  bandModel.parts[0].measures[8].repeats.ending[0] === 2);

// Check soundingMidi reflects Bb trumpet transposition (-2 semitones)
const m1Notes = bandModel.parts[0].measures[0].entries.filter(e => e.kind === 'note');
check('M1 has 4 notes', m1Notes.length === 4);
check('M1 note 0 written C4=60, sounding Bb3=58', m1Notes[0].midi === 60 && m1Notes[0].soundingMidi === 58);

// Playback score conversion before edits
const bandPlayback = sfModelToPlaybackScore(bandModel);
check('playback score has 12 written measures', bandPlayback.measures.length === 12);
check('playback score has repeats unrolled (15 played bars)', bandPlayback.hasRepeats === true && bandPlayback.perf.length === 15);
check('playback score tempo == 116', bandPlayback.tempos[0].bpm === 116 && bandPlayback.ptempos[0].bpm === 116);
check('playback first event sounding midi == 58', bandPlayback.events[0].midi === 58);

// Test all 6 edit mutations on a cloned model
const edited = sfCloneModel(bandModel);
const n0Id = m1Notes[0].id; // C4 quarter
const n1Id = m1Notes[1].id; // E4 quarter
const n2Id = m1Notes[2].id; // G4 quarter
const n3Id = m1Notes[3].id; // C5 quarter

// 2a. Diatonic step up/down
const rDiaUp = sfEditPitchDiatonic(edited, n0Id, 1);
check('diatonic +1 C4 -> D4', rDiaUp.ok && rDiaUp.changed && rDiaUp.entry.step === 'D' && rDiaUp.entry.octave === 4 && rDiaUp.entry.midi === 62 && rDiaUp.entry.soundingMidi === 60);
const rDiaDown = sfEditPitchDiatonic(edited, n0Id, -2);
check('diatonic -2 D4 -> B3', rDiaDown.ok && rDiaDown.changed && rDiaDown.entry.step === 'B' && rDiaDown.entry.octave === 3 && rDiaDown.entry.midi === 59 && rDiaDown.entry.soundingMidi === 57);

// 2b. Chromatic semitone up/down
const rSemiUp = sfEditPitchSemitone(edited, n1Id, 1);
check('semitone +1 E4 -> F4 (midi 65)', rSemiUp.ok && rSemiUp.changed && rSemiUp.entry.midi === 65 && rSemiUp.entry.step === 'F' && rSemiUp.entry.accidental === null);
const rSemiUp2 = sfEditPitchSemitone(edited, n1Id, 1);
check('semitone +1 F4 -> F#4 (midi 66, sharp)', rSemiUp2.ok && rSemiUp2.changed && rSemiUp2.entry.midi === 66 && rSemiUp2.entry.step === 'F' && rSemiUp2.entry.alter === 1 && rSemiUp2.entry.accidental === 'sharp');
const rSemiDown = sfEditPitchSemitone(edited, n1Id, -1);
check('semitone -1 F#4 -> F4 (midi 65)', rSemiDown.ok && rSemiDown.changed && rSemiDown.entry.midi === 65);

// 2c. Toggle accidental (sharp, flat, natural, none, cycle)
const rAccSharp = sfToggleAccidental(edited, n2Id, 'sharp');
check('accidental sharp on G4 -> G#4 (midi 68)', rAccSharp.ok && rAccSharp.entry.alter === 1 && rAccSharp.entry.accidental === 'sharp' && rAccSharp.entry.midi === 68);
const rAccFlat = sfToggleAccidental(edited, n2Id, 'flat');
check('accidental flat on G4 -> Gb4 (midi 66)', rAccFlat.ok && rAccFlat.entry.alter === -1 && rAccFlat.entry.accidental === 'flat' && rAccFlat.entry.midi === 66);
const rAccNat = sfToggleAccidental(edited, n2Id, 'natural');
check('accidental natural on G4 -> G4 (midi 67)', rAccNat.ok && rAccNat.entry.alter === 0 && rAccNat.entry.accidental === 'natural' && rAccNat.entry.midi === 67);
const rAccNone = sfToggleAccidental(edited, n2Id, 'none');
check('accidental none clears explicit accidental', rAccNone.ok && rAccNone.entry.alter === 0 && rAccNone.entry.accidental === null && rAccNone.entry.midi === 67);
const rAccCycle = sfToggleAccidental(edited, n2Id, 'cycle');
check('accidental cycle none -> sharp', rAccCycle.ok && rAccCycle.entry.accidental === 'sharp' && rAccCycle.entry.alter === 1);

// 2d. Duration change + divisions rescaling + stale beam stripping
// Measure 7 (index 6) has two beamed 8th notes at end; change first beamed 8th to dotted 16th (requires divisions 4 -> 8)
const m7Notes = edited.parts[0].measures[6].entries.filter(e => e.kind === 'note');
const beamed8th = m7Notes[3];
check('M7 note 3 initially has <beam> in extraXml', beamed8th.extraXml.includes('<beam'));
const rDur = sfEditDuration(edited, beamed8th.id, '16th', true);
check('duration change to dotted 16th scales divisions to 8',
  rDur.ok && rDur.changed && edited.parts[0].measures[6].divisions === 8 &&
  rDur.entry.durationDivs === 3 && approx(rDur.entry.durationQ, 0.375) &&
  rDur.entry.type === '16th' && rDur.entry.dots === 1);
check('beams redrawn to match the new 16th after duration change, none left over',
  rDur.entry.extraXml.match(/<beam\b/g).length === 2 && rDur.entry.extraXml.includes('<beam number="1">begin</beam>') &&
  rDur.entry.extraXml.includes('<beam number="2">forward hook</beam>') && !rDur.entry.extraXml.includes('continue') &&
  m7Notes[4].extraXml.match(/<beam\b/g).length === 1 && m7Notes[4].extraXml.includes('<beam number="1">end</beam>'));
check('subsequent note onsetQ updated after duration change', approx(m7Notes[4].onsetQ, 3.375));

// 2e. Toggle dot (0 <-> 1)
const rDotOff = sfToggleDot(edited, beamed8th.id);
check('toggle dot 1 -> 0', rDotOff.ok && rDotOff.entry.dots === 0 && approx(rDotOff.entry.durationQ, 0.25));
const rDotOn = sfToggleDot(edited, beamed8th.id);
check('toggle dot 0 -> 1', rDotOn.ok && rDotOn.entry.dots === 1 && approx(rDotOn.entry.durationQ, 0.375));

// 2f. Make rest & delete (including chord base promotion)
const rMakeRest = sfDeleteOrMakeRest(edited, n3Id, 'rest');
check('make rest converts note to rest preserving duration',
  rMakeRest.ok && rMakeRest.changed && rMakeRest.entry.kind === 'rest' &&
  rMakeRest.entry.isRest === true && rMakeRest.entry.midi === null && approx(rMakeRest.entry.durationQ, 1));

// Chord base promotion test
const chordXml = makeXml([
  '<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>' +
  '<note><chord/><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>' +
  '<note><chord/><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>' +
  '<note><pitch><step>F</step><octave>4</octave></pitch><duration>12</duration><voice>1</voice><type>half</type><dot/></note>'
]);
const chordModel = sfParseMusicXml(chordXml);
const cNotes = chordModel.parts[0].measures[0].entries.filter(e => e.kind === 'note');
check('chord parsed with 1 base + 2 chord tones', !cNotes[0].isChord && cNotes[1].isChord && cNotes[2].isChord && approx(cNotes[2].onsetQ, 0) && approx(cNotes[3].onsetQ, 1));
const rDelBase = sfDeleteOrMakeRest(chordModel, cNotes[0].id, 'delete');
check('deleting chord base promotes E4 to non-chord base', rDelBase.ok && rDelBase.changed);
const cNotesAfter = chordModel.parts[0].measures[0].entries.filter(e => e.kind === 'note');
check('promoted chord retains E4 (base), G4 (chord), F4 at onsetQ=1',
  cNotesAfter.length === 3 &&
  cNotesAfter[0].step === 'E' && !cNotesAfter[0].isChord && approx(cNotesAfter[0].onsetQ, 0) &&
  cNotesAfter[1].step === 'G' && cNotesAfter[1].isChord && approx(cNotesAfter[1].onsetQ, 0) &&
  cNotesAfter[2].step === 'F' && approx(cNotesAfter[2].onsetQ, 1));

// Delete a note from M10 of edited bandModel
const m10Notes = edited.parts[0].measures[9].entries.filter(e => e.kind === 'note');
const rDelNote = sfDeleteOrMakeRest(edited, m10Notes[1].id, 'delete');
check('delete removes entry and recalculates later onsetQ',
  rDelNote.ok && edited.parts[0].measures[9].entries.filter(e => e.kind === 'note').length === 3 &&
  approx(edited.parts[0].measures[9].entries.filter(e => e.kind === 'note')[1].onsetQ, 1));

// 2g. Export MusicXML + .mxl ZIP -> Re-import and verify EVERYTHING survived
const exportedXml = sfExportMusicXml(edited);
const reXml = sfParseMusicXml(exportedXml);
check('XML round-trip preserves workTitle & composer', reXml.workTitle === 'March of the Lions' && reXml.composer === 'Rehearsal Band Fixture');
check('XML round-trip preserves 12 measures & measure numbers',
  reXml.parts[0].measures.length === 12 && reXml.parts[0].measures[11].number === '12');
check('XML round-trip preserves repeats, endings, tempo, transpose',
  reXml.parts[0].measures[4].repeats.fwd === true &&
  reXml.parts[0].measures[7].repeats.back === 2 &&
  reXml.parts[0].measures[8].repeats.ending[0] === 2 &&
  reXml.parts[0].measures[0].tempos[0].bpm === 116 &&
  reXml.parts[0].transpose.chromatic === -2);
const reM1 = reXml.parts[0].measures[0].entries.filter(e => e.kind === 'note' || e.kind === 'rest');
check('XML round-trip preserves edited pitch, accidental, rest',
  reM1[0].step === 'B' && reM1[0].octave === 3 &&
  reM1[2].step === 'G' && reM1[2].alter === 1 && reM1[2].accidental === 'sharp' &&
  reM1[3].kind === 'rest' && reM1[3].isRest === true);
// Crucial: verify M7 divisions=8 did NOT corrupt M8 durations (M8 must still total 4.0Q!)
const reM7 = reXml.parts[0].measures[6].entries.filter(e => e.kind === 'note');
const reM8 = reXml.parts[0].measures[7].entries.filter(e => e.kind === 'note' || e.kind === 'rest');
const reM8Sum = reM8.reduce((s, e) => s + e.durationQ, 0);
check('XML round-trip preserves M7 dotted 16th (0.375Q) AND M8 stays 4.0Q',
  approx(reM7[3].durationQ, 0.375) && reM7[3].dots === 1 && approx(reM8Sum, 4.0));

// Export .mxl ZIP and verify binary structure + spUnzip compatibility
const mxlBytes = sfExportMxl(edited);
check('.mxl export returns Uint8Array starting with PK',
  mxlBytes instanceof Uint8Array && mxlBytes[0] === 0x50 && mxlBytes[1] === 0x4b && mxlBytes.byteLength > 200);
const unzipped = sfUnzipMxlSync(mxlBytes);
check('.mxl contains META-INF/container.xml and score.musicxml',
  !!unzipped['META-INF/container.xml'] && !!unzipped['score.musicxml'] &&
  unzipped['score.musicxml'].method === 0);
const containerTxt = sfUtf8Decode(unzipped['META-INF/container.xml'].data);
check('container.xml points to score.musicxml', containerTxt.includes('full-path="score.musicxml"'));

// Verify exact compatibility with web/score.js spUnzip byte layout
{
  const buf = mxlBytes.buffer.slice(mxlBytes.byteOffset, mxlBytes.byteOffset + mxlBytes.byteLength);
  const dv = new DataView(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  const n = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const files = {};
  for (let k = 0; k < n; k++) {
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lho = dv.getUint32(p + 42, true);
    const name = sfUtf8Decode(new Uint8Array(buf, p + 46, nl)); p += 46 + nl + el + cl;
    const lnl = dv.getUint16(lho + 26, true), lel = dv.getUint16(lho + 28, true);
    files[name] = { method, data: new Uint8Array(buf, lho + 30 + lnl + lel, csize) };
  }
  check('score.js spUnzip algorithm extracts both .mxl entries cleanly',
    files['META-INF/container.xml'] && files['score.musicxml'] &&
    sfUtf8Decode(files['score.musicxml'].data).includes('<work-title>March of the Lions</work-title>'));
}

// =========================================================================
// 3. Auto-Flagging Consistency Engine (all 5 rules: positive & negative)
// =========================================================================

// Instrument detection
check('detect Bb Trumpet 1 -> trumpet', sfDetectInstrument('Bb Trumpet 1') === 'trumpet');
check('detect Bass Clarinet -> bass_clarinet (not clarinet)', sfDetectInstrument('Bass Clarinet') === 'bass_clarinet');
check('detect Bb Clarinet 2 -> clarinet', sfDetectInstrument('Bb Clarinet 2') === 'clarinet');
check('detect Baritone Saxophone -> bari_sax', sfDetectInstrument('Baritone Saxophone') === 'bari_sax');
check('detect Tenor Sax -> tenor_sax', sfDetectInstrument('Tenor Sax') === 'tenor_sax');
check('detect Alto Sax -> alto_sax', sfDetectInstrument('Alto Sax 1') === 'alto_sax');
check('detect Piccolo -> piccolo (not flute)', sfDetectInstrument('Piccolo') === 'piccolo');
check('detect Flute 1 -> flute', sfDetectInstrument('Flute 1') === 'flute');
check('detect French Horn -> french_horn', sfDetectInstrument('F Horn 1') === 'french_horn');
check('detect Euphonium -> euphonium', sfDetectInstrument('Euphonium') === 'euphonium');
check('detect Tuba -> tuba', sfDetectInstrument('Tuba') === 'tuba');
check('detect Glockenspiel -> mallets', sfDetectInstrument('Glockenspiel') === 'mallets');
check('detect unknown -> auto', sfDetectInstrument('Voice Part') === 'auto');

// Rule 1: duration_mismatch
{
  // Negative: valid 1-beat anacrusis pickup M0 + exact 4/4 M1 + whole-measure rest M2
  const negDurXml = makeXml([
    '<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>',
    '<note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>',
    '<note><rest measure="yes"/><duration>16</duration><voice>1</voice></note>'
  ], { firstMeasureNumber: '0', firstImplicit: true });
  const rNeg = sfAnalyzeFlags(sfParseMusicXml(negDurXml), { instrument: 'trumpet' });
  check('Rule 1 NEG: valid pickup + full bar + measure rest -> 0 duration flags',
    rNeg.measures.every(m => !m.findings.some(f => f.rule === 'duration_mismatch')));

  // Negative: whole rest in 3/4 time is valid
  const negWholeRest34 = makeXml([
    '<note><rest/><duration>12</duration><voice>1</voice><type>whole</type></note>',
    '<note><pitch><step>C</step><octave>5</octave></pitch><duration>12</duration><voice>1</voice><type>half</type><dot/></note>'
  ], { beats: 3, beatType: 4 });
  const rNeg34 = sfAnalyzeFlags(sfParseMusicXml(negWholeRest34), { instrument: 'trumpet' });
  check('Rule 1 NEG: whole rest in 3/4 -> 0 duration flags',
    rNeg34.measures.every(m => !m.findings.some(f => f.rule === 'duration_mismatch')));

  // Negative: grand-staff polyphonic secondary voice (2 beats) on same staff as complete voice (4 beats)
  const negPolyXml = makeXml([
    '<note><pitch><step>G</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><staff>1</staff></note>' +
    '<backup><duration>16</duration></backup>' +
    '<note><pitch><step>E</step><octave>4</octave></pitch><duration>8</duration><voice>2</voice><type>half</type><staff>1</staff></note>'
  ], { partName: 'Piano' });
  const rPoly = sfAnalyzeFlags(sfParseMusicXml(negPolyXml));
  check('Rule 1 NEG: transient secondary voice on same staff as complete voice -> 0 duration flags',
    !rPoly.measures[0].findings.some(f => f.rule === 'duration_mismatch'));

  // Positive: over-full pickup M0 (5 beats), under-full M1 (3 beats), over-full M2 (5 beats)
  const posDurXml = makeXml([
    '<note><pitch><step>G</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>' +
    '<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>',
    '<note><pitch><step>A</step><octave>4</octave></pitch><duration>12</duration><voice>1</voice><type>half</type><dot/></note>',
    '<note><pitch><step>B</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>' +
    '<note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>'
  ]);
  const rPos = sfAnalyzeFlags(sfParseMusicXml(posDurXml), { instrument: 'trumpet' });
  check('Rule 1 POS: over-full pickup M0 flagged', rPos.measures[0].findings.some(f => f.rule === 'duration_mismatch'));
  check('Rule 1 POS: under-full M1 flagged', rPos.measures[1].findings.some(f => f.rule === 'duration_mismatch'));
  check('Rule 1 POS: over-full M2 flagged', rPos.measures[2].findings.some(f => f.rule === 'duration_mismatch'));
}

// Rule 2: accidental_anomaly (only double accidentals and XML pitch/accidental contradictions)
{
  // Positive A: double-sharp flagged
  const posDouble = makeXml([
    '<note><pitch><step>F</step><alter>2</alter><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><accidental>double-sharp</accidental></note>'
  ], { fifths: 0 });
  check('Rule 2 POS: double-sharp flagged',
    sfAnalyzeFlags(sfParseMusicXml(posDouble), { instrument: 'trumpet' }).measures[0].findings.some(f => f.rule === 'accidental_anomaly'));

  // Positive B: contradictory written accidental vs pitch <alter>
  const posMismatch = makeXml([
    '<note><pitch><step>B</step><alter>-1</alter><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><accidental>sharp</accidental></note>'
  ], { fifths: 0 });
  check('Rule 2 POS: accidental sharp disagreeing with alter=-1 flagged',
    sfAnalyzeFlags(sfParseMusicXml(posMismatch), { instrument: 'trumpet' }).measures[0].findings.some(f => f.rule === 'accidental_anomaly'));

  // Negative A: courtesy/cautionary sharp matching G major key sig (fifths=1) is valid
  const negCourtesy = makeXml([
    '<note><pitch><step>F</step><alter>1</alter><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><accidental>sharp</accidental></note>' +
    '<note><pitch><step>G</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>'
  ], { fifths: 1 });
  check('Rule 2 NEG: courtesy sharp matching key sig -> 0 accidental flags',
    !sfAnalyzeFlags(sfParseMusicXml(negCourtesy), { instrument: 'trumpet' }).measures[0].findings.some(f => f.rule === 'accidental_anomaly'));

  // Negative B: repeated identical accidental in same measure (e.g. tied/tied-look or courtesy) -> 0 flags
  const negRepeat = makeXml([
    '<note><pitch><step>C</step><alter>1</alter><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><accidental>sharp</accidental></note>' +
    '<note><pitch><step>C</step><alter>1</alter><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><accidental>sharp</accidental></note>'
  ], { fifths: 0 });
  check('Rule 2 NEG: repeated identical sharp in same bar -> 0 accidental flags',
    !sfAnalyzeFlags(sfParseMusicXml(negRepeat), { instrument: 'trumpet' }).measures[0].findings.some(f => f.rule === 'accidental_anomaly'));

  // Negative C: chromatic sharp in flat key (fifths=-2) & flat in sharp key (fifths=+2) -> 0 flags
  const negClashFlatKey = makeXml([
    '<note><pitch><step>C</step><alter>1</alter><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><accidental>sharp</accidental></note>'
  ], { fifths: -2 });
  const negClashSharpKey = makeXml([
    '<note><pitch><step>B</step><alter>-1</alter><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><accidental>flat</accidental></note>'
  ], { fifths: 2 });
  check('Rule 2 NEG: chromatic sharp in Bb major (fifths=-2) -> 0 accidental flags',
    !sfAnalyzeFlags(sfParseMusicXml(negClashFlatKey), { instrument: 'trumpet' }).measures[0].findings.some(f => f.rule === 'accidental_anomaly'));
  check('Rule 2 NEG: chromatic flat in D major (fifths=+2) -> 0 accidental flags',
    !sfAnalyzeFlags(sfParseMusicXml(negClashSharpKey), { instrument: 'trumpet' }).measures[0].findings.some(f => f.rule === 'accidental_anomaly'));

  // Negative D: valid C# followed by C-natural in C major -> 0 flags
  const negAcc = makeXml([
    '<note><pitch><step>C</step><alter>1</alter><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><accidental>sharp</accidental></note>' +
    '<note><pitch><step>C</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><accidental>natural</accidental></note>'
  ], { fifths: 0 });
  check('Rule 2 NEG: C# then C-natural in C major -> 0 accidental flags',
    !sfAnalyzeFlags(sfParseMusicXml(negAcc), { instrument: 'trumpet' }).measures[0].findings.some(f => f.rule === 'accidental_anomaly'));
}

// Rule 3: out_of_range
{
  const posRange = makeXml([
    '<note><pitch><step>G</step><octave>6</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>' +
    '<note><pitch><step>C</step><octave>3</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>'
  ], { partName: 'Bb Trumpet 1' });
  const rOut = sfAnalyzeFlags(sfParseMusicXml(posRange));
  check('Rule 3 POS: G6 (too high) and C3 (too low) for Trumpet both flagged',
    rOut.measures[0].findings.filter(f => f.rule === 'out_of_range').length === 2);

  const negRange = makeXml([
    '<note><pitch><step>F</step><alter>1</alter><octave>3</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><accidental>sharp</accidental></note>' +
    '<note><pitch><step>C</step><octave>6</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>'
  ], { partName: 'Bb Trumpet 1' });
  check('Rule 3 NEG: F#3 and C6 within Bb Trumpet range -> 0 range flags',
    !sfAnalyzeFlags(sfParseMusicXml(negRange)).measures[0].findings.some(f => f.rule === 'out_of_range'));

  // Auto clef-based fallback (Bass clef F4: range 33..67)
  const posBassClef = makeXml([
    '<note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>'
  ], { partName: 'Mystery Low Part', clefSign: 'F', clefLine: 4 });
  check('Rule 3 POS: auto bass-clef fallback flags C5 (midi 72)',
    sfAnalyzeFlags(sfParseMusicXml(posBassClef), { instrument: 'auto' }).measures[0].findings.some(f => f.rule === 'out_of_range'));
}

// Rule 4: rhythm_density_anomaly
{
  const twoHalfs = '<note><pitch><step>G</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>' +
    '<note><pitch><step>A</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>';
  const sixteen16ths = Array(16).fill('<note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>16th</type></note>').join('');
  const posDenseXml = makeXml([twoHalfs, twoHalfs, sixteen16ths, twoHalfs, twoHalfs]);
  const rDense = sfAnalyzeFlags(sfParseMusicXml(posDenseXml), { instrument: 'trumpet' });
  check('Rule 4 POS (dense): 16-note spike surrounded by 2-note bars noted as an optional check only',
    rDense.measures[2].findings.some(f => f.rule === 'rhythm_density_anomaly' && f.advisory === true && f.weight === 0));

  const fourQuarters = Array(4).fill('<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>').join('');
  const eight8ths = Array(8).fill('<note><pitch><step>G</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type></note>').join('');
  const halfPhraseEnd = '<note><pitch><step>G</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>' +
    '<note><rest/><duration>8</duration><voice>1</voice><type>half</type></note>';
  const sparseEighthDropout = '<note><pitch><step>G</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type></note>' +
    '<note><rest/><duration>14</duration><voice>1</voice><type>half</type><dot/><dot/></note>';
  const wholeCadence = '<note><pitch><step>G</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>';
  const wholeRest = '<note><rest measure="yes"/><duration>16</duration><voice>1</voice></note>';

  const posSparseXml = makeXml([eight8ths, eight8ths, sparseEighthDropout, eight8ths, eight8ths]);
  const rSparse = sfAnalyzeFlags(sfParseMusicXml(posSparseXml), { instrument: 'trumpet' });
  check('Rule 4 POS (sparse): lone 8th-note fragment surrounded by 8-note bars flagged',
    rSparse.measures[2].findings.some(f => f.rule === 'rhythm_density_anomaly'));

  const negPhraseXml4 = makeXml([fourQuarters, fourQuarters, halfPhraseEnd, fourQuarters, fourQuarters]);
  const negPhraseXml8 = makeXml([eight8ths, eight8ths, halfPhraseEnd, eight8ths, wholeRest]);
  check('Rule 4 NEG: 1-note vocal phrase ending (half + half rest) surrounded by 4-note bars NOT flagged',
    !sfAnalyzeFlags(sfParseMusicXml(negPhraseXml4), { instrument: 'trumpet' }).measures[2].findings.some(f => f.rule === 'rhythm_density_anomaly'));
  check('Rule 4 NEG: 1-note vocal phrase ending surrounded by 8-note bars and whole-bar rest NOT flagged',
    !sfAnalyzeFlags(sfParseMusicXml(negPhraseXml8), { instrument: 'trumpet' }).measures[2].findings.some(f => f.rule === 'rhythm_density_anomaly') &&
    !sfAnalyzeFlags(sfParseMusicXml(negPhraseXml8), { instrument: 'trumpet' }).measures[4].findings.some(f => f.rule === 'rhythm_density_anomaly'));

  const negCadenceXml = makeXml([eight8ths, eight8ths, wholeCadence, eight8ths, wholeRest]);
  const rCad = sfAnalyzeFlags(sfParseMusicXml(negCadenceXml), { instrument: 'trumpet' });
  check('Rule 4 NEG: whole-note cadence and whole-bar rest NOT flagged as sparse',
    !rCad.measures[2].findings.some(f => f.rule === 'rhythm_density_anomaly') &&
    !rCad.measures[4].findings.some(f => f.rule === 'rhythm_density_anomaly'));
}

// Rule 5: implausible_leap (> 24 semitones)
{
  // Positive: within measure (C4=60 -> D6=86, 26 semis) and across barline (C4=60 -> Db6=85, 25 semis)
  const posLeapXml = makeXml([
    '<note><pitch><step>C</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>' +
    '<note><pitch><step>D</step><octave>6</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>' +
    '<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>',
    '<note><pitch><step>D</step><alter>-1</alter><octave>6</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><accidental>flat</accidental></note>'
  ], { partName: 'Flute' });
  const rLeap = sfAnalyzeFlags(sfParseMusicXml(posLeapXml), { instrument: 'flute' });
  check('Rule 5 POS: >24 semitone leap within measure flagged',
    rLeap.measures[0].findings.some(f => f.rule === 'implausible_leap'));
  check('Rule 5 POS: >24 semitone leap across barline flagged',
    rLeap.measures[1].findings.some(f => f.rule === 'implausible_leap'));

  // Negative: exactly 24 semitones (2 octaves C4=60 -> C6=84) is NOT > 24
  const negLeapXml = makeXml([
    '<note><pitch><step>C</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>' +
    '<note><pitch><step>C</step><octave>6</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>'
  ], { partName: 'Flute' });
  check('Rule 5 NEG: exactly 24-semitone (2 octave) leap not flagged',
    !sfAnalyzeFlags(sfParseMusicXml(negLeapXml), { instrument: 'flute' }).measures[0].findings.some(f => f.rule === 'implausible_leap'));
}

// Confidence aggregation check
{
  const multiIssueXml = makeXml([
    '<note><pitch><step>G</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>',
    // M2: duration mismatch (0.45) + out of range A6 (0.35) + leap G4->A6=26 > 24 (0.30) -> confidence clamped to 0.0, level 'high'
    '<note><pitch><step>A</step><octave>6</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>'
  ], { partName: 'Bb Trumpet 1' });
  const rConf = sfAnalyzeFlags(sfParseMusicXml(multiIssueXml));
  check('confidence aggregation: clean bar == 1.0, level clean',
    rConf.measures[0].confidence === 1 && rConf.measures[0].level === 'clean' && !rConf.measures[0].flagged);
  check('confidence aggregation: multi-flag bar clamped to 0, level high',
    rConf.measures[1].confidence === 0 && rConf.measures[1].level === 'high' && rConf.measures[1].flagged && rConf.flaggedCount === 1);
  check('overallConfidence == 0.5', approx(rConf.overallConfidence, 0.5));
}

// =========================================================================
// 4. Tap-to-Model Mapper (single notes, chords, rests, multi-voice, multi-bar)
// =========================================================================
{
  const tapXml = makeXml([
    // M1: beat 0 = C4+E4 chord (voice 1), beat 1 = quarter rest (voice 1), beat 2 = half G4 (voice 1),
    //     backup 4 beats, beat 0 = whole C3 (voice 2)
    '<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>' +
    '<note><chord/><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>' +
    '<note><rest/><duration>4</duration><voice>1</voice><type>quarter</type></note>' +
    '<note><pitch><step>G</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>' +
    '<backup><duration>16</duration></backup>' +
    '<note><pitch><step>C</step><octave>3</octave></pitch><duration>16</duration><voice>2</voice><type>whole</type></note>',
    // M2: single whole note A4
    '<note><pitch><step>A</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>'
  ]);
  const tapModel = sfParseMusicXml(tapXml);
  const inst0 = { IdString: 'P1', Visible: true };
  function mkSvg() {
    const attrs = {};
    return { attrs, setAttribute(k, v) { attrs[k] = v; }, getAttribute(k) { return attrs[k]; } };
  }
  function mkGn(opts) {
    const svg = mkSvg();
    return {
      sourceNote: {
        isRest: () => !!opts.isRest,
        // Use real OSMD halfTone = midi - 12 convention!
        Pitch: opts.isRest ? null : { halfTone: opts.midi - 12 },
        Length: { RealValue: opts.durQ / 4 }
      },
      getSVGGElement: () => svg,
      _svg: svg
    };
  }

  const gnC4 = mkGn({ midi: 60, durQ: 1 });
  const gnE4 = mkGn({ midi: 64, durQ: 1 });
  const gnRest = mkGn({ isRest: true, durQ: 1 });
  const gnG4 = mkGn({ midi: 67, durQ: 2 });
  const gnC3 = mkGn({ midi: 48, durQ: 4 });
  const gnA4 = mkGn({ midi: 69, durQ: 4 });

  const mockMeasureList = [
    [{
      ParentStaff: { Id: 1, ParentInstrument: inst0 },
      staffEntries: [
        {
          relInMeasureTimestamp: { RealValue: 0 },
          graphicalVoiceEntries: [
            { parentVoiceEntry: { ParentVoice: { VoiceId: 1 } }, notes: [gnE4, gnC4] }, // intentionally reversed chord order!
            { parentVoiceEntry: { ParentVoice: { VoiceId: 2 } }, notes: [gnC3] }
          ]
        },
        {
          relInMeasureTimestamp: { RealValue: 0.25 },
          graphicalVoiceEntries: [
            { parentVoiceEntry: { ParentVoice: { VoiceId: 1 } }, notes: [gnRest] }
          ]
        },
        {
          relInMeasureTimestamp: { RealValue: 0.5 },
          graphicalVoiceEntries: [
            { parentVoiceEntry: { ParentVoice: { VoiceId: 1 } }, notes: [gnG4] }
          ]
        }
      ]
    }],
    [{
      ParentStaff: { Id: 1, ParentInstrument: inst0 },
      staffEntries: [
        {
          relInMeasureTimestamp: { RealValue: 0 },
          graphicalVoiceEntries: [
            { parentVoiceEntry: { ParentVoice: { VoiceId: 1 } }, notes: [gnA4] }
          ]
        }
      ]
    }]
  ];

  const tapMap = sfBuildTapMap(tapModel, mockMeasureList, [inst0]);
  check('tapMap maps all 6 notes/rests across 2 measures', tapMap.entries.length === 6 && tapMap.byNoteId.size === 6);

  const m1Ents = tapModel.parts[0].measures[0].entries.filter(e => e.kind === 'note' || e.kind === 'rest');
  const m2Ents = tapModel.parts[0].measures[1].entries.filter(e => e.kind === 'note' || e.kind === 'rest');
  // Even though gnE4 came before gnC4 in OSMD, pitch matching must assign gnE4 -> E4 and gnC4 -> C4!
  check('tapMap chord tone E4 matched to E4 entry', gnE4._svg.getAttribute('data-sf-note') === m1Ents[1].id);
  check('tapMap chord tone C4 matched to C4 entry', gnC4._svg.getAttribute('data-sf-note') === m1Ents[0].id);
  check('tapMap rest matched to rest entry', gnRest._svg.getAttribute('data-sf-note') === m1Ents[2].id);
  check('tapMap half note G4 matched', gnG4._svg.getAttribute('data-sf-note') === m1Ents[3].id);
  check('tapMap voice 2 C3 matched', gnC3._svg.getAttribute('data-sf-note') === m1Ents[4].id);
  check('tapMap M2 note A4 matched with data-sf-measure=1',
    gnA4._svg.getAttribute('data-sf-note') === m2Ents[0].id && gnA4._svg.getAttribute('data-sf-measure') === '1');
}

// =========================================================================
// 5. Undo / Redo Session Stack (SfHistory)
// =========================================================================
{
  const hModel = sfCloneModel(bandModel);
  const firstNoteId = hModel.parts[0].measures[0].entries.find(e => e.kind === 'note').id;
  const hist = new SfHistory(hModel, 3);
  check('history initial: cannot undo, cannot redo', !hist.canUndo() && !hist.canRedo());

  sfEditPitchDiatonic(hModel, firstNoteId, 1); // C4 -> D4
  hist.push('Pitch +1', hModel);
  sfEditPitchDiatonic(hModel, firstNoteId, 1); // D4 -> E4
  hist.push('Pitch +1', hModel);

  check('history after 2 edits: canUndo, !canRedo', hist.canUndo() && !hist.canRedo());
  const u1 = hist.undo();
  check('undo 1 restores D4', sfFindEntry(u1, firstNoteId).entry.step === 'D' && hist.canRedo());
  const u0 = hist.undo();
  check('undo 2 restores C4', sfFindEntry(u0, firstNoteId).entry.step === 'C' && !hist.canUndo());
  const r1 = hist.redo();
  check('redo 1 restores D4', sfFindEntry(r1, firstNoteId).entry.step === 'D');

  // Pushing a new edit clears the redo branch!
  sfEditPitchDiatonic(r1, firstNoteId, -2); // D4 -> B3
  hist.push('Pitch -2', r1);
  check('new edit after undo clears redo branch', !hist.canRedo() && sfFindEntry(hist.current(), firstNoteId).entry.step === 'B');

  // Max steps cap (maxSteps = 3 -> at most 4 states in stack)
  const mStep = hist.current();
  for (let k = 0; k < 5; k++) {
    sfEditPitchDiatonic(mStep, firstNoteId, 1);
    hist.push('Step ' + k, mStep);
  }
  check('history respects maxSteps cap (length <= maxSteps + 1)', hist.length <= 4);
}

// =========================================================================
// 6. Save Gate (SfSaveGate)
// =========================================================================
{
  // Create a 3-measure score where M0 is clean, M1 has duration_mismatch, M2 has out_of_range
  const gateXml = makeXml([
    '<note><pitch><step>C</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>',
    '<note><pitch><step>D</step><octave>4</octave></pitch><duration>12</duration><voice>1</voice><type>half</type><dot/></note>',
    '<note><pitch><step>G</step><octave>6</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>'
  ], { partName: 'Bb Trumpet 1' });
  const gateModel = sfParseMusicXml(gateXml);
  const f0 = sfAnalyzeFlags(gateModel);
  const gate = new SfSaveGate(f0);

  check('gate initially blocks save (unresolved [1, 2])',
    !gate.canSave() && gate.getUnresolvedMeasures().join(',') === '1,2');

  // Visiting M1 alone must NOT unlock it
  gate.visitMeasure(1);
  check('gate still blocks after visitMeasure(1) alone',
    !gate.canSave() && gate.getMeasureState(1).visited === true && gate.getMeasureState(1).status === 'pending');

  // Fix M1 duration -> whole (4 beats) and syncFlags
  const m1Note = gateModel.parts[0].measures[1].entries.find(e => e.kind === 'note');
  sfEditDuration(gateModel, m1Note.id, 'whole', false);
  const f1 = sfAnalyzeFlags(gateModel);
  gate.syncFlags(f1, 1);
  check('gate auto-marks visited edited M1 as fixed, still blocked by M2',
    !gate.canSave() && gate.getMeasureState(1).status === 'fixed' && gate.getUnresolvedMeasures().join(',') === '2');

  // Visit + confirm M2 -> now canSave() MUST be true!
  gate.visitMeasure(2);
  gate.confirmMeasure(2);
  check('gate unlocks after M1 fixed and M2 visited+confirmed',
    gate.canSave() && gate.getUnresolvedMeasures().length === 0 && gate.getMeasureState(2).status === 'confirmed');

  // Verify exportLog structure matches server-side save gate contract
  const log = gate.exportLog();
  check('exportLog has 2 resolved entries with visited=true and status in confirmed/fixed',
    log.length === 2 && log.every(e => e.flagged === true && e.visited === true && (e.status === 'confirmed' || e.status === 'fixed')));

  // Introducing a NEW flag on M0 re-blocks save!
  const m0Note = gateModel.parts[0].measures[0].entries.find(e => e.kind === 'note');
  sfEditDuration(gateModel, m0Note.id, 'quarter', false); // now M0 is under-full! Wait: M0 is pickup (under-full allowed), make it over-full OR edit M1!
  // Let's introduce out_of_range on M0 (C4 -> 3 octaves up -> C7)
  sfEditPitchDiatonic(gateModel, m0Note.id, 21); // C4 -> C7 (midi 96 > 84)
  const f2 = sfAnalyzeFlags(gateModel);
  gate.syncFlags(f2, 0);
  check('gate re-blocks when edit introduces new flag on M0',
    !gate.canSave() && gate.getUnresolvedMeasures().includes(0) && gate.getMeasureState(0).status === 'pending');
}

// =========================================================================
// 7. End-to-End Integration on Real Fixtures (Ode to Joy & Band Trumpet Part)
// =========================================================================
const odeXml = tryRead('web/demo/ode-to-joy.musicxml');
check('ode-to-joy fixture exists', odeXml !== null);

const odeModel = sfParseMusicXml(odeXml);
check('ode-to-joy parsed 2 parts x 16 measures',
  odeModel.parts.length === 2 && odeModel.parts[0].measures.length === 16 && odeModel.parts[1].measures.length === 16);
const odeFlags = sfAnalyzeFlags(odeModel);
check('ode-to-joy has 0 flags and overallConfidence == 1',
  odeFlags.flaggedCount === 0 && odeFlags.overallConfidence === 1);

const bandFlags = sfAnalyzeFlags(bandModel);
check('band fixture has 0 flags and overallConfidence == 1',
  bandFlags.flaggedCount === 0 && bandFlags.overallConfidence === 1);

// E2E workflow: corrupt 2 bars of band fixture -> flag -> fix -> undo/redo -> gate unlocks -> export .mxl -> async re-import -> playback
const e2eModel = sfCloneModel(bandModel);
const e2eNoteM3 = e2eModel.parts[0].measures[2].entries.find(e => e.kind === 'note'); // A4 quarter
const e2eNoteM6 = e2eModel.parts[0].measures[5].entries.find(e => e.kind === 'note'); // F4 quarter
sfEditPitchDiatonic(e2eModel, e2eNoteM3.id, 14); // A4 -> A6 (out of range + leap!)
sfEditDuration(e2eModel, e2eNoteM6.id, 'eighth', false); // under-full M6!

const e2eFlagsBad = sfAnalyzeFlags(e2eModel);
check('E2E detects injected errors in M3 (idx 2) and M6 (idx 5)',
  e2eFlagsBad.flaggedCount === 2 && e2eFlagsBad.measures[2].flagged && e2eFlagsBad.measures[5].flagged);

const e2eGate = new SfSaveGate(e2eFlagsBad);
const e2eHist = new SfHistory(e2eModel);
check('E2E gate blocks save before fixes', !e2eGate.canSave());

// Fix M3
e2eGate.visitMeasure(2);
sfEditPitchDiatonic(e2eModel, e2eNoteM3.id, -14);
e2eHist.push('Fix M3 pitch', e2eModel);
e2eGate.syncFlags(sfAnalyzeFlags(e2eModel), 2);

// Fix M6
e2eGate.visitMeasure(5);
sfEditDuration(e2eModel, e2eNoteM6.id, 'quarter', false);
e2eHist.push('Fix M6 duration', e2eModel);
e2eGate.syncFlags(sfAnalyzeFlags(e2eModel), 5);

check('E2E gate unlocks after both measures fixed', e2eGate.canSave() && e2eGate.getUnresolvedMeasures().length === 0);

// =========================================================================
// 8. Lyrics, Text Metadata, Audiveris Tie Normalization, and sfToggleTie
// =========================================================================
const choirTextXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <work><work-title>Choral Hymn</work-title></work>
  <movement-title>Verse One</movement-title>
  <identification>
    <creator type="composer">Jane Doe</creator>
    <creator type="lyricist">John Smith</creator>
  </identification>
  <credit page="1"><credit-words>Commissioned 2026</credit-words></credit>
  <part-list>
    <score-part id="P1">
      <part-name>Soprano</part-name>
      <part-abbreviation>S.</part-abbreviation>
    </score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <direction placement="above">
        <direction-type><rehearsal>A</rehearsal></direction-type>
        <direction-type><words>Allegro</words></direction-type>
        <direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>120</per-minute></metronome></direction-type>
        <sound tempo="120"/>
      </direction>
      <direction placement="below"><direction-type><dynamics><mf/></dynamics></direction-type></direction>
      <note>
        <pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type>
        <notations><slur type="start" number="1"/><tied type="start"/></notations>
        <lyric number="1"><syllabic>begin</syllabic><text>Hal</text></lyric>
        <lyric number="2"><syllabic>single</syllabic><text>Sing</text></lyric>
      </note>
      <note>
        <pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type>
        <notations><tied type="stop"/><slur type="stop" number="1"/></notations>
        <lyric number="1"><syllabic>middle</syllabic><text>le</text><extend/></lyric>
      </note>
      <note>
        <pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type>
        <lyric number="1"><syllabic>end</syllabic><text>lu</text></lyric>
      </note>
      <note>
        <pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type>
      </note>
    </measure>
    <measure number="2">
      <note>
        <pitch><step>A</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type>
        <notations><fermata type="upright"/></notations>
      </note>
      <note>
        <pitch><step>B</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type>
      </note>
    </measure>
  </part>
</score-partwise>`;

const choirModel = sfParseMusicXml(choirTextXml);
const cm1Notes = choirModel.parts[0].measures[0].entries.filter(e => e.kind === 'note');
const cm2Notes = choirModel.parts[0].measures[1].entries.filter(e => e.kind === 'note');

// Audiveris tie normalization on parse (<tied> without <tie> -> populated into entry.ties)
check('Audiveris tie normalized on parse: note 0 has start, note 1 has stop',
  cm1Notes[0].ties.includes('start') && cm1Notes[1].ties.includes('stop'));

// Playback merges the normalized tie (G4 quarter + G4 quarter = 2.0Q)
const choirPlay0 = sfModelToPlaybackScore(choirModel);
check('playback merges Audiveris-normalized tie to 2.0Q',
  choirPlay0.events.length === 5 && approx(choirPlay0.events[0].dur, 2.0));

// Round-trip XML preserves all text, lyrics, directions, credits, part-abbreviation, and non-duplicated <tied>
const choirXmlOut = sfExportMusicXml(choirModel);
check('XML round-trip preserves <work-title>, <movement-title>, <creator>, <credit>, <part-name>, <part-abbreviation>',
  choirXmlOut.includes('<work-title>Choral Hymn</work-title>') &&
  choirXmlOut.includes('<movement-title>Verse One</movement-title>') &&
  choirXmlOut.includes('<creator type="lyricist">John Smith</creator>') &&
  choirXmlOut.includes('<credit-words>Commissioned 2026</credit-words>') &&
  choirXmlOut.includes('<part-name>Soprano</part-name>') &&
  choirXmlOut.includes('<part-abbreviation>S.</part-abbreviation>'));
check('XML round-trip preserves <words>, <rehearsal>, <dynamics>, <metronome>',
  choirXmlOut.includes('<rehearsal>A</rehearsal>') &&
  choirXmlOut.includes('<words font-weight="bold">Allegro</words>') &&
  choirXmlOut.includes('<mf/>') &&
  choirXmlOut.includes('<per-minute>120</per-minute>'));
check('XML round-trip preserves multi-verse <lyric>, <syllabic>, <extend/>, <slur>, <fermata>',
  choirXmlOut.includes('<lyric number="1"><syllabic>begin</syllabic><text>Hal</text></lyric>') &&
  choirXmlOut.includes('<lyric number="2"><syllabic>single</syllabic><text>Sing</text></lyric>') &&
  choirXmlOut.includes('<extend/>') &&
  choirXmlOut.includes('<slur type="start" number="1"/>') &&
  choirXmlOut.includes('<fermata type="upright"/>'));
check('XML round-trip emits <tie type="start"/> without duplicating <tied>',
  choirXmlOut.includes('<tie type="start"/>') &&
  (choirXmlOut.match(/<tied type="start"\/>/g) || []).length === 1 &&
  (choirXmlOut.match(/<tied type="stop"\/>/g) || []).length === 1);

// sfCanTieNext & sfToggleTie tests (intra-measure, across barline, untie, pitch change, undo/redo)
check('sfCanTieNext: G4->G4 is tied', sfCanTieNext(choirModel, cm1Notes[0].id).canTie === true && sfCanTieNext(choirModel, cm1Notes[0].id).isTied === true);
check('sfCanTieNext: G4->A4 cannot tie (different pitch)', sfCanTieNext(choirModel, cm1Notes[1].id).canTie === false);
check('sfCanTieNext: A4(m1 beat 3)->A4(m1 beat 4) intra-measure can tie',
  sfCanTieNext(choirModel, cm1Notes[2].id).canTie === true && sfCanTieNext(choirModel, cm1Notes[2].id).nextId === cm1Notes[3].id);
check('sfCanTieNext: A4(m1 beat 4)->A4(m2 beat 1) across barline can tie',
  sfCanTieNext(choirModel, cm1Notes[3].id).canTie === true && sfCanTieNext(choirModel, cm1Notes[3].id).nextId === cm2Notes[0].id);

const tieHist = new SfHistory(choirModel);
// Toggle tie ON across barline (A4 m1 beat 4 -> A4 m2 beat 1)
const tOn = sfToggleTie(choirModel, cm1Notes[3].id);
tieHist.push('Tie A4 across barline', choirModel);
check('sfToggleTie ON adds start/stop and syncs <tied> while keeping <fermata>',
  tOn.ok && tOn.tied === true &&
  cm1Notes[3].ties.includes('start') && cm2Notes[0].ties.includes('stop') &&
  cm2Notes[0].extraXml.includes('<tied type="stop"/>') && cm2Notes[0].extraXml.includes('<fermata'));

const choirPlayTied = sfModelToPlaybackScore(choirModel);
check('playback merges newly tied A4 across barline (1.0 + 2.0 = 3.0Q)',
  choirPlayTied.events.length === 4 && approx(choirPlayTied.events[2].dur, 3.0));

// Toggle tie OFF on G4->G4 (m1 beat 1 -> beat 2) while preserving <slur>
const tOff = sfToggleTie(choirModel, cm1Notes[0].id);
tieHist.push('Untie G4', choirModel);
check('sfToggleTie OFF removes start/stop and <tied> while preserving <slur>',
  tOff.ok && tOff.tied === false &&
  !cm1Notes[0].ties.includes('start') && !cm1Notes[1].ties.includes('stop') &&
  !cm1Notes[0].extraXml.includes('<tied') && cm1Notes[0].extraXml.includes('<slur'));

// Undo restores G4 tie
const choirUndo = tieHist.undo();
check('SfHistory undo restores G4 tie',
  sfFindEntry(choirUndo, cm1Notes[0].id).entry.ties.includes('start') &&
  sfFindEntry(choirUndo, cm1Notes[1].id).entry.ties.includes('stop'));

// Changing pitch breaks stale tie cleanly
sfEditPitchDiatonic(choirModel, cm1Notes[3].id, 1); // A4 -> B4 (breaks A4->A4 barline tie)
check('pitch change breaks stale tie on both notes',
  !cm1Notes[3].ties.includes('start') && !cm2Notes[0].ties.includes('stop'));

// Backward tie (selecting the 2nd note of a same-pitch pair) & cross-voice same-staff tie
{
  const crossVoiceXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>2</divisions><staves>2</staves><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
      <backup><duration>8</duration></backup>
      <note><pitch><step>B</step><alter>-1</alter><octave>2</octave></pitch><duration>4</duration><voice>5</voice><type>half</type><staff>2</staff></note>
      <note><pitch><step>B</step><alter>-1</alter><octave>2</octave></pitch><duration>4</duration><voice>6</voice><type>half</type><staff>2</staff></note>
    </measure>
    <measure number="2">
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
      <backup><duration>8</duration></backup>
      <note><pitch><step>B</step><alter>-1</alter><octave>2</octave></pitch><duration>8</duration><voice>5</voice><type>whole</type><staff>2</staff></note>
    </measure>
  </part>
</score-partwise>`;
  const cvModel = sfParseMusicXml(crossVoiceXml);
  const m1Staff2 = cvModel.parts[0].measures[0].entries.filter(e => e.kind === 'note' && e.staff === 2);
  const m2Staff2 = cvModel.parts[0].measures[1].entries.filter(e => e.kind === 'note' && e.staff === 2);
  check('sfCanTieNext falls back to same-staff different voice within measure',
    sfCanTieNext(cvModel, m1Staff2[0].id).canTie === true && sfCanTieNext(cvModel, m1Staff2[0].id).nextId === m1Staff2[1].id);
  check('sfCanTieNext falls back to same-staff different voice across barline',
    sfCanTieNext(cvModel, m1Staff2[1].id).canTie === true && sfCanTieNext(cvModel, m1Staff2[1].id).nextId === m2Staff2[0].id);
  const backTie = sfToggleTie(cvModel, m2Staff2[0].id);
  check('sfToggleTie on 2nd note ties backward across barline',
    backTie.ok && backTie.tied === true &&
    m1Staff2[1].ties.includes('start') && m2Staff2[0].ties.includes('stop'));
  const backUntie = sfToggleTie(cvModel, m2Staff2[0].id);
  check('sfToggleTie on 2nd note unties backward cleanly',
    backUntie.ok && backUntie.tied === false &&
    !m1Staff2[1].ties.includes('start') && !m2Staff2[0].ties.includes('stop'));

  // Piano/keyboard grand-staff parts should not emit noisy out_of_range flags across wide keyboard registers
  const pianoRangeXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><staves>2</staves><time><beats>4</beats><beat-type>4</beat-type></time><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>
      <note><pitch><step>F</step><octave>3</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
      <backup><duration>4</duration></backup>
      <note><pitch><step>E</step><octave>1</octave></pitch><duration>4</duration><voice>5</voice><type>whole</type><staff>2</staff></note>
    </measure>
  </part>
</score-partwise>`;
  const pianoRangeFlags = sfAnalyzeFlags(sfParseMusicXml(pianoRangeXml), { instrument: 'auto' });
  const pianoOor = (pianoRangeFlags.measures[0]?.findings || []).filter(f => f.rule === 'out_of_range');
  check('Piano parts do not emit out_of_range flags for wide keyboard notes', pianoOor.length === 0);
}

// =========================================================================
// 9. Direct MuseScore-Style Editing (Rest<->Note, Pitch Letter/Octave/Enharmonic,
//    Insert, Lyrics, Direction Text, Remove, Adjacent Nav, Tap-Map Text)
// =========================================================================
{
  const dirXml = makeXml([
    '<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>' +
    '<note><rest/><duration>4</duration><voice>1</voice><type>quarter</type></note>' +
    '<note><rest/><duration>8</duration><voice>1</voice><type>half</type></note>',
    '<note><rest/><duration>16</duration><voice>1</voice><type>whole</type></note>'
  ], { fifths: 1, partName: 'Soprano' }); // G major (F# in key sig)
  const dm = sfParseMusicXml(dirXml);
  const dm0 = dm.parts[0].measures[0].entries.filter(e => e.kind === 'note' || e.kind === 'rest');
  const dm1 = dm.parts[0].measures[1].entries.filter(e => e.kind === 'note' || e.kind === 'rest');

  // sfRestToNote: uses previous pitched note (G4)
  const r2n = sfRestToNote(dm, dm0[1].id);
  check('sfRestToNote converts rest to G4 preserving quarter duration',
    r2n.ok && r2n.changed && !r2n.entry.isRest && r2n.entry.step === 'G' && r2n.entry.octave === 4 && approx(r2n.entry.durationQ, 1));

  // sfSetPitchLetter on a rest (dm0[2]) -> converts to F#4 (key sig alter=1, nearest to G4)
  const letRest = sfSetPitchLetter(dm, dm0[2].id, 'F');
  check('sfSetPitchLetter on rest creates F#4 in G major',
    letRest.ok && !letRest.entry.isRest && letRest.entry.step === 'F' && letRest.entry.octave === 4 && letRest.entry.alter === 1);

  // sfSetPitchLetter on a note -> changes to C5 (nearest octave to F#4? F#4=66, C4=60 (dist 6), C5=72 (dist 6); let's check B4)
  const letNote = sfSetPitchLetter(dm, dm0[2].id, 'B');
  check('sfSetPitchLetter on note F#4 -> B4 (nearest octave)',
    letNote.ok && letNote.entry.step === 'B' && letNote.entry.octave === 4 && letNote.entry.alter === 0);

  // sfEditPitchOctave (+1 / -1 and MIDI 21..108 clamp)
  const octUp = sfEditPitchOctave(dm, dm0[2].id, 1);
  check('sfEditPitchOctave +1 B4 -> B5', octUp.ok && octUp.changed && octUp.entry.octave === 5 && octUp.entry.midi === 83);
  const octClamp = sfEditPitchOctave(dm, dm0[2].id, 5); // B10 > 108 -> clamped / unchanged
  check('sfEditPitchOctave clamps above MIDI 108', octClamp.ok && !octClamp.changed && octClamp.entry.octave === 5);
  const octDown = sfEditPitchOctave(dm, dm0[2].id, -1);
  check('sfEditPitchOctave -1 B5 -> B4', octDown.ok && octDown.changed && octDown.entry.octave === 4);

  // sfRespellEnharmonic: F#4 <-> Gb4, E# <-> F, Cb <-> B
  sfToggleAccidental(dm, dm0[0].id, 'sharp'); // G4 -> G#4 (midi 68)
  const resp1 = sfRespellEnharmonic(dm, dm0[0].id);
  check('sfRespellEnharmonic G#4 -> Ab4 preserving midi 68',
    resp1.ok && resp1.changed && resp1.entry.step === 'A' && resp1.entry.alter === -1 && resp1.entry.midi === 68 && resp1.entry.accidental === 'flat');
  const resp2 = sfRespellEnharmonic(dm, dm0[0].id);
  check('sfRespellEnharmonic Ab4 -> G#4 round-trips',
    resp2.ok && resp2.changed && resp2.entry.step === 'G' && resp2.entry.alter === 1 && resp2.entry.midi === 68 && resp2.entry.accidental === 'sharp');

  // sfInsertAfter (note and rest)
  const insNote = sfInsertAfter(dm, dm0[0].id, 'note', { type: 'eighth', step: 'A', octave: 4 });
  check('sfInsertAfter inserts A4 eighth right after first note and updates onsets',
    insNote.ok && insNote.changed && insNote.entry.step === 'A' && approx(insNote.entry.durationQ, 0.5) &&
    approx(insNote.entry.onsetQ, 1.0) && approx(dm0[1].onsetQ, 1.5));

  // sfGetAdjacentEntryId across measure boundary
  const nextInM0 = sfGetAdjacentEntryId(dm, dm0[0].id, 1);
  check('sfGetAdjacentEntryId +1 finds inserted note', nextInM0 === insNote.entry.id);
  const crossForward = sfGetAdjacentEntryId(dm, dm0[2].id, 1);
  check('sfGetAdjacentEntryId +1 crosses barline to M2 rest', crossForward === dm1[0].id);
  const crossBack = sfGetAdjacentEntryId(dm, dm1[0].id, -1);
  check('sfGetAdjacentEntryId -1 crosses barline back to M1 last entry', crossBack === dm0[2].id);

  // sfSetNoteLyric & sfGetNoteLyric (including hyphen & deletion)
  const lyr1 = sfSetNoteLyric(dm, dm0[0].id, 'Glo-');
  check('sfSetNoteLyric sets begin-syllabic hyphenated lyric',
    lyr1.ok && lyr1.lyric === 'Glo-' && sfGetNoteLyric(dm0[0], 1) === 'Glo-' &&
    dm0[0].lyrics && dm0[0].lyrics[0] && dm0[0].lyrics[0].syllabic === 'begin');
  const lyr2 = sfSetNoteLyric(dm, dm0[1].id, 'ry & <joy>');
  check('sfSetNoteLyric XML-escapes special chars',
    lyr2.ok && sfGetNoteLyric(dm0[1], 1) === 'ry & <joy>');

  // sfAddDirectionText / sfGetDirectionText / sfEditDirectionText
  const dirAdd = sfAddDirectionText(dm, 0, 0, 'rit.', { onsetQ: 0, placement: 'above' });
  check('sfAddDirectionText adds direction entry', dirAdd.ok && dirAdd.changed && sfGetDirectionText(dirAdd.entry) === 'rit.');
  const dirEdit = sfEditDirectionText(dm, dirAdd.entry.id, 'poco rit.');
  check('sfEditDirectionText updates words text', dirEdit.ok && sfGetDirectionText(dirEdit.entry) === 'poco rit.');

  // Round-trip lyrics + direction text through .mxl
  const dmMxl = sfExportMxl(dm);
  const dmUnzipped = sfUnzipMxlSync(dmMxl);
  const dmRe = sfParseMusicXml(sfUtf8Decode(dmUnzipped['score.musicxml'].data));
  const dmReNotes = dmRe.parts[0].measures[0].entries.filter(e => e.kind === 'note');
  const dmReDir = dmRe.parts[0].measures[0].entries.find(e => e.kind === 'other' && e.tag === 'direction');
  check('MXL round-trip preserves sfSetNoteLyric and sfAddDirectionText',
    sfGetNoteLyric(dmReNotes[0], 1) === 'Glo-' &&
    sfGetNoteLyric(dmReNotes[2], 1) === 'ry & <joy>' &&
    sfGetDirectionText(dmReDir) === 'poco rit.');

  // Delete lyric & direction text via empty string
  const lyrDel = sfSetNoteLyric(dm, dm0[0].id, '   ');
  check('sfSetNoteLyric empty string removes lyric', lyrDel.ok && lyrDel.changed && sfGetNoteLyric(dm0[0], 1) === '');
  const dirDel = sfEditDirectionText(dm, dirAdd.entry.id, '');
  check('sfEditDirectionText empty string removes direction entry', dirDel.ok && dirDel.changed && !sfFindEntry(dm, dirAdd.entry.id));

  // sfRemoveEntry: note -> rest (soft), rest -> deleted, note -> deleted (hard)
  const remSoft = sfRemoveEntry(dm, dm0[1].id, { hard: false });
  check('sfRemoveEntry soft converts note to rest', remSoft.ok && remSoft.entry && remSoft.entry.isRest === true);
  const remRest = sfRemoveEntry(dm, dm0[1].id);
  check('sfRemoveEntry on rest deletes it', remRest.ok && remRest.entry === null && !sfFindEntry(dm, dm0[1].id));
  const remHard = sfRemoveEntry(dm, insNote.entry.id, { hard: true });
  check('sfRemoveEntry hard on note deletes it', remHard.ok && remHard.entry === null && !sfFindEntry(dm, insNote.entry.id));

  // Tap-map tags rests (data-sf-kind="rest"), lyrics (data-sf-lyric), and direction text (data-sf-dir)
  sfInsertAfter(dm, dm0[0].id, 'rest', { type: 'half' });
  sfSetNoteLyric(dm, dm0[0].id, 'Hal-');
  const dirTap = sfAddDirectionText(dm, 0, 0, 'molto', { onsetQ: 0 });
  function mkBoxSvg(textVal, x, y) {
    const attrs = {};
    return {
      textContent: textVal,
      attrs,
      setAttribute(k, v) { attrs[k] = v; },
      getAttribute(k) { return attrs[k]; },
      getBoundingClientRect() { return { left: x, right: x + 20, top: y, bottom: y + 12, width: 20, height: 12 }; }
    };
  }
  const n0Svg = mkBoxSvg('', 100, 50);
  const r0Svg = mkBoxSvg('', 140, 50);
  const lyrTextEl = mkBoxSvg('Hal', 102, 95);
  const dirTextEl = mkBoxSvg('molto', 105, 20);
  const mockSvgRoot = { querySelectorAll: sel => (sel === 'text' ? [lyrTextEl, dirTextEl] : []) };
  const instP1 = { IdString: 'P1', Visible: true };
  const mockML = [[{
    ParentStaff: { Id: 1, ParentInstrument: instP1 },
    staffEntries: [
      {
        relInMeasureTimestamp: { RealValue: 0 },
        graphicalVoiceEntries: [{
          parentVoiceEntry: { ParentVoice: { VoiceId: 1 } },
          notes: [{ sourceNote: { isRest: () => false, Pitch: { halfTone: dm0[0].midi - 12 }, Length: { RealValue: 0.25 } }, getSVGGElement: () => n0Svg }]
        }]
      },
      {
        relInMeasureTimestamp: { RealValue: 0.25 },
        graphicalVoiceEntries: [{
          parentVoiceEntry: { ParentVoice: { VoiceId: 1 } },
          notes: [{ sourceNote: { isRest: () => true, Length: { RealValue: 0.5 } }, getSVGGElement: () => r0Svg }]
        }]
      }
    ]
  }]];
  sfBuildTapMap(dm, mockML, [instP1], mockSvgRoot);
  check('tapMap sets data-sf-kind on note and rest',
    n0Svg.getAttribute('data-sf-kind') === 'note' && r0Svg.getAttribute('data-sf-kind') === 'rest');
  check('tapMap tags lyric <text> with data-sf-lyric',
    lyrTextEl.getAttribute('data-sf-lyric') === dm0[0].id);
  check('tapMap tags direction <text> with data-sf-dir',
    dirTextEl.getAttribute('data-sf-dir') === dirTap.entry.id);
}

// =========================================================================
// 10. Musical Markings Normalization, Clear Part Measure, and Spoken Choir Notes
// =========================================================================
{
  const normXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list><score-part id="P1"><part-name>Choir</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <direction placement="above"><direction-type><words>m f</words></direction-type></direction>
      <direction placement="above"><direction-type><words>rit.</words></direction-type></direction>
      <direction placement="above"><direction-type><words>spoken</words></direction-type></direction>
      <direction placement="above"><direction-type><words>shout</words></direction-type></direction>
      <direction placement="above"><direction-type><words>Verse 1</words></direction-type></direction>
      <note>
        <pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type>
        <lyric number="1"><syllabic>single</syllabic><text>mf</text></lyric>
      </note>
      <note>
        <pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type>
        <lyric number="1"><syllabic>single</syllabic><text>p</text></lyric>
      </note>
      <note>
        <unpitched><display-step>B</display-step><display-octave>4</display-octave></unpitched>
        <duration>4</duration><voice>1</voice><type>quarter</type><notehead>x</notehead>
        <lyric number="1"><syllabic>single</syllabic><text>hey,</text></lyric>
      </note>
      <note>
        <pitch><step>C</step><octave>8</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notehead>x</notehead>
        <lyric number="1"><syllabic>single</syllabic><text>hey!</text></lyric>
      </note>
      <barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>
    </measure>
  </part>
</score-partwise>`;

  const nm = sfParseMusicXml(normXml);
  const dirs = nm.parts[0].measures[0].entries.filter(e => e.kind === 'other' && e.tag === 'direction');
  check('sfNormalizeMusicalMarkings converts "m f" words to <dynamics><mf/></dynamics>',
    dirs[0].markingKind === 'dynamic' && dirs[0].rawXml.includes('<dynamics><mf/></dynamics>'));
  check('sfNormalizeMusicalMarkings marks "rit." as italic tempo',
    dirs[1].markingKind === 'tempo' && dirs[1].rawXml.includes('font-style="italic"'));
  check('sfNormalizeMusicalMarkings marks "spoken" and "shout" as italic vocal',
    dirs[2].markingKind === 'vocal' && dirs[2].rawXml.includes('font-style="italic"') &&
    dirs[3].markingKind === 'vocal' && dirs[3].rawXml.includes('font-style="italic"'));
  check('sfNormalizeMusicalMarkings keeps plain text "Verse 1" as text',
    dirs[4].markingKind === 'text');

  // Unambiguous lyric "mf" rescued into <dynamics><mf/></dynamics>, while single-letter "p" stays lyric
  const nmNotes = nm.parts[0].measures[0].entries.filter(e => e.kind === 'note');
  check('unambiguous lyric "mf" rescued to dynamic direction and removed from lyric',
    sfGetNoteLyric(nmNotes[0], 1) === '' &&
    dirs.some(d => d.markingKind === 'dynamic' && d.rawXml.includes('placement="below"') && d.rawXml.includes('<mf/>')));
  check('ambiguous single-letter lyric "p" preserved as lyric',
    sfGetNoteLyric(nmNotes[1], 1) === 'p');

  // sfAddDirectionText auto-recognizes "pp" as dynamic
  const ppDir = sfAddDirectionText(nm, 0, 0, 'pp', { onsetQ: 1 });
  check('sfAddDirectionText("pp") formats as <dynamics><pp/></dynamics>',
    ppDir.ok && ppDir.entry.markingKind === 'dynamic' && ppDir.entry.rawXml.includes('<dynamics><pp/></dynamics>'));

  // Spoken / unpitched choir notes
  check('unpitched + <notehead>x</notehead> parsed as spoken note (not rest)',
    nmNotes[2].kind === 'note' && !nmNotes[2].isRest && nmNotes[2].spoken === true && nmNotes[2].notehead === 'x' &&
    sfGetNoteLyric(nmNotes[2], 1) === 'hey,');
  check('spoken note C8 is exempt from out_of_range, implausible_leap, and accidental_anomaly',
    sfAnalyzeFlags(nm, { instrument: 'flute' }).flaggedCount === 0);

  // Playback excludes spoken notes from pitched piano events and puts them in spokenEvents
  const nmPlay = sfModelToPlaybackScore(nm);
  check('sfModelToPlaybackScore excludes spoken notes from pitched events and collects spokenEvents',
    nmPlay.events.length === 2 && nmPlay.spokenEvents.length === 2);

  // sfToggleSpoken + .mxl round-trip
  const spOff = sfToggleSpoken(nm, nmNotes[2].id);
  check('sfToggleSpoken turns spoken off', spOff.ok && spOff.spoken === false && nmNotes[2].notehead === null);
  const spOn = sfToggleSpoken(nm, nmNotes[2].id);
  check('sfToggleSpoken turns spoken back on with notehead=x', spOn.ok && spOn.spoken === true && nmNotes[2].notehead === 'x');
  const nmMxl = sfExportMxl(nm);
  const nmRe = sfParseMusicXml(sfUtf8Decode(sfUnzipMxlSync(nmMxl)['score.musicxml'].data));
  const nmReNotes = nmRe.parts[0].measures[0].entries.filter(e => e.kind === 'note');
  check('MXL round-trip preserves spoken <notehead>x</notehead>',
    nmReNotes[2].spoken === true && nmReNotes[2].notehead === 'x');

  // sfClearPartMeasure (single-staff + undoable + multi-staff)
  const clrHist = new SfHistory(nm);
  const clrRes = sfClearPartMeasure(nm, 0, 0);
  clrHist.push('Clear measure 1', nm);
  const clrEnts = nm.parts[0].measures[0].entries;
  check('sfClearPartMeasure leaves 1 whole-measure rest and preserves attributes & barline',
    clrRes.ok && clrRes.entry && clrRes.entry.measureRest === true &&
    clrEnts.filter(e => e.kind === 'note').length === 0 &&
    clrEnts.filter(e => e.kind === 'rest').length === 1 &&
    clrEnts.some(e => e.isAttributesSlot) &&
    clrEnts.some(e => e.tag === 'barline') &&
    nm.parts[0].measures[0].repeats.back === 2);
  const clrUndo = clrHist.undo();
  check('sfClearPartMeasure is undoable via SfHistory',
    clrUndo.parts[0].measures[0].entries.filter(e => e.kind === 'note').length === 4);

  // Multi-staff piano clear
  const pianoXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
      <backup><duration>16</duration></backup>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>16</duration><voice>2</voice><type>whole</type><staff>2</staff></note>
    </measure>
  </part>
</score-partwise>`;
  const pm = sfParseMusicXml(pianoXml);
  sfClearPartMeasure(pm, 0, 0);
  const pmRests = pm.parts[0].measures[0].entries.filter(e => e.kind === 'rest');
  check('sfClearPartMeasure on 2-staff piano creates 1 whole-measure rest per staff',
    pmRests.length === 2 && pmRests[0].staff === 1 && pmRests[1].staff === 2 && sfAnalyzeFlags(pm).flaggedCount === 0);
}

// =========================================================================
// 11. Split-Part Merging (sfPartNameAliasMatch, sfMergeParts, sfMergeSplitParts)
// =========================================================================
{
  check('sfPartNameAliasMatch: "1" <-> "Part 1", "2" <-> "Part 2", "I" <-> "Part I"',
    sfPartNameAliasMatch('1', 'Part 1') &&
    sfPartNameAliasMatch('Part 2.', '2') &&
    sfPartNameAliasMatch('I', 'Part I') &&
    !sfPartNameAliasMatch('1', 'Part 2'));
  check('sfPartNameAliasMatch: choral/band abbreviations',
    sfPartNameAliasMatch('S', 'Soprano') &&
    sfPartNameAliasMatch('Sop 1', 'Soprano 1') &&
    sfPartNameAliasMatch('Tpt 1', 'Trumpet 1') &&
    sfPartNameAliasMatch('Pno', 'Piano') &&
    !sfPartNameAliasMatch('Soprano 1', 'Soprano 2'));

  // Disjoint 5-part split score ("1", "2", "Part 1", "Part 2", "Piano") -> merges into 3 parts!
  const splitXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list>
    <score-part id="P1"><part-name>1</part-name></score-part>
    <score-part id="P2"><part-name>2</part-name></score-part>
    <score-part id="P3"><part-name>Part 1</part-name></score-part>
    <score-part id="P4"><part-name>Part 2</part-name></score-part>
    <score-part id="P5"><part-name>Piano</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><lyric number="1"><syllabic>single</syllabic><text>La</text></lyric></note>
    </measure>
    <measure number="2">
      <note><rest measure="yes"/><duration>16</duration><voice>1</voice></note>
    </measure>
  </part>
  <part id="P2">
    <measure number="1">
      <attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>
    </measure>
    <measure number="2">
      <note><rest measure="yes"/><duration>16</duration><voice>1</voice></note>
    </measure>
  </part>
  <part id="P3">
    <measure number="1">
      <attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><rest measure="yes"/><duration>8</duration><voice>1</voice></note>
    </measure>
    <measure number="2">
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>half</type><lyric number="1"><syllabic>single</syllabic><text>Da</text></lyric></note>
      <note><pitch><step>B</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>half</type></note>
    </measure>
  </part>
  <part id="P4">
    <measure number="1">
      <attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><rest measure="yes"/><duration>16</duration><voice>1</voice></note>
    </measure>
    <measure number="2">
      <note><pitch><step>F</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>
    </measure>
  </part>
  <part id="P5">
    <measure number="1">
      <attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
    </measure>
    <measure number="2">
      <note><pitch><step>G</step><octave>3</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><staff>2</staff></note>
    </measure>
  </part>
</score-partwise>`;

  const sm = sfParseMusicXml(splitXml);
  check('sfMergeSplitParts collapses 5 disjoint parts into 3 (Part 1, Part 2, Piano)',
    sm.parts.length === 3 &&
    sm.parts[0].name === 'Part 1' &&
    sm.parts[1].name === 'Part 2' &&
    sm.parts[2].name === 'Piano' &&
    sm.mergedParts.length === 2);

  // Verify merged M2 notes + lyrics + divisions rescaling (div 2 -> 4)
  const smP1M2 = sm.parts[0].measures[1].entries.filter(e => e.kind === 'note');
  check('merged Part 1 M2 preserves both notes, lyric "Da", and rescaled durations (2.0Q each)',
    smP1M2.length === 2 &&
    sfGetNoteLyric(smP1M2[0], 1) === 'Da' &&
    approx(smP1M2[0].durationQ, 2.0) &&
    approx(smP1M2[1].durationQ, 2.0));

  // Verify exported XML <part-list> matches model.parts 1-to-1 with no orphaned IDs
  const smExported = sfExportMusicXml(sm);
  const scorePartMatches = smExported.match(/<score-part\b/g) || [];
  check('exported <part-list> has exact 3 <score-part> entries with updated names',
    scorePartMatches.length === 3 &&
    smExported.includes('<part-name>Part 1</part-name>') &&
    smExported.includes('<part-name>Part 2</part-name>') &&
    !smExported.includes('id="P3"') && !smExported.includes('id="P4"'));

  // Round-trip through .mxl
  const smRe = sfParseMusicXml(sfUtf8Decode(sfUnzipMxlSync(sfExportMxl(sm))['score.musicxml'].data));
  check('.mxl round-trip preserves merged 3-part structure and playback events',
    smRe.parts.length === 3 && sfModelToPlaybackScore(smRe).events.length === 7);

  // Overlapping parts with matching alias ("1" and "Part 1" BOTH have notes in M1) must NEVER auto-merge!
  const overlapXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list>
    <score-part id="P1"><part-name>1</part-name></score-part>
    <score-part id="P2"><part-name>Part 1</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>
    </measure>
  </part>
  <part id="P2">
    <measure number="1">
      <attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`;
  const om = sfParseMusicXml(overlapXml);
  check('overlapping parts with alias names are NEVER auto-merged',
    om.parts.length === 2 && om.mergedParts.length === 0);
}

// =========================================================================
// 12. Measure Copy & Paste ('all' and 'rhythm' modes)
// =========================================================================
{
  const cpXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list><score-part id="P1"><part-name>Soprano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <direction placement="below"><direction-type><dynamics><mf/></dynamics></direction-type></direction>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>3</duration><voice>1</voice><type>quarter</type><dot/><lyric number="1"><syllabic>single</syllabic><text>Joy</text></lyric></note>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type></note>
      <note><rest/><duration>4</duration><voice>1</voice><type>half</type></note>
    </measure>
    <measure number="2">
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>half</type></note>
      <note><pitch><step>F</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>half</type></note>
    </measure>
    <measure number="3">
      <attributes><divisions>4</divisions></attributes>
      <direction placement="above"><direction-type><words>dolce</words></direction-type></direction>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><lyric number="1"><syllabic>single</syllabic><text>Sing</text></lyric></note>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>
      <note><pitch><step>B</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>
      <barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>
    </measure>
    <measure number="4">
      <note><rest measure="yes"/><duration>16</duration><voice>1</voice></note>
    </measure>
  </part>
</score-partwise>`;

  const cm = sfParseMusicXml(cpXml);
  const cpHist = new SfHistory(cm);

  // 'all' mode: copy M1..M2 (div 2) and paste onto M3..M4 (div 4) -> preserves M3 barline & rescales durations
  const clipAll = sfCopyMeasures(cm, 0, 0, 1, 'all');
  check('sfCopyMeasures("all") captures 2 measures',
    clipAll && clipAll.mode === 'all' && clipAll.count === 2 && clipAll.startNumber === '1' && clipAll.endNumber === '2');

  const pasteAllRes = sfPasteMeasures(cm, clipAll, 0, 2);
  cpHist.push('Paste all M1-2 to M3-4', cm);
  const m3Notes = cm.parts[0].measures[2].entries.filter(e => e.kind === 'note' || e.kind === 'rest');
  const m3Dirs = cm.parts[0].measures[2].entries.filter(e => e.kind === 'other' && e.tag === 'direction');
  check('sfPasteMeasures("all") copies notes, lyrics, dynamics, rescales divisions, preserves barline',
    pasteAllRes.ok && pasteAllRes.pastedCount === 2 &&
    m3Notes.length === 3 &&
    m3Notes[0].step === 'C' && approx(m3Notes[0].durationQ, 1.5) && sfGetNoteLyric(m3Notes[0], 1) === 'Joy' &&
    m3Notes[2].isRest === true && approx(m3Notes[2].durationQ, 2.0) &&
    m3Dirs.some(d => sfGetDirectionText(d) === 'mf') &&
    cm.parts[0].measures[2].repeats.back === 2);

  // Undo restores original M3 (G4, A4, B4 + dolce + "Sing")
  const cmUndo = cpHist.undo();
  check('paste all is undoable via SfHistory',
    cmUndo.parts[0].measures[2].entries.filter(e => e.kind === 'note')[0].step === 'G');

  // 'rhythm' mode: copy M1 rhythm (dotted quarter + eighth + half rest) onto M3 (which has G4, A4, B4 + "Sing" + "dolce")
  const clipRhy = sfCopyMeasures(cmUndo, 0, 0, 0, 'rhythm');
  check('sfCopyMeasures("rhythm") captures 1 measure rhythm',
    clipRhy && clipRhy.mode === 'rhythm' && clipRhy.count === 1);

  const pasteRhyM3 = sfPasteMeasures(cmUndo, clipRhy, 0, 2);
  const rM3Entries = cmUndo.parts[0].measures[2].entries.filter(e => e.kind === 'note' || e.kind === 'rest');
  const rM3Dirs = cmUndo.parts[0].measures[2].entries.filter(e => e.kind === 'other' && e.tag === 'direction');
  check('sfPasteMeasures("rhythm") applies dotted-quarter + eighth + half-rest while preserving target pitches, lyric, and direction',
    pasteRhyM3.ok &&
    rM3Entries.length === 3 &&
    rM3Entries[0].step === 'G' && approx(rM3Entries[0].durationQ, 1.5) && sfGetNoteLyric(rM3Entries[0], 1) === 'Sing' &&
    rM3Entries[1].step === 'A' && approx(rM3Entries[1].durationQ, 0.5) &&
    rM3Entries[2].isRest === true && approx(rM3Entries[2].durationQ, 2.0) &&
    rM3Dirs.some(d => sfGetDirectionText(d) === 'dolce'));

  // 'rhythm' mode onto empty/whole-rest M4 uses fallback pitch (A4 from M3)
  const pasteRhyM4 = sfPasteMeasures(cmUndo, clipRhy, 0, 3);
  const rM4Entries = cmUndo.parts[0].measures[3].entries.filter(e => e.kind === 'note' || e.kind === 'rest');
  check('sfPasteMeasures("rhythm") onto rest measure uses fallback pitch',
    pasteRhyM4.ok &&
    rM4Entries.length === 3 &&
    !rM4Entries[0].isRest && approx(rM4Entries[0].durationQ, 1.5) &&
    !rM4Entries[1].isRest && approx(rM4Entries[1].durationQ, 0.5) &&
    rM4Entries[2].isRest === true && approx(rM4Entries[2].durationQ, 2.0));

  // Round-trip pasted score through .mxl
  const cpMxlRe = sfParseMusicXml(sfUtf8Decode(sfUnzipMxlSync(sfExportMxl(cmUndo))['score.musicxml'].data));
  check('.mxl round-trip preserves rhythm-pasted measure cleanly',
    cpMxlRe.parts[0].measures[2].entries.filter(e => e.kind === 'note').length === 2 &&
    cpMxlRe.parts[0].measures[2].entries.filter(e => e.kind === 'rest').length === 1);
}

// =========================================================================
// 13. Note Input (sfStaffStepToPitch, sfPlaceNoteAt), Chord Stacking, & Grand-Staff <backup> Sync
// =========================================================================
{
  // sfStaffStepToPitch: treble, bass, alto, ledger lines, key sig, accidental override
  const trTop = sfStaffStepToPitch('G', 2, 0, 0);
  const trBot = sfStaffStepToPitch('G', 2, 8, 1); // F# in G major? bottom line is E4 (alter 0); step 2 is D5, step 0 is F#5!
  const trTopG = sfStaffStepToPitch('G', 2, 0, 1);
  const trLedgerAbove = sfStaffStepToPitch('G', 2, -2, 0); // A5
  const baTop = sfStaffStepToPitch('F', 4, 0, -2); // A3 (0)
  const baBot = sfStaffStepToPitch('F', 4, 8, 0); // G2
  const alTop = sfStaffStepToPitch('C', 3, 0, 0); // G4
  const trSharpOv = sfStaffStepToPitch('G', 2, 3, 0, 'sharp'); // C#5

  check('sfStaffStepToPitch treble top line = F5, bottom = E4, ledger -2 = A5',
    trTop.step === 'F' && trTop.octave === 5 && trTop.midi === 77 &&
    trBot.step === 'E' && trBot.octave === 4 &&
    trTopG.alter === 1 && trTopG.midi === 78 &&
    trLedgerAbove.step === 'A' && trLedgerAbove.octave === 5 && trLedgerAbove.midi === 81);
  check('sfStaffStepToPitch bass top=A3, bottom=G2, alto top=G4, override C#5',
    baTop.step === 'A' && baTop.octave === 3 &&
    baBot.step === 'G' && baBot.octave === 2 &&
    alTop.step === 'G' && alTop.octave === 4 &&
    trSharpOv.step === 'C' && trSharpOv.octave === 5 && trSharpOv.alter === 1 && trSharpOv.accidental === 'sharp');

  // sfPlaceNoteAt: split whole-measure rest -> quarter note + half + quarter rests summing to 4/4
  const npXml = makeXml([
    '<note><rest measure="yes"/><duration>16</duration><voice>1</voice></note>'
  ]);
  const npm = sfParseMusicXml(npXml);
  const npHist = new SfHistory(npm);
  const p1 = sfPlaceNoteAt(npm, { partIndex: 0, measureIndex: 0, step: 'G', octave: 4, alter: 0, type: 'quarter', dots: 0 });
  npHist.push('Place G4 quarter', npm);
  const npEnts = npm.parts[0].measures[0].entries.filter(e => e.kind === 'note' || e.kind === 'rest');
  const npSum = npEnts.reduce((s, e) => s + e.durationQ, 0);
  check('sfPlaceNoteAt splits whole-measure rest into G4 quarter + dotted-half rest (sum 4.0Q)',
    p1.ok && p1.changed && npEnts.length === 2 &&
    npEnts[0].step === 'G' && approx(npEnts[0].durationQ, 1) &&
    npEnts[1].isRest && approx(npEnts[1].durationQ, 3) &&
    approx(npSum, 4.0));

  // Replace existing note pitch
  const pRep = sfPlaceNoteAt(npm, { partIndex: 0, measureIndex: 0, targetEntryId: p1.entry.id, step: 'A', octave: 4, alter: 0, type: 'quarter', dots: 0 });
  check('sfPlaceNoteAt replaces existing note pitch cleanly',
    pRep.ok && pRep.entry.step === 'A' && pRep.entry.midi === 69);

  // Stack chord tones (sfStackChordNote & addChord)
  const st1 = sfStackChordNote(npm, p1.entry.id); // stacks C5 (+2 diatonic steps above A4)
  npHist.push('Stack C5', npm);
  check('sfStackChordNote stacks C5 above A4',
    st1.ok && st1.changed && st1.entry.isChord === true && st1.entry.step === 'C' && st1.entry.octave === 5);
  const st2 = sfPlaceNoteAt(npm, { partIndex: 0, measureIndex: 0, targetEntryId: p1.entry.id, addChord: true, step: 'E', octave: 5, alter: 0, type: 'quarter' });
  check('sfPlaceNoteAt(addChord:true) stacks 3rd tone E5',
    st2.ok && st2.changed && st2.entry.isChord === true && st2.entry.step === 'E' && st2.entry.octave === 5);
  const stDup = sfPlaceNoteAt(npm, { partIndex: 0, measureIndex: 0, targetEntryId: p1.entry.id, addChord: true, step: 'C', octave: 5, alter: 0, type: 'quarter' });
  check('sfPlaceNoteAt(addChord:true) skips duplicate chord pitch',
    stDup.ok && !stDup.changed);

  const dupletRatio = '<time-modification><actual-notes>2</actual-notes><normal-notes>3</normal-notes><normal-type>eighth</normal-type></time-modification>';
  const duplet = sfParseMusicXml(makeXml([
    `<note><pitch><step>C</step><octave>4</octave></pitch><duration>3</duration><voice>1</voice><type>eighth</type>${dupletRatio}</note>
     <note><pitch><step>D</step><octave>4</octave></pitch><duration>3</duration><voice>1</voice><type>eighth</type>${dupletRatio}</note>
     <note><rest/><duration>6</duration><voice>1</voice><type>quarter</type><dot/></note>`
  ], { beats: 6, beatType: 8 }));
  const dupletBase = duplet.parts[0].measures[0].entries.find(e => e.kind === 'note');
  const dupletStack = sfStackChordNote(duplet, dupletBase.id);
  const chordXml = sfExportMusicXml(duplet).match(/<note><chord\/>[\s\S]*?<\/note>/)?.[0];
  check('stacking an eighth-note duplet preserves its undotted notation and tuplet ratio',
    dupletStack.changed && dupletStack.entry.durationQ === dupletBase.durationQ &&
    chordXml?.includes(dupletRatio) && !chordXml.includes('<dot/>'));

  const modesXml = makeXml([`
    <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>
    <note><rest/><duration>4</duration><voice>1</voice><type>quarter</type></note>
    <note><pitch><step>D</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>
    <backup><duration>16</duration></backup>
    <note><pitch><step>G</step><octave>3</octave></pitch><duration>16</duration><voice>2</voice><type>whole</type></note>
  `]);
  const modes = sfParseMusicXml(modesXml);
  const entries = modes.parts[0].measures[0].entries;
  const [first, rest, later, otherVoice] = entries.filter(e => e.kind === 'note' || e.kind === 'rest');
  const firstIndex = entries.indexOf(first);
  const before = sfMeasureVoiceSum(modes, 0, 0, 1, '1');
  sfEditDuration(modes, first.id, 'half', false);
  check('Score Entry uses the following rest to lengthen a note without moving another note or voice',
    sfFitScoreEntry(modes, first, before, true) && !entries.includes(rest) &&
    later.onsetQ === 2 && otherVoice.onsetQ === 0);
  sfEditDuration(modes, first.id, 'quarter', false);
  check('Score Entry fills time freed by shortening a note with a rest',
    sfFitScoreEntry(modes, first, before, true) &&
    entries[firstIndex + 1].isRest && entries[firstIndex + 1].durationQ === 1 && later.onsetQ === 2);
  const candidate = sfCloneModel(modes);
  const tail = sfFindEntry(candidate, later.id).entry;
  sfEditDuration(candidate, tail.id, 'whole', false);
  check('Score Entry rejects an edit that would overfill the voice',
    !sfFitScoreEntry(candidate, tail, before, true) && later.durationQ === 2);
  check('Score Entry replaces a deleted note with a same-length rest and keeps existing rests',
    sfRemoveEntry(modes, first.id, { editMode: 'entry' }).entry?.durationQ === 1 && first.isRest &&
    !sfRemoveEntry(modes, first.id, { editMode: 'entry' }).changed);
  check('Freeform Repair removes the rest and leaves its timing open durably',
    sfRemoveEntry(modes, first.id, { editMode: 'repair' }).changed &&
    entries[firstIndex].kind === 'forward' && later.onsetQ === 2 && otherVoice.onsetQ === 0 &&
    !sfMeasureVoiceSum(modes, 0, 0, 1, '1').complete &&
    sfParseMusicXml(sfExportMusicXml(modes)).parts[0].measures[0].entries.some(e =>
      e.kind === 'note' && e.step === 'D' && e.onsetQ === 2));

  // Playback emits all 3 stacked MIDI pitches simultaneously
  const npPlay = sfModelToPlaybackScore(npm);
  check('playback emits all 3 stacked chord pitches at q=0',
    npPlay.events.length === 3 && npPlay.events.every(e => approx(e.q, 0)));

  // .mxl round-trip & undo/redo
  const npRe = sfParseMusicXml(sfUtf8Decode(sfUnzipMxlSync(sfExportMxl(npm))['score.musicxml'].data));
  check('.mxl round-trip preserves 3-note chord and split rest',
    npRe.parts[0].measures[0].entries.filter(e => e.kind === 'note').length === 3 &&
    npRe.parts[0].measures[0].entries.filter(e => e.kind === 'rest').length === 1);
  const npUndo = npHist.undo();
  check('SfHistory undo removes stacked chord',
    npUndo.parts[0].measures[0].entries.filter(e => e.kind === 'note').length === 1);

  // Grand-staff <backup> sync regression test (#69)
  const grandXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
      <note><pitch><step>F</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
      <backup><duration>4</duration></backup>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration><voice>2</voice><type>whole</type><staff>2</staff></note>
    </measure>
  </part>
</score-partwise>`;
  const gm = sfParseMusicXml(grandXml);
  const gStaff1First = gm.parts[0].measures[0].entries.find(e => e.kind === 'note' && e.staff === 1);
  // Delete 1 quarter note from Staff 1 (Staff 1 total drops 4 -> 3)
  sfDeleteOrMakeRest(gm, gStaff1First.id, 'delete');
  const gmExported = sfExportMusicXml(gm);
  const gmRe = sfParseMusicXml(gmExported);
  const gmBackup = gmRe.parts[0].measures[0].entries.find(e => e.kind === 'backup');
  const gmStaff2 = gmRe.parts[0].measures[0].entries.find(e => e.kind === 'note' && e.staff === 2);
  check('grand-staff <backup> shrinks to match edited Staff 1 total and keeps Staff 2 at onsetQ === 0',
    gmBackup && gmBackup.durationDivs === 3 && gmStaff2 && approx(gmStaff2.onsetQ, 0));

  // Regression tests (#83): sfInsertAfter on blank whole-measure rest starts at beat 1 (onsetQ === 0)
  // AND Piano Staff 2 (bass clef) defaults to D3, NOT B4!
  const blankBarXml = makeXml([
    '<note><rest measure="yes"/><duration>16</duration><voice>1</voice></note>'
  ]);
  const bbm = sfParseMusicXml(blankBarXml);
  const blankRest = bbm.parts[0].measures[0].entries.find(e => e.kind === 'rest');
  const insBeat1 = sfInsertAfter(bbm, blankRest.id, 'note', { type: 'quarter' });
  const insBeat2 = sfInsertAfter(bbm, insBeat1.entry.id, 'note', { type: 'quarter' });
  check('sfInsertAfter on blank whole-measure rest places note 1 at onsetQ===0 and note 2 at onsetQ===1',
    insBeat1.ok && approx(insBeat1.entry.onsetQ, 0) &&
    insBeat2.ok && approx(insBeat2.entry.onsetQ, 1));

  const pianoBlankXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>
      <note><pitch><step>G</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
      <backup><duration>16</duration></backup>
      <note><rest measure="yes"/><duration>16</duration><voice>2</voice><staff>2</staff></note>
    </measure>
  </part>
</score-partwise>`;
  const pbm = sfParseMusicXml(pianoBlankXml);
  const staff2Rest = pbm.parts[0].measures[0].entries.find(e => e.kind === 'rest' && e.staff === 2);
  const insBass = sfInsertAfter(pbm, staff2Rest.id, 'note', { type: 'quarter' });
  check('sfInsertAfter on Piano Staff 2 (bass clef) defaults to D3 at onsetQ===0 (not B4)',
    insBass.ok && insBass.entry.step === 'D' && insBass.entry.octave === 3 && approx(insBass.entry.onsetQ, 0));

  const pbm2 = sfParseMusicXml(pianoBlankXml);
  const staff2Rest2 = pbm2.parts[0].measures[0].entries.find(e => e.kind === 'rest' && e.staff === 2);
  const r2nBass = sfRestToNote(pbm2, staff2Rest2.id);
  check('sfRestToNote on Piano Staff 2 (bass clef) defaults to D3 (not B4)',
    r2nBass.ok && r2nBass.entry.step === 'D' && r2nBass.entry.octave === 3);

  // Grand-staff independent staff Clear / Copy / Paste (#92)
  const grandEditXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>
      <backup><duration>16</duration></backup>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>16</duration><voice>5</voice><type>whole</type><staff>2</staff></note>
    </measure>
    <measure number="2">
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
      <note><pitch><step>B</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>
      <backup><duration>16</duration></backup>
      <note><pitch><step>F</step><octave>3</octave></pitch><duration>16</duration><voice>5</voice><type>whole</type><staff>2</staff></note>
    </measure>
  </part>
</score-partwise>`;
  const gEdit = sfParseMusicXml(grandEditXml);
  const gHist = new SfHistory(gEdit);

  // Clear ONLY Staff 1 (Treble) in M1 -> Staff 2 (Bass C3) stays intact at onsetQ===0
  const clrTreble = sfClearPartMeasure(gEdit, 0, 0, 1);
  gHist.push('Clear Piano Treble M1', gEdit);
  const gM1Treble = gEdit.parts[0].measures[0].entries.filter(e => (e.kind === 'note' || e.kind === 'rest') && e.staff === 1);
  const gM1Bass = gEdit.parts[0].measures[0].entries.filter(e => (e.kind === 'note' || e.kind === 'rest') && e.staff === 2);
  check('sfClearPartMeasure(..., staff=1) clears ONLY Treble and leaves Bass C3 at onsetQ===0',
    clrTreble.ok && gM1Treble.length === 1 && gM1Treble[0].isRest && gM1Treble[0].measureRest &&
    gM1Bass.length === 1 && gM1Bass[0].step === 'C' && gM1Bass[0].octave === 3 && approx(gM1Bass[0].onsetQ, 0));

  // Copy ONLY Treble from M2 and paste ('all') onto M1 Treble -> M1 Bass C3 stays intact!
  const clipTrebleAll = sfCopyMeasures(gEdit, 0, 1, 1, 'all', 1);
  check('sfCopyMeasures(..., "all", staff=1) captures only Treble entries with staffLabel=Treble',
    clipTrebleAll && clipTrebleAll.staff === 1 && clipTrebleAll.staffLabel === 'Treble' && clipTrebleAll.measures[0].entries.length === 3);
  sfPasteMeasures(gEdit, clipTrebleAll, 0, 0, 1);
  gHist.push('Paste Treble M2->M1', gEdit);
  const gM1TrebleAfter = gEdit.parts[0].measures[0].entries.filter(e => (e.kind === 'note' || e.kind === 'rest') && e.staff === 1);
  const gM1BassAfter = gEdit.parts[0].measures[0].entries.filter(e => (e.kind === 'note' || e.kind === 'rest') && e.staff === 2);
  check('sfPasteMeasures(..., staff=1) replaces only Treble and keeps Bass C3 at onsetQ===0',
    gM1TrebleAfter.length === 3 && gM1TrebleAfter[0].step === 'G' &&
    gM1BassAfter.length === 1 && gM1BassAfter[0].step === 'C' && approx(gM1BassAfter[0].onsetQ, 0));

  // Copy ONLY Treble rhythm from M2 (quarter, quarter, half) and paste ('rhythm') onto M1 Bass (targetStaff=2)
  // -> M1 Bass keeps F/C3 pitch, gets quarter-quarter-half rhythm, voice does NOT collide with Treble voice 1, Treble untouched!
  const clipTrebleRhy = sfCopyMeasures(gEdit, 0, 1, 1, 'rhythm', 1);
  sfPasteMeasures(gEdit, clipTrebleRhy, 0, 0, 2);
  const gM1TrebleRhy = gEdit.parts[0].measures[0].entries.filter(e => (e.kind === 'note' || e.kind === 'rest') && e.staff === 1);
  const gM1BassRhy = gEdit.parts[0].measures[0].entries.filter(e => (e.kind === 'note' || e.kind === 'rest') && e.staff === 2);
  check('sfPasteMeasures("rhythm", targetStaff=2) pastes rhythm onto Bass keeping C3, non-colliding voice, and Treble untouched',
    gM1TrebleRhy.length === 3 && gM1TrebleRhy[0].step === 'G' &&
    gM1BassRhy.length === 3 && gM1BassRhy[0].step === 'C' && approx(gM1BassRhy[0].durationQ, 1) &&
    approx(gM1BassRhy[2].durationQ, 2) && approx(gM1BassRhy[0].onsetQ, 0) &&
    gM1BassRhy[0].voice !== gM1TrebleRhy[0].voice);

  // .mxl round-trip & undo
  const gRe = sfParseMusicXml(sfUtf8Decode(sfUnzipMxlSync(sfExportMxl(gEdit))['score.musicxml'].data));
  const gReBass = gRe.parts[0].measures[0].entries.filter(e => e.kind === 'note' && e.staff === 2);
  check('.mxl round-trip preserves independent grand-staff paste with Bass at onsetQ===0',
    gReBass.length === 3 && approx(gReBass[0].onsetQ, 0));
  const gUndo = gHist.undo();
  check('SfHistory undo restores grand-staff state cleanly',
    gUndo.parts[0].measures[0].entries.filter(e => e.kind === 'note' && e.staff === 2).length === 1);
}

// =========================================================================
// 14. OCR Lyric Cleanup, Cross-Part Signature Consensus, & 1-Click Rhythm Auto-Fix
// =========================================================================
{
  // 14a. sfCleanOcrLyrics
  const ocrLyrXml = makeXml([
    '<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type>' +
    '<lyric number="1"><syllabic>single</syllabic><text>ste‘f</text></lyric></note>' +
    '<note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type>' +
    '<lyric number="1"><syllabic>single</syllabic><text>Tore</text></lyric></note>' +
    '<note><pitch><step>B</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type>' +
    '<lyric number="1"><syllabic>single</syllabic><text>love|</text></lyric></note>' +
    '<note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type>' +
    '<lyric number="1"><syllabic>single</syllabic><text>I’m</text></lyric></note>'
  ]);
  const olm = sfParseMusicXml(ocrLyrXml);
  const olNotes = olm.parts[0].measures[0].entries.filter(e => e.kind === 'note');
  const cleanRes = sfCleanOcrLyrics(olm, ['monster', 'ster', 'fore', 'love', "I'm"]);
  check('sfCleanOcrLyrics fixes "ste‘f"->"ster", "Tore"->"Fore", "love|"->"love" and normalizes "I’m"->"I\'m"',
    cleanRes.fixedCount === 4 &&
    sfGetNoteLyric(olNotes[0], 1) === 'ster' &&
    sfGetNoteLyric(olNotes[1], 1) === 'Fore' &&
    sfGetNoteLyric(olNotes[2], 1) === 'love' &&
    sfGetNoteLyric(olNotes[3], 1) === "I'm");

  // 14b. sfAlignPartSignatures (concert-pitch outlier fixed; transposing Bb Trumpet preserved!)
  const sigXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list>
    <score-part id="P1"><part-name>Soprano</part-name></score-part>
    <score-part id="P2"><part-name>Alto</part-name></score-part>
    <score-part id="P3"><part-name>Piano</part-name></score-part>
    <score-part id="P4"><part-name>Bb Trumpet</part-name></score-part>
  </part-list>
  <part id="P1"><measure number="1">
    <attributes><divisions>4</divisions><key><fifths>-2</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
    <note><pitch><step>B</step><alter>-1</alter><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>
  </measure></part>
  <part id="P2"><measure number="1">
    <attributes><divisions>4</divisions><key><fifths>-2</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
    <note><pitch><step>G</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>
  </measure></part>
  <part id="P3"><measure number="1">
    <attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
    <note><pitch><step>B</step><alter>-1</alter><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>
  </measure></part>
  <part id="P4"><measure number="1">
    <attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef><transpose><diatonic>-1</diatonic><chromatic>-2</chromatic></transpose></attributes>
    <note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>
  </measure></part>
</score-partwise>`;
  const sm = sfParseMusicXml(sigXml);
  check('sfAlignPartSignatures fixes Piano 3/4->4/4 & key 0->-2, preserves Bb Trumpet fifths=0',
    sm.parts[2].measures[0].time.beats === 4 &&
    sm.parts[2].measures[0].key.fifths === -2 &&
    sm.parts[3].measures[0].key.fifths === 0 &&
    sm.autoRepairs.length === 2);

  // 14c. sfSuggestRhythmFixes + sfApplyRhythmFix across all 4 fix kinds (M0 is clean 4/4 so M1 isn't treated as pickup)
  // M1: missing dot (quarter G4 + eighth A4 + half B4 = 3.5 beats -> add dot to G4)
  // M2: extra dot (dotted quarter C5 + quarter D5 + half E5 = 4.5 beats -> remove dot from C5)
  // M3: wrong duration (eighth F4 + quarter G4 + half A4 = 3.5 beats -> change F4 to quarter)
  // M4: trailing rest fill (3 quarter notes = 3.0 beats -> add quarter rest; not a missing-dot bar)
  const rhyXml = makeXml([
    '<note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>',
    '<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>' +
    '<note><pitch><step>A</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type></note>' +
    '<note><pitch><step>B</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>',
    '<note><pitch><step>C</step><octave>5</octave></pitch><duration>6</duration><voice>1</voice><type>quarter</type><dot/></note>' +
    '<note><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>' +
    '<note><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>',
    '<note><pitch><step>F</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type></note>' +
    '<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>' +
    '<note><pitch><step>A</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>',
    '<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>' +
    '<note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>' +
    '<note><pitch><step>B</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>'
  ], { partName: 'Soprano' });
  const rm = sfParseMusicXml(rhyXml);
  // Revert M1 and M3's auto-repaired dots so we also test manual sfSuggestRhythmFixes('add_dot', 'change_duration')
  const rmM1 = rm.parts[0].measures[1];
  const rmM1N0 = rmM1.entries.find(e => e.kind === 'note');
  rmM1N0.dots = 0;
  rmM1N0.durationDivs = rmM1.divisions;
  rmM1N0.durationQ = 1;
  sfRecalcMeasureOnsets(rmM1);
  const rmM3 = rm.parts[0].measures[3];
  const rmM3N1 = rmM3.entries.filter(e => e.kind === 'note')[1];
  rmM3N1.dots = 0;
  rmM3N1.durationDivs = rmM3.divisions;
  rmM3N1.durationQ = 1;
  sfRecalcMeasureOnsets(rmM3);
  const rFlags0 = sfAnalyzeFlags(rm);
  const sugs = sfSuggestRhythmFixes(rm, rFlags0);

  const sAddDot = sugs.find(s => s.measureIndex === 1 && s.kind === 'add_dot');
  const sRemDot = sugs.find(s => s.measureIndex === 2 && s.kind === 'remove_dot');
  const sChgDur = sugs.find(s => s.measureIndex === 3 && s.kind === 'change_duration' && s.newType === 'quarter');
  const sFillRest = sugs.find(s => s.measureIndex === 4 && s.kind === 'fill_rest' && s.restType === 'quarter');

  check('sfSuggestRhythmFixes detects add_dot, remove_dot, change_duration, and fill_rest',
    !!sAddDot && !!sRemDot && !!sChgDur && !!sFillRest);

  check('sfApplyRhythmFix applies all 4 fixes cleanly',
    sfApplyRhythmFix(rm, sAddDot).ok &&
    sfApplyRhythmFix(rm, sRemDot).ok &&
    sfApplyRhythmFix(rm, sChgDur).ok &&
    sfApplyRhythmFix(rm, sFillRest).ok);

  const rFlagsAfter = sfAnalyzeFlags(rm);
  check('all duration_mismatch flags clear completely after applying rhythm auto-fixes',
    rFlagsAfter.measures.every(m => !m.findings.some(f => f.rule === 'duration_mismatch')));
}

// =========================================================================
// 15. Selectable & Deletable Ties (sfRemoveTie + SVG data-sf-tie Tagging)
// =========================================================================
{
  const tieSplitXml = makeXml([
    '<note><pitch><step>G</step><octave>4</octave></pitch><duration>8</duration><tie type="start"/><voice>1</voice><type>half</type><notations><tied type="start"/></notations></note>' +
    '<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><tie type="stop"/><voice>1</voice><type>quarter</type><notations><tied type="stop"/></notations></note>' +
    '<note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><tie type="start"/><voice>1</voice><type>quarter</type><notations><tied type="start"/></notations></note>',
    '<note><pitch><step>A</step><octave>4</octave></pitch><duration>16</duration><tie type="stop"/><voice>1</voice><type>whole</type><notations><tied type="stop"/></notations></note>'
  ]);
  const tm = sfParseMusicXml(tieSplitXml);
  const tHist = new SfHistory(tm);
  const tM0 = tm.parts[0].measures[0].entries.filter(e => e.kind === 'note');
  const tM1 = tm.parts[0].measures[1].entries.filter(e => e.kind === 'note');

  // Before removing ties: 2 merged playback events (G4 3.0Q, A4 5.0Q)
  const playBefore = sfModelToPlaybackScore(tm);
  check('tied score initially emits 2 merged playback events', playBefore.events.length === 2);

  // Remove intra-measure tie G4->G4
  const remIntra = sfRemoveTie(tm, tM0[0].id);
  tHist.push('Remove intra-measure tie', tm);
  check('sfRemoveTie removes intra-measure tie and preserves both notes',
    remIntra.ok && remIntra.changed &&
    tM0[0].ties.length === 0 && tM0[1].ties.length === 0 &&
    !tM0[0].extraXml.includes('<tied') && !tM0[1].extraXml.includes('<tied') &&
    approx(tM0[0].durationQ, 2) && approx(tM0[1].durationQ, 1));

  // Remove across-barline tie A4(m0)->A4(m1) by passing the stop note id!
  const remBarline = sfRemoveTie(tm, tM1[0].id);
  check('sfRemoveTie on stop note removes across-barline tie cleanly',
    remBarline.ok && remBarline.changed &&
    tM0[2].ties.length === 0 && tM1[0].ties.length === 0 &&
    !tM0[2].extraXml.includes('<tied') && !tM1[0].extraXml.includes('<tied'));

  // Playback now emits 4 separate events!
  const playAfter = sfModelToPlaybackScore(tm);
  check('playback emits 4 separate untied events after removing both ties',
    playAfter.events.length === 4);

  // .mxl round-trip preserves untied notes
  const tmRe = sfParseMusicXml(sfUtf8Decode(sfUnzipMxlSync(sfExportMxl(tm))['score.musicxml'].data));
  check('.mxl round-trip preserves untied notes',
    tmRe.parts[0].measures[0].entries.filter(e => e.kind === 'note').every(n => n.ties.length === 0));

  // Undo restores intra-measure tie on G4->G4 (and A4 barline tie before remBarline)
  const tmUndo = tHist.undo();
  const uNotes = tmUndo.parts[0].measures[0].entries.filter(e => e.kind === 'note');
  check('SfHistory undo restores removed tie',
    uNotes[0].ties.includes('start') && uNotes[1].ties.includes('stop'));

  // SVG tie tagging in sfBuildTapMap
  function mkTieMockEl(cls, x, y) {
    const attrs = { class: cls };
    return {
      attrs,
      setAttribute(k, v) { attrs[k] = v; },
      getAttribute(k) { return attrs[k]; },
      getBoundingClientRect() { return { left: x, right: x + 30, top: y, bottom: y + 8, width: 30, height: 8 }; }
    };
  }
  const nG0Svg = mkTieMockEl('vf-stavenote', 100, 60);
  const nG1Svg = mkTieMockEl('vf-stavenote', 150, 60);
  const nA0Svg = mkTieMockEl('vf-stavenote', 200, 55);
  const tieArcSvg = mkTieMockEl('vf-stavetie', 110, 62);
  const slurArcSvg = mkTieMockEl('vf-slur', 110, 50);
  const mockSvg = {
    querySelectorAll: sel => sel === 'text' ? [] : [tieArcSvg, slurArcSvg]
  };
  const instP1 = { IdString: 'P1', Visible: true };
  const mockML = [[{
    ParentStaff: { Id: 1, ParentInstrument: instP1 },
    staffEntries: [
      { relInMeasureTimestamp: { RealValue: 0 }, graphicalVoiceEntries: [{ parentVoiceEntry: { ParentVoice: { VoiceId: 1 } }, notes: [{ sourceNote: { isRest: () => false, Pitch: { halfTone: 67 - 12 }, Length: { RealValue: 0.5 } }, getSVGGElement: () => nG0Svg }] }] },
      { relInMeasureTimestamp: { RealValue: 0.5 }, graphicalVoiceEntries: [{ parentVoiceEntry: { ParentVoice: { VoiceId: 1 } }, notes: [{ sourceNote: { isRest: () => false, Pitch: { halfTone: 67 - 12 }, Length: { RealValue: 0.25 } }, getSVGGElement: () => nG1Svg }] }] },
      { relInMeasureTimestamp: { RealValue: 0.75 }, graphicalVoiceEntries: [{ parentVoiceEntry: { ParentVoice: { VoiceId: 1 } }, notes: [{ sourceNote: { isRest: () => false, Pitch: { halfTone: 69 - 12 }, Length: { RealValue: 0.25 } }, getSVGGElement: () => nA0Svg }] }] }
    ]
  }]];
  const tieMap = sfBuildTapMap(tmUndo, mockML, [instP1], mockSvg);
  check('sfBuildTapMap tags .vf-stavetie with data-sf-tie and ignores slurs',
    tieArcSvg.getAttribute('data-sf-tie') === uNotes[0].id &&
    !slurArcSvg.getAttribute('data-sf-tie') &&
    Array.isArray(tieMap.ties) && tieMap.ties.length === 1);

  // Curly-quote lyric + .vf-dynamics SVG tagging (#120)
  sfSetNoteLyric(tmUndo, uNotes[0].id, '\u2018Cause');
  const dynDir = sfAddDirectionText(tmUndo, 0, 0, 'mf', { onsetQ: 0 });
  const curlyLyrSvg = mkTieMockEl('vf-lyric', 100, 95);
  curlyLyrSvg.textContent = "'Cause";
  const vfDynSvg = mkTieMockEl('vf-dynamics', 102, 80);
  const mockSvgDyn = {
    querySelectorAll: sel => sel === 'text' ? [curlyLyrSvg] : (sel.includes('vf-dynamics') ? [vfDynSvg] : [])
  };
  sfBuildTapMap(tmUndo, mockML, [instP1], mockSvgDyn);
  check('sfBuildTapMap matches curly-quote lyric and tags .vf-dynamics with data-sf-dir',
    curlyLyrSvg.getAttribute('data-sf-lyric') === uNotes[0].id &&
    vfDynSvg.getAttribute('data-sf-dir') === dynDir.entry.id);
}

// =========================================================================
// 16. Scan Mode Filtering (sfFilterScoreByMode: full, notes-lyrics, notes-only)
// =========================================================================
{
  const modeXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list><score-part id="P1"><part-name>Soprano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <direction placement="above"><direction-type><words>Allegro</words></direction-type></direction>
      <direction placement="below"><direction-type><dynamics><mf/></dynamics></direction-type></direction>
      <harmony><root><root-step>C</root-step></root><kind>major</kind></harmony>
      <note>
        <pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><tie type="start"/><voice>1</voice><type>quarter</type>
        <notations><tied type="start"/><slur type="start" number="1"/><articulations><staccato/></articulations><fermata type="upright"/></notations>
        <lyric number="1"><syllabic>single</syllabic><text>Sing</text></lyric>
      </note>
      <note>
        <pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><tie type="stop"/><voice>1</voice><type>quarter</type>
        <notations><tied type="stop"/><slur type="stop" number="1"/></notations>
        <lyric number="1"><syllabic>single</syllabic><text>out</text></lyric>
      </note>
      <note>
        <pitch><step>B</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><notehead>x</notehead>
        <lyric number="1"><syllabic>single</syllabic><text>hey!</text></lyric>
      </note>
    </measure>
  </part>
</score-partwise>`;

  // 'full' mode is a no-op
  const mFull = sfParseMusicXml(modeXml);
  const resFull = sfFilterScoreByMode(mFull, 'full');
  check('sfFilterScoreByMode("full") is a no-op',
    resFull.mode === 'full' && resFull.removedDirections === 0 && resFull.removedLyrics === 0 && resFull.removedNotations === 0);

  // 'notes-lyrics' strips directions, harmony, slur/articulations/fermata, keeps lyrics, ties, and spoken X-notehead
  const mNL = sfParseMusicXml(modeXml);
  const resNL = sfFilterScoreByMode(mNL, 'notes-lyrics');
  const nlNotes = mNL.parts[0].measures[0].entries.filter(e => e.kind === 'note');
  const nlXml = sfExportMusicXml(mNL);
  const nlRe = sfParseMusicXml(nlXml);
  check('sfFilterScoreByMode("notes-lyrics") removes directions/harmony/noisy notations while keeping lyrics, ties, spoken',
    resNL.mode === 'notes-lyrics' &&
    resNL.removedDirections === 3 &&
    resNL.removedLyrics === 0 &&
    resNL.removedNotations >= 4 &&
    nlNotes[0].ties.includes('start') && nlNotes[1].ties.includes('stop') &&
    nlNotes[2].spoken === true &&
    sfGetNoteLyric(nlNotes[0], 1) === 'Sing' &&
    !nlXml.includes('<slur') && !nlXml.includes('<staccato') && !nlXml.includes('<fermata') && !nlXml.includes('<harmony') &&
    nlXml.includes('<tied type="start"/>') && nlRe.parts[0].measures[0].entries.filter(e => e.kind === 'note')[0].ties.includes('start'));

  // 'notes-only' also removes all lyrics while preserving ties and spoken X-notehead
  const mNO = sfParseMusicXml(modeXml);
  const resNO = sfFilterScoreByMode(mNO, 'notes-only');
  const noNotes = mNO.parts[0].measures[0].entries.filter(e => e.kind === 'note');
  const noXml = sfExportMusicXml(mNO);
  check('sfFilterScoreByMode("notes-only") also removes all lyrics while keeping ties and spoken X-notehead',
    resNO.mode === 'notes-only' &&
    resNO.removedDirections === 3 &&
    resNO.removedLyrics === 3 &&
    noNotes[0].ties.includes('start') && noNotes[1].ties.includes('stop') &&
    noNotes[2].spoken === true &&
    !noXml.includes('<lyric') && noXml.includes('<tied type="start"/>'));
}

// =========================================================================
// 17. Header / Credit / Title / Metronome Erasure & Tap-Map Tagging (#141)
// =========================================================================
{
  const hdrXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <work><work-title>Messy OMR Title</work-title></work>
  <movement-title>Movement I</movement-title>
  <identification>
    <creator type="composer">Jane Composer</creator>
    <creator type="lyricist">Bob Lyricist</creator>
  </identification>
  <defaults><scaling><millimeters>7</millimeters><tenths>40</tenths></scaling></defaults>
  <credit page="1"><credit-words>Page 1 Junk Header</credit-words></credit>
  <credit page="1"><credit-words>Copyright 2026</credit-words></credit>
  <part-list><score-part id="P1"><part-name>Soprano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>69</per-minute></metronome></direction-type><sound tempo="69"/></direction>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`;

  const hm = sfParseMusicXml(hdrXml);
  const hTexts = sfGetHeaderTexts(hm);
  check('sfGetHeaderTexts extracts work-title, movement-title, creators, and credits',
    hTexts.length === 6 &&
    hTexts.some(h => h.kind === 'work-title' && h.text === 'Messy OMR Title') &&
    hTexts.some(h => h.kind === 'movement-title' && h.text === 'Movement I') &&
    hTexts.filter(h => h.kind === 'creator').length === 2 &&
    hTexts.filter(h => h.kind === 'credit').length === 2);

  // Remove a single credit by text and work-title by spec, keeping <part-list> & <defaults> intact
  const remCredit = sfRemoveHeaderText(hm, 'Page 1 Junk Header');
  const remTitle = sfRemoveHeaderText(hm, { kind: 'work-title', index: 0, text: 'Messy OMR Title' });
  check('sfRemoveHeaderText removes targeted credit and work-title while keeping part-list & defaults',
    remCredit === true && remTitle === true &&
    hm.workTitle === '' &&
    hm.headerXml.includes('<part-list>') &&
    hm.headerXml.includes('<defaults>') &&
    !hm.headerXml.includes('Page 1 Junk Header') &&
    !hm.headerXml.includes('Messy OMR Title') &&
    hm.headerXml.includes('Copyright 2026'));

  // Clear all remaining header credits/creators/movement-title
  const clearedN = sfClearHeaderCredits(hm, { includeTitle: true });
  const hmExported = sfExportMusicXml(hm);
  const hmRe = sfParseMusicXml(hmExported);
  check('sfClearHeaderCredits removes remaining credits/creators while keeping part-list & defaults, re-parses cleanly',
    clearedN >= 4 &&
    sfGetHeaderTexts(hm).length === 0 &&
    hmExported.includes('<part-list>') &&
    hmExported.includes('<defaults>') &&
    !hmExported.includes('Copyright 2026') &&
    hmRe.parts.length === 1);

  // sfBuildTapMap tags header <text> with data-sf-header and metronome "= 69" with data-sf-dir
  const hm2 = sfParseMusicXml(hdrXml);
  const metroDir = hm2.parts[0].measures[0].entries.find(e => e.kind === 'other' && e.tag === 'direction');
  function mkEl(txt, x, y) {
    const attrs = {};
    return {
      textContent: txt,
      attrs,
      setAttribute(k, v) { attrs[k] = v; },
      getAttribute(k) { return attrs[k]; },
      getBoundingClientRect() { return { left: x, right: x + 40, top: y, bottom: y + 12, width: 40, height: 12 }; }
    };
  }
  const nC5 = mkEl('', 100, 80);
  const metroTxt = mkEl('♩ = 69', 102, 55);
  const hdrTitleTxt = mkEl('Messy OMR Title', 200, 10);
  const hdrCreditTxt = mkEl('Page 1 Junk Header', 50, 15);
  const mockSvgHdr = { querySelectorAll: sel => sel === 'text' ? [metroTxt, hdrTitleTxt, hdrCreditTxt] : [] };
  const instP1 = { IdString: 'P1', Visible: true };
  const mockML = [[{
    ParentStaff: { Id: 1, ParentInstrument: instP1 },
    staffEntries: [{
      relInMeasureTimestamp: { RealValue: 0 },
      graphicalVoiceEntries: [{
        parentVoiceEntry: { ParentVoice: { VoiceId: 1 } },
        notes: [{ sourceNote: { isRest: () => false, Pitch: { halfTone: 72 - 12 }, Length: { RealValue: 1 } }, getSVGGElement: () => nC5 }]
      }]
    }]
  }]];
  sfBuildTapMap(hm2, mockML, [instP1], mockSvgHdr);
  check('sfBuildTapMap tags metronome "= 69" with data-sf-dir and header/credit text with data-sf-header',
    metroTxt.getAttribute('data-sf-dir') === metroDir.id &&
    hdrTitleTxt.getAttribute('data-sf-header') === '1' &&
    hdrCreditTxt.getAttribute('data-sf-header') === '1' &&
    hdrCreditTxt.getAttribute('data-sf-header-text') === 'Page 1 Junk Header');
}

// =========================================================================
// 18. Time Signature Editing, Mid-Score Propagation & Beat-Count Consensus (#143)
// =========================================================================
{
  // 18a. sfGetEffectiveTimeSig, sfSetMeasureTimeSig (thisBarOnly vs forward), sfRemoveMeasureTimeSig
  const tsXml = makeXml([
    '<note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>',
    '<note><pitch><step>D</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>' +
    '<note><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>',
    '<note><pitch><step>F</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>'
  ], { partName: 'Soprano' });
  const tsm = sfParseMusicXml(tsXml);
  check('sfGetEffectiveTimeSig M0 explicit=true 4/4, M1 explicit=false 4/4',
    sfGetEffectiveTimeSig(tsm, 0).explicit === true &&
    sfGetEffectiveTimeSig(tsm, 1).explicit === false &&
    sfGetEffectiveTimeSig(tsm, 1).beats === 4);

  // Suggest 6/4 (1 bar) on M1
  const tsSugs = sfSuggestTimeSigChanges(tsm);
  check('sfSuggestTimeSigChanges detects M1 as 6/4 (1 bar) with thisBarOnly=true',
    tsSugs.length === 1 && tsSugs[0].measureIndex === 1 && tsSugs[0].beats === 6 && tsSugs[0].beatType === 4 && tsSugs[0].thisBarOnly === true);

  // Apply thisBarOnly:true on M1 -> M1 becomes 6/4 (explicit), M2 stays 4/4 (explicit)
  sfSetMeasureTimeSig(tsm, 1, 6, 4, { thisBarOnly: true });
  check('sfSetMeasureTimeSig(thisBarOnly:true) sets M1=6/4 and restores M2=4/4, clearing duration_mismatch',
    sfGetEffectiveTimeSig(tsm, 1).beats === 6 && sfGetEffectiveTimeSig(tsm, 1).explicit === true &&
    sfGetEffectiveTimeSig(tsm, 2).beats === 4 && sfGetEffectiveTimeSig(tsm, 2).explicit === true &&
    sfAnalyzeFlags(tsm).flaggedCount === 0);

  // Remove explicit time sig on M1 -> reverts M1 to 4/4; M0 cannot be removed
  check('sfRemoveMeasureTimeSig(0) returns false, sfRemoveMeasureTimeSig(1) reverts M1 to 4/4',
    sfRemoveMeasureTimeSig(tsm, 0) === false &&
    sfRemoveMeasureTimeSig(tsm, 1) === true &&
    sfGetEffectiveTimeSig(tsm, 1).beats === 4 && sfGetEffectiveTimeSig(tsm, 1).explicit === false);

  // 18b. Mid-score single-staff propagation in sfAlignPartSignatures
  const midPropXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list><score-part id="P1"><part-name>Soprano</part-name></score-part><score-part id="P2"><part-name>Alto</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1"><attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note></measure>
    <measure number="2"><attributes><time><beats>3</beats><beat-type>4</beat-type></time></attributes>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>12</duration><voice>1</voice><type>half</type><dot/></note></measure>
  </part>
  <part id="P2">
    <measure number="1"><attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note></measure>
    <measure number="2">
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>12</duration><voice>1</voice><type>half</type><dot/></note></measure>
  </part>
</score-partwise>`;
  const mpm = sfParseMusicXml(midPropXml);
  check('mid-score explicit 3/4 on P1 M2 propagates to P2 M2 automatically',
    mpm.parts[1].measures[1].time.beats === 3 && mpm.parts[1].measures[1].time.beatType === 4 &&
    sfAnalyzeFlags(mpm).flaggedCount === 0);

  // 18c. High-confidence sfAutoInferTimeSigChanges (>=2 consecutive bars where all >=2 staves agree on 3/4)
  const inferXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list><score-part id="P1"><part-name>Soprano</part-name></score-part><score-part id="P2"><part-name>Alto</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1"><attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note></measure>
    <measure number="2"><note><pitch><step>D</step><octave>5</octave></pitch><duration>12</duration><voice>1</voice><type>half</type><dot/></note></measure>
    <measure number="3"><note><pitch><step>E</step><octave>5</octave></pitch><duration>12</duration><voice>1</voice><type>half</type><dot/></note></measure>
  </part>
  <part id="P2">
    <measure number="1"><attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note></measure>
    <measure number="2"><note><pitch><step>A</step><octave>4</octave></pitch><duration>12</duration><voice>1</voice><type>half</type><dot/></note></measure>
    <measure number="3"><note><pitch><step>B</step><octave>4</octave></pitch><duration>12</duration><voice>1</voice><type>half</type><dot/></note></measure>
  </part>
</score-partwise>`;
  const infm = sfParseMusicXml(inferXml);
  check('sfAutoInferTimeSigChanges infers 3/4 across 2 consecutive unanimous bars',
    infm.parts[0].measures[1].time.beats === 3 &&
    infm.parts[1].measures[2].time.beats === 3 &&
    sfAnalyzeFlags(infm).flaggedCount === 0);

  // Two half-length bars are one printed bar split over a line break: the meter stays as printed.
  const splitXml = inferXml.replace(/<duration>12<\/duration><voice>1<\/voice><type>half<\/type><dot\/>/g,
    '<duration>8</duration><voice>1</voice><type>half</type>');
  check('a bar split in two halves is not read as a new meter',
    sfParseMusicXml(splitXml).parts.every(p => p.measures.every(m => m.time.beats === 4 && m.time.beatType === 4)));
  check('a teacher who said the meter changes still gets 2/4 there',
    sfParseMusicXml(splitXml, { hints: { meterMode: 'changes' } }).parts[0].measures[1].time.beats === 2);
}

// =========================================================================
// 19. Tempo Editor Model Helpers (#152)
// =========================================================================
{
  const tmpXml = makeXml([
    '<note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>',
    '<note><pitch><step>D</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>'
  ], { partName: 'Soprano' });
  const tm = sfParseMusicXml(tmpXml);

  // Default fallback when no tempo direction exists
  const tDef = sfGetMeasureTempo(tm, 1);
  check('sfGetMeasureTempo defaults to 100 quarter explicit=false',
    tDef.bpm === 100 && tDef.beatUnit === 'quarter' && tDef.beatUnitDot === false && tDef.explicit === false);

  // Set dotted-quarter = 72 ("Slowly") at M0 -> quarterBpm = 108 in playback & XML
  sfSetMeasureTempo(tm, 0, 72, { beatUnit: 'quarter', beatUnitDot: true, label: 'Slowly' });
  const t0 = sfGetMeasureTempo(tm, 0);
  const t1 = sfGetMeasureTempo(tm, 1);
  check('sfSetMeasureTempo sets explicit M0 dotted-quarter=72 and M1 inherits explicit=false',
    t0.bpm === 72 && t0.beatUnit === 'quarter' && t0.beatUnitDot === true && t0.label === 'Slowly' && t0.explicit === true &&
    t1.bpm === 72 && t1.beatUnitDot === true && t1.explicit === false);

  // Playback obeys quarter-note BPM (72 * 1.5 = 108)
  const play0 = sfModelToPlaybackScore(tm);
  check('sfModelToPlaybackScore obeys dotted-quarter=72 as 108 quarter-BPM',
    play0.tempos[0].bpm === 108 && play0.ptempos[0].bpm === 108);

  // Clamping 20..300 and replacing duplicate tempo on M0
  sfSetMeasureTempo(tm, 0, 500, { beatUnit: 'half' });
  check('sfSetMeasureTempo clamps to 300 and replaces existing tempo cleanly',
    sfGetMeasureTempo(tm, 0).bpm === 300 &&
    sfGetMeasureTempo(tm, 0).beatUnit === 'half' &&
    tm.parts[0].measures[0].entries.filter(e => e.tempoBpm > 0).length === 1);

  // Round-trip through .mxl
  const tmRe = sfParseMusicXml(sfUtf8Decode(sfUnzipMxlSync(sfExportMxl(tm))['score.musicxml'].data));
  check('.mxl round-trip preserves set tempo (bpm=300, beatUnit=half)',
    sfGetMeasureTempo(tmRe, 0).bpm === 300 && sfGetMeasureTempo(tmRe, 0).beatUnit === 'half');

  // Remove tempo at M0
  const remOk = sfRemoveMeasureTempo(tm, 0);
  check('sfRemoveMeasureTempo removes tempo and reverts to default 100',
    remOk === true && sfGetMeasureTempo(tm, 0).explicit === false && sfGetMeasureTempo(tm, 0).bpm === 100);
}

// =========================================================================
// 20. Key Signature Editor Helpers (#154)
// =========================================================================
{
  const keyXml = makeXml([
    '<note><pitch><step>B</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>' +
    '<note><pitch><step>F</step><alter>1</alter><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><accidental>sharp</accidental></note>',
    '<note><pitch><step>E</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>'
  ], { fifths: 0, partName: 'Soprano' });
  const km = sfParseMusicXml(keyXml);

  check('sfGetEffectiveKeySig M0 explicit=true fifths=0, M1 explicit=false fifths=0',
    sfGetEffectiveKeySig(km, 0).explicit === true && sfGetEffectiveKeySig(km, 0).fifths === 0 &&
    sfGetEffectiveKeySig(km, 1).explicit === false && sfGetEffectiveKeySig(km, 1).fifths === 0);

  // Set Bb major (-2 fifths) at M0 with updateUnmarkedPitches=true:
  // Unmarked B4 -> Bb4 (alter -1), unmarked E5 -> Eb5 (alter -1), while explicit F#4 keeps alter=1!
  sfSetMeasureKeySig(km, 0, -2, { updateUnmarkedPitches: true });
  const kM0Notes = km.parts[0].measures[0].entries.filter(e => e.kind === 'note');
  const kM1Notes = km.parts[0].measures[1].entries.filter(e => e.kind === 'note');
  check('sfSetMeasureKeySig(-2, updateUnmarkedPitches:true) updates unmarked B4->Bb4, E5->Eb5 and preserves explicit F#4',
    sfGetEffectiveKeySig(km, 0).fifths === -2 &&
    kM0Notes[0].alter === -1 && kM0Notes[0].midi === 70 &&
    kM0Notes[1].alter === 1 && kM0Notes[1].accidental === 'sharp' &&
    kM1Notes[0].alter === -1 && kM1Notes[0].midi === 75);

  // Set G major (+1 fifth) at M1 with updateUnmarkedPitches=false -> M1 E5 stays alter=-1
  sfSetMeasureKeySig(km, 1, 1, { updateUnmarkedPitches: false });
  check('sfSetMeasureKeySig(1, updateUnmarkedPitches:false) leaves M1 pitch alters unchanged',
    sfGetEffectiveKeySig(km, 1).explicit === true && sfGetEffectiveKeySig(km, 1).fifths === 1 &&
    kM1Notes[0].alter === -1);

  // Round-trip XML export preserves both M0 (-2) and M1 (+1)
  const kmRe = sfParseMusicXml(sfExportMusicXml(km));
  check('XML round-trip preserves M0 fifths=-2 and M1 fifths=+1',
    sfGetEffectiveKeySig(kmRe, 0).fifths === -2 &&
    sfGetEffectiveKeySig(kmRe, 1).fifths === 1 && sfGetEffectiveKeySig(kmRe, 1).explicit === true);

  // sfRemoveMeasureKeySig: M0 cannot be removed, M1 reverts to M0 (-2)
  check('sfRemoveMeasureKeySig(0) returns false, sfRemoveMeasureKeySig(1) reverts M1 to -2',
    sfRemoveMeasureKeySig(km, 0) === false &&
    sfRemoveMeasureKeySig(km, 1) === true &&
    sfGetEffectiveKeySig(km, 1).explicit === false && sfGetEffectiveKeySig(km, 1).fifths === -2);
}

// =========================================================================
// 21. Structured entry.lyrics Multi-Verse Round-Trip & Data-Loss Check (#170)
// =========================================================================
{
  const multiVerseXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list><score-part id="P1"><part-name>Choir</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note>
        <pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type>
        <lyric number="1"><syllabic>begin</syllabic><text>A</text></lyric>
        <lyric number="2"><syllabic>middle</syllabic><text>bide</text><extend/></lyric>
      </note>
      <note>
        <pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type>
        <lyric number="1"><syllabic>end</syllabic><text>men</text><extend type="start"/></lyric>
      </note>
      <note>
        <pitch><step>B</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type>
        <lyric number="part1verse1"><syllabic>single</syllabic><text>Verum</text></lyric>
      </note>
    </measure>
  </part>
</score-partwise>`;

  const mv0 = sfParseMusicXml(multiVerseXml);
  const mv0Notes = mv0.parts[0].measures[0].entries.filter(e => e.kind === 'note');

  // (a) Plain load -> sfExportMusicXml -> re-parse
  const mvReXml = sfExportMusicXml(mv0);
  const mvRe = sfParseMusicXml(mvReXml);
  const mvReNotes = mvRe.parts[0].measures[0].entries.filter(e => e.kind === 'note');
  check('lyrics plain round-trip preserves all verses, syllabic, extend, extendType, and non-numeric number',
    mvReXml.includes('number="1"') &&
    mvReXml.includes('number="2"') &&
    mvReXml.includes('number="part1verse1"') &&
    mvReXml.includes('<extend/>') &&
    mvReXml.includes('<extend type="start"/>') &&
    sfGetNoteLyric(mvReNotes[0], 1) === 'A-' &&
    sfGetNoteLyric(mvReNotes[0], 2) === 'bide-' &&
    sfGetNoteLyric(mvReNotes[1], 1) === 'men' &&
    sfGetNoteLyric(mvReNotes[2], 'part1verse1') === 'Verum');

  // (b) Structured entry.lyrics + edit preservation
  check('entry.lyrics structured array populated on parse',
    Array.isArray(mv0Notes[0].lyrics) &&
    mv0Notes[0].lyrics.length === 2 &&
    mv0Notes[0].lyrics[0].number === '1' &&
    mv0Notes[0].lyrics[0].syllabic === 'begin' &&
    mv0Notes[0].lyrics[1].number === '2' &&
    mv0Notes[0].lyrics[1].syllabic === 'middle' &&
    mv0Notes[0].lyrics[1].extend === true &&
    mv0Notes[1].lyrics[0].extendType === 'start' &&
    mv0Notes[2].lyrics[0].number === 'part1verse1');

  sfSetNoteLyric(mv0, mv0Notes[0].id, 'Praise', { verse: 1 });
  sfSetNoteLyric(mv0, mv0Notes[0].id, 'bide-', { verse: 2 });
  check('sfSetNoteLyric updates verse 1 while preserving verse 2 middle + extend',
    sfGetNoteLyric(mv0Notes[0], 1) === 'Praise' &&
    Array.isArray(mv0Notes[0].lyrics) &&
    mv0Notes[0].lyrics.length === 2 &&
    mv0Notes[0].lyrics[1].syllabic === 'middle' &&
    mv0Notes[0].lyrics[1].extend === true);

  // Make rest clears entry.lyrics, and notes-only filter clears entry.lyrics
  sfDeleteOrMakeRest(mv0, mv0Notes[0].id, 'rest');
  check('sfDeleteOrMakeRest clears entry.lyrics to []',
    Array.isArray(mv0Notes[0].lyrics) && mv0Notes[0].lyrics.length === 0);

  sfFilterScoreByMode(mvRe, 'notes-only');
  check('sfFilterScoreByMode("notes-only") clears entry.lyrics to []',
    mvReNotes.every(n => Array.isArray(n.lyrics) && n.lyrics.length === 0));
}

// =========================================================================
// 22. Choir Word List + Modular Choir Rules (Step 3)
// =========================================================================

// 22a. sfIsKnownChoirWord
check('sfIsKnownChoirWord accepts sacred, Latin, English, inflected, and contracted words',
  sfIsKnownChoirWord('Hallelujah') &&
  sfIsKnownChoirWord('Kyrie') &&
  sfIsKnownChoirWord('eleison') &&
  sfIsKnownChoirWord('"Praise,') &&
  sfIsKnownChoirWord('1.Glory') &&
  sfIsKnownChoirWord('singing') &&
  sfIsKnownChoirWord("don't") &&
  sfIsKnownChoirWord('bide!') &&
  sfIsKnownChoirWord('stille') &&
  sfIsKnownChoirWord('nacht') &&
  sfIsKnownChoirWord('A-'));
check('sfIsKnownChoirWord rejects OCR gibberish',
  !sfIsKnownChoirWord('xzqpt') &&
  !sfIsKnownChoirWord('blargle') &&
  !sfIsKnownChoirWord('h@llelujah'));

// 22b. sfDetectChoirPart
check('sfDetectChoirPart identifies SATB parts and rejects non-choir instruments',
  sfDetectChoirPart('Soprano') === 'soprano' &&
  sfDetectChoirPart('Alto II') === 'alto' &&
  sfDetectChoirPart('Tenor') === 'tenor' &&
  sfDetectChoirPart('Bass') === 'bass' &&
  sfDetectChoirPart('S/A') === 'soprano_alto' &&
  sfDetectChoirPart('T/B') === 'tenor_bass' &&
  sfDetectChoirPart('Voice') === 'voice_generic' &&
  sfDetectChoirPart('Choir') === 'voice_generic' &&
  sfDetectChoirPart('Bass Clarinet') === null &&
  sfDetectChoirPart('Baritone Saxophone') === null &&
  sfDetectChoirPart('Bassoon') === null &&
  sfDetectChoirPart('Piano') === null);

// 22c. sfRuleTenorOctaveClef
{
  const tenorPlainXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Tenor</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type></note>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type></note>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type></note>
      <note><pitch><step>F</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type></note>
    </measure>
    <measure number="2">
      <note><pitch><step>G</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`;
  const tenorPlain = sfParseMusicXml(tenorPlainXml);
  const plainFindings = [];
  const flagged = sfRuleTenorOctaveClef(tenorPlain.parts[0], 0, 'tenor', (mi, f) => plainFindings.push(f));
  check('sfRuleTenorOctaveClef flags Tenor written an octave too high (G4-A5)',
    flagged === true && plainFindings.some(f => f.rule === 'tenor_octave_clef' && f.suggestedFix === 'octave_down_part'));

  const tenorOctXml = tenorPlainXml.replace('<clef><sign>G</sign><line>2</line></clef>', '<clef><sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change></clef>');
  const tenorOct = sfParseMusicXml(tenorOctXml);
  const octFindings = [];
  const octFlagged = sfRuleTenorOctaveClef(tenorOct.parts[0], 0, 'tenor', (mi, f) => octFindings.push(f));
  check('sfRuleTenorOctaveClef does not flag Tenor with clef-octave-change -1',
    octFlagged === false && octFindings.length === 0);
}

// 22d. sfRuleChoirVoiceRange + sfRuleVocalLeaps
{
  const choirRulesXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Soprano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type><lyric number="1"><syllabic>single</syllabic><text>Sing</text></lyric></note>
      <note><pitch><step>B</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type><lyric number="1"><syllabic>single</syllabic><text>to</text></lyric></note>
      <note><pitch><step>D</step><octave>6</octave></pitch><duration>1</duration><type>quarter</type><lyric number="1"><syllabic>single</syllabic><text>God</text></lyric></note>
      <note><rest/><duration>1</duration><type>quarter</type></note>
    </measure>
  </part>
</score-partwise>`;
  const choirRulesModel = sfParseMusicXml(choirRulesXml);
  const rangeFindings = [];
  sfRuleChoirVoiceRange(choirRulesModel.parts[0], 0, 'soprano', (mi, f) => rangeFindings.push(f));
  check('sfRuleChoirVoiceRange flags Soprano note D6 above range',
    rangeFindings.some(f => f.rule === 'out_of_range'));

  const leapFindings = [];
  sfRuleVocalLeaps(choirRulesModel.parts[0], 0, (mi, f) => leapFindings.push(f));
  check('sfRuleVocalLeaps emits vocal_leap_check and vocal_leap; sfAnalyzeFlags disables vocal_leap_check by default',
    leapFindings.some(f => f.rule === 'vocal_leap_check') &&
    leapFindings.some(f => f.rule === 'vocal_leap') &&
    !(sfAnalyzeFlags(choirRulesModel).measures || []).flatMap(m => m.findings || []).some(f => f.rule === 'vocal_leap_check') &&
    (sfAnalyzeFlags(choirRulesModel, { rules: { vocal_leap_check: true } }).measures || []).flatMap(m => m.findings || []).some(f => f.rule === 'vocal_leap_check'));
}

// 22e. sfRuleLyricChecks
{
  const lyricCheckXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Alto</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type><lyric number="1"><syllabic>single</syllabic><text>Kyrie</text></lyric></note>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
      <note><pitch><step>B</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type><lyric number="1"><syllabic>begin</syllabic><text>Al</text></lyric></note>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type><lyric number="1"><syllabic>single</syllabic><text>xzqpt</text></lyric></note>
    </measure>
  </part>
</score-partwise>`;
  const lyricCheckModel = sfParseMusicXml(lyricCheckXml);
  const lyricFindings = [];
  sfRuleLyricChecks(lyricCheckModel.parts[0], 0, (mi, f) => lyricFindings.push(f));
  check('sfRuleLyricChecks flags missing syllable, broken hyphen, and unknown OCR word while allowing Kyrie',
    lyricFindings.some(f => f.rule === 'lyric_missing_syllable') &&
    lyricFindings.some(f => f.rule === 'lyric_broken_hyphen') &&
    lyricFindings.some(f => f.rule === 'lyric_unknown_word') &&
    !lyricFindings.some(f => /Kyrie/i.test(f.message)));
  const lyricReview = sfAnalyzeFlags(lyricCheckModel);
  check('Scan review skips missing, hyphenated, and unrecognized lyrics', lyricReview.flaggedCount === 0 &&
    lyricReview.measures[0].confidence === 1 && lyricReview.measures[0].findings.length === 0);
  const shortBar = sfParseMusicXml(lyricCheckXml.replace('<duration>1</duration>', '<duration>2</duration>'));
  check('Scan review still warns about beat totals when lyrics are present',
    sfAnalyzeFlags(shortBar).measures[0].findings.some(f => f.rule === 'duration_mismatch'));

  // Hyphenated choir words (even when OMR tags middle as "begin" or final as "single") must not flag half-words
  const hyphenXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Soprano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type><lyric number="1"><syllabic>begin</syllabic><text>Hal</text></lyric></note>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type><lyric number="1"><syllabic>begin</syllabic><text>le</text></lyric></note>
      <note><pitch><step>B</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type><lyric number="1"><syllabic>begin</syllabic><text>lu</text></lyric></note>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type><lyric number="1"><syllabic>single</syllabic><text>jah</text></lyric></note>
    </measure>
  </part>
</score-partwise>`;
  const hyphenModel = sfParseMusicXml(hyphenXml);
  const hyphenFindings = [];
  sfRuleLyricChecks(hyphenModel.parts[0], 0, (mi, f) => hyphenFindings.push(f));
  check('sfRuleLyricChecks allows multi-syllable hyphenated choir words without flagging half-words',
    hyphenFindings.length === 0);
}

// 22f. sfRuleVoiceCrossing + opts.rules gating
{
  const crossingXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>S/A</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>2</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>2</duration><type>half</type><voice>1</voice><lyric number="1"><syllabic>single</syllabic><text>Sing</text></lyric></note>
      <backup><duration>2</duration></backup>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>2</duration><type>half</type><voice>2</voice><lyric number="1"><syllabic>single</syllabic><text>Sing</text></lyric></note>
    </measure>
  </part>
</score-partwise>`;
  const crossingModel = sfParseMusicXml(crossingXml);
  const crossFindings = [];
  sfRuleVoiceCrossing(crossingModel.parts[0], 0, 'soprano_alto', (mi, f) => crossFindings.push(f));
  check('sfRuleVoiceCrossing detects voice 2 above voice 1 for 2+ beats',
    crossFindings.some(f => f.rule === 'voice_crossing'));

  const gatedResult = sfAnalyzeFlags(crossingModel, { rules: { voice_crossing: false } });
  const gatedAllFindings = (gatedResult.measures || []).flatMap(m => m.findings || []);
  check('sfAnalyzeFlags respects opts.rules.voice_crossing = false',
    !gatedAllFindings.some(f => f.rule === 'voice_crossing'));
}

// 22g. 2-voice Bass-clef fallback + multi-voice shared-staff lyric merging
{
  const twoVoiceBassXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>B.</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>2</beats><beat-type>4</beat-type></time><clef><sign>F</sign><line>4</line></clef></attributes>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>2</duration><type>half</type><voice>1</voice></note>
      <backup><duration>2</duration></backup>
      <note><pitch><step>G</step><octave>2</octave></pitch><duration>2</duration><type>half</type><voice>2</voice></note>
    </measure>
  </part>
</score-partwise>`;
  const twoVoiceBass = sfParseMusicXml(twoVoiceBassXml);
  const tbFindings = [];
  sfRuleChoirVoiceRange(twoVoiceBass.parts[0], 0, 'bass', (mi, f) => tbFindings.push(f));
  check('sfRuleChoirVoiceRange treats multi-voice Bass part as tenor_bass (E4 in Tenor range)',
    tbFindings.length === 0);

  const singleVoiceBassXml = twoVoiceBassXml.replace('<backup><duration>2</duration></backup>\n      <note><pitch><step>G</step><octave>2</octave></pitch><duration>2</duration><type>half</type><voice>2</voice></note>', '');
  const singleVoiceBass = sfParseMusicXml(singleVoiceBassXml);
  const sbFindings = [];
  sfRuleChoirVoiceRange(singleVoiceBass.parts[0], 0, 'bass', (mi, f) => sbFindings.push(f));
  check('sfRuleChoirVoiceRange flags single-voice Bass E4 as out_of_range',
    sbFindings.some(f => f.rule === 'out_of_range'));

  const sharedLyricXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>S/A</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>2</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type><voice>1</voice></note>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type><voice>1</voice><lyric number="1"><syllabic>end</syllabic><text>bide</text></lyric></note>
      <backup><duration>2</duration></backup>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type><voice>2</voice><lyric number="1"><syllabic>begin</syllabic><text>a</text></lyric></note>
      <note><pitch><step>F</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type><voice>2</voice></note>
    </measure>
  </part>
</score-partwise>`;
  const sharedLyricModel = sfParseMusicXml(sharedLyricXml);
  const sharedLyricFindings = [];
  sfRuleLyricChecks(sharedLyricModel.parts[0], 0, (mi, f) => sharedLyricFindings.push(f));
  check('sfRuleLyricChecks merges lyrics across voices at each onset without false missing/broken flags',
    sharedLyricFindings.length === 0);
}

// =========================================================================
// 23. Cross-Part Consensus & Multi-Run OMR Comparison (Step 4)
// =========================================================================

// 23a. cross_part_measure_count
{
  const mcXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Soprano</part-name></score-part>
    <score-part id="P2"><part-name>Alto</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note></measure>
    <measure number="2"><note><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note></measure>
  </part>
  <part id="P2">
    <measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></measure>
  </part>
</score-partwise>`;
  const mcModel = sfParseMusicXml(mcXml);
  const mcRes = sfAnalyzeCrossPartConsensus(mcModel);
  check('sfAnalyzeCrossPartConsensus flags cross_part_measure_count',
    mcRes.findings.some(f => f.rule === 'cross_part_measure_count' && f.measureIndex === 0));
}

// 23b. cross_part_signature_mismatch (time + key)
{
  const sigXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Soprano</part-name></score-part>
    <score-part id="P2"><part-name>Alto</part-name></score-part>
    <score-part id="P3"><part-name>Tenor</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1"><attributes><divisions>1</divisions><key><fifths>1</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></measure>
  </part>
  <part id="P2">
    <measure number="1"><attributes><divisions>1</divisions><key><fifths>1</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></measure>
  </part>
  <part id="P3">
    <measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time><clef><sign>F</sign><line>4</line></clef></attributes><note><pitch><step>G</step><octave>3</octave></pitch><duration>3</duration><type>half</type><dot/></note></measure>
  </part>
</score-partwise>`;
  const sigModel = sfParseMusicXml(sigXml);
  sigModel.parts[2].measures[0].time = { beats: 3, beatType: 4, symbol: null };
  sigModel.parts[2].measures[0].key = { fifths: 0, mode: 'major', modeGiven: false };
  const sigRes = sfAnalyzeCrossPartConsensus(sigModel);
  const sigFindings = sigRes.findings.filter(f => f.rule === 'cross_part_signature_mismatch' && f.partIndex === 2);
  check('sfAnalyzeCrossPartConsensus flags both time and key cross_part_signature_mismatch on minority part',
    sigFindings.some(f => /time signature/i.test(f.message)) &&
    sigFindings.some(f => /key signature/i.test(f.message)));
}

// 23c. cross_part_rhythm_mismatch + cross_part_lyric_mismatch (3 parts agree vs 1 disagrees)
{
  const homoXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Soprano</part-name></score-part>
    <score-part id="P2"><part-name>Alto</part-name></score-part>
    <score-part id="P3"><part-name>Tenor</part-name></score-part>
    <score-part id="P4"><part-name>Bass</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><type>half</type><lyric number="1"><syllabic>single</syllabic><text>Praise</text></lyric></note>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>2</duration><type>half</type><lyric number="1"><syllabic>single</syllabic><text>God</text></lyric></note>
    </measure>
  </part>
  <part id="P2">
    <measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>2</duration><type>half</type><lyric number="1"><syllabic>single</syllabic><text>Praise</text></lyric></note>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>2</duration><type>half</type><lyric number="1"><syllabic>single</syllabic><text>God</text></lyric></note>
    </measure>
  </part>
  <part id="P3">
    <measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change></clef></attributes>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>2</duration><type>half</type><lyric number="1"><syllabic>single</syllabic><text>Praise</text></lyric></note>
      <note><pitch><step>B</step><octave>3</octave></pitch><duration>2</duration><type>half</type><lyric number="1"><syllabic>single</syllabic><text>God</text></lyric></note>
    </measure>
  </part>
  <part id="P4">
    <measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>F</sign><line>4</line></clef></attributes>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>1</duration><type>quarter</type><lyric number="1"><syllabic>single</syllabic><text>Sing</text></lyric></note>
      <note><pitch><step>G</step><octave>2</octave></pitch><duration>3</duration><type>half</type><dot/><lyric number="1"><syllabic>single</syllabic><text>now</text></lyric></note>
    </measure>
  </part>
</score-partwise>`;
  const homoModel = sfParseMusicXml(homoXml);
  const homoRes = sfAnalyzeCrossPartConsensus(homoModel);
  check('sfAnalyzeCrossPartConsensus flags minority rhythm and lyric mismatch across 4 homophonic parts',
    homoRes.findings.some(f => f.rule === 'cross_part_rhythm_mismatch' && f.partIndex === 3) &&
    homoRes.findings.some(f => f.rule === 'cross_part_lyric_mismatch' && f.partIndex === 3));
  const advisoryReport = sfAnalyzeFlags(homoModel, { rules: ['cross_part_rhythm_mismatch'] });
  check('Scan review skips cross-part lyric differences even when requested',
    !sfAnalyzeFlags(homoModel, { rules: ['cross_part_lyric_mismatch'] }).measures
      .some(m => m.findings.some(f => f.rule === 'cross_part_lyric_mismatch')));
  check('A different rhythm with the same beat total is advisory and does not block saving',
    advisoryReport.measures[0].findings.some(f => f.rule === 'cross_part_rhythm_mismatch' && f.advisory) &&
    advisoryReport.flaggedCount === 0 && new SfSaveGate(advisoryReport).canSave());
}

// 23c-2. cross_part_rhythm_mismatch looks at which beats are sung, not only at note lengths.
// Bars are written as tokens, in quarter notes: "1" sung, "r1" rest, "f1" hidden gap, "b4" back up,
// "+1" chord note, "g" grace note, "v2:1" in voice 2, "|" next bar.
{
  const DIV = 12;
  const token = raw => {
    const [, voice = '1', kind, q] = raw.match(/^(?:v(\d):)?([rfbg+]?)([\d.]*)$/);
    const dur = `<duration>${Math.round(Number(q) * DIV)}</duration>`;
    if (kind === 'b') return `<backup>${dur}</backup>`;
    if (kind === 'f') return `<forward>${dur}<voice>${voice}</voice></forward>`;
    if (kind === 'r') return `<note><rest/>${dur}<voice>${voice}</voice></note>`;
    const pitch = `<pitch><step>${kind === '+' ? 'E' : 'C'}</step><octave>4</octave></pitch>`;
    if (kind === 'g') return `<note><grace/>${pitch}<voice>${voice}</voice></note>`;
    return `<note>${kind === '+' ? '<chord/>' : ''}${pitch}${dur}<voice>${voice}</voice></note>`;
  };
  const score = (bars, { implicit = false, names = ['Soprano', 'Alto', 'Tenor', 'Bass', 'Voice 5'] } = {}) =>
    sfParseMusicXml(`<score-partwise version="4.0"><part-list>${bars.map((_, i) =>
      `<score-part id="P${i}"><part-name>${names[i]}</part-name></score-part>`).join('')}</part-list>${bars.map((bar, i) =>
      `<part id="P${i}">${bar.split(' | ').map((one, mi) => `<measure number="${mi + (implicit ? 0 : 1)}"${implicit && !mi ? ' implicit="yes"' : ''}>${mi ? '' : `<attributes><divisions>${DIV}</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>`}${one.split(' ').map(token).join('')}</measure>`).join('')}</part>`).join('')}</score-partwise>`);
  const flagged = (bars, opts) => sfAnalyzeCrossPartConsensus(score(bars, opts)).findings
    .filter(f => f.rule === 'cross_part_rhythm_mismatch').map(f => f.partIndex).join(',');
  const flags = (name, want, bars, opts) => {
    const got = flagged(bars, opts);
    check(`Beat check: ${name}`, got === want, `flagged parts "${got}", expected "${want}"`);
  };
  const A = '1 1 1 r1', LATE = 'r1 1 1 1';

  flags('three quarters then a rest against a rest then three quarters', '3', [A, A, A, LATE]);
  flags('one part of three on different beats', '1', [A, LATE, A]);
  flags('a rest moved between notes', '0', ['1 r1 1 1', A, A, A]);
  flags('a hidden gap counts like a rest', '3', [A, A, A, 'f1 1 1 1']);
  flags('a chord in the shifted part', '3', [A, A, A, 'r1 1 +1 1 1']);
  flags('a shifted part whose second voice is also off the shared beats', '3', [A, A, A, 'r1 1 1 1 b4 v2:r2 v2:2']);
  flags('a pickup bar where one part comes in early', '3', ['r1 .5 .5', 'r1 .5 .5', 'r1 .5 .5', 'r.5 .5 .5 r.5'], { implicit: true });
  flags('a different note length is still caught when another part is shifted', '3', [A, A, LATE, '2 1 r1']);

  flags('the same beats in every part', '', [A, A, A, A]);
  flags('rests split differently', '', ['r2 1 1', 'r1 r1 1 1', 'r.5 r.5 r1 1 1', 'f2 1 1']);
  flags('chords and grace notes', '', [A, '1 +1 1 1 r1', 'g 1 1 1 r1', '1 1 g 1 r1']);
  flags('triplets', '', Array(4).fill(`r1 ${Array(3).fill(4 / DIV).join(' ')} 1 r1`));
  flags('two parts against two', '', [A, A, LATE, LATE]);
  flags('two parts moving together against three', '', [A, A, A, LATE, LATE]);
  flags('every part entering on its own beat', '', ['1 1 r2', 'r1 1 1 r1', 'r2 1 1', 'r1 1 1 r1']);
  flags('a single held note against moving parts', '', [A, A, A, 'r1 3']);
  flags('the shared beats sung by the second voice', '', [A, A, A, 'r1 1 1 1 b4 v2:1 v2:1 v2:1 v2:r1']);
  flags('overlapping notes in one voice', '', [A, A, A, '1 1 b1.5 1 r1.5']);
  flags('a pickup padded with rests in one part only', '', ['1 1', '1 1', '1 1', 'r2 1 1'], { implicit: true });
  flags('an instrument on different beats', '', [A, A, A, LATE], { names: ['Soprano', 'Alto', 'Tenor', 'Piano'] });

  // Staggering that looks written on purpose.
  flags('an echo sung while the others rest', '', ['1 1 r2', '1 1 r2', '1 1 r2', 'r2 1 1']);
  flags('short off-beat notes between the others', '', [...Array(3).fill('.5 r.5 .5 r.5 .5 r.5 .5 r.5'), 'r.5 .5 r.5 .5 r.5 .5 r.5 .5']);
  flags('held off-beat notes', '', [A, A, A, 'r.5 1 1 1 r.5']);
  flags('the same offset carried into the next bar', '', [...Array(3).fill(`${A} | 2 1 r1`), `${LATE} | r1 2 1`]);
  flags('the same uneven stagger in two bars', '', [...Array(3).fill(`${A} | ${A}`), '1 r1 1 1 | 1 r1 1 1']);
  // Staggering that still looks like a misread rest.
  flags('one shifted bar between matching bars', '3', [...Array(3).fill(`${A} | ${A} | ${A}`), `${A} | ${LATE} | ${A}`]);
  flags('different offsets in neighboring bars', '3,3', [...Array(3).fill(`${A} | 1 1 r2`), `${LATE} | 1 r1 1 r1`]);
  flags('neighboring bars shifted in different parts', '3,0', [`${A} | ${LATE}`, `${A} | ${A}`, `${A} | ${A}`, `${LATE} | ${A}`]);
  flags('one note off the beat after an on-beat note', '3', [A, A, A, '1 r.5 1 1 r.5']);

  const model = score([A, A, A, LATE]);
  const before = JSON.stringify(model);
  const report = sfAnalyzeFlags(model, { rules: ['cross_part_rhythm_mismatch'] });
  const found = report.measures[0].findings.filter(f => f.rule === 'cross_part_rhythm_mismatch');
  check('Beat check is advisory, points at the first sung note, and never blocks saving or edits the score',
    found.length === 1 && found[0].advisory === true && report.flaggedCount === 0 &&
    new SfSaveGate(report).canSave() && JSON.stringify(model) === before &&
    found[0].noteId === model.parts[3].measures[0].entries.find(e => e.kind === 'note' && !e.isRest).id);
  check('Beat check can be turned off with its rule',
    !sfAnalyzeCrossPartConsensus(model, { rules: { cross_part_rhythm_mismatch: false } }).findings.length);
}

// 23d. sfCompareOcrRuns (measure count mismatch + 2-of-3 majority suggestion in sfAnalyzeFlags)
{
  const runPrimaryXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Soprano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note></measure>
    <measure number="2"><note><pitch><step>F</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note></measure>
  </part>
</score-partwise>`;
  const runMajorityXml = runPrimaryXml.replace('<step>F</step>', '<step>E</step>');
  const runShortXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Soprano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note></measure>
  </part>
</score-partwise>`;

  const mPrimary = sfParseMusicXml(runPrimaryXml);
  const mAlt1 = sfParseMusicXml(runMajorityXml);
  const mAlt2 = sfParseMusicXml(runMajorityXml);
  const mShort = sfParseMusicXml(runShortXml);

  const cmpRes = sfCompareOcrRuns([mPrimary, mAlt1, mAlt2]);
  const disagreeF = cmpRes.findings.find(f => f.rule === 'multi_run_disagreement' && f.measureIndex === 1);
  check('sfCompareOcrRuns detects 2-of-3 majority disagreement with suggestion',
    cmpRes.summary.runCount === 3 &&
    cmpRes.summary.differingMeasures === 1 &&
    !!disagreeF &&
    /Most scans read: E5\(4\)/.test(disagreeF.suggestion));

  const cmpShort = sfCompareOcrRuns([mPrimary, mShort]);
  check('sfCompareOcrRuns detects multi_run_measure_count when runs have differing lengths',
    cmpShort.summary.measureCountMismatch === true &&
    cmpShort.findings.some(f => f.rule === 'multi_run_measure_count'));

  const singleReport = sfAnalyzeFlags(mPrimary);
  const multiReport = sfAnalyzeFlags(mPrimary, { alternateModels: [mAlt1, mAlt2] });
  check('sfAnalyzeFlags lowers measure confidence when alternateModels disagree',
    singleReport.measures[1].confidence === 1 &&
    multiReport.measures[1].confidence < 1 &&
    multiReport.measures[1].findings.some(f => f.rule === 'multi_run_disagreement'));
}

// =========================================================================
// 24. Split-Part Merging Fixes (Pre-Hosting)
// =========================================================================
{
  check('sfPartNameAliasMatch handles 5<->S/Soprano, S.<->Sopran, T<->Tenore/Tenorc, B.<->BASS without Part 5->Soprano',
    sfPartNameAliasMatch('5', 'S') &&
    sfPartNameAliasMatch('5', 'Soprano') &&
    !sfPartNameAliasMatch('Part 5', 'Soprano') &&
    sfPartNameAliasMatch('S.', 'Sopran') &&
    sfPartNameAliasMatch('T', 'Tenore') &&
    sfPartNameAliasMatch('T', 'Tenorc') &&
    sfPartNameAliasMatch('B.', 'BASS'));

  const splitChoirXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>5</part-name></score-part>
    <score-part id="P2"><part-name>Soprano</part-name></score-part>
    <score-part id="P3"><part-name>B.</part-name></score-part>
    <score-part id="P4"><part-name>BASS</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note></measure>
    <measure number="2"><note><rest/><duration>4</duration><type>whole</type></note></measure>
  </part>
  <part id="P2">
    <measure number="1"><attributes><divisions>1</divisions></attributes><note><rest/><duration>4</duration><type>whole</type></note></measure>
    <measure number="2"><note><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note></measure>
  </part>
  <part id="P3">
    <measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>F</sign><line>4</line></clef></attributes><note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration><type>whole</type></note></measure>
    <measure number="2"><note><rest/><duration>4</duration><type>whole</type></note></measure>
  </part>
  <part id="P4">
    <measure number="1"><attributes><divisions>1</divisions></attributes><note><rest/><duration>4</duration><type>whole</type></note></measure>
    <measure number="2"><attributes><clef><sign>F</sign><line>4</line></clef></attributes><note><pitch><step>G</step><octave>2</octave></pitch><duration>4</duration><type>whole</type></note></measure>
  </part>
</score-partwise>`;
  const splitModel = sfParseMusicXml(splitChoirXml);
  check('sfMergeSplitParts merges 5+Soprano and B.+BASS even when split part m0 has no clef/notes',
    splitModel.parts.length === 2 &&
    splitModel.parts[0].name === 'Soprano' &&
    splitModel.parts[1].name === 'BASS');
}

// =========================================================================
// 25. A short bar is flagged, never lengthened with an invented dot
// =========================================================================
{
  const dotCasesXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Soprano</part-name></score-part></part-list>
  <part id="P1">
    <!-- M1 (pickup, mi=0): should stay untouched -->
    <measure number="0" implicit="yes">
      <attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><type>half</type></note>
    </measure>
    <!-- M2: 4/4 N2 N0.5 N0.5 -> N3. N0.5 N0.5 -->
    <measure number="1">
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><type>half</type></note>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>1</duration><type>eighth</type></note>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>1</duration><type>eighth</type></note>
    </measure>
    <!-- M3: 4/4 N1.5. N0.5 N1 N0.5 -> N1.5. N0.5 N1.5. N0.5 -->
    <measure number="2">
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>3</duration><type>quarter</type><dot/></note>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>1</duration><type>eighth</type></note>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>2</duration><type>quarter</type></note>
      <note><pitch><step>F</step><octave>5</octave></pitch><duration>1</duration><type>eighth</type></note>
    </measure>
    <!-- M4: 4/4 paired N1 N0.5 N1 N0.5 -> N1.5. N0.5 N1.5. N0.5 -->
    <measure number="3">
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>2</duration><type>quarter</type></note>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>1</duration><type>eighth</type></note>
      <note><pitch><step>B</step><octave>4</octave></pitch><duration>2</duration><type>quarter</type></note>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><type>eighth</type></note>
    </measure>
    <!-- M5: 3/4 N2 -> N3. -->
    <measure number="4">
      <attributes><time><beats>3</beats><beat-type>4</beat-type></time></attributes>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration><type>half</type></note>
    </measure>
    <!-- M6: 6/8 N1 N1 -> N1.5. N1.5. -->
    <measure number="5">
      <attributes><time><beats>6</beats><beat-type>8</beat-type></time></attributes>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>2</duration><type>quarter</type></note>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>2</duration><type>quarter</type></note>
    </measure>
    <!-- M7: odd durationDivs (divisions=1, half=2, quarter=1 -> actually 3/4 chord half+odd) -->
    <measure number="6">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type></note>
      <note><chord/><pitch><step>E</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type></note>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
    </measure>
    <!-- M8: ambiguous bar (4/4 N1 N1 N1 = 3.0, deficit=1.0, baseQ=2.0, no N2) -> untouched -->
    <measure number="7">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type></note>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type></note>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type></note>
    </measure>
  </part>
</score-partwise>`;
  const dotModel = sfParseMusicXml(dotCasesXml);
  const ms = dotModel.parts[0].measures;
  const notesOf = m => m.entries.filter(e => e.kind === 'note' && !e.isRest);

  check('short bars keep the lengths that were scanned',
    ms.map(m => notesOf(m).filter(e => e.dots).length).join('') === '00100000', ms.map(m => notesOf(m).filter(e => e.dots).length).join(''));
  const dotFlags = sfAnalyzeFlags(dotModel, {});
  check('and they are flagged, with a dot offered as a one-tap fix',
    [1, 2, 4].every(mi => dotFlags.measures[mi].findings.some(f => f.rule === 'duration_mismatch' && !f.advisory)) &&
    sfSuggestRhythmFixes(dotModel, dotFlags).some(s => s.measureIndex === 1 && s.kind === 'add_dot'));

  // A finished score is read exactly as it was saved, whatever a scan repair would make of it.
  const facts = m => JSON.stringify(m.parts.map(p => p.measures.map(b => [b.time.beats, b.time.beatType, b.key.fifths, b.clefs.map(c => c.sign),
    b.entries.filter(e => e.kind === 'note' || e.kind === 'rest').map(e => [e.step, e.alter, e.octave, e.durationQ, e.onsetQ, e.dots, e.type])])));
  const kept = sfParseMusicXml(dotCasesXml);
  kept.parts[0].measures[5].time = { beats: 2, beatType: 4, symbol: null };   // changed without marking it as printed
  kept.parts[0].measures[7].key = { fifths: -3, mode: 'major', modeGiven: false };
  const saved = sfParseMusicXml(sfExportMusicXml(kept), { finished: true });
  check('a finished score comes back unchanged, with its meter and key changes', facts(saved) === facts(kept));
  check('and nothing is listed as auto-fixed', !(saved.autoRepairs || []).length);
}

// =========================================================================
// 25a. A clef change partway through a bar, and duplets that can't exist in 4/4
// =========================================================================
{
  const n = (step, oct, dur, type, staff, extra) =>
    `<note><pitch><step>${step}</step><octave>${oct}</octave></pitch><duration>${dur}</duration><voice>${staff === 2 ? 5 : 1}</voice><type>${type}</type><staff>${staff}</staff>${extra || ''}</note>`;
  const clef = (num, sign, line) => `<clef number="${num}"><sign>${sign}</sign><line>${line}</line></clef>`;
  // Bar 1 right hand: bass clef, then treble for the last beat. Bar 2 has no clef of its own.
  const xml = `<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">
    <measure number="1"><attributes><divisions>4</divisions><time><beats>3</beats><beat-type>4</beat-type></time><staves>2</staves>${clef(1, 'F', 4)}${clef(2, 'F', 4)}</attributes>
      ${n('C', 3, 8, 'half', 1)}<attributes>${clef(1, 'G', 2)}</attributes>${n('F', 4, 4, 'quarter', 1)}
      <backup><duration>12</duration></backup>${n('C', 2, 12, 'half', 2, '<dot/>')}</measure>
    <measure number="2">${n('E', 4, 12, 'half', 1, '<dot/>')}<backup><duration>12</duration></backup>${n('G', 2, 12, 'half', 2, '<dot/>')}</measure>
  </part></score-partwise>`;
  const signs = (model, mi) => model.parts[0].measures[mi].clefs.map(c => c.sign).join('');
  const midOf = model => sfGetMeasureClefChanges(model, 0).filter(c => c.kind === 'mid');
  const model = sfParseMusicXml(xml);
  check('a clef change partway through bar 1 keeps the clef the bar starts with', signs(model, 0) === 'FF', signs(model, 0));
  check('the clef change stays in the bar and carries into the next one',
    midOf(model).length === 1 && midOf(model)[0].sign === 'G' && signs(model, 1) === 'GF');
  const again = sfParseMusicXml(sfExportMusicXml(model));
  check('both clefs survive saving and opening again', signs(again, 0) === 'FF' && midOf(again).length === 1 && signs(again, 1) === 'GF');

  const cleared = sfParseMusicXml(xml);
  sfClearPartMeasure(cleared, 0, 0, 1);
  check('emptying one staff takes out its clef change, and the next bar announces its own clef',
    midOf(cleared).length === 0 && sfGetMeasureClefChanges(cleared, 1).map(c => c.staff + c.sign).join() === '1G');
  const otherStaff = sfParseMusicXml(xml);
  sfClearPartMeasure(otherStaff, 0, 0, 2);
  check('emptying the other staff does not double the clef change', midOf(otherStaff).length === 1);
  const allCleared = sfParseMusicXml(xml);
  sfClearPartMeasure(allCleared, 0, 0);
  const reopened = sfParseMusicXml(sfExportMusicXml(allCleared));
  check('emptying the whole bar keeps the clef change for the next bar',
    signs(reopened, 0) === 'FF' && signs(reopened, 1) === 'GF');

  // The scanner missed the note after the clef. The renderer would draw that clef inside bar 2.
  const missed = sfParseMusicXml(xml);
  missed.parts[0].measures[0].entries = missed.parts[0].measures[0].entries.filter(e => !(e.step === 'F' && e.octave === 4));
  sfRecalcMeasureOnsets(missed.parts[0].measures[0]);
  const bars = sfExportMusicXml(missed).split('</measure>');
  check('a clef with nothing after it is written at the start of the next bar, for that hand only',
    !/<sign>G</.test(bars[0]) && /<measure number="2">\s*<attributes><clef number="1"><sign>G<\/sign><line>2<\/line><\/clef><\/attributes>/.test(bars[1]), bars[1]);
  const filled = sfPlaceNoteAt(missed, { partIndex: 0, measureIndex: 0, staff: 1, voice: '1', step: 'F', octave: 4, type: 'quarter' });
  const kept = sfExportMusicXml(missed).split('</measure>')[0];
  check('adding the missed note back puts it after the clef', filled.ok && /<sign>G<[\s\S]*<step>F<\/step>\s*<octave>4</.test(kept), kept);

  sfRemoveMeasureClef(model, { partIndex: 0, measureIndex: 0, staff: 1, kind: 'mid', entryId: midOf(model)[0].entryId });
  check('taking out a clef change in bar 1 puts the bars after it back in the first clef', signs(model, 1) === 'FF');

  // Whatever is done to one bar, every other bar must still open in its own clef after saving.
  // Right hand: F | F, G on beat 3 | G | G, F on beat 3 | F | explicit C | C
  const hands = (mid) => `${n('C', 4, 8, 'half', 1)}${mid ? `<attributes>${mid}</attributes>` : ''}${n('F', 4, 4, 'quarter', 1)}<backup><duration>12</duration></backup>${n('C', 2, 12, 'half', 2, '<dot/>')}`;
  const longXml = `<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">` + [
    `<attributes><divisions>4</divisions><time><beats>3</beats><beat-type>4</beat-type></time><staves>2</staves>${clef(1, 'F', 4)}${clef(2, 'F', 4)}</attributes>${hands()}`,
    hands(clef(1, 'G', 2)), hands(), hands(clef(1, 'F', 4)), hands(), `<attributes>${clef(1, 'C', 3)}</attributes>${hands()}`, hands()
  ].map((b, i) => `<measure number="${i + 1}">${b}</measure>`).join('') + '</part></score-partwise>';
  const opens = m => m.parts[0].measures.map(b => b.clefs.map(c => c.sign).join('')).join(' ');
  const start = 'FF FF GF GF FF CF CF';
  const after = (edit) => {
    const m = sfParseMusicXml(longXml);
    edit(m);
    const inEditor = opens(m), saved = opens(sfParseMusicXml(sfExportMusicXml(m)));
    return inEditor === saved ? saved : `editor ${inEditor}, saved ${saved}`;
  };
  const stays = (name, edit, want) => { const got = after(edit); check(name, got === want, got); };
  stays('every bar opens in its own clef', () => {}, start);
  stays('emptying one hand, then the other, keeps every later clef',
    m => { sfClearPartMeasure(m, 0, 1, 1); sfClearPartMeasure(m, 0, 1, 2); }, start);
  stays('emptying the same hand twice keeps every later clef',
    m => { sfClearPartMeasure(m, 0, 3, 1); sfClearPartMeasure(m, 0, 3, 1); }, start);
  stays('emptying several bars keeps every later clef', m => { for (let i = 0; i < 5; i++) sfClearPartMeasure(m, 0, i); }, start);
  stays('deleting a bar with a clef change keeps every later clef', m => sfDeleteMeasure(m, 1), 'FF GF GF FF CF CF');
  stays('deleting the bar with a printed clef keeps every later clef', m => sfDeleteMeasure(m, 5), 'FF FF GF GF FF CF');
  stays('deleting bar 1 keeps every later clef', m => sfDeleteMeasure(m, 0), 'FF GF GF FF CF CF');
  stays('a bar added after a clef change is in the new clef', m => sfInsertMeasure(m, 1), 'FF FF GF GF GF FF CF CF');
  stays('a bar added before bar 1 keeps every clef', m => sfInsertMeasure(m, -1), 'FF ' + start);
  for (const mode of ['all', 'rhythm']) {
    stays(`pasting a bar with a clef change over a plain one (${mode})`,
      m => sfPasteMeasures(m, sfCopyMeasures(m, 0, 1, 1, mode, 1), 0, 4, 1), start);
    stays(`pasting a plain bar over one with a clef change (${mode})`,
      m => sfPasteMeasures(m, sfCopyMeasures(m, 0, 0, 0, mode), 0, 3), start);
  }
  const removeClef = (m, mi) => sfRemoveMeasureClef(m, { partIndex: 0, staff: 1, ...sfGetMeasureClefChanges(m, mi)[0] });
  stays('taking out a mid-bar clef stops at the next change', m => removeClef(m, 1), 'FF FF FF FF FF CF CF');
  stays('taking out a printed clef goes back to the clef before it', m => removeClef(m, 5), 'FF FF GF GF FF FF FF');
  stays('taking out a printed clef after a mid-bar change compares with that change', m => {
    sfClearPartMeasure(m, 0, 1, 1);   // bar 3 now announces treble itself
    removeClef(m, 2);
  }, 'FF FF FF FF FF CF CF');
  stays('merging two bars keeps every later clef', m => sfMergeMeasures(m, 1), 'FF FF GF FF CF CF');
  const merged = sfParseMusicXml(longXml);
  sfMergeMeasures(merged, 3);
  check('merging keeps a clef change on its beat', sfMidClefSpots(merged.parts[0].measures[3]).spots.map(s => s.pos + s.clefs[0].sign).join() === '8F');
  sfMergeMeasures(merged, 3);
  check('merging adds the second bar\'s own clef where that bar begins',
    sfMidClefSpots(merged.parts[0].measures[3]).spots.map(s => s.pos + s.clefs[0].sign).join() === '8F,24C');
  const late = sfParseMusicXml(longXml.replace('<measure number="3">', '<measure number="3" >').replace(/(<measure number="3" >)(.*?)<backup>/, '$1$2<attributes><staff-details/></attributes><backup>'));
  sfClearPartMeasure(late, 0, 1, 1);
  check('a new clef is written before the first note even when the bar\'s settings come later',
    /<measure number="3"[^>]*>\s*<attributes><clef number="1"><sign>G/.test(sfExportMusicXml(late)), sfExportMusicXml(late).split('</measure>')[2]);

  // Only the right hand changes at bar 2, though the scan states both clefs again.
  const both = sfParseMusicXml(xml.replace('<measure number="2">', `<measure number="2"><attributes>${clef(1, 'F', 4)}${clef(2, 'F', 4)}</attributes>`));
  check('a clef that did not change is not drawn or listed again',
    sfGetMeasureClefChanges(both, 1).map(c => c.staff + c.sign).join() === '1F' && !/clef number="2"/.test(sfExportMusicXml(both).split('</measure>')[1]));

  // 4/4 with one eighth misread as two sixteenths' worth: half a beat short, two beamed eighths at the end.
  const beam = k => `<beam number="1">${k}</beam>`;
  const short = (beats, type, lead) => sfParseMusicXml(`<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list><part id="P1">
    <measure number="1"><attributes><divisions>4</divisions><time><beats>${beats}</beats><beat-type>${type}</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${n('C', 5, 4, 'quarter', 1)}</measure>
    <measure number="2">${lead}${n('D', 5, 2, 'eighth', 1, beam('begin'))}${n('E', 5, 2, 'eighth', 1, beam('end'))}</measure>
  </part></score-partwise>`);
  const inFour = short(4, 4, n('C', 5, 8, 'half', 1) + n('C', 5, 2, 'eighth', 1));
  check('a short 4/4 bar is never filled with an invented duplet',
    !inFour.parts[0].measures[1].entries.some(e => e.timeModification) && !(inFour.autoRepairs || []).some(r => r.kind === 'tuplet'));
  check('so the short 4/4 bar is flagged instead',
    sfAnalyzeFlags(inFour, {}).measures[1].findings.some(f => f.rule === 'duration_mismatch' && !f.advisory));
  const inSix = short(6, 8, n('C', 5, 6, 'quarter', 1, '<dot/>'));
  check('a printed duplet in 6/8 is still recognised',
    inSix.parts[0].measures[1].entries.filter(e => e.timeModification && e.timeModification.actualNotes === 2).length === 2);
}

// =========================================================================
// 25b. Tuplet Auto-Repair (sfAutoFixTuplets): measure-fill-proven relabelling
// =========================================================================
{
  const tupNote = (step, oct, dur, extra) =>
    `<note><pitch><step>${step}</step><octave>${oct}</octave></pitch><duration>${dur}</duration><voice>1</voice><type>eighth</type>${extra || ''}</note>`;
  const tm32 = '<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>';
  const tupXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="0" implicit="yes">
      <attributes><divisions>12</divisions><key><fifths>0</fifths></key><time><beats>6</beats><beat-type>8</beat-type></time><clef><sign>G</sign><line>2</line></clef><staves>2</staves></attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>12</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
    </measure>
    <!-- M6/8 treble: printed duplet pairs but scanned as triplet pair + plain pair; bass: 6 triplet eighths -->
    <measure number="6">
      <attributes><time><beats>6</beats><beat-type>8</beat-type></time></attributes>
      ${tupNote('D', 4, 4, `${tm32}<staff>1</staff><beam number="1">begin</beam><notations><tuplet type="start"/></notations>`)}
      <note><chord/><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>eighth</type>${tm32}<staff>1</staff><notations><tuplet type="start"/></notations></note>
      <forward><duration>4</duration></forward>
      ${tupNote('D', 4, 4, `${tm32}<staff>1</staff><beam number="1">end</beam><notations><tuplet type="stop"/></notations>`)}
      <note><chord/><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>eighth</type>${tm32}<staff>1</staff><notations><tuplet type="stop"/></notations></note>
      <forward><duration>4</duration></forward>
      ${tupNote('F', 4, 6, '<staff>1</staff><beam number="1">begin</beam>')}
      <note><chord/><pitch><step>C</step><octave>5</octave></pitch><duration>6</duration><voice>1</voice><type>eighth</type><staff>1</staff></note>
      ${tupNote('F', 4, 6, '<staff>1</staff><beam number="1">end</beam>')}
      <backup><duration>28</duration></backup>
      ${[0, 1, 2, 3, 4, 5].map(i => `<note><pitch><step>D</step><octave>3</octave></pitch><duration>4</duration><voice>5</voice><type>eighth</type>${tm32}<staff>2</staff>${i === 0 ? '<notations><tuplet type="start"/></notations>' : ''}${i === 5 ? '<notations><tuplet type="stop"/></notations>' : ''}</note>`).join('')}
    </measure>
    <!-- Correct triplet bar in 2/4: untouched -->
    <measure number="7">
      <attributes><time><beats>2</beats><beat-type>4</beat-type></time></attributes>
      ${tupNote('E', 4, 4, tm32)}${tupNote('F', 4, 4, tm32)}${tupNote('G', 4, 4, tm32)}
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>12</duration><voice>1</voice><type>quarter</type></note>
    </measure>
    <!-- Plain beamed eighths that overfill 2/4: the first three are really a triplet -->
    <measure number="8">
      ${tupNote('E', 4, 6, '<beam number="1">begin</beam>')}${tupNote('F', 4, 6, '<beam number="1">continue</beam>')}${tupNote('G', 4, 6, '<beam number="1">end</beam>')}
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>12</duration><voice>1</voice><type>quarter</type></note>
    </measure>
    <!-- Ambiguous short bar: three plain quarters in 4/4 - untouched -->
    <measure number="9">
      <attributes><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>12</duration><voice>1</voice><type>quarter</type></note>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>12</duration><voice>1</voice><type>quarter</type></note>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>12</duration><voice>1</voice><type>quarter</type></note>
    </measure>
    <!-- Mixed run: rest + plain beamed pair + beamed pair that is really a duplet (6/8) -->
    <measure number="10">
      <attributes><time><beats>6</beats><beat-type>8</beat-type></time></attributes>
      <note><rest/><duration>6</duration><voice>1</voice><type>eighth</type></note>
      ${tupNote('D', 5, 6, '<beam number="1">begin</beam>')}
      ${tupNote('A', 4, 6, '<beam number="1">end</beam>')}
      ${tupNote('C', 5, 6, '<beam number="1">begin</beam>')}
      ${tupNote('G', 4, 6, '<beam number="1">end</beam>')}
    </measure>
  </part>
</score-partwise>`;
  const tupModel = sfParseMusicXml(tupXml);
  const tms = tupModel.parts[0].measures;
  const anchorsOf = (m, voice) => m.entries.filter(e => e.kind === 'note' && !e.isChord && String(e.voice || '1') === String(voice));

  const treble = anchorsOf(tms[1], 1);
  check('sfAutoFixTuplets turns scanned triplet pair + plain pair in 6/8 into two duplet pairs',
    treble.length === 4 && treble.every(n => n.timeModification && n.timeModification.actualNotes === 2 &&
      n.timeModification.normalNotes === 3 && approx(n.durationQ, 0.75, 1e-9)));
  check('sfAutoFixTuplets sets duplet start/stop notations and clears chord tuplet duplicates',
    treble[0].extraXml.includes('<tuplet number="1" type="start" show-number="actual"/>') &&
    treble[1].extraXml.includes('<tuplet number="1" type="stop"/>') &&
    treble[2].extraXml.includes('<tuplet number="1" type="start" show-number="actual"/>') &&
    !tms[1].entries.filter(e => e.isChord)[0].extraXml.includes('<tuplet'));

  const bass = anchorsOf(tms[1], 5);
  check('sfAutoFixTuplets turns six scanned triplet eighths in 6/8 into plain eighths',
    bass.length === 6 && bass.every(n => !n.timeModification && approx(n.durationQ, 0.5, 1e-9) &&
      !n.extraXml.includes('<tuplet')));

  const goodTrip = anchorsOf(tms[2], 1);
  check('sfAutoFixTuplets leaves a correct triplet bar untouched',
    goodTrip.slice(0, 3).every(n => n.timeModification && n.timeModification.actualNotes === 3 && approx(n.durationQ, 1 / 3, 1e-9)));

  const overfull = anchorsOf(tms[3], 1);
  check('sfAutoFixTuplets turns three plain eighths overfilling 2/4 into a triplet',
    overfull.slice(0, 3).every(n => n.timeModification && n.timeModification.actualNotes === 3 &&
      n.timeModification.normalNotes === 2 && approx(n.durationQ, 1 / 3, 1e-9)));

  const ambiguous = anchorsOf(tms[4], 1);
  check('sfAutoFixTuplets leaves an ambiguous short bar untouched and records autoRepairs',
    ambiguous.every(n => !n.timeModification && approx(n.durationQ, 1, 1e-9)) &&
    tupModel.autoFixedTuplets === 5 &&
    tupModel.autoRepairs.some(r => r.kind === 'tuplet'));

  const mixed = anchorsOf(tms[5], 1);
  const mixedRest = tms[5].entries.find(e => e.kind === 'rest');
  check('sfAutoFixTuplets converts only the second beamed pair of a mixed run to a duplet',
    mixed.length === 4 && mixedRest && approx(mixedRest.durationQ, 0.5, 1e-9) &&
    mixed.slice(0, 2).every(n => !n.timeModification && approx(n.durationQ, 0.5, 1e-9)) &&
    mixed.slice(2).every(n => n.timeModification && n.timeModification.actualNotes === 2 &&
      n.timeModification.normalNotes === 3 && approx(n.durationQ, 0.75, 1e-9)));

  // The scanner keeps marking triplets after the real one ends. "t" = marked as a triplet, "e" = plain
  // eighth, "h" = half, "(" and ")" = its bracket, a number = a gap in sixths of a beat.
  const trimBar = (time, spec, before) => {
    const [beats, type] = time.split('/');
    const body = spec.split(' ').map(s => {
      if (/^\d+$/.test(s)) return `<forward><duration>${s}</duration></forward>`;
      if (s === 'h') return '<note><pitch><step>D</step><octave>4</octave></pitch><duration>12</duration><voice>1</voice><type>half</type></note>';
      if (s === 'e') return tupNote('D', 4, 3);
      const marks = (s.includes('(') ? '<tuplet type="start"/>' : '') + (s.includes(')') ? '<tuplet type="stop"/>' : '');
      return tupNote('D', 4, 2, tm32 + (marks ? `<notations>${marks}</notations>` : ''));
    }).join('');
    const model = sfParseMusicXml(`<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">
      <measure number="1"><attributes><divisions>6</divisions><time><beats>${beats}</beats><beat-type>${type}</beat-type></time></attributes>${body}</measure>
      <measure number="2">${body}</measure></part></score-partwise>`);
    const bar = model.parts[0].measures[1];
    return bar.entries.filter(e => e.kind === 'note').map(e => e.timeModification ? 't' : (e.type === 'half' ? 'h' : 'e')).join('') +
      (bar.entries.some(e => e.kind === 'forward') ? ' gap' : '') + ' ' + Math.round(sum(bar) * 100) / 100;
  };
  const sum = bar => bar.entries.filter(e => e.kind === 'note').reduce((q, e) => q + e.durationQ, 0);
  const trims = [
    ['a fourth note marked as a triplet is plain', '7/8', 't( t t) t() e e e e', 'ttteeeee 3.5'],
    ['the same, when the scanner left a sliver of a gap after it', '7/8', 't( t t) t() 1 e e e e', 'ttteeeee 3.5'],
    ['a later stray triplet goes, not the real first one', '7/8', 't( t t) t() 1 e t( t 2 t)', 'ttteeeee 3.5'],
    ['a missing triplet note is not explained away', '4/4', 't( t t) t( t t) t( t t) t( t', 'ttttttttttt 3.67'],
    ['a gap as long as whole triplet notes stays, for the teacher to check', '4/4', 't( t t) t( 4 t t t) t( t t)', 'tttttttttt gap 3.33'],
    ['a real run of triplets is left alone', '4/4', 't( t t) t( t t) h', 'tttttth 4'],
  ];
  for (const [name, time, spec, want] of trims) {
    const got = trimBar(time, spec);
    check(`triplet trim: ${name}`, got === want, got);
  }

  // A short bar is flagged when the staff's main voice is the short one, even if another voice is full.
  const shortFlags = (first, second) => {
    const line = (voice, notes) => notes.map(q => q < 0
      ? `<forward><duration>${-q}</duration></forward>`
      : `<note><pitch><step>${voice === 1 ? 'C' : 'E'}</step><octave>${voice === 1 ? 5 : 4}</octave></pitch><duration>${q}</duration><voice>${voice}</voice><type>${q === 2 ? 'half' : 'quarter'}</type></note>`).join('');
    const bar = (a, b) => `${line(1, a)}<backup><duration>${a.reduce((t, q) => t + Math.abs(q), 0)}</duration></backup>${line(2, b)}`;
    const model = sfParseMusicXml(`<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Choir</part-name></score-part></part-list><part id="P1">
      <measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>${bar([1, 1, 1, 1], [1, 1, 1, 1])}</measure>
      <measure number="2">${bar(first, second)}</measure></part></score-partwise>`);
    return sfAnalyzeFlags(model).measures[1].findings.filter(f => f.rule === 'duration_mismatch' && !f.advisory).map(f => f.voice).join();
  };
  check('a hole in the main voice is flagged though the second voice fills the bar', shortFlags([1, -1, 1, 1], [1, 1, 1, 1]) === '1');
  check('a main voice that stops early is flagged though the second voice fills the bar', shortFlags([1, 1, 1], [1, 1, 1, 1]) === '1');
  check('a second voice printed without its rests is not flagged', shortFlags([1, 1, 1, 1], [1, -1, 1, 1]) === '' && shortFlags([2, 2], [-2, 1, 1]) === '');

  // A gap that names no voice belongs to the voice around it.
  const sixEight = body => {
    const model = sfParseMusicXml(`<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Choir</part-name></score-part></part-list><part id="P1">
      <measure number="1"><attributes><divisions>6</divisions><time><beats>6</beats><beat-type>8</beat-type></time></attributes>${body}</measure>
      <measure number="2">${body}</measure></part></score-partwise>`);
    return model.parts[0].measures[1].entries.filter(e => e.kind === 'note')
      .map(e => `${e.voice}@${Math.round(e.onsetQ * 100) / 100}:${Math.round(e.durationQ * 100) / 100}`).join(' ');
  };
  const quarterV2 = '<note><pitch><step>D</step><octave>4</octave></pitch><duration>6</duration><voice>2</voice><type>quarter</type></note>';
  const sixTriplets = Array(6).fill(tupNote('D', 4, 2, tm32)).join('');
  const gapBar = sixEight(`${sixTriplets}<backup><duration>12</duration></backup><forward><duration>6</duration></forward>${quarterV2}`);
  check('six eighths read as triplets are fixed though the second voice opens with a gap, and its entrance moves along',
    gapBar === '1@0:0.5 1@0.5:0.5 1@1:0.5 1@1.5:0.5 1@2:0.5 1@2.5:0.5 2@1.5:1', gapBar);
  const loneBar = sixEight('<note><pitch><step>F</step><octave>4</octave></pitch><duration>6</duration><voice>1</voice><type>quarter</type><dot/>' +
    `${tm32}</note><forward><duration>3</duration></forward>${tupNote('D', 4, 3).repeat(3)}`);
  check('one lone "triplet" note takes back the gap after it', loneBar === '1@0:1.5 1@1.5:0.5 1@2:0.5 1@2.5:0.5', loneBar);

  // A line that ends partway through a bar: the rest of the bar is on the next line.
  const lineEnd = (last, next, { bar = '', mark = '<print new-system="yes"/>', beats = 4, type = 4 } = {}) => {
    const notes = qs => qs.map(q => `<note><pitch><step>C</step><octave>5</octave></pitch><duration>${q}</duration><voice>1</voice></note>`).join('');
    const part = (id, i) => `<part id="${id}"><measure number="1"><attributes><divisions>1</divisions><time><beats>${beats}</beats><beat-type>${type}</beat-type></time></attributes>${notes([beats * 4 / type])}</measure>
      <measure number="2">${notes(last[i])}${bar}</measure><measure number="3">${mark}${notes(next[i])}</measure><measure number="4">${notes([beats * 4 / type])}</measure></part>`;
    const model = sfParseMusicXml(`<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Voice</part-name></score-part><score-part id="P2"><part-name>Voice</part-name></score-part></part-list>${part('P1', 0)}${part('P2', 1)}</score-partwise>`);
    return sfAnalyzeFlags(model).measures.filter(m => m.findings.some(f => (f.rule === 'duration_mismatch' || f.rule === 'split_measure') && !f.advisory)).map(m => m.measureNumber).join();
  };
  const double = { bar: '<barline location="right"><bar-style>light-light</bar-style></barline>' };
  const lineEnds = [
    ['halves that add up are fine', [[1, 1, 1], [1, 2]], [[1], [1]], {}, ''],
    ['also when a double bar ends the line', [[1, 1, 1], [1, 2]], [[1], [1]], double, ''],
    ['mid-line they are still flagged', [[1, 1, 1], [1, 2]], [[1], [1]], { mark: '' }, '2,3'],
    ['one staff with extra notes is flagged, the next bar is not', [[1, 1, 1], [1, 2, 1]], [[1], [1]], {}, '2'],
    ['extra notes in every staff flag both bars', [[1, 1, 1, 1], [1, 2, 1]], [[1], [1]], {}, '2,3'],
    ['a full bar, a double bar, then a pickup flags only the short one', [[1, 1, 1, 1], [1, 2, 1]], [[1], [1]], double, '3'],
    ['long notes read at half length stay flagged', [[4], [4]], [[4], [4]], { beats: 4, type: 2 }, '2,3'],
    ['staves that disagree stay flagged', [[1, 1, 1], [1, 2]], [[1], [1, 1]], {}, '2,3'],
  ];
  for (const [name, last, next, opts, want] of lineEnds) {
    const got = lineEnd(last, next, opts);
    check(`line end mid-bar: ${name}`, got === want, got);
  }

  // A song that opens with a pickup often shortens its last bar to match.
  const lastBar = (first, last, mark = '') => {
    const notes = qs => qs.map(q => `<note><pitch><step>C</step><octave>5</octave></pitch><duration>${q}</duration><voice>1</voice></note>`).join('');
    const part = (id, i) => `<part id="${id}"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>${notes(first[i])}</measure>
      <measure number="2">${notes([2, 2])}</measure><measure number="3">${notes([1, 3])}</measure><measure number="4">${mark}${notes(last[i])}</measure></part>`;
    const model = sfParseMusicXml(`<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Voice</part-name></score-part><score-part id="P2"><part-name>Voice</part-name></score-part></part-list>${part('P1', 0)}${part('P2', 1)}</score-partwise>`);
    return sfAnalyzeFlags(model).measures.filter(m => m.findings.some(f => f.rule === 'duration_mismatch' && !f.advisory)).map(m => m.measureNumber).join();
  };
  const lastBars = [
    ['a last bar that completes the pickup is fine', [[1], [1]], [[3], [1, 2]], '', ''],
    ['also alone on the last line, and the full bar before it stays fine', [[1], [1]], [[3], [1, 2]], '<print new-system="yes"/>', ''],
    ['one that does not match the pickup is flagged', [[1], [1]], [[2], [2]], '', '4'],
    ['one that is short in one staff only is flagged', [[1], [1]], [[3], [2]], '', '4'],
    ['a short last bar without a pickup is flagged', [[4], [2, 2]], [[3], [3]], '', '4'],
    ['long notes read at half length stay flagged', [[2], [2]], [[2], [2]], '', '4'],
  ];
  for (const [name, first, last, mark, want] of lastBars) {
    const got = lastBar(first, last, mark);
    check(`last bar after a pickup: ${name}`, got === want, got);
  }

  check('sfAutoFixTuplets round-trips duplet time-modification to MusicXML',
    sfExportMusicXml(tupModel).includes('<actual-notes>2</actual-notes><normal-notes>3</normal-notes>'));

  check('sfStripOverflowForwards removes phantom forwards inside 6/8 hemiola bar so RH/LH play true 2-against-3',
    tms[1].entries.filter(e => e.kind === 'forward').length === 0 &&
    treble.map(n => Math.round(n.onsetQ * 1000)).join(',') === '0,750,1500,2250' &&
    bass.map(n => Math.round(n.onsetQ * 1000)).join(',') === '0,500,1000,1500,2000,2500');

  const tupPb = sfModelToPlaybackScore(tupModel);
  const rhOnsets = [...new Set(tupPb.events.filter(e => e.m === 1 && e.voice === '1').map(e => Math.round((e.q - tupPb.measures[1].start) * 1000)))].sort((a, b) => a - b);
  const lhOnsets = [...new Set(tupPb.events.filter(e => e.m === 1 && e.voice === '5').map(e => Math.round((e.q - tupPb.measures[1].start) * 1000)))].sort((a, b) => a - b);
  check('sfModelToPlaybackScore schedules true 2-against-3 hemiola in bar length 3.0q',
    approx(tupPb.measures[1].len, 3.0, 1e-6) &&
    rhOnsets.join(',') === '0,750,1500,2250' &&
    lhOnsets.join(',') === '0,500,1000,1500,2000,2500');

  // Negative control: legitimate voice-2 leading <forward> (2.0q + half note in 4/4) is preserved
  const polyFwXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
      <backup><duration>8</duration></backup>
      <forward><duration>4</duration></forward>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><voice>2</voice><type>half</type><staff>1</staff></note>
    </measure>
  </part>
</score-partwise>`;
  const polyFwModel = sfParseMusicXml(polyFwXml);
  const polyFws = polyFwModel.parts[0].measures[0].entries.filter(e => e.kind === 'forward');
  check('sfStripOverflowForwards preserves legitimate polyphonic leading forward spacer',
    polyFws.length === 1 && approx(polyFws[0].durationQ, 2.0, 1e-6));
}

// =========================================================================
// 25c. Silent Lower Staff Flag (sfRuleSilentLowerStaff)
// =========================================================================
{
  const buildXml = bassThroughout => {
    const voiceSteps = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
    const voiceMeasures = Array.from({ length: 8 }, (_, mi) =>
      `<measure number="${mi + 1}">${[0, 1, 2, 3].map(k =>
        `<note><pitch><step>${voiceSteps[(mi + k) % 7]}</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>`).join('')}</measure>`).join('');
    const pianoMeasures = Array.from({ length: 8 }, (_, mi) => {
      const treble = [0, 1, 2, 3].map(k =>
        `<note><pitch><step>${voiceSteps[(mi + k + 2) % 7]}</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>`).join('');
      const hasBass = bassThroughout || mi < 2;
      const bass = hasBass
        ? [0, 1, 2, 3].map(k =>
          `<note><pitch><step>${voiceSteps[(mi + k) % 7]}</step><octave>3</octave></pitch><duration>1</duration><voice>5</voice><type>quarter</type><staff>2</staff></note>`).join('')
        : '<note><rest/><duration>4</duration><voice>5</voice><type>whole</type><staff>2</staff></note>';
      const attrs = mi === 0
        ? '<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>'
        : '';
      return `<measure number="${mi + 1}">${attrs}${treble}<backup><duration>4</duration></backup>${bass}</measure>`;
    }).join('');
    return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Voice</part-name></score-part>
    <score-part id="P2"><part-name>Piano</part-name></score-part>
  </part-list>
  <part id="P1">${voiceMeasures}</part>
  <part id="P2">${pianoMeasures}</part>
</score-partwise>`;
  };
  const allFindings = res => (res.measures || []).flatMap(mz => mz.findings || []);

  const missingRes = sfAnalyzeFlags(sfParseMusicXml(buildXml(false)));
  check('silent_lower_staff flags a piano lower staff silent from measure 3 to 8',
    missingRes.measures[2].findings.some(f => f.rule === 'silent_lower_staff' && f.partIndex === 1 &&
      /measures 3–8/.test(f.message)));

  const presentRes = sfAnalyzeFlags(sfParseMusicXml(buildXml(true)));
  check('silent_lower_staff does not fire when the lower staff plays throughout',
    !allFindings(presentRes).some(f => f.rule === 'silent_lower_staff'));
}

// 25c2. Piano staff split into two layers with the second layer's rests left out
// (like "Begin" bar 5): plays correctly, so it is a gentle note, not an orange error.
{
  const n = (step, oct, dur, type, voice, dots = 0) =>
    `<note><pitch><step>${step}</step><octave>${oct}</octave></pitch><duration>${dur}</duration><voice>${voice}</voice><type>${type}</type>${dots ? '<dot/>' : ''}<staff>2</staff></note>`;
  const buildXml = covered => {
    const treble = '<note><pitch><step>G</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><staff>1</staff></note>';
    // Layer 1: three beamed eighths and two quarters (3.5 beats from beat 1).
    const layer1 = n('B', 2, 2, 'eighth', 5) + n('E', 3, 2, 'eighth', 5) + n('B', 2, 2, 'eighth', 5) +
      n('E', 3, 4, 'quarter', 5) + (covered ? n('E', 3, 4, 'quarter', 5) : '');
    const l1Len = covered ? 14 : 10;
    // Layer 2: low eighth on beat 1, rests left out, dotted-eighth + sixteenth on beat 4.
    const layer2 = n('E', 2, 2, 'eighth', 6) + '<forward><duration>10</duration><voice>6</voice><staff>2</staff></forward>' +
      n('E', 2, 3, 'eighth', 6, 1) + n('B', 2, 1, '16th', 6);
    return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
<part id="P1"><measure number="1"><attributes><divisions>4</divisions><key><fifths>-3</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>
${treble}<backup><duration>16</duration></backup>${n('E', 2, 16, 'whole', 5)}</measure><measure number="2">${treble}<backup><duration>16</duration></backup>${layer1}<backup><duration>${l1Len}</duration></backup>${layer2}</measure></part></score-partwise>`;
  };
  const durFindings = xml => (sfAnalyzeFlags(sfParseMusicXml(xml)).measures[1]?.findings || [])
    .filter(f => f.rule === 'duration_mismatch');

  const split = durFindings(buildXml(true));
  check('split piano layers that cover the bar give one gentle note, not an error',
    split.length === 1 && split[0].advisory === true && split[0].hiddenCause === 'split_layers' &&
    /Staff 2 is split into two layers/.test(split[0].message) && /beat 1 and choose Move \u2192 V5/.test(split[0].message));

  const gappy = durFindings(buildXml(false));
  check('split layers that leave a silent stretch stay a real error',
    gappy.length >= 1 && gappy.some(f => !f.advisory));
}

// =========================================================================
// 25d. Regression fixes: backup scaling, forward-cleanup scope/closeness,
//      page-2 quick-check bounds, sequential replay, async guards
// =========================================================================
{
  // --- <backup> targetDivs must scale with divisions in tuplet/dot edits ---
  const backupScaleXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>6</beats><beat-type>8</beat-type></time><staves>2</staves><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>6</duration><voice>1</voice><type>quarter</type><dot/><staff>1</staff></note>
    </measure>
    <measure number="2">
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><staff>1</staff><beam number="1">begin</beam></note>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><staff>1</staff><beam number="1">end</beam></note>
      <note><pitch><step>F</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><staff>1</staff></note>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
      <backup><duration>2</duration></backup>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>2</duration><voice>5</voice><type>quarter</type><staff>2</staff></note>
    </measure>
  </part>
</score-partwise>`;
  const bsModel = sfParseMusicXml(backupScaleXml, { finished: true });
  const bsM = bsModel.parts[0].measures[1];
  const bsBackup = bsM.entries.find(e => e.kind === 'backup');
  const bsFirst = bsM.entries.find(e => e.kind === 'note' && !e.isChord);
  const bsRes = sfSetTupletGroup(bsModel, bsFirst.id, 'duplet');
  check('manual tuplet scaling also scales <backup> targetDivs',
    bsRes.ok && bsM.divisions === 4 && bsBackup.targetDivs === 6 &&
    approx(bsFirst.durationQ, 0.75, 1e-9) && bsFirst.timeModification.actualNotes === 2);

  const autoScaleXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>6</divisions><key><fifths>0</fifths></key><time><beats>6</beats><beat-type>8</beat-type></time><staves>2</staves><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>18</duration><voice>1</voice><type>quarter</type><dot/><staff>1</staff></note>
    </measure>
    <measure number="2">
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><staff>1</staff><beam number="1">begin</beam><notations><tuplet type="start"/></notations></note>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><staff>1</staff><beam number="1">end</beam><notations><tuplet type="stop"/></notations></note>
      <note><pitch><step>F</step><octave>4</octave></pitch><duration>3</duration><voice>1</voice><type>eighth</type><staff>1</staff></note>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>3</duration><voice>1</voice><type>eighth</type><staff>1</staff></note>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>3</duration><voice>1</voice><type>eighth</type><staff>1</staff></note>
      <backup><duration>6</duration></backup>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>6</duration><voice>5</voice><type>quarter</type><staff>2</staff></note>
    </measure>
  </part>
</score-partwise>`;
  const asModel = sfParseMusicXml(autoScaleXml);
  const asM = asModel.parts[0].measures[1];
  const asBackup = asM.entries.find(e => e.kind === 'backup');
  const asFirst = asM.entries.find(e => e.kind === 'note' && !e.isChord);
  check('auto tuplet repair scaling also scales <backup> targetDivs',
    asM.divisions === 12 && asBackup.targetDivs === 14 &&
    asFirst.timeModification && asFirst.timeModification.actualNotes === 2 &&
    approx(asFirst.durationQ, 0.75, 1e-9));

  // --- <forward> cleanup: scoped to edited bar + beam closeness guard ---
  const fwdModel = sfParseMusicXml(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>6</beats><beat-type>8</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><beam number="1">begin</beam></note>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>3</duration><voice>1</voice><type>eighth</type><dot/><beam number="1">end</beam></note>
    </measure>
    <measure number="2">
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><beam number="1">begin</beam></note>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><beam number="1">end</beam></note>
      <note><pitch><step>F</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>
    </measure>
    <measure number="3">
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><beam number="1">begin</beam></note>
      <note><pitch><step>F</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><beam number="1">end</beam></note>
    </measure>
    <measure number="4">
      <attributes><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type></note>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><beam number="1">begin</beam></note>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><beam number="1">continue</beam></note>
      <note><pitch><step>F</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><beam number="1">end</beam></note>
    </measure>
  </part>
</score-partwise>`);
  const insertFwd = (mi, afterStep, divs) => {
    const m = fwdModel.parts[0].measures[mi];
    const idx = m.entries.findIndex(e => e.kind === 'note' && e.step === afterStep);
    const div = m.divisions || 1;
    m.entries.splice(idx + 1, 0, sfMakeEntry({
      kind: 'forward', voice: null, durationDivs: divs, durationQ: divs / div
    }));
    sfRecalcMeasureOnsets(m);
  };
  insertFwd(0, 'D', 3); // m1: total 3.5 vs 3 expected; without fw 2.75 (closer) -> drop
  insertFwd(1, 'D', 6); // m2: notes fill 3.0 + fw over -> primary-branch drop
  insertFwd(2, 'D', 6); // m3: notes 2.0 + fw 1.5 = 3.5; without fw farther -> keep
  insertFwd(3, 'D', 2); // m4 (4/4): notes 3.5 + two 0.5 beam fws = 4.5; dropping both lands 3.5, one lands exact
  insertFwd(3, 'E', 2);
  const fwdCount = mi => fwdModel.parts[0].measures[mi].entries.filter(e => e.kind === 'forward').length;
  sfStripOverflowForwards(fwdModel, { partIndex: 0, measureIndex: 0 });
  check('scoped <forward> cleanup only touches the edited bar',
    fwdCount(0) === 0 && fwdCount(1) === 1 && fwdCount(2) === 1 && fwdCount(3) === 2);
  sfStripOverflowForwards(fwdModel);
  check('beam-interior <forward> drops only when removal lands closer to the bar total',
    fwdCount(1) === 0 && fwdCount(2) === 1);
  check('beam-interior <forward> closeness is cumulative across multiple forwards',
    fwdCount(3) === 1);

  // --- Page-2 tuplet quick-check resolves printed number to local index ---
  const p2Model = sfParseMusicXml(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list>
  <part id="P1">
    <measure number="9">
      <attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>
    </measure>
    <measure number="10">
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`);
  p2Model.autoRepairs = [{ kind: 'tuplet', measureNumber: '10', detail: 'triplet' }];
  const p2Checks = sfBuildPageQuickChecks(p2Model, { measures: [] }, { page: 2 });
  const p2Tuplet = p2Checks.find(c => c.rule === 'tuplet');
  check('page-2 tuplet quick check maps printed bar 10 to local index 1',
    !!p2Tuplet && p2Tuplet.localMeasureIndex === 1 && p2Tuplet.previewMeasures[0] === 1);

  // --- Static guards: sequential replay + async sequence tokens in scan-ui ---
  const scanUiSrc25d = readScanUiSources();
  check('quick-check replay applies decisions sequentially with remapped indices',
    scanUiSrc25d.includes('remapThroughApplied') && scanUiSrc25d.includes('appliedBeforeDecision') &&
    !scanUiSrc25d.includes('nonStructOps'));
  check('live crop and mini preview renders are sequence-guarded',
    scanUiSrc25d.includes('liveRenderSeq') && scanUiSrc25d.includes('quickCheckRenderSeq') &&
    scanUiSrc25d.includes('qcSuperseded'));
}

// =========================================================================
// 25e. Editor ease: voice-sum readout, spoken entries, pickup bar, hints
// =========================================================================
{
  const easeXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Soprano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>6</beats><beat-type>8</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type></note>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type></note>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type></note>
      <note><pitch><step>F</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type></note>
      <note><pitch><step>G</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type></note>
    </measure>
    <measure number="2">
      <note><rest/><duration>6</duration><voice>1</voice><type>quarter</type><dot/></note>
    </measure>
    <measure number="3">
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>3</duration><voice>1</voice><type>quarter</type><dot/></note>
      <note><pitch><step>B</step><octave>4</octave></pitch><duration>3</duration><voice>1</voice><type>quarter</type><dot/></note>
    </measure>
  </part>
</score-partwise>`;
  const easeModel = sfParseMusicXml(easeXml);
  const sum1 = sfMeasureVoiceSum(easeModel, 0, 0, 1, '1');
  check('sfMeasureVoiceSum reports a short 6/8 bar as 2.5 of 3 quarters, incomplete',
    sum1 && sum1.found && approx(sum1.sumQ, 2.5, 1e-9) && approx(sum1.expectedQ, 3, 1e-9) && !sum1.complete);
  const sum2 = sfMeasureVoiceSum(easeModel, 0, 1, 1, '1');
  check('sfMeasureVoiceSum counts a dotted-half rest bar complete',
    sum2 && sum2.complete && approx(sum2.sumQ, 3, 1e-9));
  const sum3 = sfMeasureVoiceSum(easeModel, 0, 2, 1, '1');
  check('sfMeasureVoiceSum counts a full dotted-quarter bar complete',
    sum3 && sum3.complete);
  const delayedModel = sfCloneModel(easeModel);
  const lastNote = delayedModel.parts[0].measures[2].entries.filter(e => e.kind === 'note').at(-1);
  lastNote.onsetQ += 0.5;
  const delayed = sfMeasureVoiceSum(delayedModel, 0, 2, 1, '1');
  check('voice readout catches a late onset even when note durations sum to the meter',
    delayed.sumQ === 3.5 && !delayed.complete);

  // Spoken entries over an explicit id list (note-range selection)
  const spkIds = easeModel.parts[0].measures[0].entries.filter(en => en.kind === 'note').map(en => en.id);
  const spkRes = sfSetSpokenEntries(easeModel, spkIds, null);
  const spkAfter = easeModel.parts[0].measures[0].entries.filter(en => en.kind === 'note');
  check('sfSetSpokenEntries marks every selected note spoken',
    spkRes.ok && spkRes.changed && spkRes.count === 5 && spkAfter.every(en => en.spoken && en.notehead === 'x'));
  const spkRes2 = sfSetSpokenEntries(easeModel, spkIds, null);
  check('sfSetSpokenEntries toggles a fully-spoken selection back to sung',
    spkRes2.ok && spkRes2.changed && spkAfter.every(en => !en.spoken));

  // Pickup bar marking + renumbering, both directions
  const pkRes = sfSetPickupBar(easeModel, true);
  const pkMeasures = easeModel.parts[0].measures;
  check('sfSetPickupBar marks bar 1 implicit number 0 and renumbers the rest',
    pkRes.changed && pkMeasures[0].implicit && pkMeasures[0].number === '0' &&
    pkMeasures[1].number === '1' && pkMeasures[2].number === '2');
  check('short first bar marked implicit is identified as a pickup',
    sfMeasureVoiceSum(easeModel, 0, 0, 1, '1').pickup);
  sfSetPickupBar(easeModel, false);
  check('explicit Full flags a short opening bar as a duration mismatch',
    sfAnalyzeFlags(easeModel).measures[0].findings.some(f => f.rule === 'duration_mismatch'));
  check('sfSetPickupBar(false) restores full numbering from bar 1',
    !pkMeasures[0].implicit && pkMeasures[0].number === '1' && pkMeasures[2].number === '3');

  // Parse-time pickup hint from preflight
  const pkHintModel = sfParseMusicXml(easeXml, { hints: { pickupMode: 'pickup' } });
  check('sfParseMusicXml applies pickupMode pickup hint at parse',
    pkHintModel.parts[0].measures[0].implicit && pkHintModel.parts[0].measures[0].number === '0');
  const pkFullModel = sfParseMusicXml(easeXml.replace('<measure number="1">', '<measure number="0" implicit="yes">'), { hints: { pickupMode: 'full' } });
  check('sfParseMusicXml applies pickupMode full hint over an implicit first bar',
    !pkFullModel.parts[0].measures[0].implicit && pkFullModel.parts[0].measures[0].number === '1');

  // Preflight hint normalization
  check('sfNormalizeScanHints accepts pickupMode pickup/full and rejects junk',
    sfNormalizeScanHints({ pickupMode: 'pickup' }).pickupMode === 'pickup' &&
    sfNormalizeScanHints({ pickupMode: 'full' }).pickupMode === 'full' &&
    sfNormalizeScanHints({ pickupMode: 'bogus' }).pickupMode === 'auto' &&
    sfHasCustomHints({ pickupMode: 'pickup' }) === true &&
    sfHasCustomHints({ pickupMode: 'auto' }) === false);

  // Static wiring guards in scan-ui.js (closure-private, not directly callable)
  const scanUiSrc25e = readScanUiSources();
  check('scan-ui wires note-range selection, beat readout, pickup toggle, and sliced mapping',
    scanUiSrc25e.includes('noteRangeIds') &&
    scanUiSrc25e.includes('sfMeasureVoiceSum') &&
    scanUiSrc25e.includes('sf-bar-pickup') &&
    scanUiSrc25e.includes('Digit2') &&
    scanUiSrc25e.includes('slicedPdfLoadedJobId === state.jobId'));
}

// =========================================================================
// 26. Dedupe Doubled Identical Chord Heads (sfDedupeChordNotes)
// =========================================================================
{
  const dedupeXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <!-- C4 + E5 + E5 (duplicate chord head) + G4 in voice 1 -->
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type></note>
      <note><chord/><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type></note>
      <note><chord/><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type></note>
      <note><chord/><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type></note>
      <backup><duration>4</duration></backup>
      <!-- Genuine unison E5 in voice 2 must be kept -->
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration><voice>2</voice><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`;
  const ddModel = sfParseMusicXml(dedupeXml);
  const ddNotes = ddModel.parts[0].measures[0].entries.filter(e => e.kind === 'note');
  const v1Notes = ddNotes.filter(e => e.voice === '1');
  const v2Notes = ddNotes.filter(e => e.voice === '2');
  check('sfDedupeChordNotes removes duplicate E5+E5 chord head while keeping C4+E5+G4 and v2 unison E5',
    ddModel.dedupedChords === 1 &&
    v1Notes.length === 3 &&
    v1Notes.map(n => n.step + n.octave).join(',') === 'C4,E5,G4' &&
    v2Notes.length === 1 &&
    v2Notes[0].step === 'E' && v2Notes[0].octave === 5);
}

// =========================================================================
// 27. Key-Signature Flicker Stabilization & Unmarked Pitch Reconciliation
// =========================================================================
{
  const flickerXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Part 1</part-name></score-part>
    <score-part id="P2"><part-name>Part 2</part-name></score-part>
    <score-part id="P3"><part-name>Piano</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><key><fifths>-1</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
    <measure number="2">
      <attributes><key><fifths>-2</fifths></key></attributes>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>2</duration><accidental>natural</accidental><type>half</type></note>
    </measure>
    <measure number="3">
      <attributes><key><fifths>-3</fifths></key></attributes>
      <note><pitch><step>A</step><alter>-1</alter><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
    <measure number="4">
      <attributes><key><fifths>-2</fifths></key></attributes>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
  </part>
  <part id="P2">
    <measure number="1">
      <attributes><divisions>1</divisions><key><fifths>-3</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>E</step><alter>-1</alter><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
    <measure number="2">
      <note><pitch><step>E</step><alter>-1</alter><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
    <measure number="3">
      <attributes><key><fifths>-2</fifths></key></attributes>
      <note><pitch><step>E</step><alter>-1</alter><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
    <measure number="4">
      <attributes><key><fifths>-3</fifths></key></attributes>
      <note><pitch><step>E</step><alter>-1</alter><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
  </part>
  <part id="P3">
    <measure number="1">
      <attributes><divisions>1</divisions><key><fifths>-1</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>B</step><alter>-1</alter><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
    <measure number="2">
      <attributes><key><fifths>-3</fifths></key></attributes>
      <note><pitch><step>B</step><alter>-1</alter><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
    <measure number="3">
      <attributes><key><fifths>-3</fifths></key></attributes>
      <note><pitch><step>B</step><alter>-1</alter><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
    <measure number="4">
      <attributes><key><fifths>-3</fifths></key></attributes>
      <note><pitch><step>B</step><alter>-1</alter><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`;
  const flModel = sfParseMusicXml(flickerXml);
  const p1m2Notes = flModel.parts[0].measures[1].entries.filter(e => e.kind === 'note');
  const allFifths = new Set();
  for (const p of flModel.parts) for (const m of p.measures) allFifths.add(m.key.fifths);
  check('sfStabilizeKeySignatures stabilizes -1/-2/-3 flicker to -3, clears mid-score hasKeyAttr, and reconciles unmarked pitches',
    flModel.stabilizedKeyMeasures > 0 &&
    allFifths.size === 1 && allFifths.has(-3) &&
    flModel.parts[0].measures[0].hasKeyAttr === true &&
    flModel.parts[0].measures.slice(1).every(m => !m.hasKeyAttr) &&
    p1m2Notes[0].alter === -1 && p1m2Notes[0].midi === 68 &&
    p1m2Notes[1].accidental === 'natural' && p1m2Notes[1].alter === 0 && p1m2Notes[1].midi === 69);

  const modXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Soprano</part-name></score-part>
    <score-part id="P2"><part-name>Alto</part-name></score-part>
    <score-part id="P3"><part-name>Tenor</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1"><attributes><divisions>1</divisions><key><fifths>1</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><note><pitch><step>F</step><alter>1</alter><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></measure>
    <measure number="2"><note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></measure>
    <measure number="3"><attributes><key><fifths>4</fifths></key></attributes><note><pitch><step>C</step><alter>1</alter><octave>5</octave></pitch><duration>4</duration><type>whole</type></note></measure>
    <measure number="4"><note><pitch><step>D</step><alter>1</alter><octave>5</octave></pitch><duration>4</duration><type>whole</type></note></measure>
  </part>
  <part id="P2">
    <measure number="1"><attributes><divisions>1</divisions><key><fifths>1</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></measure>
    <measure number="2"><note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></measure>
    <measure number="3"><attributes><key><fifths>4</fifths></key></attributes><note><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></measure>
    <measure number="4"><note><pitch><step>F</step><alter>1</alter><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></measure>
  </part>
  <part id="P3">
    <measure number="1"><attributes><divisions>1</divisions><key><fifths>1</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><note><pitch><step>B</step><octave>3</octave></pitch><duration>4</duration><type>whole</type></note></measure>
    <measure number="2"><note><pitch><step>B</step><octave>3</octave></pitch><duration>4</duration><type>whole</type></note></measure>
    <measure number="3"><attributes><key><fifths>4</fifths></key></attributes><note><pitch><step>G</step><alter>1</alter><octave>3</octave></pitch><duration>4</duration><type>whole</type></note></measure>
    <measure number="4"><note><pitch><step>A</step><octave>3</octave></pitch><duration>4</duration><type>whole</type></note></measure>
  </part>
</score-partwise>`;
  const modModel = sfParseMusicXml(modXml);
  check('sfStabilizeKeySignatures preserves genuine unanimous modulation (1 -> 4 sharps)',
    modModel.stabilizedKeyMeasures === 0 &&
    modModel.parts[0].measures[0].key.fifths === 1 &&
    modModel.parts[0].measures[1].key.fifths === 1 &&
    modModel.parts[0].measures[2].key.fifths === 4 &&
    modModel.parts[0].measures[3].key.fifths === 4);
}

// =========================================================================
// 28. Generic-Name Disjoint Merge, Page-Offset Consensus, Measure Boxes
// =========================================================================
{
  // 28a. Generic-name disjoint merge: unique same-clef partner merges & prefers non-generic name
  const uniqueGenericXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Voice</part-name></score-part>
    <score-part id="P2"><part-name>B.</part-name></score-part>
    <score-part id="P3"><part-name>Alto</part-name></score-part>
    <score-part id="P4"><part-name>Part 4</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>F</sign><line>4</line></clef></attributes><note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration><type>whole</type></note></measure>
    <measure number="2"><note><rest/><duration>4</duration><type>whole</type></note></measure>
  </part>
  <part id="P2">
    <measure number="1"><attributes><divisions>1</divisions><clef><sign>F</sign><line>4</line></clef></attributes><note><rest/><duration>4</duration><type>whole</type></note></measure>
    <measure number="2"><note><pitch><step>G</step><octave>2</octave></pitch><duration>4</duration><type>whole</type></note></measure>
  </part>
  <part id="P3">
    <measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></measure>
    <measure number="2"><note><rest/><duration>4</duration><type>whole</type></note></measure>
  </part>
  <part id="P4">
    <measure number="1"><attributes><divisions>1</divisions><clef><sign>G</sign><line>2</line></clef></attributes><note><rest/><duration>4</duration><type>whole</type></note></measure>
    <measure number="2"><note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></measure>
  </part>
</score-partwise>`;
  const ugModel = sfParseMusicXml(uniqueGenericXml);
  check('sfMergeSplitParts merges unique generic-name disjoint same-clef partners and prefers non-generic names',
    ugModel.parts.length === 2 &&
    ugModel.parts[0].name === 'B.' &&
    ugModel.parts[1].name === 'Alto' &&
    ugModel.parts[0].measures[0].entries.some(e => e.kind === 'note' && !e.isRest && e.step === 'C') &&
    ugModel.parts[0].measures[1].entries.some(e => e.kind === 'note' && !e.isRest && e.step === 'G') &&
    ugModel.parts[1].measures[0].entries.some(e => e.kind === 'note' && !e.isRest && e.step === 'A') &&
    ugModel.parts[1].measures[1].entries.some(e => e.kind === 'note' && !e.isRest && e.step === 'G'));

  // 28b. Ambiguity guard: two non-overlapping same-clef candidates (Soprano & Alto) must NOT merge with Voice
  const ambiguousGenericXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Soprano</part-name></score-part>
    <score-part id="P2"><part-name>Alto</part-name></score-part>
    <score-part id="P3"><part-name>Voice</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><note><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note></measure>
    <measure number="2"><note><rest/><duration>4</duration><type>whole</type></note></measure>
  </part>
  <part id="P2">
    <measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note></measure>
    <measure number="2"><note><rest/><duration>4</duration><type>whole</type></note></measure>
  </part>
  <part id="P3">
    <measure number="1"><attributes><divisions>1</divisions><clef><sign>G</sign><line>2</line></clef></attributes><note><rest/><duration>4</duration><type>whole</type></note></measure>
    <measure number="2"><note><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note></measure>
  </part>
</score-partwise>`;
  const ambModel = sfParseMusicXml(ambiguousGenericXml);
  check('sfMergeSplitParts ambiguity guard refuses to merge Voice when Soprano and Alto both qualify',
    ambModel.parts.length === 3 &&
    ambModel.parts[0].name === 'Soprano' &&
    ambModel.parts[1].name === 'Alto' &&
    ambModel.parts[2].name === 'Voice');

  // 28c. Page-offset & measureOffset sfCompareOcrRuns
  const pageBreakPrimaryXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Soprano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note></measure>
    <measure number="2"><note><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note></measure>
    <measure number="3"><note><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note></measure>
    <measure number="4"><print new-page="yes"/><note><pitch><step>F</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note></measure>
    <measure number="5"><note><pitch><step>G</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note></measure>
  </part>
</score-partwise>`;
  const altPage2Xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Soprano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="4"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><note><pitch><step>F</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note></measure>
    <measure number="5"><note><pitch><step>A</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note></measure>
  </part>
</score-partwise>`;
  const pPrimary = sfParseMusicXml(pageBreakPrimaryXml);
  const pAlt2 = sfParseMusicXml(altPage2Xml);
  const pageCmp = sfCompareOcrRuns([pPrimary, { model: pAlt2, page: 2 }]);
  check('sfCompareOcrRuns aligns page 2 via <print new-page="yes"> without false measure-count mismatch',
    pageCmp.summary.measureCountMismatch === false &&
    pageCmp.summary.differingMeasures === 1 &&
    pageCmp.findings.length === 1 &&
    pageCmp.findings[0].rule === 'multi_run_disagreement' &&
    pageCmp.findings[0].measureIndex === 4);

  const noBreakPrimaryXml = pageBreakPrimaryXml.replace('<print new-page="yes"/>', '').replace(/<measure number="5">[\s\S]*?<\/measure>/, '');
  const nbPrimary = sfParseMusicXml(noBreakPrimaryXml); // 4 measures total
  const fallbackAlt2Xml = altPage2Xml.replace('<step>F</step>', '<step>E</step>').replace('<step>A</step>', '<step>G</step>');
  const fbAlt2 = sfParseMusicXml(fallbackAlt2Xml); // 2 measures: E5, G5 vs primary[2..3] = E5, F5
  const fbCmp = sfCompareOcrRuns([nbPrimary, { model: fbAlt2, page: 2 }], { totalPages: 2 });
  check('sfCompareOcrRuns falls back to proportional page offset when <print> breaks are absent',
    fbCmp.summary.measureCountMismatch === false &&
    fbCmp.findings.length === 1 &&
    fbCmp.findings[0].measureIndex === 3);

  const offCmp = sfCompareOcrRuns([nbPrimary, { model: fbAlt2, measureOffset: 2 }]);
  check('sfCompareOcrRuns honors explicit measureOffset',
    offCmp.summary.measureCountMismatch === false &&
    offCmp.findings.length === 1 &&
    offCmp.findings[0].measureIndex === 3);

  // 28d. sfExtractMeasureBoxes coordinate math
  const boxXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <defaults>
    <page-layout>
      <page-height>2000</page-height>
      <page-width>1000</page-width>
      <page-margins>
        <left-margin>100</left-margin>
        <top-margin>100</top-margin>
      </page-margins>
    </page-layout>
  </defaults>
  <part-list>
    <score-part id="P1"><part-name>Soprano</part-name></score-part>
    <score-part id="P2"><part-name>Piano</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1" width="300">
      <print>
        <system-layout>
          <system-margins><left-margin>50</left-margin></system-margins>
          <top-system-distance>200</top-system-distance>
        </system-layout>
      </print>
      <attributes><divisions>1</divisions></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
    <measure number="2" width="400">
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
    <measure number="3" width="350">
      <print new-system="yes">
        <system-layout>
          <system-distance>300</system-distance>
        </system-layout>
      </print>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
    <measure number="4" width="320">
      <print new-page="yes">
        <system-layout>
          <top-system-distance>150</top-system-distance>
        </system-layout>
      </print>
      <note><pitch><step>F</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
  </part>
  <part id="P2">
    <measure number="1" width="300">
      <print><staff-layout number="2"><staff-distance>70</staff-distance></staff-layout></print>
      <attributes><divisions>1</divisions><staves>2</staves></attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type><staff>1</staff></note>
    </measure>
    <measure number="2" width="400"><note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><type>whole</type><staff>1</staff></note></measure>
    <measure number="3" width="350"><note><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><type>whole</type><staff>1</staff></note></measure>
    <measure number="4" width="320"><note><pitch><step>F</step><octave>4</octave></pitch><duration>4</duration><type>whole</type><staff>1</staff></note></measure>
  </part>
</score-partwise>`;
  const boxes = sfExtractMeasureBoxes(boxXml);
  check('sfExtractMeasureBoxes returns 4 boxes across 2 pages and 2 systems with normalized [0..1] coords',
    boxes.length === 4 &&
    boxes[0].page === 1 && boxes[1].page === 1 && boxes[2].page === 1 && boxes[3].page === 2 &&
    boxes[0].measure === '1' && boxes[0].index === 0 &&
    approx(boxes[0].x, (150 - 36) / 1000, 1e-4) &&
    approx(boxes[0].w, (300 + 72) / 1000, 1e-4) &&
    approx(boxes[1].x, (450 - 36) / 1000, 1e-4) &&
    approx(boxes[2].x, (150 - 36) / 1000, 1e-4) &&
    boxes[2].y > boxes[0].y &&
    approx(boxes[3].y, (250 - 85) / 2000, 1e-4) &&
    boxes.every(b => b.x >= 0 && b.y >= 0 && b.w > 0 && b.h > 0 && b.x + b.w <= 1.00001 && b.y + b.h <= 1.00001));
}

// =========================================================================
// 29. Step 1D helpers: sfClearAllLyrics, SfHistory getters, SfSaveGate recheck/remainingCount
// =========================================================================
{
  const lyrXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Soprano</part-name></score-part>
    <score-part id="P2"><part-name>Alto</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><type>half</type><lyric number="1"><text>Al</text></lyric><lyric number="2"><text>La</text></lyric></note>
      <note><rest/><duration>2</duration><type>half</type></note>
    </measure>
  </part>
  <part id="P2">
    <measure number="1">
      <attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><type>whole</type><lyric number="1"><text>Oh</text></lyric></note>
    </measure>
  </part>
</score-partwise>`;
  const lyrModel = sfParseMusicXml(lyrXml);
  const removed = sfClearAllLyrics(lyrModel);
  const p1Entries = lyrModel.parts[0].measures[0].entries.filter(e => e.kind === 'note' || e.kind === 'rest');
  const p2Entries = lyrModel.parts[1].measures[0].entries.filter(e => e.kind === 'note' || e.kind === 'rest');
  check('sfClearAllLyrics removes all lyric syllables across parts and keeps notes/rests intact',
    removed === 3 &&
    p1Entries.length === 2 &&
    !p1Entries[0].isRest && p1Entries[0].lyrics.length === 0 &&
    p1Entries[1].isRest === true &&
    p2Entries.length === 1 && !p2Entries[0].isRest && p2Entries[0].lyrics.length === 0 &&
    sfClearAllLyrics(lyrModel) === 0);

  const hist = new SfHistory(lyrModel, 10);
  check('SfHistory stack/index getters start at [Initial] and 0',
    Array.isArray(hist.stack) && hist.stack.length === 1 && hist.index === 0);
  const m2 = sfCloneModel(lyrModel);
  m2.workTitle = 'Edit 1';
  hist.push('Edit 1', m2);
  const m3 = sfCloneModel(m2);
  m3.workTitle = 'Edit 2';
  hist.push('Edit 2', m3);
  const pushOk = hist.stack.length === 3 && hist.index === 2 && hist.stack[2].label === 'Edit 2';
  hist.undo();
  const undoOk = hist.stack.length === 3 && hist.index === 1;
  hist.redo();
  const redoOk = hist.stack.length === 3 && hist.index === 2;
  check('SfHistory stack/index getters track push/undo/redo accurately', pushOk && undoOk && redoOk);

  const gate = new SfSaveGate({
    measures: [
      { measureIndex: 0, measureNumber: '1', flagged: true, confidence: 0.4, level: 'high', findings: [{ rule: 'r', message: 'Check' }] },
      { measureIndex: 1, measureNumber: '2', flagged: false, confidence: 1, level: 'clean', findings: [] }
    ]
  });
  check('SfSaveGate remainingCount matches getUnresolvedMeasures length initially',
    gate.remainingCount() === 1 && gate.remainingCount() === gate.getUnresolvedMeasures().length && !gate.canSave());
  gate.confirmMeasure(0);
  const confirmedOk = gate.remainingCount() === 0 && gate.canSave() && gate.getMeasureState(0).status === 'confirmed';
  const rechecked = gate.recheckMeasure(0);
  check('SfSaveGate recheckMeasure resets confirmed measure to pending/unvisited and blocks save again',
    confirmedOk &&
    rechecked.status === 'pending' &&
    rechecked.visited === false &&
    rechecked.resolvedAt === null &&
    gate.remainingCount() === 1 &&
    gate.remainingCount() === gate.getUnresolvedMeasures().length &&
    !gate.canSave());
}

// Async tests: sfParseMxl + sfParseScoreInput
const e2eMxl = sfExportMxl(e2eModel);
const odeMxl = sfExportMxl(odeModel);
const choirMxl = sfExportMxl(choirUndo);

let asyncDone = false;
Promise.all([
  sfParseMxl(e2eMxl),
  sfParseScoreInput(e2eMxl),
  sfParseScoreInput(exportedXml),
  sfParseScoreInput(odeMxl),
  sfParseMxl(choirMxl)
]).then(([reBandMxl, reAutoMxl, reAutoXml, reOdeMxl, reChoirMxl]) => {
  check('async sfParseMxl round-trips fixed band score cleanly (0 flags)',
    reBandMxl.parts[0].measures.length === 12 && sfAnalyzeFlags(reBandMxl).flaggedCount === 0);
  check('async sfParseScoreInput auto-detects .mxl binary',
    reAutoMxl.workTitle === 'March of the Lions' && reAutoMxl.parts[0].transpose.chromatic === -2);
  check('async sfParseScoreInput auto-detects XML string',
    reAutoXml.workTitle === 'March of the Lions');
  check('async sfParseScoreInput round-trips Ode to Joy .mxl (2 parts, 16 bars, playback intact)',
    reOdeMxl.parts.length === 2 &&
    sfModelToPlaybackScore(reOdeMxl).events.length === sfModelToPlaybackScore(odeModel).events.length);
  const reChoirXml = sfExportMusicXml(reChoirMxl);
  check('async sfParseMxl round-trips lyrics, words, credits, and ties cleanly',
    reChoirMxl.workTitle === 'Choral Hymn' &&
    reChoirXml.includes('<text>Hal</text>') &&
    reChoirXml.includes('Allegro</words>') &&
    reChoirMxl.parts[0].measures[0].entries.filter(e => e.kind === 'note')[3].ties.includes('start') &&
    reChoirMxl.parts[0].measures[1].entries.filter(e => e.kind === 'note')[0].ties.includes('stop'));

  const reBandPlay = sfModelToPlaybackScore(reBandMxl);
  check('E2E re-imported .mxl playback matches original band playback event count',
    reBandPlay.events.length === bandPlayback.events.length &&
    reBandPlay.pevents.length === bandPlayback.pevents.length &&
    reBandPlay.hasRepeats === true);

  asyncDone = true;
}).catch(err => {
  check('async .mxl tests completed without error', false, String(err));
  asyncDone = true;
});

// =========================================================================
// Preflight helpers & scan hint overrides (keyMode / meterMode)
// =========================================================================
check('sfParsePageRange "2-4, 6" of 8',
  JSON.stringify(sfParsePageRange('2-4, 6', 8)) === '[2,3,4,6]');
check('sfParsePageRange "all" of 4',
  JSON.stringify(sfParsePageRange('all', 4)) === '[1,2,3,4]');
check('sfParsePageRange "" of 4',
  JSON.stringify(sfParsePageRange('', 4)) === '[1,2,3,4]');
check('sfParsePageRange clamps and dedupes',
  JSON.stringify(sfParsePageRange('0, 2-5, 4, 99, 6–5', 6)) === '[1,2,3,4,5,6]');
check('sfFormatPageRange [2,3,4,6] of 8 -> "2–4, 6"',
  sfFormatPageRange([2, 3, 4, 6], 8) === '2\u20134, 6');
check('sfFormatPageRange full set -> "All"',
  sfFormatPageRange([1, 2, 3, 4], 4) === 'All');
check('sfFormatPageRange empty -> ""',
  sfFormatPageRange([], 4) === '');
check('sfFormatPageRange unsorted with dupes',
  sfFormatPageRange([8, 5, 6, 5, 1, 2, 3], 10) === '1\u20133, 5\u20136, 8');

const defHints = sfDefaultScanHints();
check('sfHasCustomHints false for defaults', sfHasCustomHints(defHints) === false);
check('sfHasCustomHints false for empty/invalid', sfHasCustomHints({ setup: 'bogus', voiceCount: 9, keyMode: 'nope', meterMode: 'bad' }) === false);
const normHints = sfNormalizeScanHints({ setup: 'choir-piano', voiceCount: '3', keyMode: 'single', meterMode: 'changes' });
check('sfNormalizeScanHints normalizes valid fields',
  normHints.setup === 'choir-piano' && normHints.voiceCount === 3 && normHints.keyMode === 'single' && normHints.meterMode === 'changes');
check('sfHasCustomHints true when customized', sfHasCustomHints(normHints) === true);

// Key signature hint modes: changes vs single
function makeModulationXml() {
  const qNote = (step, oct, alter) =>
    `<note><pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${oct}</octave></pitch><duration>4</duration><type>quarter</type></note>`;
  const attrKey = f => `<attributes><key><fifths>${f}</fifths></key></attributes>`;
  const m1 = `<measure number="1"><attributes><divisions>4</divisions><key><fifths>-1</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${qNote('F',4)}${qNote('G',4)}${qNote('A',4)}${qNote('B',4,-1)}</measure>`;
  const m2 = `<measure number="2">${qNote('F',4)}${qNote('G',4)}${qNote('A',4)}${qNote('B',4,-1)}</measure>`;
  const m3 = `<measure number="3">${attrKey(2)}${qNote('D',4)}${qNote('E',4)}${qNote('F',4,1)}${qNote('G',4)}</measure>`;
  const m4 = `<measure number="4">${attrKey(-1)}${qNote('F',4)}${qNote('G',4)}${qNote('A',4)}${qNote('B',4,-1)}</measure>`;
  const m5 = `<measure number="5">${qNote('F',4)}${qNote('G',4)}${qNote('A',4)}${qNote('B',4,-1)}</measure>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1"><work><work-title>ModTest</work-title></work>
<part-list><score-part id="P1"><part-name>Soprano</part-name></score-part></part-list>
<part id="P1">${m1}${m2}${m3}${m4}${m5}</part></score-partwise>`;
}
const modXml = makeModulationXml();
const modKeep = sfParseMusicXml(modXml, { hints: { keyMode: 'changes' } });
check('keyMode "changes" preserves modulation in m3',
  modKeep.parts[0].measures[0].key.fifths === -1 &&
  modKeep.parts[0].measures[2].key.fifths === 2 &&
  modKeep.stabilizedKeyMeasures === 0);
const modLock = sfParseMusicXml(modXml, { hints: { keyMode: 'single' } });
check('keyMode "single" locks dominant key (-1) across all measures',
  modLock.parts[0].measures.every(m => m.key.fifths === -1) &&
  modLock.stabilizedKeyMeasures === 1 &&
  modLock.autoRepairs.some(r => r.kind === 'key_signature_stabilize'));

// Meter hint modes: single vs changes
function makeOutlierMeterXml() {
  const q = '<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type></note>';
  const bar = (num, extraAttr, n) => `<measure number="${num}">${extraAttr}${q.repeat(n)}</measure>`;
  const a1 = '<attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>';
  const a3 = '<attributes><time><beats>3</beats><beat-type>4</beat-type></time></attributes>';
  const a4 = '<attributes><time><beats>4</beats><beat-type>4</beat-type></time></attributes>';
  return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1"><work><work-title>MeterSingle</work-title></work>
<part-list><score-part id="P1"><part-name>Flute</part-name></score-part></part-list>
<part id="P1">${bar(1,a1,4)}${bar(2,'',4)}${bar(3,a3,3)}${bar(4,a4,4)}${bar(5,'',4)}</part></score-partwise>`;
}
const meterSingle = sfParseMusicXml(makeOutlierMeterXml(), { hints: { meterMode: 'single' } });
check('meterMode "single" resets outlier m3 back to 4/4',
  meterSingle.parts[0].measures.every(m => m.time.beats === 4 && m.time.beatType === 4) &&
  meterSingle.autoRepairs.some(r => r.kind === 'time_signature_infer'));

function makeOneBarMeterChangeXml() {
  const q = '<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type></note>';
  const a1 = '<attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>';
  const partBody = (id) => `<part id="${id}">
    <measure number="1">${a1}${q.repeat(4)}</measure>
    <measure number="2">${q.repeat(3)}</measure>
    <measure number="3">${q.repeat(4)}</measure>
    <measure number="4">${q.repeat(4)}</measure>
  </part>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1"><work><work-title>MeterChanges</work-title></work>
<part-list><score-part id="P1"><part-name>Soprano</part-name></score-part><score-part id="P2"><part-name>Alto</part-name></score-part></part-list>
${partBody('P1')}${partBody('P2')}</score-partwise>`;
}
const meterAuto = sfParseMusicXml(makeOneBarMeterChangeXml());
check('meterMode "auto" ignores 1-bar meter change',
  meterAuto.parts[0].measures[1].time.beats === 4);
const meterChanges = sfParseMusicXml(makeOneBarMeterChangeXml(), { hints: { meterMode: 'changes' } });
check('meterMode "changes" accepts unanimous 1-bar meter change with thisBarOnly',
  meterChanges.parts[0].measures[1].time.beats === 3 &&
  meterChanges.parts[0].measures[1].time.beatType === 4 &&
  meterChanges.parts[0].measures[2].time.beats === 4 &&
  meterChanges.parts[0].measures[2].hasTimeAttr === true &&
  meterChanges.autoRepairs.some(r => r.kind === 'time_signature_infer'));

// =========================================================================
// Live scan mini-preview XML, upgraded quick-check helpers, partial-to-global mapping & flagForReview
// =========================================================================
{
  const miniSrcXml = makeXml([
    '<note><pitch><step>C</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>',
    '<print new-system="yes"/><note><pitch><step>D</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>',
    '<print new-page="yes"/><note><pitch><step>E</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>'
  ], { partName: 'Soprano', beats: 3, beatType: 4 });
  const miniModel = sfParseMusicXml(miniSrcXml);
  const mini1Xml = sfBuildMiniPreviewXml(miniModel, [1]);
  const mini1Parsed = sfParseMusicXml(mini1Xml);
  check('sfBuildMiniPreviewXml builds valid re-parseable 1-bar XML with bar-0 attributes',
    mini1Xml.includes('<score-partwise') &&
    !mini1Xml.includes('new-system="yes"') &&
    mini1Parsed.parts.length === 1 &&
    mini1Parsed.parts[0].measures.length === 1 &&
    mini1Parsed.parts[0].measures[0].hasTimeAttr === true &&
    mini1Parsed.parts[0].measures[0].hasKeyAttr === true &&
    mini1Parsed.parts[0].measures[0].hasClefAttr === true &&
    mini1Parsed.parts[0].measures[0].entries.find(e => e.kind === 'note').step === 'D');

  const mini2Xml = sfBuildMiniPreviewXml(miniModel, [2, 1, 1, 99, -1]);
  const mini2Parsed = sfParseMusicXml(mini2Xml);
  check('sfBuildMiniPreviewXml deduplicates, sorts, filters, and strips page breaks for 2-bar XML',
    !mini2Xml.includes('new-page="yes"') &&
    mini2Parsed.parts[0].measures.length === 2 &&
    mini2Parsed.parts[0].measures[0].entries.find(e => e.kind === 'note').step === 'D' &&
    mini2Parsed.parts[0].measures[1].entries.find(e => e.kind === 'note').step === 'E');

  check('sfBuildMiniPreviewXml returns empty string for empty indices',
    sfBuildMiniPreviewXml(miniModel, []) === '');
}

const qcChecks = sfBuildPageQuickChecks(
  {
    autoRepairs: [
      { kind: 'tuplet', measureIndex: 2, measureNumber: '3', detail: 'triplet' },
      { kind: 'time_signature_infer', measureIndex: 4, measureNumber: '5', detail: '3/4' }
    ]
  },
  {
    measures: [
      {
        measureIndex: 0,
        measureNumber: '1',
        findings: [{ rule: 'duration_mismatch', severity: 'high', message: 'Measure 1 adds up to 3 beats instead of 4.' }]
      },
      {
        measureIndex: 1,
        measureNumber: '2',
        findings: [{ rule: 'silent_lower_staff', severity: 'high', message: 'Piano lower staff has no notes.' }]
      }
    ]
  },
  { page: 2, partCount: 4, parts: ['Soprano', 'Alto', 'Tenor', 'Bass'] },
  { page: 1, partCount: 2, parts: ['Soprano', 'Alto'] }
);
check('sfBuildPageQuickChecks caps output at 3 items and drops part_count_change',
  qcChecks.length === 3 && qcChecks.every(c => c.rule !== 'part_count_change'));
check('sfBuildPageQuickChecks prefers silent_lower_staff and duration_mismatch before tuplet with Matches my score',
  qcChecks[0].rule === 'silent_lower_staff' &&
  qcChecks[0].localMeasureIndex === 1 &&
  qcChecks[0].actions.some(a => a.label === 'Matches my score' && a.verdict === 'confirmed') &&
  qcChecks[1].rule === 'duration_mismatch' &&
  qcChecks[1].localMeasureIndex === 0 &&
  qcChecks[2].rule === 'tuplet' &&
  qcChecks[2].kind === 'auto_repair' &&
  qcChecks[2].actions.some(a => a.label === 'Keep tuplets' && a.verdict === 'confirmed'));

{
  // Split measure quick check
  const splitQcXml = makeXml([
    '<note><pitch><step>C</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>',
    '<note><pitch><step>D</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>',
    '<note><pitch><step>E</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>'
  ], { partName: 'Voice', beats: 4, beatType: 4 });
  const splitQcModel = sfParseMusicXml(splitQcXml);
  const splitQc = sfBuildPageQuickChecks(splitQcModel, { measures: [] }, { page: 2 });
  check('sfBuildPageQuickChecks emits split_measure with Merge into 1 bar action and 2-bar preview',
    splitQc.length === 1 &&
    splitQc[0].rule === 'split_measure' &&
    splitQc[0].previewMeasures.join(',') === '0,1' &&
    splitQc[0].actions[0].label === 'Merge into 1 bar' &&
    splitQc[0].actions[0].fixOp &&
    splitQc[0].actions[0].fixOp.op === 'merge_measures' &&
    splitQc[0].actions[0].fixOp.localMeasureIndex === 0);

  // Meter suggestion quick check
  const meterQcXml = makeXml([
    '<note><pitch><step>C</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>',
    '<note><pitch><step>D</step><octave>4</octave></pitch><duration>12</duration><voice>1</voice><type>half</type><dot/></note>',
    '<note><pitch><step>E</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>'
  ], { partName: 'Voice', beats: 4, beatType: 4 });
  const meterQcModel = sfParseMusicXml(meterQcXml);
  if (meterQcModel.parts[0].measures[1].time.beats !== 4) sfRemoveMeasureTimeSig(meterQcModel, 1);
  const meterQc = sfBuildPageQuickChecks(meterQcModel, { measures: [] }, { page: 3 });
  check('sfBuildPageQuickChecks emits time_sig_change with Change bar to 3/4 action',
    meterQc.some(c =>
      c.rule === 'time_sig_change' &&
      c.localMeasureIndex === 1 &&
      c.actions[0].label === 'Change bar to 3/4' &&
      c.actions[0].fixOp &&
      c.actions[0].fixOp.op === 'set_meter' &&
      c.actions[0].fixOp.beats === 3 &&
      c.actions[0].fixOp.beatType === 4
    ));
}

const mappedDecisions = sfMapPartialDecisionsToGlobal(
  [
    { page: 1, localMeasureIndex: 2, verdict: 'confirmed', question: 'Q1', actionLabel: 'Keep tuplets' },
    { page: 2, localMeasureIndex: 1, verdict: 'apply_fix', question: 'Q2', actionLabel: 'Merge into 1 bar', fixOp: { op: 'merge_measures', localMeasureIndex: 1 } },
    { page: 3, localMeasureIndex: 0, verdict: 'apply_fix', question: 'Q3', actionLabel: 'Change bar to 3/4', fixOp: { op: 'set_meter', localMeasureIndex: 0, beats: 3, beatType: 4, thisBarOnly: true } },
    { page: 2, localMeasureIndex: 2, verdict: 'apply_fix', question: 'Q4', fixOps: [
      { op: 'mark_spoken', localMeasureIndex: 2, spoken: true },
      { op: 'set_repeat', localMeasureIndex: 2, repeatMode: 'back2' },
      { op: 'delete_measure', localMeasureIndex: 1 }
    ]},
    { page: 9, localMeasureIndex: 0, verdict: 'confirmed', question: 'Missing page' },
    { page: 2, localMeasureIndex: 99, verdict: 'confirmed', question: 'Out of bounds' },
    { page: 1, localMeasureIndex: -1, verdict: 'confirmed', question: 'Negative' }
  ],
  [
    { page: 2, measureCount: 4 },
    { page: 1, measureCount: 5 },
    { page: 3, measureCount: 3 }
  ],
  12
);
check('sfMapPartialDecisionsToGlobal maps cumulative offsets sorted by page',
  mappedDecisions.length === 4 &&
  mappedDecisions[0].globalMeasureIndex === 2 &&
  mappedDecisions[0].actionLabel === 'Keep tuplets' &&
  mappedDecisions[1].globalMeasureIndex === 6 &&
  mappedDecisions[2].globalMeasureIndex === 9);
check('sfMapPartialDecisionsToGlobal preserves fixOp and fixOps with mapped globalMeasureIndex',
  mappedDecisions[1].fixOp &&
  mappedDecisions[1].fixOp.op === 'merge_measures' &&
  mappedDecisions[1].fixOp.globalMeasureIndex === 6 &&
  mappedDecisions[2].fixOp &&
  mappedDecisions[2].fixOp.op === 'set_meter' &&
  mappedDecisions[2].fixOp.beats === 3 &&
  mappedDecisions[2].fixOp.globalMeasureIndex === 9 &&
  Array.isArray(mappedDecisions[3].fixOps) &&
  mappedDecisions[3].fixOps[0].op === 'mark_spoken' &&
  mappedDecisions[3].fixOps[0].globalMeasureIndex === 7 &&
  mappedDecisions[3].fixOps[1].op === 'set_repeat' &&
  mappedDecisions[3].fixOps[1].globalMeasureIndex === 7 &&
  mappedDecisions[3].fixOps[2].op === 'delete_measure' &&
  mappedDecisions[3].fixOps[2].globalMeasureIndex === 6);

const gateForReview = new SfSaveGate({ measures: [{ measureIndex: 0, measureNumber: '1', flagged: false, confidence: 1, level: 'clean', findings: [] }] });
check('SfSaveGate starts saveable before flagForReview', gateForReview.canSave() === true);
const flaggedSt1 = gateForReview.flagForReview(3, 'Check bass note in bar 4');
const flaggedSt2 = gateForReview.flagForReview(3, 'Check bass note in bar 4');
check('SfSaveGate.flagForReview creates pending flagged record and blocks save',
  gateForReview.canSave() === false &&
  flaggedSt1.flagged === true &&
  flaggedSt1.currentlyFlagged === true &&
  flaggedSt1.status === 'pending' &&
  flaggedSt1.visited === false &&
  flaggedSt1.resolvedAt === null);
check('SfSaveGate.flagForReview deduplicates identical teacher_check message',
  flaggedSt2.findings.filter(f => f.rule === 'teacher_check').length === 1);

const gateTcPersist = new SfSaveGate({
  measures: [
    { measureIndex: 0, measureNumber: '1', flagged: false, confidence: 1, level: 'clean', findings: [] },
    { measureIndex: 1, measureNumber: '2', flagged: false, confidence: 1, level: 'clean', findings: [] }
  ]
});
gateTcPersist.flagForReview(0, 'Check page 1');
gateTcPersist.syncFlags({
  measures: [
    { measureIndex: 0, measureNumber: '1', flagged: false, confidence: 1, level: 'clean', findings: [] },
    { measureIndex: 1, measureNumber: '2', flagged: false, confidence: 1, level: 'clean', findings: [] }
  ]
}, 1);
const tcAfterSync = gateTcPersist.getMeasureState(0);
check('SfSaveGate.syncFlags preserves pending teacher_check when another measure is edited',
  tcAfterSync.flagged === true &&
  tcAfterSync.currentlyFlagged === true &&
  tcAfterSync.status === 'pending' &&
  tcAfterSync.findings.some(f => f.rule === 'teacher_check' && f.message === 'Check page 1') &&
  gateTcPersist.canSave() === false);
gateTcPersist.confirmMeasure(0);
gateTcPersist.syncFlags({
  measures: [
    { measureIndex: 0, measureNumber: '1', flagged: false, confidence: 1, level: 'clean', findings: [] },
    { measureIndex: 1, measureNumber: '2', flagged: false, confidence: 1, level: 'clean', findings: [] }
  ]
}, 1);
const tcAfterConfirmSync = gateTcPersist.getMeasureState(0);
check('SfSaveGate.syncFlags preserves confirmed teacher_check and keeps saveable',
  tcAfterConfirmSync.flagged === true &&
  tcAfterConfirmSync.currentlyFlagged === true &&
  tcAfterConfirmSync.status === 'confirmed' &&
  tcAfterConfirmSync.findings.some(f => f.rule === 'teacher_check') &&
  gateTcPersist.canSave() === true);
gateTcPersist.recheckMeasure(0);
check('SfSaveGate.recheckMeasure re-opens teacher_check measure',
  gateTcPersist.getMeasureState(0).status === 'pending' && gateTcPersist.canSave() === false);

// ---- Step 1: Delete measure, Merge split measures, Split-bar detection ----
{
  const makeBasic3BarXml = () => `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list><score-part id="P1"><part-name>Flute</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>2</divisions>
        <key><fifths>-2</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <staves>2</staves>
        <clef number="1"><sign>G</sign><line>2</line></clef>
        <clef number="2"><sign>F</sign><line>4</line></clef>
        <transpose><diatonic>-1</diatonic><chromatic>-2</chromatic></transpose>
      </attributes>
      <barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
      <backup><duration>8</duration></backup>
      <note><rest measure="yes"/><duration>8</duration><voice>5</voice><type>whole</type><staff>2</staff></note>
    </measure>
    <measure number="2">
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
      <backup><duration>8</duration></backup>
      <note><rest measure="yes"/><duration>8</duration><voice>5</voice><type>whole</type><staff>2</staff></note>
    </measure>
    <measure number="3">
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
      <backup><duration>8</duration></backup>
      <note><rest measure="yes"/><duration>8</duration><voice>5</voice><type>whole</type><staff>2</staff></note>
      <barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward" times="3"/></barline>
    </measure>
  </part>
</score-partwise>`;

  // Delete middle bar
  const mMid = sfParseMusicXml(makeBasic3BarXml());
  const delMid = sfDeleteMeasure(mMid, 1);
  check('sfDeleteMeasure middle bar ok', delMid.ok === true && delMid.newActiveMeasure === 1);
  check('sfDeleteMeasure middle bar count & renumber',
    mMid.parts[0].measures.length === 2 &&
    mMid.parts[0].measures[0].number === '1' &&
    mMid.parts[0].measures[1].number === '2');

  // Delete bar 0 transfers divisions/key/time/clef/stavesAttr/transposeAttr and fwd repeat
  const mFirst = sfParseMusicXml(makeBasic3BarXml());
  const delFirst = sfDeleteMeasure(mFirst, 0);
  check('sfDeleteMeasure bar 0 ok', delFirst.ok === true && delFirst.newActiveMeasure === 0);
  const newBar0 = mFirst.parts[0].measures[0];
  check('sfDeleteMeasure bar 0 transfers attrs & slot',
    newBar0.hasDivisionsAttr === true &&
    newBar0.hasKeyAttr === true &&
    newBar0.hasTimeAttr === true &&
    newBar0.hasClefAttr === true &&
    newBar0.stavesAttr === 2 &&
    newBar0.transposeAttr && newBar0.transposeAttr.chromatic === -2 &&
    newBar0.entries[0].isAttributesSlot === true);
  check('sfDeleteMeasure bar 0 transfers fwd repeat', newBar0.repeats.fwd === true);
  const xmlAfterDel0 = sfExportMusicXml(mFirst);
  const reparsedDel0 = sfParseMusicXml(xmlAfterDel0);
  check('sfDeleteMeasure bar 0 exported XML re-parses validly',
    reparsedDel0.parts[0].measures.length === 2 &&
    reparsedDel0.parts[0].measures[0].key.fifths === -2 &&
    reparsedDel0.parts[0].measures[0].stavesAttr === 2 &&
    reparsedDel0.parts[0].measures[0].repeats.fwd === true);

  // Delete last bar transfers backward repeat (times=3) to previous bar
  const mLast = sfParseMusicXml(makeBasic3BarXml());
  const delLast = sfDeleteMeasure(mLast, 2);
  check('sfDeleteMeasure last bar ok', delLast.ok === true && delLast.newActiveMeasure === 1);
  const newLast = mLast.parts[0].measures[1];
  check('sfDeleteMeasure last bar preserves backward repeat times=3',
    newLast.repeats.back === 3 &&
    newLast.entries.some(e => e.tag === 'barline' && /times="3"/.test(e.rawXml)));

  // Refuse deleting only measure & invalid index
  const mOne = sfParseMusicXml(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list><score-part id="P1"><part-name>Flute</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <note><rest measure="yes"/><duration>4</duration><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`);
  const delOne = sfDeleteMeasure(mOne, 0);
  check('sfDeleteMeasure refuses 1-bar score', delOne.ok === false && /only measure/i.test(delOne.reason));
  check('sfDeleteMeasure refuses out-of-bounds index', sfDeleteMeasure(mMid, 99).ok === false);

  // Preserve pickup measure number='0'
  const mPickup = sfParseMusicXml(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list>
  <part id="P1">
    <measure number="0" implicit="yes">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
    </measure>
    <measure number="1">
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
    <measure number="2">
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`);
  sfDeleteMeasure(mPickup, 1);
  check('sfDeleteMeasure preserves pickup 0 and renumbers rest',
    mPickup.parts[0].measures[0].number === '0' &&
    mPickup.parts[0].measures[1].number === '1');

  // sfSyncMeasureBarlines preserves <ending> XML and writes times="N"
  const mEnd = sfParseMusicXml(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list><score-part id="P1"><part-name>Flute</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <barline location="left"><ending number="1" type="start"/></barline>
      <note><rest measure="yes"/><duration>4</duration><type>whole</type></note>
      <barline location="right"><ending number="1" type="stop"/></barline>
    </measure>
  </part>
</score-partwise>`);
  mEnd.parts[0].measures[0].repeats.fwd = true;
  mEnd.parts[0].measures[0].repeats.back = 3;
  sfSyncMeasureBarlines(mEnd.parts[0].measures[0]);
  const endBars = mEnd.parts[0].measures[0].entries.filter(e => e.tag === 'barline').map(e => e.rawXml).join('\n');
  check('sfSyncMeasureBarlines preserves ending XML and writes times=3',
    /ending number="1" type="start"/.test(endBars) &&
    /ending number="1" type="stop"/.test(endBars) &&
    /direction="forward"/.test(endBars) &&
    /direction="backward" times="3"/.test(endBars));

  // Logan's exact screenshot: 6/8, 3 parts / 4 staves (Voice 1, Voice 2, Piano)
  // Bar 1: |: quarter (in piano bass) :|  +  Bar 2: |: eighth + dotted quarter :|
  // Bar 3: normal full 6/8 bar
  const loganXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list>
    <score-part id="P1"><part-name>Voice 1</part-name></score-part>
    <score-part id="P2"><part-name>Voice 2</part-name></score-part>
    <score-part id="P3"><part-name>Piano</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>2</divisions><key><fifths>1</fifths></key><time><beats>6</beats><beat-type>8</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>
      <note><rest measure="yes"/><duration>6</duration><voice>1</voice><type>whole</type></note>
      <barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>
    </measure>
    <measure number="2">
      <barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>
      <note><rest measure="yes"/><duration>6</duration><voice>1</voice><type>whole</type></note>
      <barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>
    </measure>
    <measure number="3">
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>6</duration><voice>1</voice><type>half</type><dot/></note>
    </measure>
  </part>
  <part id="P2">
    <measure number="1">
      <attributes><divisions>2</divisions><key><fifths>1</fifths></key><time><beats>6</beats><beat-type>8</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>
      <note><rest measure="yes"/><duration>6</duration><voice>1</voice><type>whole</type></note>
      <barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>
    </measure>
    <measure number="2">
      <barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>
      <note><rest measure="yes"/><duration>6</duration><voice>1</voice><type>whole</type></note>
      <barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>
    </measure>
    <measure number="3">
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>6</duration><voice>1</voice><type>half</type><dot/></note>
    </measure>
  </part>
  <part id="P3">
    <measure number="1">
      <attributes><divisions>2</divisions><key><fifths>1</fifths></key><time><beats>6</beats><beat-type>8</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>
      <barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>
      <note><pitch><step>G</step><octave>2</octave></pitch><duration>2</duration><voice>5</voice><type>quarter</type><staff>2</staff></note>
      <barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>
    </measure>
    <measure number="2">
      <barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>
      <note><pitch><step>D</step><octave>3</octave></pitch><duration>1</duration><voice>5</voice><type>eighth</type><staff>2</staff></note>
      <note><pitch><step>G</step><octave>3</octave></pitch><duration>3</duration><voice>5</voice><type>quarter</type><dot/><staff>2</staff></note>
      <barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>
    </measure>
    <measure number="3">
      <note><pitch><step>B</step><octave>4</octave></pitch><duration>6</duration><voice>1</voice><type>half</type><dot/><staff>1</staff></note>
      <backup><duration>6</duration></backup>
      <note><pitch><step>G</step><octave>2</octave></pitch><duration>6</duration><voice>5</voice><type>half</type><dot/><staff>2</staff></note>
    </measure>
  </part>
</score-partwise>`;

  const mLogan = sfParseMusicXml(loganXml);
  const splits = sfDetectSplitMeasures(mLogan);
  check('sfDetectSplitMeasures detects Logan split 6/8 pair',
    splits.length === 1 &&
    splits[0].firstMeasureIndex === 0 &&
    splits[0].secondMeasureIndex === 1 &&
    splits[0].beats === 6 &&
    splits[0].beatType === 8);

  const preFlags = sfAnalyzeFlags(mLogan);
  const bar2Dur = (preFlags.measures[1].findings || []).find(f => f.rule === 'duration_mismatch');
  check('sfAnalyzeFlags attaches splitMergeWith on duration_mismatch',
    !!bar2Dur && bar2Dur.splitMergeWith === 0 && /Merge with previous bar/i.test(bar2Dur.suggestion || ''));

  const mergeRes = sfMergeMeasures(mLogan, 0);
  check('sfMergeMeasures ok', mergeRes.ok === true && mergeRes.mergedIndex === 0);
  check('sfMergeMeasures collapses bar count & renumbers',
    mLogan.parts[0].measures.length === 2 &&
    mLogan.parts[1].measures.length === 2 &&
    mLogan.parts[2].measures.length === 2 &&
    mLogan.parts[0].measures[0].number === '1' &&
    mLogan.parts[0].measures[1].number === '2');

  const v1Playable = mLogan.parts[0].measures[0].entries.filter(e => e.kind === 'note' || e.kind === 'rest');
  const v2Playable = mLogan.parts[1].measures[0].entries.filter(e => e.kind === 'note' || e.kind === 'rest');
  const pnoTreble = mLogan.parts[2].measures[0].entries.filter(e => (e.kind === 'note' || e.kind === 'rest') && e.staff === 1);
  const pnoBass = mLogan.parts[2].measures[0].entries.filter(e => (e.kind === 'note' || e.kind === 'rest') && e.staff === 2);
  check('sfMergeMeasures collapses empty/rest voices and piano treble to 1 whole rest',
    v1Playable.length === 1 && v1Playable[0].isRest && v1Playable[0].measureRest && v1Playable[0].isWholeMeasureRest &&
    v2Playable.length === 1 && v2Playable[0].isRest && v2Playable[0].measureRest && v2Playable[0].isWholeMeasureRest &&
    pnoTreble.length === 1 && pnoTreble[0].isRest && pnoTreble[0].measureRest && pnoTreble[0].isWholeMeasureRest);
  check('sfMergeMeasures concatenates piano bass quarter + eighth + dotted quarter = 6/8',
    pnoBass.length === 3 &&
    approx(pnoBass[0].onsetQ, 0) && approx(pnoBass[0].durationQ, 1) &&
    approx(pnoBass[1].onsetQ, 1) && approx(pnoBass[1].durationQ, 0.5) &&
    approx(pnoBass[2].onsetQ, 1.5) && approx(pnoBass[2].durationQ, 1.5));

  const pnoBars = mLogan.parts[2].measures[0].entries.filter(e => e.tag === 'barline');
  check('sfMergeMeasures preserves left fwd and right back repeats with no mid-bar barline',
    mLogan.parts[2].measures[0].repeats.fwd === true &&
    mLogan.parts[2].measures[0].repeats.back === 2 &&
    pnoBars.length === 2 &&
    /direction="forward"/.test(pnoBars[0].rawXml) &&
    /direction="backward"/.test(pnoBars[1].rawXml));

  const postFlags = sfAnalyzeFlags(mLogan);
  const postDurFlags = (postFlags.measures[0].findings || []).filter(f => f.rule === 'duration_mismatch');
  check('sfMergeMeasures yields 0 duration flags on merged 6/8 bar', postDurFlags.length === 0);
  check('sfDetectSplitMeasures returns empty after merge', sfDetectSplitMeasures(mLogan).length === 0);

  // SfSaveGate.removeMeasure, mergeMeasure, syncFlags pruning
  const gateShift = new SfSaveGate({
    measures: [
      { measureIndex: 0, measureNumber: '1', flagged: false, confidence: 1, level: 'clean', findings: [] },
      { measureIndex: 1, measureNumber: '2', flagged: true, confidence: 0.5, level: 'high', findings: [{ rule: 'duration_mismatch', message: 'm2' }] },
      { measureIndex: 2, measureNumber: '3', flagged: true, confidence: 0.5, level: 'high', findings: [{ rule: 'teacher_check', message: 'keep me' }] },
      { measureIndex: 3, measureNumber: '4', flagged: false, confidence: 1, level: 'clean', findings: [] }
    ]
  });
  gateShift.removeMeasure(1);
  check('SfSaveGate.removeMeasure deletes index and shifts higher records down',
    gateShift.getMeasureState(1).measureIndex === 1 &&
    gateShift.getMeasureState(1).measureNumber === '2' &&
    gateShift.getMeasureState(1).findings.some(f => f.message === 'keep me') &&
    gateShift.getMeasureState(3) === null);

  gateShift.mergeMeasure(0);
  check('SfSaveGate.mergeMeasure drops firstIndex+1 and shifts higher records down',
    gateShift.getMeasureState(0) !== null &&
    gateShift.getMeasureState(1).measureIndex === 1 &&
    gateShift.getMeasureState(1).measureNumber === '2' &&
    gateShift.getMeasureState(2) === null);

  // Adding a bar moves every later decision along with its bar.
  const flaggedBar = (measureIndex, message) => ({ measureIndex, measureNumber: String(measureIndex + 1), flagged: !!message, confidence: message ? 0.5 : 1, level: message ? 'high' : 'clean', findings: message ? [{ rule: 'duration_mismatch', message }] : [] });
  const gateIns = new SfSaveGate({ measures: [flaggedBar(0, 'one'), flaggedBar(1), flaggedBar(2, 'three'), flaggedBar(3, 'four')] });
  gateIns.confirmMeasure(0);
  gateIns.confirmMeasure(2);
  gateIns.insertMeasure(1);
  gateIns.syncFlags({ measures: [flaggedBar(0, 'one'), flaggedBar(1), flaggedBar(2), flaggedBar(3, 'three'), flaggedBar(4, 'four')] }, 1);
  check('adding a bar keeps confirmed bars confirmed and unchecked bars unchecked',
    [0, 1, 2, 3, 4].map(mi => gateIns.getMeasureState(mi).status).join() === 'confirmed,clean,clean,confirmed,pending' &&
    gateIns.getMeasureState(3).measureNumber === '4', [0, 1, 2, 3, 4].map(mi => gateIns.getMeasureState(mi).status).join());

  // syncFlags prunes stale trailing keys beyond report length
  gateShift.syncFlags({
    measures: [
      { measureIndex: 0, measureNumber: '1', flagged: false, confidence: 1, level: 'clean', findings: [] }
    ]
  }, 0);
  check('SfSaveGate.syncFlags prunes stale trailing indices',
    gateShift.getMeasureState(0) !== null &&
    gateShift.getMeasureState(1) === null);
}

// =========================================================================
// Step 2: Choir playback text, repeat counts (2×..6×), per-pass voice rules
// =========================================================================
{
  check('Step 2 global exported: sfParsePlaybackDirection', typeof sfParsePlaybackDirection === 'function');
  check('Step 2 global exported: sfSetMeasureRepeat', typeof sfSetMeasureRepeat === 'function');
  check('Step 2 global exported: sfSetPartPassRule', typeof sfSetPartPassRule === 'function');
  check('Step 2 global exported: sfGetPartPassRuleAt', typeof sfGetPartPassRuleAt === 'function');
  check('Step 2 global exported: sfUnrollPasses', typeof sfUnrollPasses === 'function');

  // Parser checks
  check('parse "repeat 4 times"', sfParsePlaybackDirection('repeat 4 times')?.repeatTimes === 4);
  check('parse "play 4x"', sfParsePlaybackDirection('play 4x')?.repeatTimes === 4);
  check('parse "sing 3 times"', sfParsePlaybackDirection('sing 3 times')?.repeatTimes === 3);
  check('parse "(4x)"', sfParsePlaybackDirection('(4x)')?.repeatTimes === 4);
  check('parse "5×"', sfParsePlaybackDirection('5×')?.repeatTimes === 5);
  check('parse "2nd time only"', JSON.stringify(sfParsePlaybackDirection('2nd time only')) === JSON.stringify({ passes: [2] }));
  check('parse "1st time only"', JSON.stringify(sfParsePlaybackDirection('1st time only')) === JSON.stringify({ passes: [1] }));
  check('parse "on repeat"', JSON.stringify(sfParsePlaybackDirection('on repeat')) === JSON.stringify({ passes: [2] }));
  check('parse "tacet 1st time"', JSON.stringify(sfParsePlaybackDirection('tacet 1st time')) === JSON.stringify({ fromPass: 2 }));
  check('parse "tacet 1st & 2nd"', JSON.stringify(sfParsePlaybackDirection('tacet 1st & 2nd')) === JSON.stringify({ fromPass: 3 }));
  check('parse "2nd time: all voices"', JSON.stringify(sfParsePlaybackDirection('2nd time: all voices')) === JSON.stringify({ fromPass: 2 }));
  check('parse "all voices 2nd time"', JSON.stringify(sfParsePlaybackDirection('all voices 2nd time')) === JSON.stringify({ fromPass: 2 }));
  check('parse "all voices on 2nd"', JSON.stringify(sfParsePlaybackDirection('all voices on 2nd')) === JSON.stringify({ fromPass: 2 }));
  check('parse "3rd time+"', JSON.stringify(sfParsePlaybackDirection('3rd time+')) === JSON.stringify({ fromPass: 3 }));
  check('parse "play on 2, 4"', JSON.stringify(sfParsePlaybackDirection('play on 2, 4')) === JSON.stringify({ passes: [2, 4] }));
  check('parse "2nd & 4th time"', JSON.stringify(sfParsePlaybackDirection('2nd & 4th time')) === JSON.stringify({ passes: [2, 4] }));
  check('parse "passes 2, 3"', JSON.stringify(sfParsePlaybackDirection('passes 2, 3')) === JSON.stringify({ passes: [2, 3] }));
  check('parse "all voices"', JSON.stringify(sfParsePlaybackDirection('all voices')) === JSON.stringify({ resetPasses: true }));
  check('parse "both times"', JSON.stringify(sfParsePlaybackDirection('both times')) === JSON.stringify({ resetPasses: true }));
  check('parse "every time"', JSON.stringify(sfParsePlaybackDirection('every time')) === JSON.stringify({ resetPasses: true }));
  check('parse "tutti"', JSON.stringify(sfParsePlaybackDirection('tutti')) === JSON.stringify({ resetPasses: true }));
  check('parse non-cue "cresc." -> null', sfParsePlaybackDirection('cresc.') === null);
  check('parse blank -> null', sfParsePlaybackDirection('   ') === null);
  check('parse "1st, 3rd" without time/pass/play -> null', sfParsePlaybackDirection('1st, 3rd') === null);
  check('parse "1st, 3rd time"', JSON.stringify(sfParsePlaybackDirection('1st, 3rd time')) === JSON.stringify({ passes: [1, 3] }));

  // Build a 3-part choir vamp (Voice 1, Voice 2, Piano) with 2 bars
  const vampXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list>
    <score-part id="P1"><part-name>Voice 1</part-name></score-part>
    <score-part id="P2"><part-name>Voice 2</part-name></score-part>
    <score-part id="P3"><part-name>Piano</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <direction placement="above"><direction-type><words>cresc.</words></direction-type></direction>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
    <measure number="2">
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
  </part>
  <part id="P2">
    <measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
    <measure number="2">
      <note><pitch><step>F</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
  </part>
  <part id="P3">
    <measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
    <measure number="2">
      <note><pitch><step>G</step><octave>3</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`;

  const vamp = sfParseMusicXml(vampXml);
  const rRep = sfSetMeasureRepeat(vamp, 0, { fwd: true, back: 4 });
  check('sfSetMeasureRepeat returns ok fwd=true back=4', rRep.ok && rRep.fwd === true && rRep.back === 4);
  check('sfSetMeasureRepeat syncs repeats across all parts',
    vamp.parts.every(p => p.measures[0].repeats.fwd === true && p.measures[0].repeats.back === 4));
  check('sfSetMeasureRepeat adds Play 4× direction on part 0',
    vamp.parts[0].measures[0].entries.some(e => e.tag === 'direction' && sfGetDirectionText(e) === 'Play 4×'));

  const endings = sfParseMusicXml(vampXml);
  endings.parts[0].measures[0].repeats.fwd = true;
  endings.parts[1].measures[0].repeats = { back: 3, ending: [1], endClose: true };
  endings.parts[1].measures[1].repeats = { ending: [3], endClose: true };
  check('a repeat on another part skips the first ending and reaches the third ending',
    JSON.stringify(sfModelToPlaybackScore(endings).perf.map(({ w, pass }) => [w, pass])) === '[[0,1],[1,3]]');

  // Round-trip through MusicXML export -> parse
  const repXml = sfExportMusicXml(vamp);
  const repParsed = sfParseMusicXml(repXml);
  check('repeat 4× round-trips through sfExportMusicXml -> sfParseMusicXml',
    repParsed.parts[0].measures[0].repeats.fwd === true &&
    repParsed.parts[0].measures[0].repeats.back === 4);
  const repSc = sfModelToPlaybackScore(repParsed);
  check('round-tripped repeat 4× unrolls to 4 passes + bar 2 (5 perf bars)',
    repSc.perf.length === 5 &&
    repSc.perf.slice(0, 4).every((p, idx) => p.w === 0 && p.pass === idx + 1) &&
    repSc.perf[4].w === 1 && repSc.perf[4].pass === 1);

  // Per-pass voice rules on a 4× choir vamp: Piano all 4, Voice 1 2nd time+, Voice 2 3rd time+
  sfSetPartPassRule(vamp, 0, 0, { fromPass: 2 });
  sfSetPartPassRule(vamp, 1, 0, { fromPass: 3 });
  check('sfGetPartPassRuleAt returns Voice 1 fromPass=2', sfGetPartPassRuleAt(vamp, 0, 0)?.fromPass === 2);
  check('sfGetPartPassRuleAt returns Voice 2 fromPass=3', sfGetPartPassRuleAt(vamp, 1, 0)?.fromPass === 3);
  check('sfGetPartPassRuleAt returns Piano null', sfGetPartPassRuleAt(vamp, 2, 0) === null);

  // notes-only filtering strips "cresc." but preserves "Play 4×", "2nd time+", "3rd time+"
  const filtRes = sfFilterScoreByMode(vamp, 'notes-only');
  check('sfFilterScoreByMode(notes-only) strips cresc. (1 direction)', filtRes.removedDirections === 1);
  check('sfFilterScoreByMode(notes-only) preserves Play 4× and voice-entry rules',
    vamp.parts[0].measures[0].entries.some(e => e.tag === 'direction' && sfGetDirectionText(e) === 'Play 4×') &&
    sfGetPartPassRuleAt(vamp, 0, 0)?.fromPass === 2 &&
    sfGetPartPassRuleAt(vamp, 1, 0)?.fromPass === 3);

  const vampSc = sfModelToPlaybackScore(vamp);
  const partsByPm = (pm) => vampSc.pevents.filter(ev => ev.pm === pm).map(ev => ev.part).sort().join(',');
  check('4× vamp pass 1: Piano only (part 2)', partsByPm(0) === '2');
  check('4× vamp pass 2: Voice 1 + Piano (parts 0,2)', partsByPm(1) === '0,2');
  check('4× vamp pass 3: Voice 1 + Voice 2 + Piano (parts 0,1,2)', partsByPm(2) === '0,1,2');
  check('4× vamp pass 4: Voice 1 + Voice 2 + Piano (parts 0,1,2)', partsByPm(3) === '0,1,2');
  check('4× vamp bar 2 (outside repeat): all 3 parts play', partsByPm(4) === '0,1,2');

  // Verify web/score-parser.js + web/score.js syntax and parity of extracted playback helpers
  const scoreParserSrc = tryRead('web/score-parser.js');
  const scoreSrc = tryRead('web/score.js');
  check('web/score-parser.js exists', scoreParserSrc !== null);
  check('web/score.js exists', scoreSrc !== null);
  if (scoreParserSrc !== null && scoreSrc !== null) {
    try {
      new Function(scoreParserSrc);
      new Function(scoreSrc);
      check('syntax ok: web/score.js', true);
    } catch (e) {
      check('syntax ok: web/score.js', false, String(e));
    }
    const startIdx = scoreParserSrc.indexOf('function spParsePlaybackCue(text)');
    const endIdx = scoreParserSrc.indexOf('// Count-in click schedule');
    check('score-parser.js contains spParsePlaybackCue..spPerformance block', startIdx > 0 && endIdx > startIdx);
    if (startIdx > 0 && endIdx > startIdx) {
      const fnBody = scoreParserSrc.slice(startIdx, endIdx) +
        '\nreturn { spParsePlaybackCue, spBuildPassRules, spUnrollPasses, spUnroll, spPerformance };';
      const spHelpers = new Function(fnBody)();
      check('score.js spParsePlaybackCue matches "repeat 4 times"', spHelpers.spParsePlaybackCue('repeat 4 times')?.repeatTimes === 4);
      check('score.js spParsePlaybackCue matches "tacet 1st & 2nd"', spHelpers.spParsePlaybackCue('tacet 1st & 2nd')?.fromPass === 3);
      check('score.js spParsePlaybackCue matches "2nd time: all voices"', spHelpers.spParsePlaybackCue('2nd time: all voices')?.fromPass === 2);
      check('score.js spParsePlaybackCue matches "play on 2, 4"', JSON.stringify(spHelpers.spParsePlaybackCue('play on 2, 4')) === JSON.stringify({ passes: [2, 4] }));
      check('score.js spParsePlaybackCue matches "cresc." -> null', spHelpers.spParsePlaybackCue('cresc.') === null);

      const spSc = {
        measures: [
          { start: 0, len: 4, repFwd: true, repBack: 4, ending: null },
          { start: 4, len: 4, repFwd: false, repBack: 0, ending: null }
        ],
        events: [
          { part: 0, midi: 72, q: 0, dur: 4, m: 0 },
          { part: 1, midi: 64, q: 0, dur: 4, m: 0 },
          { part: 2, midi: 60, q: 0, dur: 4, m: 0 },
          { part: 0, midi: 74, q: 4, dur: 4, m: 1 },
          { part: 1, midi: 65, q: 4, dur: 4, m: 1 },
          { part: 2, midi: 55, q: 4, dur: 4, m: 1 }
        ],
        spokenEvents: [
          { part: 0, voice: '1', staff: 1, q: 1, dur: 1, m: 0 },
          { part: 1, voice: '1', staff: 1, q: 2, dur: 1, m: 0 },
          { part: 0, voice: '1', staff: 1, q: 4, dur: 1, m: 1 }
        ],
        beats: [],
        tempos: [{ q: 0, bpm: 100 }]
      };
      spSc.passRules = spHelpers.spBuildPassRules(spSc.measures, [[{ fromPass: 2 }], [{ fromPass: 3 }], []]);
      spHelpers.spPerformance(spSc);
      const spPartsByPm = (pm) => spSc.pevents.filter(ev => ev.pm === pm).map(ev => ev.part).sort().join(',');
      const spSpokenByPm = (pm) => spSc.pspokenEvents.filter(ev => ev.pm === pm).map(ev => `${ev.part}@${ev.q}`).sort().join(',');
      check('score.js parity: perf length == 5 with pass numbers', spSc.perf.length === 5 && spSc.perf[3].pass === 4);
      check('score.js parity: pass 1 -> Piano only', spPartsByPm(0) === '2');
      check('score.js parity: pass 2 -> Voice 1 + Piano', spPartsByPm(1) === '0,2');
      check('score.js parity: pass 3 -> all 3', spPartsByPm(2) === '0,1,2');
      check('score.js parity: pass 4 -> all 3', spPartsByPm(3) === '0,1,2');
      check('score.js parity: bar 2 -> all 3', spPartsByPm(4) === '0,1,2');
      check('score.js parity: spokenEvents unroll passes obeying passRules and shift bar 2 to q=16',
        spSpokenByPm(0) === '' &&
        spSpokenByPm(1) === '0@5' &&
        spSpokenByPm(2) === '0@9,1@10' &&
        spSpokenByPm(3) === '0@13,1@14' &&
        spSpokenByPm(4) === '0@16',
        JSON.stringify(spSc.pspokenEvents));
    }
  }
}

// ---- Step 3B: sfAppendPageToModel & sfSummarizePageForFeed
{
  const makePartXml = (id, name, isGrand, clefSign, clefLine, notesByBar) => {
    const attrHeader = `<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time>${
      isGrand
        ? `<staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef>`
        : `<clef><sign>${clefSign}</sign><line>${clefLine}</line></clef>`
    }</attributes>`;
    const bars = notesByBar.map((barBody, idx) =>
      `<measure number="${idx + 1}">${idx === 0 ? attrHeader : ''}${barBody}</measure>`
    ).join('');
    return `<part id="${id}">${bars}</part>`;
  };
  const wrapScore = (partsList, partsBody) =>
    `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="3.1"><part-list>${
      partsList.map(([id, name]) => `<score-part id="${id}"><part-name>${name}</part-name></score-part>`).join('')
    }</part-list>${partsBody}</score-partwise>`;

  const wNote = (step, oct, staff) =>
    `<note><pitch><step>${step}</step><octave>${oct}</octave></pitch><duration>4</duration><type>whole</type>${staff ? `<voice>${staff === 2 ? 5 : 1}</voice><staff>${staff}</staff>` : '<voice>1</voice>'}</note>`;
  const wGrand = (step1, oct1, step2, oct2) =>
    `${wNote(step1, oct1, 1)}<backup><duration>4</duration></backup>${wNote(step2, oct2, 2)}`;

  // 1) Append Page 2 ([Voice 1, Voice 2, Piano]) onto edited Page 1 ([Voice, Piano])
  const p1Xml = wrapScore(
    [['P1', 'Voice'], ['P2', 'Piano']],
    makePartXml('P1', 'Voice', false, 'G', 2, [wNote('C', 4), wNote('D', 4)]) +
    makePartXml('P2', 'Piano', true, 'G', 2, [wGrand('E', 4, 'C', 3), wGrand('F', 4, 'D', 3)])
  );
  const p2Xml = wrapScore(
    [['P1', 'Voice 1'], ['P2', 'Voice 2'], ['P3', 'Piano']],
    makePartXml('P1', 'Voice 1', false, 'G', 2, [wNote('G', 4), wNote('A', 4)]) +
    makePartXml('P2', 'Voice 2', false, 'G', 2, [wNote('E', 4), wNote('F', 4)]) +
    makePartXml('P3', 'Piano', true, 'G', 2, [wGrand('C', 5, 'G', 3), wGrand('B', 4, 'F', 3)])
  );
  const live1 = sfParseMusicXml(p1Xml);
  const page2 = sfParseMusicXml(p2Xml);
  // Simulate teacher manual edit on Page 1 m.1 (Voice C4 -> D4)
  const vM0Note = live1.parts[0].measures[0].entries.find(e => e.kind === 'note' && !e.isRest);
  sfEditPitchDiatonic(live1, vM0Note.id, 1);
  check('sfAppendPageToModel setup: teacher edit moved m.1 to D4', live1.parts[0].measures[0].entries.find(e => e.kind === 'note').step === 'D');

  const res1 = sfAppendPageToModel(live1, page2);
  check('sfAppendPageToModel inserts 1 new part and appends 2 bars',
    res1.appendedCount === 2 && res1.startMeasureIndex === 2 && res1.addedParts === 1);
  check('sfAppendPageToModel puts Voice 2 before Piano',
    live1.parts.length === 3 &&
    live1.parts[0].name === 'Voice 1' &&
    live1.parts[1].name === 'Voice 2' &&
    live1.parts[2].name === 'Piano');
  check('sfAppendPageToModel preserves teacher Page 1 edit verbatim',
    live1.parts[0].measures[0].entries.find(e => e.kind === 'note' && !e.isRest).step === 'D');
  check('sfAppendPageToModel pads new Voice 2 Page 1 bars with whole rests',
    live1.parts[1].measures[0].entries.some(e => e.isRest && e.measureRest) &&
    live1.parts[1].measures[1].entries.some(e => e.isRest && e.measureRest) &&
    live1.parts[1].measures[2].entries.find(e => e.kind === 'note' && !e.isRest).step === 'E');
  check('sfAppendPageToModel keeps Piano aligned to Piano',
    live1.parts[2].staves === 2 &&
    live1.parts[2].measures[2].entries.find(e => e.kind === 'note' && e.staff === 1).step === 'C' &&
    live1.parts[2].measures[2].entries.find(e => e.kind === 'note' && e.staff === 2).step === 'G');
  check('sfAppendPageToModel renumbers measures sequentially 1..4',
    live1.parts.every(p => p.measures.map(m => m.number).join(',') === '1,2,3,4'));
  check('sfAppendPageToModel round-trips exported MusicXML with 3 parts',
    sfParseMusicXml(sfExportMusicXml(live1)).parts.length === 3);

  // 2) Clef-first matching: Page 1 [G, F, Piano] + Page 2 [G, G, F, Piano]
  const c1Xml = wrapScore(
    [['P1', 'Soprano'], ['P2', 'Bass'], ['P3', 'Piano']],
    makePartXml('P1', 'Soprano', false, 'G', 2, [wNote('C', 5)]) +
    makePartXml('P2', 'Bass', false, 'F', 4, [wNote('C', 3)]) +
    makePartXml('P3', 'Piano', true, 'G', 2, [wGrand('G', 4, 'G', 2)])
  );
  const c2Xml = wrapScore(
    [['P1', 'Voice 1'], ['P2', 'Voice 2'], ['P3', 'Voice 3'], ['P4', 'Piano']],
    makePartXml('P1', 'Voice 1', false, 'G', 2, [wNote('D', 5)]) +
    makePartXml('P2', 'Voice 2', false, 'G', 2, [wNote('A', 4)]) +
    makePartXml('P3', 'Voice 3', false, 'F', 4, [wNote('D', 3)]) +
    makePartXml('P4', 'Piano', true, 'G', 2, [wGrand('A', 4, 'F', 2)])
  );
  const liveClef = sfParseMusicXml(c1Xml);
  const pageClef2 = sfParseMusicXml(c2Xml);
  const resClef = sfAppendPageToModel(liveClef, pageClef2);
  const bassSlot = liveClef.parts.find(p => p.name === 'Bass');
  check('sfAppendPageToModel clef-first keeps Bass F aligned to F slot',
    resClef.addedParts === 1 &&
    bassSlot &&
    bassSlot.measures[1].entries.find(e => e.kind === 'note' && !e.isRest).step === 'D' &&
    bassSlot.measures[1].entries.find(e => e.kind === 'note' && !e.isRest).octave === 3);

  // 3) Piano-only interlude page pads both vocal parts with whole rests
  const interludeXml = wrapScore(
    [['P1', 'Piano']],
    makePartXml('P1', 'Piano', true, 'G', 2, [wGrand('E', 4, 'C', 3), wGrand('F', 4, 'B', 2)])
  );
  const resInt = sfAppendPageToModel(live1, sfParseMusicXml(interludeXml));
  check('sfAppendPageToModel interlude appends 2 bars and pads vocal parts with rests',
    resInt.appendedCount === 2 &&
    resInt.addedParts === 0 &&
    live1.parts[0].measures.length === 6 &&
    live1.parts[0].measures[4].entries.some(e => e.isRest && e.measureRest) &&
    live1.parts[1].measures[5].entries.some(e => e.isRest && e.measureRest) &&
    live1.parts[2].measures[4].entries.find(e => e.kind === 'note' && e.staff === 1).step === 'E');

  // 4) sfSummarizePageForFeed summary, auto-fix notes, and split/meter unsure items
  const splitXml = wrapScore(
    [['P1', 'Voice']],
    `<part id="P1">
      <measure number="1">
        <attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><type>half</type><voice>1</voice></note>
      </measure>
      <measure number="2">
        <note><pitch><step>D</step><octave>4</octave></pitch><duration>2</duration><type>half</type><voice>1</voice></note>
      </measure>
      <measure number="3">
        <note><pitch><step>E</step><octave>4</octave></pitch><duration>3</duration><type>half</type><dot/><voice>1</voice></note>
      </measure>
    </part>`
  );
  const splitModel = sfParseMusicXml(splitXml);
  splitModel.autoRepairs = [{ kind: 'tuplet', measureIndex: 0, measureNumber: '1' }];
  const splitFlags = sfAnalyzeFlags(splitModel, { instrument: 'auto' });
  const feed = sfSummarizePageForFeed(splitModel, splitFlags, { page: 2, parts: ['Voice'], measureCount: 3 });
  check('sfSummarizePageForFeed formats concise summaryText',
    feed.page === 2 &&
    feed.barCount === 3 &&
    feed.summaryText === 'Page 2 read: 1 part (Voice) · 3 bars');
  check('sfSummarizePageForFeed includes plain-English autoFixNotes',
    feed.autoFixNotes.length === 1 &&
    /Page 2, bar 1: Auto-fixed tuplets/.test(feed.autoFixNotes[0]));
  check('sfSummarizePageForFeed surfaces split-bar unsure item',
    feed.unsureItems.some(u => u.rule === 'split_measure' && u.localMeasureIndex === 0 && /split in two/.test(u.label)));

  const meterXml = wrapScore(
    [['P1', 'Voice']],
    `<part id="P1">
      <measure number="1">
        <attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type><voice>1</voice></note>
      </measure>
      <measure number="2">
        <note><pitch><step>D</step><octave>4</octave></pitch><duration>3</duration><type>half</type><dot/><voice>1</voice></note>
      </measure>
    </part>`
  );
  const meterModel = sfParseMusicXml(meterXml);
  // Restore meter to 4/4 on bar 2 if auto-inferred so sfSuggestTimeSigChanges fires cleanly
  if (meterModel.parts[0].measures[1].time.beats !== 4) {
    sfRemoveMeasureTimeSig(meterModel, 1);
  }
  const meterFlags = sfAnalyzeFlags(meterModel, { instrument: 'auto' });
  const meterFeed = sfSummarizePageForFeed(meterModel, meterFlags, { page: 3 });
  check('sfSummarizePageForFeed surfaces meter_change unsure item',
    meterFeed.unsureItems.some(u => u.rule === 'time_sig_change' && /adds up to 3\/4 instead of 4\/4/.test(u.label)));
}

// Regression tests: attribute transfer on merge, implicit pickup split skip, repeat/pass cue interaction
{
  const wrapXml = (partName, body) =>
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<score-partwise version="4.0">` +
    `<part-list><score-part id="P1"><part-name>${partName}</part-name></score-part></part-list>` +
    `<part id="P1">${body}</part></score-partwise>`;

  // 1. sfMergeMeasures transfers mB's mid-score divisions and key change onto mB+1
  const attrMergeXml = wrapXml('Voice', `
      <measure number="1">
        <attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>8</duration><type>half</type><voice>1</voice></note>
      </measure>
      <measure number="2">
        <attributes><divisions>2</divisions><key><fifths>2</fifths></key></attributes>
        <note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><type>half</type><voice>1</voice></note>
      </measure>
      <measure number="3">
        <note><pitch><step>E</step><octave>4</octave></pitch><duration>8</duration><type>whole</type><voice>1</voice></note>
      </measure>`);
  const attrModel = sfParseMusicXml(attrMergeXml);
  const attrRes = sfMergeMeasures(attrModel, 0);
  const nextM = attrModel.parts[0].measures[1];
  check('sfMergeMeasures transfers mB divisions & key change to mB+1',
    attrRes.ok &&
    nextM.hasDivisionsAttr === true &&
    nextM.divisions === 2 &&
    nextM.hasKeyAttr === true &&
    nextM.key.fifths === 2);

  // 2. sfDetectSplitMeasures skips implicit: true pickup bar 0
  const pickupXml = wrapXml('Voice', `
      <measure number="0" implicit="yes">
        <attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type><voice>1</voice></note>
      </measure>
      <measure number="1">
        <note><pitch><step>D</step><octave>4</octave></pitch><duration>3</duration><type>half</type><dot/><voice>1</voice></note>
      </measure>`);
  const pickupModel = sfParseMusicXml(pickupXml);
  const pickupSplits = sfDetectSplitMeasures(pickupModel);
  check('sfDetectSplitMeasures skips implicit pickup bar 0',
    pickupModel.parts[0].measures[0].implicit === true &&
    pickupSplits.length === 0);

  // 3. sfSetMeasureRepeat(model, mi, { back: 2 }) strips conflicting "Repeat 4 times" direction
  const repConflictXml = wrapXml('Soprano', `
      <measure number="1">
        <attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
        <direction placement="above"><direction-type><words>Repeat 4 times</words></direction-type></direction>
        <barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type><voice>1</voice></note>
        <barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>
      </measure>`);
  const repConflictModel = sfParseMusicXml(repConflictXml);
  sfSetMeasureRepeat(repConflictModel, 0, { back: 2 });
  const repConflictDirs = repConflictModel.parts[0].measures[0].entries
    .filter(e => e.kind === 'other' && e.tag === 'direction')
    .map(e => sfGetDirectionText(e));
  const repConflictPlay = sfModelToPlaybackScore(repConflictModel);
  check('sfSetMeasureRepeat back=2 strips "Repeat 4 times" direction',
    repConflictDirs.every(t => !sfParsePlaybackDirection(t)?.repeatTimes) &&
    repConflictPlay.measures[0].repBack === 2);

  // 4. sfSetPartPassRule preserves repeatTimes on a combined direction "Repeat 4x, 2nd time only"
  const comboXml = wrapXml('Soprano', `
      <measure number="1">
        <attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
        <direction placement="above"><direction-type><words>Repeat 4x, 2nd time only</words></direction-type></direction>
        <barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type><voice>1</voice></note>
        <barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>
      </measure>`);
  const comboModel = sfParseMusicXml(comboXml);
  sfSetPartPassRule(comboModel, 0, 0, { passes: [3] });
  const comboDirs = comboModel.parts[0].measures[0].entries
    .filter(e => e.kind === 'other' && e.tag === 'direction')
    .map(e => sfGetDirectionText(e));
  const comboCues = comboDirs.map(t => sfParsePlaybackDirection(t)).filter(Boolean);
  check('sfSetPartPassRule preserves repeatTimes from combined direction',
    comboCues.some(c => c.repeatTimes === 4) &&
    comboCues.some(c => Array.isArray(c.passes) && c.passes.length === 1 && c.passes[0] === 3));
}

// =========================================================================
// Step 2: Tuplet numerals, manual duplet/triplet toggle, multi-measure spoken range
// =========================================================================
{
  const wrapMultiXml = (partsDef, partsBody) =>
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<score-partwise version="4.0">` +
    `<part-list>${partsDef.map(p => `<score-part id="${p.id}"><part-name>${p.name}</part-name></score-part>`).join('')}</part-list>` +
    `${partsBody}</score-partwise>`;

  // 1a. sfSetEntryTupletNotation markup & empty <notations> cleanup
  const dummyEntry = { extraXml: '<notations><tuplet type="start"/></notations>' };
  sfSetEntryTupletNotation(dummyEntry, 'start');
  check('sfSetEntryTupletNotation emits start with show-number="actual"',
    dummyEntry.extraXml === '<notations><tuplet number="1" type="start" show-number="actual"/></notations>');
  sfSetEntryTupletNotation(dummyEntry, 'stop');
  check('sfSetEntryTupletNotation emits stop with number="1"',
    dummyEntry.extraXml === '<notations><tuplet number="1" type="stop"/></notations>');
  sfSetEntryTupletNotation(dummyEntry, null);
  check('sfSetEntryTupletNotation clears empty <notations></notations>',
    dummyEntry.extraXml === '');

  // 1b. sfEnsureTupletNotations repairs 6/8 bar with four 2:3 duplets lacking <tuplet> tags (+ chords)
  const dupXml = wrapMultiXml([{ id: 'P1', name: 'Voice' }], `
    <part id="P1">
      <measure number="1">
        <attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>6</beats><beat-type>8</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
        <note><pitch><step>C</step><octave>5</octave></pitch><duration>3</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>2</actual-notes><normal-notes>3</normal-notes></time-modification><beam number="1">begin</beam></note>
        <note><chord/><pitch><step>E</step><octave>5</octave></pitch><duration>3</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>2</actual-notes><normal-notes>3</normal-notes></time-modification></note>
        <note><pitch><step>D</step><octave>5</octave></pitch><duration>3</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>2</actual-notes><normal-notes>3</normal-notes></time-modification><beam number="1">end</beam></note>
        <note><pitch><step>E</step><octave>5</octave></pitch><duration>3</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>2</actual-notes><normal-notes>3</normal-notes></time-modification><beam number="1">begin</beam></note>
        <note><pitch><step>F</step><octave>5</octave></pitch><duration>3</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>2</actual-notes><normal-notes>3</normal-notes></time-modification><beam number="1">end</beam></note>
      </measure>
    </part>`);
  const dupModel = sfParseMusicXml(dupXml);
  const dupEntries = dupModel.parts[0].measures[0].entries.filter(e => e.kind === 'note');
  check('sfEnsureTupletNotations adds <tuplet number="1" type="start" show-number="actual"/> on pair anchors only',
    /<tuplet number="1" type="start" show-number="actual"\/>/.test(dupEntries[0].extraXml) &&
    !/<tuplet\b/.test(dupEntries[1].extraXml) &&
    /<tuplet number="1" type="stop"\/>/.test(dupEntries[2].extraXml) &&
    /<tuplet number="1" type="start" show-number="actual"\/>/.test(dupEntries[3].extraXml) &&
    /<tuplet number="1" type="stop"\/>/.test(dupEntries[4].extraXml));

  // 1c. Static check: scan-ui.js and score.js disable consecutive tuplet suppression
  const scanUiSrc = readScanUiSources();
  const scoreJsSrc = tryRead('web/score.js') || '';
  check('web/scan-ui.js sets TupletNumberLimitConsecutiveRepetitions = false on both OSMDs',
    (scanUiSrc.match(/TupletNumberLimitConsecutiveRepetitions\s*=\s*false/g) || []).length >= 2);
  check('web/score.js sets TupletNumberLimitConsecutiveRepetitions = false',
    /TupletNumberLimitConsecutiveRepetitions\s*=\s*false/.test(scoreJsSrc));

  // 2a. Manual sfSetTupletGroup: Logan's 12:33:32 6/8 screenshot shape (2 beamed eighth chords + dotted quarter chord = 2.5q)
  const hemiolaXml = wrapMultiXml([{ id: 'P1', name: 'Piano' }], `
    <part id="P1">
      <measure number="1">
        <attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>6</beats><beat-type>8</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><beam number="1">begin</beam></note>
        <note><chord/><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type></note>
        <note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><beam number="1">end</beam></note>
        <note><chord/><pitch><step>F</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type></note>
        <note><pitch><step>G</step><octave>4</octave></pitch><duration>3</duration><voice>1</voice><type>quarter</type><dot/></note>
        <note><chord/><pitch><step>B</step><octave>4</octave></pitch><duration>3</duration><voice>1</voice><type>quarter</type><dot/></note>
      </measure>
    </part>`);
  const hemModel = sfParseMusicXml(hemiolaXml);
  const hemNotes = hemModel.parts[0].measures[0].entries.filter(e => e.kind === 'note');
  check('selected tuplet cannot change notes outside the selection',
    !sfSetTupletGroup(hemModel, hemNotes[0].id, 'duplet', new Set([hemNotes[0].id])).changed);
  // Select second chord tone (hemNotes[3])
  const hemSelection = new Set(hemNotes.slice(0, 4).map(e => e.id));
  const hemRes = sfSetTupletGroup(hemModel, hemNotes[3].id, 'duplet', hemSelection);
  check('tuplet reports every affected note so range editing can skip the group',
    hemRes.groupIds?.length === 4 && hemRes.groupIds.every(id => hemSelection.has(id)));
  const hemAnchors = hemModel.parts[0].measures[0].entries.filter(e => e.kind === 'note' && !e.isChord);
  const hemSumQ = hemAnchors.reduce((acc, n) => acc + n.durationQ, 0);
  const hemFlags = sfAnalyzeFlags(hemModel, { instrument: 'auto' });
  const hemDurFlags = (hemFlags.measures || []).reduce((acc, m) =>
    acc + (m.findings || []).filter(f => f && f.rule === 'duration_mismatch').length, 0);
  check('sfSetTupletGroup duplet converts beamed chords to 2:3 (3.0q, 0 duration flags, anchor-only tags)',
    hemRes.ok && hemRes.changed &&
    approx(hemNotes[0].durationQ, 0.75) && approx(hemNotes[1].durationQ, 0.75) &&
    approx(hemNotes[2].durationQ, 0.75) && approx(hemNotes[3].durationQ, 0.75) &&
    approx(hemSumQ, 3.0) && hemDurFlags === 0 &&
    /<tuplet number="1" type="start" show-number="actual"\/>/.test(hemNotes[0].extraXml) &&
    !/<tuplet\b/.test(hemNotes[1].extraXml) &&
    /<tuplet number="1" type="stop"\/>/.test(hemNotes[2].extraXml) &&
    !/<tuplet\b/.test(hemNotes[3].extraXml));

  const hemUndoRes = sfSetTupletGroup(hemModel, hemNotes[0].id, 'none');
  check('sfSetTupletGroup none restores plain 0.5q eighths and strips <tuplet>',
    hemUndoRes.ok && hemUndoRes.changed &&
    approx(hemNotes[0].durationQ, 0.5) && approx(hemNotes[2].durationQ, 0.5) &&
    !hemNotes[0].timeModification && !hemNotes[3].timeModification &&
    !/<tuplet\b/.test(hemNotes[0].extraXml) && !/<tuplet\b/.test(hemNotes[2].extraXml));

  // 2b. Triplet toggle in 2/4: three beamed eighths (1.5q) -> 3:2 (1.0q)
  const tripXml = wrapMultiXml([{ id: 'P1', name: 'Voice' }], `
    <part id="P1">
      <measure number="1">
        <attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>2</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><beam number="1">begin</beam></note>
        <note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><beam number="1">continue</beam></note>
        <note><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><beam number="1">end</beam></note>
      </measure>
    </part>`);
  const tripModel = sfParseMusicXml(tripXml);
  const tripNotes = tripModel.parts[0].measures[0].entries.filter(e => e.kind === 'note');
  const tripRes = sfSetTupletGroup(tripModel, tripNotes[1].id, 'triplet');
  const tripSumQ = tripNotes.reduce((acc, n) => acc + n.durationQ, 0);
  check('sfSetTupletGroup triplet converts 3 beamed eighths to 3:2 (1.0q total)',
    tripRes.ok && tripRes.changed &&
    approx(tripNotes[0].durationQ, 1 / 3, 1e-4) &&
    approx(tripSumQ, 1.0, 1e-4) &&
    tripNotes.every(n => n.timeModification && n.timeModification.actualNotes === 3 && n.timeModification.normalNotes === 2) &&
    /<tuplet number="1" type="start" show-number="actual"\/>/.test(tripNotes[0].extraXml) &&
    /<tuplet number="1" type="stop"\/>/.test(tripNotes[2].extraXml));

  // 2c. Single isolated note returns { ok: false, changed: false }
  const isoXml = wrapMultiXml([{ id: 'P1', name: 'Voice' }], `
    <part id="P1">
      <measure number="1">
        <attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type></note>
        <note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>half</type></note>
        <note><pitch><step>E</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type></note>
      </measure>
    </part>`);
  const isoModel = sfParseMusicXml(isoXml);
  const isoNotes = isoModel.parts[0].measures[0].entries.filter(e => e.kind === 'note');
  const isoRes = sfSetTupletGroup(isoModel, isoNotes[1].id, 'duplet');
  check('sfSetTupletGroup rejects isolated note without corrupting bar',
    !isoRes.ok && !isoRes.changed && approx(isoNotes[1].durationQ, 2.0) && !isoNotes[1].timeModification);

  // 2d. Bogus 2-note triplet (3:2 with <tuplet> start/stop) converted to duplet
  const bogusXml = wrapMultiXml([{ id: 'P1', name: 'Voice' }], `
    <part id="P1">
      <measure number="1">
        <attributes><divisions>6</divisions><key><fifths>0</fifths></key><time><beats>6</beats><beat-type>8</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><notations><tuplet number="1" type="start"/></notations></note>
        <note><pitch><step>D</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><notations><tuplet number="1" type="stop"/></notations></note>
        <note><pitch><step>E</step><octave>4</octave></pitch><duration>9</duration><voice>1</voice><type>quarter</type><dot/></note>
      </measure>
    </part>`);
  const bogusModel = sfParseMusicXml(bogusXml);
  const bogusNotes = bogusModel.parts[0].measures[0].entries.filter(e => e.kind === 'note');
  const bogusRes = sfSetTupletGroup(bogusModel, bogusNotes[0].id, 'duplet');
  check('sfSetTupletGroup converts bogus 2-note 3:2 triplet to 2:3 duplet',
    bogusRes.ok && bogusRes.changed &&
    approx(bogusNotes[0].durationQ, 0.75) && approx(bogusNotes[1].durationQ, 0.75) &&
    bogusNotes[0].timeModification.actualNotes === 2 && bogusNotes[0].timeModification.normalNotes === 3 &&
    /<tuplet number="1" type="start" show-number="actual"\/>/.test(bogusNotes[0].extraXml) &&
    /<tuplet number="1" type="stop"\/>/.test(bogusNotes[1].extraXml));

  // 3. Multi-measure sfSetSpokenRange (3-part score over 6 bars, incl. grand-staff Piano)
  const make6Bars = (isGrand) => {
    const out = [];
    for (let mi = 0; mi < 6; mi++) {
      const attrs = mi === 0
        ? `<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time>${isGrand ? '<staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef>' : '<clef><sign>G</sign><line>2</line></clef>'}</attributes>`
        : '';
      const body = isGrand
        ? `<note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type><staff>1</staff></note><backup><duration>4</duration></backup><note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration><voice>2</voice><type>whole</type><staff>2</staff></note>`
        : `<note><pitch><step>F</step><alter>1</alter><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type><accidental>sharp</accidental><tie type="start"/><notations><tied type="start"/></notations></note><note><chord/><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type></note>`;
      out.push(`<measure number="${mi + 1}">${attrs}${body}</measure>`);
    }
    return out.join('');
  };
  const spkXml = wrapMultiXml(
    [{ id: 'P1', name: 'Voice 1' }, { id: 'P2', name: 'Voice 2' }, { id: 'P3', name: 'Piano' }],
    `<part id="P1">${make6Bars(false)}</part><part id="P2">${make6Bars(false)}</part><part id="P3">${make6Bars(true)}</part>`
  );
  const spkModel = sfParseMusicXml(spkXml);
  const spkRes = sfSetSpokenRange(spkModel, [{ partIndex: 0, staff: 1 }, { partIndex: 1, staff: 1 }], 0, 4, true);
  const v1m1 = spkModel.parts[0].measures[0].entries.filter(e => e.kind === 'note');
  const v1m6 = spkModel.parts[0].measures[5].entries.filter(e => e.kind === 'note');
  const v2m5 = spkModel.parts[1].measures[4].entries.filter(e => e.kind === 'note');
  const pnoM1 = spkModel.parts[2].measures[0].entries.filter(e => e.kind === 'note');
  check('sfSetSpokenRange marks Voice 1 & 2 bars 1–5 (incl. chord tones), strips ties/accidentals, skips bar 6 & Piano',
    spkRes.ok && spkRes.changed && spkRes.spoken === true && spkRes.count === 20 &&
    v1m1.every(n => n.spoken && n.notehead === 'x') &&
    v1m1[0].ties.length === 0 && !v1m1[0].accidental && v1m1[0].alter === 0 &&
    v2m5.every(n => n.spoken && n.notehead === 'x') &&
    v1m6.every(n => !n.spoken) &&
    pnoM1.every(n => !n.spoken));

  // Auto-toggle back to sung
  const spkRes2 = sfSetSpokenRange(spkModel, [{ partIndex: 0, staff: 1 }, { partIndex: 1, staff: 1 }], 0, 4);
  check('sfSetSpokenRange auto-toggles all spoken notes back to sung',
    spkRes2.ok && spkRes2.changed && spkRes2.spoken === false && spkRes2.count === 20 &&
    v1m1.every(n => !n.spoken && n.notehead === null));

  // Grand-staff target only touches staff 1
  const pnoRes = sfSetSpokenRange(spkModel, [{ partIndex: 2, staff: 1 }], 0, 0, true);
  const pnoS1 = pnoM1.filter(n => n.staff === 1);
  const pnoS2 = pnoM1.filter(n => n.staff === 2);
  check('sfSetSpokenRange grand-staff target touches only staff 1',
    pnoRes.ok && pnoRes.changed && pnoRes.count === 1 &&
    pnoS1.every(n => n.spoken) && pnoS2.every(n => !n.spoken));
}

// ---------- Whole-measure rest normalization & meter-change resizing
{
  const wrapMrXml = (body) => `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list><score-part id="P1"><part-name>Voice 1</part-name></score-part></part-list>
  <part id="P1">${body}</part>
</score-partwise>`;
  const mrXml = wrapMrXml(`
      <measure number="1">
        <attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>2</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
        <note><rest/><duration>12</duration><voice>1</voice><type>half</type><dot/><staff>1</staff></note>
      </measure>
      <measure number="2">
        <note><rest/><duration>4</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
      </measure>`);
  const mrModel = sfParseMusicXml(mrXml);
  const mrM1Rest = mrModel.parts[0].measures[0].entries.find(e => e.kind === 'rest');
  const mrM2Rest = mrModel.parts[0].measures[1].entries.find(e => e.kind === 'rest');
  const mrFlags = sfAnalyzeFlags(mrModel);
  const m1DurFlags = mrFlags.measures[0].findings.filter(f => f.rule === 'duration_mismatch');
  const m2DurFlags = mrFlags.measures[1].findings.filter(f => f.rule === 'duration_mismatch');
  check('sfAutoFixOverfullMeasureRests normalizes lone 3.0q rest in 2/4 and logs autoRepairs',
    mrModel.autoFixedMeasureRests === 1 &&
    mrM1Rest.measureRest === true &&
    mrM1Rest.type === 'whole' &&
    mrM1Rest.dots === 0 &&
    approx(mrM1Rest.durationQ, 2.0) &&
    m1DurFlags.length === 0 &&
    Array.isArray(mrModel.autoRepairs) &&
    mrModel.autoRepairs.some(r => r.kind === 'measure_rest' && String(r.measureNumber) === '1'));
  check('sfAutoFixOverfullMeasureRests leaves short lone 1.0q rest in 2/4 untouched and flagged',
    mrM2Rest.measureRest === false &&
    mrM2Rest.type === 'quarter' &&
    approx(mrM2Rest.durationQ, 1.0) &&
    m2DurFlags.length > 0);

  const mrMeterXml = wrapMrXml(`
      <measure number="1">
        <attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
        <note><rest/><duration>12</duration><voice>1</voice><type>half</type><dot/><staff>1</staff></note>
      </measure>
      <measure number="2">
        <note><rest measure="yes"/><duration>12</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
      </measure>`);
  const mrMeterModel = sfParseMusicXml(mrMeterXml);
  sfSetMeasureTimeSig(mrMeterModel, 0, 2, 4);
  const mmR1 = mrMeterModel.parts[0].measures[0].entries.find(e => e.kind === 'rest');
  const mmR2 = mrMeterModel.parts[0].measures[1].entries.find(e => e.kind === 'rest');
  const mmFlags = sfAnalyzeFlags(mrMeterModel);
  check('sfSetMeasureTimeSig resizes lone 3.0q rest and <rest measure="yes"/> from 3/4 to 2/4',
    mmR1.measureRest === true && approx(mmR1.durationQ, 2.0) && mmR1.dots === 0 &&
    mmR2.measureRest === true && approx(mmR2.durationQ, 2.0) && mmR2.dots === 0 &&
    mmFlags.measures.every(m => !m.findings.some(f => f.rule === 'duration_mismatch')));

  // Whole-bar rest misread as a half / dotted half: filled only when another
  // staff proves the bar's length; a lone quarter rest still stays flagged.
  const wbXml = (restA, restB, layerRest) => `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list><score-part id="P1"><part-name>Voice 1</part-name></score-part><score-part id="P2"><part-name>Voice 2</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1"><attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note></measure>
    <measure number="2">${restA}</measure>
  </part>
  <part id="P2">
    <measure number="1"><attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note></measure>
    <measure number="2"><note><pitch><step>E</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>${layerRest || ''}</measure>
  </part>
</score-partwise>`;
  const halfRest = '<note><rest/><duration>8</duration><voice>1</voice><type>half</type></note>';
  const dotHalfRest = '<note><rest/><duration>12</duration><voice>1</voice><type>half</type><dot/></note>';
  const qRest = '<note><rest/><duration>4</duration><voice>1</voice><type>quarter</type></note>';
  const strayRest = '<backup><duration>16</duration></backup><note><rest/><duration>8</duration><voice>2</voice><type>half</type></note>';
  const restOf = (mdl, pi) => mdl.parts[pi].measures[1].entries.filter(e => e.kind === 'rest');
  const wbHalf = sfParseMusicXml(wbXml(halfRest));
  const wbDot = sfParseMusicXml(wbXml(dotHalfRest));
  const wbQ = sfParseMusicXml(wbXml(qRest));
  check('Lone half rest beside a full staff becomes a whole-bar rest',
    restOf(wbHalf, 0)[0].measureRest === true && approx(restOf(wbHalf, 0)[0].durationQ, 4) &&
    !sfAnalyzeFlags(wbHalf).measures[1].findings.some(f => f.rule === 'duration_mismatch'));
  check('Lone dotted-half rest beside a full staff becomes a whole-bar rest',
    restOf(wbDot, 0)[0].measureRest === true && approx(restOf(wbDot, 0)[0].durationQ, 4) && restOf(wbDot, 0)[0].dots === 0);
  check('Lone quarter rest is left alone and flagged (notes were more likely missed)',
    restOf(wbQ, 0)[0].measureRest === false && approx(restOf(wbQ, 0)[0].durationQ, 1) &&
    sfAnalyzeFlags(wbQ).measures[1].findings.some(f => f.rule === 'duration_mismatch'));

  const wbStray = sfParseMusicXml(wbXml(halfRest, null, strayRest));
  const strayM = wbStray.parts[1].measures[1];
  check('Stray rest alone in a second layer beside full notes is removed with its backup',
    restOf(wbStray, 1).length === 0 && !strayM.entries.some(e => e.kind === 'backup') &&
    wbStray.autoRepairs.some(r => r.kind === 'stray_layer_rest' && String(r.measureNumber) === '2'));
}

{
  const score = sfParseMusicXml(tryRead('web/demo/ode-to-joy.musicxml'));
  const first = score.parts[0].measures[0].entries.find(e => e.kind === 'note' && !e.isRest);
  sfSetMeasureTempo(score, 0, 84);
  sfSetMeasureTempo(score, 2, 126);
  const playbackBefore = sfModelToPlaybackScore(score);
  sfSetNoteLyric(score, first.id, 'Kept', { verse: 1 });
  const original = sfExportMusicXml(score);
  const matched = original.replace('</note>', '<lyric number="1"><text>Replace</text></lyric><lyric number="2"><syllabic>begin</syllabic><text>Found</text></lyric></note>');
  const invalid = matched.replace(/<duration>\d+<\/duration>/, '<duration>999</duration>');
  const suggestions = sfCollectMatchedLyrics(score, original, matched);
  check('suggestions preserve verse and hyphenation without editing the score',
    suggestions?.length === 1 && suggestions[0].entry.id === first.id &&
    suggestions[0].lyric.number === '2' && suggestions[0].lyric.syllabic === 'begin' &&
    sfGetNoteLyric(first, 1) === 'Kept' && sfGetNoteLyric(first, 2) === '');
  if (suggestions?.length === 1) {
    const anchor = sfLyricSuggestionAnchor(suggestions[0]);
    const draft = sfCloneModel(score);
    sfSetNoteLyric(draft, first.id, 'Typed', { verse: 1 });
    const note = sfFindEntry(draft, first.id);
    check('suggestion anchor survives text edits but rejects a moved note',
      sfLyricSuggestionAnchor(note) === anchor &&
      sfLyricSuggestionAnchor({ ...note, entry: { ...note.entry, onsetQ: note.entry.onsetQ + 1 } }) !== anchor);
  }
  check('lyric pass rejects changed note data atomically',
    sfCollectMatchedLyrics(score, original, invalid) === null &&
    sfMergeMatchedLyrics(score, original, invalid) === null && sfGetNoteLyric(first, 2) === '');
  check('lyric pass adds another verse and preserves the existing verse',
    sfMergeMatchedLyrics(score, original, matched) === 1 &&
    sfGetNoteLyric(first, 1) === 'Kept' && sfGetNoteLyric(first, 2) === 'Found-');
  const playbackAfter = sfModelToPlaybackScore(score);
  check('filling lyrics preserves the tempo map and performed note timing',
    JSON.stringify(playbackAfter.ptempos) === JSON.stringify(playbackBefore.ptempos) &&
    JSON.stringify(playbackAfter.pevents) === JSON.stringify(playbackBefore.pevents));
  check('identical lyric pass does not duplicate syllables', sfMergeMatchedLyrics(score, original, matched) === 0);
}

// =========================================================================
// Bar Insertion & Repeats / Endings / Roadmap Model APIs
// =========================================================================
{
  // 1. sfInsertMeasure (multi-part, including 2-staff grand staff, and 3/4 meter)
  const insXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <work><work-title>Insert Test</work-title></work>
  <part-list>
    <score-part id="P1"><part-name>Soprano</part-name></score-part>
    <score-part id="P2"><part-name>Piano</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><key><fifths>1</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>12</duration><voice>1</voice><type>half</type><dot/></note>
    </measure>
    <measure number="2">
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>12</duration><voice>1</voice><type>half</type><dot/></note>
    </measure>
  </part>
  <part id="P2">
    <measure number="1">
      <attributes><divisions>4</divisions><key><fifths>1</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>12</duration><voice>1</voice><type>half</type><dot/><staff>1</staff></note>
      <backup><duration>12</duration></backup>
      <note><pitch><step>G</step><octave>3</octave></pitch><duration>12</duration><voice>5</voice><type>half</type><dot/><staff>2</staff></note>
    </measure>
    <measure number="2">
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>12</duration><voice>1</voice><type>half</type><dot/><staff>1</staff></note>
      <backup><duration>12</duration></backup>
      <note><pitch><step>D</step><octave>3</octave></pitch><duration>12</duration><voice>5</voice><type>half</type><dot/><staff>2</staff></note>
    </measure>
  </part>
</score-partwise>`;
  const insModel = sfParseMusicXml(insXml);
  const resAfter = sfInsertMeasure(insModel, 0);
  check('sfInsertMeasure after 0 returns ok and index 1', resAfter.ok === true && resAfter.measureIndex === 1);
  check('sfInsertMeasure inserts in every part and renumbers 1..3',
    insModel.parts[0].measures.length === 3 &&
    insModel.parts[1].measures.length === 3 &&
    insModel.parts[0].measures.map(m => m.number).join(',') === '1,2,3' &&
    insModel.parts[1].measures.map(m => m.number).join(',') === '1,2,3');
  check('sfInsertMeasure sets sourceMeasureIndex=null on new bar and keeps originals',
    insModel.parts[0].measures[0].sourceMeasureIndex === 0 &&
    insModel.parts[0].measures[1].sourceMeasureIndex === null &&
    insModel.parts[0].measures[2].sourceMeasureIndex === 1);
  const p1NewRests = insModel.parts[0].measures[1].entries.filter(e => e.kind === 'rest');
  const p2NewRests = insModel.parts[1].measures[1].entries.filter(e => e.kind === 'rest');
  check('sfInsertMeasure fills 1-staff part with 3/4 whole-bar rest',
    p1NewRests.length === 1 && p1NewRests[0].measureRest === true && approx(p1NewRests[0].durationQ, 3.0));
  check('sfInsertMeasure fills 2-staff grand staff with whole-bar rests on both staves',
    p2NewRests.length === 2 &&
    p2NewRests[0].staff === 1 && approx(p2NewRests[0].durationQ, 3.0) &&
    p2NewRests[1].staff === 2 && approx(p2NewRests[1].durationQ, 3.0));

  // Insert at start (afterMeasureIndex < 0)
  const resStart = sfInsertMeasure(insModel, -1);
  check('sfInsertMeasure(-1) inserts at index 0 and transfers attributes',
    resStart.ok === true && resStart.measureIndex === 0 &&
    insModel.parts[0].measures.length === 4 &&
    insModel.parts[0].measures[0].sourceMeasureIndex === null &&
    insModel.parts[0].measures[0].hasTimeAttr === true &&
    insModel.parts[0].measures[0].hasKeyAttr === true &&
    insModel.parts[0].measures[0].hasDivisionsAttr === true &&
    insModel.parts[0].measures[0].hasClefAttr === true &&
    insModel.parts[0].measures.map(m => m.number).join(',') === '1,2,3,4');
  const reIns = sfParseMusicXml(sfExportMusicXml(insModel));
  check('sfInsertMeasure survives MusicXML round-trip with 0 duration flags',
    reIns.parts[0].measures.length === 4 &&
    sfAnalyzeFlags(reIns).measures.every(m => !m.findings.some(f => f.rule === 'duration_mismatch')));

  // 2. sfSetMeasureEnding + round-trip parse/export
  const rmModel = sfParseMusicXml(makeXml([
    '<note><pitch><step>C</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>',
    '<note><pitch><step>D</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>',
    '<note><pitch><step>E</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>'
  ]));
  check('sfSetMeasureEnding returns true when setting 1', sfSetMeasureEnding(rmModel, 0, '1') === true);
  check('sfSetMeasureEnding returns false when setting same value 1', sfSetMeasureEnding(rmModel, 0, '1') === false);
  check('sfSetMeasureEnding sets 1, 2 on bar 1', sfSetMeasureEnding(rmModel, 1, '1, 2') === true);
  check('sfGetMeasureRoadmap reports ending 1 and 1, 2',
    sfGetMeasureRoadmap(rmModel, 0).ending === '1' &&
    sfGetMeasureRoadmap(rmModel, 1).ending === '1, 2' &&
    sfGetMeasureRoadmap(rmModel, 2).ending === '');
  const rmExported = sfExportMusicXml(rmModel);
  check('exported MusicXML contains <ending start and stop for 1 and 1, 2',
    rmExported.includes('<ending number="1" type="start"/>') &&
    rmExported.includes('<ending number="1" type="stop"/>') &&
    rmExported.includes('<ending number="1, 2" type="start"/>') &&
    rmExported.includes('<ending number="1, 2" type="stop"/>'));
  const rmRe = sfParseMusicXml(rmExported);
  check('sfParseMusicXml preserves measure.ending on round-trip',
    rmRe.parts[0].measures[0].ending === '1' &&
    rmRe.parts[0].measures[1].ending === '1, 2' &&
    rmRe.parts[0].measures[2].ending === '');
  check('sfSetMeasureEnding empty clears ending and removes XML elements',
    sfSetMeasureEnding(rmRe, 0, '') === true &&
    sfGetMeasureRoadmap(rmRe, 0).ending === '' &&
    !sfExportMusicXml(rmRe).includes('<ending number="1"'));

  // 3. sfSetMeasureRoadmapMark & sfGetMeasureRoadmap (all 8 kinds)
  const markKinds = ['segno', 'coda', 'dc_fine', 'dc_coda', 'ds_fine', 'ds_coda', 'to_coda', 'fine'];
  const mkModel = sfParseMusicXml(makeXml([
    '<note><pitch><step>C</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>',
    '<note><pitch><step>D</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>'
  ]));
  for (const k of markKinds) {
    check(`sfSetMeasureRoadmapMark enables ${k}`, sfSetMeasureRoadmapMark(mkModel, 0, k, true) === true);
    check(`sfSetMeasureRoadmapMark prevents duplicate ${k}`, sfSetMeasureRoadmapMark(mkModel, 0, k, true) === false);
  }
  const rm0 = sfGetMeasureRoadmap(mkModel, 0);
  check('sfGetMeasureRoadmap returns all 8 marks with labels',
    rm0.marks.length === 8 &&
    markKinds.every(k => rm0.marks.some(m => m.kind === k && m.label.length > 0)));
  // Round-trip marks through MusicXML
  const mkRe = sfParseMusicXml(sfExportMusicXml(mkModel));
  const rm0Re = sfGetMeasureRoadmap(mkRe, 0);
  check('roadmap marks survive MusicXML round-trip',
    rm0Re.marks.length === 8 &&
    markKinds.every(k => rm0Re.marks.some(m => m.kind === k)));
  // Disable one mark
  check('sfSetMeasureRoadmapMark disables ds_coda',
    sfSetMeasureRoadmapMark(mkRe, 0, 'ds_coda', false) === true &&
    !sfGetMeasureRoadmap(mkRe, 0).marks.some(m => m.kind === 'ds_coda') &&
    sfSetMeasureRoadmapMark(mkRe, 0, 'ds_coda', false) === false);

  // Detect raw <sound> element roadmap marks
  mkRe.parts[0].measures[1].entries.push({
    id: 'raw_snd_1', kind: 'other', partIndex: 0, measureIndex: 1, tag: 'sound',
    rawXml: '<sound dacapo="yes"/>', tempoBpm: 0, onsetQ: 0
  });
  check('sfGetMeasureRoadmap detects raw <sound dacapo="yes"/>',
    sfGetMeasureRoadmap(mkRe, 1).marks.some(m => m.kind === 'dc_fine'));

  // 4. sfClearMeasureRoadmap scopes: repeats, roadmap, bar, all
  const clModel = sfParseMusicXml(makeXml([
    '<note><pitch><step>C</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>',
    '<note><pitch><step>D</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>'
  ]));
  sfSetMeasureRepeat(clModel, 0, { fwd: true, back: 3 });
  sfSetMeasureEnding(clModel, 0, '1');
  sfSetMeasureRoadmapMark(clModel, 0, 'segno', true);
  sfSetMeasureRepeat(clModel, 1, { back: 2 });
  sfSetMeasureEnding(clModel, 1, '2');
  sfSetMeasureRoadmapMark(clModel, 1, 'fine', true);

  check('sfClearMeasureRoadmap(repeats) clears repeats only on bar 0',
    sfClearMeasureRoadmap(clModel, 0, 'repeats') === true &&
    sfGetMeasureRoadmap(clModel, 0).fwd === false &&
    sfGetMeasureRoadmap(clModel, 0).back === 0 &&
    sfGetMeasureRoadmap(clModel, 0).ending === '1' &&
    sfGetMeasureRoadmap(clModel, 0).marks.length === 1);

  check('sfClearMeasureRoadmap(roadmap) clears ending and marks only on bar 0',
    sfClearMeasureRoadmap(clModel, 0, 'roadmap') === true &&
    sfGetMeasureRoadmap(clModel, 0).ending === '' &&
    sfGetMeasureRoadmap(clModel, 0).marks.length === 0 &&
    sfGetMeasureRoadmap(clModel, 1).back === 2);

  check('sfClearMeasureRoadmap(bar) returns false when bar 0 already empty',
    sfClearMeasureRoadmap(clModel, 0, 'bar') === false);

  sfSetMeasureRepeat(clModel, 0, { fwd: true });
  check('sfClearMeasureRoadmap(all) clears everything across all bars',
    sfClearMeasureRoadmap(clModel, 0, 'all') === true &&
    sfGetMeasureRoadmap(clModel, 0).fwd === false &&
    sfGetMeasureRoadmap(clModel, 1).back === 0 &&
    sfGetMeasureRoadmap(clModel, 1).ending === '' &&
    sfGetMeasureRoadmap(clModel, 1).marks.length === 0);

  // 5. sfGetMeasureClefChanges & sfRemoveMeasureClef (measure-start attr + mid-measure)
  const clefXml = makeXml([
    // M0: initial Treble clef (G/2)
    '<note><pitch><step>C</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>',
    // M1: measure-start Bass clef (F/4)
    '<attributes><clef><sign>F</sign><line>4</line></clef></attributes>' +
    '<note><pitch><step>C</step><octave>3</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>',
    // M2: inherits Bass clef (F/4)
    '<note><pitch><step>D</step><octave>3</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>',
    // M3: explicit Tenor clef (C/4)
    '<attributes><clef><sign>C</sign><line>4</line></clef></attributes>' +
    '<note><pitch><step>A</step><octave>3</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>',
    // M4: inherits Tenor clef (C/4)
    '<note><pitch><step>B</step><octave>3</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>'
  ], { clefSign: 'G', clefLine: 2 });
  const clefModel = sfParseMusicXml(clefXml);

  check('sfGetMeasureClefChanges ignores initial clef on M0',
    sfGetMeasureClefChanges(clefModel, 0).length === 0);

  const m1Clefs = sfGetMeasureClefChanges(clefModel, 1);
  check('sfGetMeasureClefChanges reports attr Bass clef on M1',
    m1Clefs.length === 1 &&
    m1Clefs[0].partIndex === 0 &&
    m1Clefs[0].measureIndex === 1 &&
    m1Clefs[0].staff === 1 &&
    m1Clefs[0].kind === 'attr' &&
    m1Clefs[0].sign === 'F' &&
    m1Clefs[0].line === 4 &&
    m1Clefs[0].label === 'Bass clef');

  check('sfGetMeasureClefChanges reports empty on inherited M2',
    sfGetMeasureClefChanges(clefModel, 2).length === 0);

  const m3Clefs = sfGetMeasureClefChanges(clefModel, 3);
  check('sfGetMeasureClefChanges reports attr Tenor clef on M3',
    m3Clefs.length === 1 &&
    m3Clefs[0].sign === 'C' &&
    m3Clefs[0].line === 4 &&
    m3Clefs[0].label === 'Tenor clef');

  // Guard: cannot remove initial M0 attr clef
  check('sfRemoveMeasureClef refuses attr removal on M0',
    sfRemoveMeasureClef(clefModel, { partIndex: 0, measureIndex: 0, staff: 1, kind: 'attr' }) === false);

  // Remove M1 Bass clef -> propagates M0 Treble (G/2) to M1 and M2, stops at M3 (explicit C/4)
  check('sfRemoveMeasureClef removes M1 attr clef and returns true',
    sfRemoveMeasureClef(clefModel, { partIndex: 0, measureIndex: 1, staff: 1, kind: 'attr' }) === true);
  check('M1 hasClefAttr cleared and M1/M2 restored to G/2 while M3/M4 stay C/4',
    clefModel.parts[0].measures[1].hasClefAttr === false &&
    clefModel.parts[0].measures[1].clefs[0].sign === 'G' &&
    clefModel.parts[0].measures[2].clefs[0].sign === 'G' &&
    clefModel.parts[0].measures[3].hasClefAttr === true &&
    clefModel.parts[0].measures[3].clefs[0].sign === 'C' &&
    clefModel.parts[0].measures[4].clefs[0].sign === 'C');

  // Removing again returns false
  check('sfRemoveMeasureClef returns false when M1 has no clef attr left',
    sfRemoveMeasureClef(clefModel, { partIndex: 0, measureIndex: 1, staff: 1, kind: 'attr' }) === false);

  // Exported XML has no <clef> in M1 (measure number="2"), only in M0 and M3
  const clefExport = sfExportMusicXml(clefModel);
  const m1Xml = (clefExport.match(/<measure number="2"[\s\S]*?<\/measure>/) || [''])[0];
  const m3Xml = (clefExport.match(/<measure number="4"[\s\S]*?<\/measure>/) || [''])[0];
  check('exported XML no longer contains <clef> in M1 and retains <clef> in M3',
    m1Xml.length > 0 && !m1Xml.includes('<clef') && m3Xml.includes('<clef'));

  // Label variants: Tenor 8vb, Alto, Percussion, fallback
  const labelModel = sfParseMusicXml(makeXml([
    '<note><pitch><step>C</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>',
    '<attributes><clef><sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change></clef></attributes>' +
    '<note><pitch><step>C</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>',
    '<attributes><clef><sign>C</sign><line>3</line></clef></attributes>' +
    '<note><pitch><step>C</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>',
    '<attributes><clef><sign>percussion</sign><line>2</line></clef></attributes>' +
    '<note><pitch><step>C</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>',
    '<attributes><clef><sign>TAB</sign><line>5</line></clef></attributes>' +
    '<note><pitch><step>C</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>'
  ]));
  check('clef labels cover Tenor 8vb, Alto, Percussion, and fallback',
    sfGetMeasureClefChanges(labelModel, 1)[0].label === 'Tenor 8vb clef' &&
    sfGetMeasureClefChanges(labelModel, 2)[0].label === 'Alto clef' &&
    sfGetMeasureClefChanges(labelModel, 3)[0].label === 'Percussion clef' &&
    sfGetMeasureClefChanges(labelModel, 4)[0].label === 'TAB clef');

  // Grand-staff partial attr removal keeps hasClefAttr while other staff still differs
  const grandModel = sfParseMusicXml(makeXml([
    '<attributes><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>' +
    '<note><pitch><step>C</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><staff>1</staff></note>',
    '<attributes><clef number="1"><sign>F</sign><line>4</line></clef><clef number="2"><sign>G</sign><line>2</line></clef></attributes>' +
    '<note><pitch><step>C</step><octave>3</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><staff>1</staff></note>'
  ]));
  check('grand staff reports 2 attr clef changes on M1',
    sfGetMeasureClefChanges(grandModel, 1).length === 2);
  check('removing staff 1 keeps hasClefAttr true because staff 2 still differs',
    sfRemoveMeasureClef(grandModel, { partIndex: 0, measureIndex: 1, staff: 1, kind: 'attr' }) === true &&
    grandModel.parts[0].measures[1].hasClefAttr === true &&
    grandModel.parts[0].measures[1].clefs.find(c => c.number === 1).sign === 'G' &&
    grandModel.parts[0].measures[1].clefs.find(c => c.number === 2).sign === 'G');
  check('removing staff 2 clears hasClefAttr when no staff differs from M0',
    sfRemoveMeasureClef(grandModel, { partIndex: 0, measureIndex: 1, staff: 2, kind: 'attr' }) === true &&
    grandModel.parts[0].measures[1].hasClefAttr === false &&
    grandModel.parts[0].measures[1].clefs.find(c => c.number === 2).sign === 'F');

  // Mid-measure clef change inspection & removal
  const midModel = sfParseMusicXml(makeXml([
    '<note><pitch><step>C</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>',
    '<note><pitch><step>D</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>' +
    '<note><pitch><step>E</step><octave>3</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>',
    '<note><pitch><step>F</step><octave>3</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>'
  ]));
  midModel.parts[0].measures[1].entries.splice(1, 0, {
    id: 'mid_clef_1', kind: 'other', partIndex: 0, measureIndex: 1, tag: 'attributes',
    rawXml: '<attributes><clef><sign>F</sign><line>4</line></clef></attributes>', onsetQ: 2
  });
  // Simulate M2 carrying the mid-measure Bass clef
  midModel.parts[0].measures[2].clefs = [{ number: 1, sign: 'F', line: 4, octaveChange: 0 }];

  const midChanges = sfGetMeasureClefChanges(midModel, 1);
  check('sfGetMeasureClefChanges reports mid-measure Bass clef with entryId',
    midChanges.length === 1 &&
    midChanges[0].kind === 'mid' &&
    midChanges[0].entryId === 'mid_clef_1' &&
    midChanges[0].staff === 1 &&
    midChanges[0].sign === 'F' &&
    midChanges[0].line === 4 &&
    midChanges[0].label === 'Bass clef');

  check('sfRemoveMeasureClef removes empty mid-measure <attributes> entry and updates M2',
    sfRemoveMeasureClef(midModel, { partIndex: 0, measureIndex: 1, staff: 1, kind: 'mid', entryId: 'mid_clef_1' }) === true &&
    !midModel.parts[0].measures[1].entries.some(e => e.id === 'mid_clef_1') &&
    midModel.parts[0].measures[2].clefs[0].sign === 'G' &&
    !sfExportMusicXml(midModel).match(/<measure number="2"[\s\S]*?<\/measure>/)[0].includes('<clef'));

  // Mid-measure <attributes> with another child element keeps the entry
  midModel.parts[0].measures[1].entries.push({
    id: 'mid_clef_2', kind: 'other', partIndex: 0, measureIndex: 1, tag: 'attributes',
    rawXml: '<attributes><divisions>4</divisions><clef><sign>C</sign><line>4</line></clef></attributes>', onsetQ: 2
  });
  check('sfRemoveMeasureClef strips only <clef> when <attributes> has other children',
    sfRemoveMeasureClef(midModel, { partIndex: 0, measureIndex: 1, staff: 1, kind: 'mid' }) === true &&
    midModel.parts[0].measures[1].entries.some(e => e.id === 'mid_clef_2' && e.rawXml.includes('<divisions>4</divisions>') && !e.rawXml.includes('<clef')));
}

// =========================================================================
// 29. Chord notehead tap map, multi-staff copy/paste, delete-next, & visible gaps
// =========================================================================
{
  // 29a. Chord noteheads get distinct data-sf-note attributes instead of overwriting parent
  const chordXml = makeXml([
    '<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>' +
    '<note><chord/><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>' +
    '<note><chord/><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>' +
    '<note><rest/><duration>12</duration><voice>1</voice><type>half</type><dot/></note>'
  ]);
  const chModel = sfParseMusicXml(chordXml);
  const chNotes = chModel.parts[0].measures[0].entries.filter(e => e.kind === 'note');
  const makeMockEl = () => ({
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = String(v); },
    removeAttribute(k) { delete this.attrs[k]; },
    getAttribute(k) { return this.attrs[k] ?? null; },
    querySelectorAll() { return []; }
  });
  const sharedParent = makeMockEl();
  const nhEls = [makeMockEl(), makeMockEl(), makeMockEl()];
  const mockGns = chNotes.map((n, idx) => ({
    vfnoteIndex: idx,
    sourceNote: {
      isRest: () => false,
      halfTone: n.midi - 12,
      Pitch: { FundamentalNote: ['C','C','D','D','E','F','F','G','G','A','A','B'][n.midi % 12], Accidental: { RealValue: 0 }, Octave: n.octave - 3 },
      Length: { RealValue: 0.25 }
    },
    getSVGGElement: () => sharedParent,
    getNoteheadSVGs: () => nhEls
  }));
  const tapRes = sfBuildTapMap(chModel, [[{
    staffIndex: 1,
    staffEntries: [{ onsetQ: 0, graphicalVoiceEntries: [{ voiceId: '1', notes: mockGns }] }]
  }]], [], null);
  check('sfBuildTapMap tags each chord notehead separately and leaves parent untagged',
    nhEls[0].getAttribute('data-sf-note') === chNotes[0].id &&
    nhEls[1].getAttribute('data-sf-note') === chNotes[1].id &&
    nhEls[2].getAttribute('data-sf-note') === chNotes[2].id &&
    nhEls[0].getAttribute('data-sf-chord') === '1' &&
    sharedParent.getAttribute('data-sf-note') === null &&
    tapRes.byNoteId.get(chNotes[0].id).svgEl === nhEls[0] &&
    tapRes.byNoteId.get(chNotes[2].id).svgEl === nhEls[2]);

  // 29b. Multi-staff copy/paste & intra-staff multi-voice backup preservation
  const msXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list>
    <score-part id="P1"><part-name>Choir</part-name></score-part>
    <score-part id="P2"><part-name>Piano</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>
    </measure>
    <measure number="2">
      <note><rest measure="yes"/><duration>16</duration><voice>1</voice></note>
    </measure>
  </part>
  <part id="P2">
    <measure number="1">
      <attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>
      <note><pitch><step>F</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>
      <backup><duration>16</duration></backup>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>2</voice><type>whole</type><staff>1</staff></note>
      <backup><duration>16</duration></backup>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>16</duration><voice>5</voice><type>whole</type><staff>2</staff></note>
    </measure>
    <measure number="2">
      <note><rest measure="yes"/><duration>16</duration><voice>1</voice><staff>1</staff></note>
      <backup><duration>16</duration></backup>
      <note><rest measure="yes"/><duration>16</duration><voice>5</voice><staff>2</staff></note>
    </measure>
  </part>
</score-partwise>`;
  const msModel = sfParseMusicXml(msXml);
  // One line of music goes only where it was pasted, on that line.
  const staffNotes = (m, pi, mi) => m.parts[pi].measures[mi].entries.filter(e => e.kind === 'note' && !e.isRest).map(e => `${e.staff || 1}${e.step}${e.octave}`).sort().join(' ');
  for (const mode of ['all', 'rhythm']) {
    const toLeft = sfParseMusicXml(msXml);
    sfPasteStaves(toLeft, sfCopyStaves(toLeft, [{ partIndex: 0, staff: 1 }], 0, 0, mode), [{ partIndex: 1, staff: 2 }], 0);
    check(`singers pasted onto the left hand leave the right hand alone (${mode})`,
      staffNotes(toLeft, 1, 0) === (mode === 'all' ? '1C5 1E5 1F5 2G4' : '1C5 1E5 1F5 2C3'), staffNotes(toLeft, 1, 0));
    const toLine = sfParseMusicXml(msXml);
    sfPasteStaves(toLine, sfCopyStaves(toLine, [{ partIndex: 1, staff: 2 }], 0, 0, mode), [{ partIndex: 0, staff: 1 }], 0);
    const line = toLine.parts[0].measures[0].entries;
    check(`the left hand pasted onto the singers becomes their line (${mode})`,
      staffNotes(toLine, 0, 0) === (mode === 'all' ? '1C3' : '1G4') && line.every(e => !e.voice || e.voice === '1') &&
      sfParseMusicXml(sfExportMusicXml(toLine), { finished: true }).parts[0].staves === 1, staffNotes(toLine, 0, 0));
  }

  const grandClip = sfCopyStaves(msModel, [{ partIndex: 1, staff: 1 }, { partIndex: 1, staff: 2 }], 0, 0, 'all');
  // Paste both Piano hands when only Bass (staff 2) is clicked -> RH->RH (with both voices!), LH->LH
  const grandPaste = sfPasteStaves(msModel, grandClip, [{ partIndex: 1, staff: 2 }], 1);
  const p2m2 = msModel.parts[1].measures[1].entries;
  const rhV1 = p2m2.filter(e => e.kind === 'note' && e.staff === 1 && e.voice === '1');
  const rhV2 = p2m2.filter(e => e.kind === 'note' && e.staff === 1 && e.voice === '2');
  const lhV5 = p2m2.filter(e => e.kind === 'note' && e.staff === 2);
  check('sfCopyStaves/sfPasteStaves aligns grand-staff hands when 1 staff clicked and keeps intra-staff voice backup',
    grandPaste.ok && grandClip.isMultiStaff && grandClip.startMeasureIndex === 0 &&
    rhV1.length === 2 && approx(rhV1[0].onsetQ, 0) &&
    rhV2.length === 1 && approx(rhV2[0].onsetQ, 0) &&
    lhV5.length === 1 && lhV5[0].step === 'C' && lhV5[0].octave === 3 && approx(lhV5[0].onsetQ, 0));

  // Clear only Piano Bass in M1 -> Treble keeps BOTH voices aligned at onsetQ 0
  sfClearPartMeasure(msModel, 1, 0, 2);
  const p2m1 = msModel.parts[1].measures[0].entries;
  check('sfClearPartMeasure keeps intra-staff voice backups on untouched multi-voice staff',
    p2m1.some(e => e.kind === 'note' && e.staff === 1 && e.voice === '1' && approx(e.onsetQ, 0)) &&
    p2m1.some(e => e.kind === 'note' && e.staff === 1 && e.voice === '2' && approx(e.onsetQ, 0)) &&
    p2m1.some(e => e.kind === 'rest' && e.staff === 2));

  // Multi-part copy/paste (Choir + Piano RH)
  const multiPartModel = sfParseMusicXml(msXml);
  const mpClip = sfCopyStaves(multiPartModel, [{ partIndex: 0, staff: 1 }, { partIndex: 1, staff: 1 }], 0, 0, 'all');
  const mpPaste = sfPasteStaves(multiPartModel, mpClip, [{ partIndex: 0, staff: 1 }], 1);
  check('sfCopyStaves/sfPasteStaves copies Choir + Piano RH across parts preserving alignment',
    mpPaste.ok && mpPaste.staffCount === 2 &&
    multiPartModel.parts[0].measures[1].entries.some(e => e.kind === 'note' && e.step === 'G' && e.octave === 4) &&
    multiPartModel.parts[1].measures[1].entries.some(e => e.kind === 'note' && e.staff === 1 && e.voice === '1' && e.step === 'E') &&
    multiPartModel.parts[1].measures[1].entries.some(e => e.kind === 'note' && e.staff === 1 && e.voice === '2' && e.step === 'C' && approx(e.onsetQ, 0)));

  // Multi-staff rhythm-only paste onto Choir + Piano RH
  const mpRhyModel = sfParseMusicXml(msXml);
  const mpRhyClip = sfCopyStaves(mpRhyModel, [{ partIndex: 0, staff: 1 }, { partIndex: 1, staff: 1 }], 0, 0, 'rhythm');
  const mpRhyPaste = sfPasteStaves(mpRhyModel, mpRhyClip, [{ partIndex: 0, staff: 1 }, { partIndex: 1, staff: 1 }], 1);
  check('sfPasteStaves supports multi-staff rhythm-only paste',
    mpRhyPaste.ok && mpRhyPaste.staffCount === 2 &&
    mpRhyModel.parts[1].measures[1].entries.filter(e => e.kind === 'note' && e.staff === 1 && e.voice === '1').length === 2);

  // 29c. sfGetNextEntryAfterDelete advances right in same staff/voice across barlines and ignores other staff
  const navXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>
      <backup><duration>16</duration></backup>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><staff>2</staff></note>
    </measure>
    <measure number="2">
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
      <backup><duration>16</duration></backup>
      <note><pitch><step>G</step><octave>2</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><staff>2</staff></note>
    </measure>
  </part>
</score-partwise>`;
  const navModel = sfParseMusicXml(navXml);
  const s1n1 = navModel.parts[0].measures[0].entries.find(e => e.step === 'C' && e.staff === 1);
  const s1n2 = navModel.parts[0].measures[0].entries.find(e => e.step === 'D' && e.staff === 1);
  const s1m2 = navModel.parts[0].measures[1].entries.find(e => e.step === 'E' && e.staff === 1);
  check('sfGetNextEntryAfterDelete moves right on same staff/voice, crosses barlines, and ignores other staff',
    sfGetNextEntryAfterDelete(navModel, s1n1.id).nextId === s1n2.id &&
    sfGetNextEntryAfterDelete(navModel, s1n2.id).nextId === s1m2.id &&
    sfGetNextEntryAfterDelete(navModel, s1m2.id).nextId === null &&
    sfGetNextEntryAfterDelete(navModel, s1m2.id).prevId === s1n2.id);

  // 29d. Hidden gaps, detailed flag explanations, fill/remove, and sfPlaceNoteAt on a gap
  const gapModel = sfParseMusicXml(makeXml([
    '<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>' +
    '<note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>' +
    '<note><pitch><step>E</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>'
  ]));
  const gapTarget = gapModel.parts[0].measures[0].entries.find(e => e.step === 'D');
  sfRemoveEntry(gapModel, gapTarget.id, { editMode: 'repair' });
  const gaps = sfGetMeasureGaps(gapModel, 0);
  const gapFlags = sfAnalyzeFlags(gapModel).measures[0].findings.filter(f => f.rule === 'duration_mismatch');
  check('sfGetMeasureGaps exposes Freeform Repair gap and sfAnalyzeFlags explains beat and length',
    gaps.length === 1 && !gaps[0].isPolyOffset && gaps[0].isExplicitGap &&
    approx(gaps[0].beatNumber, 2) && approx(gaps[0].durationBeats, 1) &&
    gapFlags.length === 1 && gapFlags[0].hiddenCause === 'forward_gap' &&
    gapFlags[0].message.includes('hidden 1-beat gap at beat 2'));

  // Voiceless <forward> overflow inside a 4/4 measure (injected post-parse so sfStripOverflowForwards doesn't strip it)
  const ovFwModel = sfParseMusicXml(makeXml([
    '<note><pitch><step>C</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>'
  ]));
  ovFwModel.parts[0].measures[0].entries.push({
    id: 'p0_m0_fw', kind: 'forward', partIndex: 0, measureIndex: 0,
    durationDivs: 4, durationQ: 1, voice: null, staff: null, onsetQ: 4, extraXml: ''
  });
  sfRecalcMeasureOnsets(ovFwModel.parts[0].measures[0]);
  const ovFwGaps = sfGetMeasureGaps(ovFwModel, 0);
  const ovFwFlags = sfAnalyzeFlags(ovFwModel).measures[0].findings.filter(f => f.rule === 'duration_mismatch');
  check('voiceless overflow <forward> is exposed and flagged with exact hidden cause',
    ovFwGaps.length === 1 && ovFwGaps[0].isVoiceless && !ovFwGaps[0].isPolyOffset &&
    ovFwFlags.length === 1 && ovFwFlags[0].hiddenCause === 'forward_gap' &&
    ovFwFlags[0].message.includes('5 beats instead of 4'));

  // Written type vs duration glitch
  const glitchModel = sfParseMusicXml(makeXml([
    '<note><pitch><step>C</step><octave>4</octave></pitch><duration>6</duration><voice>1</voice><type>quarter</type></note>' +
    '<note><pitch><step>D</step><octave>4</octave></pitch><duration>12</duration><voice>1</voice><type>half</type><dot/></note>'
  ]));
  const glitchFlags = sfAnalyzeFlags(glitchModel).measures[0].findings.filter(f => f.rule === 'duration_mismatch');
  check('written-type vs duration mismatch names the glitch note and beat',
    glitchFlags.length === 1 && glitchFlags[0].hiddenCause === 'duration_glitch' &&
    glitchFlags[0].message.includes('looks like a quarter but counts as 1.5 beats'));

  // Legitimate secondary-voice leading <forward> stays unflagged and marked isPolyOffset
  const polyLeadModel = sfParseMusicXml(makeXml([
    '<note><pitch><step>G</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><staff>1</staff></note>' +
    '<backup><duration>16</duration></backup>' +
    '<forward><duration>8</duration><voice>2</voice><staff>1</staff></forward>' +
    '<note><pitch><step>E</step><octave>4</octave></pitch><duration>8</duration><voice>2</voice><type>half</type><staff>1</staff></note>'
  ], { partName: 'Piano' }));
  const polyLeadGaps = sfGetMeasureGaps(polyLeadModel, 0);
  check('legitimate leading polyphonic <forward> stays marked isPolyOffset and unflagged',
    polyLeadGaps.length === 1 && polyLeadGaps[0].isPolyOffset &&
    !sfAnalyzeFlags(polyLeadModel).measures[0].findings.some(f => f.rule === 'duration_mismatch'));

  // Mid-bar secondary-voice <forward> also stays unflagged and marked isPolyOffset
  const polyMidModel = sfParseMusicXml(makeXml([
    '<note><pitch><step>G</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><staff>1</staff></note>' +
    '<backup><duration>16</duration></backup>' +
    '<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>2</voice><type>quarter</type><staff>1</staff></note>' +
    '<forward><duration>4</duration><voice>2</voice><staff>1</staff></forward>' +
    '<note><pitch><step>E</step><octave>4</octave></pitch><duration>8</duration><voice>2</voice><type>half</type><staff>1</staff></note>'
  ], { partName: 'Piano' }));
  const polyMidGaps = sfGetMeasureGaps(polyMidModel, 0);
  check('mid-bar polyphonic <forward> stays marked isPolyOffset with hasFollowingInVoice',
    polyMidGaps.length === 1 && polyMidGaps[0].isPolyOffset && polyMidGaps[0].hasFollowingInVoice &&
    !sfAnalyzeFlags(polyMidModel).measures[0].findings.some(f => f.rule === 'duration_mismatch'));

  // Removing a gap that has following notes in a non-overflowing voice requires forceShift
  const guardModel = sfCloneModel(polyMidModel);
  const guardRes = sfRemoveGap(guardModel, polyMidGaps[0].id);
  check('sfRemoveGap refuses to shift later notes without forceShift',
    !guardRes.ok && guardRes.needsConfirmShift && sfGetMeasureGaps(guardModel, 0).length === 1);
  const forceRes = sfRemoveGap(guardModel, polyMidGaps[0].id, { forceShift: true });
  check('sfRemoveGap with forceShift removes the gap when confirmed',
    forceRes.ok && sfGetMeasureGaps(guardModel, 0).length === 0);

  // Placing a note into an empty staff 1 when staff 2 already has notes inserts a <backup> so onsetQ = 0 (beat 1)
  const twoStaffModel = sfParseMusicXml(makeXml([
    '<note><pitch><step>C</step><octave>3</octave></pitch><duration>16</duration><voice>5</voice><type>whole</type><staff>2</staff></note>'
  ], { partName: 'Piano', staves: 2 }));
  const placedStaff1 = sfPlaceNoteAt(twoStaffModel, {
    partIndex: 0, measureIndex: 0, staff: 1, voice: '1',
    step: 'G', octave: 4, alter: 0, type: 'half', dots: 0
  });
  check('sfPlaceNoteAt into empty staff 1 after staff 2 places note at beat 1 (onsetQ === 0)',
    placedStaff1.ok && placedStaff1.entry && placedStaff1.entry.onsetQ === 0);

  // Above / below placement for lyrics and direction text
  const placeModel = sfParseMusicXml(makeXml([
    '<direction placement="above"><direction-type><words>a tempo</words></direction-type><staff>1</staff></direction>' +
    '<note><pitch><step>G</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><lyric number="1"><syllabic>single</syllabic><text>Loo</text></lyric></note>'
  ]));
  const dirE = placeModel.parts[0].measures[0].entries.find(e => e.tag === 'direction');
  const noteE = placeModel.parts[0].measures[0].entries.find(e => e.kind === 'note');
  check('sfGetDirectionPlacement reads above and sfSetDirectionPlacement flips to below',
    sfGetDirectionPlacement(dirE) === 'above' &&
    sfSetDirectionPlacement(placeModel, dirE.id, 'below').changed &&
    sfGetDirectionPlacement(dirE) === 'below');
  check('sfGetLyricPlacement defaults to below and sfSetLyricPlacement flips to above',
    sfGetLyricPlacement(noteE, 1) === 'below' &&
    sfSetLyricPlacement(placeModel, noteE.id, 'above', { verse: 1 }).changed &&
    sfGetLyricPlacement(noteE, 1) === 'above');

  // Voice normalization (higher pitch -> V1, lower pitch -> V2), swap, and move preserving onsetQ
  const swappedVoicesModel = sfParseMusicXml(makeXml([
    '<note><pitch><step>C</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>' +
    '<note><pitch><step>D</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>' +
    '<backup><duration>16</duration></backup>' +
    '<note><pitch><step>G</step><octave>4</octave></pitch><duration>8</duration><voice>2</voice><type>half</type><staff>1</staff></note>' +
    '<note><pitch><step>A</step><octave>4</octave></pitch><duration>8</duration><voice>2</voice><type>half</type><staff>1</staff></note>'
  ]));
  const normRes = sfNormalizeStaffVoices(swappedVoicesModel, 0, 0, 1);
  const v1Notes = swappedVoicesModel.parts[0].measures[0].entries.filter(e => e.kind === 'note' && e.voice === '1');
  const v2Notes = swappedVoicesModel.parts[0].measures[0].entries.filter(e => e.kind === 'note' && e.voice === '2');
  check('sfNormalizeStaffVoices puts higher-pitched line in Voice 1 and lower in Voice 2',
    normRes.changed && v1Notes[0].step === 'G' && v2Notes[0].step === 'C');

  const moveTarget = v1Notes[1]; // A4 at onsetQ = 2
  const moveRes = sfMoveEntryToVoice(swappedVoicesModel, moveTarget.id, '2');
  check('sfMoveEntryToVoice moves note to target voice and preserves beat position (onsetQ === 2)',
    moveRes.ok && moveRes.changed && moveRes.entry.voice === '2' && approx(moveRes.entry.onsetQ, 2));

  // Take one note out of a chord into Voice 2, then give it its own length.
  const tone = (step, octave, chord) => `<note>${chord ? '<chord/>' : ''}<pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type></note>`;
  const chordModel = sfParseMusicXml(`<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>2</divisions><time><beats>3</beats><beat-type>4</beat-type></time></attributes>${tone('A', 4) + tone('A', 4) + tone('B', 3) + tone('E', 4, true) + tone('G', 4, true) + tone('E', 4) + tone('B', 3) + tone('F', 4, true) + tone('E', 4)}</measure></part></score-partwise>`);
  const chordBar = () => chordModel.parts[0].measures[0].entries;
  const voiceText = v => chordBar().filter(e => e.kind === 'note' && String(e.voice) === v)
    .map(e => `${e.isChord ? '+' : ''}${e.step}@${e.onsetQ}:${e.type}`).join(' ');
  for (const onset of [1, 2]) {
    const low = chordBar().find(e => e.kind === 'note' && e.step === 'B' && String(e.voice) === '1' && approx(e.onsetQ, onset));
    const moved = sfMoveEntryToVoice(chordModel, low.id, '2', true);
    sfEditDuration(chordModel, moved.entry.id, 'quarter', false);
  }
  check('sfMoveEntryToVoice(onlyNote) leaves the rest of the chord in place',
    voiceText('1') === 'A@0:eighth A@0.5:eighth E@1:eighth +G@1:eighth E@1.5:eighth F@2:eighth E@2.5:eighth', voiceText('1'));
  check('a note taken out of a chord can have its own length', voiceText('2') === 'B@1:quarter B@2:quarter', voiceText('2'));

  // Voice 2 already has a half rest there: the note takes its place and the rest around it stays.
  const restModel = sfParseMusicXml(`<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>2</divisions><time><beats>3</beats><beat-type>4</beat-type></time></attributes>${tone('A', 4) + tone('A', 4) + tone('B', 3) + tone('E', 4, true) + tone('E', 4) + tone('E', 4) + tone('E', 4)}<backup><duration>6</duration></backup><note><rest/><duration>4</duration><voice>2</voice><type>half</type></note><note><rest/><duration>2</duration><voice>2</voice><type>quarter</type></note></measure></part></score-partwise>`);
  const restBar = () => restModel.parts[0].measures[0].entries;
  sfMoveEntryToVoice(restModel, restBar().find(e => e.step === 'B').id, '2', true);
  const secondVoice = restBar().filter(e => String(e.voice) === '2').map(e => `${e.kind === 'rest' ? 'r' : e.step}@${e.onsetQ}:${e.durationQ}`).join(' ');
  check('a note moved onto a rest takes its place', secondVoice === 'r@0:1 B@1:0.5 r@1.5:0.5 r@2:1', secondVoice);

  // What stays with the chord, and what the note does when Voice 2 has something there already.
  const barOf = (inner, divisions = 2) => sfParseMusicXml(`<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>${divisions}</divisions><time><beats>2</beats><beat-type>4</beat-type></time></attributes>${inner}</measure></part></score-partwise>`);
  const quarter = (step, octave, opts = {}) => `<note>${opts.chord ? '<chord/>' : ''}<pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>2</duration>${opts.tie ? `<tie type="${opts.tie}"/>` : ''}<voice>1</voice><type>quarter</type><notations>${opts.tie ? `<tied type="${opts.tie}"/>` : ''}${opts.marks || ''}</notations>${opts.word ? `<lyric number="1"><syllabic>single</syllabic><text>${opts.word}</text></lyric>` : ''}</note>`;
  const notesOf = m => m.parts[0].measures[0].entries.filter(e => e.kind === 'note');
  const pull = (m, step, n = 0) => sfMoveEntryToVoice(m, notesOf(m).filter(e => e.step === step)[n].id, '2', true);

  const tied = barOf(quarter('B', 3, { tie: 'start' }) + quarter('E', 4, { chord: true, tie: 'start' }) + quarter('B', 3, { tie: 'stop' }) + quarter('E', 4, { chord: true, tie: 'stop' }));
  pull(tied, 'B');
  check('a note taken out of a chord leaves no half tie behind', notesOf(tied).map(e => e.step + (e.ties || []).join('')).sort().join(' ') === 'B B Estart Estop',
    notesOf(tied).map(e => e.step + (e.ties || []).join('')).join(' '));

  const marked = barOf(quarter('B', 3, { marks: '<slur type="start" number="1"/><articulations><staccato/></articulations>' }) + quarter('E', 4, { chord: true, word: 'la' }) + quarter('G', 4, { chord: true, word: 'oh' }) + quarter('A', 4, { marks: '<slur type="stop" number="1"/>' }));
  pull(marked, 'B');
  const kept = notesOf(marked).find(e => e.step === 'E'), left = notesOf(marked).find(e => e.step === 'B');
  check('slurs, staccatos and words stay with the chord', /<slur/.test(kept.extraXml) && /<staccato/.test(kept.extraXml) && !/<slur|<staccato/.test(left.extraXml) && kept.lyrics.length === 1 && !kept.isChord);
  const upperWord = barOf(quarter('B', 3) + quarter('E', 4, { chord: true, word: 'la' }) + quarter('A', 4));
  pull(upperWord, 'E');
  check('a word on an upper chord note stays with the chord', notesOf(upperWord).find(e => e.step === 'B').lyrics.length === 1);

  const stacked = barOf(quarter('B', 3) + quarter('D', 4, { chord: true }) + quarter('G', 4, { chord: true }) + quarter('A', 4));
  sfEditDuration(stacked, pull(stacked, 'B').entry.id, 'eighth', false);
  const joined = pull(stacked, 'D').entry;
  const stackedLow = notesOf(stacked).filter(e => String(e.voice) === '2');
  check('a second note from the same chord joins the first', joined.isChord && stackedLow.length === 2 && stackedLow.every(e => e.type === 'eighth' && approx(e.onsetQ, 0)));

  const both = barOf(quarter('B', 3) + quarter('E', 4, { chord: true, word: 'la' }) + quarter('A', 4));
  pull(both, 'B');
  sfMoveEntryToVoice(both, notesOf(both).find(e => e.step === 'E').id, '2');
  const pair = notesOf(both).filter(e => String(e.voice) === '2');
  check('moving a whole note stacks onto the note already on that beat', pair.length === 2 && pair[1].isChord && pair[0].lyrics.length === 1 && pair.every(e => approx(e.onsetQ, 0)));
  sfEditDuration(both, pair[0].id, 'half', false);
  const blocked = sfMoveEntryToVoice(both, notesOf(both).find(e => e.step === 'A').id, '2');
  check('a note can\'t move under a longer one', !blocked.ok && blocked.reason === 'overlap' && notesOf(both).find(e => e.step === 'A').voice === '1');

  // A start repeat at the front of the bar, rests written one by one, and ties under another voice.
  const barline = '<barline location="left"><repeat direction="forward"/></barline>';
  const repeated = barOf(barline + quarter('C', 4) + quarter('E', 4, { chord: true }) + quarter('D', 4));
  pull(repeated, 'C');
  const at = m => notesOf(m).map(e => `${e.step}${e.voice}@${e.onsetQ}`).sort().join(' ');
  check('a bar that opens with a repeat keeps its beats', at(repeated) === 'C2@0 D1@1 E1@0', at(repeated));

  const halfNote = (step, chord) => `<note>${chord ? '<chord/>' : ''}<pitch><step>${step}</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>half</type></note>`;
  const lowerRest = '<note><rest/><duration>2</duration><voice>2</voice><type>quarter</type></note>';
  const rested = barOf(halfNote('C') + halfNote('E', true) + '<backup><duration>4</duration></backup>' + lowerRest + lowerRest);
  pull(rested, 'C');
  const second = rested.parts[0].measures[0].entries.filter(e => String(e.voice) === '2');
  check('a note moved onto several rests replaces them', second.length === 1 && second[0].kind === 'note');

  const tieBar = (n, body) => `<measure number="${n}">${n === 1 ? '<attributes><divisions>2</divisions><time><beats>2</beats><beat-type>4</beat-type></time></attributes>' : ''}${body}</measure>`;
  const under = sfParseMusicXml(`<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">${
    tieBar(1, quarter('A', 4) + quarter('C', 4, { tie: 'start' }) + quarter('E', 4, { chord: true }) + '<backup><duration>4</duration></backup>' + quarter('G', 3).replace('<voice>1', '<voice>2'))}${
    tieBar(2, quarter('C', 4, { tie: 'stop' }) + quarter('A', 4))}</part></score-partwise>`);
  pull(under, 'C');
  check('moving a tied note clears both ends even with another voice below', under.parts[0].measures.every(m => m.entries.every(e => !(e.ties || []).length)));

  // Emptying several bars on one staff leaves the others, and lets go of ties across the edge.
  const bars = id => `<part id="${id}">${tieBar(1, quarter('A', 4) + quarter('C', 4, { tie: 'start' }))}${tieBar(2, quarter('C', 4, { tie: 'stop', word: 'la' }) + quarter('A', 4))}${tieBar(3, quarter('D', 4) + quarter('E', 4))}${tieBar(4, quarter('F', 4) + quarter('G', 4))}</part>`;
  const many = sfParseMusicXml(`<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>A</part-name></score-part><score-part id="P2"><part-name>B</part-name></score-part></part-list>${bars('P1')}${bars('P2')}</score-partwise>`);
  const emptied = sfClearBars(many, [{ partIndex: 0, staff: 1 }], 1, 2);
  const counts = many.parts.map(p => p.measures.map(m => m.entries.filter(e => e.kind === 'note').length).join(''));
  check('sfClearBars empties only the chosen bars and staff', emptied.cleared === 2 && counts.join(' ') === '2002 2222', counts.join(' '));
  check('sfClearBars leaves no half tie before the emptied bars', many.parts[0].measures[0].entries.every(e => !(e.ties || []).length) && many.parts[1].measures[0].entries.some(e => (e.ties || []).length));

  const late = barOf(tone('B', 3) + tone('E', 4, true) + tone('B', 3) + tone('E', 4, true) + tone('B', 3) + tone('E', 4, true) + tone('E', 4));
  pull(late, 'B', 2);
  pull(late, 'B');
  pull(late, 'B');
  const lateNotes = notesOf(late).filter(e => e.step === 'B').map(e => `${e.voice}@${e.onsetQ}`).sort().join(' ');
  check('moving notes out of order keeps every beat', lateNotes === '2@0 2@0.5 2@1', lateNotes);

  // The beat can be one this bar's own counting can't express yet.
  for (const [at, want] of [[0.5, 0.5], [0.333, 1 / 3], [1.5, 1.5]]) {
    const coarse = barOf('<note><rest/><duration>2</duration><voice>1</voice><type>half</type></note>', 1);
    const put = sfPlaceNoteAt(coarse, { targetEntryId: coarse.parts[0].measures[0].entries.find(e => e.kind === 'rest').id, atQ: at, type: '16th', step: 'C', octave: 5, editMode: 'repair' });
    check(`a note lands on beat ${at} of a rest counted in quarters`, put.ok && approx(put.entry.onsetQ, want), String(put.entry?.onsetQ));
  }

  // Typing words never leaps to a page where the part comes back in.
  const sung = '<note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type></note>';
  const silent = '<note><rest measure="yes"/><duration>4</duration><voice>1</voice></note>';
  const sparse = sfParseMusicXml(`<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Voice 2</part-name></score-part></part-list><part id="P1">${[sung, sung, silent, sung, silent, sung].map((n, i) => `<measure number="${i + 1}">${i ? '' : '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>'}${n}</measure>`).join('')}</part></score-partwise>`);
  const pages = [1, 2, 2, 2, 3, 3];
  const barAfter = (from, dir) => {
    const id = sfGetNearbyLyricNoteId(sparse, sparse.parts[0].measures[from].entries.find(e => e.kind === 'note').id, dir, mi => pages[mi]);
    return id ? sfFindEntry(sparse, id).measureIndex : null;
  };
  check('typing words goes on to the next bar, or over rests on the same page', barAfter(0, 1) === 1 && barAfter(1, 1) === 3 && barAfter(3, -1) === 1);
  check('typing words stops where the part goes quiet until another page', barAfter(3, 1) === null && barAfter(5, -1) === null);

  // Fill gap with rest, Remove gap, and Place note in gap (entry vs repair)
  const fillModel = sfCloneModel(gapModel);
  const fillRes = sfFillGapWithRests(fillModel, gaps[0].id);
  check('sfFillGapWithRests fills gap and clears duration_mismatch',
    fillRes.ok && fillRes.entry && fillRes.entry.isRest &&
    !sfAnalyzeFlags(fillModel).measures[0].findings.some(f => f.rule === 'duration_mismatch'));

  const remModel = sfCloneModel(gapModel);
  const remRes = sfRemoveGap(remModel, gaps[0].id, { forceShift: true });
  check('sfRemoveGap deletes the <forward> entry',
    remRes.ok && sfGetMeasureGaps(remModel, 0).length === 0);

  const placeGapModel = sfCloneModel(gapModel);
  const placeGapRes = sfPlaceNoteAt(placeGapModel, {
    partIndex: 0, measureIndex: 0, staff: 1, voice: '1',
    targetEntryId: gaps[0].id, editMode: 'repair',
    step: 'F', octave: 4, alter: 0, type: 'eighth', dots: 0
  });
  const remGapsAfterHalf = sfGetMeasureGaps(placeGapModel, 0);
  // Lower voice: half rest, then a one-beat gap. A quarter on beat 2 must leave beat 1 resting.
  const twoVoices = sfParseMusicXml(`<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>2</divisions><time><beats>3</beats><beat-type>4</beat-type></time></attributes>${'<note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type></note>'.repeat(6)}<backup><duration>6</duration></backup><note><rest/><duration>4</duration><voice>2</voice><type>half</type></note><forward><duration>2</duration><voice>2</voice><staff>1</staff></forward></measure></part></score-partwise>`);
  const lower = model => model.parts[0].measures[0].entries.filter(e => String(e.voice) === '2' && e.kind !== 'backup')
    .map(e => `${e.kind}@${e.onsetQ}+${e.durationDivs / model.parts[0].measures[0].divisions}`).join(' ');
  for (const editMode of ['entry', 'repair']) {
    const at = { partIndex: 0, measureIndex: 0, staff: 1, voice: '2', editMode, step: 'D', octave: 4, alter: 0, type: 'quarter' };
    const inRest = sfCloneModel(twoVoices);
    const restId = inRest.parts[0].measures[0].entries.find(e => e.kind === 'rest').id;
    const r1 = sfPlaceNoteAt(inRest, { ...at, targetEntryId: restId, atQ: 1 });
    check(`sfPlaceNoteAt starts a note on beat 2 of a half rest (${editMode})`,
      r1.ok && lower(inRest) === 'rest@0+1 note@1+1 forward@2+1', lower(inRest));
    const inGap = sfCloneModel(twoVoices);
    const gapId = sfGetMeasureGaps(inGap, 0)[0].id;
    const r2 = sfPlaceNoteAt(inGap, { ...at, type: 'eighth', targetEntryId: gapId, atQ: 2.5 });
    check(`sfPlaceNoteAt starts a note partway through a gap (${editMode})`,
      r2.ok && lower(inGap) === 'rest@0+2 forward@2+0.5 note@2.5+0.5', lower(inGap));
  }
  check('sfPlaceNoteAt inside a Freeform Repair gap keeps the leftover time as a smaller gap',
    placeGapRes.ok && placeGapRes.entry.step === 'F' &&
    remGapsAfterHalf.length === 1 && approx(remGapsAfterHalf[0].durationBeats, 0.5));
}

// ---- Choir abbreviation detection & Live Quick-Check Grouping
{
  check('sfDetectChoirPart recognizes SATB and TTBB as voice_generic',
    sfDetectChoirPart('SATB') === 'voice_generic' &&
    sfDetectChoirPart('TTBB') === 'voice_generic' &&
    sfDetectChoirPart('SSA') === 'voice_generic' &&
    sfIsKeyboardPart({ name: 'SATB', staves: 2, measures: [] }, 'auto') === false);

  const dupModel = sfParseMusicXml(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1"><attributes><divisions>2</divisions><time><beats>6</beats><beat-type>8</beat-type></time></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>3</duration><voice>1</voice><type>quarter</type>
        <time-modification><actual-notes>2</actual-notes><normal-notes>3</normal-notes></time-modification></note>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>3</duration><voice>1</voice><type>quarter</type>
        <time-modification><actual-notes>2</actual-notes><normal-notes>3</normal-notes></time-modification></note>
    </measure>
  </part>
</score-partwise>`);
  dupModel.autoRepairs = [{ kind: 'tuplet', measureIndex: 0, measureNumber: '1', detail: 'Fixed 1 duplet' }];
  const dupCards = sfBuildPageQuickChecks(dupModel, { measures: [] }, { page: 1 });
  check('sfBuildPageQuickChecks tags duplet tupletType',
    dupCards.length === 1 && dupCards[0].tupletType === 'duplet');

  const queue = [
    { id: 't1', rule: 'tuplet', tupletType: 'duplet', page: 1 },
    { id: 't2', rule: 'tuplet', tupletType: 'duplet', page: 2 },
    { id: 's1', rule: 'split_measure', page: 1 },
    { id: 's2', rule: 'split_measure', page: 2 },
    { id: 'm1', rule: 'time_sig_change', page: 1, actions: [{ primary: true, fixOp: { beats: 3, beatType: 4 } }] },
    { id: 'm2', rule: 'time_sig_change', page: 2, actions: [{ primary: true, fixOp: { beats: 3, beatType: 4 } }] }
  ];
  const gTup = sfGroupSimilarQuickChecks(queue, new Set(), queue[0]);
  check('sfGroupSimilarQuickChecks groups duplets with supportsFuturePref',
    gTup && gTup.kind === 'tuplet' && gTup.label === 'duplets (2 against 3)' && gTup.count === 2 && gTup.supportsFuturePref === true);
  const gSplit = sfGroupSimilarQuickChecks(queue, new Set(['t1', 't2']), queue[2]);
  check('sfGroupSimilarQuickChecks groups split_measure bars',
    gSplit && gSplit.kind === 'split_measure' && gSplit.count === 2);
  const gMeter = sfGroupSimilarQuickChecks(queue, new Set(['t1', 't2', 's1', 's2']), queue[4]);
  check('sfGroupSimilarQuickChecks groups matching time_sig_change bars',
    gMeter && gMeter.kind === 'time_sig_change' && gMeter.label === '3/4 bars' && gMeter.count === 2);

  // Missing/extra-beats safety: never mask duration_mismatch as tuplet or auto-accept it
  const overlapChecks = sfBuildPageQuickChecks(
    {
      autoRepairs: [
        { kind: 'tuplet', measureIndex: 0, measureNumber: '1', detail: 'tuplet' },
        { kind: 'tuplet', measureIndex: 1, measureNumber: '2', detail: 'tuplet' },
        { kind: 'tuplet', measureIndex: 2, measureNumber: '3', detail: 'tuplet' },
        { kind: 'tuplet', measureIndex: 3, measureNumber: '4', detail: 'tuplet' }
      ]
    },
    {
      measures: [
        {
          measureIndex: 3,
          measureNumber: '4',
          findings: [{ rule: 'duration_mismatch', severity: 'high', message: 'Piano adds up to 4 beats instead of 6.' }]
        }
      ]
    },
    { page: 4 }
  );
  check('sfBuildPageQuickChecks surfaces duration_mismatch ahead of 3 clean tuplets and never masks it as tuplet',
    overlapChecks.length === 3 &&
    overlapChecks[0].rule === 'duration_mismatch' &&
    overlapChecks[0].localMeasureIndex === 3 &&
    overlapChecks.filter(c => c.localMeasureIndex === 3).length === 1 &&
    overlapChecks[1].rule === 'tuplet' &&
    overlapChecks[2].rule === 'tuplet');

  const durQueue = [
    { id: 'd1', rule: 'duration_mismatch', page: 1 },
    { id: 'd2', rule: 'duration_mismatch', page: 2 },
    { id: 'd3', rule: 'duration_mismatch', page: 3 }
  ];
  const gDur = sfGroupSimilarQuickChecks(durQueue, new Set(), durQueue[0]);
  check('sfGroupSimilarQuickChecks disallows bulk confirm on duration_mismatch',
    gDur && gDur.kind === 'duration_mismatch' && gDur.allowConfirm === false);
  const silQueue = [
    { id: 'sl1', rule: 'silent_lower_staff', page: 1 },
    { id: 'sl2', rule: 'silent_lower_staff', page: 2 },
    { id: 'sl3', rule: 'silent_lower_staff', page: 3 }
  ];
  const gSil = sfGroupSimilarQuickChecks(silQueue, new Set(), silQueue[0]);
  check('sfGroupSimilarQuickChecks disallows bulk confirm on silent_lower_staff',
    gSil && gSil.kind === 'silent_lower_staff' && gSil.allowConfirm === false);

  const mappedMeta = sfMapPartialDecisionsToGlobal(
    [{ page: 1, localMeasureIndex: 2, verdict: 'confirmed', rule: 'tuplet', autoAccepted: true, question: 'Q' }],
    [{ page: 1, measureCount: 4 }],
    4
  );
  check('sfMapPartialDecisionsToGlobal preserves rule and autoAccepted',
    mappedMeta.length === 1 && mappedMeta[0].rule === 'tuplet' && mappedMeta[0].autoAccepted === true);

  const durFlagM = { findings: [{ rule: 'duration_mismatch', severity: 'high', message: '4 of 6 beats' }] };
  const cleanM = { findings: [{ rule: 'cross_part_rhythm_mismatch', advisory: true, message: 'advisory' }] };
  check('sfCanLiveDecisionConfirmMeasure blocks auto-accepted tuplet on duration_mismatch',
    sfCanLiveDecisionConfirmMeasure({ verdict: 'confirmed', rule: 'tuplet', autoAccepted: true }, durFlagM) === false);
  check('sfCanLiveDecisionConfirmMeasure blocks manual tuplet on duration_mismatch',
    sfCanLiveDecisionConfirmMeasure({ verdict: 'confirmed', rule: 'tuplet', autoAccepted: false }, durFlagM) === false);
  check('sfCanLiveDecisionConfirmMeasure blocks auto-accepted duration_mismatch',
    sfCanLiveDecisionConfirmMeasure({ verdict: 'confirmed', rule: 'duration_mismatch', autoAccepted: true }, durFlagM) === false);
  check('sfCanLiveDecisionConfirmMeasure blocks split_measure confirm on duration_mismatch',
    sfCanLiveDecisionConfirmMeasure({ verdict: 'confirmed', rule: 'split_measure', autoAccepted: false }, durFlagM) === false);
  check('sfCanLiveDecisionConfirmMeasure allows auto-accepted tuplet on clean bar',
    sfCanLiveDecisionConfirmMeasure({ verdict: 'confirmed', rule: 'tuplet', autoAccepted: true }, cleanM) === true);
  check('sfCanLiveDecisionConfirmMeasure allows explicit one-by-one duration_mismatch confirm',
    sfCanLiveDecisionConfirmMeasure({ verdict: 'confirmed', rule: 'duration_mismatch', autoAccepted: false }, durFlagM) === true);
}

// Pickup length hint + bar-1 pickup candidate detector & fix
{
  const hPickup = sfNormalizeScanHints({ pickupMode: 'pickup', pickupQ: 0.5 });
  check('sfNormalizeScanHints keeps pickupQ when pickupMode is pickup',
    hPickup.pickupMode === 'pickup' && hPickup.pickupQ === 0.5 && sfHasCustomHints(hPickup) === true);
  const hFull = sfNormalizeScanHints({ pickupMode: 'full', pickupQ: 0.5 });
  check('sfNormalizeScanHints clears pickupQ when pickupMode is not pickup',
    hFull.pickupMode === 'full' && hFull.pickupQ === null);
  const hBadQ = sfNormalizeScanHints({ pickupMode: 'pickup', pickupQ: 7 });
  check('sfNormalizeScanHints ignores unsupported pickupQ values',
    hBadQ.pickupMode === 'pickup' && hBadQ.pickupQ === null);

  const pickupXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list><score-part id="P1"><part-name>Vocal</part-name></score-part><score-part id="P2"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <note><rest measure="yes"/><duration>8</duration><voice>1</voice><type>whole</type></note>
    </measure>
    <measure number="2">
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>whole</type></note>
    </measure>
  </part>
  <part id="P2">
    <measure number="1">
      <attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type></note>
      <forward><duration>7</duration></forward>
    </measure>
    <measure number="2">
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`;
  const pickupModel = sfParseMusicXml(pickupXml);
  const cand = sfDetectPickupCandidate(pickupModel);
  check('sfDetectPickupCandidate finds 0.5-beat pickup ignoring whole-bar rest and hidden gap',
    cand !== null && approx(cand.targetQ, 0.5) && cand.hasGap === true && cand.label.includes('remove hidden gap'));

  const applied = sfApplyPickupFix(pickupModel);
  check('sfApplyPickupFix marks bar 1 implicit="yes" number="0" and removes hidden gap',
    applied.ok && applied.changed && applied.removedGaps === 1 &&
    pickupModel.parts[0].measures[0].implicit === true &&
    pickupModel.parts[0].measures[0].number === '0' &&
    pickupModel.parts[0].measures[1].number === '1' &&
    pickupModel.parts[1].measures[0].entries.every(e => e.kind !== 'forward'));
  check('sfDetectPickupCandidate returns null once bar 1 is a clean pickup',
    sfDetectPickupCandidate(pickupModel) === null);

  // Uncertain auto-filled lyrics trigger lyric_uncertain_autofill flag, omit data-uncertain on export, and clear on edit
  const uncXml = makeXml([
    '<note><pitch><step>G</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type>' +
    '<lyric number="1"><syllabic>single</syllabic><text>Sing</text></lyric></note>' +
    '<note><pitch><step>A</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type>' +
    '<lyric number="1" data-uncertain="1"><syllabic>single</syllabic><text>on</text></lyric></note>'
  ]);
  const uncModel = sfParseMusicXml(uncXml);
  const uncNotes = uncModel.parts[0].measures[0].entries.filter(e => e.kind === 'note');
  check('sfParseLyricElement parses data-uncertain="1" onto lyric.uncertain',
    uncNotes[0].lyrics[0].uncertain === false && uncNotes[1].lyrics[0].uncertain === true);
  check('sfExportMusicXml strips data-uncertain attribute from saved MusicXML',
    !sfExportMusicXml(uncModel).includes('data-uncertain'));
  const uncReport = sfAnalyzeFlags(uncModel, { instrument: 'choir' });
  const uncFindings = (uncReport.measures[0].findings || []).filter(f => f.rule === 'lyric_uncertain_autofill');
  check('sfAnalyzeFlags flags uncertain auto-filled lyric with noteId',
    uncFindings.length === 1 && uncFindings[0].noteId === uncNotes[1].id);
  const confirmRes = sfSetNoteLyric(uncModel, uncNotes[1].id, 'on', { verse: 1 });
  check('sfSetNoteLyric clears lyric.uncertain even when confirming same text',
    confirmRes.ok && confirmRes.changed && uncNotes[1].lyrics[0].uncertain === false);
  const afterReport = sfAnalyzeFlags(uncModel, { instrument: 'choir' });
  check('lyric_uncertain_autofill flag clears after editing/confirming lyric',
    (afterReport.measures[0].findings || []).filter(f => f.rule === 'lyric_uncertain_autofill').length === 0);
}

// ============================================================
// Pre-scan key/time signature hints, redundant time attrs, and bass 8vb clef cleanup
// ============================================================
{
  const h1 = sfNormalizeScanHints({ keyFifths: -2, timeSig: '2/2' });
  check('sfNormalizeScanHints promotes keyFifths/timeSig to single mode',
    h1.keyMode === 'single' && h1.keyFifths === -2 && h1.meterMode === 'single' && h1.timeSig === '2/2');
  const h2 = sfNormalizeScanHints({ keyMode: 'changes', keyFifths: -2, meterMode: 'changes', timeSig: '2/2' });
  check('sfNormalizeScanHints clears keyFifths/timeSig when mode is changes',
    h2.keyFifths === null && h2.timeSig === null);

  const cutTimeXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Voice</part-name></score-part>
    <score-part id="P2"><part-name>Piano</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>2</beats><beat-type>2</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>B</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>half</type></note>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>half</type></note>
    </measure>
    <measure number="2">
      <attributes><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>whole</type></note>
    </measure>
    <measure number="3">
      <attributes><time><beats>2</beats><beat-type>2</beat-type></time></attributes>
      <note><pitch><step>F</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>whole</type></note>
    </measure>
  </part>
  <part id="P2">
    <measure number="1">
      <attributes><divisions>2</divisions><key><fifths>-2</fifths></key><time><beats>2</beats><beat-type>2</beat-type></time><clef><sign>F</sign><line>4</line><clef-octave-change>-1</clef-octave-change></clef></attributes>
      <note><pitch><step>B</step><alter>-1</alter><octave>1</octave></pitch><duration>8</duration><voice>1</voice><type>whole</type></note>
    </measure>
    <measure number="2">
      <attributes><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <note><pitch><step>C</step><octave>2</octave></pitch><duration>8</duration><voice>1</voice><type>whole</type></note>
    </measure>
    <measure number="3">
      <attributes><time><beats>2</beats><beat-type>2</beat-type></time></attributes>
      <note><pitch><step>D</step><octave>2</octave></pitch><duration>8</duration><voice>1</voice><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`;

  const cutModel = sfParseMusicXml(cutTimeXml, { hints: { keyFifths: -2, timeSig: '2/2' } });
  const p1m = cutModel.parts[0].measures;
  const p2m = cutModel.parts[1].measures;
  check('Pre-scan timeSig 2/2 locks all measures to 2/2 without repeating hasTimeAttr after m. 1',
    p1m.every((m, idx) => m.time.beats === 2 && m.time.beatType === 2 && m.hasTimeAttr === (idx === 0)) &&
    p2m.every((m, idx) => m.time.beats === 2 && m.time.beatType === 2 && m.hasTimeAttr === (idx === 0)));
  check('Pre-scan keyFifths -2 locks all parts to -2 and reconciles unmarked B -> Bb',
    p1m.every(m => m.key.fifths === -2) &&
    p1m[0].entries.find(e => e.step === 'B').alter === -1);
  check('Spurious bass clef 8vb is normalized to standard bass clef and notes shift up 1 octave with accurate MIDI',
    p2m[0].clefs[0].sign === 'F' &&
    p2m[0].clefs[0].octaveChange === 0 &&
    p2m[0].entries.find(e => e.step === 'B').octave === 2 &&
    p2m[0].entries.find(e => e.step === 'B').midi === 46 &&
    p2m[0].entries.find(e => e.step === 'B').soundingMidi === 46 &&
    p2m[1].entries.find(e => e.step === 'C').octave === 3 &&
    p2m[1].entries.find(e => e.step === 'C').midi === 48 &&
    p2m[2].entries.find(e => e.step === 'D').octave === 3 &&
    p2m[2].entries.find(e => e.step === 'D').midi === 50);

  // Mid-piece spurious bass 8vb clef on grand staff followed by redundant standard bass clef, then a real treble clef change
  const grandBass8vbXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><key><fifths>-2</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
      <backup><duration>4</duration></backup>
      <note><pitch><step>G</step><octave>3</octave></pitch><duration>4</duration><voice>5</voice><type>whole</type><staff>2</staff></note>
    </measure>
    <measure number="2">
      <attributes><clef number="2"><sign>F</sign><line>4</line><clef-octave-change>-1</clef-octave-change></clef></attributes>
      <note><pitch><step>E</step><alter>-1</alter><octave>2</octave></pitch><duration>4</duration><voice>5</voice><type>whole</type><staff>2</staff></note>
    </measure>
    <measure number="3">
      <attributes><clef number="2"><sign>F</sign><line>4</line></clef></attributes>
      <note><pitch><step>F</step><octave>3</octave></pitch><duration>4</duration><voice>5</voice><type>whole</type><staff>2</staff></note>
    </measure>
    <measure number="4">
      <attributes><clef number="2"><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>5</voice><type>whole</type><staff>2</staff></note>
    </measure>
  </part>
</score-partwise>`;
  const gbModel = sfParseMusicXml(grandBass8vbXml);
  const gbm = gbModel.parts[0].measures;
  const ebNote = gbm[1].entries.find(e => e.kind === 'note' && e.staff === 2);
  check('Grand-staff spurious bass 8vb fixes MIDI (Eb2->Eb3=51), strips redundant follow-up bass clef, and keeps real clef change',
    ebNote.octave === 3 &&
    ebNote.midi === 51 &&
    ebNote.soundingMidi === 51 &&
    gbm[1].hasClefAttr === false &&
    gbm[2].hasClefAttr === false &&
    gbm[3].hasClefAttr === true &&
    gbm[3].clefs.find(c => c.number === 2).sign === 'G');
  const cutFlags = sfAnalyzeFlags(cutModel, {});
  check('No cross_part_signature_mismatch flags remain after pre-scan key/time lock',
    cutFlags.measures.every(m => !(m.findings || []).some(f => f.rule === 'cross_part_signature_mismatch')));
  check('sfSuggestTimeSigChanges never suggests 4/4 for complete 2/2 bars',
    sfSuggestTimeSigChanges(cutModel).length === 0);
}

// =========================================================================
// Review screen redesign (Step 1): scan-layout.js helpers & structural guards
// =========================================================================
{
  const layoutSrc = tryRead('web/scan-layout.js') || '';
  const uiSrc = readScanUiSources();
  const cssSrc = tryRead('web/scan.css') || '';
  const prevWin = globalThis.window;
  globalThis.window = globalThis.window || {};
  eval(layoutSrc);
  const L = globalThis.window.SF_LAYOUT;
  check('SF_LAYOUT global helper namespace loads cleanly', !!L && typeof L.formatAutoFixLabels === 'function');

  // 1. Auto-fix button label disambiguation
  const choirModel = {
    parts: [
      { name: 'Soprano', staves: 1, measures: [] },
      { name: 'Alto', staves: 1, measures: [] },
      { name: 'Tenor', staves: 1, measures: [] },
      { name: 'Bass', staves: 1, measures: [] }
    ]
  };
  const singleFix = L.formatAutoFixLabels(choirModel, [
    { partIndex: 1, staff: 1, voice: '1', label: 'Add half rest to finish measure' }
  ]);
  check('A rhythm fix is only a possible fix unless it says otherwise', singleFix.length === 1 && singleFix[0] === 'Possible fix: Add half rest to finish measure');
  const mixedFixes = L.formatAutoFixLabels(choirModel, ['likely', 'possible', 'certain'].map((confidence, partIndex) =>
    ({ partIndex, staff: 1, voice: '1', confidence, label: 'Add half rest to finish measure' })));
  check('Each rhythm fix is called likely or possible on its own',
    mixedFixes.join(' | ') === 'Likely fix for Soprano: add half rest | Possible fix for Alto: add half rest | Possible fix for Tenor: add half rest',
    JSON.stringify(mixedFixes));

  const multiNamed = L.formatAutoFixLabels(choirModel, [
    { partIndex: 1, staff: 1, voice: '1', label: 'Add half rest to finish measure' },
    { partIndex: 3, staff: 1, voice: '1', label: 'Add half rest to finish measure' }
  ]);
  check('Multiple auto-fixes name their parts distinctly',
    multiNamed[0] === 'Possible fix for Alto: add half rest' && multiNamed[1] === 'Possible fix for Bass: add half rest',
    JSON.stringify(multiNamed));

  const unnamedModel = {
    parts: [
      { name: 'Part 1', staves: 1, measures: [] },
      { name: 'Part 2', staves: 1, measures: [] },
      { name: '', staves: 1, measures: [] },
      { name: '', staves: 1, measures: [] }
    ]
  };
  const multiUnnamed = L.formatAutoFixLabels(unnamedModel, [
    { partIndex: 1, staff: 1, voice: '1', label: 'Add half rest to finish measure' },
    { partIndex: 3, staff: 1, voice: '1', label: 'Add half rest to finish measure' }
  ]);
  check('Unnamed/generic parts fall back to Staff N labels',
    multiUnnamed[0] === 'Possible fix for Staff 2: add half rest' && multiUnnamed[1] === 'Possible fix for Staff 4: add half rest',
    JSON.stringify(multiUnnamed));

  const pianoModel = { parts: [{ name: 'Piano', staves: 2, measures: [] }] };
  const multiPiano = L.formatAutoFixLabels(pianoModel, [
    { partIndex: 0, staff: 1, voice: '1', label: 'Add quarter rest to finish measure' },
    { partIndex: 0, staff: 2, voice: '5', label: 'Add quarter rest to finish measure' }
  ]);
  check('Grand-staff auto-fixes distinguish Treble and Bass staves',
    multiPiano[0] === 'Possible fix for Piano (Treble): add quarter rest' && multiPiano[1] === 'Possible fix for Piano (Bass): add quarter rest',
    JSON.stringify(multiPiano));

  const sameStaffVoices = L.formatAutoFixLabels(choirModel, [
    { partIndex: 0, staff: 1, voice: '1', label: 'Add quarter rest to finish measure' },
    { partIndex: 0, staff: 1, voice: '2', label: 'Add quarter rest to finish measure' }
  ]);
  check('Same-staff different-voice auto-fixes append voice numbers',
    sameStaffVoices[0] === 'Possible fix for Soprano V1: add quarter rest' && sameStaffVoices[1] === 'Possible fix for Soprano V2: add quarter rest',
    JSON.stringify(sameStaffVoices));

  // 2. Flag count labels
  check('Flag count label handles 0 flags, unresolved flags, and all checked',
    L.formatFlagCountLabel(0, 0).text === '0 flags' &&
    L.formatFlagCountLabel(2, 3).text === '2 flags left' &&
    L.formatFlagCountLabel(1, 3).text === '1 flag left' &&
    L.formatFlagCountLabel(0, 3).text === 'All 3 checked');

  // 3. Popover clamping stays on screen
  const posRightEdge = L.clampPopoverPosition(
    { left: 0, top: 0, width: 700, height: 600 },
    { left: 650, top: 60, bottom: 88 },
    260, 200, 8, 6
  );
  check('clampPopoverPosition clamps horizontally within container right edge',
    posRightEdge.left === 432 && posRightEdge.top === 94, JSON.stringify(posRightEdge));
  const posBottomEdge = L.clampPopoverPosition(
    { left: 0, top: 0, width: 700, height: 400 },
    { left: 100, top: 340, bottom: 370 },
    240, 200, 8, 6
  );
  check('clampPopoverPosition flips above anchor when clipped at bottom',
    posBottomEdge.top === 134 && posBottomEdge.left === 100, JSON.stringify(posBottomEdge));

  // 4. Loop-free pane width redraw gating
  check('shouldRedrawForWidth ignores zero-width hidden panes and <4px jitter, fires on real width delta',
    L.shouldRedrawForWidth(0, 500) === false &&
    L.shouldRedrawForWidth(500, 0) === false &&
    L.shouldRedrawForWidth(500, 502) === false &&
    L.shouldRedrawForWidth(500, 504) === true &&
    L.shouldRedrawForWidth(720, 574) === true);

  // 5. Structural guards for review controls & docked flag panel
  check('scan-ui uses two top editing rows, one bottom navigation bar, and docked flag panel',
    uiSrc.includes('sf-review-row1') &&
    uiSrc.includes('sf-review-row2') &&
    uiSrc.includes('sf-review-bottom') &&
    uiSrc.includes('id="sf-flag-panel"') &&
    uiSrc.includes('id="sf-flag-panel-close"') &&
    !uiSrc.includes('openFlagPopover') &&
    !uiSrc.includes('sf-flag-crop') &&
    !uiSrc.includes('sf-flag-pop') &&
    !uiSrc.includes('sf-flag-menu'));
  check('scan.css defines --sf-flag token, docks flag panel cleanly, and removes dead flag-pop/flag-crop CSS',
    cssSrc.includes('--sf-flag:') &&
    cssSrc.includes('.sf-flag-panel') &&
    cssSrc.includes('.sf-review-bottom') &&
    !cssSrc.includes('.sf-flag-pop') &&
    !cssSrc.includes('.sf-flag-crop'));

  if (prevWin === undefined) delete globalThis.window;
}

// =========================================================================
// Matching pages: which bars share a printed line, and how big the staves are
// =========================================================================
{
  load('web/scan-page-layout.js');
  const box = (x, y, w = 0.2, h = 0.1) => ({ page: 1, x, y, w, h });
  const hole = { page: 1 };
  const page = () => [box(.1, .1), box(.35, .1), box(.6, .1), box(.08, .3), box(.4, .3), box(.7, .3), box(.08, .5), box(.5, .5)];
  const without = (...gone) => page().map((b, i) => (gone.includes(i) ? hole : b));
  const group = (boxes, marks) => sfGroupPageLines(boxes.map((_, i) => i), boxes, marks && new Set(marks));
  const three = [[0, 1, 2], [3, 4, 5], [6, 7]];
  const same = (name, got, want) => check(`page lines: ${name}`, JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got));

  same('three clean lines', group(page()).lines, three);
  same('short pickup bar', group([box(.12, .1, .05), box(.18, .1), box(.5, .1), box(.08, .3), box(.5, .3)]).lines, [[0, 1, 2], [3, 4]]);
  same('one bar on each line', group([box(.08, .1, .8), box(.08, .3, .8), box(.12, .5, .8)]).lines, [[0], [1], [2]]);
  same('crowded lines whose boxes overlap',
    group([box(.1, .1, .2, .18), box(.5, .1, .2, .18), box(.1, .1, .2, .26), box(.5, .1, .2, .26)]).lines, [[0, 1], [2, 3]]);
  same('missing box inside a line', group(without(1)).lines, three);
  same('missing box at the end of a line', group(without(2)).lines, three);
  same('missing box at the start of a line', group(without(3)).lines, three);
  same('a whole line without boxes, with the scan\'s marks', group(without(3, 4, 5), [3, 6]).lines, three);
  same('marks alone', group([hole, hole, hole], [2]).lines, [[0, 1], [2]]);
  same('one bad box keeps the marks', group([box(.1, .1), box(1.2, .1), box(.1, .3), box(.5, .3)], [2]).lines, [[0, 1], [2, 3]]);
  same('one bad box without marks gives up', group([box(.1, .1), box(1.2, .1)]).reason, 'bad-boxes');
  same('mostly missing boxes give up', group([box(.1, .1), hole, hole, hole]).reason, 'too-few-boxes');
  same('out-of-order boxes give up', group([box(.1, .6), box(.5, .6), box(.1, .1), box(.5, .1)]).reason, 'out-of-order');
  same('a file with no page layout gives up', group([box(.1, .1), box(.5, .1), box(.1, .1), box(.5, .1)]).reason, 'flat-boxes');
  same('a page with no music', group([]).reason, 'no-music');

  const note = '<note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note>';
  const part = id => `<part id="${id}">${[0, 1, 2, 3, 4, 5, 6, 7].map(i => `<measure number="${i + 1}">${i === 3 || i === 6 ? '<print new-system="yes"/>' : ''}${i ? '' : '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>'}${note}</measure>`).join('')}</part>`;
  const score = () => sfParseMusicXml(`<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Soprano</part-name></score-part><score-part id="P2"><part-name>Alto</part-name></score-part></part-list>${part('P1')}${part('P2')}</score-partwise>`);
  const marks = m => [...sfLineStartsFromModel(m)];
  same('marks read from the score', marks(score()), [3, 6]);
  same('marks survive saving', marks(sfParseMusicXml(sfExportMusicXml(score()))), [3, 6]);
  let m = score();
  sfInsertMeasure(m, 2);
  same('marks after adding a bar', marks(m), [4, 7]);
  m = score();
  sfMergeMeasures(m, 2);
  same('marks after joining bars across lines', marks(m), [2, 5]);
  m = score();
  sfDeleteMeasure(m, 3);
  const left = page();
  left.splice(3, 1);
  same('boxes repair the mark lost with a deleted bar', sfGroupPageLines([0, 1, 2, 3, 4, 5, 6], left, sfLineStartsFromModel(m)).lines, [[0, 1, 2], [3, 4], [5, 6]]);

  // The scanner reports a piano's two staves as one tall box.
  const choirAndPiano = [{ staves: 1 }, { staves: 2 }];
  const space = sfStaffSpaceFrac([[0], [1]], [{ y: .1, h: .02 }, { y: .16, h: .075 }, { y: .5, h: .02 }, { y: .56, h: .075 }], choirAndPiano);
  check('a piano box does not shrink the notes', approx(space, 0.005), String(space));

  // Piano alone, then one singer and piano, then both singers and piano: resting singers are left off the page.
  const bars = sung => [0, 1, 2].map(i => ({ entries: [{ kind: 'note', isRest: !sung.includes(i) }] }));
  const choir = [{ staves: 1, measures: bars([1, 2]) }, { staves: 1, measures: bars([2]) }, { staves: 2, measures: bars([0, 1, 2]) }];
  const onPage = [box(.3, .1, .6, .1), box(.3, .3, .6, .2), box(.3, .6, .6, .3)];
  const staff = (y, h) => ({ x: .3, y, w: .6, h });
  const printed = [staff(.11, .08), staff(.31, .02), staff(.4, .08), staff(.61, .02), staff(.7, .02), staff(.8, .08)];
  const rows = (staffs, parts = choir) => sfPrintedStaves([[0], [1], [2]], onPage, staffs, parts);
  same('staves left out on each line', rows(printed).map(r => [...r.hide]), [[0, 1], [1], []]);
  same('staves shown on each line', rows(printed).map(r => r.shown), [[2], [0, 2], [0, 1, 2]]);
  same('every staff printed on every line', rows([...printed, staff(.2, .01), staff(.22, .01), staff(.35, .02)]), null);
  const quiet = [choir[0], { staves: 1, measures: bars([]) }, choir[2]];
  same('a resting staff that may be printed is kept', rows([staff(.11, .08), staff(.15, .01), ...printed.slice(1)], quiet).map(r => [...r.hide])[0], []);
  same('a wide blank strip beside the music is copied', sfPageSides([[0]], [staff(.1, .1)]).left, 0.3);
  same('a staff only partly found does not move the page', sfPageSides([[0]], [{ x: .5, y: .1, w: .45, h: .1 }]), null);
  const gone = [staff(.11, .08), staff(.31, .02), staff(.5, .08), ...printed.slice(3)];
  same('room for a staff the scanner missed: nothing is left out', rows(gone).map(r => [...r.hide])[1], []);
  const model = { parts: choir.map((p, i) => ({ ...p, id: `P${i}`, measures: p.measures.map((m, mi) => ({ ...m, sourceMeasureIndex: mi })) })) };
  const atOpen = sfRestingBars(model);
  model.parts[1].measures[2] = { sourceMeasureIndex: 2, entries: [] };
  same('a staff emptied by hand stays', sfPrintedStaves([[0], [1], [2]], onPage, printed, model.parts, atOpen).map(r => [...r.hide]), [[0, 1], [1], []]);
  const short = [staff(.11, .08), staff(.31, .02), staff(.4, .08), staff(.61, .02), staff(.67, .08)];
  same('a line that does not add up is placed by its bars', sfScanPagePlan(model, [0, 1, 2], onPage, short, 0.77, atOpen).bandSource === 'printed', false);
}

// Singers and instruments sorted apart by the scan stay apart, and moved bars keep their source, across a save.
{
  const bar = step => step ? `<note><pitch><step>${step}</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type></note>` : '<note><rest measure="yes"/><duration>4</duration><voice>1</voice></note>';
  const score = (ident, a = 'CD--', b = '--GA') => `<score-partwise version="3.1">${ident}<part-list><score-part id="P1"><part-name>Voice</part-name></score-part><score-part id="P2"><part-name>Flute</part-name></score-part></part-list>${[a, b].map((tune, pi) =>
    `<part id="P${pi + 1}">${[...tune].map((step, i) => `<measure number="${i + 1}">${i ? '' : '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>'}${bar(step === '-' ? '' : step)}</measure>`).join('')}</part>`).join('')}</score-partwise>`;
  const field = '<identification><miscellaneous><miscellaneous-field name="rehearsal-lines">[]</miscellaneous-field></miscellaneous></identification>';
  const sources = m => m.parts.map(p => p.measures.map(b => b.sourcePartIndex).join('')).join(' ');
  check('an ordinary split part is still joined', sfParseMusicXml(score('')).parts.length === 1);
  const kept = sfParseMusicXml(score(field));
  check('lines the scan sorted apart are not joined', kept.parts.length === 2);
  check('and stay apart after saving', sfParseMusicXml(sfExportMusicXml(kept)).parts.length === 2);
  for (const [name, ident] of [['marked', field], ['no header', ''], ['empty header', '<identification/>'], ['composer', '<identification><creator type="composer">A</creator></identification><defaults/>']]) {
    const m = sfParseMusicXml(score(ident, 'CDEF', 'GABC'));
    [m.parts[0].measures[2], m.parts[1].measures[2]].forEach((b, i) => { b.sourcePartIndex = 1 - i; });
    const xml = sfExportMusicXml(m), back = sfParseMusicXml(xml);
    check(`moved bars remember their scanned line after saving (${name})`, sources(back) === '0010 1101', sources(back));
    check(`one header note only (${name})`, xml.split('rehearsal-lines').length === 2 && xml.split('<identification').length === 2 && xml.indexOf('<identification') < xml.indexOf('<part-list'));
    back.parts.forEach((p, pi) => p.measures.forEach(b => { b.sourcePartIndex = pi; }));
    check(`and moving them back clears it (${name})`, sources(sfParseMusicXml(sfExportMusicXml(back))) === '0000 1111');
  }
}

// Drive microtask queue in JSC so async assertions complete before final status & exit code
if (typeof drainMicrotasks === 'function') drainMicrotasks();

print(`scan-test: ${passed} passed, ${failed} failed`);
if (!asyncDone) {
  throw new Error('scan-test async assertions did not complete');
}
if (failed > 0) {
  throw new Error(`scan-test failed (${failed} failures)`);
}
