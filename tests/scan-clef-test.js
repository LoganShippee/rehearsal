'use strict';
// Scan & Fix: changing a clef, including the opening one (web/scan-clef.js).
//   /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc tests/scan-clef-test.js

let passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) passed++;
  else { failed++; print(`FAIL: ${name}${detail !== undefined ? ' — ' + detail : ''}`); }
}

print('==== scan-clef-test');
load('tests/load-scan-model.js');
for (const f of ['flags', 'clef']) load(`web/scan-${f}.js`);

const CLEF = Object.fromEntries(SF_CLEF_CHOICES.map(c => [c.id, c]));
const clefXml = (sign, line, n) => `<clef${n ? ` number="${n}"` : ''}><sign>${sign}</sign><line>${line}</line></clef>`;
const change = (sign, line, n) => `<attributes>${clefXml(sign, line, n)}</attributes>`;
const note = (p, dur = 4, extra = {}) => `<note>${extra.chord ? '<chord/>' : ''}<pitch><step>${p[0]}</step>${extra.alter ? `<alter>${extra.alter}</alter>` : ''}<octave>${p[1]}</octave></pitch><duration>${dur}</duration>${extra.tie ? `<tie type="${extra.tie}"/>` : ''}<voice>${extra.staff === 2 ? 5 : 1}</voice><type>${{ 4: 'quarter', 8: 'half', 16: 'whole' }[dur]}</type>${extra.acc ? `<accidental>${extra.acc}</accidental>` : ''}<staff>${extra.staff || 1}</staff></note>`;
const score = (bars, { fifths = 0, clefs = clefXml('F', 4), staves = 1 } = {}) => sfParseMusicXml(`<score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">${bars.map((b, i) => `<measure number="${i + 1}">${i ? '' : `<attributes><divisions>4</divisions><key><fifths>${fifths}</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>${staves}</staves>${clefs}</attributes>`}${b}</measure>`).join('')}</part></score-partwise>`, { finished: true });
const names = (m, staff = 1) => m.parts[0].measures.map(b => b.entries.filter(e => e.kind === 'note' && e.staff === staff)
  .map(e => e.step + ({ 1: '#', '-1': 'b' }[e.alter] || '') + e.octave).join(' ')).join(' | ');
const signs = (m, staff = 1) => m.parts[0].measures.map((b, i) => sfGetMeasureClefChanges(m, i).filter(c => c.staff === staff).map(c => c.sign + (c.kind === 'mid' ? '~' : '')).join('') || '-').join(' ');
const reopen = m => sfParseMusicXml(sfExportMusicXml(m), { finished: true });
const at = (measureIndex, more) => ({ partIndex: 0, measureIndex, staff: 1, ...more });
const noteId = (m, bar, n) => m.parts[0].measures[bar].entries.filter(e => e.kind === 'note')[n].id;
const low = () => score([note('E3', 16), note('G3') + note('A3') + note('B3') + note('C4'), change('G', 2) + note('C5', 16), note('D5', 16)]);

