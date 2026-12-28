'use strict';
// Scan & Fix: adding, deleting, renaming, reordering and combining staves (web/scan-staves.js).
//   /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc tests/scan-staves-test.js

let passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) passed++;
  else { failed++; print(`FAIL: ${name}${detail !== undefined ? ' — ' + detail : ''}`); }
}

print('==== scan-staves-test');
load('tests/load-scan-model.js');
for (const f of ['flags', 'preflight', 'lines', 'staves']) load(`web/scan-${f}.js`);

const note = (step, octave, dur, extra = '', lyric = '', alter = 0, staff = 0, voice = '1') =>
  `<note><pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${octave}</octave></pitch>` +
  `<duration>${dur}</duration><voice>${voice}</voice>${staff ? `<staff>${staff}</staff>` : ''}` +
  `${extra}${lyric ? `<lyric><syllabic>single</syllabic><text>${lyric}</text></lyric>` : ''}</note>`;
const rest = (dur, staff = 0, voice = '1') =>
  `<note><rest/><duration>${dur}</duration><voice>${voice}</voice>${staff ? `<staff>${staff}</staff>` : ''}</note>`;
const attrs = (div, fifths, beats, bt, clef, staves = 1) => {
  const clefXml = staves === 2
    ? `<staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef>`
    : `<clef><sign>${clef.sign}</sign><line>${clef.line}</line>${clef.oct ? `<clef-octave-change>${clef.oct}</clef-octave-change>` : ''}</clef>`;
  return `<attributes><divisions>${div}</divisions><key><fifths>${fifths}</fifths></key><time><beats>${beats}</beats><beat-type>${bt}</beat-type></time>${clefXml}</attributes>`;
};
const G2 = { sign: 'G', line: 2, oct: 0 };
const F4 = { sign: 'F', line: 4, oct: 0 };
const tempoDir = '<direction><direction-type><words>Allegro</words></direction-type><sound tempo="112"/></direction>';
const dsDir = '<direction><direction-type><words>D.S. al Coda</words></direction-type><sound dalsegno="segno"/></direction>';
const fwdRep = '<barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>';
const backRep = '<barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>';
const end1Start = '<barline location="left"><ending number="1" type="start"/></barline>';
const end1Stop = '<barline location="right"><bar-style>light-heavy</bar-style><ending number="1" type="stop"/><repeat direction="backward"/></barline>';

const roundTrip = model => sfParseMusicXml(sfExportMusicXml(model));
const partNames = model => model.parts.map(p => p.name);
const partBars = model => model.parts.map(p => p.measures.length);
const notesOf = (model, pi) => model.parts[pi].measures.map(m =>
  m.entries.filter(e => e.kind === 'note').map(e => `${e.step}${e.alter === 1 ? '#' : e.alter === -1 ? 'b' : ''}${e.octave}`).join(',') || '-'
).join(' | ');
const lyricsOf = (model, pi) => model.parts[pi].measures.map(m =>
  m.entries.filter(e => e.kind === 'note').flatMap(e => (e.lyrics || []).map(l => l.text)).join(',') || '-'
).join(' | ');
const soundingMidis = (model, pi) => model.parts[pi].measures.flatMap(m =>
  m.entries.filter(e => e.kind === 'note').map(e => e.soundingMidi)
);

