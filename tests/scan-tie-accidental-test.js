'use strict';
// Scan & Fix: optional notes about broken ties and signs that don't carry through a bar (web/scan-flags.js).
//   /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc tests/scan-tie-accidental-test.js

let passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) passed++;
  else { failed++; print(`FAIL: ${name}${detail !== undefined ? ' — ' + detail : ''}`); }
}

print('==== scan-tie-accidental-test');
load('tests/load-scan-model.js');
for (const f of ['wordlist', 'consensus', 'flags']) load(`web/scan-${f}.js`);

const SIGN = { '#': [1, 'sharp'], b: [-1, 'flat'], n: [0, 'natural'], x: [2, 'double-sharp'] };
const TYPES = { 1: 'quarter', 2: 'half', 4: 'whole', 0.5: 'eighth' };
// "F#5" sounds sharp with no sign printed; "F#5!" prints it. Ends: "(" starts a tie, ")" ends one.
// ":2" sets the beats (1 if left out), "+" joins the chord before it, "g" is a grace note, "r" a rest.
function note(word, voice, staff) {
  const [, chord, grace, step, sign, oct, printed, ties, len] = /^(\+?)(g?)([A-Gr])([#bnx]?)(\d?)(!?)([()]*)(?::([\d.]+))?$/.exec(word);
  const dur = Number(len || 1), [alter, name] = SIGN[sign] || [0, 'natural'];
  const kinds = [...ties].map(t => (t === '(' ? 'start' : 'stop'));
  return `<note>${grace ? '<grace/>' : ''}${chord ? '<chord/>' : ''}${step === 'r' ? '<rest/>'
    : `<pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${oct}</octave></pitch>`}${grace ? '' : `<duration>${dur * 4}</duration>`
  }${kinds.map(k => `<tie type="${k}"/>`).join('')}<voice>${voice}</voice><type>${TYPES[dur]}</type>${printed ? `<accidental>${name}</accidental>` : ''}<staff>${staff}</staff></note>`;
}
// A bar is a string of notes, or a list of voices; "<…>" passes straight through.
const line = (text, voice, staff) => text.match(/<[^]*?\/>(?=\s|$)|<(\w+)[^]*<\/\1>|\S+/g).map(w => (w[0] === '<' ? w : note(w, voice, staff))).join('');
function bar(b) {
  const voices = [].concat(b).map((v, i) => (typeof v === 'string' ? { text: v, voice: i + 1, staff: 1 } : v));
  return voices.map(v => line(v.text, v.voice, v.staff)).join('<backup><duration>16</duration></backup>');
}
const partXml = (bars, id, fifths, staves) => `<part id="${id}">${bars.map((b, i) => `<measure number="${i + 1}">${i ? '' : `<attributes><divisions>4</divisions><key><fifths>${fifths}</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>${staves}</staves><clef><sign>G</sign><line>2</line></clef></attributes>`}${bar(b)}</measure>`).join('')}</part>`;
const score = (bars, { fifths = 0, staves = 1, name = 'Violin' } = {}) => sfParseMusicXml(`<score-partwise version="3.1"><part-list><score-part id="P1"><part-name>${name}</part-name></score-part></part-list>${partXml(bars, 'P1', fifths, staves)}</score-partwise>`, { finished: true });
const RULES = ['tie_mismatch', 'accidental_carry'];
const found = (m, rule) => sfAnalyzeFlags(m).measures.flatMap(b => b.findings.filter(f => (rule ? f.rule === rule : RULES.includes(f.rule))).map(f => ({ ...f, bar: b.measureIndex + 1 })));
const brief = list => list.map(f => `${f.bar}: ${f.message}`).join(' | ') || 'none';
const quiet = (name, bars, opts) => { const f = found(score(bars, opts)); check(name, f.length === 0, brief(f)); };
const flags = (name, rule, atBar, text, bars, opts) => {
  const f = found(score(bars, opts));
  check(name, f.length === 1 && f[0].rule === rule && f[0].bar === atBar && f[0].message.includes(text), brief(f));
};

// ---------- Ties that are fine
quiet('a tie inside a bar', ['F4( F4) G4 A4']);
quiet('a tie across the barline', ['F4 G4 A4 B4(', 'B4) A4 G4 F4']);
quiet('a sharp held over the barline without a new sign', ['E4 E4 F#4!(:2', 'F#4) G4 A4 B4']);
quiet('a chain of ties over several bars', ['C5(:4', 'C5)(:4', 'C5):4']);
quiet('enharmonic ties sound the same', ['F#4!(:2 Gb4!):2']);
quiet('a whole chord tied', ['C4( +E4( +G4( C4) +E4) +G4) r:2']);
quiet('one chord note tied while others move', ['C4( +E4 C4) +F4 r:2']);
quiet('two voices each keep their tie', [['C5(:2 C5):2', 'E4:2 F4(:2'], ['C5:4', 'F4):4']]);
quiet('a tie that changes voice at the barline', [['r:4', 'F4(:4'], [{ text: 'F4):4', voice: 1, staff: 1 }]]);
quiet('two voices sharing one notehead and one tie', [['F4(:4', 'F4(:4'], ['F4):4', 'F4:4']]);
quiet('staves are paired separately', [[{ text: 'C5(:4', voice: 1, staff: 1 }, { text: 'C3(:4', voice: 5, staff: 2 }], [{ text: 'C5):4', voice: 1, staff: 1 }, { text: 'C3):4', voice: 5, staff: 2 }]], { staves: 2, name: 'Piano' });
quiet('a rolled chord tied into the full chord', ['C4( E4( G4( C4) +E4) +G4)'], { name: 'Piano' });
quiet('a grace note tied to its main note', ['gF4( F4) G4 A4 B4']);
quiet('a tie still open at the end of the page', ['C4:4', 'F4(:4']);
quiet('a tie already open at the top of the page', ['F4):4', 'C4:4']);
quiet('spoken notes are left alone', ['C4:4', 'C4 C4 C4( D4'].map((b, i) => (i ? b.replace('D4', '<note><unpitched><display-step>B</display-step><display-octave>4</display-octave></unpitched><duration>4</duration><voice>1</voice><type>quarter</type><notehead>x</notehead></note>') : b)));
quiet('files that only ever mark the start of a tie', ['F4( F4 G4( G4', 'A4( A4 B4( B4']);
const repeatEnd = '<barline location="right"><repeat direction="backward"/></barline>';
const ending = (n, type, at) => `<barline location="${at}"><ending number="${n}" type="${type}"/></barline>`;
quiet('a tie into a repeat', ['C4:4', `F4(:4 ${repeatEnd}`, 'G4:4']);
quiet('a tie into a second ending', ['F4(:4', `${ending(1, 'start', 'left')} F4):4 ${ending(1, 'stop', 'right')}`, `${ending(2, 'start', 'left')} F4):4`]);
quiet('a tie into a D.S.', ['C4:4', 'F4(:4 <direction><direction-type><words>D.S. al Coda</words></direction-type></direction>', 'G4:4']);

// ---------- Ties that are broken
flags('a tie to a different alteration', 'tie_mismatch', 2, 'F♯4 to F♮4', ['E4 E4 F#4!(:2', 'F4) G4 A4 B4']);
flags('the same with no end marked', 'tie_mismatch', 2, 'F♯4 to F♮4', ['E4 E4 F#4!(:2', 'F4 G4 A4 B4']);
flags('a tie to a different note', 'tie_mismatch', 1, 'F4 to G4', ['F4( G4) A4 B4']);
flags('a tie to the wrong octave', 'tie_mismatch', 1, 'F4 to F5', ['F4( F5) A4 B4']);
flags('a tie that leads nowhere', 'tie_mismatch', 1, "doesn't lead to a matching note", ['F4( G4 A4 B4']);
flags('a tie into a rest', 'tie_mismatch', 1, "doesn't lead to a matching note", ['F4( r A4 B4']);
flags('an end with no start', 'tie_mismatch', 1, 'no matching note comes before', ['E4 F4) A4 B4']);
flags('one end missing where the other ties are whole', 'tie_mismatch', 2, 'only marked on its first note', ['F4( F4) G4( G4)', 'A4( A4 B4 C5']);
flags('one broken note in a tied chord', 'tie_mismatch', 1, 'E4 to F4', ['C4( +E4( C4) +F4) r:2']);
flags('several broken ties in one voice make one note', 'tie_mismatch', 1, 'F4', ['F4( G4 A4( B4']);

// ---------- Signs that are fine
quiet('a sharp carries through the bar', ['F#5! G5 F#5 A5']);
quiet('a natural printed later', ['F#5! F5! F5 G5']);
quiet('a courtesy sign', ['F#5! F#5! F#5 G5', 'F5! G5 F5 A5']);
quiet('a chromatic line with its signs', ['F5 F#5! G5 G#5!', 'A5 Ab5! G5 Gb5!']);
quiet('the barline clears the sign', ['F#5! G5 A5 B5', 'F5 G5 A5 B5']);
quiet('another octave is separate', ['F#5! F4 F#5 F4']);
quiet('another staff is separate', [[{ text: 'F#4!:2 G4:2', voice: 1, staff: 1 }, { text: 'G3:2 F4:2', voice: 5, staff: 2 }]], { staves: 2, name: 'Piano' });
quiet('voices may be meant separately', [['F#4!:2 A4:2', 'D4:2 F4:2']]);
quiet('a sign in another voice explains a change', [['F#4! A4 G4 F4', 'D4 D4 F4!:2']]);
quiet('a sign in another octave explains a change', ['F#5! G5 F4! F5']);
quiet('enharmonic neighbors sit on their own lines', ['F#4! Gb4! F#4 Gb4']);
quiet('a sharp held over, then the plain note', ['C5:2 F#5!(:2', 'F#5) F5 G5 A5']);
quiet('a note held over keeps its pitch past another sign', [['F4( F4) A4 B4', 'r F#4! r:2']]);
quiet('the key signature needs no signs', ['F#5 C#5 F#5 F5!'], { fifths: 2 });
quiet('files that never write signs', ['F#5 F5 F#5 F5']);
quiet('a key change partway through', ['F#5!:2 <attributes><key><fifths>-1</fifths></key></attributes> F5:2']);
quiet('a grace note sign explains the change', ['F#5! gF5! F5 G5 A5']);
quiet('8va bars are left alone', ['<direction><direction-type><octave-shift type="down" size="8"/></direction-type></direction> F#5! F5 G5 A5']);

// ---------- Signs that don't carry
flags('a sharp that stops without a natural', 'accidental_carry', 1, 'F♯5 is marked earlier in this bar, but a later one plays as F♮5', ['F#5! G5 F5 A5']);
flags('a natural in a sharp key that stops', 'accidental_carry', 1, 'plays as F♯5', ['F5! G5 F#5 A5'], { fifths: 1 });
flags('a flat dropped within its own voice', 'accidental_carry', 1, 'plays as B♮4', [['D5:4', 'Bb4! A4 B4 A4']]);
flags('two pitches on one line with no sign at all', 'accidental_carry', 2, 'plays both F♮5 and F♯5', ['C#5!:4', 'F5 G5 F#5 A5']);
flags('it is mentioned once a bar', 'accidental_carry', 1, 'F♯5', ['F#5! F5 F5 F5']);
const wrongSign = score(['F#5! F5 G5 A5']);
wrongSign.parts[0].measures[0].entries.find(e => e.accidental).accidental = 'flat';
check('a sign that contradicts its own note is left to the older check', found(wrongSign, 'accidental_carry').length === 0 &&
  sfAnalyzeFlags(wrongSign).measures[0].findings.some(f => f.rule === 'accidental_anomaly'));

{ // Notes only: no effect on the music, the bar's confidence or saving
  const m = score(['F#5! F5 G5( A5', 'C5:4']);
  const before = JSON.stringify(m), report = sfAnalyzeFlags(m), b = report.measures[0];
  check('both notes appear', RULES.every(r => b.findings.some(f => f.rule === r)));
  check('they are optional and point at a note', b.findings.every(f => f.advisory === true && f.weight === 0 && f.noteId));
  check('the bar stays clean', !b.flagged && b.level === 'clean' && b.confidence === 1 && b.noteIds.length === 0 && report.flaggedCount === 0);
  check('the music is untouched', JSON.stringify(m) === before);
  const gate = new SfSaveGate(report);
  check('saving is not held up', gate.canSave() && gate.remainingCount() === 0);
  gate.syncFlags(sfAnalyzeFlags(score(['F#5! F5 G5 A5', 'F4( G4 A4 B4'])), 1);
  check('nor when they come and go while editing', gate.canSave());
  const off = sfAnalyzeFlags(m, { rules: { tie_mismatch: false, accidental_carry: false } });
  check('each can be switched off', off.measures[0].findings.length === 0);
}

{ // Real edits
  const m = score(['F5 G5 F5 A5', 'C#5! D5( D5) E5']);
  const notes = m.parts[0].measures[0].entries.filter(e => e.kind === 'note');
  sfToggleAccidental(m, notes[0].id, 'sharp');
  check('sharpening only the first of two notes is mentioned', found(m, 'accidental_carry').length === 1, brief(found(m)));
  const d = m.parts[0].measures[1].entries.filter(e => e.kind === 'note')[1];
  sfToggleTie(m, d.id);
  check('taking a tie off leaves nothing behind', found(m, 'tie_mismatch').length === 0, brief(found(m)));
  sfToggleTie(m, d.id);
  check('a tie made in the editor is whole', found(m, 'tie_mismatch').length === 0, brief(found(m)));
}

print(`scan-tie-accidental-test: ${passed} passed, ${failed} failed`);
if (failed) throw new Error(`scan-tie-accidental-test failed (${failed} failures)`);
