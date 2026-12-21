'use strict';
// Automated tests for Scan & Fix lyric entry helpers and sfInsertBefore.
// Runs under macOS JavaScriptCore with zero external dependencies:
//   /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc tests/scan-lyrics-test.js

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

print('==== scan-lyrics-test');

load('web/scan-model.js');

const SAMPLE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list>
    <score-part id="P1"><part-name>Soprano</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>2</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note>
        <pitch><step>C</step><octave>5</octave></pitch>
        <duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff>
      </note>
      <note>
        <rest/>
        <duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff>
      </note>
      <note>
        <grace/>
        <pitch><step>D</step><octave>5</octave></pitch>
        <voice>1</voice><type>eighth</type><staff>1</staff>
      </note>
      <note>
        <pitch><step>E</step><octave>5</octave></pitch>
        <duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff>
      </note>
      <note>
        <chord/>
        <pitch><step>C</step><octave>5</octave></pitch>
        <duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff>
      </note>
      <note>
        <cue/>
        <pitch><step>F</step><octave>5</octave></pitch>
        <duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff>
      </note>
    </measure>
    <measure number="2">
      <note>
        <rest measure="yes"/>
        <duration>8</duration><voice>1</voice><type>whole</type><staff>1</staff>
      </note>
    </measure>
    <measure number="3">
      <note>
        <pitch><step>G</step><octave>4</octave></pitch>
        <duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff>
      </note>
      <note>
        <pitch><step>A</step><octave>4</octave></pitch>
        <duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff>
      </note>
      <note>
        <pitch><step>B</step><octave>4</octave></pitch>
        <duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff>
      </note>
      <note>
        <pitch><step>C</step><octave>5</octave></pitch>
        <duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff>
      </note>
    </measure>
  </part>