function buildMainScore() {
  const partList = `<part-list>
    <score-part id="P1"><part-name>Soprano</part-name><score-instrument id="P1-I1"><instrument-name>Voice</instrument-name></score-instrument></score-part>
    <score-part id="P2"><part-name>Alto</part-name><score-instrument id="P2-I1"><instrument-name>Alto Voice</instrument-name></score-instrument></score-part>
    <score-part id="P3"><part-name>Piano</part-name><score-instrument id="P3-I1"><instrument-name>Acoustic Grand Piano</instrument-name></score-instrument></score-part>
  </part-list>`;
  const p1 = `<part id="P1">
    <measure number="0" implicit="yes">${attrs(2, 0, 4, 4, G2)}${tempoDir}${note('G', 4, 2, '', 'Up')}</measure>
    <measure number="1">${fwdRep}${note('C', 5, 4, '', 'sing')}${note('D', 5, 4, '', 'now')}</measure>
    <measure number="2"><attributes><key><fifths>2</fifths></key></attributes>${note('F', 4, 8, '', 'bright', 1)}</measure>
    <measure number="3"><attributes><time><beats>3</beats><beat-type>4</beat-type></time></attributes>${end1Start}${note('A', 4, 6, '', 'end')}${dsDir}${end1Stop}</measure>
  </part>`;
  const p2 = `<part id="P2">
    <measure number="0" implicit="yes">${attrs(2, 0, 4, 4, G2)}${rest(2)}</measure>
    <measure number="1">${note('E', 4, 8, '', 'hold')}</measure>
    <measure number="2"><attributes><key><fifths>2</fifths></key></attributes>${rest(8)}</measure>
    <measure number="3"><attributes><time><beats>3</beats><beat-type>4</beat-type></time></attributes>${note('D', 4, 6, '', 'low')}</measure>
  </part>`;
  const p3 = `<part id="P3">
    <measure number="0" implicit="yes">${attrs(2, 0, 4, 4, G2, 2)}${rest(2, 1, '1')}<backup><duration>2</duration></backup>${rest(2, 2, '5')}</measure>
    <measure number="1">${note('C', 4, 8, '', '', 0, 1, '1')}<backup><duration>8</duration></backup>${note('C', 3, 8, '', '', 0, 2, '5')}</measure>
    <measure number="2"><attributes><key><fifths>2</fifths></key></attributes>${note('D', 4, 8, '', '', 0, 1, '1')}<backup><duration>8</duration></backup>${note('D', 3, 8, '', '', 0, 2, '5')}</measure>
    <measure number="3"><attributes><time><beats>3</beats><beat-type>4</beat-type></time></attributes>${note('A', 3, 6, '', '', 0, 1, '1')}<backup><duration>6</duration></backup>${note('A', 2, 6, '', '', 0, 2, '5')}</measure>
  </part>`;
  return sfParseMusicXml(`<score-partwise version="3.1">${partList}${p1}${p2}${p3}</score-partwise>`);
}

// ---------- 1. sfAddStaff: pickup bar, key & time changes, repeats/endings, all clefs
{
  const m = buildMainScore();
  const bad = sfAddStaff(m, 0, { name: 'Bad', clef: 'zither' });
  check('add rejects unknown clef', !bad.ok && !bad.changed && !!bad.reason && m.parts.length === 3);

  const r1 = sfAddStaff(m, 1, { name: 'Tenor', clef: 'treble8' });
  check('add tenor in middle succeeds', r1.ok && r1.changed && r1.partIndex === 1);
  const r2 = sfAddStaff(m, 0, { name: 'Descant', clef: 'treble' });
  check('add treble at top succeeds', r2.ok && r2.partIndex === 0);
  const r3 = sfAddStaff(m, m.parts.length, { name: 'Bass', clef: 'bass' });
  check('add bass at bottom succeeds', r3.ok && r3.partIndex === 5);
  const r4 = sfAddStaff(m, m.parts.length, { name: 'Shaker', clef: 'percussion' });
  check('add percussion at bottom succeeds', r4.ok && r4.partIndex === 6);

  const xml = sfExportMusicXml(m);
  check('add keeps existing instrument metadata', xml.includes('Acoustic Grand Piano') && xml.includes('Alto Voice'));
  const rt = roundTrip(m);
  check('add round-trip part order and names', partNames(rt).join(',') === 'Descant,Soprano,Tenor,Alto,Piano,Bass,Shaker');
  check('add round-trip bar counts all 4', partBars(rt).every(n => n === 4));
  check('add preserves existing soprano notes and lyrics', notesOf(rt, 1) === 'G4 | C5,D5 | F#4 | A4' && lyricsOf(rt, 1) === 'Up | sing,now | bright | end');

  const tenor = rt.parts[2];
  check('added tenor has treble8 clef', tenor.staves === 1 && tenor.measures[0].clefs[0].sign === 'G' && tenor.measures[0].clefs[0].octaveChange === -1);
  check('added staff matches pickup bar implicit and duration', tenor.measures[0].implicit === true && tenor.measures[0].number === '0' && tenor.measures[0].entries.find(e => e.kind === 'rest').durationDivs === 2);
  check('added staff matches mid-song key change', tenor.measures[1].key.fifths === 0 && tenor.measures[2].key.fifths === 2);
  check('added staff matches mid-song time change and bar rest length', tenor.measures[3].time.beats === 3 && tenor.measures[3].time.beatType === 4 && tenor.measures[3].entries.find(e => e.kind === 'rest').durationDivs === 6);
  check('added staff matches forward repeat and ending/back repeat', tenor.measures[1].repeats.fwd === true && tenor.measures[3].repeats.back === 2 && tenor.measures[3].ending === '1');
  check('added bass has F4 clef', rt.parts[5].measures[0].clefs[0].sign === 'F' && rt.parts[5].measures[0].clefs[0].line === 4);
  check('added percussion has percussion clef', rt.parts[6].measures[0].clefs[0].sign === 'percussion');
}

