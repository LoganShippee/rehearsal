'use strict';
// Scan & Fix: telling the singers' line from the instrument's (web/scan-lines.js, scan-preflight.js).
//   /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc tests/scan-lines-test.js

let passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) passed++;
  else { failed++; print(`FAIL: ${name}${detail !== undefined ? ' — ' + detail : ''}`); }
}

print('==== scan-lines-test');
load('tests/load-scan-model.js');
for (const f of ['flags', 'preflight', 'lines']) load(`web/scan-${f}.js`);

const note = (step, dur, extra = '', lyric = '') =>
  `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>${dur}</duration>${extra.includes('T') ? '<tie type="start"/>' : ''}${extra.includes('S') ? '<tie type="stop"/>' : ''}<voice>1</voice>` +
  `${/[ab]/.test(extra) ? `<notations><slur type="${extra.includes('a') ? 'start' : 'stop'}" number="1"/></notations>` : ''}${lyric ? `<lyric><syllabic>single</syllabic><text>${lyric}</text></lyric>` : ''}</note>`;
const rest = dur => `<note><rest/><duration>${dur}</duration><voice>1</voice></note>`;
const attrs = (div, clef) => `<attributes><divisions>${div}</divisions><key><fifths>1</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>${clef[0]}</sign><line>${clef[1]}</line></clef></attributes>`;
const tempo = '<direction><direction-type><words>Slower</words></direction-type><sound tempo="60"/></direction>';
const loud = '<direction><direction-type><dynamics><f/></dynamics></direction-type></direction>';
const closing = '<barline location="right"><bar-style>light-heavy</bar-style></barline>';
const bars = list => list.map((b, i) => `<measure number="${i + 1}">${b}</measure>`).join('');
// Bars 3 and 4 of the top line are the flute's; the singers have dropped to the second line.
const score = (names, clefB = 'G2') => `<score-partwise version="3.1"><part-list>${names.map((n, i) => `<score-part id="P${i + 1}"><part-name>${n}</part-name></score-part>`).join('')}</part-list>
<part id="P1">${bars([
    attrs(2, 'G2') + note('G', 8, '', 'one'), note('A', 8, 'Ta', 'two'),
    loud + note('A', 8, 'Sb'), tempo + note('C', 4) + note('D', 4, 'T') + closing,
    note('D', 8, 'S'), note('E', 8, '', 'six')])}</part>
<part id="P2">${bars([attrs(1, clefB) + rest(4), rest(4), rest(4), note('E', 4, '', 'four') + closing, rest(4), rest(4)])}</part></score-partwise>`;
const parse = (names = ['Voice 1', 'Voice 2'], clef) => sfParseMusicXml(score(names, clef));
const tune = (model, pi) => model.parts[pi].measures.map(m => m.entries.filter(e => e.kind === 'note').map(e => e.step).join('') || '-').join(' ');
const question = { startBar: 2, endBar: 3, page: 1, staffIndex: 4, lineIndex: 0, partIndex: 0, otherPartIndex: 1, guess: 'voice' };

// ---------- the setup question
{
  check('not sure is the default', sfDefaultScanHints().otherLines === 'auto' && sfNormalizeScanHints({}).otherLines === 'auto' && !sfHasCustomHints({}));
  for (const v of ['none', 'instrument', 'percussion', 'both']) {
    check(`keeps "${v}"`, sfNormalizeScanHints({ otherLines: v }).otherLines === v && sfHasCustomHints({ otherLines: v }));
  }
  check('rejects junk', sfNormalizeScanHints({ otherLines: 'kazoo' }).otherLines === 'auto');
  check('dropped for a lone part or piano', ['single-part', 'piano-solo'].every(setup => sfNormalizeScanHints({ setup, otherLines: 'both' }).otherLines === 'auto'));
}

