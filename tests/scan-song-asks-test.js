'use strict';
// Scan & Fix: questions about the whole song (web/scan-song-asks.js).
//   /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc tests/scan-song-asks-test.js

let passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) passed++;
  else { failed++; print(`FAIL: ${name}${detail !== undefined ? ' — ' + detail : ''}`); }
}

print('==== scan-song-asks-test');
load('tests/load-scan-model.js');
for (const f of ['song-asks', 'flags']) load(`web/scan-${f}.js`);

const n = (dur, type, tm = '') => `<note><pitch><step>B</step><octave>4</octave></pitch><duration>${dur}</duration><voice>1</voice><type>${type}</type>${tm && `<time-modification><actual-notes>${tm[0]}</actual-notes><normal-notes>${tm[1]}</normal-notes></time-modification>`}</note>`;
const whole = n(24, 'whole');
const trip = n(2, 'eighth', '32').repeat(3);                          // one beat of triplet eighths
const swung = (n(4, 'quarter', '32') + n(2, 'eighth', '32')).repeat(2); // two beats, two triplets
const dup = n(9, 'quarter', '23').repeat(2);
const clef = sign => `<attributes><clef><sign>${sign}</sign><line>${sign === 'G' ? 2 : 4}</line></clef></attributes>`;
const song = parts => sfParseMusicXml(`<score-partwise version="3.1"><part-list>${parts.map((_, i) => `<score-part id="P${i}"><part-name>Voice ${i}</part-name></score-part>`).join('')}</part-list>${parts.map((bars, i) => `<part id="P${i}">${bars.map((b, m) => `<measure number="${m + 1}">${m ? '' : '<attributes><divisions>6</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>'}${b}</measure>`).join('')}</part>`).join('')}</score-partwise>`, { finished: true });
const count = model => { const f = sfFindSongThings([{ model }]); return `${f.triplet.length} ${f.duplet.length} ${f.clef.length}`; };
const bar = trip + n(6, 'quarter') + n(12, 'half');

check('counts one triplet', count(song([[whole, bar]])) === '1 0 0', count(song([[whole, bar]])));
check('triplets side by side are counted apart', count(song([[trip.repeat(4)]])) === '4 0 0', count(song([[trip.repeat(4)]])));
check('long-short triplets are counted apart', count(song([[swung + n(12, 'half')]])) === '2 0 0', count(song([[swung + n(12, 'half')]])));
check('the same moment in every part counts once', count(song([[bar], [bar], [bar]])) === '1 0 0');
check('counts a duplet', count(song([[dup + n(6, 'quarter')]])) === '0 1 0', count(song([[dup + n(6, 'quarter')]])));
check('counts clef changes, not the opening clef', count(song([[whole, clef('F') + whole, whole, clef('G') + whole]])) === '0 0 2', count(song([[whole, clef('F') + whole, whole, clef('G') + whole]])));

{
  const one = sfFindSongThings([{ model: song([[whole, bar]]) }]);
  check('asks in the editor when there is one', sfNextSongAsk(one, null, true) === 'triplet' && sfSongAskText('triplet', one.triplet) === 'Found 1 triplet (bar 2). Does this song use triplets?', sfSongAskText('triplet', one.triplet));
  const couple = sfFindSongThings([{ model: song([[bar, bar]]) }]);
  check('and when there are a couple', sfNextSongAsk(couple, {}, true) === 'triplet' && /^Found 2 triplets \(first in bar 1\)\. Does this song use triplets\?/.test(sfSongAskText('triplet', couple.triplet)), sfSongAskText('triplet', couple.triplet));
  const many = sfFindSongThings([{ model: song([[trip.repeat(4)]]) }]);
  check('not in the editor when the song is full of them', sfNextSongAsk(many, null, true) === undefined && sfNextSongAsk(many, null) === 'triplet');
  check('an answer settles it', sfNextSongAsk(one, { triplet: 'yes' }, true) === undefined && sfNextSongAsk(one, { triplet: 'no' }, true) === undefined);
  check('Review later moves on during live scan but returns in editor', sfNextSongAsk(one, { triplet: 'later' }, false) === undefined && sfNextSongAsk(one, { triplet: 'later' }, true) === 'triplet');
  check('Review later still counts as pending question', sfCountPendingSongAsks(one, { triplet: 'later' }) === 1 && sfCountPendingSongAsks(one, { triplet: 'yes' }) === 0);
  const live = sfFindSongThings([{ page: 1, model: song([[whole]]) }, { page: 2, model: song([[clef('F') + whole, clef('G') + whole]]) }]);
  check('while scanning it uses the same wording with page and bar', sfSongAskText('clef', live.clef) === 'Found 1 clef change (page 2, bar 2). Does this song switch clefs?', sfSongAskText('clef', live.clef));
}
{
  const m = song([[whole, bar, whole]]);
  const flags = answers => sfAnalyzeFlags(m, { songAnswers: answers }).measures.map(x => (x.flagged ? 1 : 0)).join('');
  check('asking never flags anything or holds up Save', flags(null) === '000' && flags({ triplet: 'yes' }) === '000' && new SfSaveGate(sfAnalyzeFlags(m)).canSave());
  check('"No" flags each one', flags({ triplet: 'no' }) === '010', flags({ triplet: 'no' }));
  const gate = new SfSaveGate(sfAnalyzeFlags(m, { songAnswers: { triplet: 'no' } }));
  check('a flagged one can be confirmed', !gate.canSave() && (gate.visitMeasure(1), gate.confirmMeasure(1), gate.canSave()));
  gate.syncFlags(sfAnalyzeFlags(m, { songAnswers: { triplet: 'yes' } }));
  check('changing the answer lifts the flag', gate.canSave());
}

print(`scan-song-asks-test: ${passed} passed, ${failed} failed`);
if (failed > 0) throw new Error(`scan-song-asks-test failed (${failed} failures)`);
