'use strict';
// Scan & Fix: questions about automatic repairs (web/scan-repair-asks.js).
//   /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc tests/scan-repair-asks-test.js

let passed = 0, failed = 0;
function check(name, got, wanted) {
  const sameType = typeof got === typeof wanted && (got === null) === (wanted === null);
  const a = sameType && typeof got === 'object' && got !== null ? JSON.stringify(got) : got;
  const b = sameType && typeof wanted === 'object' && wanted !== null ? JSON.stringify(wanted) : wanted;
  if (sameType && a === b) passed++;
  else { failed++; print(`FAIL: ${name} — got ${JSON.stringify(got)}, wanted ${JSON.stringify(wanted)}`); }
}

print('==== scan-repair-asks-test');
load('web/scan-repair-asks.js');

const BANNED = ['fifths', 'stabilized', 'propagated', 'inferred', 'normalized', 'spurious', 'tuplet'];
const shownText = [];
function collectText(s) {
  shownText.push(s);
  return s;
}

function makeModel(partNames, count, opts) {
  const o = opts || {};
  const parts = partNames.map(name => ({
    name,
    measures: Array.from({ length: count }, (_, i) => {
      const m = { entries: [] };
      if (o.pickup) m.number = String(i);
      else if (!o.noNumbers) m.number = String(i + 1);
      return m;
    })
  }));
  const model = { parts };
  if ('repairs' in o) model.autoRepairs = o.repairs;
  return model;
}

// 1. Exact wording of every question (one and several places), key variants, missing key/time.
{
  const m = makeModel(['Soprano', 'Bass'], 16);
  m.parts[0].measures[0].key = { fifths: 0 };
  m.parts[0].measures[1].key = { fifths: 2 };
  m.parts[0].measures[2].key = { fifths: -1 };
  m.parts[0].measures[3].key = { fifths: -3 };
  m.parts[0].measures[4].key = { fifths: 1 };
  m.parts[0].measures[4].time = { beats: 3, beatType: 4 };

  check('ask key one range',
    collectText(sfRepairAskText(m, 'key', [{ partIndex: 0, start: 4, end: 7 }])),
    'Bars 5\u20138: we changed the key to 1 sharp. OK?');
  check('ask key several',
    collectText(sfRepairAskText(m, 'key', [
      { partIndex: 0, start: 4, end: 5 },
      { partIndex: 0, start: 8, end: 8 },
      { partIndex: 0, start: 10, end: 11 }
    ])),
    'We changed the key in 3 places, from bar 5. OK?');
  check('ask key no sharps or flats',
    collectText(sfRepairAskText(m, 'key', [{ partIndex: 0, start: 0, end: 0 }])),
    'Bar 1: we changed the key to no sharps or flats. OK?');
  check('ask key 2 sharps',
    collectText(sfRepairAskText(m, 'key', [{ partIndex: 0, start: 1, end: 1 }])),
    'Bar 2: we changed the key to 2 sharps. OK?');
  check('ask key 1 flat',
    collectText(sfRepairAskText(m, 'key', [{ partIndex: 0, start: 2, end: 2 }])),
    'Bar 3: we changed the key to 1 flat. OK?');
  check('ask key 3 flats',
    collectText(sfRepairAskText(m, 'key', [{ partIndex: 0, start: 3, end: 3 }])),
    'Bar 4: we changed the key to 3 flats. OK?');
  check('ask key missing',
    collectText(sfRepairAskText(m, 'key', [{ partIndex: 0, start: 6, end: 8 }])),
    'Bars 7\u20139: we changed the key. OK?');

  check('ask meter one single bar',
    collectText(sfRepairAskText(m, 'meter', [{ partIndex: 0, start: 4, end: 4 }])),
    'Bar 5: we changed the time signature to 3/4. OK?');
  check('ask meter one range',
    collectText(sfRepairAskText(m, 'meter', [{ partIndex: 0, start: 4, end: 7 }])),
    'Bars 5\u20138: we changed the time signature to 3/4. OK?');
  check('ask meter missing time',
    collectText(sfRepairAskText(m, 'meter', [{ partIndex: 0, start: 6, end: 6 }])),
    'Bar 7: we changed the time signature. OK?');
  check('ask meter several',
    collectText(sfRepairAskText(m, 'meter', [
      { partIndex: 0, start: 4, end: 4 },
      { partIndex: 0, start: 7, end: 7 },
      { partIndex: 0, start: 10, end: 10 }
    ])),
    'We changed the time signature in 3 places, from bar 5. OK?');

  check('ask clef one single bar',
    collectText(sfRepairAskText(m, 'clef', [{ partIndex: 1, start: 4, end: 4 }])),
    'Bar 5: we took the 8 off the bass clef. OK?');
  check('ask clef one range',
    collectText(sfRepairAskText(m, 'clef', [{ partIndex: 1, start: 4, end: 7 }])),
    'Bars 5\u20138: we took the 8 off the bass clef. OK?');
  check('ask clef several',
    collectText(sfRepairAskText(m, 'clef', [
      { partIndex: 1, start: 4, end: 4 },
      { partIndex: 1, start: 8, end: 8 },
      { partIndex: 1, start: 11, end: 11 }
    ])),
    'We took the 8 off bass clefs in 3 places, from bar 5. OK?');

  check('ask tuplet one',
    collectText(sfRepairAskText(m, 'tuplet', [{ partIndex: 0, start: 11, end: 11 }])),
    'Bar 12: we changed a triplet or duplet. OK?');
  check('ask tuplet several',
    collectText(sfRepairAskText(m, 'tuplet', [
      { partIndex: 0, start: 11, end: 11 },
      { partIndex: 0, start: 12, end: 12 },
      { partIndex: 0, start: 13, end: 13 },
      { partIndex: 0, start: 14, end: 14 }
    ])),
    'We changed triplets or duplets in 4 bars, from bar 12. OK?');
}

