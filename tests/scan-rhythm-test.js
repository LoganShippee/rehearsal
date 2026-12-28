'use strict';
// Scan & Fix: one-tap rhythm fixes for bars that don't add up (sfSuggestRhythmFixes in web/scan-model.js).
//   /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc tests/scan-rhythm-test.js

let passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) passed++;
  else { failed++; print(`FAIL: ${name}${detail !== undefined ? ' — ' + detail : ''}`); }
}

print('==== scan-rhythm-test');
load('tests/load-scan-model.js');
for (const f of ['wordlist', 'consensus', 'flags']) load(`web/scan-${f}.js`);

// Notes are written as "e" (eighth), "q." (dotted quarter), "eR" (rest), "e(" ... "e)" (beamed),
// "e3" (marked as a triplet) and "gap2" (a hidden gap of 2 divisions). 12 divisions to a quarter.
const DIV = 12;
const TYPES = { w: ['whole', 48], h: ['half', 24], q: ['quarter', 12], e: ['eighth', 6], s: ['16th', 3] };
function voiceXml(spec, voice, staff) {
  let beamed = false;
  let tupletAt = 0;
  return spec.split(' ').map((word, i) => {
    if (word.startsWith('gap')) return `<forward><duration>${word.slice(3)}</duration></forward>`;
    const [type, base] = TYPES[word[0]];
    const triplet = word.includes('3');
    const dur = base * (word.includes('.') ? 1.5 : 1) * (triplet ? 2 / 3 : 1);
    let beam = '';
    if (word.includes('(')) { beam = 'begin'; beamed = true; }
    else if (word.includes(')')) { beam = 'end'; beamed = false; }
    else if (beamed) beam = 'continue';
    const edge = triplet ? { 0: 'start', 2: 'stop' }[tupletAt++ % 3] : null;
    return `<note>${word.includes('R') ? '<rest/>' : `<pitch><step>${'CDEFGAB'[i % 7]}</step><octave>${staff === 2 ? 3 : 5}</octave></pitch>`}` +
      `<duration>${dur}</duration><voice>${voice}</voice><type>${type}</type>${word.includes('.') ? '<dot/>' : ''}` +
      `${triplet ? '<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>' : ''}` +
      `<staff>${staff}</staff>${beam ? `<beam number="1">${beam}</beam>` : ''}` +
      `${edge ? `<notations><tuplet number="1" type="${edge}"/></notations>` : ''}</note>`;
  }).join('');
}
// bar: a string for one voice, or [[spec, voice, staff], ...]. A full bar goes first, so it isn't a pickup.
function score(time, bar) {
  const [beats, bt] = time.split('/').map(Number);
  const barDivs = beats * 4 / bt * DIV;
  const voices = typeof bar === 'string' ? [[bar, 1, 1]] : bar;
  const body = voices.map(([spec, v, st], i) =>
    (i ? `<backup><duration>${voices[i - 1][3] || barDivs}</duration></backup>` : '') + voiceXml(spec, v, st)).join('');
  const full = `<note><rest measure="yes"/><duration>${barDivs}</duration><voice>1</voice><staff>1</staff></note>`;
  return sfParseMusicXml(`<?xml version="1.0"?><score-partwise><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">` +
    `<measure number="1"><attributes><divisions>${DIV}</divisions><time><beats>${beats}</beats><beat-type>${bt}</beat-type></time><staves>2</staves></attributes>${full}</measure>` +
    `<measure number="2">${body}</measure><measure number="3">${full}</measure></part></score-partwise>`, { finished: true });
}
const suggest = model => sfSuggestRhythmFixes(model, sfAnalyzeFlags(model));
const lengths = (model, voice = '1') => model.parts[0].measures[1].entries
  .filter(e => (e.kind === 'note' || e.kind === 'rest') && !e.isChord && e.voice === voice).map(e => +e.durationQ.toFixed(3)).join(' ');
const durationFlags = model => sfAnalyzeFlags(model).measures[1].findings.filter(f => f.rule === 'duration_mismatch' && !f.advisory);
function apply(model, s) {
  const copy = sfCloneModel(model);
  const res = sfApplyRhythmFix(copy, s);
  return res.ok && res.changed ? copy : null;
}
const show = list => JSON.stringify(list.map(s => [s.kind, s.label, s.confidence]));

