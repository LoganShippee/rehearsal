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

load('tests/load-scan-model.js');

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

// 9. Matching-rhythm vocal-part lyric propagation & Vision agreement checks
{
  const SATB_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list>
    <score-part id="P1"><part-name>Soprano</part-name></score-part>
    <score-part id="P2"><part-name>Alto</part-name></score-part>
    <score-part id="P3"><part-name>Tenor</part-name></score-part>
    <score-part id="P4"><part-name>Bass</part-name></score-part>
    <score-part id="P5"><part-name>Piano</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
      <note><pitch><step>F</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
    </measure>
    <measure number="2">
      <note><pitch><step>G</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>half</type><staff>1</staff></note>
      <note><pitch><step>F</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
    </measure>
  </part>
  <part id="P2">
    <measure number="1">
      <attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
      <note><pitch><step>B</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
    </measure>
    <measure number="2">
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>half</type><staff>1</staff></note>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
    </measure>
  </part>
  <part id="P3">
    <measure number="1">
      <attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <note><pitch><step>G</step><octave>3</octave></pitch><duration>4</duration><voice>1</voice><type>half</type><staff>1</staff></note>
      <note><pitch><step>A</step><octave>3</octave></pitch><duration>4</duration><voice>1</voice><type>half</type><staff>1</staff></note>
    </measure>
    <measure number="2">
      <note><pitch><step>G</step><octave>3</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff><tie type="start"/></note>
      <note><pitch><step>G</step><octave>3</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff><tie type="stop"/></note>
      <note><pitch><step>F</step><octave>3</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
      <note><pitch><step>E</step><octave>3</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
    </measure>
  </part>
  <part id="P4">
    <measure number="1">
      <attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
      <note><pitch><step>G</step><octave>2</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
      <note><pitch><step>F</step><octave>2</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
    </measure>
    <measure number="2">
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration><voice>1</voice><type>half</type><staff>1</staff></note>
      <note><pitch><step>G</step><octave>2</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
    </measure>
  </part>
  <part id="P5">
    <measure number="1">
      <attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
      <note><pitch><step>F</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
    </measure>
    <measure number="2">
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>half</type><staff>1</staff></note>
      <note><pitch><step>F</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
    </measure>
  </part>
</score-partwise>`;

  // 9a. Incomplete measure does NOT propagate; complete measure fills matching vocal parts & skips Tenor (diff rhythm) + Piano
  const satb = sfParseMusicXml(SATB_XML);
  const s1 = notesIn(satb, 0, 0);
  sfSetNoteLyric(satb, s1[0].id, 'Hal', { verse: 1, hyphen: true });
  sfSetNoteLyric(satb, s1[1].id, 'le', { verse: 1, hyphen: true });
  const inc = sfPropagateMeasureLyricsToMatchingParts(satb, 0, 0, { verse: 1 });
  check('incomplete measure does not propagate', inc.ok && !inc.changed && inc.filledParts.length === 0);

  sfSetNoteLyric(satb, s1[2].id, 'lu', { verse: 1, hyphen: true });
  sfSetNoteLyric(satb, s1[3].id, 'jah', { verse: 1 });
  const prop = sfPropagateMeasureLyricsToMatchingParts(satb, 0, 0, { verse: 1 });
  check('complete measure fills Alto & Bass, skips Tenor and Piano',
    prop.ok && prop.changed &&
    prop.filledParts.map(p => p.name).join(',') === 'Alto,Bass',
    JSON.stringify(prop.filledParts));
  check('Alto receives Hal-le-lu-jah with begin/middle/middle/end',
    notesIn(satb, 1, 0).map(n => sfGetNoteLyricInfo(n, 1).text).join('-') === 'Hal-le-lu-jah' &&
    notesIn(satb, 1, 0).map(n => sfGetNoteLyricInfo(n, 1).syllabic).join(',') === 'begin,middle,middle,end');
  check('Tenor (different rhythm) and Piano remain empty',
    notesIn(satb, 2, 0).every(n => !sfGetNoteLyricInfo(n, 1).text) &&
    notesIn(satb, 4, 0).every(n => !sfGetNoteLyricInfo(n, 1).text));

  const edited = sfParseMusicXml(SATB_XML);
  const source = notesIn(edited, 0, 0);
  const alto = notesIn(edited, 1, 0);
  const bass = notesIn(edited, 3, 0);
  const editWord = (index, text, opts = {}) => {
    const noteId = source[index].id;
    const previous = sfGetNoteLyricInfo(source[index], 1);
    sfSetNoteLyric(edited, noteId, text, { verse: 1 });
    return sfPropagateMeasureLyricsToMatchingParts(edited, 0, 0, {
      verse: 1, requireComplete: false, edit: { noteId, previous }, ...opts
    });
  };
  sfSetNoteLyric(edited, bass[0].id, 'Dawn', { verse: 1 });
  sfSetNoteLyric(edited, alto[0].id, 'Morning', { verse: 2 });
  check('A single word fills an empty matching part before the bar is complete',
    editWord(0, 'Nite').filledParts.map(p => p.name).join(',') === 'Alto' &&
    sfGetNoteLyric(alto[0], 1) === 'Nite' && sfGetNoteLyric(bass[0], 1) === 'Dawn' &&
    sfGetNoteLyric(alto[0], 2) === 'Morning');
  check('A correction replaces a shared old word even when OCR still suggests the old text',
    editWord(0, 'Night', { lookupVision: () => ({ text: 'Nite' }) }).changed &&
    sfGetNoteLyric(alto[0], 1) === 'Night' && sfGetNoteLyric(bass[0], 1) === 'Dawn');
  check('New syllables continue filling a shared line without touching a different line',
    editWord(1, 'falls').filledParts.map(p => p.name).join(',') === 'Alto' &&
    sfGetNoteLyric(alto[1], 1) === 'falls' && !sfGetNoteLyric(bass[1], 1) &&
    !sfGetNoteLyric(alto[2], 1));
  check('Erasing a word clears the matching word in Alto without touching Bass or verse 2',
    editWord(0, '').filledParts.map(p => p.name).join(',') === 'Alto' &&
    sfGetNoteLyric(alto[0], 1) === '' && sfGetNoteLyric(bass[0], 1) === 'Dawn' &&
    sfGetNoteLyric(alto[0], 2) === 'Morning');

  // 9a2. Loose OCR cross-part sync: punctuation, case, hyphen, 1-typo/2-typo, uncertain, blank slot, clearing, and safety
  {
    const ocrModel = sfParseMusicXml(SATB_XML);
    const os = notesIn(ocrModel, 0, 0);
    const oa = notesIn(ocrModel, 1, 0);
    const ob = notesIn(ocrModel, 3, 0);
    // Soprano has rough OCR; Alto has slightly different rough OCR (case, punctuation, missing hyphen, OCR typos);
    // Bass has genuinely different text.
    sfSetNoteLyric(ocrModel, os[0].id, 'Hal', { verse: 1, hyphen: true });
    sfSetNoteLyric(ocrModel, os[1].id, 'le', { verse: 1, hyphen: true });
    sfSetNoteLyric(ocrModel, os[2].id, 'lu', { verse: 1, hyphen: true });
    sfSetNoteLyric(ocrModel, os[3].id, 'jah,', { verse: 1 });
    sfSetNoteLyric(ocrModel, oa[0].id, 'Ha1', { verse: 1, hyphen: false });
    sfSetNoteLyric(ocrModel, oa[1].id, '1e', { verse: 1, hyphen: true });
    sfSetNoteLyric(ocrModel, oa[2].id, 'lu', { verse: 1, hyphen: true });
    sfSetNoteLyric(ocrModel, oa[3].id, 'IAH', { verse: 1 });
    sfSetNoteLyric(ocrModel, ob[0].id, 'Glo', { verse: 1, hyphen: true });
    sfSetNoteLyric(ocrModel, ob[1].id, 'ri', { verse: 1, hyphen: true });
    sfSetNoteLyric(ocrModel, ob[2].id, 'a', { verse: 1 });
    sfSetNoteLyric(ocrModel, ob[3].id, 'now', { verse: 1 });

    const editOcr = (idx, text, opts = {}) => {
      const noteId = os[idx].id;
      const previous = sfGetNoteLyricInfo(os[idx], 1);
      sfSetNoteLyric(ocrModel, noteId, text, { verse: 1, ...opts });
      return sfPropagateMeasureLyricsToMatchingParts(ocrModel, 0, 0, {
        verse: 1, requireComplete: false, edit: { noteId, previous }
      });
    };

    const r0 = editOcr(0, 'Al', { hyphen: true });
    check('1-typo + hyphen mismatch in Alto updates on Soprano edit while Bass is untouched',
      r0.changed && r0.filledParts.map(p => p.name).join(',') === 'Alto' &&
      sfGetNoteLyricInfo(oa[0], 1).text === 'Al' && sfGetNoteLyricInfo(oa[0], 1).hasHyphen === true &&
      sfGetNoteLyricInfo(ob[0], 1).text === 'Glo',
      JSON.stringify({ r0, alto: sfGetNoteLyricInfo(oa[0], 1), bass: sfGetNoteLyricInfo(ob[0], 1) }));

    const r3 = editOcr(3, 'ia');
    check('case + punctuation + 1-typo diff ("jah," vs "IAH") propagates cleanly',
      r3.changed && sfGetNoteLyricInfo(oa[3], 1).text === 'ia' && sfGetNoteLyricInfo(ob[3], 1).text === 'now');

    // Clear a lyric with rough OCR in target ("1e" when clearing "le")
    const rClear = editOcr(1, '');
    check('clearing a word propagates across rough OCR match ("le" vs "1e") and leaves Bass intact',
      rClear.changed && sfGetNoteLyricInfo(oa[1], 1).text === '' && sfGetNoteLyricInfo(ob[1], 1).text === 'ri');

    // Re-fill the blank slot in Alto while other syllables loosely agree
    const rRefill = editOcr(1, 'le', { hyphen: true });
    check('filling a blank slot in an OCR-populated matching bar updates Alto only',
      rRefill.changed && rRefill.filledParts.map(p => p.name).join(',') === 'Alto' &&
      sfGetNoteLyricInfo(oa[1], 1).text === 'le' && sfGetNoteLyricInfo(ob[1], 1).text === 'ri');

    // Uncertain lyric close to edited word (even if Soprano had unrelated old text)
    const uModel = sfParseMusicXml(SATB_XML);
    const us = notesIn(uModel, 0, 0);
    const ua = notesIn(uModel, 1, 0);
    const ub = notesIn(uModel, 3, 0);
    sfSetNoteLyric(uModel, us[0].id, 'xyz', { verse: 1 });
    sfSetNoteLyric(uModel, ua[0].id, 'pr1se', { verse: 1 });
    ua[0].lyrics[0].uncertain = true;
    sfSetNoteLyric(uModel, ub[0].id, 'Amen', { verse: 1 });
    ub[0].lyrics[0].uncertain = true;
    const prevU = sfGetNoteLyricInfo(us[0], 1);
    sfSetNoteLyric(uModel, us[0].id, 'praise', { verse: 1 });
    const ru = sfPropagateMeasureLyricsToMatchingParts(uModel, 0, 0, {
      verse: 1, requireComplete: false, edit: { noteId: us[0].id, previous: prevU }
    });
    check('data-uncertain="1" target close to edited word updates and clears uncertain; unrelated uncertain word stays safe',
      ru.changed && ru.filledParts.map(p => p.name).join(',') === 'Alto' &&
      sfGetNoteLyricInfo(ua[0], 1).text === 'praise' && sfGetNoteLyricInfo(ua[0], 1).uncertain === false &&
      sfGetNoteLyricInfo(ub[0], 1).text === 'Amen' && sfGetNoteLyricInfo(ub[0], 1).uncertain === true,
      JSON.stringify({ ru, alto: sfGetNoteLyricInfo(ua[0], 1), bass: sfGetNoteLyricInfo(ub[0], 1) }));

    // 2-typo diff for len >= 4 ("Night" vs "Mght") propagates; distinct short words ("to" vs "do") and
    // coincidental 1-edit words in a genuinely different bar ("sing" vs "ring") NEVER overwrite!
    const safeModel = sfParseMusicXml(SATB_XML);
    const ss = notesIn(safeModel, 0, 0);
    const sa = notesIn(safeModel, 1, 0);
    const sb = notesIn(safeModel, 3, 0);
    ['We', 'sing', 'to', 'Night'].forEach((w, i) => sfSetNoteLyric(safeModel, ss[i].id, w, { verse: 1 }));
    ['We', 'sing', 'to', 'Mght'].forEach((w, i) => sfSetNoteLyric(safeModel, sa[i].id, w, { verse: 1 }));
    ['They', 'ring', 'do', 'Dawn'].forEach((w, i) => sfSetNoteLyric(safeModel, sb[i].id, w, { verse: 1 }));
    const prevN = sfGetNoteLyricInfo(ss[3], 1);
    sfSetNoteLyric(safeModel, ss[3].id, 'Light', { verse: 1 });
    const rLen4 = sfPropagateMeasureLyricsToMatchingParts(safeModel, 0, 0, {
      verse: 1, requireComplete: false, edit: { noteId: ss[3].id, previous: prevN }
    });
    check('len>=4 within edit distance 2 ("Night" vs "Mght") syncs to Alto, never Bass',
      rLen4.changed && sfGetNoteLyricInfo(sa[3], 1).text === 'Light' && sfGetNoteLyricInfo(sb[3], 1).text === 'Dawn');

    const prevSing = sfGetNoteLyricInfo(ss[1], 1);
    sfSetNoteLyric(safeModel, ss[1].id, 'praise', { verse: 1 });
    const rDiffPhrase = sfPropagateMeasureLyricsToMatchingParts(safeModel, 0, 0, {
      verse: 1, requireComplete: false, edit: { noteId: ss[1].id, previous: prevSing }
    });
    check('coincidental 1-edit word ("sing" vs "ring") inside a different phrase in Bass is NEVER overwritten',
      rDiffPhrase.filledParts.map(p => p.name).join(',') === 'Alto' &&
      sfGetNoteLyricInfo(sa[1], 1).text === 'praise' && sfGetNoteLyricInfo(sb[1], 1).text === 'ring');

    // Even in a lone 1-filled-slot bar, distinct 2-letter words ("to" vs "do") do NOT match
    const shortModel = sfParseMusicXml(SATB_XML);
    const shs = notesIn(shortModel, 0, 0);
    const sha = notesIn(shortModel, 1, 0);
    sfSetNoteLyric(shortModel, shs[0].id, 'to', { verse: 1 });
    sfSetNoteLyric(shortModel, sha[0].id, 'do', { verse: 1 });
    const prevTo = sfGetNoteLyricInfo(shs[0], 1);
    sfSetNoteLyric(shortModel, shs[0].id, 'so', { verse: 1 });
    const rShort = sfPropagateMeasureLyricsToMatchingParts(shortModel, 0, 0, {
      verse: 1, requireComplete: false, edit: { noteId: shs[0].id, previous: prevTo }
    });
    check('distinct 2-letter words ("to" vs "do") never overwrite each other',
      !rShort.filledParts.some(p => p.name === 'Alto') && sfGetNoteLyricInfo(sha[0], 1).text === 'do');
  }

  // Reliable variants survive both individual edits and bulk copying.
  {
    const model = sfParseMusicXml(SATB_XML);
    const source = notesIn(model, 0, 0);
    const target = notesIn(model, 1, 0);
    sfSetNoteLyric(model, source[0].id, 'star', { verse: 1 });
    sfSetNoteLyric(model, target[0].id, 'stay', { verse: 1 });
    for (const text of ['shine', '']) {
      sfSetNoteLyric(model, source[0].id, 'star', { verse: 1 });
      const previous = sfGetNoteLyricInfo(source[0], 1);
      sfSetNoteLyric(model, source[0].id, text, { verse: 1 });
      sfPropagateMeasureLyricsToMatchingParts(model, 0, 0, {
        verse: 1, requireComplete: false, edit: { noteId: source[0].id, previous }
      });
      check(`editing a lone similar word to "${text}" preserves the other part's word`,
        sfGetNoteLyricInfo(target[0], 1).text === 'stay');
    }
    ['We', 'sing', 'for', 'freedom'].forEach((word, i) => sfSetNoteLyric(model, source[i].id, word, { verse: 1 }));
    ['We', 'sing', 'with', 'joy'].forEach((word, i) => sfSetNoteLyric(model, target[i].id, word, { verse: 1 }));
    sfPropagateMeasureLyricsToMatchingParts(model, 0, 0, { verse: 1 });
    check('copying a partially shared phrase preserves the existing different phrase',
      target.map(note => sfGetNoteLyricInfo(note, 1).text).join(' ') === 'We sing with joy');
  }

  // 9a3. Sync still works when a later note in the phrase is blank (sfPlanLyricShift returns a plan)
  {
    load('web/scan-lyric-shift.js');
    const shiftModel = sfParseMusicXml(SATB_XML);
    const smS = notesIn(shiftModel, 0, 0);
    const smA = notesIn(shiftModel, 1, 0);
    const smS2 = notesIn(shiftModel, 0, 1);
    // Bar 1 has 3 words + 1 blank note at the end -> editing note 0 to a different word triggers sfPlanLyricShift!
    ['will', 'share', 'your'].forEach((w, i) => {
      sfSetNoteLyric(shiftModel, smS[i].id, w, { verse: 1 });
      sfSetNoteLyric(shiftModel, smA[i].id, i === 0 ? 'wi11' : w, { verse: 1 });
    });
    sfSetNoteLyric(shiftModel, smS2[0].id, 'load', { verse: 1 });
    const prev = sfGetNoteLyricInfo(smS[0], 1);
    const oldLyr = { ...smS[0].lyrics[0] };
    sfSetNoteLyric(shiftModel, smS[0].id, 'I', { verse: 1 });
    const plan = sfPlanLyricShift(shiftModel, smS[0].id, oldLyr.text, 1);
    const preProp = sfCloneModel(shiftModel);
    const propShift = sfPropagateMeasureLyricsToMatchingParts(shiftModel, 0, 0, {
      verse: 1, requireComplete: false, edit: { noteId: smS[0].id, previous: prev }
    });
    check('cross-part sync still fires when sfPlanLyricShift returns a shift plan',
      plan !== null && propShift.changed && sfGetNoteLyricInfo(smA[0], 1).text === 'I',
      JSON.stringify({ plan, propShift, alto0: sfGetNoteLyricInfo(smA[0], 1) }));
    // And if the user DOES click Shift afterward, starting from preProp keeps Alto uncorrupted
    const shifted = sfCloneModel(preProp);
    const applied = sfApplyLyricShift(shifted, smS[0].id, plan, oldLyr, 1);
    check('accepting shift from preProp shifts Soprano cleanly without half-corrupting Alto',
      applied &&
      notesIn(shifted, 0, 0).map(n => sfGetNoteLyricInfo(n, 1).text).join(' ') === 'I will share your' &&
      notesIn(shifted, 1, 0).map(n => sfGetNoteLyricInfo(n, 1).text).join(' ') === 'wi11 share your ');
  }

  // 9a4. Manual sfPropagatePartLyricsToMatchingParts & sfCountMatchingPartFillBars on OCR-rough bars
  {
    const bulkModel = sfParseMusicXml(SATB_XML);
    const bs1 = notesIn(bulkModel, 0, 0);
    const bs2 = notesIn(bulkModel, 0, 1);
    const ba1 = notesIn(bulkModel, 1, 0);
    const ba2 = notesIn(bulkModel, 1, 1);
    const bb1 = notesIn(bulkModel, 3, 0);
    const bb2 = notesIn(bulkModel, 3, 1);
    // Soprano bar 1 & bar 2: clean lyrics
    sfSetNoteLyric(bulkModel, bs1[0].id, 'Hal', { verse: 1, hyphen: true });
    sfSetNoteLyric(bulkModel, bs1[1].id, 'le', { verse: 1, hyphen: true });
    sfSetNoteLyric(bulkModel, bs1[2].id, 'lu', { verse: 1, hyphen: true });
    sfSetNoteLyric(bulkModel, bs1[3].id, 'jah', { verse: 1 });
    sfSetNoteLyric(bulkModel, bs2[0].id, 'Sing', { verse: 1 });
    sfSetNoteLyric(bulkModel, bs2[1].id, 'out', { verse: 1 });
    sfSetNoteLyric(bulkModel, bs2[2].id, 'now', { verse: 1 });
    // Alto bar 1: OCR-rough version; Alto bar 2: already identical (no change needed)
    sfSetNoteLyric(bulkModel, ba1[0].id, 'Ha1', { verse: 1 });
    sfSetNoteLyric(bulkModel, ba1[1].id, '1e', { verse: 1, hyphen: true });
    sfSetNoteLyric(bulkModel, ba1[2].id, 'lu', { verse: 1, hyphen: true });
    sfSetNoteLyric(bulkModel, ba1[3].id, 'iah.', { verse: 1 });
    sfSetNoteLyric(bulkModel, ba2[0].id, 'Sing', { verse: 1 });
    sfSetNoteLyric(bulkModel, ba2[1].id, 'out', { verse: 1 });
    sfSetNoteLyric(bulkModel, ba2[2].id, 'now', { verse: 1 });
    // Bass bar 1: genuinely different text (even with uncertain tags, must NOT be overwritten!);
    // Bass bar 2: partial matching OCR with 1 uncertain garble
    ['A', 'men', 'a', 'men'].forEach((w, i) => {
      sfSetNoteLyric(bulkModel, bb1[i].id, w, { verse: 1 });
      bb1[i].lyrics[0].uncertain = true;
    });
    sfSetNoteLyric(bulkModel, bb2[0].id, 'S1ng', { verse: 1 });
    sfSetNoteLyric(bulkModel, bb2[1].id, 'xzz', { verse: 1 });
    bb2[1].lyrics[0].uncertain = true;
    sfSetNoteLyric(bulkModel, bb2[2].id, 'now', { verse: 1 });

    check('sfCountMatchingPartFillBars counts OCR-rough matching bars (2) without counting identical/conflicting bars',
      sfCountMatchingPartFillBars(bulkModel, 0, { verse: 1 }) === 2);

    const bulkRes = sfPropagatePartLyricsToMatchingParts(bulkModel, 0, { verse: 1 });
    check('sfPropagatePartLyricsToMatchingParts updates OCR-rough Alto bar 1 and Bass bar 2, skipping genuinely different Bass bar 1',
      bulkRes.ok && bulkRes.changed && bulkRes.measuresFilled === 2 &&
      ba1.map(n => sfGetNoteLyricInfo(n, 1).text).join('-') === 'Hal-le-lu-jah' &&
      ba1.map(n => sfGetNoteLyricInfo(n, 1).syllabic).join(',') === 'begin,middle,middle,end' &&
      bb1.map(n => sfGetNoteLyricInfo(n, 1).text).join(' ') === 'A men a men' &&
      bb2.map(n => sfGetNoteLyricInfo(n, 1).text).join(' ') === 'Sing out now',
      JSON.stringify({ bulkRes, alto1: ba1.map(n => sfGetNoteLyricInfo(n, 1).text), bass1: bb1.map(n => sfGetNoteLyricInfo(n, 1).text), bass2: bb2.map(n => sfGetNoteLyricInfo(n, 1).text) }));

    check('sfCountMatchingPartFillBars drops to 0 once matching bars are synced',
      sfCountMatchingPartFillBars(bulkModel, 0, { verse: 1 }) === 0);
  }

  // 9b. Existing target lyrics are NEVER overwritten
  const satbNoOverwrite = sfParseMusicXml(SATB_XML);
  const s1b = notesIn(satbNoOverwrite, 0, 0);
  const a1b = notesIn(satbNoOverwrite, 1, 0);
  sfSetNoteLyric(satbNoOverwrite, s1b[0].id, 'Al', { verse: 1, hyphen: true });
  sfSetNoteLyric(satbNoOverwrite, s1b[1].id, 'le', { verse: 1, hyphen: true });
  sfSetNoteLyric(satbNoOverwrite, s1b[2].id, 'lu', { verse: 1, hyphen: true });
  sfSetNoteLyric(satbNoOverwrite, s1b[3].id, 'ia', { verse: 1 });
  sfSetNoteLyric(satbNoOverwrite, a1b[0].id, 'Mine', { verse: 1 });
  const propNO = sfPropagateMeasureLyricsToMatchingParts(satbNoOverwrite, 0, 0, { verse: 1 });
  check('existing target lyrics block overwrite on Alto while still filling Bass',
    propNO.filledParts.map(p => p.name).join(',') === 'Bass' &&
    sfGetNoteLyricInfo(a1b[0], 1).text === 'Mine');

  // 9c. Melisma counts as complete & copies; tied-stop excluded from sung notes
  const satbMel = sfParseMusicXml(SATB_XML);
  const s2 = notesIn(satbMel, 0, 1);
  sfSetNoteLyric(satbMel, s2[0].id, 'can', { verse: 1, extend: true });
  sfSetNoteLyric(satbMel, s2[2].id, 'do', { verse: 1 });
  check('melisma covers following empty note so measure is complete',
    sfIsMeasureLyricsComplete(satbMel, 0, 1, 1, '1', 1) === true);
  // Tenor m2 has a tied quarter+quarter (total half), so excluding tied-stop makes rhythm [0(1), 2(1), 3(1)] != [0(2), 2(1), 3(1)]
  const t2Sung = sfMeasureSungNotes(satbMel.parts[2].measures[1], 1, '1');
  check('sfMeasureSungNotes excludes tied-stop note', t2Sung.length === 3);
  const propMel = sfPropagateMeasureLyricsToMatchingParts(satbMel, 0, 1, { verse: 1 });
  check('melisma propagates to Alto & Bass and skips Tenor whose onset/dur differs',
    propMel.filledParts.map(p => p.name).join(',') === 'Alto,Bass' &&
    sfGetNoteLyricInfo(notesIn(satbMel, 1, 1)[0], 1).extend === true &&
    sfGetNoteLyricInfo(notesIn(satbMel, 1, 1)[1], 1).text === '' &&
    sfGetNoteLyricInfo(notesIn(satbMel, 1, 1)[2], 1).text === 'do');

  // 9d. Vision agreement check: minor OCR typo agrees, conflict blocks, null allows (no-vision)
  const satbVis = sfParseMusicXml(SATB_XML);
  const sv = notesIn(satbVis, 0, 0);
  sfSetNoteLyric(satbVis, sv[0].id, 'Al', { verse: 1, hyphen: true });
  sfSetNoteLyric(satbVis, sv[1].id, 'le', { verse: 1, hyphen: true });
  sfSetNoteLyric(satbVis, sv[2].id, 'lu', { verse: 1, hyphen: true });
  sfSetNoteLyric(satbVis, sv[3].id, 'ia', { verse: 1 });
  const altoIds = notesIn(satbVis, 1, 0).map(n => n.id);
  const bassIds = notesIn(satbVis, 3, 0).map(n => n.id);
  const fakeVis = (note) => {
    const ai = altoIds.indexOf(note.id);
    if (ai >= 0) return { text: ['Al', '1e', 'lu', 'ja'][ai] }; // minor OCR typos
    const bi = bassIds.indexOf(note.id);
    if (bi >= 0) return { text: ['A', 'men', 'a', 'men'][bi] }; // conflicting lyric
    return null;
  };
  const propVis = sfPropagateMeasureLyricsToMatchingParts(satbVis, 0, 0, { verse: 1, lookupVision: fakeVis });
  check('Vision typo agrees and fills Alto; conflicting Vision blocks Bass',
    propVis.filledParts.length === 1 &&
    propVis.filledParts[0].name === 'Alto' &&
    propVis.filledParts[0].visionStatus === 'agreed' &&
    propVis.skippedConflict.length === 1 &&
    propVis.skippedConflict[0].name === 'Bass',
    JSON.stringify(propVis));

  // 9e. Cross-barline hyphen normalization + sfPropagatePartLyricsToMatchingParts
  const satbCross = sfParseMusicXml(SATB_XML);
  const c1 = notesIn(satbCross, 0, 0);
  const c2 = notesIn(satbCross, 0, 1);
  sfSetNoteLyric(satbCross, c1[0].id, 'vi', { verse: 1 });
  sfSetNoteLyric(satbCross, c1[1].id, 'vo', { verse: 1 });
  sfSetNoteLyric(satbCross, c1[2].id, 'can', { verse: 1, hyphen: true });
  sfSetNoteLyric(satbCross, c1[3].id, 'tan', { verse: 1, hyphen: true });
  sfSetNoteLyric(satbCross, c2[0].id, 'do', { verse: 1 });
  sfSetNoteLyric(satbCross, c2[1].id, 'si', { verse: 1 });
  sfSetNoteLyric(satbCross, c2[2].id, 'la', { verse: 1 });
  const propAll = sfPropagatePartLyricsToMatchingParts(satbCross, 0, { verse: 1 });
  check('sfPropagatePartLyricsToMatchingParts fills multiple measures and normalizes cross-barline hyphens',
    propAll.ok && propAll.changed && propAll.measuresFilled === 2 &&
    sfGetNoteLyricInfo(notesIn(satbCross, 1, 0)[2], 1).syllabic === 'begin' &&
    sfGetNoteLyricInfo(notesIn(satbCross, 1, 0)[3], 1).syllabic === 'middle' &&
    sfGetNoteLyricInfo(notesIn(satbCross, 1, 1)[0], 1).syllabic === 'end',
    JSON.stringify({ measuresFilled: propAll.measuresFilled, syls: propAll.syllablesCopied }));

  // 9f. Deleting the bottom (head) note of a chord stack inside a tuplet preserves rhythm, tuplet tag, beam, and lyric
  const TUPLET_CHORD_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>6</divisions><time><beats>6</beats><beat-type>8</beat-type></time></attributes>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>9</duration><voice>1</voice><type>quarter</type><staff>1</staff>
        <time-modification><actual-notes>2</actual-notes><normal-notes>3</normal-notes></time-modification>
        <beam number="1">begin</beam>
        <notations><tuplet number="1" type="start" show-number="actual"/></notations>
        <lyric number="1"><syllabic>single</syllabic><text>La</text></lyric>
      </note>
      <note>
        <chord/>
        <pitch><step>E</step><octave>4</octave></pitch>
        <duration>9</duration><voice>1</voice><type>quarter</type><staff>1</staff>
      </note>
      <note>
        <pitch><step>D</step><octave>4</octave></pitch>
        <duration>9</duration><voice>1</voice><type>quarter</type><staff>1</staff>
        <time-modification><actual-notes>2</actual-notes><normal-notes>3</normal-notes></time-modification>
        <beam number="1">end</beam>
        <notations><tuplet number="1" type="stop"/></notations>
      </note>
    </measure>
  </part>