// 2. Pickup bar numbered '0' and missing bar numbers.
{
  const m = makeModel(['Soprano'], 4, {
    pickup: true,
    repairs: [
      { kind: 'key_signature', measureNumber: '0', partName: 'Soprano', detail: 'Aligned key signature 0 -> -2 fifths' },
      { kind: 'key_signature', measureNumber: '1', partName: 'Soprano', detail: 'Aligned key signature 0 -> -2 fifths' }
    ]
  });
  m.parts[0].measures[0].key = { fifths: -2 };
  const p = sfRepairPlaces(m, null);
  check('pickup places', p.key, [{ partIndex: 0, start: 0, end: 1 }]);
  check('pickup range text',
    collectText(sfRepairAskText(m, 'key', p.key)),
    'Bars 0\u20131: we changed the key to 2 flats. OK?');
  check('pickup single bar text',
    collectText(sfRepairAskText(m, 'key', [{ partIndex: 0, start: 0, end: 0 }])),
    'Bar 0: we changed the key to 2 flats. OK?');

  const noNum = makeModel(['Soprano'], 5, {
    noNumbers: true,
    repairs: [{ kind: 'tuplet', measureNumber: '1', partName: 'Soprano', detail: 'Fixed 2 tuplet groups so the bar adds up' }]
  });
  check('missing number never guessed', sfRepairPlaces(noNum, null).tuplet, []);
  check('missing number fallback in ask text',
    collectText(sfRepairAskText(noNum, 'tuplet', [{ partIndex: 0, start: 3, end: 3 }])),
    'Bar 4: we changed a triplet or duplet. OK?');
}

// 3. measureIndex wins over measureNumber; unmatched records skipped; All parts and unknown partName use part 0.
{
  const m = makeModel(['Soprano', 'Alto'], 6, {
    repairs: [
      { kind: 'tuplet', measureIndex: 1, measureNumber: '6', partName: 'Alto', detail: 'Fixed 2 tuplet groups so the bar adds up' },
      { kind: 'tuplet', measureIndex: 99, measureNumber: '6', partName: 'Alto', detail: 'Fixed 2 tuplet groups so the bar adds up' },
      { kind: 'tuplet', measureNumber: '999', partName: 'Alto', detail: 'Fixed 2 tuplet groups so the bar adds up' },
      { kind: 'time_signature_infer', measureNumber: '2', partName: 'All parts', detail: 'Inferred 3/4 for 1 measure' },
      { kind: 'time_signature', measureNumber: '3', partName: 'Mystery', detail: 'Aligned time signature 3/4 -> 4/4' }
    ]
  });
  const p = sfRepairPlaces(m, null);
  check('measureIndex wins and bad index falls back', p.tuplet, [
    { partIndex: 1, start: 1, end: 1 },
    { partIndex: 1, start: 5, end: 5 }
  ]);
  check('All parts and unknown partName use part 0', p.meter, [{ partIndex: 0, start: 1, end: 2 }]);
}