// ---------- Triplets
{
  const m = score('4/4', 'e( e e) q q q');
  const [top] = suggest(m);
  check('three beamed eighths that overfill the bar are offered as a triplet first', top?.kind === 'triplet' && top.confidence === 'likely', show(suggest(m)));
  const fixed = apply(m, top);
  check('and the bar then adds up', lengths(fixed) === '0.333 0.333 0.333 1 1 1' && !durationFlags(fixed).length, lengths(fixed));
  check('the label says which notes', top.label === 'Change 3 notes from C5 on beat 1 to a triplet', top.label);

  const later = suggest(score('4/4', 'q e( e e) q q'));
  check('a triplet on a later beat is found by its beam', later[0]?.kind === 'triplet' && later[0].label.includes('on beat 2'), show(later));

  const crossing = suggest(score('4/4', 'e( e) e( e) e( e) e( e) e'));
  check('three eighths taken from two beams are never offered as a likely triplet',
    !crossing.some(s => s.kind === 'triplet' && s.confidence === 'likely'), show(crossing));

  // The triplet tool picks notes by their beam, so a button must never name other notes than it changes.
  const long = score('4/4', 'e e( e e) e q q');
  check('a triplet button changes exactly the notes it names', suggest(long).filter(x => x.kind === 'triplet').every(x => {
    const notes = copy => copy.parts[0].measures[1].entries.filter(e => e.kind === 'note');
    const first = notes(long).findIndex(e => e.id === x.entryId);
    return notes(apply(long, x)).every((e, i) => !!e.timeModification === (i >= first && i < first + 3));
  }) && suggest(long)[0]?.kind === 'triplet', show(suggest(long)));

  const plain = score('4/4', 'e3( e3 e3) q e( e)');
  const off = suggest(plain);
  check('a triplet printed under its own beam is not offered as plain notes', !off.some(s => s.kind === 'no_tuplet'), show(off));
  const wrongMark = score('2/4', 'e3 e3 e3 e');
  const back = suggest(wrongMark);
  const s = back.find(x => x.kind === 'no_tuplet');
  check('a triplet mark with no beam behind it can be taken off', s && lengths(apply(wrongMark, s)) === '0.5 0.5 0.5 0.5', show(back));
  check('a note inside a triplet is never changed by itself',
    !back.concat(off).some(x => /dot|change_duration/.test(x.kind) && sfFindEntry(wrongMark, x.entryId)?.entry.timeModification));
}

// ---------- Compound and irregular time
{
  const m = score('6/8', 'e( e) gap6 e( e e)');
  const list = suggest(m);
  check('6/8: two beamed eighths and a gap are a duplet', list[0]?.kind === 'duplet' && list[0].confidence === 'likely', show(list));
  const fixed = apply(m, list[0]);
  check('the duplet uses up the gap', lengths(fixed) === '0.75 0.75 0.5 0.5 0.5' && !fixed.parts[0].measures[1].entries.some(e => e.kind === 'forward') &&
    !durationFlags(fixed).length, lengths(fixed));

  check('4/4 never gets a duplet', !suggest(score('4/4', 'e( e) gap6 q q e')).some(s => s.kind === 'duplet'));

  const seven = suggest(score('7/8', 'e( e) gap6 e( e) e( e)'));
  check('7/8: which pair is the duplet is unclear, so none is called likely',
    seven.filter(s => s.kind === 'duplet').length >= 2 && seven.every(s => s.confidence === 'possible'), show(seven));
  check('the pair beside the gap comes first', seven[0].kind === 'duplet' && seven[0].label.includes('on beat 1'), show(seven));

  const quarter = suggest(score('6/8', 'q. q e e'));
  check('6/8: the fix that keeps both beats whole beats the one that crosses them', quarter[0]?.kind === 'change_duration' || quarter[0]?.kind === 'remove_dot', show(quarter));
  const compound = score('6/8', 'q. q');
  const dotted = suggest(compound);
  check('6/8: a short last beat is offered a dot', dotted[0]?.kind === 'add_dot' && lengths(apply(compound, dotted[0])) === '1.5 1.5', show(dotted));
}

