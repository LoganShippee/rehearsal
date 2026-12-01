'use strict';
/* Starter worksheets: ready-made worksheets a teacher can open in the builder with one click, then change or
   assign as they are. Each is a list of question sets with their settings (the same sets as the builder's
   Add menu), so every student still gets their own questions.
   WS.starters.list() = the starters; WS.starters.sheet(k) = one as a worksheet ({ v, gv, blocks }) with its
   suggested settings; WS.starters.listHTML() = the buttons the builder shows (data-a="starter" data-k). */
var WS = globalThis.WS || (globalThis.WS = {});

WS.starters = (() => {
  // [set, options]; options not given keep the set's own defaults. count = questions in that part.
  const S = [
    { k: 'treble-notes', group: 'Beginning', title: 'Treble clef note names', blurb: 'Lines and spaces, no sharps or flats.',
      parts: [['noteNames', { count: 12, clef: 'treble' }]] },
    { k: 'bass-notes', group: 'Beginning', title: 'Bass clef note names', blurb: 'Lines and spaces, no sharps or flats.',
      parts: [['noteNames', { count: 12, clef: 'bass' }]] },
    { k: 'ledger-notes', group: 'Beginning', title: 'Ledger lines and accidentals', blurb: 'Treble and bass notes above and below the staff, with sharps and flats.',
      parts: [['noteNames', { count: 10, clef: 'mixed', ledger: true, accidentals: true }], ['enharmonics', { count: 4 }]] },
    { k: 'note-values', group: 'Rhythm', title: 'Note and rest values', blurb: 'Name notes and rests and how many beats they get.',
      parts: [['noteValues', { count: 8, rests: true }], ['beats', { count: 4, kinds: ['total'] }]] },
    { k: 'counting-44', group: 'Rhythm', title: 'Counting in 4/4', blurb: 'Match rhythms to their counts, then finish measures.',
      parts: [['counting', { count: 6, time: '4/4' }], ['beats', { count: 4, kinds: ['finish'] }]] },
    { k: 'time-sigs', group: 'Rhythm', title: 'Time signatures', blurb: 'What the numbers mean and which one fits.',
      parts: [['timeSigs', { count: 6 }], ['counting', { count: 4, time: 'mixed' }]] },
    { k: 'major-keys', group: 'Keys and scales', title: 'Major key signatures', blurb: 'Every major key, by name and by number of sharps or flats.',
      parts: [['keySigs', { count: 10, maxAccidentals: 7 }], ['circle', { count: 4, kinds: ['order'] }]] },
    { k: 'minor-keys', group: 'Keys and scales', title: 'Minor keys and relative keys', blurb: 'Minor key signatures with their relative majors.',
      parts: [['keySigs', { count: 6, minor: true, kinds: ['key'] }], ['relKeys', { count: 6 }]] },
    { k: 'major-scales', group: 'Keys and scales', title: 'Major scales', blurb: 'Name and spell major scales, plus scale degrees.',
      parts: [['scales', { count: 6, forms: ['major'] }], ['scaleDegrees', { count: 6, kinds: ['note', 'number'] }]] },
    { k: 'circle', group: 'Keys and scales', title: 'Circle of fifths', blurb: 'Next key around the circle and the order of sharps and flats.',
      parts: [['circle', { count: 8 }], ['relKeys', { count: 4, kinds: ['relative'] }]] },
    { k: 'intervals', group: 'Intervals and chords', title: 'Intervals in an octave', blurb: 'Name intervals and write the note above.',
      parts: [['intervals', { count: 10 }]] },
    { k: 'triads', group: 'Intervals and chords', title: 'Major and minor triads', blurb: 'Name and spell triads, then find inversions.',
      parts: [['triads', { count: 8 }], ['inversions', { count: 4, kinds: ['position'] }]] },
    { k: 'harmony', group: 'Intervals and chords', title: 'Roman numerals and cadences', blurb: 'Chords in a key and the four main cadences.',
      parts: [['roman', { count: 6 }], ['cadences', { count: 4 }]] },
    { k: 'sevenths', group: 'Intervals and chords', title: 'Seventh chords', blurb: 'Major, dominant and minor 7ths.',
      parts: [['sevenths', { count: 8 }]] },
    { k: 'terms', group: 'Terms and instruments', title: 'Dynamics and tempo', blurb: 'Common Italian terms with their symbols.',
      parts: [['terms', { count: 10, kinds: ['dynamics', 'tempo'] }]] },
    { k: 'articulation', group: 'Terms and instruments', title: 'Articulation and road signs', blurb: 'Staccato, accents, repeats, D.C. and coda.',
      parts: [['terms', { count: 10, kinds: ['articulation', 'signs'] }]] },
    { k: 'instruments', group: 'Terms and instruments', title: 'Instrument families', blurb: 'Families, clefs and ranges.',
      parts: [['instruments', { count: 10 }]] },
    { k: 'transposing', group: 'Terms and instruments', title: 'Transposing instruments', blurb: 'B♭, E♭ and F instruments, written and concert pitch.',
      parts: [['transposition', { count: 8 }]] },
    { k: 'review-pitch', group: 'Reviews', title: 'Theory review', blurb: 'A mix: notes, keys, intervals, triads and terms.',
      parts: [['noteNames', { count: 4, clef: 'mixed' }], ['keySigs', { count: 3 }], ['intervals', { count: 3 }], ['triads', { count: 3 }], ['terms', { count: 3 }]] },
    { k: 'review-rhythm', group: 'Reviews', title: 'Rhythm review', blurb: 'Note values, beats, counting and time signatures.',
      parts: [['noteValues', { count: 4 }], ['beats', { count: 4 }], ['counting', { count: 4 }], ['timeSigs', { count: 3 }]] },
    // Choir, in teaching order: reading the score and solfège first, then rhythm, keys and intervals, then harmony
    // (the order school choir programs and the Kodály sequence follow). Lessons are written for singers.
    { k: 'choir-score', group: 'Choir', title: 'Reading a choir score', blurb: 'SATB staves, which clef each part reads, and note names.',
      parts: [['voices', { count: 6, kinds: ['parts'] }], ['noteNames', { count: 8, clef: 'mixed' }]] },
    { k: 'choir-solfege', group: 'Choir', title: 'Solfège in major keys', blurb: 'Movable do: do to sol first, then the whole scale.',
      parts: [['scaleDegrees', { count: 6, kinds: ['solfege'], maxAccidentals: 2, upTo: 5 }], ['scaleDegrees', { count: 6, kinds: ['solfege'], maxAccidentals: 2 }]] },
    { k: 'choir-scale', group: 'Choir', title: 'The major scale for singers', blurb: 'Half steps at mi–fa and ti–do, scale degrees and major scales.',
      parts: [['scaleDegrees', { count: 6, kinds: ['note', 'solfege'], maxAccidentals: 4 }], ['scales', { count: 4, forms: ['major'] }]] },
    { k: 'choir-find-do', group: 'Choir', title: 'Finding do', blurb: 'Last sharp is ti, last flat is fa: find do from the key signature.',
      parts: [['keySigs', { count: 10, kinds: ['key'], maxAccidentals: 4 }]] },
    { k: 'choir-rhythm', group: 'Choir', title: 'Counting rhythms for singers', blurb: 'Note values, rests and counting in 4/4.',
      parts: [['noteValues', { count: 6, rests: true }], ['counting', { count: 6, time: '4/4', rests: true }]] },
    { k: 'choir-intervals', group: 'Choir', title: 'Steps, skips and leaps', blurb: '2nds through 5ths and octaves, tied to solfège.',
      parts: [['intervals', { count: 10, kinds: ['identify'], numbers: [2, 3, 4, 5, 8] }]] },
    { k: 'choir-meters', group: 'Choir', title: 'Meters in choral music', blurb: '4/4, 3/4, 2/4 and 6/8, and counting them.',
      parts: [['timeSigs', { count: 4, compound: true }], ['counting', { count: 6, time: 'mixed' }]] },
    { k: 'choir-minor', group: 'Choir', title: 'Minor keys and la', blurb: 'Relative minor keys start on la.',
      parts: [['keySigs', { count: 6, minor: true, kinds: ['key'], maxAccidentals: 4 }], ['relKeys', { count: 4, kinds: ['relative'], maxAccidentals: 4 }]] },
    { k: 'choir-markings', group: 'Choir', title: 'Markings in choral music', blurb: 'Choir words, dynamics, tempo, articulation and road signs.',
      parts: [['voices', { count: 6, kinds: ['terms'] }], ['terms', { count: 8, sing: true }]] },
    { k: 'choir-harmony', group: 'Choir', title: 'Chords for singers', blurb: 'Triads, I–IV–V and cadences (advanced).',
      parts: [['triads', { count: 4 }], ['roman', { count: 4 }], ['cadences', { count: 4 }]] },
    { k: 'choir-review', group: 'Choir', title: 'Choir review', blurb: 'A mix: voice parts, note names, solfège, keys, intervals, counting and terms.',
      parts: [['voices', { count: 3 }], ['noteNames', { count: 3, clef: 'mixed' }], ['scaleDegrees', { count: 3, kinds: ['solfege'], maxAccidentals: 2 }], ['keySigs', { count: 3, kinds: ['key'] }],
        ['intervals', { count: 3, kinds: ['identify'], numbers: [2, 3, 4, 5, 8] }], ['counting', { count: 3 }], ['terms', { count: 3, sing: true }]] },
  ];

  // The lesson (ws-lessons.js) each part opens with, in the same order as its parts; null = none before that part.
  const LEARN = {
    'treble-notes': ['treble'], 'bass-notes': ['bass'], 'ledger-notes': ['ledger', 'enharmonic'],
    'note-values': ['noteValues'], 'counting-44': ['counting'], 'time-sigs': ['timeSigs'],
    'major-keys': ['majorKeys', 'orderOf'], 'minor-keys': ['minorKeys'], 'major-scales': ['majorScales'], circle: ['circle'],
    intervals: ['intervals'], triads: ['triads', 'inversions'], harmony: ['roman'], sevenths: ['sevenths'],
    terms: ['dynamicsTempo'], articulation: ['articulation'], instruments: ['instruments'], transposing: ['transposing'],
    'review-pitch': ['reviewPitch'], 'review-rhythm': ['reviewRhythm'],
    'choir-score': ['choirScore'], 'choir-solfege': ['solfege', null], 'choir-scale': ['halfSteps'], 'choir-find-do': ['findDo'],
    'choir-rhythm': ['singRhythm'], 'choir-intervals': ['singIntervals'], 'choir-meters': ['choirMeters'], 'choir-minor': ['minorLa'],
    'choir-markings': ['choirMarkings'], 'choir-harmony': ['choirHarmony', 'roman'], 'choir-review': ['choirReview'],
  };

  const list = () => S.filter(s => s.parts.every(p => WS.GEN_INFO && WS.GEN_INFO[p[0]]));

  // A starter as a worksheet the builder (and the server) understands, with the settings it suggests:
  // own questions for each student, 2 tries, right/wrong after each try and the answers at the end.
  // Each part opens with its short lesson, like a workbook page, which the teacher can change or remove.
  function sheet(k) {
    const s = S.find(x => x.k === k);
    if (!s) return null;
    const blocks = [], learn = LEARN[k] || [];
    s.parts.filter(p => WS.GEN_INFO[p[0]]).forEach(([gen, o], i) => {
      const l = WS.LESSONS && learn[i] && WS.LESSONS[learn[i]];
      if (l) blocks.push({ id: 'b' + (blocks.length + 1), type: 'lesson', title: l.title, text: l.text, examples: JSON.parse(JSON.stringify(l.examples || [])) });
      blocks.push({ id: 'b' + (blocks.length + 1), type: 'gen', gen, points: 1, opts: Object.assign({}, WS.GEN_INFO[gen].opts, o) });
    });
    return {
      title: s.title, sheet: { v: 1, gv: 2, blocks },
      settings: { perStudent: true, maxAttempts: 2, showAnswers: 'marks', latePolicy: 'accept', gradePolicy: 'best' },
    };
  }

  // open = the builder's set of open groups, so a redraw keeps them open.
  function listHTML(open) {
    const esc = WS.esc, groups = {};
    list().forEach(s => (groups[s.group] ||= []).push(s));
    return Object.keys(groups).map(g => `<details class="wb-group" data-grp="st-${esc(g)}"${open && open.has('st-' + g) ? ' open' : ''}><summary>${esc(g)} <span>${groups[g].length}</span></summary>
      ${groups[g].map(s => `<button type="button" class="wb-add" data-a="starter" data-k="${esc(s.k)}"><b>${esc(s.title)}</b><span>${esc(s.blurb)}</span></button>`).join('')}</details>`).join('');
  }

  return { list, sheet, listHTML };
})();