// 4. Hundreds of key records across 5 parts collapse into one place.
{
  const partNames = ['Soprano', 'Alto', 'Tenor', 'Baritone', 'Bass'];
  const repairs = [];
  for (let bar = 59; bar >= 0; bar--) {
    for (let pi = partNames.length - 1; pi >= 0; pi--) {
      repairs.push({
        kind: 'key_signature_stabilize',
        measureIndex: bar,
        measureNumber: String(bar + 1),
        partName: partNames[pi],
        detail: 'Stabilized key signature -2 -> 0 fifths'
      });
    }
  }
  const m = makeModel(partNames, 60, { repairs });
  check('300 key records become one place', sfRepairPlaces(m, null).key, [{ partIndex: 0, start: 0, end: 59 }]);
}

// 5. Two separate runs, same bar across parts, clef separate per part, tuplet separate per bar, duplicates.
{
  const m = makeModel(['Soprano', 'Alto', 'Tenor', 'Bass'], 10, {
    repairs: [
      { kind: 'key_signature', measureNumber: '2', partName: 'Tenor', detail: 'Aligned key signature 1 -> 0 fifths' },
      { kind: 'key_signature', measureNumber: '2', partName: 'Alto', detail: 'Aligned key signature 1 -> 0 fifths' },
      { kind: 'key_signature', measureNumber: '2', partName: 'Alto', detail: 'Aligned key signature 1 -> 0 fifths' },
      { kind: 'key_signature', measureNumber: '3', partName: 'Bass', detail: 'Aligned key signature 1 -> 0 fifths' },
      { kind: 'key_signature', measureNumber: '6', partName: 'Bass', detail: 'Aligned key signature 1 -> 0 fifths' },
      { kind: 'key_signature', measureNumber: '7', partName: 'Bass', detail: 'Aligned key signature 1 -> 0 fifths' },
      { kind: 'bass_octave_clef', measureNumber: '4', partName: 'Tenor', detail: 'Changed spurious bass 8vb clef to standard bass clef' },
      { kind: 'bass_octave_clef', measureNumber: '4', partName: 'Tenor', detail: 'Changed spurious bass 8vb clef to standard bass clef' },
      { kind: 'bass_octave_clef', measureNumber: '5', partName: 'Tenor', detail: 'Changed spurious bass 8vb clef to standard bass clef' },
      { kind: 'bass_octave_clef', measureNumber: '4', partName: 'Bass', detail: 'Changed spurious bass 8vb clef to standard bass clef' },
      { kind: 'bass_octave_clef', measureNumber: '5', partName: 'Bass', detail: 'Changed spurious bass 8vb clef to standard bass clef' },
      { kind: 'bass_octave_clef', measureNumber: '6', partName: 'Bass', detail: 'Changed spurious bass 8vb clef to standard bass clef' },
      { kind: 'bass_octave_clef', measureNumber: '8', partName: 'Tenor', detail: 'Changed spurious bass 8vb clef to standard bass clef' },
      { kind: 'tuplet', measureNumber: '5', partName: 'Tenor', detail: 'Fixed 2 tuplet groups so the bar adds up' },
      { kind: 'tuplet', measureNumber: '5', partName: 'Soprano', detail: 'Fixed 2 tuplet groups so the bar adds up' },
      { kind: 'tuplet', measureNumber: '6', partName: 'Alto', detail: 'Fixed 2 tuplet groups so the bar adds up' }
    ]
  });
  const p = sfRepairPlaces(m, null);
  check('key two runs and lowest partIndex at first bar', p.key, [
    { partIndex: 1, start: 1, end: 2 },
    { partIndex: 3, start: 5, end: 6 }
  ]);
  check('clef separate per part and sorted by start', p.clef, [
    { partIndex: 2, start: 3, end: 4 },
    { partIndex: 3, start: 3, end: 5 },
    { partIndex: 2, start: 7, end: 7 }
  ]);
  check('tuplet one per bar, same bar once across parts', p.tuplet, [
    { partIndex: 0, start: 4, end: 4 },
    { partIndex: 1, start: 5, end: 5 }
  ]);
}