// ---------- Beats and beams decide between competing fixes
{
  const m = score('4/4', 'q e q q');
  const list = suggest(m);
  check('every offered fix makes the bar add up and clears its flag',
    list.length > 1 && list.every(s => { const f = apply(m, s); return f && Math.abs(lengths(f).split(' ').reduce((a, b) => a + +b, 0) - 4) < 0.01 && !durationFlags(f).length; }), show(list));
  check('several readings that fit equally are all only possible', list.every(s => s.confidence === 'possible'), show(list));
  const labels = list.map(s => s.label);
  check('no two choices read the same', new Set(labels).size === labels.length, labels.join(' | '));

  const beamed = suggest(score('4/4', 'q e( e) q e'));
  check('a beamed eighth is never offered as a quarter',
    beamed.length > 0 && !beamed.some(s => s.kind === 'change_duration' && s.label.includes('on beat 2')), show(beamed));

  const dotFirst = suggest(score('4/4', 'q e h'));
  check('quarter, eighth, half: the missing dot comes first', dotFirst[0]?.kind === 'add_dot' && dotFirst[0].label.includes('on beat 1'), show(dotFirst));

  check('a full bar gets no suggestions', !suggest(score('4/4', 'e( e) q q q')).length);
  check('syncopation that adds up is left alone', !suggest(score('4/4', 'e q e h')).length);
  check('a bar no single fix can explain gets none', !suggest(score('4/4', 'w w w')).length, show(suggest(score('4/4', 'w w w'))));
}

// ---------- Independent voices
{
  // The right hand has two layers. Voice 2 is short; voice 1 and the left hand are fine.
  const m = score('4/4', [['e( e) q h', 1, 1], ['q e h', 2, 1, 42], ['e( e e e) h', 5, 2]]);
  const list = suggest(m);
  check('only the voice that is short gets fixes', !list.length || list.every(s => s.voice === '2'), show(list));

  const two = score('4/4', [['e( e e) q q q', 1, 1, 54], ['q e h', 5, 2]]);
  const both = suggest(two);
  check('each wrong voice gets its best fix before anyone gets a second', both.length > 2 && both[0].voice !== both[1].voice, JSON.stringify(both.map(s => s.voice)));
  const left = lengths(two, '5');
  const fixed = apply(two, both.find(s => s.voice === '1'));
  check('fixing one voice leaves the other as it was', lengths(fixed, '5') === left &&
    durationFlags(fixed).every(f => f.voice === '5'), lengths(fixed, '5'));

  // The review panel asks about the open bar only. That must give what asking about the whole score would.
  const bars = two.parts[0].measures;
  bars.push(...sfCloneModel(two).parts[0].measures.slice(1));
  const several = sfParseMusicXml(sfExportMusicXml(two), { finished: true });
  const report = sfAnalyzeFlags(several);
  const whole = sfSuggestRhythmFixes(several, report);
  check('one bar asked about alone gets the same fixes, for its own bar and every voice', [1, 3].every(mi => {
    const alone = sfSuggestRhythmFixes(several, { measures: [report.measures[mi]] });
    return new Set(alone.map(s => s.voice)).size === 2 && alone.every(s => s.measureIndex === mi) &&
      JSON.stringify(alone) === JSON.stringify(whole.filter(s => s.measureIndex === mi));
  }), JSON.stringify(whole.map(s => [s.measureIndex, s.voice, s.kind])));

  // Voice 2 comes in on beat 3 through a gap that names no voice: that gap is not a fault in either voice.
  const late = score('4/4', [['e( e e) q q q', 1, 1, 54], ['gap24 q q', 2, 1]]);
  const lateList = suggest(late).filter(s => s.voice === '1');
  check('a gap before another voice comes in is not used up', lateList.length && lateList.every(s => !s.removeGapIds.length), show(lateList));
}

// ---------- Gaps the teacher made
{
  const m = score('6/8', 'e( e) gap6 e( e e)');
  m.parts[0].measures[1].entries.find(e => e.kind === 'forward').isGap = true;
  check('a gap left by the teacher is never used up', suggest(m).every(s => !s.removeGapIds.length), show(suggest(m)));
}