{ // the opening clef
  const m = low();
  const r = sfSetClef(m, at(0), CLEF.treble);
  check('the opening clef changes, up to the next printed change', r.ok && r.changed && names(m) === 'C5 | E5 F5 G5 A5 | C5 | D5', names(m));
  check('a change to the clef already in force is no longer printed', signs(m) === '- - - -', signs(m));
  check('it saves and reopens the same', names(reopen(m)) === names(m) && signs(reopen(m)) === signs(m));

  const kept = low();
  check('keeping the names changes only the clef', sfSetClef(kept, at(0), CLEF.treble, true).changed && names(kept) === names(low()));
  check('choosing the clef already there does nothing', sfSetClef(low(), at(0), CLEF.bass).changed === false);
  const back = low();
  sfSetClef(back, at(0), CLEF.alto); sfSetClef(back, at(0), CLEF.bass);
  check('changing there and back restores the music', names(back) === names(low()) && signs(back) === signs(low()));
}
{ // from a bar or a note on
  const m = low();
  sfSetClef(m, at(1), CLEF.alto);
  check('from a bar on', names(m) === 'E3 | F4 G4 A4 B4 | C5 | D5' && signs(m) === '- C G -', names(m) + ' / ' + signs(m));

  const mid = low();
  sfSetClef(mid, at(1, { noteId: noteId(mid, 1, 2) }), CLEF.treble);
  check('from a note on, partway through a bar', names(mid) === 'E3 | G3 A3 G5 A5 | C5 | D5' && signs(mid) === '- G~ - -', names(mid) + ' / ' + signs(mid));
  check('a mid-bar change saves and reopens the same', names(reopen(mid)) === names(mid) && signs(reopen(mid)) === signs(mid), signs(reopen(mid)));
  const id = sfGetMeasureClefChanges(mid, 1)[0].entryId;
  const again = sfCloneModel(mid);
  sfSetClef(again, at(1, { entryId: id }), CLEF.tenor);
  // Bar 3's own treble clef stopped being a change, so this one now runs to the end.
  check('a printed mid-bar change can be switched', signs(again) === '- C~ - -' && names(again) === 'E3 | G3 A3 F4 G4 | B3 | C4', names(again) + ' / ' + signs(again));
  sfSetClef(mid, at(1, { entryId: id }), CLEF.bass);
  check('switching it to the clef before it takes it out', signs(mid) === '- - - -' && names(mid) === 'E3 | G3 A3 B3 C4 | E3 | F3', names(mid) + ' / ' + signs(mid));

  const first = low();
  sfSetClef(first, at(1, { noteId: noteId(first, 1, 0) }), CLEF.alto);
  check('the first note of a bar means the barline', signs(first) === '- C G -', signs(first));

  const chord = score([note('E3', 8) + note('G3', 8) + note('B3', 8, { chord: true })]);
  sfSetClef(chord, at(0, { noteId: noteId(chord, 0, 2) }), CLEF.treble);
  check('a chord moves as one', names(chord) === 'E3 E5 G5' && names(reopen(chord)) === names(chord), names(chord));
}
{ // a change printed at the end of the bar before
  const m = score([note('E3', 16) + change('G', 2), note('C5', 16), note('D5', 16)]);
  sfSetClef(m, at(1), CLEF.alto);
  check('replaces a change printed just before the barline', names(m) === 'E3 | D4 | E4' && names(reopen(m)) === names(m) && sfGetMeasureClefChanges(m, 0).length === 0, names(m) + ' / ' + signs(m));
}
{ // sharps, flats and ties
  const m = score([note('F3', 4, { alter: 1, acc: 'sharp' }) + note('F3', 4, { alter: 1 }) + note('B3', 8, { tie: 'start' }), note('B3', 16, { tie: 'stop' })], { fifths: 1 });
  sfSetClef(m, at(0), CLEF.treble);
  check('printed sharps stay and carry through the bar', names(m) === 'D#5 D#5 G5 | G5', names(m));
  check('ties hold when both ends move', m.parts[0].measures[1].entries.some(e => (e.ties || []).includes('stop')));
  const cut = score([note('B3', 16, { tie: 'start' }), note('B3', 16, { tie: 'stop' })]);
  sfSetClef(cut, at(1), CLEF.treble);
  check('a tie across the change goes when the notes no longer match', !cut.parts[0].measures.some(b => b.entries.some(e => (e.ties || []).length)));
}
{ // piano hands, and the tenor clef's octave
  const m = score([note('C5', 16) + '<backup><duration>16</duration></backup>' + note('E3', 16, { staff: 2 }), note('D5', 16) + '<backup><duration>16</duration></backup>' + note('G3', 16, { staff: 2 })], { staves: 2, clefs: clefXml('G', 2, 1) + clefXml('F', 4, 2) });
  sfSetClef(m, at(0, { staff: 2 }), CLEF.treble);
  check('only the hand that was picked changes', names(m, 1) === 'C5 | D5' && names(m, 2) === 'C5 | E5', names(m, 1) + ' / ' + names(m, 2));
  check('and it saves', names(reopen(m), 2) === 'C5 | E5');
  const t = score([note('C5', 16)], { clefs: clefXml('G', 2) });
  sfSetClef(t, at(0), CLEF.treble8);
  check('Treble 8 sounds an octave lower', names(t) === 'C4' && names(reopen(t)) === 'C4');
}
{ // the menu
  const m = low();
  const html = sfClefPopHtml(m, at(0), 'm. 1 · <Piano>', s => s.replace(/</g, '&lt;'));
  check('marks the clef in force, and an opening clef can not be removed', /ebtn on" data-sf-clef="bass"/.test(html) && !/sf-clef-remove/.test(html) && !/<Piano>/.test(html));
  check('a printed change can be removed', /sf-clef-remove/.test(sfClefPopHtml(m, at(2), '', String)));
}

print(`scan-clef-test: ${passed} passed, ${failed} failed`);
if (failed > 0) throw new Error(`scan-clef-test failed (${failed} failures)`);