// 6. Hint rules, including keyFifths 0, '0', '' and null.
{
  const m = makeModel(['Soprano', 'Bass'], 4, {
    repairs: [
      { kind: 'key_signature', measureNumber: '1', partName: 'Soprano', detail: 'Aligned key signature 1 -> 0 fifths' },
      { kind: 'time_signature', measureNumber: '2', partName: 'Soprano', detail: 'Aligned time signature 3/4 -> 4/4' },
      { kind: 'bass_octave_clef', measureNumber: '3', partName: 'Bass', detail: 'Changed spurious bass 8vb clef to standard bass clef' },
      { kind: 'tuplet', measureNumber: '4', partName: 'Soprano', detail: 'Fixed 2 tuplet groups so the bar adds up' }
    ]
  });
  check('hint keyFifths 0 skips key', sfRepairPlaces(m, { keyFifths: 0 }).key.length, 0);
  check('hint keyFifths 0 keeps meter', sfRepairPlaces(m, { keyFifths: 0 }).meter.length, 1);
  check('hint keyFifths "0" skips key', sfRepairPlaces(m, { keyFifths: '0' }).key.length, 0);
  check('hint keyFifths -7 skips key', sfRepairPlaces(m, { keyFifths: -7 }).key.length, 0);
  check('hint keyFifths "7" skips key', sfRepairPlaces(m, { keyFifths: '7' }).key.length, 0);
  check('hint keyFifths "" keeps key', sfRepairPlaces(m, { keyFifths: '' }).key.length, 1);
  check('hint keyFifths null keeps key', sfRepairPlaces(m, { keyFifths: null }).key.length, 1);
  check('hint keyFifths missing keeps key', sfRepairPlaces(m, {}).key.length, 1);
  check('hint keyFifths 8 keeps key', sfRepairPlaces(m, { keyFifths: 8 }).key.length, 1);
  check('hint keyFifths 1.5 keeps key', sfRepairPlaces(m, { keyFifths: 1.5 }).key.length, 1);

  check('hint timeSig "3/4" skips meter', sfRepairPlaces(m, { timeSig: '3/4' }).meter.length, 0);
  check('hint timeSig "3/4" keeps key', sfRepairPlaces(m, { timeSig: '3/4' }).key.length, 1);
  check('hint timeSig "" keeps meter', sfRepairPlaces(m, { timeSig: '' }).meter.length, 1);
  check('hint meterMode single skips meter', sfRepairPlaces(m, { meterMode: 'single' }).meter.length, 0);
  check('hint meterMode auto keeps meter', sfRepairPlaces(m, { meterMode: 'auto' }).meter.length, 1);
}

// 7. Question order, answers, findings only for 'no' on first bars, and ignored kinds.
{
  const m = makeModel(['Soprano', 'Bass'], 8, {
    repairs: [
      { kind: 'key_signature', measureNumber: '2', partName: 'Soprano', detail: 'Aligned key signature 1 -> 0 fifths' },
      { kind: 'key_signature', measureNumber: '3', partName: 'Soprano', detail: 'Aligned key signature 1 -> 0 fifths' },
      { kind: 'time_signature_propagate', measureNumber: '1', partName: 'Bass', detail: 'Propagated 3/4 from Soprano' },
      { kind: 'time_signature_propagate', measureNumber: '2', partName: 'Bass', detail: 'Propagated 3/4 from Soprano' },
      { kind: 'bass_octave_clef', measureNumber: '4', partName: 'Bass', detail: 'Changed spurious bass 8vb clef to standard bass clef' },
      { kind: 'bass_octave_clef', measureNumber: '5', partName: 'Bass', detail: 'Changed spurious bass 8vb clef to standard bass clef' },
      { kind: 'tuplet', measureNumber: '7', partName: 'Soprano', detail: 'Fixed 2 tuplet groups so the bar adds up' },
      { kind: 'stray_layer_rest', measureNumber: '1', partName: 'Soprano', detail: 'Removed a stray rest from an empty second layer' },
      { kind: 'measure_rest', measureNumber: '2', partName: 'Bass', detail: 'Normalized whole-bar rest to match the time signature' }
    ]
  });
  const before = JSON.stringify(m);
  const p = sfRepairPlaces(m, null);
  check('order 1st is key', sfRepairNextAsk(p, null), 'key');
  check('order 2nd is meter', sfRepairNextAsk(p, { repair_key: 'yes' }), 'meter');
  check('order 3rd is clef', sfRepairNextAsk(p, { repair_key: 'yes', repair_meter: 'no' }), 'clef');
  check('order 4th is tuplet', sfRepairNextAsk(p, { repair_key: 'yes', repair_meter: 'no', repair_clef: 'yes' }), 'tuplet');
  check('order done is undefined', sfRepairNextAsk(p, {
    repair_key: 'yes', repair_meter: 'no', repair_clef: 'yes', repair_tuplet: 'no'
  }), undefined);

  check('findings empty when unanswered', sfRepairFindings(m, null, null), []);
  check('findings empty when all yes', sfRepairFindings(m, null, {
    repair_key: 'yes', repair_meter: 'yes', repair_clef: 'yes', repair_tuplet: 'yes'
  }), []);
  const findings = sfRepairFindings(m, null, {
    repair_key: 'no', repair_meter: 'no', repair_clef: 'no', repair_tuplet: 'no'
  });
  findings.forEach(f => collectText(f.message));
  check('findings only on first bar of each place', findings, [
    { rule: 'repair_key', severity: 'medium', weight: 0.3, partIndex: 0, measureIndex: 1,
      message: 'We changed the key signature here. Check it against your score.' },
    { rule: 'repair_meter', severity: 'medium', weight: 0.3, partIndex: 1, measureIndex: 0,
      message: 'We changed the time signature here. Check it against your score.' },
    { rule: 'repair_clef', severity: 'medium', weight: 0.3, partIndex: 1, measureIndex: 3,
      message: 'We read this low-octave bass clef as a normal one. Check it against your score.' },
    { rule: 'repair_tuplet', severity: 'medium', weight: 0.3, partIndex: 0, measureIndex: 6,
      message: 'We changed a triplet or duplet here so the bar adds up. Check the rhythm.' }
  ]);
  check('findings respect hints', sfRepairFindings(m, { keyFifths: 0 }, { repair_key: 'no' }), []);

  // Model never mutated by any repair function.
  sfRepairAskText(m, 'key', p.key);
  m.autoRepairs.forEach(r => sfRepairDetail(r));
  check('model unchanged after calls', JSON.stringify(m), before);

  // Two kinds we never ask about.
  const quiet = makeModel(['Soprano'], 3, {
    repairs: [
      { kind: 'stray_layer_rest', measureNumber: '1', partName: 'Soprano', detail: 'Removed a stray rest from an empty second layer' },
      { kind: 'measure_rest', measureNumber: '2', partName: 'Soprano', detail: 'Normalized whole-bar rest to match the time signature' }
    ]
  });
  const qp = sfRepairPlaces(quiet, null);
  check('ignored kinds produce no places', qp, { key: [], meter: [], clef: [], tuplet: [] });
  check('ignored kinds produce no ask', sfRepairNextAsk(qp, null), undefined);
  check('ignored kinds produce no findings', sfRepairFindings(quiet, null, {
    repair_key: 'no', repair_meter: 'no', repair_clef: 'no', repair_tuplet: 'no'
  }), []);
}