</score-partwise>`;
  for (const mode of ['rest', 'delete', 'gap']) {
    const tm = sfParseMusicXml(TUPLET_CHORD_XML);
    const tNotes = notesIn(tm, 0, 0);
    const delRes = sfDeleteOrMakeRest(tm, tNotes[0].id, mode);
    const surv = notesIn(tm, 0, 0);
    const head = surv[0];
    const totalQ = surv.reduce((s, e) => s + (e.durationQ || 0), 0);
    const exportedXml = sfExportMusicXml(tm);
    const beamPos = exportedXml.indexOf('<beam');
    const notPos = exportedXml.indexOf('<notations');
    check(`tuplet chord head delete (${mode}) preserves tuplet, duration, beam (< notations), lyric & bar sum`,
      delRes.ok && delRes.changed && !head.isChord && head.step === 'E' &&
      head.timeModification && head.timeModification.actualNotes === 2 && head.timeModification.normalNotes === 3 &&
      approx(head.durationQ, 1.5) && approx(totalQ, 3.0) &&
      /<tuplet\b[^>]*type="start"/.test(head.extraXml || '') &&
      /<beam\b[^>]*>begin<\/beam>/.test(head.extraXml || '') &&
      beamPos > 0 && notPos > beamPos &&
      sfGetNoteLyricInfo(head, 1).text === 'La',
      JSON.stringify({ mode, step: head?.step, tm: head?.timeModification, q: head?.durationQ, totalQ, beamPos, notPos, extra: head?.extraXml }));
  }

  // 9g. Final-note release duration tolerance in sfVocalMeasureRhythmMatches
  check('sfVocalMeasureRhythmMatches allows final-note release difference',
    sfVocalMeasureRhythmMatches(
      [{ onsetQ: 0, durationQ: 1 }, { onsetQ: 1, durationQ: 1 }, { onsetQ: 2, durationQ: 2 }],
      [{ onsetQ: 0, durationQ: 1 }, { onsetQ: 1, durationQ: 1 }, { onsetQ: 2, durationQ: 1 }]
    ) === true);
  check('sfVocalMeasureRhythmMatches still rejects non-final duration mismatch',
    sfVocalMeasureRhythmMatches(
      [{ onsetQ: 0, durationQ: 2 }, { onsetQ: 2, durationQ: 1 }],
      [{ onsetQ: 0, durationQ: 1 }, { onsetQ: 2, durationQ: 1 }]
    ) === false);

  // 9h. sfEnrichSuggestionsAcrossParts cross-pollinates agreeing parts & skips conflicts/piano
  const enModel = sfParseMusicXml(SATB_XML);
  const enSop = notesIn(enModel, 0, 0);
  const enAlto = notesIn(enModel, 1, 0);
  const enTenor = notesIn(enModel, 2, 0); // different rhythm
  const enBass = notesIn(enModel, 3, 0); // empty Vision
  const fakeAnchor = ({ part, measure, entry }) => `${part.id}:${measure.number}:${entry.id}`;
  const rawMap = new Map([
    [`${enSop[0].id}:1`, { lyric: { number: '1', text: 'Hal', syllabic: 'begin', extend: false }, anchor: fakeAnchor({ part: enModel.parts[0], measure: enModel.parts[0].measures[0], entry: enSop[0] }) }],
    [`${enSop[2].id}:1`, { lyric: { number: '1', text: 'lu', syllabic: 'middle', extend: false }, anchor: fakeAnchor({ part: enModel.parts[0], measure: enModel.parts[0].measures[0], entry: enSop[2] }) }],
    [`${enSop[3].id}:1`, { lyric: { number: '1', text: 'jah', syllabic: 'end', extend: false }, anchor: fakeAnchor({ part: enModel.parts[0], measure: enModel.parts[0].measures[0], entry: enSop[3] }) }],
    [`${enAlto[0].id}:1`, { lyric: { number: '1', text: 'Hal', syllabic: 'begin', extend: false }, anchor: fakeAnchor({ part: enModel.parts[1], measure: enModel.parts[1].measures[0], entry: enAlto[0] }) }],
    [`${enAlto[1].id}:1`, { lyric: { number: '1', text: 'le', syllabic: 'middle', extend: false }, anchor: fakeAnchor({ part: enModel.parts[1], measure: enModel.parts[1].measures[0], entry: enAlto[1] }) }],
    [`${enAlto[2].id}:1`, { lyric: { number: '1', text: 'lu', syllabic: 'middle', extend: false }, anchor: fakeAnchor({ part: enModel.parts[1], measure: enModel.parts[1].measures[0], entry: enAlto[2] }) }],
    [`${enAlto[3].id}:1`, { lyric: { number: '1', text: 'jah', syllabic: 'end', extend: false }, anchor: fakeAnchor({ part: enModel.parts[1], measure: enModel.parts[1].measures[0], entry: enAlto[3] }) }]
  ]);
  const enriched = sfEnrichSuggestionsAcrossParts(enModel, rawMap, fakeAnchor);
  check('sfEnrichSuggestionsAcrossParts fills Soprano gap from agreeing Alto & fills empty Bass',
    enriched.get(`${enSop[1].id}:1`)?.lyric?.text === 'le' &&
    enriched.get(`${enBass[1].id}:1`)?.lyric?.text === 'le' &&
    !enriched.has(`${notesIn(enModel, 4, 0)[0].id}:1`) &&
    !enriched.has(`${enTenor[0].id}:1`));

  // 9i. sfSuggestLyricFromScoreContext (sibling + repeated refrain) & sfCountMatchingPartFillBars & sfSuggestErrorFixes
  const ctxModel = sfParseMusicXml(SATB_XML);
  const cs1 = notesIn(ctxModel, 0, 0);
  const ca1 = notesIn(ctxModel, 1, 0);
  sfSetNoteLyric(ctxModel, ca1[0].id, 'Joy', { verse: 1 });
  check('sfSuggestLyricFromScoreContext falls back to sibling same onset',
    sfSuggestLyricFromScoreContext(ctxModel, cs1[0].id, 1)?.text === 'Joy');

  // Refrain test: copy bar 1 to bar 3, bar 2 to bar 4 in a 4-bar single-part score
  const REF_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list><score-part id="P1"><part-name>Soprano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>half</type></note>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>half</type></note></measure>
    <measure number="2">
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>half</type></note>
      <note><pitch><step>F</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>half</type></note></measure>
    <measure number="3">
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>half</type></note>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>half</type></note></measure>
    <measure number="4">
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>half</type></note>
      <note><pitch><step>F</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>half</type></note></measure>
  </part>
</score-partwise>`;
  const refM = sfParseMusicXml(REF_XML);
  sfSetNoteLyric(refM, notesIn(refM, 0, 0)[0].id, 'Come', { verse: 1 });
  sfSetNoteLyric(refM, notesIn(refM, 0, 0)[1].id, 'and', { verse: 1 });
  sfSetNoteLyric(refM, notesIn(refM, 0, 1)[0].id, 'sing', { verse: 1 });
  sfSetNoteLyric(refM, notesIn(refM, 0, 1)[1].id, 'now', { verse: 1 });
  sfSetNoteLyric(refM, notesIn(refM, 0, 2)[0].id, 'Come', { verse: 1 });
  sfSetNoteLyric(refM, notesIn(refM, 0, 2)[1].id, 'and', { verse: 1 });
  check('sfSuggestLyricFromScoreContext suggests refrain lyric from earlier matching phrase',
    sfSuggestLyricFromScoreContext(refM, notesIn(refM, 0, 3)[0].id, 1)?.text === 'sing' &&
    sfSuggestLyricFromScoreContext(refM, notesIn(refM, 0, 3)[1].id, 1)?.text === 'now');

  const cntM = sfParseMusicXml(SATB_XML);
  notesIn(cntM, 0, 0).forEach((n, idx) => sfSetNoteLyric(cntM, n.id, ['A', 'B', 'C', 'D'][idx], { verse: 1 }));
  check('sfCountMatchingPartFillBars counts fillable bars without mutating model',
    sfCountMatchingPartFillBars(cntM, 0, { verse: 1 }) === 1 &&
    !sfGetNoteLyricInfo(notesIn(cntM, 1, 0)[0], 1).text);

  const errM = sfParseMusicXml(SATB_XML);
  const fakeFlags = {
    measures: [
      { measureIndex: 0, findings: [{ rule: 'duration_mismatch', severity: 'high', partIndex: 0, message: 'Too short' }] },
      { measureIndex: 1, findings: [] }
    ]
  };
  const errSugg = sfSuggestErrorFixes(errM, fakeFlags, 0, 0, 1);
  check('sfSuggestErrorFixes suggests sibling vocal part and clear without a same-part copy shortcut',
    errSugg.canClear === true &&
    errSugg.templates.some(t => t.kind === 'copy_part' && t.label === 'Copy from Alto') &&
    !errSugg.templates.some(t => t.kind === 'copy_bar') &&
    errSugg.tip.length > 0,
    JSON.stringify(errSugg));

  // 10. Spoken playback alignment across repeats, endings, ties, chords, .line mapping & underfull P0
  const SPOKEN_REPEAT_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list>
    <score-part id="P1"><part-name>Spoken Solo</part-name></score-part>
    <score-part id="P2"><part-name>Voice 2</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1"><attributes><divisions>2</divisions><time><beats>6</beats><beat-type>8</beat-type></time></attributes>
      <note><rest/><duration>6</duration><voice>1</voice><type>half</type></note></measure>
    <measure number="2"><note><rest/><duration>6</duration><voice>1</voice><type>half</type></note></measure>
    <measure number="3"><barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>
      <note><pitch><step>B</step><octave>4</octave></pitch><duration>2</duration><tie type="start"/><voice>1</voice><type>quarter</type><notehead>x</notehead></note>
      <note><chord/><pitch><step>D</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><notehead>x</notehead></note>
      <note><pitch><step>B</step><octave>4</octave></pitch><duration>1</duration><tie type="stop"/><voice>1</voice><type>eighth</type><notehead>x</notehead></note>
      <note><rest/><duration>3</duration><voice>1</voice><type>quarter</type><dot/></note></measure>
    <measure number="4"><barline location="left"><ending number="1" type="start"/></barline>
      <note><rest/><duration>6</duration><voice>1</voice><type>half</type></note>
      <barline location="right"><ending number="1" type="stop"/><repeat direction="backward"/></barline></measure>
    <measure number="5"><barline location="left"><ending number="2" type="start"/></barline>
      <note><pitch><step>B</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><notehead>x</notehead></note>
      <note><rest/><duration>4</duration><voice>1</voice><type>half</type></note></measure>
    <measure number="6">
      <note><pitch><step>B</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><notehead>x</notehead></note>
      <barline location="right"><ending number="2" type="stop"/></barline></measure>
  </part>
  <part id="P2">
    <measure number="1"><attributes><divisions>2</divisions><time><beats>6</beats><beat-type>8</beat-type></time></attributes>
      <note><rest/><duration>6</duration><voice>1</voice><type>half</type></note></measure>
    <measure number="2"><note><rest/><duration>6</duration><voice>1</voice><type>half</type></note></measure>
    <measure number="3"><note><rest/><duration>6</duration><voice>1</voice><type>half</type></note></measure>
    <measure number="4"><note><rest/><duration>6</duration><voice>1</voice><type>half</type></note></measure>
    <measure number="5"><note><rest/><duration>6</duration><voice>1</voice><type>half</type></note></measure>
    <measure number="6">
      <note><rest/><duration>4</duration><voice>1</voice><type>half</type></note>
      <note><pitch><step>B</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><notehead>x</notehead></note></measure>
  </part>