// ---------- 2. sfDeleteStaff: score-wide marks preserved, piano deletable, last staff protected
{
  const m = buildMainScore();
  const r1 = sfDeleteStaff(m, 0);
  check('delete top staff succeeds', r1.ok && r1.changed && r1.partIndex === 0);
  const xml1 = sfExportMusicXml(m);
  check('delete keeps remaining instrument metadata', xml1.includes('Acoustic Grand Piano') && xml1.includes('Alto Voice'));
  const rt1 = roundTrip(m);
  check('delete top round-trip names and bars', partNames(rt1).join(',') === 'Alto,Piano' && partBars(rt1).join(',') === '4,4');
  check('delete top preserves alto notes and lyrics', notesOf(rt1, 0) === '- | E4 | - | D4' && lyricsOf(rt1, 0) === '- | hold | - | low');
  check('delete top moves tempo to new top part', rt1.parts[0].measures[0].tempos.length === 1 && rt1.parts[0].measures[0].tempos[0].bpm === 112);
  check('delete top moves repeats and ending to new top part', rt1.parts[0].measures[1].repeats.fwd === true && rt1.parts[0].measures[3].repeats.back === 2 && rt1.parts[0].measures[3].ending === '1');
  check('delete top moves D.S. al Coda to new top part', rt1.parts[0].measures[3].entries.some(e => _sfDetectRoadmapKindsInEntry(e).includes('ds_coda')));

  const r2 = sfDeleteStaff(rt1, 1);
  check('delete piano succeeds', r2.ok && r2.changed && r2.partIndex === 0 && rt1.parts.length === 1);
  const rt2 = roundTrip(rt1);
  check('delete piano round-trip leaves Alto', partNames(rt2).join(',') === 'Alto' && partBars(rt2).join(',') === '4');

  const snap = JSON.stringify(rt2);
  const r3 = sfDeleteStaff(rt2, 0);
  check('refuses to delete last staff and leaves model untouched', !r3.ok && !r3.changed && !!r3.reason && JSON.stringify(rt2) === snap);
}

// ---------- 3. sfRenameStaff: trim, reject empty, special XML chars, piano rename
{
  const m = buildMainScore();
  const snap = JSON.stringify(m);
  const bad = sfRenameStaff(m, 0, '   ');
  check('rename rejects whitespace-only name without changing model', !bad.ok && !bad.changed && !!bad.reason && JSON.stringify(m) === snap);

  const tricky = 'Soprano <1> & "Lead"';
  const r1 = sfRenameStaff(m, 0, `  ${tricky}  `);
  check('rename trims and accepts special chars', r1.ok && r1.changed && r1.partIndex === 0 && m.parts[0].name === tricky);
  const r2 = sfRenameStaff(m, 2, 'Keys');
  check('rename works on piano', r2.ok && r2.changed && r2.partIndex === 2);

  const xml = sfExportMusicXml(m);
  check('rename preserves instruments in header', xml.includes('Acoustic Grand Piano') && xml.includes('Alto Voice'));
  const rt = roundTrip(m);
  check('rename round-trip preserves <, & and " exactly', rt.parts[0].name === tricky && rt.parts[2].name === 'Keys' && rt.parts[1].name === 'Alto');
  check('rename round-trip preserves notes and lyrics', notesOf(rt, 0) === 'G4 | C5,D5 | F#4 | A4' && lyricsOf(rt, 0) === 'Up | sing,now | bright | end');
}

