// Prebuilt Band, Percussion & Choir Curriculum tests.
// usage: jsc tests/curriculum-test.js -- web/sight.js web/band-fingerings.js web/perc-lessons.js web/curriculum.js curriculum-test
const [SIGHT, FING, PERC, CURR, LABEL] = arguments;
var window = this;
var document = { addEventListener() {}, getElementById() { return null; } };
load('web/rhythm-core.js');
load('web/sight-gen.js');
load('web/sight-build.js');
load(SIGHT);
load('web/band-woodwind-art.js');
load(FING);
load(PERC);
load(CURR);
load('web/ws-lessons.js');
print('==== ' + LABEL);

let passed = 0, failed = 0;
function check(cond, msg) {
  if (cond) passed++;
  else { failed++; if (failed <= 25) print('FAIL: ' + msg); }
}

const unitIds = new Set();
srSeed(42);

const starterSrc = readFile('web/ws-starters.js');
const VALID_STARTERS = new Set([...starterSrc.matchAll(/\{\s*k:\s*'([^']+)'/g)].map(m => m[1]));

check(CURRICULUM.tracks.map(t => t.id).join(',') === 'scales,rhythm,solfege', 'tracks are organized by skill (scales, rhythm, solfege)');
check(Array.isArray(CURRICULUM.worksheets) && CURRICULUM.worksheets.length >= 10, 'CURRICULUM.worksheets has general music & theory starters');
for (const w of (CURRICULUM.worksheets || [])) {
  check(!!w.wsStarter && VALID_STARTERS.has(w.wsStarter), `worksheet ${w.id}: valid starter ${w.wsStarter}`);
}

for (const track of CURRICULUM.tracks) {
  check(Array.isArray(track.units) && track.units.length >= 8, `track ${track.id} has units`);
  for (const u of track.units) {
    check(!unitIds.has(u.id), `unique unit id: ${u.id}`);
    unitIds.add(u.id);
    check(u.skill === 'scale' || u.skill === 'rhythm', `${u.id}: skill is scale or rhythm`);
    check(!!SR_METERS[u.ts], `${u.id}: meter ${u.ts} valid`);
    check(!!SR_RANGES[u.range], `${u.id}: range ${u.range} valid`);
    const melTbl = srCellTable('solfege', u.ts);
    check(u.cells.every(c => !!melTbl[c]), `${u.id}: melody cells valid for ${u.ts}`);

    // Every Scale / Solfege Group lesson uses ONLY standard quarter notes
    if (u.skill === 'scale') {
      check(u.cells.length === 1 && u.cells[0] === 'q', `${u.id}: scale unit uses only quarter-note cells`);
      const cellIds = (u.ex?.rhythm || []).flatMap(b => b.map(c => c.id));
      check(cellIds.length === 16 && cellIds.every(id => id === 'q'), `${u.id}: scale ex has 16 pure quarter notes`);
    }

    // Audience separation: Band Scales -> winds; Rhythm & Solfege -> all
    const expectedTg = track.id === 'scales' ? 'winds' : 'all';
    check((u.targetGroup || track.defaultTargetGroup) === expectedTg, `${u.id}: targetGroup is ${expectedTg}`);

    // Fixed skill-focused excerpt checks
    const [mBeats, mKind] = SR_METERS[u.ts];
    const wantQuarterLen = mBeats * (mKind === 'compound' ? 1.5 : 1);
    check(u.ex && Array.isArray(u.ex.rhythm) && u.ex.rhythm.length === u.measures, `${u.id}: fixed ex measure count`);
    let nonRestCount = 0;
    if (u.ex?.rhythm) {
      u.ex.rhythm.forEach((bar, mi) => {
        let sum = 0;
        for (const c of bar) {
          for (const e of (c.ev || [])) {
            sum += e[1];
            if (!e[2]) nonRestCount++;
          }
        }
        check(Math.abs(sum - wantQuarterLen) < 1e-6, `${u.id} m${mi + 1}: beat sum ${sum} == ${wantQuarterLen}`);
      });
    }
    check(Array.isArray(u.ex?.pitches) && u.ex.pitches.length === nonRestCount,
      `${u.id}: pitches.length (${u.ex?.pitches?.length}) == non-rest count (${nonRestCount})`);

    // Paired worksheet & lesson links
    check(!!u.wsStarter && VALID_STARTERS.has(u.wsStarter), `${u.id}: valid wsStarter ${u.wsStarter}`);
    check(!!u.lessonKey && !!WS?.LESSONS?.[u.lessonKey], `${u.id}: valid WS.LESSONS key ${u.lessonKey}`);

    const def = CURRICULUM.buildAssignmentDefaults(u.id);
    check(!!def && def.gradePlayhead === 'measure' && def.curriculumUnit?.id === u.id && def.targetGroup === expectedTg, `${u.id}: buildAssignmentDefaults ok`);
    check(!!def?.srState?.ex?.solfege?.rhythm?.length, `${u.id}: buildAssignmentDefaults ships fixed ex`);

    if (track.kind === 'band') {
      for (const ins of BAND_FING.INSTRUMENTS) {
        const ad = CURRICULUM.adaptForStudent(u.id, ins.id);
        check(ad && ad.partId === ins.id && ad.srPatch.mode === 'solfege', `${u.id} -> ${ins.id} adapts`);
        check(!!ad.srPatch.ex?.solfege?.rhythm?.length, `${u.id} -> ${ins.id}: carries fixed ex`);
        const svgChart = CURRICULUM.renderFingeringChartHTML(ad, ad.srPatch.ex.solfege.pitches);
        check(svgChart.includes('<svg') && svgChart.includes('cur-fing-card'), `${u.id} -> ${ins.id}: renders visual SVG fingering chart`);
        const s = ad.srPatch.solfege;
        check(s.band, `${u.id} -> ${ins.id}: instrument feedback`);
        check(s.bandInstrument === ins.id, `${u.id} -> ${ins.id}: correct microphone profile`);
        if (u.id === 'sc_2' && ins.id === 'flute') {
          const root = srSpell(s.key, s.scale, 0, s.clef, s.octaveShift);
          check(root.midi === 70 && root.key === 'bb/4', 'flute starts on Bb4');
          check(svgChart.includes('data-cur-fing-midi="70"'), 'flute fingerings start in the same octave');
        }
        // Every part starts where its fingering chart starts, inside the instrument's normal range
        // (trumpets once saw C5 because the flute's octave carried over).
        if (ins.id !== 'bells') {   // bells stay in the low octave the microphone grader can hear
          const root = srSpell(s.key, s.scale, 0, s.clef, s.octaveShift);
          const chart = BAND_FING.writtenKeyFor(ins.id, u.concertKey || 'Bb', u.scale || 'major');
          check(svgChart.includes(`data-cur-fing-midi="${root.midi + ins.t}"`), `${u.id} -> ${ins.id}: staff starts on ${root.key}, same octave as the fingering chart`);
          check(root.midi >= ins.lo - 5 && root.midi + 12 <= ins.hi + 5, `${u.id} -> ${ins.id}: start ${root.midi} within range ${ins.lo}-${ins.hi}`);
          check(s.octaveShift === chart.octShift, `${u.id} -> ${ins.id}: octave matches chart`);
        }
        check(s.clef === ins.clef && s.trans === ins.t, `${u.id} -> ${ins.id}: clef=${s.clef}, trans=${s.trans}`);
        const gen = srGenParts(s);
        check(gen && Array.isArray(gen.rhythm) && gen.rhythm.length === s.measures && Array.isArray(gen.pitches) && gen.pitches.length > 0,
          `${u.id} -> ${ins.id}: srGenParts produces notes in key ${s.key}`);
      }
      if (u.id === 'sc_2') {
        // A teacher's octave nudge moves that one part (staff and fingering chart), never another.
        const unit = { ...CURRICULUM.buildAssignmentDefaults(u.id).curriculumUnit, partOctaves: { trumpet: 1, bells: 1, flute: 'x', clarinet: 5, tuba: -1 } };
        const base = CURRICULUM.adaptForStudent(u.id, 'Trumpet').srPatch.solfege;
        const tp = CURRICULUM.adaptForStudent(unit, 'Trumpet');
        check(tp.srPatch.solfege.octaveShift === base.octaveShift + 1 && tp.octaveNudge === 1, 'trumpet nudged up one octave');
        check(CURRICULUM.adaptForStudent(unit, 'Tuba').octaveNudge === 0, 'tuba never goes below its range (Bb0)');
        check(CURRICULUM.adaptForStudent({ ...unit, partOctaves: { horn: -1 } }, 'Horn').octaveNudge === -1, 'horn can move down an octave');
        const tRoot = srSpell(base.key, base.scale, 0, base.clef, base.octaveShift + 1);
        check(CURRICULUM.renderFingeringChartHTML(tp, tp.srPatch.ex.solfege.pitches).includes(`data-cur-fing-midi="${tRoot.midi - 2}"`), 'trumpet fingering chart follows the nudge');
        check(CURRICULUM.adaptForStudent(unit, 'Bells').octaveNudge === 0, 'bells never move up (above the grader)');
        check(CURRICULUM.adaptForStudent(unit, 'Flute').octaveNudge === 0, 'junk nudge ignored');
        check(CURRICULUM.adaptForStudent(unit, 'Clarinet').octaveNudge === 1, 'nudge capped at one octave');
        check(CURRICULUM.adaptForStudent(unit, 'Alto Sax').octaveNudge === 0, 'other parts untouched');
      }
      const perc = CURRICULUM.adaptForStudent(u.id, 'Percussion');
      check(perc && perc.kind === 'perc' && perc.srPatch.mode === 'rhythm' && perc.srPatch.rhythmInput === 'mic', `${u.id} -> percussion adapts with mic`);
      check(!!perc.instructions && !/Concert\s+[A-G]/i.test(perc.instructions), `${u.id} -> percussion instructions exclude Concert key text`);
      const r = perc.srPatch.rhythm;
      check(!!SR_METERS[r.ts] && r.tempo >= 30 && r.tempo <= 200, `${u.id} -> percussion valid tempo/ts`);
      if (r.pattern) {
        check(Array.isArray(perc.srPatch.ex?.rhythm?.rhythm) && perc.srPatch.ex.rhythm.rhythm.length === r.measures,
          `${u.id} -> percussion rudiment measures built`);
      }
    } else {
      for (const vp of ['soprano', 'alto', 'tenor', 'baritone', 'bass']) {
        const ad = CURRICULUM.adaptForStudent(u.id, vp);
        check(ad && ad.partId === vp && ad.srPatch.mode === 'solfege', `${u.id} -> ${vp} adapts`);
        check(!!ad.srPatch.ex?.solfege?.rhythm?.length, `${u.id} -> ${vp}: carries fixed ex`);
        const s = ad.srPatch.solfege;
        const wantClef = (vp === 'bass' || vp === 'baritone') ? 'bass' : 'treble';
        const wantGV = vp === 'tenor' ? 'tenor' : 'written';
        check(s.clef === wantClef && s.gradeVoice === wantGV, `${u.id} -> ${vp}: clef/gradeVoice ok`);
        const gen = srGenParts(s);
        check(gen && Array.isArray(gen.rhythm) && gen.rhythm.length === s.measures && gen.pitches.length > 0,
          `${u.id} -> ${vp}: srGenParts ok`);
      }
    }
  }
}
srSeed();

// Unit-specific pedagogical content & Repeat Top Note checks
const cellIdsOf = uid => CURRICULUM.findUnit(uid).unit.ex.rhythm.flatMap(b => b.map(c => c.id));
check(cellIdsOf('rh_1').includes('qr') && cellIdsOf('rh_1').every(id => ['q', 'qr'].includes(id)), 'rh_1 contains quarter rests and only q/qr');
check(cellIdsOf('rh_2').includes('w') && cellIdsOf('rh_2').includes('h'), 'rh_2 contains whole & half notes');
check(cellIdsOf('rh_3').includes('ee'), 'rh_3 contains eighth notes');
check(CURRICULUM.findUnit('rh_4').unit.ex.rhythm.flat().some(x => x.tie), 'rh_4 contains ties');
check(cellIdsOf('rh_5').includes('hd'), 'rh_5 contains dotted half notes');
check(cellIdsOf('rh_6').includes('syn'), 'rh_6 contains syncopation');
check(cellIdsOf('rh_7').includes('ssss'), 'rh_7 contains sixteenth notes');
check(cellIdsOf('rh_8').includes('qde'), 'rh_8 contains dotted quarter + eighth');
check(cellIdsOf('rh_9').includes('dq') && cellIdsOf('rh_9').includes('eee'), 'rh_9 contains 6/8 cells');
check(!/Concert\s+[A-G]/i.test(CURRICULUM.adaptForStudent('rh_6', 'Percussion').instructions), 'rh_6 Percussion hides Concert key text');
check(!/Percussion/i.test(CURRICULUM.buildAssignmentDefaults('sc_2').instructions), 'sc_2 Winds-only defaults omit Percussion text');

// Repeat top note toggle check (oct1 & penta)
const octRep = CURRICULUM.buildScaleEx('oct1', true);
const octNoRep = CURRICULUM.buildScaleEx('oct1', false);
check(octRep.pitches.length === 16 && octRep.pitches[7] === 7 && octRep.pitches[8] === 7, 'oct1 repeatTop=true repeats top note');
check(octNoRep.pitches.length === 15 && octNoRep.pitches[7] === 7 && octNoRep.pitches[8] === 6 && octNoRep.rhythm[3][2].id === 'h',
  'oct1 repeatTop=false skips duplicate top note and closes on half note');
const pentaRep = CURRICULUM.buildScaleEx('penta', true);
const pentaNoRep = CURRICULUM.buildScaleEx('penta', false);
check(pentaRep.pitches.length === 16 && pentaRep.pitches[4] === 4 && pentaRep.pitches[5] === 4, 'penta repeatTop=true repeats top note');
check(pentaNoRep.pitches.length === 15 && pentaNoRep.pitches[4] === 4 && pentaNoRep.pitches[5] === 3 && pentaNoRep.rhythm[3][2].id === 'h',
  'penta repeatTop=false skips duplicate top note and closes on half note');
const adaptedNoRep = CURRICULUM.adaptForStudent({ ...CURRICULUM.findUnit('sc_2').unit, repeatTop: false }, 'Clarinet');
check(adaptedNoRep.srPatch.ex.solfege.pitches.length === 15, 'adaptForStudent honors repeatTop=false');

// Roster part string matching
check(CURRICULUM.matchBandPart('Bb Clarinet 1').instId === 'clarinet', 'match Bb Clarinet');
check(CURRICULUM.matchBandPart('Alto Saxophone').instId === 'altosax', 'match Alto Saxophone');
check(CURRICULUM.matchBandPart('French Horn').instId === 'horn', 'match French Horn');
check(CURRICULUM.matchBandPart('Baritone BC').instId === 'euph', 'match Baritone -> euph');
check(CURRICULUM.matchBandPart('Snare / Practice Pad').kind === 'perc', 'match Snare -> perc');
check(CURRICULUM.matchBandPart('Bass Drum').kind === 'perc', 'match Bass Drum -> perc (not bassguitar)');
check(CURRICULUM.matchBandPart('Bass Clarinet').instId === 'bassclar', 'match Bass Clarinet -> bassclar');
check(CURRICULUM.matchBandPart('Bassoon').instId === 'bassoon', 'match Bassoon -> bassoon');
check(CURRICULUM.matchBandPart('Bass Guitar').instId === 'bassguitar', 'match Bass Guitar -> bassguitar');
check(CURRICULUM.matchBandPart('Electric Bass').instId === 'bassguitar', 'match Electric Bass -> bassguitar');
check(CURRICULUM.matchBandPart('Bells / Mallets').instId === 'bells', 'match Bells -> bells');
check(CURRICULUM.matchBandPart('Mallet Percussion').instId === 'bells', 'match Mallet Percussion -> bells');
check(CURRICULUM.matchBandPart('Cowbell').kind === 'perc', 'match Cowbell -> perc');
check(CURRICULUM.matchBandPart('Bass Trombone').instId === 'trombone', 'match Bass Trombone -> trombone');
check(CURRICULUM.matchChoirPart('Soprano 2') === 'soprano', 'match Soprano 2');
check(CURRICULUM.matchChoirPart('Tenor 1') === 'tenor', 'match Tenor 1');
check(CURRICULUM.matchChoirPart('Bass II') === 'bass', 'match Bass II');

// every drum link points at a real lesson, and drum lessons match the band's rhythm
for (const u of CURRICULUM.tracks.flatMap(t => t.units)) if (u.percId) check(PERC_LESSONS.units.some(p => p.id === u.percId), `${u.id}: percId ${u.percId} is a real drum lesson`);
const pid = id => CURRICULUM.tracks.flatMap(t => t.units).find(u => u.id === id)?.percId;
check(pid('rh_5') === 'b34' && pid('rh_4') === 'b6t' && pid('rh_8') === 'b6q' && pid('rh_7') === 'b5a', 'drummers get the matching rhythm lesson (3/4, ties, dotted quarter, sixteenths)');

// First 5 Notes shows five fingering cards (no high octave); the full scale shows all eight
const cardCount = id => { const ad = CURRICULUM.adaptForStudent(id, 'trumpet'); return (CURRICULUM.renderFingeringChartHTML(ad, ad.srPatch.ex.solfege.pitches).match(/cur-fing-card"/g) || []).length; };
check(cardCount('sc_1') === 5, `First 5 Notes: 5 fingering cards (got ${cardCount('sc_1')})`);
check(cardCount('sc_2') === 8, `Concert Bb scale: 8 fingering cards (got ${cardCount('sc_2')})`);

// Tier 3 percussion tempoLevels
check(PERC_LESSONS.tempoLevels('p11').map(x => x.label).join(',') === 'Bronze,Silver,Gold', 'tempoLevels Bronze/Silver/Gold');
check(PERC_LESSONS.build('p23', 82)?.rhythm?.tempo === 82, 'PERC_LESSONS.build accepts tempo override');
check(PERC_LESSONS.build('r1')?.instructions?.includes('microphone'), 'PERC_LESSONS instructions reference microphone recording');

print(`curriculum-test: ${passed} passed, ${failed} failed`);
if (failed > 0) throw new Error(`${failed} curriculum checks failed`);