// 8. Every detail string, fallbacks, null safety, and no banned words.
{
  const cases = [
    [{ kind: 'key_signature', detail: 'Aligned key signature 1 -> 0 fifths' },
      'Key signature changed from 1 sharp to no sharps or flats'],
    [{ kind: 'key_signature_stabilize', detail: 'Stabilized key signature -2 -> 0 fifths' },
      'Key signature changed from 2 flats to no sharps or flats'],
    [{ kind: 'time_signature', detail: 'Aligned time signature 3/4 -> 4/4' },
      'Time signature changed from 3/4 to 4/4'],
    [{ kind: 'time_signature_propagate', detail: 'Propagated 3/4 from Soprano' },
      'Time signature set to 3/4, to match Soprano'],
    [{ kind: 'time_signature_infer', detail: 'Inferred 3/4 across 6 consecutive measures' },
      'Time signature set to 3/4'],
    [{ kind: 'time_signature_infer', detail: 'Inferred 3/4 for 1 measure' },
      'Time signature set to 3/4'],
    [{ kind: 'time_signature_infer', detail: 'Kept single meter 4/4' },
      'Time signature kept at 4/4'],
    [{ kind: 'time_signature_infer', detail: 'Applied pre-scan time signature 4/4' },
      'Time signature set to 4/4'],
    [{ kind: 'bass_octave_clef', detail: 'Changed spurious bass 8vb clef to standard bass clef' },
      'Low-octave bass clef read as a normal bass clef'],
    [{ kind: 'tuplet', detail: 'Fixed 2 tuplet groups so the bar adds up' },
      'Triplets or duplets changed so the bar adds up'],
    [{ kind: 'stray_layer_rest', detail: 'Removed a stray rest from an empty second layer' },
      'Stray rest removed'],
    [{ kind: 'measure_rest', detail: 'Normalized whole-bar rest to match the time signature' },
      'Whole-bar rest set to fill the bar'],
    [{ kind: 'key_signature', detail: 'unexpected text' }, 'Key signature changed'],
    [{ kind: 'time_signature', detail: 'unexpected text' }, 'Time signature changed'],
    [{ kind: 'unknown_kind', detail: 'Stabilized spurious fifths' }, 'Automatic fix'],
    [null, 'Automatic fix'],
    [undefined, 'Automatic fix'],
    [{}, 'Automatic fix']
  ];
  cases.forEach(([rec, wanted], i) => {
    check(`detail case ${i}`, collectText(sfRepairDetail(rec)), wanted);
  });

  const hits = [];
  for (const s of shownText) {
    const low = s.toLowerCase();
    for (const w of BANNED) if (low.includes(w)) hits.push(`${w} in "${s}"`);
  }
  check('no banned words in any teacher wording', hits, []);
}