// ---------- 4. sfMoveStaff: swap, top-staff mark care, piano move, bounds
{
  const m = buildMainScore();
  const snapTop = JSON.stringify(m);
  const badUp = sfMoveStaff(m, 0, -1);
  check('move top up fails without change', !badUp.ok && !badUp.changed && JSON.stringify(m) === snapTop);
  const badDown = sfMoveStaff(m, 2, 1);
  check('move bottom down fails without change', !badDown.ok && !badDown.changed && JSON.stringify(m) === snapTop);

  const r1 = sfMoveStaff(m, 0, 1);
  check('move top down swaps with second', r1.ok && r1.changed && r1.partIndex === 1);
  const rt1 = roundTrip(m);
  check('move top down round-trip order', partNames(rt1).join(',') === 'Alto,Soprano,Piano' && partBars(rt1).join(',') === '4,4,4');
  check('move top down transfers tempo, repeat, ending and D.S. to new top',
    rt1.parts[0].measures[0].tempos.length === 1 && rt1.parts[0].measures[0].tempos[0].bpm === 112 &&
    rt1.parts[0].measures[1].repeats.fwd === true && rt1.parts[0].measures[3].repeats.back === 2 &&
    rt1.parts[0].measures[3].ending === '1' &&
    rt1.parts[0].measures[3].entries.some(e => _sfDetectRoadmapKindsInEntry(e).includes('ds_coda')));
  check('move top down avoids duplicating tempo on old top', rt1.parts[1].measures[0].tempos.length === 0);
  check('move preserves soprano notes and lyrics', notesOf(rt1, 1) === 'G4 | C5,D5 | F#4 | A4' && lyricsOf(rt1, 1) === 'Up | sing,now | bright | end');

  const r2 = sfMoveStaff(rt1, 2, -1);
  check('move piano up succeeds', r2.ok && r2.changed && r2.partIndex === 1);
  const xml2 = sfExportMusicXml(rt1);
  check('move preserves instrument metadata', xml2.includes('Acoustic Grand Piano'));
  const rt2 = roundTrip(rt1);
  check('move piano round-trip keeps staves:2 and order', partNames(rt2).join(',') === 'Alto,Piano,Soprano' && rt2.parts[1].staves === 2);
}

// ---------- 5. sfCombineStaves: conflict untouched, piano blocked, bass+key into treble sounding identical
{
  // Conflict case: Soprano and Alto both have notes in bars 1 and 3 of buildMainScore
  const mConflict = buildMainScore();
  const snap = JSON.stringify(mConflict);
  const resConf = sfCombineStaves(mConflict, 1, 0);
  check('combine conflict returns ok:false with bar numbers', !resConf.ok && !resConf.changed && Array.isArray(resConf.conflicts) && resConf.conflicts.join(',') === '1,3');
  check('combine conflict leaves model completely untouched', JSON.stringify(mConflict) === snap);

  const resPiano = sfCombineStaves(mConflict, 2, 0);
  check('combine refuses piano staff', !resPiano.ok && !resPiano.changed && JSON.stringify(mConflict) === snap);

  // Disjoint bass staff (in G major, F4 clef) combined into treble staff (in C major, G2 clef)
  const combXml = `<score-partwise version="3.1"><part-list>
    <score-part id="P1"><part-name>Treble</part-name><score-instrument id="P1-I1"><instrument-name>Voice</instrument-name></score-instrument></score-part>
    <score-part id="P2"><part-name>Bass</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">${attrs(2, 0, 4, 4, G2)}${rest(8)}</measure>
    <measure number="2">${note('E', 4, 4, '', 'high')}${note('G', 4, 4, '', 'sky')}</measure>
    <measure number="3">${rest(8)}</measure>
  </part>
  <part id="P2">
    <measure number="1">${attrs(2, 1, 4, 4, F4)}${tempoDir}${note('F', 3, 4, '', 'low', 1)}${note('G', 3, 4, '', 'hum')}</measure>
    <measure number="2">${rest(8)}</measure>
    <measure number="3">${note('C', 3, 8, '', 'deep')}${backRep}</measure>
  </part></score-partwise>`;

  const mComb = sfParseMusicXml(combXml);
  const expectedBar1Midis = soundingMidis(mComb, 1).slice(0, 2); // F#3 (54), G3 (55)
  const expectedBar2Midis = soundingMidis(mComb, 0);             // E4 (64), G4 (67)
  const expectedBar3Midis = soundingMidis(mComb, 1).slice(2);    // C3 (48)

  const resOk = sfCombineStaves(mComb, 1, 0);
  check('combine bass into treble succeeds', resOk.ok && resOk.changed && resOk.partIndex === 0 && mComb.parts.length === 1);
  const rt = roundTrip(mComb);
  check('combine round-trip keeps destination name and bar count', partNames(rt).join(',') === 'Treble' && partBars(rt).join(',') === '3');
  check('combine round-trip keeps exact sounding MIDI pitches across clef and key differences',
    soundingMidis(rt, 0).join(',') === expectedBar1Midis.concat(expectedBar2Midis, expectedBar3Midis).join(','));
  check('combine round-trip keeps lyrics from both staves', lyricsOf(rt, 0) === 'low,hum | high,sky | deep');
  check('combine carries bass clef on bar 1 and switches back to treble on bar 2',
    rt.parts[0].measures[0].clefs[0].sign === 'F' && rt.parts[0].measures[1].clefs[0].sign === 'G' && rt.parts[0].measures[2].clefs[0].sign === 'F');
  check('combine preserves tempo and repeat from removed staff',
    rt.parts[0].measures[0].tempos.length === 1 && rt.parts[0].measures[2].repeats.back === 2);

  // Combining when fromIndex < intoIndex adjusts returned partIndex
  const mCombRev = sfParseMusicXml(combXml);
  const resRev = sfCombineStaves(mCombRev, 0, 1);
  check('combine fromIndex < intoIndex returns shifted partIndex 0', resRev.ok && resRev.changed && resRev.partIndex === 0 && mCombRev.parts[0].name === 'Bass');
}