</score-partwise>`;
  const spModel = sfParseMusicXml(SPOKEN_REPEAT_XML);
  const spSc = sfModelToPlaybackScore(spModel);
  const m3Spk = spSc.pspokenEvents.filter(se => se.m === 2);
  const m5Spk = spSc.pspokenEvents.filter(se => se.m === 4);
  const m6P2Spk = spSc.pspokenEvents.filter(se => se.m === 5 && se.part === 1);
  const allAligned = spSc.pspokenEvents.every(se => {
    const pm = spSc.perf[se.pm];
    return pm && pm.w === se.m && se.q >= pm.start - 1e-6 && se.q < pm.start + pm.len - 1e-6;
  });
  check('spoken playback aligns across repeat + 1st/2nd endings, merges ties, dedupes chords, assigns .line, and avoids underfull P0 spill',
    allAligned &&
    m3Spk.length === 2 && approx(m3Spk[0].dur, 1.5) && approx(m3Spk[0].q, 6) && approx(m3Spk[1].q, 12) &&
    m5Spk.length === 1 && approx(m5Spk[0].q, 15) &&
    m6P2Spk.length === 1 && approx(m6P2Spk[0].q, 20) &&
    spSc.pspokenEvents.every(se => Number.isInteger(se.line) && se.line >= 0 && se.line < spSc.lines.length),
    JSON.stringify({ perf: spSc.perf, spk: spSc.pspokenEvents, lines: spSc.lines }));

  // 11. sfGroupSimilarQuickChecks skipKinds skips tuplets without suppressing split_measure
  if (typeof sfGroupSimilarQuickChecks === 'function') {
    const gQueue = [
      { id: 't1', rule: 'tuplet', tupletType: 'duplet', page: 1 },
      { id: 't2', rule: 'tuplet', tupletType: 'duplet', page: 1 },
      { id: 's1', rule: 'split_measure', page: 1 },
      { id: 's2', rule: 'split_measure', page: 2 }
    ];
    const gSkip = sfGroupSimilarQuickChecks(gQueue, new Set(), gQueue[2], { skipKinds: ['tuplet'] });
    check('sfGroupSimilarQuickChecks skipKinds:["tuplet"] still groups split_measure',
      gSkip && gSkip.kind === 'split_measure' && gSkip.count === 2,
      JSON.stringify(gSkip));
  }
}

// Sliding a line of lyrics that sits a note early or late.
{
  load('web/scan-lyric-shift.js');
  const line = words => sfParseMusicXml(`<score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Soprano</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>4</divisions><time><beats>${words.length}</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${words.map(w => w === 'REST'
    ? '<note><rest/><duration>4</duration><voice>1</voice><type>quarter</type></note>'
    : `<note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type>${w ? `<lyric number="1"><syllabic>${w.endsWith('-') ? 'begin' : 'single'}</syllabic><text>${w.replace('-', '')}</text></lyric>` : ''}</note>`).join('')}</measure></part></score-partwise>`);
  const notesOf = m => m.parts[0].measures[0].entries.filter(e => e.kind === 'note' && !e.isRest);
  const read = m => notesOf(m).map(e => sfGetNoteLyric(e, 1)).join(' ');
  const fix = (words, at, typed) => {
    const m = line(words);
    const e = notesOf(m)[at];
    const old = e.lyrics && e.lyrics[0] ? { ...e.lyrics[0] } : null;
    sfSetNoteLyric(m, e.id, typed, { verse: 1 });
    const plan = sfPlanLyricShift(m, e.id, old ? old.text : '', 1);
    if (plan) sfApplyLyricShift(m, e.id, plan, old, 1);
    return { plan, text: read(m) };
  };
  let r = fix(['', 'I', 'will', 'share', 'your'], 0, 'I');
  check('Words one note late move back', r.text === 'I will share your ', JSON.stringify(r));
  check('The offer counts the words that follow', r.plan && r.plan.count === 3, JSON.stringify(r));
  r = fix(['oh', '', 'I', 'con-', 'trol', 'REST', 'load'], 0, 'I');
  check('Words two notes late move back, and a rest ends the phrase', r.text === 'I con- trol   load', JSON.stringify(r));
  r = fix(['will', 'share', 'your', '', 'load'], 0, 'I');
  check('Words one note early move on into the empty note', r.text === 'I will share your load', JSON.stringify(r));
  check('A spelling fix offers nothing', fix(['wiil', 'share', 'your', ''], 0, 'will').plan === null);
  check('No room to move offers nothing', fix(['will', 'share', 'your'], 0, 'I').plan === null);
  check('A lone repeated word offers nothing', fix(['', 'right', '', 'oh'], 0, 'right').plan === null);
  check('An unrelated word on an empty note offers nothing', fix(['', 'share', 'your'], 0, 'I').plan === null);
}

// The verse note counts the verses around the bar being typed in.
{
  load('web/scan-verses.js');
  const bar = (n, verses) => `<measure number="${n}"><note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice>${verses.map(v => `<lyric number="${v}"><text>la</text></lyric>`).join('')}</note></measure>`;
  const m = sfParseMusicXml(`<score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Soprano</part-name></score-part></part-list><part id="P1">${bar(1, [1, 2, 3])}${bar(2, [])}${bar(3, [1])}${bar(4, [1])}</part></score-partwise>`);
  const counts = [0, 1, 2, 3].map(i => sfVerseCountNear(m, 0, i, 1)).join(' ');
  check('Verses are counted near the bar, and a chorus further on counts as one', counts === '3 3 1 1', counts);
  check('A missing part has no verses', sfVerseCountNear(m, 4, 0, 1) === 0);
}

// Asking about a verse that looks missing, and moving a line of words to another verse.
{
  load('web/scan-page-layout.js');
  load('web/scan-preflight.js');   // the text escaper
  // One bar of four notes per printed line; each line lists the verses under it.
  const song = (lines, marked = true) => sfParseMusicXml(`<score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Soprano</part-name></score-part></part-list><part id="P1">${lines.map((verses, i) => `<measure number="${i + 1}">${i && marked ? '<print new-system="yes"/>' : ''}${[0, 1, 2, 3].map(n => `<note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice>${verses.map(v => `<lyric number="${v}"><syllabic>single</syllabic><text>v${v}n${n}</text></lyric>`).join('')}</note>`).join('')}</measure>`).join('')}</part></score-partwise>`);
  const asks = (lines, answers) => sfVerseQuestions(song(lines), answers).map(q => `${q.start}-${q.end}:${q.verse}`).join(' ');
  const is = (name, got, want) => check(name, got === want, `got "${got}"`);
  is('Verses on every line ask nothing', asks([[1, 2, 3], [1, 2, 3]]), '');
  is('One verse all the way through asks nothing', asks([[1], [1], [1]]), '');
  is('A chorus at the end asks nothing', asks([[1, 2, 3], [1, 2, 3], [1], [1]]), '');
  is('One line of words between verses is one question', asks([[1, 2, 3], [1], [1], [1, 2, 3]]), '1-2:2');
  is('A skipped verse number is asked about, even on the last line', asks([[1, 2, 3], [1, 3]]), '1-1:2');
  is('An answered question stays away', asks([[1, 2, 3], [1, 3]], { 'verses:1': 'fine' }), '');
  is('A score without marked lines asks nothing', sfVerseQuestions(song([[1, 2], [1], [1, 2]], false)).length, 0);
  is('The top of a new page starts a line', String(sfPrintedLineStarts(song([[1], [1], [1]], false), [{ page: 1 }, { page: 1 }, { page: 2 }])), '0,2');

  const words = m => m.parts[0].measures.map(b => b.entries.filter(e => e.kind === 'note')[0].lyrics.map(l => `${l.number}${l.text}`).join(' ')).join(' | ');
  const m = song([[1, 2], [1, 2], [1]]);
  const at = { partIndex: 0, staff: 1, measureIndex: 1 };
  is('A move counts the words', sfMoveVerse(m, sfVerseMoveBars(m, at), 1, 2), 4);
  is('Verses trade places on that line only', words(m), '1v1n0 2v2n0 | 1v2n0 2v1n0 | 1v1n0');
  sfMoveVerse(m, sfVerseMoveBars(m, { ...at, measureIndex: 2 }), 1, 3);
  const saved = sfParseMusicXml(sfExportMusicXml(m));
  is('A move to an empty verse is kept in the saved file', words(saved), '1v1n0 2v2n0 | 1v2n0 2v1n0 | 3v1n0');
  is('Picked bars move together', sfVerseMoveBars(m, { ...at, picked: { start: 0, end: 1 } }).end, 1);
  check('The menu offers a swap or a move', /Swap with verse 2</.test(sfVerseMoveHtml(m, at, 1)) && />Move to verse 3</.test(sfVerseMoveHtml(m, at, 1)));
  check('With no words in that verse, the menu starts from one that has some', /Verse 1, bar 2:/.test(sfVerseMoveHtml(m, at, 3)));
  is('No words, nothing to move', sfVerseMoveHtml(song([[1], []]), at, 1), '');
}

// Beams follow the notes when a length changes, a note is added or one is removed.
{
  const beamXml = specs => `<score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Alto</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${specs.map(([type, dur, beams]) => `<note><pitch><step>A</step><octave>4</octave></pitch><duration>${dur}</duration><voice>1</voice><type>${type}</type>${(beams || []).map((b, i) => `<beam number="${i + 1}">${b}</beam>`).join('')}</note>`).join('')}</measure></part></score-partwise>`;
  const beamsOf = m => m.parts[0].measures[0].entries.filter(e => e.kind === 'note').map(e =>
    [...String(e.extraXml || '').matchAll(/<beam[^>]*>([^<]*)<\/beam>/g)].map(x => x[1]).join('+') || '-').join(' ');
  // Two eighths and two eighths; the third becomes two 16ths' worth shorter.
  const pairs = [['eighth', 2, ['begin']], ['eighth', 2, ['end']], ['eighth', 2, ['begin']], ['eighth', 2, ['end']], ['half', 8]];
  let m = sfParseMusicXml(beamXml(pairs));
  const ids = m.parts[0].measures[0].entries.filter(e => e.kind === 'note').map(e => e.id);
  sfEditDuration(m, ids[3], 'quarter', false);
  check('A note made too long for a beam frees its old partner', beamsOf(m) === 'begin end - - -', beamsOf(m));
  m = sfParseMusicXml(beamXml(pairs));
  sfDeleteOrMakeRest(m, m.parts[0].measures[0].entries.filter(e => e.kind === 'note')[1].id, 'rest');
  check('Removing a note leaves no half beam, and other beams stay', beamsOf(m) === '- begin end -', beamsOf(m));
  m = sfParseMusicXml(beamXml([['eighth', 2, ['begin']], ['16th', 1, ['continue', 'begin']], ['eighth', 2, ['end']], ['half', 8]]));
  sfEditDuration(m, m.parts[0].measures[0].entries.filter(e => e.kind === 'note')[2].id, '16th', false);
  check('Shortening a note regroups its beat', beamsOf(m) === 'begin continue+begin end+end -', beamsOf(m));
  // Four eighths under one printed beam in another beat stay together.
  m = sfParseMusicXml(beamXml([['eighth', 2, ['begin']], ['eighth', 2, ['continue']], ['eighth', 2, ['continue']], ['eighth', 2, ['end']], ['eighth', 2], ['eighth', 2], ['quarter', 4]]));
  sfEditDuration(m, m.parts[0].measures[0].entries.filter(e => e.kind === 'note')[5].id, '16th', false);
  check('Beams away from the edit keep their printed grouping', beamsOf(m).startsWith('begin continue continue end begin end+backward hook'), beamsOf(m));
}

print(`scan-lyrics-test: ${passed} passed, ${failed} failed`);
if (failed > 0) throw new Error(`${failed} scan-lyrics-test check(s) failed`);
