'use strict';
// Scan & Fix: typing words in every voice, bar by bar (web/scan-lyric-route.js).
//   /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc tests/scan-lyric-route-test.js

let passed = 0, failed = 0;
function check(name, got, want) {
  if (JSON.stringify(got) === JSON.stringify(want)) passed++;
  else { failed++; print(`FAIL: ${name} — got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`); }
}
['model', 'lines', 'flags', 'repair-asks', 'lyric-route'].forEach(f => load(`web/scan-${f}.js`));

// Each part is a list of bars; a bar is words separated by spaces, one beat each:
//   r rest · _ a note with no word · Dou- a syllable that carries on · (_ and _) a slur's ends · love= held on
const note = w => {
  if (w === 'r') return '<note><rest/><duration>1</duration><voice>1</voice><type>quarter</type></note>';
  const slur = w[0] === '(' ? 'start' : w.endsWith(')') ? 'stop' : '';
  const word = w.replace(/[()_=-]/g, '');
  return `<note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type>${
    slur ? `<notations><slur type="${slur}" number="1"/></notations>` : ''}${
    word ? `<lyric number="1"><syllabic>${w.includes('-') ? 'begin' : 'single'}</syllabic><text>${word}</text>${w.includes('=') ? '<extend/>' : ''}</lyric>` : ''}</note>`;
};
const score = parts => {
  const names = Object.keys(parts);
  return sfParseMusicXml(`<score-partwise version="3.1"><part-list>${names.map((n, i) => `<score-part id="P${i + 1}"><part-name>${n}</part-name></score-part>`).join('')}</part-list>${
    names.map((n, i) => `<part id="P${i + 1}">${parts[n].map((bar, b) => `<measure number="${b + 1}">${
      b ? '' : '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>'}${
      bar.split(' ').map(note).join('')}</measure>`).join('')}</part>`).join('')}</score-partwise>`);
};
const sung = (m, p, b) => m.parts[p].measures[b].entries.filter(e => e.kind === 'note' && !e.isRest);
// A note as "part.bar.which", counting from 1.
const at = (m, id) => {
  if (!id) return null;
  const f = sfFindEntry(m, id);
  return `${f.partIndex + 1}.${f.measureIndex + 1}.${sung(m, f.partIndex, f.measureIndex).findIndex(e => e.id === id) + 1}`;
};
const onePage = () => 1;
// Press Space over and over from a note, as if every bar had words typed in it.
const everyBarTyped = (m, route) => { m.parts[0].measures.forEach((_, i) => route.typed.add(i)); return route; };
const walk = (m, startId, steps, pageOf = onePage, route = everyBarTyped(m, sfStartLyricRoute(m, startId, 1))) => {
  const out = [];
  let id = startId;
  for (let i = 0; i < steps && id; i++) out.push(at(m, id = sfStepLyricRoute(m, route, id, 1, 1, pageOf)));
  return out;
};

// Double, double, toil: the second voice answers a beat or two later.
{
  const m = score({ 'Voice 1': ['Dou- ble r r', '_ _ _ r'], 'Voice 2': ['r r _ _', 'r r r r'], Piano: ['_ _ _ _', '_ _ _ _'] });
  const start = sung(m, 0, 0)[0].id;
  check('fill the bar, then the other voice, then back', walk(m, start, 7), ['1.1.2', '2.1.1', '2.1.2', '1.2.1', '1.2.2', '1.2.3', null]);

  const route = everyBarTyped(m, sfStartLyricRoute(m, start, 1));
  const [dou, ble] = sung(m, 1, 0);
  check('suggests the first voice’s words in order', [dou, ble].map(e => sfRouteSuggestion(m, route, e.id, 1)).map(s => [s.text, s.syllabic]),
    [['Dou', 'begin'], ['ble', sfGetNoteLyricInfo(sung(m, 0, 0)[1], 1).syllabic]]);
  check('no such suggestion in the first voice', sfRouteSuggestion(m, route, start, 1), null);
  check('says where it has moved to', sfRoutePlace(m, route, dou.id), { voice: 'Voice 2', home: 'Voice 1', bar: sfRepairBarNumber(m, 0) });
  check('says nothing in the first voice', sfRoutePlace(m, route, start), null);

  check('the way back is where the first voice left off', at(m, sfRouteWayBack(m, { home: route.home, trail: [start, sung(m, 0, 0)[1].id, dou.id] })), '1.2.1');

  // An echo that starts late and runs over the barline follows the words, not the beats.
  const echo = score({ Soprano: ['fall at night r', 'oh the rain r'], Alto: ['r r fall at', '_ _ _ _'] });
  const next = sung(echo, 1, 1)[0], echoRoute = sfStartLyricRoute(echo, sung(echo, 0, 0)[0].id, 1);
  check('suggests what came next in the first voice', sfRouteSuggestion(echo, echoRoute, next.id, 1).text, 'night');
  sfSetNoteLyric(echo, next.id, 'night', { verse: 1 });
  check('and carries on from there', sfRouteSuggestion(echo, echoRoute, sung(echo, 1, 1)[1].id, 1).text, 'oh');

  // Going back retraces the same notes, and going forward again visits them again.
  walk(m, start, 4, onePage, route);
  let id = sung(m, 0, 1)[0].id;
  const back = [];
  for (let i = 0; i < 4; i++) back.push(at(m, id = sfStepLyricRoute(m, route, id, -1, 1, onePage)));
  check('back retraces the path', back, ['2.1.2', '2.1.1', '1.1.2', '1.1.1']);
  check('and forward follows it again', walk(m, id, 3, onePage, route), ['1.1.2', '2.1.1', '2.1.2']);
}