// ---------- swapping bars
{
  const model = parse(), before = JSON.stringify(sfExportMusicXml(model));
  check('swap works', sfSwapLineBars(model, 0, 1, 2, 3).ok);
  check('music traded places', tune(model, 0) === 'G A - E D E' && tune(model, 1) === '- - A CD - -', tune(model, 0) + ' / ' + tune(model, 1));
  const flute = model.parts[1].measures;
  check('notes keep their length', flute[2].entries.find(e => e.kind === 'note').durationQ === 4 && model.parts[0].measures[3].entries.find(e => e.kind === 'note').durationQ === 4);
  check('second note keeps its beat', flute[3].entries.filter(e => e.kind === 'note')[1].onsetQ === 2);
  check('dynamics go with the music', flute[2].entries.some(e => /<f\s*\/>/.test(e.rawXml || '')));
  check('tempo stays on the top line', model.parts[0].measures[3].tempos.length === 1 && flute[3].tempos.length === 0);
  for (const part of model.parts) check(`${part.name} ends bar 4 with its barline`, part.measures[3].entries.filter(e => e.tag === 'barline').length === 1 && part.measures[3].entries.at(-1).tag === 'barline');
  check('ties across the edges are gone', model.parts.every(p => p.measures.every(m => m.entries.every(e => !(e.ties || []).length))));
  check('slurs across the edges are gone', !/<slur/.test(sfExportMusicXml(model)));
  check('ids match their new places', flute[2].entries.every((e, i) => e.id === `p1_m2_e${i}` && e.partIndex === 1));
  check('sourceParts follows the music', JSON.stringify(sfLineSourceParts(model)) === '[[0,0,1,1,0,0],[1,1,0,0,1,1]]', JSON.stringify(sfLineSourceParts(model)));
  check('sources survive a copy', JSON.stringify(sfLineSourceParts(sfCloneModel(model))) === JSON.stringify(sfLineSourceParts(model)));
  model.parts[0].measures[5].sourceMeasureIndex = null;
  check('an added bar has no source', sfLineSourceParts(model)[0][5] === null);
  const again = sfParseMusicXml(sfExportMusicXml(model));
  check('saved score reads back the same', tune(again, 0) === tune(model, 0) && tune(again, 1) === tune(model, 1) &&
    again.parts.every((p, pi) => p.measures.every((m, mi) => m.entries.filter(e => e.kind === 'note').every((e, i) => e.durationQ === model.parts[pi].measures[mi].entries.filter(x => x.kind === 'note')[i].durationQ))));
  const back = parse();
  sfSwapLineBars(back, 0, 1, 0, 5);
  sfSwapLineBars(back, 0, 1, 0, 5);
  check('swapping the whole line twice changes nothing', JSON.stringify(sfExportMusicXml(back)) === before);
}
{
  const model = parse(undefined, 'F4');   // singers written in bass clef on the second line
  sfSwapLineBars(model, 0, 1, 2, 3);
  const clefs = pi => sfParseMusicXml(sfExportMusicXml(model)).parts[pi].measures.map(m => m.clefs[0].sign).join('');
  check('notes keep the clef they were written in', clefs(0) === 'GGGFGG' && clefs(1) === 'FFGGFF', clefs(0) + ' ' + clefs(1));
}
{
  const model = parse();
  check('refuses bad ranges and parts', !sfSwapLineBars(model, 0, 0, 1, 2).ok && !sfSwapLineBars(model, 0, 1, 4, 9).ok && !sfSwapLineBars(model, 0, 2, 0, 1).ok);
  model.parts[1].staves = 2;
  check('refuses a piano part', !sfSwapLineBars(model, 0, 1, 2, 3).ok);
}