</score-partwise>`;

function notesIn(m, pi, mi) {
  return m.parts[pi].measures[mi].entries.filter(e => e.kind === 'note' || e.kind === 'rest');
}

// 1. Exported helpers exist
for (const fn of [
  'sfInsertBefore',
  'sfGetAdjacentLyricNoteId',
  'sfGetAdjacentMeasureLyricNoteId',
  'sfGetNoteLyricInfo',
  'sfNormalizeVerseSyllabics',
  'sfSetLyricMelisma',
  'sfPasteLyricsFromNote'
]) {
  check(`helper exists: ${fn}`, typeof globalThis[fn] === 'function');
}

// 2. sfGetAdjacentLyricNoteId (skips rests, chord tones, grace, cue; crosses measures; stops at ends)
{
  const model = sfParseMusicXml(SAMPLE_XML);
  const m1 = notesIn(model, 0, 0);
  // m1: [0]=C5, [1]=rest, [2]=grace D5, [3]=E5 (chord head), [4]=chord C5, [5]=cue F5
  const m3 = notesIn(model, 0, 2);
  // m3: [0]=G4, [1]=A4, [2]=B4, [3]=C5

  check('adjacent forward skips rest and grace to chord head E5',
    sfGetAdjacentLyricNoteId(model, m1[0].id, 1) === m1[3].id);
  check('adjacent forward skips chord tone and cue and empty measure 2 to m3 G4',
    sfGetAdjacentLyricNoteId(model, m1[3].id, 1) === m3[0].id);
  check('adjacent backward from m3 G4 skips m2 rest, cue, chord tone to E5',
    sfGetAdjacentLyricNoteId(model, m3[0].id, -1) === m1[3].id);
  check('adjacent backward from E5 skips grace and rest to C5',
    sfGetAdjacentLyricNoteId(model, m1[3].id, -1) === m1[0].id);
  check('adjacent backward at start returns null',
    sfGetAdjacentLyricNoteId(model, m1[0].id, -1) === null);
  check('adjacent forward at end returns null',
    sfGetAdjacentLyricNoteId(model, m3[3].id, 1) === null);
  check('adjacent from chord tone finds next sung note cleanly',
    sfGetAdjacentLyricNoteId(model, m1[4].id, 1) === m3[0].id);
}

// 3. sfGetAdjacentMeasureLyricNoteId (forward & backward, skips rest-only measure 2)
{
  const model = sfParseMusicXml(SAMPLE_XML);
  const m1 = notesIn(model, 0, 0);
  const m3 = notesIn(model, 0, 2);

  check('measure forward from m1 skips rest-only m2 to m3 first sung note',
    sfGetAdjacentMeasureLyricNoteId(model, m1[0].id, 1) === m3[0].id);
  check('measure forward from mid-measure m1 also jumps to m3 first sung note',
    sfGetAdjacentMeasureLyricNoteId(model, m1[3].id, 1) === m3[0].id);
  check('measure backward from m3 A4 skips rest-only m2 to m1 first sung note',
    sfGetAdjacentMeasureLyricNoteId(model, m3[1].id, -1) === m1[0].id);
  check('measure backward from m1 returns null',
    sfGetAdjacentMeasureLyricNoteId(model, m1[0].id, -1) === null);
  check('measure forward from m3 returns null',
    sfGetAdjacentMeasureLyricNoteId(model, m3[0].id, 1) === null);
}

// 4. sfSetNoteLyric + sfGetNoteLyricInfo (verses sorted numerically, hyphen vs extend, literal, empty removal)
{
  const model = sfParseMusicXml(SAMPLE_XML);
  const m3 = notesIn(model, 0, 2);

  const r10 = sfSetNoteLyric(model, m3[0].id, 'VerseTen', { verse: 10 });
  const r2 = sfSetNoteLyric(model, m3[0].id, 'Glo-', { verse: 2, hyphen: true, extend: true });
  const r1 = sfSetNoteLyric(model, m3[0].id, 'La', { verse: 1, extend: true });
  check('sfSetNoteLyric sorts lyrics numerically (1, 2, 10)',
    r10.ok && r2.ok && r1.ok &&
    m3[0].lyrics.map(l => l.number).join(',') === '1,2,10');

  const info1 = sfGetNoteLyricInfo(m3[0], 1);
  check('sfGetNoteLyricInfo returns text, syllabic, extend, hasHyphen for verse 1',
    info1.text === 'La' && info1.syllabic === 'single' && info1.extend === true && info1.hasHyphen === false);

  const info2 = sfGetNoteLyricInfo(m3[0], 2);
  check('hyphen forces extend=false',
    info2.text === 'Glo' && info2.syllabic === 'begin' && info2.hasHyphen === true && info2.extend === false);

  const infoMissing = sfGetNoteLyricInfo(m3[0], 5);
  check('missing verse returns empty lyric info',
    infoMissing.text === '' && infoMissing.syllabic === null && infoMissing.extend === false && infoMissing.hasHyphen === false);

  // Non-breaking space preserved
  sfSetNoteLyric(model, m3[1].id, 'O\u00A0lord', { verse: 1 });
  check('non-breaking space preserved in lyric text',
    sfGetNoteLyricInfo(m3[1], 1).text === 'O\u00A0lord');

  // Empty removal removes only target verse
  const del2 = sfSetNoteLyric(model, m3[0].id, '   ', { verse: 2 });
  check('empty string removes only target verse',
    del2.ok && del2.changed &&
    sfGetNoteLyricInfo(m3[0], 2).text === '' &&
    sfGetNoteLyricInfo(m3[0], 1).text === 'La' &&
    sfGetNoteLyricInfo(m3[0], 10).text === 'VerseTen');

  // Literal whitespace is preserved rather than deleted
  const lit = sfSetNoteLyric(model, m3[2].id, ' ', { verse: 1, literal: true });
  check('literal flag keeps whitespace text without removing',
    lit.ok && lit.changed && sfGetNoteLyricInfo(m3[2], 1).text === ' ');
}

// 5. sfNormalizeVerseSyllabics (single, begin/end, begin/middle/end)
{
  const model = sfParseMusicXml(SAMPLE_XML);
  const m3 = notesIn(model, 0, 2);

  sfSetNoteLyric(model, m3[0].id, 'Hal', { verse: 1, hyphen: true, skipNormalize: true });
  sfSetNoteLyric(model, m3[1].id, 'le', { verse: 1, hyphen: true, skipNormalize: true });
  sfSetNoteLyric(model, m3[2].id, 'lu', { verse: 1, hyphen: true, skipNormalize: true });
  sfSetNoteLyric(model, m3[3].id, 'iah', { verse: 1, hyphen: false, skipNormalize: true });
  sfNormalizeVerseSyllabics(model, 0, 1, '1', 1);

  check('normalize produces begin/middle/middle/end chain',
    sfGetNoteLyricInfo(m3[0], 1).syllabic === 'begin' &&
    sfGetNoteLyricInfo(m3[1], 1).syllabic === 'middle' &&
    sfGetNoteLyricInfo(m3[2], 1).syllabic === 'middle' &&
    sfGetNoteLyricInfo(m3[3], 1).syllabic === 'end');

  // Break chain in middle
  sfSetNoteLyric(model, m3[1].id, 'le', { verse: 1, hyphen: false });
  check('removing hyphen re-normalizes begin/end + begin/end',
    sfGetNoteLyricInfo(m3[0], 1).syllabic === 'begin' &&
    sfGetNoteLyricInfo(m3[1], 1).syllabic === 'end' &&
    sfGetNoteLyricInfo(m3[2], 1).syllabic === 'begin' &&
    sfGetNoteLyricInfo(m3[3], 1).syllabic === 'end');

  // Clearing predecessor turns lone word into single
  sfSetNoteLyric(model, m3[0].id, '', { verse: 1 });
  check('clearing begin note normalizes following note to single',
    sfGetNoteLyricInfo(m3[1], 1).syllabic === 'single');
}

// 6. sfSetLyricMelisma (clears target, extends previous sung note in same verse)
{
  const model = sfParseMusicXml(SAMPLE_XML);
  const m3 = notesIn(model, 0, 2);

  sfSetNoteLyric(model, m3[0].id, 'A', { verse: 1 });
  sfSetNoteLyric(model, m3[0].id, 'V2', { verse: 2 });
  sfSetNoteLyric(model, m3[2].id, 'old', { verse: 1 });

  const mel = sfSetLyricMelisma(model, m3[2].id, 1);
  check('sfSetLyricMelisma clears target and extends previous sung note in verse 1',
    mel.ok && mel.changed && mel.extendedEntryId === m3[0].id &&
    sfGetNoteLyricInfo(m3[2], 1).text === '' &&
    sfGetNoteLyricInfo(m3[0], 1).extend === true &&
    sfGetNoteLyricInfo(m3[0], 2).extend === false);

  // If preceding note had a hyphen, melisma clears hyphen so !hyphen holds
  sfSetNoteLyric(model, m3[1].id, 'men-', { verse: 1, hyphen: true });
  const mel2 = sfSetLyricMelisma(model, m3[2].id, 1);
  check('sfSetLyricMelisma honors !hyphen semantics on previous note',
    mel2.ok && mel2.extendedEntryId === m3[1].id &&
    sfGetNoteLyricInfo(m3[1], 1).hasHyphen === false &&
    sfGetNoteLyricInfo(m3[1], 1).extend === true);
}

// 7. sfPasteLyricsFromNote (whitespace + hyphens + trailing _ + standalone _ + counts/ids)
{
  const model = sfParseMusicXml(SAMPLE_XML);
  const m3 = notesIn(model, 0, 2);

  const res = sfPasteLyricsFromNote(model, m3[0].id, 'Al-le_ _ lu-ia', 1);
  check('sfPasteLyricsFromNote returns ok/changed/count/lastEntryId/nextEntryId',
    res.ok && res.changed && res.count === 4 &&
    res.lastEntryId === m3[3].id && res.nextEntryId === null,
    JSON.stringify(res));
  check('paste handles hyphens, trailing _, standalone _, and final normalization',
    sfGetNoteLyricInfo(m3[0], 1).text === 'Al' &&
    sfGetNoteLyricInfo(m3[0], 1).syllabic === 'begin' &&
    sfGetNoteLyricInfo(m3[1], 1).text === 'le' &&
    sfGetNoteLyricInfo(m3[1], 1).hasHyphen === false &&
    sfGetNoteLyricInfo(m3[1], 1).extend === true &&
    sfGetNoteLyricInfo(m3[2], 1).text === '' &&
    sfGetNoteLyricInfo(m3[3], 1).text === 'lu' &&
    sfGetNoteLyricInfo(m3[3], 1).syllabic === 'begin');

  // Paste preserves non-breaking hyphen & non-breaking space
  const model2 = sfParseMusicXml(SAMPLE_XML);
  const n3 = notesIn(model2, 0, 2);
  const res2 = sfPasteLyricsFromNote(model2, n3[0].id, 'well\u2011done O\u00A0joy', 2);
  check('paste preserves non-breaking hyphen and non-breaking space',
    res2.ok && res2.count === 2 &&
    res2.lastEntryId === n3[1].id && res2.nextEntryId === n3[2].id &&
    sfGetNoteLyricInfo(n3[0], 2).text === 'well\u2011done' &&
    sfGetNoteLyricInfo(n3[1], 2).text === 'O\u00A0joy');

  // Empty paste fails gracefully
  const emptyRes = sfPasteLyricsFromNote(model2, n3[0].id, '   ', 1);
  check('empty paste returns ok:false count:0',
    emptyRes.ok === false && emptyRes.changed === false && emptyRes.count === 0);
}

// 8. sfInsertBefore (beat 1, chord tone walks to chord head, default rest undotted, sole full rest)
{
  const model = sfParseMusicXml(SAMPLE_XML);
  const m1 = notesIn(model, 0, 0);

  // Insert rest before beat 1 (dotted note should still default rest to undotted)
  m1[0].dots = 1;
  m1[0].durationQ = 1.5;
  m1[0].durationDivs = 3;
  const beforeBeat1 = sfInsertBefore(model, m1[0].id, 'rest');
  check('sfInsertBefore inserts undotted rest at beat 1 (onsetQ === 0)',
    beforeBeat1.ok && beforeBeat1.changed && beforeBeat1.entry.isRest &&
    beforeBeat1.entry.dots === 0 && approx(beforeBeat1.entry.onsetQ, 0));
  const afterBeat1Notes = notesIn(model, 0, 0);
  check('original beat 1 note shifts after inserted rest',
    afterBeat1Notes[0].id === beforeBeat1.entry.id && afterBeat1Notes[1].id === m1[0].id &&
    approx(afterBeat1Notes[1].onsetQ, 1));

  // Insert note before a chord tone (m1[4] is chord C5 belonging to E5 m1[3])
  const chordToneId = m1[4].id;
  const chordHeadId = m1[3].id;
  const beforeChord = sfInsertBefore(model, chordToneId, 'note', { type: 'eighth', step: 'D', octave: 5 });
  const m1Now = notesIn(model, 0, 0);
  const insIdx = m1Now.findIndex(e => e.id === beforeChord.entry.id);
  const headIdx = m1Now.findIndex(e => e.id === chordHeadId);
  const toneIdx = m1Now.findIndex(e => e.id === chordToneId);
  check('sfInsertBefore chord tone walks to chord head without splitting chord',
    beforeChord.ok && beforeChord.changed &&
    insIdx >= 0 && headIdx === insIdx + 1 && toneIdx === headIdx + 1 &&
    m1Now[headIdx].isChord !== true && m1Now[toneIdx].isChord === true);

  // Sole full rest (measure 2): inserting rest replaces at beat 1 with remainder rests
  const m2 = notesIn(model, 0, 1);
  const beforeFullRest = sfInsertBefore(model, m2[0].id, 'rest', { type: 'quarter' });
  const m2Now = notesIn(model, 0, 1);
  const totalQ = m2Now.reduce((s, e) => s + (e.durationQ || 0), 0);
  check('sfInsertBefore on sole full rest decomposes cleanly from beat 1',
    beforeFullRest.ok && beforeFullRest.changed &&
    beforeFullRest.entry.type === 'quarter' &&
    approx(beforeFullRest.entry.onsetQ, 0) &&
    approx(totalQ, 4) &&
    m2Now.length >= 2);

  // Sole full rest inserting a note places note at beat 1
  const modelNote = sfParseMusicXml(SAMPLE_XML);
  const m2Note = notesIn(modelNote, 0, 1);
  const noteOnFull = sfInsertBefore(modelNote, m2Note[0].id, 'note', { type: 'quarter', step: 'G', octave: 4 });
  const m2NoteNow = notesIn(modelNote, 0, 1);
  check('sfInsertBefore note on sole full rest places note at beat 1',
    noteOnFull.ok && noteOnFull.changed &&
    !m2NoteNow[0].isRest && m2NoteNow[0].step === 'G' && approx(m2NoteNow[0].onsetQ, 0));
}

print(`scan-lyrics-test: ${passed} passed, ${failed} failed`);
if (failed > 0) throw new Error(`${failed} scan-lyrics-test check(s) failed`);