// A scan that calls both lines "Voice", and one part on two staves.
{
  const place = xml => { const m = sfParseMusicXml(xml), n = sung(m, 1, 0)[0]; const p = sfRoutePlace(m, sfStartLyricRoute(m, sung(m, 0, 0)[0].id, 1), n.id); return [p.voice, p.home]; };
  const xml = sfExportMusicXml(score({ Soprano: ['_'], Alto: ['_'] }));
  check('different names are used', place(xml), ['Alto', 'Soprano']);
  check('lines with the same name go by place', place(xml.replace(/>(Soprano|Alto)</g, '>Voice<')), ['the second line', 'the top line']);
}

// Voices that already have their words are never visited.
{
  const m = score({ Soprano: ['la la la la', '_ _ _ _'], Alto: ['la la la la', '_ _ _ _'], Tenor: ['Glo- _ _ ri', '_ _ _ _'], Bass: ['love= _ _ _', '_ _ _ _'] });
  check('finished, hyphenated and held bars are skipped', walk(m, sung(m, 0, 0)[3].id, 1), ['1.2.1']);
  const slurred = score({ Soprano: ['la la la la', '_'], Alto: ['(la _ _) la', '_'], Tenor: ['(la _ _) _', '_'] });
  check('notes under a slur are not missing, but the one after is', walk(slurred, sung(slurred, 0, 0)[3].id, 2), ['3.1.4', '1.2.1']);
}

// A word split across the barline still needs its ending.
{
  const m = score({ Soprano: ['la la la la', 'la _'], Alto: ['la la la Dou-', '_ _'] });
  check('the next syllable over the barline counts', walk(m, sung(m, 0, 1)[1].id, 1), ['2.2.1']);
}

// Bars where the first voice rests, and the end of the song.
{
  const m = score({ Soprano: ['_', 'r', 'r', '_'], Alto: ['la', '_', '_', '_'], Tenor: ['_', 'r', '_', 'la'] });
  check('stops in bars where the first voice rests', walk(m, sung(m, 0, 0)[0].id, 7), ['3.1.1', '2.2.1', '2.3.1', '3.3.1', '1.4.1', '2.4.1', null]);
  check('a rest that runs onto a later page stops there', walk(m, sung(m, 0, 0)[0].id, 3, mi => (mi < 2 ? 1 : 2)), ['3.1.1', '2.2.1', '2.3.1']);
  const far = score({ Soprano: ['_', 'r', 'r', '_'], Alto: ['la', 'r', '_', '_'] });
  check('never leaps to a bar on another page', walk(far, sung(far, 0, 0)[0].id, 1, mi => (mi < 2 ? 1 : 2)), [null]);
}

// Only singers.
{
  const m = score({ Soprano: ['_', '_'], Flute: ['_', '_'], 'Alto Recorder': ['_', '_'], Tambourine: ['_', '_'], 'Part 5': ['_', '_'], Organ: ['_', '_'] });
  check('instruments and unnamed parts with no words are skipped', walk(m, sung(m, 0, 0)[0].id, 1), ['1.2.1']);
  check('one sung line needs no switch', sfSungStaves(m).length, 1);
  sfSetNoteLyric(m, sung(m, 4, 1)[0].id, 'la', { verse: 1 });
  check('an unnamed part with words is a voice', walk(m, sung(m, 0, 0)[0].id, 1), ['5.1.1']);
}

// Passing through finished words without typing: an empty staff is only a stop if that voice has words
// elsewhere and sings this bar differently.
{
  const pass = (m, steps) => walk(m, sung(m, 0, 0)[0].id, steps, onePage, sfStartLyricRoute(m, sung(m, 0, 0)[0].id, 1));
  check('a staff that never prints words is left alone', pass(score({ Soprano: ['la', 'la'], Bass: ['_ _', '_ _'] }), 1), ['1.2.1']);
  const m = score({ Soprano: ['la la r r', 'la la r r', 'la'], Alto: ['_ _ r r', 'r _ _ r', 'la'] });
  check('a different bar is still visited', pass(m, 4), ['1.1.2', '1.2.1', '1.2.2', '2.2.1']);
}

// Starting in a lower voice works the same way, and each verse is its own pass.
{
  const m = score({ Soprano: ['_ _', 'la'], Alto: ['_ _', '_'] });
  const start = sung(m, 1, 0)[0].id, route = everyBarTyped(m, sfStartLyricRoute(m, start, 1));
  check('start in the alto', walk(m, start, 4, onePage, route), ['2.1.2', '1.1.1', '1.1.2', '2.2.1']);
  sfStepLyricRoute(m, route, start, 1, 2, onePage);
  check('changing verse starts a fresh path', [route.verse, route.trail, route.typed.size], [2, [start], 0]);
  sfRouteWordAdded(route, 0, 3);
  check('the first word of a verse counts as typed', walk(m, sung(m, 1, 0)[1].id, 1, onePage, Object.assign(route, { verse: 1 })), ['1.1.1']);
}

print(`${passed} passed, ${failed} failed`);
if (failed) quit(1);