// ---------- questions
{
  const first = parse();
  const history = new SfHistory(first, 10);
  const working = sfCloneModel(first);
  check('question is waiting', sfPendingLineQuestions(first, [question]).length === 1);
  check('question reads plainly', sfLineQuestionText(first, question) === 'Bars 3–4: is the top line singers or the instrument?', sfLineQuestionText(first, question));
  const res = sfAnswerLineQuestion(working, question, 'instrument');
  history.push('Set line', working);
  check('the other answer moves the bars', res.ok && res.moved && tune(history.current(), 0) === 'G A - E D E');
  check('answered question is not asked again', sfPendingLineQuestions(history.current(), [question]).length === 0);
  check('nor is its mirror image', sfPendingLineQuestions(history.current(), [{ ...question, partIndex: 1, otherPartIndex: 0, guess: 'instrument' }]).length === 0);
  history.undo();
  check('one Undo takes the answer back', tune(history.current(), 0) === tune(first, 0) && sfPendingLineQuestions(history.current(), [question]).length === 1);
  const agreed = sfCloneModel(first);
  check('agreeing moves nothing but is remembered', !sfAnswerLineQuestion(agreed, question, 'voice').moved && tune(agreed, 0) === tune(first, 0) && !sfPendingLineQuestions(agreed, [question]).length);
  const shorter = sfCloneModel(first);
  shorter.parts.forEach(p => p.measures.shift());
  sfReindexModelParts(shorter);
  sfAnswerLineQuestion(shorter, question, 'instrument');
  check('finds the bars after an earlier bar was deleted', tune(shorter, 0) === 'A - E D E', tune(shorter, 0));
  check('bad payloads ask nothing', !sfPendingLineQuestions(first, undefined).length && !sfPendingLineQuestions(first, [null, {}, { ...question, otherPartIndex: 7 }]).length);
}

// ---------- by hand
{
  const model = parse();
  check('the nearly empty line is taken as the instrument’s', sfLineTarget(model, 0, 'instrument', 2, 3) === 1);
  check('already right says so', !sfSetLineRole(model, 0, 2, 3, 'voice').changed);
  check('moves the bars', sfSetLineRole(model, 0, 2, 3, 'instrument').changed && tune(model, 1) === '- - A CD - -');
  check('and stops the scan asking', sfPendingLineQuestions(model, [question]).length === 0);
  check('and back again', sfSetLineRole(model, 1, 2, 3, 'voice').changed && tune(model, 1) === '- - - E - -');
  const named = parse(['Flute', 'Voice']);
  check('names win over how full a line is', sfLineTarget(named, 0, 'voice', 2, 3) === 1 && sfLineTarget(named, 0, 'instrument', 2, 3) === 0);
  check('bass singers are not a tuba', sfLineNamedRole({ name: 'Bass' }) === 'voice' && sfLineNamedRole({ name: 'C Instrument' }) === 'instrument');
  const none = parse(['Soprano', 'Piano']);
  const res = sfSetLineRole(none, 0, 2, 3, 'instrument');
  check('no instrument line: says so, changes nothing', !res.ok && !!res.message && tune(none, 0) === tune(parse(), 0));
}