// 9. null, missing and empty autoRepairs.
{
  const empty = { key: [], meter: [], clef: [], tuplet: [] };
  check('missing autoRepairs', sfRepairPlaces(makeModel(['Soprano'], 3), null), empty);
  check('null autoRepairs', sfRepairPlaces(makeModel(['Soprano'], 3, { repairs: null }), null), empty);
  check('empty autoRepairs', sfRepairPlaces(makeModel(['Soprano'], 3, { repairs: [] }), null), empty);
  check('null model', sfRepairPlaces(null, null), empty);
}

// 10. sfRepairRenderAsk does nothing when slot is missing or occupied.
{
  const m = makeModel(['Soprano'], 2, {
    repairs: [{ kind: 'tuplet', measureNumber: '1', partName: 'Soprano', detail: 'Fixed 2 tuplet groups so the bar adds up' }]
  });
  let touched = false;
  const opts = {
    model: m, hints: null, answers: null,
    shown: () => -1,
    onShow: () => { touched = true; },
    onAnswer: () => { touched = true; }
  };
  sfRepairRenderAsk(null, opts);
  const occupied = {
    childElementCount: 1,
    hidden: true,
    innerHTML: 'other question',
    setAttribute: () => { touched = true; }
  };
  sfRepairRenderAsk(occupied, opts);
  check('renderAsk ignores missing and occupied slot', touched, false);
  check('occupied slot innerHTML untouched', occupied.innerHTML, 'other question');
  check('occupied slot hidden untouched', occupied.hidden, true);
}

// 11. With the real score model: a fix stays on its own bar when bars are added, merged or deleted.
{
  load('tests/load-scan-model.js');
  for (const f of ['song-asks', 'flags']) load(`web/scan-${f}.js`);
  const bar = (n, clef) => `<measure number="${n}"${n ? '' : ' implicit="yes"'}><attributes>${n ? '' : '<divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time>'}${clef}</attributes><note><pitch><step>C</step><octave>3</octave></pitch><duration>${n ? 4 : 1}</duration><voice>1</voice></note></measure>`;
  const low = '<clef><sign>F</sign><line>4</line><clef-octave-change>-1</clef-octave-change></clef>';
  const plain = '<clef><sign>F</sign><line>4</line></clef>';
  const m = sfParseMusicXml(`<score-partwise><part-list><score-part id="P1"><part-name>Bass</part-name></score-part></part-list><part id="P1">${bar(0, plain)}${bar(1, '')}${bar(2, low)}${bar(3, plain)}</part></score-partwise>`);
  const at = () => sfRepairPlaces(m, null).clef.map(p => p.start);
  check('a scanned score records the fix by position, past the pickup', at(), [2]);
  const flagged = () => sfAnalyzeFlags(m, { songAnswers: { repair_clef: 'no' } }).measures.filter(x => x.findings.some(f => f.rule === 'repair_clef')).map(x => x.measureIndex);
  check('"Flag it" flags that bar', flagged(), [2]);
  const gate = new SfSaveGate(sfAnalyzeFlags(m, { songAnswers: { repair_clef: 'no' } }));
  gate.visitMeasure(2); gate.confirmMeasure(2);
  check('the flag can be confirmed', gate.exportLog().find(x => x.measureIndex === 2).status, 'confirmed');
  sfInsertMeasure(m, 0);
  check('adding a bar before it moves it along', at(), [3]);
  sfDeleteMeasure(m, 1);
  check('deleting a bar before it moves it back', at(), [2]);
  sfMergeMeasures(m, 1);
  check('merging its bar takes it along', at(), [1]);
  sfDeleteMeasure(m, 1);
  check('deleting its bar drops it', at(), []);
}

print(`scan-repair-asks-test: ${passed} passed, ${failed} failed`);
if (failed > 0) throw new Error(`scan-repair-asks-test failed (${failed} failures)`);
