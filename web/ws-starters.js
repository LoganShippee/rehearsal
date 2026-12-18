'use strict';
/* Starter worksheets: ready-made worksheets a teacher can open in the builder with one click, then change or
   assign as they are. Each is a list of question sets with their settings (the same sets as the builder's
   Add menu), so every student still gets their own questions.
   WS.starters.list() = the starters; WS.starters.sheet(k) = one as a worksheet ({ v, gv, blocks }) with its
   suggested settings; WS.starters.listHTML() = the buttons the builder shows (data-a="starter" data-k). */
var WS = globalThis.WS || (globalThis.WS = {});

WS.starters = (() => {
  // [set, options]; options not given keep the set's own defaults. count = questions in that part, picked so
  // the lesson and questions fill two printed pages (ws-print.js leaves out any that a new draw pushes onto a third).
  const S = [
    { k: 'treble-notes', group: 'Beginning', title: 'Treble clef note names', blurb: 'Lines and spaces, no sharps or flats.',
      parts: [['noteNames', { count: 16, clef: 'treble' }]] },
    { k: 'bass-notes', group: 'Beginning', title: 'Bass clef note names', blurb: 'Lines and spaces, no sharps or flats.', grid: true,
      parts: [['noteNames', { count: 16, clef: 'bass' }]] },
    { k: 'ledger-notes', group: 'Beginning', title: 'Ledger lines', blurb: 'Treble and bass notes above and below the staff.',
      parts: [['noteNames', { count: 18, clef: 'mixed', ledger: true, ledgerOnly: true }]] },
    { k: 'accidentals', group: 'Beginning', title: 'Sharps, flats and enharmonics', blurb: 'Notes with sharps and flats, and two names for the same sound.',
      parts: [['noteNames', { count: 8, clef: 'treble', accidentals: true }], ['enharmonics', { count: 4 }]] },
    { k: 'note-values', group: 'Rhythm', title: 'Note and rest values', blurb: 'Name notes and rests and how many beats they get.',
      parts: [['noteValues', { count: 6, rests: true }], ['beats', { count: 4, kinds: ['total'] }]] },
    { k: 'counting-44', group: 'Rhythm', title: 'Counting in 4/4', blurb: 'Match rhythms to their counts, then finish measures.',
      parts: [['counting', { count: 6, time: '4/4' }], ['beats', { count: 4, kinds: ['finish'], time: '4/4' }]] },
    { k: 'time-sigs', group: 'Rhythm', title: 'Time signatures', blurb: 'What the numbers mean and which one fits.',
      parts: [['timeSigs', { count: 6 }], ['counting', { count: 4, time: 'mixed' }]] },
    { k: 'major-keys', group: 'Keys and scales', title: 'Major key signatures', blurb: 'Every major key, by name and by number of sharps or flats.',
      parts: [['keySigs', { count: 6, maxAccidentals: 7 }], ['circle', { count: 6, kinds: ['order'] }]] },
    { k: 'minor-keys', group: 'Keys and scales', title: 'Minor keys and relative keys', blurb: 'Minor key signatures with their relative majors.', grid: true,
      parts: [['keySigs', { count: 6, minor: true, kinds: ['key'] }], ['relKeys', { count: 6, kinds: ['relative'] }]] },
    { k: 'major-scales', group: 'Keys and scales', title: 'Major scales', blurb: 'Name and spell major scales, plus scale degrees.',
      parts: [['scales', { count: 4, forms: ['major'] }], ['scaleDegrees', { count: 4, kinds: ['note', 'number'] }]] },
    { k: 'circle', group: 'Keys and scales', title: 'Circle of fifths', blurb: 'Next key around the circle and the order of sharps and flats.',
      parts: [['circle', { count: 8 }], ['relKeys', { count: 4, kinds: ['relative'] }]] },
    { k: 'intervals', group: 'Intervals and chords', title: 'Intervals in an octave', blurb: 'Name intervals and write the note above.',
      parts: [['intervals', { count: 12 }]] },
    { k: 'triads', group: 'Intervals and chords', title: 'Major and minor triads', blurb: 'Name and spell triads, then find inversions.',
      parts: [['triads', { count: 8 }], ['inversions', { count: 4, kinds: ['position'] }]] },
    { k: 'harmony', group: 'Intervals and chords', title: 'Roman numerals and cadences', blurb: 'Chords in a key and the four main cadences.',
      parts: [['roman', { count: 7 }], ['cadences', { count: 5 }]] },
    { k: 'sevenths', group: 'Intervals and chords', title: 'Seventh chords', blurb: 'Name and spell major, dominant, minor, half-diminished and diminished 7ths.',
      parts: [['sevenths', { count: 14 }]] },
    { k: 'terms', group: 'Terms and instruments', title: 'Dynamics and tempo', blurb: 'Common Italian terms with their symbols.',
      parts: [['terms', { count: 8, kinds: ['dynamics', 'tempo'] }]] },
    { k: 'articulation', group: 'Terms and instruments', title: 'Articulation and road signs', blurb: 'Staccato, accents, repeats, D.C. and coda.',
      parts: [['terms', { count: 8, kinds: ['articulation', 'signs'] }]] },
    { k: 'instruments', group: 'Terms and instruments', title: 'Instrument families', blurb: 'Families, clefs and ranges.',
      parts: [['instruments', { count: 14 }]] },
    { k: 'transposing', group: 'Terms and instruments', title: 'Transposing instruments', blurb: 'B♭, E♭ and F instruments, written and concert pitch.',
      parts: [['transposition', { count: 8 }]] },
    { k: 'review-pitch', group: 'Reviews', title: 'Theory review', blurb: 'A mix: notes, keys, intervals, triads and terms.',
      parts: [['noteNames', { count: 5, clef: 'mixed' }], ['keySigs', { count: 4 }], ['intervals', { count: 3 }], ['triads', { count: 3 }], ['terms', { count: 3 }]] },
    { k: 'review-rhythm', group: 'Reviews', title: 'Rhythm review', blurb: 'Note values, beats, counting and time signatures.',
      parts: [['noteValues', { count: 3 }], ['beats', { count: 4 }], ['counting', { count: 4 }], ['timeSigs', { count: 3 }]] },
    // Choir: only what is special to singers (voice parts, solfège, choir words). Rhythm, keys, intervals, chords
    // and general terms are the same for every musician, so the starters above cover them.
    { k: 'choir-score', group: 'Choir', title: 'Reading a choir score', blurb: 'SATB parts, which staff and clef each one reads, and stem directions.',
      parts: [['voices', { count: 10, kinds: ['parts'] }]] },
    { k: 'choir-solfege', group: 'Choir', title: 'Solfège in major keys', blurb: 'Movable do: do to sol, then the whole scale.',
      parts: [['scaleDegrees', { count: 5, kinds: ['solfege'], maxAccidentals: 2, upTo: 5 }], ['scaleDegrees', { count: 5, kinds: ['solfege'], maxAccidentals: 2 }]] },
    { k: 'choir-find-do', group: 'Choir', title: 'Finding do', blurb: 'Read the key signature to find do before you sing.',
      parts: [['keySigs', { count: 10, kinds: ['key'], maxAccidentals: 4 }]] },
    { k: 'choir-minor', group: 'Choir', title: 'Minor keys and la', blurb: 'La-based minor: name each note of a minor key by its syllable.',
      parts: [['scaleDegrees', { count: 10, kinds: ['solfege'], maxAccidentals: 2, minorOnly: true, minorSol: 'la' }]] },
    { k: 'choir-words', group: 'Choir', title: 'Choir words', blurb: 'A cappella, unison, divisi, tutti, descant, staggered breathing and more.',
      parts: [['voices', { count: 10, kinds: ['terms'] }]] },
    { k: 'choir-review', group: 'Choir', title: 'Choir review', blurb: 'A mix: voice parts, solfège in major and minor, finding do and choir words.',
      parts: [['voices', { count: 5 }], ['scaleDegrees', { count: 4, kinds: ['solfege'], maxAccidentals: 2 }],
        ['scaleDegrees', { count: 4, kinds: ['solfege'], maxAccidentals: 2, minorOnly: true, minorSol: 'la' }], ['keySigs', { count: 2, kinds: ['key'], maxAccidentals: 4 }]] },
  ];

  // The lesson (ws-lessons.js) each part opens with, in the same order as its parts; null = none before that part.
  const LEARN = {
    'treble-notes': ['treble'], 'bass-notes': ['bass'], 'ledger-notes': ['ledger'], accidentals: ['enharmonic'],
    'note-values': ['noteValues'], 'counting-44': ['counting'], 'time-sigs': ['timeSigs'],
    'major-keys': ['majorKeys'], 'minor-keys': ['minorKeys'], 'major-scales': ['majorScales'], circle: ['circle'],
    intervals: ['intervals'], triads: ['triads', 'inversions'], harmony: ['roman'], sevenths: ['sevenths'],
    terms: ['dynamicsTempo'], articulation: ['articulation'], instruments: ['instruments'], transposing: ['transposing'],
    'review-pitch': ['reviewPitch'], 'review-rhythm': ['reviewRhythm'],
    'choir-score': ['choirScore'], 'choir-solfege': ['solfege'], 'choir-find-do': ['findDo'], 'choir-minor': ['minorLa'], 'choir-words': ['choirWords'], 'choir-review': ['choirReview'],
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
    // grid: printed with each question in a same-size box (ws-print.js boxes()); a print setting, not part of the sheet.
    return {
      title: s.title, grid: !!s.grid, sheet: { v: 1, gv: WS.GV, blocks },
      settings: { perStudent: true, maxAttempts: 2, showAnswers: 'marks', latePolicy: 'accept', gradePolicy: 'best' },
    };
  }

  // open = the builder's set of open groups, so a redraw keeps them open.
  const fold = s => (WS.fold ? WS.fold(s) : String(s || '').toLowerCase());
  function listHTML(open, query = '', addedMap = null) {
    const esc = WS.esc, groups = {}, qStr = fold(query).trim();
    const match = s => !qStr || fold(s.title + ' ' + s.blurb + ' ' + s.group).includes(qStr);
    list().filter(match).forEach(s => (groups[s.group] ||= []).push(s));
    return Object.keys(groups).map(g => `<details class="wb-group" data-grp="st-${esc(g)}"${(open && open.has('st-' + g)) || qStr ? ' open' : ''}><summary>${esc(g)} <span>${groups[g].length}</span></summary>
      <div class="wb-cat-grid">${groups[g].map(s => {
        const n = addedMap ? (addedMap['st:' + s.k] || 0) : 0;
        const badge = n ? `<em class="wb-added-pill">✓ Added${n > 1 ? ` ×${n}` : ''}</em>` : '';
        return `<button type="button" class="wb-add${n ? ' is-added' : ''}" data-a="starter" data-k="${esc(s.k)}"><b>${esc(s.title)} ${badge}</b><span>${esc(s.blurb)}</span></button>`;
      }).join('')}</div></details>`).join('');
  }

  return { list, sheet, listHTML };
})();