// ---------- small scores for the cases below
// Each line: { name, bars: ['CD', '-', ...], fifths, chromatic, clef }. Notes are quarters, "-" is a rest.
const RAW = {};
const lines = list => sfParseMusicXml(`<score-partwise version="3.1"><part-list>${list.map((l, i) => `<score-part id="P${i + 1}"><part-name>${l.name}</part-name></score-part>`).join('')}</part-list>${
  list.map((l, i) => `<part id="P${i + 1}">${bars(l.bars.map((b, mi) => (mi ? '' : `<attributes><divisions>1</divisions><key><fifths>${l.fifths || 0}</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>${(l.clef || 'G2')[0]}</sign><line>${(l.clef || 'G2')[1]}</line></clef>${l.chromatic ? `<transpose><chromatic>${l.chromatic}</chromatic></transpose>` : ''}</attributes>`) +
    (RAW[b] || (b === '-' ? rest(4) : b.replace(/([A-G])(#?)/g, (all, step, sharp) => `<note><pitch><step>${step}</step>${sharp ? '<alter>1</alter>' : ''}<octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type>${sharp ? '<accidental>sharp</accidental>' : ''}</note>`)))))}</part>`).join('')}</score-partwise>`);
const sounding = (model, pi) => model.parts[pi].measures.map(m => m.entries.filter(e => e.kind === 'note').map(e => e.soundingMidi).join(',')).join(' ');

// 1. Two unsure lines in the same bars
{
  const q = (partIndex, otherPartIndex, guess) => ({ startBar: 1, endBar: 1, partIndex, otherPartIndex, guess });
  const model = lines([{ name: 'Voice 1', bars: ['CCCC', '-', 'CCCC'] }, { name: 'Voice 2', bars: ['DDDD', '-', 'DDDD'] },
    { name: 'Flute', bars: ['EEEE', 'AAAA', 'EEEE'] }, { name: 'Oboe', bars: ['FFFF', 'BBBB', 'FFFF'] }]);
  const both = [q(2, 0, 'instrument'), q(3, 0, 'instrument')];
  sfAnswerLineQuestion(model, both[0], 'voice');
  check('1: the second question is still asked', sfPendingLineQuestions(model, both).length === 1);
  sfAnswerLineQuestion(model, both[1], 'voice');
  check('1: both lines end up with singers', tune(model, 0) === 'CCCC AAAA CCCC' && tune(model, 1) === 'DDDD BBBB DDDD' && tune(model, 2) === 'EEEE - EEEE' && tune(model, 3) === 'FFFF - FFFF',
    [0, 1, 2, 3].map(i => tune(model, i)).join(' / '));
  const mirror = lines([{ name: 'Voice 1', bars: ['CCCC', 'AAAA'] }, { name: 'Voice 2', bars: ['DDDD', 'BBBB'] }, { name: 'Flute', bars: ['EEEE', '-'] }, { name: 'Oboe', bars: ['FFFF', '-'] }]);
  sfAnswerLineQuestion(mirror, q(0, 2, 'voice'), 'instrument');
  sfAnswerLineQuestion(mirror, q(1, 2, 'voice'), 'instrument');
  check('1: and both can be instruments', tune(mirror, 2) === 'EEEE AAAA' && tune(mirror, 3) === 'FFFF BBBB' && tune(mirror, 0) === 'CCCC -' && tune(mirror, 1) === 'DDDD -');
  const full = lines([{ name: 'Voice', bars: ['CCCC', 'AAAA'] }, { name: 'Flute', bars: ['EEEE', 'BBBB'] }]);
  sfAnswerLineQuestion(full, q(0, 1, 'voice'), 'instrument');
  check('1: with no free line the two trade', tune(full, 0) === 'CCCC BBBB' && tune(full, 1) === 'EEEE AAAA');
}
// 2. Transposing instruments: clarinet in B flat, written a tone higher than it sounds
{
  const make = () => lines([{ name: 'Voice', bars: Array(8).fill('CEF#G') }, { name: 'Clarinet', bars: Array(8).fill('DEAG#'), fifths: 2, chromatic: -2 }]);
  const model = make(), was = [sounding(model, 0).split(' ')[2], sounding(model, 1).split(' ')[2]];
  sfSwapLineBars(model, 0, 1, 2, 2);
  check('2: the moved notes sound the same', sounding(model, 0).split(' ')[2] === was[1] && sounding(model, 1).split(' ')[2] === was[0]);
  const spelled = pi => model.parts[pi].measures[2].entries.filter(e => e.kind === 'note').map(e => e.step + (e.alter > 0 ? '#' : e.alter < 0 ? 'b' : '') + (e.accidental ? '!' : '')).join(' ');
  check('2: spelled for the new key', spelled(1) === 'D F# G#! A' && spelled(0) === 'C D G F#!', spelled(1) + ' / ' + spelled(0));
  const again = sfParseMusicXml(sfExportMusicXml(model));
  check('2: both keys survive saving', again.parts.length === 2 && again.parts[0].measures.every(m => m.key.fifths === 0) && again.parts[1].measures.every(m => m.key.fifths === 2));
  check('2: and so do the pitches', [0, 1].every(pi => sounding(again, pi) === sounding(model, pi)));
  const back = make();
  sfSwapLineBars(back, 0, 1, 2, 5); sfSwapLineBars(back, 0, 1, 2, 5);
  check('2: twice is back to the start', sfExportMusicXml(back) === sfExportMusicXml(make()));
}
// 3. Which line it says
{
  const model = parse();
  check('3: no line number, no guess', sfLineQuestionText(model, { ...question, lineIndex: undefined }) === 'Bars 3–4: is this line singers or the instrument?');
  check('3: counts within its own system', sfLineQuestionText(model, { ...question, lineIndex: 1 }).includes('the second line'));
}
// 4. Names the scan service writes, read from the service itself so the two lists cannot drift apart
{
  const py = readFile('tools/omr-service/homr_merge.py');
  const block = name => new RegExp(`^${name} = \\{([\\s\\S]*?)^\\}`, 'm').exec(py)[1];
  const instruments = [...block('_INSTRUMENTS').matchAll(/"([^"]+)": \(/g)].map(m => m[1]);
  const percussion = [...block('_PERCUSSION').matchAll(/"([^"]+)"/g)].map(m => m[1]);
  check('4: found the service’s lists', instruments.length > 25 && percussion.length > 15);
  const wrong = (names, role) => names.flatMap(n => [n, n.endsWith('ss') ? n : n.endsWith('s') ? n.slice(0, -1) : n + 's']).filter(n =>
    [n, n[0].toUpperCase() + n.slice(1), `Alto ${n}`].some(name => sfLineNamedRole({ name }) !== role));
  check('4: every instrument', !wrong(instruments, 'instrument').length, wrong(instruments, 'instrument'));
  check('4: every percussion name', !wrong(percussion, 'percussion').length, wrong(percussion, 'percussion'));
}
// 5. Ordinary choirs
{
  const satb = lines([{ name: 'Soprano', bars: ['CCCC', 'DDDD', 'EEEE', 'FFFF'] }, { name: 'Alto', bars: ['CCCC', 'DDDD', 'EEEE', 'FFFF'] }, { name: 'Bass', bars: ['CCCC', '-', '-', '-'], clef: 'F4' }]);
  check('5: a resting bass is not an instrument', [0, 1, 2].every(pi => sfLineMenuHtml(satb, pi, 0, 0) === ''));
}
// 6. Percussion
{
  const model = lines([{ name: 'Voice', bars: ['CCCC', 'DDDD', 'EEEE'] }, { name: 'Percussion', bars: ['BBBB', '-', 'BBBB'] }]);
  const html = sfLineMenuHtml(model, 0, 1, 1);
  check('6: the menu offers Percussion, not Instrument', html.includes('>Percussion<') && html.includes('>Singers<') && !html.includes('>Instrument<'));
  const q = { startBar: 1, endBar: 1, partIndex: 0, otherPartIndex: 1, guess: 'voice', kind: 'percussion' };
  check('6: the question says percussion', sfLineQuestionText(model, q) === 'Bar 2: is this line singers or percussion?');
  const asked = sfCloneModel(model);
  check('6: answering moves the bar', sfAnswerLineQuestion(asked, q, 'percussion').moved && tune(asked, 1) === 'BBBB DDDD BBBB');
  check('6: so does the menu', sfSetLineRole(model, 0, 1, 1, 'percussion').changed && tune(model, 1) === 'BBBB DDDD BBBB');
}
// 7. Marks that start in one bar and end in another
{
  const mark = (tag, type) => `<direction><direction-type><${tag} type="${type}"${tag === 'pedal' ? '' : ' number="1"'}/></direction-type></direction>`;
  for (const [tag, first] of [['wedge', 'crescendo'], ['octave-shift', 'down'], ['pedal', 'start'], ['dashes', 'start'], ['bracket', 'start']]) {
    RAW.begin = mark(tag, first) + note('C', 4); RAW.finish = note('D', 4) + mark(tag, 'stop'); RAW.inside = mark(tag, first) + note('E', 4) + mark(tag, 'stop');
    const model = lines([{ name: 'Voice', bars: ['G', 'begin', 'finish', 'inside'] }, { name: 'Flute', bars: ['A', '-', '-', 'A'] }]);
    const count = pi => (sfExportMusicXml({ ...model, parts: [model.parts[pi]] }).match(new RegExp(`<${tag}\\b`, 'g')) || []).length;
    const whole = sfCloneModel(model);
    sfSwapLineBars(model, 0, 1, 2, 2);
    check(`7: ${tag} cut in two is removed, others stay`, count(0) === 2 && count(1) === 0, `${count(0)} ${count(1)}`);
    check(`7: ${tag} leaves no empty direction`, model.parts.every(p => p.measures.every(m => m.entries.every(e => e.tag !== 'direction' || e.rawXml.includes(tag)))));
    sfSwapLineBars(whole, 0, 1, 1, 2);
    check(`7: a whole ${tag} moves along`, (sfExportMusicXml({ ...whole, parts: [whole.parts[1]] }).match(new RegExp(`<${tag}\\b`, 'g')) || []).length === 2);
  }
}
// Any swap: nothing lost, and twice is back to the start
{
  let seed = 7;
  const roll = n => (seed = (seed * 16807) % 2147483647) % n;
  let lost = 0, changed = 0;
  for (let run = 0; run < 150; run++) {
    const count = 3 + roll(6), chromatic = [0, -2, -3, -9, 3][roll(5)];
    const fifths = roll(5) - 2, shift = { 0: 0, '-2': 2, '-3': -3, '-9': 3, 3: 3 }[chromatic];
    const bar = () => roll(4) ? Array.from({ length: 4 }, () => 'CDEFGAB'[roll(7)] + (roll(5) ? '' : '#')).join('') : '-';
    const spec = [{ name: 'Voice 1', bars: Array.from({ length: count }, bar), fifths }, { name: 'Voice 2', bars: Array.from({ length: count }, bar), fifths: fifths + shift, chromatic, clef: roll(2) ? 'G2' : 'F4' }];
    const model = lines(spec), start = roll(count), end = start + roll(count - start);
    const facts = m => m.parts.flatMap(p => p.measures.flatMap((b, mi) => b.entries.filter(e => e.kind === 'note').map(e => `${mi}:${e.onsetQ}:${e.durationQ}:${e.soundingMidi}`))).sort().join(' ');
    if (!roll(8)) spec[1].fifths += 1;   // a key the scan misread
    const music = m => m.parts.map(p => p.measures.map(b => b.clefs[0].sign + b.key.fifths + b.entries.filter(e => e.kind === 'note' || e.kind === 'rest').map(e => [e.step, e.alter, e.octave, e.accidental, e.durationQ, e.soundingMidi]).join('|'))).join('\n');
    const before = [facts(model), music(model)];
    sfSwapLineBars(model, 0, 1, start, end);
    if (facts(model) !== before[0]) lost++;
    sfSwapLineBars(model, 0, 1, start, end);
    if (music(model) !== before[1]) { changed++; if (changed === 1) print(before[1] + '\n--\n' + music(model)); }
  }
  check('150 random swaps lose nothing', lost === 0, lost);
  check('150 random swaps undo themselves', changed === 0, changed);
}

print(`scan-lines-test: ${passed} passed, ${failed} failed`);
if (failed) throw new Error('scan-lines-test failed');
