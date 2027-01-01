'use strict';
/* Prebuilt Band, Percussion & Choir Curriculum for Online Homework.
   Organized by skill (Scales, Rhythm, Solfege, Percussion, General Worksheets — no Year split).
   Supports audience targeting (`targetGroup`: 'all' | 'winds' | 'percussion') so Band Winds/Brass
   and Percussion receive dedicated assignments while shared skills (Rhythm, Worksheets) reach everyone.
   Exposes window.CURRICULUM via IIFE so there are zero top-level collisions. */
window.CURRICULUM = (() => {
  const CELLS = {
    w:    [['w', 4]],
    hd:   [['hd', 3]],
    h:    [['h', 2]],
    q:    [['q', 1]],
    ee:   [['8', 0.5], ['8', 0.5]],
    qr:   [['q', 1, 1]],
    hr:   [['h', 2, 1]],
    qde:  [['qd', 1.5], ['8', 0.5]],
    ssss: [['16', 0.25], ['16', 0.25], ['16', 0.25], ['16', 0.25]],
    er:   [['8', 0.5, 1], ['8', 0.5]],
    syn:  [['8', 0.5], ['q', 1], ['8', 0.5]],
    trip: { ev: [['8', 1 / 3], ['8', 1 / 3], ['8', 1 / 3]], tup: 3 },
    dq:   [['qd', 1.5]],
    eee:  [['8', 0.5], ['8', 0.5], ['8', 0.5]],
    qe:   [['q', 1], ['8', 0.5]],
    eq:   [['8', 0.5], ['q', 1]],
    dh:   [['hd', 3]],
    dqr:  [['qd', 1.5, 1]],
  };

  function makeFixedEx(measureSpecs, pitches) {
    const rhythm = measureSpecs.map(bar => bar.map(tok => {
      const tie = tok.endsWith('~');
      const id = tie ? tok.slice(0, -1) : tok;
      const spec = CELLS[id];
      const cell = { id, ev: Array.isArray(spec) ? spec : spec.ev };
      if (!Array.isArray(spec) && spec.tup) cell.tup = spec.tup;
      if (tie) cell.tie = true;
      return cell;
    }));
    return { rhythm, pitches: pitches.slice() };
  }

  // Standard quarter-note grids for Scale & Solfege Group lessons.
  const qBars = () => [['q', 'q', 'q', 'q'], ['q', 'q', 'q', 'q'], ['q', 'q', 'q', 'q'], ['q', 'q', 'q', 'q']];
  const noRepBars = () => [['q', 'q', 'q', 'q'], ['q', 'q', 'q', 'q'], ['q', 'q', 'q', 'q'], ['q', 'q', 'h']];
  const OCT_16   = [0, 1, 2, 3, 4, 5, 6, 7, 7, 6, 5, 4, 3, 2, 1, 0];
  // First 5 notes and Do–Re–Mi stay stepwise: skips wait for the Tonic Triad unit.
  const PENTA_16 = [0, 1, 2, 3, 4, 4, 3, 2, 1, 0, 1, 2, 3, 2, 1, 0];
  const THREE_16 = [0, 1, 2, 1, 0, 1, 2, 1, 2, 1, 0, 1, 2, 1, 0, 0];
  const TRIAD_16 = [0, 2, 4, 2, 0, 2, 4, 4, 2, 4, 2, 0, 4, 2, 4, 0];
  const LOLA_16  = [0, 1, 2, 3, 4, 5, 4, 3, 2, 3, 4, 5, 4, 2, 1, 0];
  const LSOL_16  = [-3, 0, 1, 2, 4, 2, 0, -3, -3, 0, 2, 4, 2, 0, -3, 0];

  function buildScaleEx(shape, repeatTop = true) {
    if (shape === 'penta') {
      return repeatTop !== false
        ? makeFixedEx(qBars(), PENTA_16)
        : makeFixedEx(noRepBars(), [0, 1, 2, 3, 4, 3, 2, 1, 0, 1, 2, 3, 2, 1, 0]);
    }
    return repeatTop !== false
      ? makeFixedEx(qBars(), OCT_16)
      : makeFixedEx(noRepBars(), [0, 1, 2, 3, 4, 5, 6, 7, 6, 5, 4, 3, 2, 1, 0]);
  }

  function cloneEx(ex) {
    return ex ? JSON.parse(JSON.stringify(ex)) : null;
  }

  const TRACKS = [
    {
      id: 'scales',
      kind: 'band',
      shortTitle: 'Scales',
      title: 'Band Scales (Winds & Brass)',
      defaultTargetGroup: 'winds',
      blurb: 'Pure standard quarter-note scales for Winds & Brass (hidden from Percussion — assign Percussion separately under the Percussion tab).',
      units: [
        { id: 'sc_1', skill: 'scale', scaleShape: 'penta', repeatTop: true, targetGroup: 'winds', num: 'Scale 1', title: 'First 5 Notes (Concert B♭)', concertKey: 'Bb', scale: 'major', range: 'do-sol', leap: 'step', ts: '4/4', measures: 4, cells: ['q'], bpm: 72, percId: 'r1',
          wsStarter: 'major-scales', wsTitle: 'Major scales', lessonKey: 'majorScales',
          ex: buildScaleEx('penta', true),
          desc: 'First five notes of Concert B♭ in steady quarter notes with visual fingering chart.' },
        { id: 'sc_2', skill: 'scale', scaleShape: 'oct1', repeatTop: true, targetGroup: 'winds', num: 'Scale 2', title: 'Concert B♭ Major Scale', concertKey: 'Bb', scale: 'major', range: 'octave', leap: 'step', ts: '4/4', measures: 4, cells: ['q'], bpm: 76, percId: 'r1',
          wsStarter: 'major-scales', wsTitle: 'Major scales', lessonKey: 'majorScales',
          ex: buildScaleEx('oct1', true),
          desc: 'Full 1-octave Concert B♭ major scale ascending and descending in quarter notes.' },
        { id: 'sc_3', skill: 'scale', scaleShape: 'oct1', repeatTop: true, targetGroup: 'winds', num: 'Scale 3', title: 'Concert E♭ Major Scale', concertKey: 'Eb', scale: 'major', range: 'octave', leap: 'step', ts: '4/4', measures: 4, cells: ['q'], bpm: 80, percId: 'r2',
          wsStarter: 'major-keys', wsTitle: 'Major key signatures', lessonKey: 'majorKeys',
          ex: buildScaleEx('oct1', true),
          desc: 'Full 1-octave Concert E♭ major scale in standard quarter notes.' },
        { id: 'sc_4', skill: 'scale', scaleShape: 'oct1', repeatTop: true, targetGroup: 'winds', num: 'Scale 4', title: 'Concert F Major Scale', concertKey: 'F', scale: 'major', range: 'octave', leap: 'step', ts: '4/4', measures: 4, cells: ['q'], bpm: 80, percId: 'r3',
          wsStarter: 'major-keys', wsTitle: 'Major key signatures', lessonKey: 'majorKeys',
          ex: buildScaleEx('oct1', true),
          desc: 'Full 1-octave Concert F major scale in standard quarter notes.' },
        // A♭ comes before C: it's the usual 4th band scale, and Concert C lands in sharp keys for B♭ and E♭ players.
        { id: 'sc_6', skill: 'scale', scaleShape: 'oct1', repeatTop: true, targetGroup: 'winds', num: 'Scale 5', title: 'Concert A♭ Major Scale', concertKey: 'Ab', scale: 'major', range: 'octave', leap: 'step', ts: '4/4', measures: 4, cells: ['q'], bpm: 84, percId: 'r1',
          wsStarter: 'major-keys', wsTitle: 'Major key signatures', lessonKey: 'majorKeys',
          ex: buildScaleEx('oct1', true),
          desc: 'Full 1-octave Concert A♭ major scale (4 flats) in quarter notes.' },
        { id: 'sc_5', skill: 'scale', scaleShape: 'oct1', repeatTop: true, targetGroup: 'winds', num: 'Scale 6', title: 'Concert C Major Scale', concertKey: 'C', scale: 'major', range: 'octave', leap: 'step', ts: '4/4', measures: 4, cells: ['q'], bpm: 84, percId: 'r6',
          wsStarter: 'major-scales', wsTitle: 'Major scales', lessonKey: 'majorScales',
          ex: buildScaleEx('oct1', true),
          desc: 'Full 1-octave Concert C major scale in standard quarter notes.' },
        { id: 'sc_7', skill: 'scale', scaleShape: 'oct1', repeatTop: true, targetGroup: 'winds', num: 'Scale 7', title: 'Concert D♭ Major Scale', concertKey: 'Db', scale: 'major', range: 'octave', leap: 'step', ts: '4/4', measures: 4, cells: ['q'], bpm: 84, percId: 'r2',
          wsStarter: 'major-keys', wsTitle: 'Major key signatures', lessonKey: 'majorKeys',
          ex: buildScaleEx('oct1', true),
          desc: 'Full 1-octave Concert D♭ major scale (5 flats) in quarter notes.' },
        { id: 'sc_8', skill: 'scale', scaleShape: 'oct1', repeatTop: true, targetGroup: 'winds', num: 'Scale 8', title: 'Concert G Major Scale', concertKey: 'G', scale: 'major', range: 'octave', leap: 'step', ts: '4/4', measures: 4, cells: ['q'], bpm: 80, percId: 'r4',
          wsStarter: 'major-scales', wsTitle: 'Major scales', lessonKey: 'majorScales',
          ex: buildScaleEx('oct1', true),
          desc: 'Sharp-side Concert G major scale (1 sharp) in quarter notes.' },
        { id: 'sc_9', skill: 'scale', scaleShape: 'oct1', repeatTop: true, targetGroup: 'winds', num: 'Scale 9', title: 'Concert D Major Scale', concertKey: 'D', scale: 'major', range: 'octave', leap: 'step', ts: '4/4', measures: 4, cells: ['q'], bpm: 72, percId: 't6',
          wsStarter: 'transposing', wsTitle: 'Transposing instruments', lessonKey: 'transposing',
          ex: buildScaleEx('oct1', true),
          desc: 'Full 1-octave Concert D major scale (2 sharps) in quarter notes.' },
        { id: 'sc_10', skill: 'scale', scaleShape: 'oct1', repeatTop: true, targetGroup: 'winds', num: 'Scale 10', title: 'Concert G Natural Minor Scale', concertKey: 'G', scale: 'minor', range: 'octave', leap: 'step', ts: '4/4', measures: 4, cells: ['q'], bpm: 84, percId: 't7',
          wsStarter: 'minor-keys', wsTitle: 'Minor keys and relative keys', lessonKey: 'minorKeys',
          ex: buildScaleEx('oct1', true),
          desc: 'Full 1-octave natural minor scale in Concert G minor using quarter notes.' },
      ],
    },
    {
      id: 'rhythm',
      kind: 'band',
      shortTitle: 'Rhythm',
      title: 'Rhythm Curriculum (Everyone)',
      defaultTargetGroup: 'all',
      blurb: 'Isolated rhythm concepts assigned to the whole class: Winds & Brass read comfortable transposed pitches while Percussionists play the matching snare/pad rhythm.',
      units: [
        { id: 'rh_1', skill: 'rhythm', targetGroup: 'all', num: 'Rhythm 1', title: 'Quarter Notes & Quarter Rests', concertKey: 'Bb', scale: 'major', range: 'do-sol', leap: 'step', ts: '4/4', measures: 4, cells: ['q', 'qr'], bpm: 72, percId: 'b2',
          wsStarter: 'counting-44', wsTitle: 'Counting in 4/4', lessonKey: 'counting',
          percTip: 'Play only on the quarter notes; keep sticks still and count silent quarter rests out loud.',
          ex: makeFixedEx([['q', 'q', 'qr', 'q'], ['q', 'qr', 'q', 'q'], ['q', 'q', 'q', 'qr'], ['q', 'q', 'q', 'qr']], [0, 1, 2, 3, 4, 3, 2, 1, 0, 1, 2, 0]),
          desc: 'Counting quarter notes and silent quarter rests cleanly without rushing beat 1.' },
        { id: 'rh_2', skill: 'rhythm', targetGroup: 'all', num: 'Rhythm 2', title: 'Half Notes & Whole Notes', concertKey: 'Bb', scale: 'major', range: 'do-sol', leap: 'step', ts: '4/4', measures: 4, cells: ['w', 'h', 'q'], bpm: 72, percId: 'b2',
          wsStarter: 'note-values', wsTitle: 'Note and rest values', lessonKey: 'noteValues',
          percTip: 'Hold full value mentally after each stroke (R L R L) without speeding up.',
          ex: makeFixedEx([['w'], ['h', 'h'], ['h', 'q', 'q'], ['w']], [0, 1, 2, 3, 4, 2, 0]),
          desc: 'Sustaining 2-beat half notes and 4-beat whole notes in steady time.' },
        { id: 'rh_3', skill: 'rhythm', targetGroup: 'all', num: 'Rhythm 3', title: 'Eighth Notes in Pairs', concertKey: 'Bb', scale: 'major', range: 'do-sol', leap: 'step', ts: '4/4', measures: 4, cells: ['q', 'ee', 'h'], bpm: 76, percId: 'b3',
          wsStarter: 'counting-44', wsTitle: 'Counting in 4/4', lessonKey: 'counting',
          percTip: 'Alternate hands smoothly: R L R L. Count "1 & 2 & 3 & 4 &".',
          ex: makeFixedEx([['q', 'ee', 'h'], ['q', 'ee', 'q', 'q'], ['ee', 'ee', 'q', 'q'], ['h', 'h']], [0, 1, 2, 3, 4, 3, 2, 1, 0, 1, 2, 3, 4, 3, 2, 1, 0]),
          desc: 'Reading and subdividing even eighth-note pairs (1 & 2 &).' },
        { id: 'rh_4', skill: 'rhythm', targetGroup: 'all', num: 'Rhythm 4', title: 'Tied Notes Across Barlines', concertKey: 'Eb', scale: 'major', range: 'do-sol', leap: 'step', ts: '4/4', measures: 4, cells: ['q', 'h'], ties: true, bpm: 76, percId: 'b6t',
          wsStarter: 'note-values', wsTitle: 'Note and rest values', lessonKey: 'noteValues',
          percTip: 'Count right through the tie and do not re-strike the tied note across the barline.',
          ex: makeFixedEx([['h', 'h~'], ['h', 'q', 'q'], ['h', 'h~'], ['h', 'h']], [0, 2, 2, 3, 4, 3, 2, 2, 0]),
          desc: 'Holding tied half notes smoothly over barlines without re-articulating.' },
        { id: 'rh_5', skill: 'rhythm', targetGroup: 'all', num: 'Rhythm 5', title: '3/4 Time & Dotted Half Notes', concertKey: 'Bb', scale: 'major', range: 'do-sol', leap: 'step', ts: '3/4', measures: 4, cells: ['q', 'h', 'hd'], bpm: 84, percId: 'b34',
          wsStarter: 'time-sigs', wsTitle: 'Time signatures', lessonKey: 'timeSigs',
          percTip: 'Feel three beats per measure with a clear accent on beat 1.',
          ex: makeFixedEx([['q', 'q', 'q'], ['hd'], ['q', 'h'], ['hd']], [0, 1, 2, 4, 3, 2, 0]),
          desc: 'Triple meter (3/4) pulse and full 3-beat dotted half notes.' },
        // Dotted quarter + eighth comes before syncopation and sixteenths (ids keep their old numbers; only the order changed).
        { id: 'rh_8', skill: 'rhythm', targetGroup: 'all', num: 'Rhythm 6', title: 'Dotted Quarter + Eighth', concertKey: 'Eb', scale: 'major', range: 'do-sol', leap: 'step', ts: '4/4', measures: 4, cells: ['q', 'ee', 'qr', 'qde'], bpm: 80, percId: 'b6q',
          wsStarter: 'review-rhythm', wsTitle: 'Rhythm review', lessonKey: 'reviewRhythm',
          percTip: 'Count "1 & 2" inside every dotted quarter note, then play the eighth right on the "&".',
          ex: makeFixedEx([['qde', 'q', 'q'], ['q', 'qde', 'qr'], ['qde', 'ee', 'q'], ['h', 'h']], [0, 2, 4, 3, 2, 4, 3, 4, 3, 2, 1, 2, 1, 0]),
          desc: 'Feeling the 1.5-beat dotted quarter followed by the upbeat eighth.' },
        { id: 'rh_6', skill: 'rhythm', targetGroup: 'all', num: 'Rhythm 7', title: 'Syncopation (8–q–8)', concertKey: 'F', scale: 'major', range: 'do-sol', leap: 'step', ts: '4/4', measures: 4, cells: ['q', 'ee', 'qr', 'syn'], bpm: 80, percId: 'b4',
          wsStarter: 'counting-44', wsTitle: 'Counting in 4/4', lessonKey: 'counting',
          percTip: 'Subdivide "1 & 2 &" mentally so the off-beat quarter lands squarely on "&".',
          ex: makeFixedEx([['q', 'ee', 'h'], ['syn', 'q', 'q'], ['q', 'syn', 'qr'], ['h', 'h']], [0, 2, 4, 3, 2, 4, 3, 2, 1, 0, 2, 4, 3, 2, 0]),
          desc: 'Placing eighth–quarter–eighth syncopations accurately across beats 2 and 3.' },
        { id: 'rh_7', skill: 'rhythm', targetGroup: 'all', num: 'Rhythm 8', title: 'Sixteenth Notes (1 e & a)', concertKey: 'Bb', scale: 'major', range: 'do-sol', leap: 'step', ts: '4/4', measures: 4, cells: ['q', 'ee', 'qr', 'ssss'], bpm: 72, percId: 'b5a',
          wsStarter: 'review-rhythm', wsTitle: 'Rhythm review', lessonKey: 'reviewRhythm',
          percTip: 'Subdivide "1 e & a" evenly with alternating hands (R L R L) on your practice pad or snare.',
          ex: makeFixedEx([['q', 'ssss', 'h'], ['ee', 'ssss', 'q', 'qr'], ['q', 'ssss', 'ee', 'q'], ['h', 'h']], [0, 1, 2, 3, 4, 2, 3, 4, 3, 2, 1, 2, 0, 1, 2, 3, 4, 3, 2, 1, 2, 1, 0]),
          desc: 'Subdividing groups of four sixteenth notes cleanly in 4/4.' },
        { id: 'rh_9', skill: 'rhythm', targetGroup: 'all', num: 'Rhythm 9', title: '6/8 Compound Meter', concertKey: 'Bb', scale: 'major', range: 'do-sol', leap: 'step', ts: '6/8', measures: 4, cells: ['dq', 'eee', 'qe', 'dh'], bpm: 60, percId: 'b7b',
          wsStarter: 'time-sigs', wsTitle: 'Time signatures', lessonKey: 'timeSigs',
          percTip: 'Feel two dotted-quarter macro beats per bar ("1 la li 2 la li").',
          ex: makeFixedEx([['dq', 'eee'], ['qe', 'dq'], ['eee', 'qe'], ['dh']], [0, 1, 2, 3, 4, 2, 0, 2, 3, 4, 3, 2, 0]),
          desc: 'Compound duple 6/8 meter felt in two beats per measure.' },
        { id: 'rh_10', skill: 'rhythm', targetGroup: 'all', num: 'Rhythm 10', title: 'Syncopation & Dotted Review', concertKey: 'Bb', scale: 'major', range: 'do-sol', leap: 'step', ts: '4/4', measures: 4, cells: ['q', 'ee', 'qr', 'qde', 'syn'], bpm: 92, percId: 'b8',
          wsStarter: 'review-rhythm', wsTitle: 'Rhythm review', lessonKey: 'reviewRhythm',
          percTip: 'The metronome stops after count-in — hold your internal pulse steady.',
          ex: makeFixedEx([['qde', 'q', 'q'], ['syn', 'q', 'qr'], ['qde', 'syn'], ['h', 'h']], [0, 2, 4, 3, 2, 4, 3, 2, 4, 3, 2, 1, 2, 1, 0]),
          desc: 'Combining dotted quarters, syncopation, and rests at performance tempo.' },
      ],
    },
    {
      id: 'solfege',
      kind: 'choir',
      shortTitle: 'Solfège',
      title: 'Solfège Pitch Groups (Choir)',
      defaultTargetGroup: 'all',
      blurb: 'Pure standard quarter-note Solfège Pitch Groups (no mixed rhythms), automatically placed in Treble, Tenor (8vb), or Bass clef by each singer’s Roster part.',
      units: [
        { id: 'so_1', skill: 'scale', targetGroup: 'all', num: 'Solfège 1', title: 'Do–Re–Mi (3-Note Group)', concertKey: 'D', scale: 'major', range: 'do-mi', leap: 'step', ts: '4/4', measures: 4, cells: ['q'], bpm: 72, showSolfege: true,
          wsStarter: 'choir-solfege', wsTitle: 'Solfège in major keys', lessonKey: 'solfege',
          ex: makeFixedEx(qBars(), THREE_16),
          desc: 'Pure quarter-note singing on do, re, mi with syllables shown.' },
        { id: 'so_2', skill: 'scale', scaleShape: 'penta', repeatTop: true, targetGroup: 'all', num: 'Solfège 2', title: 'Do–Sol Pentachord (5-Note Group)', concertKey: 'D', scale: 'major', range: 'do-sol', leap: 'step', ts: '4/4', measures: 4, cells: ['q'], bpm: 76, showSolfege: true,
          wsStarter: 'choir-solfege', wsTitle: 'Solfège in major keys', lessonKey: 'solfege',
          ex: buildScaleEx('penta', true),
          desc: 'Quarter notes up and down the first five pitches (do through sol).' },
        { id: 'so_3', skill: 'scale', targetGroup: 'all', num: 'Solfège 3', title: 'Tonic Triad (Do–Mi–Sol)', concertKey: 'Eb', scale: 'major', range: 'do-sol', leap: 'triad', ts: '4/4', measures: 4, cells: ['q'], bpm: 76,
          wsStarter: 'choir-solfege', wsTitle: 'Solfège in major keys', lessonKey: 'solfege',
          ex: makeFixedEx(qBars(), TRIAD_16),
          desc: 'Quarter-note do–mi–sol skips to build harmonic ear tuning.' },
        { id: 'so_4', skill: 'scale', targetGroup: 'all', num: 'Solfège 4', title: 'Adding La (Do–La Group)', concertKey: 'F', scale: 'major', range: 'do-la', leap: 'step', ts: '4/4', measures: 4, cells: ['q'], bpm: 80,
          wsStarter: 'choir-score', wsTitle: 'Reading a choir score', lessonKey: 'choirScore',
          ex: makeFixedEx(qBars(), LOLA_16),
          desc: 'Adding la above sol in steady quarter notes.' },
        { id: 'so_5', skill: 'scale', scaleShape: 'oct1', repeatTop: true, targetGroup: 'all', num: 'Solfège 5', title: 'Full Major Scale (Do–High Do)', concertKey: 'C', scale: 'major', range: 'octave', leap: 'step', ts: '4/4', measures: 4, cells: ['q'], bpm: 80,
          wsStarter: 'major-scales', wsTitle: 'Major scales', lessonKey: 'majorScales',
          ex: buildScaleEx('oct1', true),
          desc: 'Full 1-octave major scale up and down in standard quarter notes.' },
        { id: 'so_6', skill: 'scale', targetGroup: 'all', num: 'Solfège 6', title: 'Low Sol–Do–Sol Extension', concertKey: 'F', scale: 'major', range: 'lowsol-sol', leap: 'third', ts: '4/4', measures: 4, cells: ['q'], bpm: 80,
          wsStarter: 'major-keys', wsTitle: 'Major key signatures', lessonKey: 'findDo',
          ex: makeFixedEx(qBars(), LSOL_16),
          desc: 'Extending below do to low sol in steady quarter notes.' },
        { id: 'so_7', skill: 'scale', scaleShape: 'penta', repeatTop: true, targetGroup: 'all', num: 'Solfège 7', title: 'Minor Pentachord (Do–Sol)', concertKey: 'D', scale: 'minor', range: 'do-sol', leap: 'step', ts: '4/4', measures: 4, cells: ['q'], bpm: 76,
          wsStarter: 'choir-minor', wsTitle: 'Minor keys and la', lessonKey: 'minorLa',
          ex: buildScaleEx('penta', true),
          desc: 'Stepwise minor pentachord (do–re–me–fa–sol) in standard quarter notes.' },
        { id: 'so_8', skill: 'scale', scaleShape: 'oct1', repeatTop: true, targetGroup: 'all', num: 'Solfège 8', title: 'Full Natural Minor Scale', concertKey: 'D', scale: 'minor', range: 'octave', leap: 'step', ts: '4/4', measures: 4, cells: ['q'], bpm: 80,
          wsStarter: 'choir-minor', wsTitle: 'Minor keys and la', lessonKey: 'minorKeys',
          ex: buildScaleEx('oct1', true),
          desc: 'Full 1-octave natural minor scale up and down in standard quarter notes.' },
        { id: 'so_9', skill: 'scale', targetGroup: 'all', num: 'Solfège 9', title: 'Thirds & Triad Patterns', concertKey: 'F', scale: 'major', range: 'do-la', leap: 'third', ts: '4/4', measures: 4, cells: ['q'], bpm: 80,
          wsStarter: 'intervals', wsTitle: 'Intervals in an octave', lessonKey: 'intervals',
          ex: makeFixedEx(qBars(), [0, 2, 1, 3, 2, 4, 3, 5, 4, 2, 5, 3, 4, 2, 4, 0]),
          desc: 'Tuning ascending and descending thirds cleanly in standard quarter notes.' },
        { id: 'so_10', skill: 'scale', targetGroup: 'all', num: 'Solfège 10', title: 'Fourths & Fifths (Low Sol–High Do)', concertKey: 'D', scale: 'major', range: 'lowsol-do', leap: 'fifth', ts: '4/4', measures: 4, cells: ['q'], bpm: 80,
          wsStarter: 'intervals', wsTitle: 'Intervals in an octave', lessonKey: 'intervals',
          ex: makeFixedEx(qBars(), [-3, 0, 4, 0, 4, 7, 4, 0, 0, 3, 4, 7, 4, 0, -3, 0]),
          desc: 'Audition-prep 4th and 5th leaps from low sol to high do in quarter notes.' },
      ],
    },
  ];

  // Shared General Music / Theory Worksheets assignable to Everyone.
  const WORKSHEETS = [
    { id: 'ws_nv',   group: 'Rhythm & Meter',     num: 'Worksheet 1', title: 'Note & Rest Values',        wsStarter: 'note-values',   desc: 'Whole, half, quarter, and eighth notes and rests with beat counts.' },
    { id: 'ws_c44',  group: 'Rhythm & Meter',     num: 'Worksheet 2', title: 'Counting in 4/4',           wsStarter: 'counting-44',   desc: 'Match rhythms to their 1 2 3 4 counts and complete measures.' },
    { id: 'ws_ts',   group: 'Rhythm & Meter',     num: 'Worksheet 3', title: 'Time Signatures & Meter',   wsStarter: 'time-sigs',     desc: 'Top and bottom numbers in 2/4, 3/4, 4/4, and 6/8.' },
    { id: 'ws_revr', group: 'Rhythm & Meter',     num: 'Worksheet 4', title: 'Rhythm & Meter Review',     wsStarter: 'review-rhythm', desc: '16th notes, dotted rhythms, ties, syncopation, and time signatures.' },
    { id: 'ws_ms',   group: 'Keys, Scales & Theory', num: 'Worksheet 5', title: 'Major Scales',           wsStarter: 'major-scales',  desc: 'Whole-step / half-step pattern (W W H W W W H) and scale degrees.' },
    { id: 'ws_mk',   group: 'Keys, Scales & Theory', num: 'Worksheet 6', title: 'Major Key Signatures',   wsStarter: 'major-keys',    desc: 'Identify C, F, B♭, E♭, A♭, G, and D major key signatures.' },
    { id: 'ws_mink', group: 'Keys, Scales & Theory', num: 'Worksheet 7', title: 'Minor & Relative Keys',  wsStarter: 'minor-keys',    desc: 'Minor key signatures paired with their relative majors.' },
    { id: 'ws_int',  group: 'Keys, Scales & Theory', num: 'Worksheet 8', title: 'Intervals in an Octave', wsStarter: 'intervals',     desc: 'Major, minor, and perfect intervals by number and quality.' },
    { id: 'ws_art',  group: 'Band & General',     num: 'Worksheet 9', title: 'Articulation & Road Signs', wsStarter: 'articulation',  desc: 'Staccato, accents, repeats, D.S., D.C., and coda.' },
    { id: 'ws_tr',   group: 'Band & General',     num: 'Worksheet 10', title: 'Transposing Instruments', wsStarter: 'transposing',   desc: 'Written vs. concert pitch for B♭, E♭, and F instruments.' },
    { id: 'ws_cs',   group: 'Choir',              num: 'Worksheet 11', title: 'Reading a Choir Score',   wsStarter: 'choir-score',   desc: 'SATB staves, treble/octave-treble/bass clefs, and stem direction.' },
    { id: 'ws_csol', group: 'Choir',              num: 'Worksheet 12', title: 'Solfège in Major Keys',   wsStarter: 'choir-solfege', desc: 'Movable do syllables and finding do from the key signature.' },
    { id: 'ws_cmin', group: 'Choir',              num: 'Worksheet 13', title: 'Minor Keys and La',       wsStarter: 'choir-minor',   desc: 'La-based minor solfège and relative minor relationships.' },
    { id: 'ws_cw',   group: 'Choir',              num: 'Worksheet 14', title: 'Choir Words & Markings',  wsStarter: 'choir-words',   desc: 'A cappella, divisi, tutti, descant, staggered breathing, and more.' },
    { id: 'ws_crev', group: 'Choir',              num: 'Worksheet 15', title: 'Choir Comprehensive Review', wsStarter: 'choir-review', desc: 'Mixed review of SATB reading, solfège, minor keys, and terms.' },
  ];

  const BAND_PARTS = [
    { id: 'flute',      label: 'Flute' },
    { id: 'oboe',       label: 'Oboe' },
    { id: 'clarinet',   label: 'Clarinet' },
    { id: 'bassclar',   label: 'Bass Clarinet' },
    { id: 'bassoon',    label: 'Bassoon' },
    { id: 'altosax',    label: 'Alto Sax' },
    { id: 'tenorsax',   label: 'Tenor Sax' },
    { id: 'barisax',    label: 'Bari Sax' },
    { id: 'trumpet',    label: 'Trumpet' },
    { id: 'horn',       label: 'French Horn' },
    { id: 'trombone',   label: 'Trombone' },
    { id: 'euph',       label: 'Euphonium / Baritone' },
    { id: 'tuba',       label: 'Tuba' },
    { id: 'bassguitar', label: 'Bass Guitar' },
    { id: 'bells',      label: 'Bells / Mallets' },
    { id: 'percussion', label: 'Percussion (Snare / Pad)' },
  ];

  const CHOIR_PARTS = [
    { id: 'soprano',  label: 'Soprano' },
    { id: 'alto',     label: 'Alto' },
    { id: 'tenor',    label: 'Tenor' },
    { id: 'baritone', label: 'Baritone' },
    { id: 'bass',     label: 'Bass' },
  ];

  const FALLBACK_INST = {
    flute:    { name: 'Flute',         clef: 'treble', t: 0 },
    oboe:     { name: 'Oboe',          clef: 'treble', t: 0 },
    clarinet: { name: 'Clarinet',      clef: 'treble', t: -2 },
    bassclar: { name: 'Bass clarinet', clef: 'treble', t: -14 },
    bassoon:  { name: 'Bassoon',       clef: 'bass',   t: 0 },
    altosax:  { name: 'Alto sax',      clef: 'treble', t: -9 },
    tenorsax: { name: 'Tenor sax',     clef: 'treble', t: -14 },
    barisax:  { name: 'Bari sax',      clef: 'treble', t: -21 },
    trumpet:  { name: 'Trumpet',       clef: 'treble', t: -2 },
    horn:     { name: 'French horn',   clef: 'treble', t: -7 },
    trombone: { name: 'Trombone',      clef: 'bass',   t: 0 },
    euph:     { name: 'Euphonium',     clef: 'bass',   t: 0 },
    tuba:       { name: 'Tuba',          clef: 'bass',   t: 0 },
    bells:      { name: 'Bells',         clef: 'treble', t: 24 },
    bassguitar: { name: 'Bass guitar',   clef: 'bass',   t: -12 },
  };
  const LETTER_PC = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
  const KEY_NAMES_MAJ = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  const KEY_NAMES_MIN = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];

  function fallbackWrittenKey(concertKey, shift, scale) {
    const clean = String(concertKey || 'C').replace(/♭/g, 'b').replace(/♯/g, '#');
    const acc = clean.slice(1) === 'b' ? -1 : clean.slice(1) === '#' ? 1 : 0;
    const pc = ((LETTER_PC[clean[0].toLowerCase()] ?? 0) + acc - shift + 120) % 12;
    return (scale === 'minor' ? KEY_NAMES_MIN : KEY_NAMES_MAJ)[pc];
  }

  function prettyKey(k, scale) {
    return String(k || 'C').replace(/b/g, '♭').replace(/#/g, '♯') + (scale === 'minor' ? ' Minor' : ' Major');
  }

  // Concert keys a teacher can move a band lesson to: the keys the band lessons already use, so every
  // instrument's written key has been checked to draw and finger correctly.
  const BAND_KEYS = ['Bb', 'Eb', 'F', 'Ab', 'Db', 'C', 'G', 'D'];

  // Rewrites a lesson's title, description or instructions after the teacher changes its key or major/minor,
  // so "Concert C Major Scale" doesn't sit over music in G. Text without a key name is left alone.
  function retitle(text, from, to) {
    let s = String(text || '');
    const fk = prettyKey(from?.concertKey).replace(/ Major$/, '');
    const tk = prettyKey(to?.concertKey).replace(/ Major$/, '');
    if (fk !== tk) {
      // (?![♭♯]) keeps "Concert B" from matching inside "Concert B♭".
      s = s.replace(new RegExp(`Concert ${fk}(?![♭♯])`, 'g'), `Concert ${tk}`);
      s = s.replace(/\s*\(\d+ (?:flats?|sharps?)\)/g, '').replace(/^Sharp-side /, '');
    }
    const fromMinor = from?.scale === 'minor', toMinor = to?.scale === 'minor';
    if (fromMinor && !toMinor) s = s.replace(/\b(?:Natural )?Minor\b/g, 'Major').replace(/\b(?:natural )?minor\b/g, 'major');
    if (!fromMinor && toMinor) s = s.replace(/\bMajor\b/g, 'Natural Minor').replace(/\bmajor\b/g, 'natural minor');
    return s;
  }

  function findUnit(id) {
    for (const t of TRACKS) {
      const u = t.units.find(x => x.id === id);
      if (u) return { track: t, unit: u };
    }
    return null;
  }

  function matchBandPart(partName) {
    const s = String(partName || '').trim().toLowerCase();
    if (!s) return { kind: 'wind', instId: 'flute' };
    // Mallets before percussion, so "Mallet Percussion" reads bells; \bbells? keeps "Cowbell" on the pad.
    if (/\bbells?\b|mallet|marimba|xylo|vibra|glock/.test(s)) return { kind: 'wind', instId: 'bells' };
    if (/perc|snare|drum|battery|timpani|aux|cymbal|pad|cowbell/.test(s)) return { kind: 'perc', instId: 'percussion' };
    if (/\bbass\s*clar|\bb\.?\s*cl\b|\bbcl\b/.test(s)) return { kind: 'wind', instId: 'bassclar' };
    if (/clar/.test(s)) return { kind: 'wind', instId: 'clarinet' };
    if (/bari.*sax|baritone\s*sax/.test(s)) return { kind: 'wind', instId: 'barisax' };
    if (/tenor.*sax/.test(s)) return { kind: 'wind', instId: 'tenorsax' };
    if (/alto.*sax|sax/.test(s)) return { kind: 'wind', instId: 'altosax' };
    if (/bassoon|bsn/.test(s)) return { kind: 'wind', instId: 'bassoon' };
    if (/tromb|trb|tbn/.test(s)) return { kind: 'wind', instId: 'trombone' };   // before bare "bass", so Bass Trombone stays a trombone
    if (/bass\s*guitar|electric\s*bass|e\.?\s*bass|el\.?\s*bass|string\s*bass|upright\s*bass|\bbass\b/.test(s)) return { kind: 'wind', instId: 'bassguitar' };
    if (/oboe/.test(s)) return { kind: 'wind', instId: 'oboe' };
    if (/flute|picc/.test(s)) return { kind: 'wind', instId: 'flute' };
    if (/horn|french/.test(s)) return { kind: 'wind', instId: 'horn' };
    if (/tuba|sousa|contrabass/.test(s)) return { kind: 'wind', instId: 'tuba' };
    if (/euph|baritone/.test(s)) return { kind: 'wind', instId: 'euph' };
    if (/trump|cornet|tpt/.test(s)) return { kind: 'wind', instId: 'trumpet' };
    return { kind: 'wind', instId: 'flute' };
  }

  function matchChoirPart(partName) {
    const s = String(partName || '').trim().toLowerCase();
    if (/^b\b|bass|b1|b2/.test(s)) return 'bass';
    if (/bari|cambiata/.test(s)) return 'baritone';
    if (/^t\b|tenor|t1|t2/.test(s)) return 'tenor';
    if (/^a\b|alto|a1|a2/.test(s)) return 'alto';
    return 'soprano';
  }

  function adaptForStudent(unitOrId, partName) {
    const found = typeof unitOrId === 'string' ? findUnit(unitOrId) : null;
    const base = found?.unit || unitOrId;
    if (!base) return null;
    const canon = findUnit(base.unitId || base.id)?.unit || null;
    const unit = canon ? { ...canon, ...base, ex: base.ex || canon.ex } : base;
    const resolvedEx = unit.scaleShape ? buildScaleEx(unit.scaleShape, unit.repeatTop !== false) : unit.ex;
    const kind = unit.kind || found?.track?.kind || (unit.percId ? 'band' : 'choir');
    // Teacher choices from the assign panel (assignments saved before these existed keep the old defaults).
    const countIn = [0, 1, 2].includes(unit.countIn) ? unit.countIn : 1;
    const metronome = unit.metronome !== false;
    const showCounts = !!unit.showCounts;

    if (kind === 'choir') {
      const voiceId = matchChoirPart(partName);
      const voiceObj = CHOIR_PARTS.find(v => v.id === voiceId) || CHOIR_PARTS[0];
      const bassClef = voiceId === 'bass' || voiceId === 'baritone';
      const clef = bassClef ? 'bass' : 'treble';
      const gradeVoice = voiceId === 'tenor' ? 'tenor' : 'written';
      const clefNote = voiceId === 'tenor' ? 'Treble clef · octave lower' : (bassClef ? 'Bass clef' : 'Treble clef');
      return {
        kind: 'choir',
        skill: unit.skill || 'scale',
        partId: voiceId,
        partLabel: voiceObj.label,
        concertKey: unit.concertKey || 'C',
        writtenKey: unit.concertKey || 'C',
        scale: unit.scale || 'major',
        lessonKey: unit.lessonKey || 'solfege',
        wsStarter: unit.wsStarter || 'choir-solfege',
        wsTitle: unit.wsTitle || 'Theory Worksheet',
        badge: `${voiceObj.label} · ${prettyKey(unit.concertKey, unit.scale)} (${clefNote})`,
        srPatch: {
          mode: 'solfege',
          show: !!unit.showSolfege,
          showCounts,
          solRhythm: false,
          solfege: {
            key: unit.concertKey || 'C',
            scale: unit.scale || 'major',
            clef,
            range: unit.range || 'do-sol',
            leap: unit.leap || 'step',
            ts: unit.ts || '4/4',
            measures: unit.measures || 4,
            tempo: unit.bpm || 76,
            metronome,
            measureNums: true,
            startDo: true,
            ties: !!unit.ties,
            cells: (unit.cells || ['q']).slice(),
            gradeVoice,
            trans: 0,
            countIn,
            showCounts,
          },
          ex: resolvedEx ? { solfege: cloneEx(resolvedEx) } : {},
        },
        instructions: `${voiceObj.label} (${clefNote}, ${prettyKey(unit.concertKey, unit.scale)}): ${unit.desc}`,
      };
    }

    const matched = matchBandPart(partName);
    if (matched.kind === 'perc') {
      const L = typeof PERC_LESSONS !== 'undefined' ? PERC_LESSONS.build(unit.percId || 'r1') : null;
      if (L) {
        const percTip = unit.percTip || L.instructions || 'Play on a practice pad or snare into your microphone.';
        return {
          kind: 'perc',
          skill: unit.skill || 'rhythm',
          partId: 'percussion',
          partLabel: 'Percussion',
          percId: unit.percId || 'r1',
          percTitle: L.title,
          sticking: L.rhythm?.pattern?.stick || '',
          // Same worksheet and lesson as the rest of the band (3/4 and 6/8 units used to get the 4/4 sheet).
          lessonKey: unit.lessonKey || (unit.ts === '6/8' ? 'timeSigs' : 'counting'),
          wsStarter: unit.wsStarter || 'counting-44',
          wsTitle: unit.wsTitle || 'Counting in 4/4',
          badge: `Percussion · ${L.title} (${L.rhythm.tempo} BPM)`,
          srPatch: {
            mode: 'rhythm',
            show: false,
            showCounts: true,
            solRhythm: false,
            rhythmInput: 'mic',
            // Drum lessons keep their own tempo; count-in and turning the click off follow the teacher.
            rhythm: { ...L.rhythm, countIn, ...(metronome ? {} : { metronome: false }) },
            ex: L.measures ? { rhythm: { rhythm: L.measures } } : {},
          },
          instructions: `${L.title}: ${percTip}`,
        };
      }
    }

    const fing = typeof BAND_FING !== 'undefined' ? BAND_FING : null;
    const ins = (fing && fing.BY_ID[matched.instId]) || FALLBACK_INST[matched.instId] || FALLBACK_INST.flute;
    const wk = fing ? fing.writtenKeyFor(matched.instId, unit.concertKey || 'Bb', unit.scale || 'major') : null;
    const written = wk ? wk.written : fallbackWrittenKey(unit.concertKey || 'Bb', ins.t || 0, unit.scale || 'major');
    const clef = ins.clef === 'bass' ? 'bass' : 'treble';
    // Start in the same octave as the fingering chart, which keeps each instrument in its normal
    // range (tuba Bb1, flute Bb4). Without the chart, the staff's Bb3 is below the flute.
    // Bells stay low: student kits have both octaves, and the higher one sounds above what the
    // microphone grader listens for.
    const bandOctaveShift = wk && matched.instId !== 'bells' ? wk.octShift
      : (matched.instId === 'flute' && written === 'Bb' ? 1 : 0);
    const nudge = partOctaveNudge(unit, matched.instId);
    const transDesc = ins.t === 0
      ? 'Concert pitch'
      : ins.t === -12
        ? 'Concert pitch (sounds 1 octave lower)'
        : ins.t === 24
          ? 'Concert pitch (sounds 2 octaves higher)'
          : `Written ${prettyKey(written, unit.scale)} (from Concert ${prettyKey(unit.concertKey, unit.scale)})`;
    return {
      kind: 'band',
      skill: unit.skill || 'scale',
      partId: matched.instId,
      partLabel: ins.name,
      concertKey: unit.concertKey || 'Bb',
      writtenKey: written,
      octaveNudge: nudge,
      scale: unit.scale || 'major',
      lessonKey: unit.lessonKey || 'majorKeys',
      wsStarter: unit.wsStarter || 'note-values',
      wsTitle: unit.wsTitle || 'Theory Worksheet',
      badge: `${ins.name} · ${transDesc}`,
      srPatch: {
        mode: 'solfege',
        show: !!unit.showSolfege,
        showCounts,
        solRhythm: false,
        solfege: {
          key: written,
          scale: unit.scale || 'major',
          clef,
          range: unit.range || 'do-sol',
          leap: unit.leap || 'step',
          ts: unit.ts || '4/4',
          measures: unit.measures || 4,
          tempo: unit.bpm || 80,
          metronome,
          measureNums: true,
          startDo: true,
          ties: !!unit.ties,
          cells: (unit.cells || ['q']).slice(),
          gradeVoice: 'written',
          trans: ins.t || 0,
          octaveShift: bandOctaveShift + nudge,
          band: true,
          bandInstrument: matched.instId,
          countIn,
          showCounts,
        },
        ex: resolvedEx ? { solfege: cloneEx(resolvedEx) } : {},
      },
      instructions: `${ins.name} (${transDesc}): ${unit.desc}`,
    };
  }

  function buildAssignmentDefaults(unitId) {
    const found = findUnit(unitId);
    if (!found) return null;
    const { track, unit } = found;
    const targetGroup = unit.targetGroup || track.defaultTargetGroup || 'all';
    const curriculumUnit = { ...unit, kind: track.kind, trackId: track.id, targetGroup };
    const defaultPart = track.kind === 'choir' ? 'soprano' : 'flute';
    const adapted = adaptForStudent(curriculumUnit, defaultPart);
    const percUnit = track.kind === 'band' && targetGroup !== 'winds' && typeof PERC_LESSONS !== 'undefined'
      ? PERC_LESSONS.units.find(p => p.id === unit.percId)
      : null;
    const instructions = track.kind === 'band'
      ? (targetGroup === 'winds'
          ? `${unit.desc} Automatically transposes to each student’s saved wind or brass instrument.`
          : `Winds & Brass: ${unit.desc}${percUnit ? ` | Percussion (${percUnit.num}: ${percUnit.title}): ${unit.percTip || percUnit.tip || 'Play on a practice pad or snare.'}` : ''}`)
      : `${unit.desc} Auto-adjusts clef and octave for Soprano, Alto, Tenor, and Bass.`;
    return {
      title: `${unit.num}: ${unit.title}`,
      instructions,
      targetGroup,
      curriculumUnit,
      srState: {
        ...(adapted.srPatch || {}),
        ex: adapted.srPatch?.ex ? cloneEx(adapted.srPatch.ex) : {},
      },
      showSolfege: !!unit.showSolfege,
      showCounts: false,
      strictness: { rhythm: 25, pitch: 25 },
      gradePlayhead: 'measure',
    };
  }

  // The teacher can move one band part up or down an octave (unit.partOctaves = { trumpet: -1 }).
  // One octave either way, and only where every note of the scale is on the fingering chart (no tuba
  // Bb0, no trumpet below its low C). Bells never go up: that sounds above what the grader hears.
  function octaveNudgeRange(unit, instId) {
    const fing = typeof BAND_FING !== 'undefined' ? BAND_FING : null;
    const fits = n => {
      if (!fing?.BY_ID?.[instId]) return true;
      try {
        const seq = fing.scaleFor(instId, unit?.concertKey || 'Bb', unit?.scale || 'major', 'oct1', { octShift: n });
        return seq.length > 0 && seq.every(it => it.entry);
      } catch { return false; }
    };
    return { min: fits(-1) ? -1 : 0, max: instId !== 'bells' && fits(1) ? 1 : 0 };
  }
  function partOctaveNudge(unit, instId) {
    const n = Math.round(Number(unit?.partOctaves?.[instId]) || 0);
    if (!n) return 0;
    const r = octaveNudgeRange(unit, instId);
    return Math.max(r.min, Math.min(r.max, n));
  }

  // Clean, interactive SVG fingering chart cards shared by Teacher preview and Student runner.
  // Matches the Scale Board: ascending-only notes, letter above diagram, click-to-hear data attrs.
  function renderFingeringChartHTML(ad, pitches, escFn, opts = {}) {
    if (!ad || ad.kind !== 'band' || typeof BAND_FING === 'undefined' || !BAND_FING.BY_ID?.[ad.partId]) return '';
    const esc = escFn || (s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'));
    const showLabels = !!opts?.labels;
    try {
      const pat = opts?.pattern || 'oct1';
      const seq = BAND_FING.scaleFor(ad.partId, ad.concertKey || 'Bb', ad.scale || 'major', pat, { octShift: ad.octaveNudge || 0 });
      const asc = BAND_FING.ascendingUnique ? BAND_FING.ascendingUnique(seq) : seq;
      const usedDegs = Array.isArray(pitches) && pitches.length
        ? new Set(pitches.map(p => ((p % 7) + 7) % 7 + 1))
        : null;
      const hasOct = Array.isArray(pitches) && pitches.some(p => p >= 7);
      const seen = new Set();
      const cards = [];
      for (const item of asc) {
        if (!item?.entry || seen.has(item.note)) continue;
        // Top do (degree 8) shows only when the exercise reaches it: "First 5 Notes" has no high octave card.
        if (usedDegs && usedDegs.size && !usedDegs.has(item.degree) && !(hasOct && item.degree === 8)) continue;
        seen.add(item.note);
        const svg = BAND_FING.renderFingeringSVG(ad.partId, item.entry.keys, {
          size: 'md',
          labels: showLabels,
          stick: item.entry.stick || '',
        });
        if (!svg) continue;
        const noteShort = BAND_FING.prettyNote(item.note).replace(/-?\d+$/, '');
        const lbl = noteShort + (item.entry.stick ? ` (${item.entry.stick})` : '');
        cards.push(`<button type="button" class="cur-fing-card" data-cur-fing-midi="${item.soundingMidi}" data-cur-fing-inst="${esc(ad.partId)}" title="Click to hear ${esc(noteShort)}"><span class="cur-fing-note">${esc(lbl)}</span><span class="cur-fing-svg">${svg}</span></button>`);
        if (cards.length >= 15) break;
      }
      if (!cards.length) return '';
      const isWide = ad.partId === 'bells' || ad.partId === 'bassguitar';
      const isCompact = !isWide && cards.length > 8;
      return `<div class="cur-fing-grid${isWide ? ' wide' : ''}${isCompact ? ' compact' : ''}">${cards.join('')}</div>`;
    } catch {
      return '';
    }
  }

  return {
    tracks: TRACKS,
    worksheets: WORKSHEETS,
    bandParts: BAND_PARTS,
    choirParts: CHOIR_PARTS,
    findUnit,
    matchBandPart,
    matchChoirPart,
    adaptForStudent,
    buildAssignmentDefaults,
    buildScaleEx,
    prettyKey,
    retitle,
    bandKeys: BAND_KEYS,
    renderFingeringChartHTML,
    partOctaveNudge,
    octaveNudgeRange,
  };
})();