// ---------- Gaps after saving and reopening
{
  const reopen = m => sfParseMusicXml(sfExportMusicXml(m), { finished: true });
  const forwards = m => m.parts[0].measures[1].entries.filter(e => e.kind === 'forward');
  const xmlGaps = m => (sfExportMusicXml(m).match(/<forward>.*?<\/forward>/g) || []).join();
  const view = m => JSON.stringify([sfGetMeasureGaps(m, 1), sfAnalyzeFlags(m).measures[1].findings.map(f => f.message), show(suggest(m))]);

  const m = score('4/4', 'q q q q');
  sfDeleteOrMakeRest(m, m.parts[0].measures[1].entries.filter(e => e.kind === 'note')[2].id, 'gap');
  check('a deleted note leaves a teacher gap with nothing offered over it', forwards(m)[0]?.isGap && suggest(m).length === 0, show(suggest(m)));
  const back = reopen(m);
  check('it is still a teacher gap after saving and reopening', forwards(back).length === 1 && forwards(back)[0].isGap === true && suggest(back).length === 0, show(suggest(back)));
  check('the bar, its gap and its flags reopen the same', view(back) === view(m), view(back));
  check('and saving again writes the same file', sfExportMusicXml(back) === sfExportMusicXml(m));
  check('the mark sits where MusicXML allows it, before voice and staff',
    xmlGaps(m) === '<forward><duration>12</duration><level>rehearsal-gap</level><voice>1</voice><staff>1</staff></forward>', xmlGaps(m));
  let mxl = null;
  sfParseMxl(sfExportMxl(m), { finished: true }).then(x => { mxl = x; });
  drainMicrotasks();
  check('the mark survives an .mxl file too', mxl && forwards(mxl)[0]?.isGap === true);

  const filled = sfCloneModel(back);
  sfFillGapWithRests(filled, forwards(filled)[0].id);
  check('filling the reopened gap leaves no mark behind', lengths(filled) === '1 1 1 1' && !sfExportMusicXml(filled).includes('rehearsal-gap') && !durationFlags(filled).length);

  const scanned = score('6/8', 'e( e) gap6 e( e e)');
  check('a scanner gap is written exactly as before', xmlGaps(scanned) === '<forward><duration>6</duration></forward>', xmlGaps(scanned));
  const again = reopen(scanned);
  check('and stays a scanner gap, with its duplet still offered', !('isGap' in forwards(again)[0]) && suggest(again)[0]?.kind === 'duplet' && view(again) === view(scanned));

  // Another app's gap names its voice and staff, and may carry its own editorial level.
  const other = xml => sfParseMusicXml(sfExportMusicXml(scanned).replace(/<forward>.*?<\/forward>/, xml), { finished: true });
  for (const xml of ['<forward><duration>6</duration><voice>1</voice><staff>1</staff></forward>', '<forward><duration>6</duration><level>editor</level><voice>1</voice></forward>']) {
    check('a gap from another app is not taken for a teacher gap', !forwards(other(xml))[0].isGap && suggest(other(xml))[0]?.kind === 'duplet', xml);
  }
}

// ---------- Review and undo
{
  const m = score('6/8', 'e( e) gap6 e( e e)');
  const before = JSON.stringify(m);
  const list = suggest(m);
  check('asking for suggestions changes nothing in the score', JSON.stringify(m) === before);

  const history = new SfHistory(m);
  const working = sfCloneModel(m);
  sfApplyRhythmFix(working, list[0]);
  history.push('Auto-fix rhythm', working);
  const undone = history.undo();
  check('one Undo puts the bar back exactly', JSON.stringify(undone.parts) === JSON.stringify(m.parts));

  const saved = sfParseMusicXml(sfExportMusicXml(working), { finished: true });
  check('a duplet fix survives saving and reopening', lengths(saved) === '0.75 0.75 0.5 0.5 0.5' && !durationFlags(saved).length, lengths(saved));

  const stale = sfApplyRhythmFix(m, { ...list[0], entryId: 'gone' });
  check('a fix for a note that is no longer there does nothing', !stale.ok && !stale.changed && JSON.stringify(m) === before);
}

print(`scan-rhythm-test: ${passed} passed, ${failed} failed`);
if (failed > 0) throw new Error(`scan-rhythm-test failed (${failed} failures)`);