// ---------- 6. sfStaffRows
{
  const m = buildMainScore();
  sfAddStaff(m, 3, { name: 'Drums', clef: 'percussion' });
  const rows = sfStaffRows(m);
  check('staffRows returns entry per part', rows.length === 4);
  check('staffRows reports soprano counts and clef', rows[0].partIndex === 0 && rows[0].name === 'Soprano' && rows[0].staves === 1 && rows[0].clef === 'treble' && rows[0].bars === 4 && rows[0].busyBars === 4);
  check('staffRows reports alto busyBars', rows[1].name === 'Alto' && rows[1].busyBars === 2);
  check('staffRows reports piano staves:2', rows[2].name === 'Piano' && rows[2].staves === 2 && rows[2].busyBars === 3);
  check('staffRows reports added percussion with 0 busyBars', rows[3].clef === 'percussion' && rows[3].busyBars === 0);
}

// ---------- 7. sfStavesPanelHtml: controls, escaping, aria-label, disabled states, no inline styles
{
  const esc = s => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const m = buildMainScore();
  sfRenameStaff(m, 0, 'Soprano <1> & "Lead"');

  const html0 = sfStavesPanelHtml(m, 0, esc);
  check('panel uses sfLineMenuHtml classes',
    html0.includes('sf-bar-pop-sec') && html0.includes('sf-bar-pop-lbl') &&
    html0.includes('sf-bar-pop-acts') && html0.includes('sf-ebtn') && html0.includes('sf-pop-divider'));
  check('panel has no inline styles', !/\bstyle\s*=/i.test(html0));
  check('panel escapes <, & and " everywhere',
    html0.includes('Soprano &lt;1&gt; &amp; &quot;Lead&quot;') && !html0.includes('Soprano <1>'));
  check('panel has inputs and actions for every staff',
    html0.includes('data-sf-staff-name="0"') && html0.includes('data-sf-staff-name="2"') &&
    html0.includes('data-sf-staff-act="add-above"') && html0.includes('data-sf-staff-act="add-below"') &&
    html0.includes('data-sf-staff-clef') && html0.includes('data-sf-staff-into') &&
    html0.includes('data-sf-staff-act="combine"'));
  check('panel disables up on first and down on last',
    /data-sf-staff-act="up" data-i="0"[^>]*disabled/.test(html0) &&
    !/data-sf-staff-act="up" data-i="1"[^>]*disabled/.test(html0) &&
    /data-sf-staff-act="down" data-i="2"[^>]*disabled/.test(html0) &&
    !/data-sf-staff-act="delete" data-i="0"[^>]*disabled/.test(html0));
  check('panel combine select lists only other single staves (not active, not piano)',
    /<select data-sf-staff-into[^>]*><option value="1">Alto<\/option><\/select>/.test(html0));
  check('panel names active staff in add and combine sections',
    html0.includes('Add a staff next to Soprano &lt;1&gt; &amp; &quot;Lead&quot;') &&
    html0.includes('Combine Soprano &lt;1&gt; &amp; &quot;Lead&quot; with'));

  const controls = html0.match(/<(input|button|select)\b[^>]*>/gi) || [];
  check('panel puts aria-label on every control', controls.length > 0 && controls.every(tag => /\baria-label="[^"]+"/.test(tag)));

  const htmlPiano = sfStavesPanelHtml(m, 2, esc);
  check('panel omits combine section when active staff is piano', !htmlPiano.includes('data-sf-staff-into') && !htmlPiano.includes('data-sf-staff-act="combine"'));

  sfDeleteStaff(m, 1); // now Soprano + Piano only: no other single staff
  const htmlNoOther = sfStavesPanelHtml(m, 0, esc);
  check('panel omits combine section when no other single staff exists', !htmlNoOther.includes('data-sf-staff-into'));

  sfDeleteStaff(m, 1); // only 1 staff left
  const htmlOne = sfStavesPanelHtml(m, 0, esc);
  check('panel disables delete when only one staff remains', /data-sf-staff-act="delete" data-i="0"[^>]*disabled/.test(htmlOne));
}

print(`scan-staves-test: ${passed} passed, ${failed} failed`);
if (failed > 0) throw new Error(`${failed} test(s) failed`);
