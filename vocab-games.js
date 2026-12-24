'use strict';
/* Music Vocabulary Memorization Games (web/vocab-games.js)
   Exposes window.VOCAB_GAMES = { mount, stopAll, DECKS } and registers WG_EXTRA.vocabgames.
   Zero top-level const/let declarations so it integrates cleanly in Rehearsal's classic script chain. */
(() => {
  const MASTERY_KEY = 'rehearsal-vocab-mastery-v1';
  const MATCH_BEST_KEY = 'rehearsal-vocab-match-best-v1';
  const RUSH_BEST_KEY = 'rehearsal-vocab-rush-best-v1';
  const HALL_KEY = 'rehearsal-concert-hall-v1';

  // group: 'terms' | 'choir' | 'sets' (sets mirror the Homework/Worksheet question generators)
  const DECKS = [
    { id: 'all', label: 'All Music Terms', group: 'terms' },
    { id: 'dynamics', label: 'Dynamics', group: 'terms' },
    { id: 'tempo', label: 'Tempo', group: 'terms' },
    { id: 'articulation', label: 'Articulation', group: 'terms' },
    { id: 'signs', label: 'Road-Map Signs', group: 'terms' },
    { id: 'voices', label: 'Choir & Voices', group: 'choir' },
    { id: 'instruments', label: 'Instruments & Transposition', group: 'choir' },
    { id: 'ws_values', label: 'Note & Rest Values', group: 'sets' },
    { id: 'ws_timesigs', label: 'Time Signatures', group: 'sets' },
    { id: 'ws_keysigs', label: 'Major Key Signatures', group: 'sets' },
    { id: 'ws_intervals', label: 'Intervals', group: 'sets' },
    { id: 'ws_triads', label: 'Triads', group: 'sets' }
  ];
  const DECK_GROUPS = [
    { id: 'terms', label: 'Music Terms' },
    { id: 'choir', label: 'Choir & Instruments' },
    { id: 'sets', label: 'Notation Sets (like worksheets)' }
  ];

  // Exact built-in mirror of web/ws-gens-words.js TERMS (supplemented by WS.TERMS at runtime if loaded)
  const FALLBACK_WS_TERMS = {
    dynamics: [
      ['Pianissimo (pp)', 'Very soft', 'pp'],
      ['Piano (p)', 'Soft', 'p'],
      ['Mezzo piano (mp)', 'Medium soft', 'mp'],
      ['Mezzo forte (mf)', 'Medium loud', 'mf'],
      ['Forte (f)', 'Loud', 'f'],
      ['Fortissimo (ff)', 'Very loud', 'ff'],
      ['Crescendo (cresc.)', 'Gradually louder', 'cresc'],
      ['Decrescendo / Diminuendo (decresc. or dim.)', 'Gradually softer', 'decresc'],
      ['Sforzando (sfz)', 'A sudden loud burst on one note', 'sfz'],
      ['Fortepiano (fp)', 'Loud, then suddenly soft', 'fp']
    ],
    tempo: [
      ['Largo', 'Very slow and broad', 'largo'],
      ['Adagio', 'Slow', 'adagio'],
      ['Andante', 'At a walking pace', 'andante'],
      ['Moderato', 'At a moderate speed', 'moderato'],
      ['Allegro', 'Fast and lively', 'allegro'],
      ['Presto', 'Very fast', 'presto'],
      ['Ritardando (rit.)', 'Gradually slower', 'rit'],
      ['Accelerando (accel.)', 'Gradually faster', 'accel'],
      ['A tempo', 'Back to the speed before the change', 'atempo']
    ],
    articulation: [
      ['Staccato', 'Short and separated', 'staccato'],
      ['Legato', 'Smooth and connected', 'legato'],
      ['Accent (>)', 'Play with extra emphasis', 'accent'],
      ['Tenuto (–)', 'Hold the note for its full value', 'tenuto'],
      ['Fermata', 'Hold the note or rest longer than its value', 'fermata']
    ],
    signs: [
      ['Repeat sign', 'Go back and play the section again', 'repeat'],
      ['Da capo (D.C.)', 'Go back to the beginning', 'dc'],
      ['Dal segno (D.S.)', 'Go back to the sign', 'ds'],
      ['Fine', 'The end', 'fine'],
      ['Coda', 'A separate ending section', 'coda'],
      ['1st and 2nd endings', 'Play a different ending the second time', 'endings'],
      ['Tie', 'Join two notes of the same pitch into one longer sound', 'tie']
    ]
  };

  const TERM_TIPS = {
    pp: 'Use gentle air or bow speed with clear tone.',
    p: 'Soft, supported sound that stays steady.',
    mp: 'Slightly softer than medium.',
    mf: 'Comfortable, full medium-loud volume.',
    f: 'Strong, resonant sound without forcing.',
    ff: 'Fullest ensemble dynamic with balanced tone.',
    cresc: 'Save room so volume builds smoothly over all beats.',
    decresc: 'Keep tone supported as the sound tapers down.',
    sfz: 'Sudden burst of energy on that single note.',
    fp: 'Start strong, then drop immediately to soft.',
    largo: 'Broad, unhurried pulse (around 45–55 BPM).',
    adagio: 'Relaxed, expressive slow tempo (around 60–72 BPM).',
    andante: 'Steady walking speed (around 76–92 BPM).',
    moderato: 'Balanced middle tempo (around 96–112 BPM).',
    allegro: 'Bright, energetic fast tempo (around 120–144 BPM).',
    presto: 'Very brisk, exciting tempo (around 168+ BPM).',
    rit: 'Stretch the beats smoothly while watching the conductor.',
    accel: 'Move the pulse forward gradually without rushing early.',
    atempo: 'Snap cleanly back to the tempo you had before the rit. or accel.',
    staccato: 'Light, crisp separation — dot sits by the notehead.',
    legato: 'Connect notes with no gap between them (often, but not always, shown with a slur).',
    accent: 'Give the front of the note extra weight.',
    tenuto: 'Give the note its full length without clipping.',
    fermata: 'Watch the conductor for the cutoff.',
    marcato: 'Strong, heavy, separated accent (the rooftop mark ^ above or below the note).',
    repeat: 'Two dots inside the barline send you back.',
    dc: 'Italian for "from the head" — return to the very beginning, pickup notes included.',
    ds: 'Jump back to the segno sign, not the beginning.',
    fine: 'Marks the true finish after a D.C. or D.S. jump.',
    coda: 'Tail section — jump to the coda symbol on the repeat.',
    endings: 'Take bracket 1 the first time, skip to bracket 2 next time.',
    tie: 'Connects identical pitches into one combined duration.',
    acappella: 'Choir singing unaccompanied without instruments.',
    unison: 'All singers match pitch, vowel, and timing together.',
    divisi: 'Section splits evenly between upper and lower notes.',
    tutti: 'Everyone rejoins after a solo or soli passage (unis. is what ends a divisi).',
    solo: 'Featured individual line with lighter accompaniment.',
    descant: 'Independent soaring harmony above the main melody.',
    breath: 'Quick, quiet breath at the comma without dragging.',
    caesura: 'Railroad tracks (//): complete brief silence before resuming.',
    staggered: 'Neighbors breathe at different spots for seamless sustained tone.',
    round: 'Canon where voices enter staggered on the same tune.',
    diction: 'Crisp consonants and unified vowels carry text clearly.',
    blend: 'Match volume and tone color across your section.',
    tenor8: 'Small 8 below treble clef means tenors sound an octave lower.',
    satb: 'Open score lists Soprano, Alto, Tenor, Bass top to bottom.',
    woodwind: 'Flute, oboe, clarinet, bassoon, and saxophone family.',
    brass: 'Trumpet, French horn, trombone, euphonium, and tuba.',
    strings: 'Violin, viola, cello, and double bass bowed/plucked family.',
    percussion: 'Snare drum, timpani, xylophone, bells, and bass drum.',
    alto_clef: 'C clef centered on the middle line — standard for viola.',
    bass_clef: 'F clef for bassoon, trombone, euphonium, tuba, cello, bass.',
    trans_bb: 'Trumpet and clarinet: written C5 sounds B♭4. Tenor sax and bass clarinet sound an octave lower still (B♭3).',
    trans_eb: 'Alto sax: written C5 sounds E♭4. Bari sax sounds an octave lower still (E♭3).',
    trans_f: 'Written C5 sounds concert F4 (perfect 5th lower).'
  };

  const EXTRA_CARDS = {
    articulation: [
      { id: 'marcato', deck: 'articulation', term: 'Marcato (^)', meaning: 'Stronger than an accent: heavy and separated', mark: 'marcato', demoId: 'accent' }
    ],
    voices: [
      { id: 'acappella', deck: 'voices', term: 'A cappella', meaning: 'Singing with no instruments', mark: 'acappella', demoId: 'unison' },
      { id: 'unison', deck: 'voices', term: 'Unison', meaning: 'Everyone sings the same melody', mark: 'unison', demoId: 'unison' },
      { id: 'divisi', deck: 'voices', term: 'Divisi (div.)', meaning: 'One part splits into two or more parts', mark: 'divisi', demoId: 'divisi' },
      { id: 'tutti', deck: 'voices', term: 'Tutti', meaning: 'All voices come back in together', mark: 'tutti', demoId: 'divisi' },
      { id: 'solo', deck: 'voices', term: 'Solo', meaning: 'One singer alone', mark: 'solo', demoId: 'unison' },
      { id: 'descant', deck: 'voices', term: 'Descant', meaning: 'A higher melody sung above the tune', mark: 'descant', demoId: 'descant' },
      { id: 'breath', deck: 'voices', term: 'Breath mark (,)', meaning: 'A place to take a breath', mark: 'breath', demoId: 'breath' },
      { id: 'caesura', deck: 'voices', term: 'Caesura (//)', meaning: 'A short, silent stop in the sound', mark: 'caesura', demoId: 'caesura' },
      { id: 'staggered', deck: 'voices', term: 'Staggered breathing', meaning: 'Singers breathe at different times so the sound never stops', mark: 'staggered', demoId: 'legato' },
      { id: 'round', deck: 'voices', term: 'Round', meaning: 'The same melody started at different times', mark: 'round', demoId: 'round' },
      { id: 'diction', deck: 'voices', term: 'Diction', meaning: 'Saying the words clearly', mark: 'diction', demoId: 'staccato' },
      { id: 'blend', deck: 'voices', term: 'Blend', meaning: 'Voices sounding as one, with no one sticking out', mark: 'blend', demoId: 'unison' },
      { id: 'tenor8', deck: 'voices', term: 'Octave treble clef (8 below)', meaning: 'Sing an octave lower than written (tenor)', mark: 'tenor8', demoId: 'tenor8' },
      { id: 'satb', deck: 'voices', term: 'SATB score order', meaning: 'Soprano, alto, tenor, bass from top to bottom', mark: 'satb', demoId: 'satb' }
    ],
    instruments: [
      { id: 'woodwind', deck: 'instruments', term: 'Woodwind family', meaning: 'Flute, oboe, clarinet, bassoon, and saxophones', mark: 'woodwind', demoId: 'andante' },
      { id: 'brass', deck: 'instruments', term: 'Brass family', meaning: 'Trumpet, French horn, trombone, euphonium, and tuba', mark: 'brass', demoId: 'f' },
      { id: 'strings', deck: 'instruments', term: 'String family', meaning: 'Violin, viola, cello, and double bass', mark: 'strings', demoId: 'legato' },
      { id: 'percussion', deck: 'instruments', term: 'Percussion family', meaning: 'Snare drum, timpani, xylophone, bells, and bass drum', mark: 'percussion', demoId: 'staccato' },
      { id: 'alto_clef', deck: 'instruments', term: 'Alto clef (viola)', meaning: 'C clef centered on the middle line of the staff', mark: 'alto_clef', demoId: 'mp' },
      { id: 'bass_clef', deck: 'instruments', term: 'Bass clef instruments', meaning: 'Bassoon, trombone, tuba, cello, and bass read F clef', mark: 'bass_clef', demoId: 'tenor8' },
      { id: 'trans_bb', deck: 'instruments', term: 'B♭ transposition', meaning: 'Written C sounds concert B♭ (a major 2nd lower on trumpet and clarinet)', mark: 'trans_bb', demoId: 'trans_bb' },
      { id: 'trans_eb', deck: 'instruments', term: 'E♭ transposition', meaning: 'Written C sounds concert E♭ (a major 6th lower on alto sax)', mark: 'trans_eb', demoId: 'trans_eb' },
      { id: 'trans_f', deck: 'instruments', term: 'F transposition (horn)', meaning: 'Written C sounds concert F (a perfect 5th lower)', mark: 'trans_f', demoId: 'trans_f' }
    ]
  };

  const SPECTRUM_DECKS = [
    {
      id: 'dyn',
      label: 'Dynamics: Soft → Loud',
      lowLabel: 'Softest',
      highLabel: 'Loudest',
      items: [
        { id: 'sp_pp', term: 'Pianissimo (pp)', sub: 'Very soft', mark: 'pp', demoId: 'pp', midi: 60, gain: 0.14 },
        { id: 'sp_p', term: 'Piano (p)', sub: 'Soft', mark: 'p', demoId: 'p', midi: 62, gain: 0.24 },
        { id: 'sp_mp', term: 'Mezzo piano (mp)', sub: 'Medium soft', mark: 'mp', demoId: 'mp', midi: 64, gain: 0.38 },
        { id: 'sp_mf', term: 'Mezzo forte (mf)', sub: 'Medium loud', mark: 'mf', demoId: 'mf', midi: 65, gain: 0.56 },
        { id: 'sp_f', term: 'Forte (f)', sub: 'Loud', mark: 'f', demoId: 'f', midi: 67, gain: 0.78 },
        { id: 'sp_ff', term: 'Fortissimo (ff)', sub: 'Very loud', mark: 'ff', demoId: 'ff', midi: 69, gain: 0.96 }
      ]
    },
    {
      id: 'tempo',
      label: 'Tempo: Slow → Fast',
      lowLabel: 'Slowest',
      highLabel: 'Fastest',
      items: [
        { id: 'sp_largo', term: 'Largo', sub: 'Very slow and broad (~50 BPM)', mark: 'largo', demoId: 'largo', midi: 60, dur: 0.52 },
        { id: 'sp_adagio', term: 'Adagio', sub: 'Slow (~66 BPM)', mark: 'adagio', demoId: 'adagio', midi: 62, dur: 0.44 },
        { id: 'sp_andante', term: 'Andante', sub: 'Walking pace (~84 BPM)', mark: 'andante', demoId: 'andante', midi: 64, dur: 0.36 },
        { id: 'sp_moderato', term: 'Moderato', sub: 'Moderate speed (~104 BPM)', mark: 'moderato', demoId: 'moderato', midi: 65, dur: 0.28 },
        { id: 'sp_allegro', term: 'Allegro', sub: 'Fast and lively (~132 BPM)', mark: 'allegro', demoId: 'allegro', midi: 67, dur: 0.2 },
        { id: 'sp_presto', term: 'Presto', sub: 'Very fast (~172 BPM)', mark: 'presto', demoId: 'presto', midi: 69, dur: 0.14 }
      ]
    },
    {
      id: 'rhythm',
      label: 'Note Values: Short → Long',
      lowLabel: 'Shortest',
      highLabel: 'Longest',
      items: [
        { id: 'sp_16', term: 'Sixteenth note', sub: '1/4 beat in 4/4', mark: 'note_16', demoId: 'note_16', midi: 67, dur: 0.14 },
        { id: 'sp_8', term: 'Eighth note', sub: '1/2 beat in 4/4', mark: 'note_8', demoId: 'note_8', midi: 67, dur: 0.24 },
        { id: 'sp_q', term: 'Quarter note', sub: '1 beat in 4/4', mark: 'note_q', demoId: 'note_q', midi: 67, dur: 0.4 },
        { id: 'sp_dq', term: 'Dotted quarter note', sub: '1.5 beats in 4/4', mark: 'note_dq', demoId: 'note_dq', midi: 67, dur: 0.56 },
        { id: 'sp_h', term: 'Half note', sub: '2 beats in 4/4', mark: 'note_h', demoId: 'note_h', midi: 67, dur: 0.74 },
        { id: 'sp_w', term: 'Whole note', sub: '4 beats in 4/4', mark: 'note_w', demoId: 'note_w', midi: 67, dur: 1.0 }
      ]
    },
    {
      id: 'voices',
      label: 'Voices: High → Low',
      lowLabel: 'Highest',
      highLabel: 'Lowest',
      items: [
        { id: 'sp_sop', term: 'Soprano', sub: 'Highest treble voice', mark: 'voice_sop', demoId: 'voice_sop', midi: 76, dur: 0.36 },
        { id: 'sp_mez', term: 'Mezzo-soprano', sub: 'Middle treble voice', mark: 'voice_mez', demoId: 'voice_mez', midi: 72, dur: 0.36 },
        { id: 'sp_alt', term: 'Alto', sub: 'Lowest treble voice', mark: 'voice_alt', demoId: 'voice_alt', midi: 67, dur: 0.36 },
        { id: 'sp_ten', term: 'Tenor', sub: 'Highest lower voice', mark: 'voice_ten', demoId: 'voice_ten', midi: 60, dur: 0.36 },
        { id: 'sp_bar', term: 'Baritone', sub: 'Middle low voice', mark: 'voice_bar', demoId: 'voice_bar', midi: 55, dur: 0.36 },
        { id: 'sp_bas', term: 'Bass', sub: 'Lowest choir voice', mark: 'voice_bas', demoId: 'voice_bas', midi: 48, dur: 0.36 }
      ]
    }
  ];

  const BAND_AUDIO_SUPPORTED = new Set([
    'pp', 'p', 'mp', 'mf', 'f', 'ff', 'cresc', 'decresc', 'sfz', 'fp',
    'largo', 'adagio', 'andante', 'moderato', 'allegro', 'presto', 'rit', 'accel', 'atempo',
    'staccato', 'legato', 'accent', 'tenuto', 'fermata', 'trans_bb', 'trans_eb', 'trans_f'
  ]);

  const INSTANCES = new Set();
  let localAudioCtx = null;
  let fallbackTimers = [];
  let fallbackNodes = [];

  const escHtml = s => String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  function icoHtml(name, fallback = '') {
    if (typeof IC === 'function') {
      const svg = IC('ico:' + name);
      if (svg) return svg;
    }
    return fallback ? `<span aria-hidden="true">${escHtml(fallback)}</span>` : '';
  }

  function applyWording(text, singMode) {
    const s = String(text || '');
    if (!singMode) return s;
    return s.replace(/\bplay(s|ing)?\b/gi, (m, suf) => (m[0] === 'P' ? 'Sing' : 'sing') + (suf || ''));
  }

  function buildCatalog() {
    const srcTerms = (typeof WS !== 'undefined' && WS && WS.TERMS) ? WS.TERMS : FALLBACK_WS_TERMS;
    const cards = [];
    for (const key of ['dynamics', 'tempo', 'articulation', 'signs']) {
      const list = Array.isArray(srcTerms[key]) && srcTerms[key].length ? srcTerms[key] : FALLBACK_WS_TERMS[key];
      for (const row of list) {
        const term = String(row[0] || '');
        const meaning = String(row[1] || '');
        const mark = String(row[2] || '');
        cards.push({
          id: `${key}_${mark || term.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
          deck: key,
          term,
          meaning,
          mark,
          demoId: mark,
          tip: TERM_TIPS[mark] || `${term}: ${meaning}.`
        });
      }
      if (EXTRA_CARDS[key]) {
        for (const ex of EXTRA_CARDS[key]) {
          if (!cards.some(c => c.mark === ex.mark)) {
            cards.push({ ...ex, tip: TERM_TIPS[ex.id] || `${ex.term}: ${ex.meaning}.` });
          }
        }
      }
    }
    for (const key of ['voices', 'instruments']) {
      for (const ex of EXTRA_CARDS[key]) {
        cards.push({ ...ex, tip: TERM_TIPS[ex.id] || `${ex.term}: ${ex.meaning}.` });
      }
    }
    return cards.concat(buildSetCards());
  }

  function cardsForDeck(catalog, deckId) {
    if (deckId === 'all') return catalog.filter(c => !c.ws);
    return catalog.filter(c => c.deck === deckId);
  }

  /* ---------- Notation sets: same spelling + notation shapes as ws-gens-rhythm.js / ws-gens.js / ws-gens-pitch.js ---------- */
  const NT_REG = {};
  const wsReady = () => typeof WS !== 'undefined' && !!WS && !!WS.keyOf && !!WS.above && !!WS.durBeats && !!WS.ivWords && !!WS.sigWords && !!WS.LETTER_PC;
  const ntCard = (deck, id, term, meaning, nt, demoId, tip) => {
    const mark = 'nt:' + id;
    NT_REG[mark] = nt;
    return { id, deck, term, meaning, mark, demoId, tip: tip || `${term}: ${meaning}.`, ws: true };
  };
  const SET_VALUE = { w: 'Whole', h: 'Half', q: 'Quarter', 8: 'Eighth', 16: 'Sixteenth' };
  const SET_FRAC = { 0.25: '¼', 0.5: '½', 0.75: '¾' };
  const setBeats = b => { const w = Math.floor(b), f = SET_FRAC[b - w] || ''; return ((w ? String(w) : '') + f || '0') + (b <= 1 ? ' beat' : ' beats'); };
  const setLen = d => { const m = /^(w|h|q|8|16)(d?)(r?)$/.exec(d); return (m[2] ? 'Dotted ' + SET_VALUE[m[1]].toLowerCase() : SET_VALUE[m[1]]) + (m[3] ? ' rest' : ' note'); };

  function buildSetCards() {
    if (!wsReady()) return [];
    const out = [];
    // Note & Rest Values (rhythm staff, B4 line, like genValues)
    const staff = (d, time) => ({ clef: 'treble', rhythm: true, notes: [[{ l: 'B', acc: 0, oct: 4 }]], durs: [d], time });
    const noteKinds = ['w', 'h', 'hd', 'q', 'qd', '8', '16'];
    noteKinds.concat(['w', 'h', 'q', '8', '16'].map(d => d + 'r')).forEach(d => {
      const rest = d.includes('r'), beats = WS.durBeats(d);
      out.push(ntCard('ws_values', 'wsv_' + d, setLen(d), (rest ? 'Silent for ' : 'Sounds for ') + setBeats(beats) + ' (in 4/4)', staff(d, '4/4'),
        rest ? 'silence' : 'dur:' + Math.min(1.6, beats * 0.4).toFixed(2),
        `${setLen(d)}: in 4/4 the quarter note gets one beat, so it ${rest ? 'is silent for ' : 'lasts '}${setBeats(beats)}.`));
    });
    // Time Signatures (like genTime 'meaning')
    const BOTTOM = { 2: 'half', 4: 'quarter', 8: 'eighth' };
    ['2/4', '3/4', '4/4', '2/2', '3/8', '6/8', '9/8', '12/8'].forEach(time => {
      // 6/8, 9/8 and 12/8 are compound: the eighth notes group in threes, so the beat is a dotted quarter (same wording as the worksheets).
      const [top, bot] = time.split('/').map(Number), compound = bot === 8 && top % 3 === 0 && top > 3;
      const meaning = compound ? `${top / 3} dotted-quarter beats per measure (${top} eighth notes)` : `${top} ${BOTTOM[bot]}-note beats per measure`;
      const tip = compound ? `${time} has ${top} eighth notes, grouped in threes: ${top / 3} main beats, each a dotted quarter note.`
        : `Top number ${top} = beats per measure; bottom number ${bot} = the ${BOTTOM[bot]} note gets one beat.`;
      out.push(ntCard('ws_timesigs', 'wst_' + top + '_' + bot, time + ' time', meaning, { clef: 'treble', rhythm: true, time, notes: [] }, `beat:${top}:${bot}`, tip));
    });
    // Major Key Signatures (like genKeySigs)
    for (let f = -7; f <= 7; f++) {
      const key = WS.keyOf(f, false);
      if (!key) continue;
      const tonic = 60 + ((WS.pc({ l: key[0], acc: key.length > 1 ? (key[1] === '#' ? 1 : -1) : 0 }) + 5) % 12) - 5;
      out.push(ntCard('ws_keysigs', 'wsk_' + (f + 7), WS.show(key) + ' major', WS.sigWords(f), { clef: 'treble', keySig: key, notes: [] },
        'seq:' + [0, 2, 4, 5, 7, 9, 11, 12].map(s => tonic + s).join(','),
        `${WS.show(key)} major has ${WS.sigWords(f)}.`));
    }
    // Intervals above C4 (like genIntervals 'identify')
    const low = { l: 'C', acc: 0, oct: 4 };
    [[2, 'm'], [2, 'M'], [3, 'm'], [3, 'M'], [4, 'P'], [5, 'P'], [6, 'm'], [6, 'M'], [7, 'm'], [7, 'M'], [8, 'P']].forEach(([num, q]) => {
      const high = WS.above(low, num - 1, WS.ivSemis(num, q));
      if (!high) return;
      const semis = WS.ivSemis(num, q);
      out.push(ntCard('ws_intervals', 'wsi_' + q + num, WS.ivWords(num, q), `${num} letter names, ${semis} half step${semis === 1 ? '' : 's'}`, { clef: 'treble', notes: [[low, high]] },
        'seq:60,' + (60 + semis), `${WS.ivWords(num, q)}: C up to ${WS.show(WS.name(high))} is ${semis} half step${semis === 1 ? '' : 's'}.`));
    });
    // Triads (like genTriads)
    const TRI = { major: [4, 7], minor: [3, 7], diminished: [3, 6], augmented: [4, 8] };
    ['C', 'D', 'E', 'F', 'G', 'A'].forEach(l => {
      Object.keys(TRI).forEach(q => {
        const root = { l, acc: 0, oct: 4 }, third = WS.above(root, 2, TRI[q][0]), fifth = WS.above(root, 4, TRI[q][1]);
        if (!third || !fifth) return;
        const spelled = [root, third, fifth].map(n => WS.show(WS.name(n))).join(' – ');
        const rootMidi = 60 + WS.LETTER_PC[l];
        out.push(ntCard('ws_triads', 'wstr_' + l + q[0] + q.slice(1, 3), `${l} ${q} triad`, spelled, { clef: 'treble', notes: [[root, third, fifth]] },
          `chord:${rootMidi},${rootMidi + TRI[q][0]},${rootMidi + TRI[q][1]}`, `${l} ${q} triad = ${spelled}.`));
      });
    });
    return out;
  }

  function deckLabel(deckId) {
    return (DECKS.find(d => d.id === deckId) || DECKS[0]).label;
  }

  function shuffleArray(arr) {
    const out = arr.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJSON(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch { }
  }

  /* ---------- Web Audio (BAND_AUDIO primary + minimal self-contained fallback) ---------- */
  function getAudioTarget() {
    try {
      if (typeof acForPlayback === 'function' && typeof musicOut === 'function') {
        const ctx = acForPlayback();
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
        return { ctx, out: musicOut(ctx) };
      }
    } catch { }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!localAudioCtx) localAudioCtx = new AC();
    if (localAudioCtx.state === 'suspended') localAudioCtx.resume().catch(() => {});
    return { ctx: localAudioCtx, out: localAudioCtx.destination };
  }

  function stopFallbackAudio() {
    while (fallbackTimers.length) clearTimeout(fallbackTimers.pop());
    while (fallbackNodes.length) {
      const n = fallbackNodes.pop();
      try { n.stop?.(); } catch { }
      try { n.disconnect?.(); } catch { }
    }
  }

  function stopAudioAll() {
    stopFallbackAudio();
    try { window.BAND_AUDIO?.stopAll?.(); } catch { }
  }

  function playTone(midi, delaySec, durSec, gain = 0.26, type = 'triangle') {
    const target = getAudioTarget();
    if (!target) return;
    const { ctx, out } = target;
    const now = ctx.currentTime + Math.max(0, delaySec);
    const freq = 440 * Math.pow(2, (midi - 69) / 12);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    const peak = Math.max(0.02, Math.min(0.65, gain));
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(peak, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(0.08, durSec));
    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + Math.max(0.1, durSec) + 0.04);
    fallbackNodes.push(osc, g);
  }

  function playFeedback(kind) {
    if (window.BAND_AUDIO && typeof window.BAND_AUDIO.playFeedback === 'function') {
      try { window.BAND_AUDIO.playFeedback(kind); return; } catch { }
    }
    if (kind === 'ok') {
      playTone(69, 0, 0.14, 0.22, 'sine');
      playTone(76, 0.08, 0.18, 0.22, 'sine');
    } else if (kind === 'win') {
      [60, 64, 67, 72].forEach((m, idx) => playTone(m, idx * 0.09, 0.28, 0.24, 'triangle'));
    } else if (kind === 'tick') {
      playTone(84, 0, 0.05, 0.12, 'sine');
    } else {
      playTone(48, 0, 0.16, 0.24, 'sawtooth');
      playTone(45, 0.09, 0.2, 0.22, 'sawtooth');
    }
  }

  // Demos for the notation sets: 'dur:<sec>', 'seq:<midi,...>', 'chord:<midi,...>', 'beat:<top>:<bottom>', 'silence'
  function playPatternDemo(demoId) {
    const [kind, a, b] = String(demoId).split(':');
    if (kind === 'dur') { playTone(67, 0, Number(a) || 0.4, 0.26); return true; }
    if (kind === 'seq') { a.split(',').forEach((m, i) => playTone(Number(m), i * 0.3, 0.28, 0.26)); return true; }
    if (kind === 'chord') { a.split(',').forEach(m => playTone(Number(m), 0, 0.9, 0.2, 'sine')); return true; }
    if (kind === 'beat') {
      const top = Math.max(1, Number(a) || 4), step = Number(b) === 8 ? 0.2 : Number(b) === 2 ? 0.55 : 0.38;
      for (let i = 0; i < top; i++) playTone(i === 0 ? 76 : 72, i * step, 0.1, i === 0 ? 0.3 : 0.16, 'sine');
      return true;
    }
    return false;
  }

  function playDemo(demoId) {
    stopFallbackAudio();
    if (demoId === 'silence') return;
    if (String(demoId).includes(':') && playPatternDemo(demoId)) return;
    if (window.BAND_AUDIO && typeof window.BAND_AUDIO.playVocabDemo === 'function' && BAND_AUDIO_SUPPORTED.has(demoId)) {
      try { window.BAND_AUDIO.playVocabDemo(demoId); return; } catch { }
    }
    const phrase = [67, 69, 71, 67];
    const dynMap = { pp: 0.08, p: 0.14, mp: 0.22, mf: 0.34, f: 0.48, ff: 0.62 };
    if (dynMap[demoId] != null) {
      phrase.forEach((m, i) => playTone(m, i * 0.26, 0.23, dynMap[demoId]));
      return;
    }
    if (demoId === 'cresc') {
      [0.09, 0.18, 0.34, 0.55].forEach((g, i) => playTone(phrase[i], i * 0.26, 0.24, g));
      return;
    }
    if (demoId === 'decresc') {
      [0.55, 0.34, 0.18, 0.09].forEach((g, i) => playTone(phrase[i], i * 0.26, 0.24, g));
      return;
    }
    if (demoId === 'sfz') {
      playTone(72, 0, 0.42, 0.62, 'sawtooth');
      return;
    }
    if (demoId === 'fp') {
      playTone(72, 0, 0.14, 0.58, 'sawtooth');
      playTone(72, 0.14, 0.55, 0.12, 'triangle');
      return;
    }
    const tempoMap = { largo: 0.62, adagio: 0.48, andante: 0.38, moderato: 0.3, allegro: 0.21, presto: 0.14 };
    if (tempoMap[demoId]) {
      const step = tempoMap[demoId];
      phrase.forEach((m, i) => playTone(m, i * step, step * 0.85, 0.28));
      return;
    }
    if (demoId === 'rit') {
      [0, 0.24, 0.54, 0.94].forEach((t, i) => playTone(phrase[i], t, 0.3, 0.28));
      return;
    }
    if (demoId === 'accel') {
      [0, 0.42, 0.72, 0.94].forEach((t, i) => playTone(phrase[i], t, 0.2, 0.28));
      return;
    }
    if (demoId === 'atempo') {
      [0, 0.36, 0.68, 0.94, 1.2].forEach((t, i) => playTone(phrase[i % 4], t, 0.22, 0.28));
      return;
    }
    if (demoId === 'staccato') {
      phrase.forEach((m, i) => playTone(m, i * 0.28, 0.09, 0.3));
      return;
    }
    if (demoId === 'legato') {
      phrase.forEach((m, i) => playTone(m, i * 0.26, 0.29, 0.26, 'sine'));
      return;
    }
    if (demoId === 'accent') {
      phrase.forEach((m, i) => playTone(m, i * 0.28, 0.2, i === 0 || i === 2 ? 0.52 : 0.22));
      return;
    }
    if (demoId === 'tenuto') {
      phrase.forEach((m, i) => playTone(m, i * 0.3, 0.29, 0.3));
      return;
    }
    if (demoId === 'fermata') {
      [0, 0.26, 0.52].forEach((t, i) => playTone(phrase[i], t, 0.22, 0.26));
      playTone(72, 0.78, 0.95, 0.3, 'sine');
      return;
    }
    if (demoId === 'trans_bb') {
      playTone(72, 0, 0.45, 0.28);
      playTone(70, 0.55, 0.65, 0.28);
      return;
    }
    if (demoId === 'trans_eb') {
      playTone(72, 0, 0.45, 0.28);
      playTone(63, 0.55, 0.65, 0.28);
      return;
    }
    if (demoId === 'trans_f') {
      playTone(72, 0, 0.45, 0.28);
      playTone(65, 0.55, 0.65, 0.28);
      return;
    }
    if (demoId === 'tie') {
      playTone(67, 0, 0.9, 0.28, 'sine');
      return;
    }
    if (demoId === 'repeat' || demoId === 'dc' || demoId === 'ds') {
      [67, 69, 71, 67, 69, 71].forEach((m, i) => playTone(m, i * 0.22, 0.19, 0.26));
      return;
    }
    if (demoId === 'fine' || demoId === 'coda' || demoId === 'endings') {
      [67, 69, 72].forEach((m, i) => playTone(m, i * 0.25, 0.34, 0.28));
      return;
    }
    if (demoId === 'breath') {
      [67, 69].forEach((m, i) => playTone(m, i * 0.26, 0.22, 0.26));
      [71, 72].forEach((m, i) => playTone(m, 0.75 + i * 0.26, 0.26, 0.26));
      return;
    }
    if (demoId === 'caesura') {
      [67, 69].forEach((m, i) => playTone(m, i * 0.24, 0.2, 0.3));
      playTone(72, 0.92, 0.4, 0.3);
      return;
    }
    if (demoId === 'divisi') {
      playTone(64, 0, 0.7, 0.22, 'sine');
      playTone(67, 0, 0.7, 0.22, 'sine');
      return;
    }
    if (demoId === 'descant') {
      playTone(67, 0, 0.6, 0.2, 'sine');
      playTone(79, 0.12, 0.6, 0.24, 'sine');
      return;
    }
    if (demoId === 'round') {
      [60, 62, 64, 60].forEach((m, i) => playTone(m, i * 0.24, 0.2, 0.22, 'sine'));
      [60, 62, 64, 60].forEach((m, i) => playTone(m + 12, 0.48 + i * 0.24, 0.2, 0.18, 'triangle'));
      return;
    }
    if (demoId === 'tenor8') {
      playTone(60, 0, 0.4, 0.24);
      playTone(48, 0.48, 0.55, 0.28);
      return;
    }
    if (demoId === 'satb') {
      [72, 67, 60, 48].forEach((m, i) => playTone(m, i * 0.18, 0.45, 0.22));
      return;
    }
    if (demoId === 'note_16') { playTone(67, 0, 0.12, 0.26); return; }
    if (demoId === 'note_8') { playTone(67, 0, 0.22, 0.26); return; }
    if (demoId === 'note_q') { playTone(67, 0, 0.38, 0.26); return; }
    if (demoId === 'note_dq') { playTone(67, 0, 0.55, 0.26); return; }
    if (demoId === 'note_h') { playTone(67, 0, 0.75, 0.26); return; }
    if (demoId === 'note_w') { playTone(67, 0, 1.05, 0.26); return; }
    if (demoId === 'voice_sop') { playTone(76, 0, 0.45, 0.26); return; }
    if (demoId === 'voice_mez') { playTone(72, 0, 0.45, 0.26); return; }
    if (demoId === 'voice_alt') { playTone(67, 0, 0.45, 0.26); return; }
    if (demoId === 'voice_ten') { playTone(60, 0, 0.45, 0.26); return; }
    if (demoId === 'voice_bar') { playTone(55, 0, 0.45, 0.26); return; }
    if (demoId === 'voice_bas') { playTone(48, 0, 0.45, 0.26); return; }
    playTone(67, 0, 0.35, 0.24);
  }

  /* ---------- Worksheet VexFlow Engraving + Bravura SMuFL Symbols (with SVG fallback) ---------- */
  const vexNote = (l, oct, acc = 0) => [{ l, acc, oct }];
  const EXTRA_VEX_NOTATIONS = {
    marcato: { clef: 'treble', notes: [vexNote('G', 4), vexNote('A', 4), vexNote('B', 4), vexNote('G', 4)], durs: ['q', 'q', 'q', 'q'], arts: ['a^', 'a^', 'a^', 'a^'] },
    trans_bb: { clef: 'treble', notes: [vexNote('C', 5), vexNote('B', 4, -1)], durs: ['h', 'h'], labels: ['Written', 'Sounds'] },
    trans_eb: { clef: 'treble', notes: [vexNote('C', 5), vexNote('E', 4, -1)], durs: ['h', 'h'], labels: ['Written', 'Sounds'] },
    trans_f: { clef: 'treble', notes: [vexNote('C', 5), vexNote('F', 4)], durs: ['h', 'h'], labels: ['Written', 'Sounds'] },
    divisi: {
      clef: 'treble',
      notes: [[{ l: 'E', acc: 0, oct: 4 }, { l: 'C', acc: 0, oct: 5 }], [{ l: 'G', acc: 0, oct: 4 }, { l: 'D', acc: 0, oct: 5 }]],
      durs: ['h', 'h'],
      labels: ['div.', '']
    },
    unison: { clef: 'treble', notes: [vexNote('G', 4), vexNote('A', 4)], durs: ['h', 'h'], labels: ['unis.', ''] },
    tutti: { clef: 'treble', notes: [vexNote('G', 4), vexNote('B', 4)], durs: ['h', 'h'], labels: ['tutti', ''] },
    solo: { clef: 'treble', notes: [vexNote('G', 4), vexNote('A', 4)], durs: ['h', 'h'], labels: ['Solo', ''] },
    descant: {
      clef: 'treble',
      notes: [[{ l: 'G', acc: 0, oct: 4 }, { l: 'G', acc: 0, oct: 5 }], [{ l: 'A', acc: 0, oct: 4 }, { l: 'F', acc: 0, oct: 5 }]],
      durs: ['h', 'h'],
      labels: ['Descant', '']
    },
    voice_sop: { clef: 'treble', notes: [vexNote('E', 5)], durs: ['h'] },
    voice_mez: { clef: 'treble', notes: [vexNote('C', 5)], durs: ['h'] },
    voice_alt: { clef: 'treble', notes: [vexNote('G', 4)], durs: ['h'] },
    voice_ten: { clef: 'bass', notes: [vexNote('C', 4)], durs: ['h'] },
    voice_bar: { clef: 'bass', notes: [vexNote('G', 3)], durs: ['h'] },
    voice_bas: { clef: 'bass', notes: [vexNote('C', 3)], durs: ['h'] }
  };

  const SMUF_GLYPHS = {
    breath: { glyph: '\uE4CE', label: '' },
    caesura: { glyph: '\uE4D1', label: '' },
    note_w: { glyph: '\uE1D2', label: '' },
    note_h: { glyph: '\uE1D3', label: '' },
    note_q: { glyph: '\uE1D5', label: '' },
    note_dq: { glyph: '\uE1D5\uE1E7', label: '' },
    note_8: { glyph: '\uE1D7', label: '' },
    note_16: { glyph: '\uE1D9', label: '' },
    alto_clef: { glyph: '\uE05C', label: 'Alto Clef' },
    bass_clef: { glyph: '\uE062', label: 'Bass Clef' },
    tenor8: { glyph: '\uE052', label: 'Treble 8vb' }
  };

  const CONCEPT_BADGES = {
    acappella: { glyph: '\uE050', title: 'A cappella', sub: 'Choral term' },
    staggered: { glyph: '\uE4CE', title: 'Staggered breathing', sub: 'Choral technique' },
    round: { glyph: '\uE1D7', title: 'Round', sub: 'Musical form' },
    diction: { glyph: '', title: 'Diction', sub: 'Choral technique' },
    blend: { glyph: '', title: 'Blend', sub: 'Ensemble balance' },
    woodwind: { glyph: '', title: 'Woodwind Family', sub: 'Instrument family' },
    brass: { glyph: '', title: 'Brass Family', sub: 'Instrument family' },
    strings: { glyph: '', title: 'String Family', sub: 'Instrument family' },
    percussion: { glyph: '', title: 'Percussion Family', sub: 'Instrument family' }
  };

  function getVexNotation(mark) {
    if (NT_REG[mark]) return JSON.parse(JSON.stringify(NT_REG[mark]));
    if (typeof WS !== 'undefined' && WS.MARKS && WS.MARKS[mark] && typeof WS.markPicture === 'function') {
      return WS.markPicture(mark);
    }
    return EXTRA_VEX_NOTATIONS[mark] || null;
  }

  function renderMarkBox(mark, sizeCls = '') {
    const cls = sizeCls ? ` ${sizeCls}` : '';
    if (SMUF_GLYPHS[mark]) {
      const g = SMUF_GLYPHS[mark];
      return `<div class="vg-staff-box${cls}">
        <span class="vg-symglyph vg-sym-lg" aria-hidden="true">${g.glyph}</span>
        ${g.label ? `<span class="vg-sym-cap">${escHtml(g.label)}</span>` : ''}
      </div>`;
    }
    if (mark === 'satb') {
      return `<div class="vg-staff-box${cls}">
        <div class="vg-satb-grid" aria-hidden="true">
          <span class="vg-satb-item"><span class="vg-symglyph vg-sym-sm">\uE050</span><span>S</span></span>
          <span class="vg-satb-item"><span class="vg-symglyph vg-sym-sm">\uE050</span><span>A</span></span>
          <span class="vg-satb-item"><span class="vg-symglyph vg-sym-sm">\uE052</span><span>T</span></span>
          <span class="vg-satb-item"><span class="vg-symglyph vg-sym-sm">\uE062</span><span>B</span></span>
        </div>
      </div>`;
    }
    if (CONCEPT_BADGES[mark]) {
      const b = CONCEPT_BADGES[mark];
      return `<div class="vg-staff-box${cls}">
        <div class="vg-concept-card">
          ${b.glyph ? `<span class="vg-symglyph vg-sym-sm" aria-hidden="true">${b.glyph}</span>` : ''}
          <span class="vg-concept-title">${escHtml(b.title)}</span>
          ${b.sub ? `<span class="vg-concept-sub">${escHtml(b.sub)}</span>` : ''}
        </div>
      </div>`;
    }
    if (getVexNotation(mark)) {
      return `<div class="vg-vex-host${cls}" data-vg-vex="${escHtml(mark)}">${renderMarkSVG(mark)}</div>`;
    }
    return `<div class="vg-staff-box${cls}">${renderMarkSVG(mark)}</div>`;
  }

  function tightenVexSvg(el) {
    const svg = el.querySelector('svg');
    if (!svg) return;
    svg.style.width = '';
    svg.style.height = '';
    let b;
    try { b = svg.getBBox(); } catch { return; }
    if (!b || !b.width || !b.height) return;
    const padX = 8;
    const padY = 6;
    const w = Math.ceil(b.width + padX * 2);
    const h = Math.ceil(b.height + padY * 2);
    svg.setAttribute('viewBox', `${b.x - padX} ${b.y - padY} ${w} ${h}`);
    svg.setAttribute('width', w);
    svg.setAttribute('height', h);
  }

  function hydrateVexHosts(root) {
    if (!root || typeof WS === 'undefined' || typeof WS.draw !== 'function' || !window.Vex || !Vex.Flow) return;
    root.querySelectorAll('[data-vg-vex]').forEach(el => {
      const mark = el.dataset.vgVex;
      const nt = getVexNotation(mark);
      if (!nt) return;
      try {
        const drawn = WS.draw(el, nt);
        if (drawn) tightenVexSvg(el);
        else el.innerHTML = renderMarkSVG(mark);
      } catch {
        el.innerHTML = renderMarkSVG(mark);
      }
    });
  }

  /* ---------- Fallback Inline SVG Music Notation (used only if WS.draw is unavailable) ---------- */
  // 5 staff lines: y = 24, 33, 42, 51, 60 (F5, D5, B4, G4, E4; step = 4.5px)
  function staffLinesSvg(x1 = 12, x2 = 228, showTreble = true, belowLabel = '') {
    let lines = '';
    for (let i = 0; i < 5; i++) {
      const y = 24 + i * 9;
      lines += `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="#1d2330" stroke-width="1.2"/>`;
    }
    const clef = showTreble
      ? `<text x="${x1 + 4}" y="53" font-family="Georgia, Times, serif" font-size="38" fill="#1d2330">&#119070;</text>`
      : '';
    const sub = belowLabel
      ? `<text x="${x1 + 14}" y="68" font-family="Georgia, Times, serif" font-size="12" font-weight="700" text-anchor="middle" fill="#1d2330">${escHtml(belowLabel)}</text>`
      : '';
    return lines + clef + sub;
  }

  function quarterNote(x, y, stemDown = false, extra = '') {
    const sx = stemDown ? x - 5 : x + 5;
    const sy2 = stemDown ? y + 24 : y - 24;
    return `<g>
      <ellipse cx="${x}" cy="${y}" rx="5.5" ry="4" transform="rotate(-18 ${x} ${y})" fill="#1d2330"/>
      <line x1="${sx}" y1="${y}" x2="${sx}" y2="${sy2}" stroke="#1d2330" stroke-width="1.5"/>
      ${extra}
    </g>`;
  }

  function halfNote(x, y, stemDown = false) {
    const sx = stemDown ? x - 5.5 : x + 5.5;
    const sy2 = stemDown ? y + 24 : y - 24;
    return `<g>
      <ellipse cx="${x}" cy="${y}" rx="6" ry="4.2" transform="rotate(-18 ${x} ${y})" fill="#ffffff" stroke="#1d2330" stroke-width="1.8"/>
      <line x1="${sx}" y1="${y}" x2="${sx}" y2="${sy2}" stroke="#1d2330" stroke-width="1.5"/>
    </g>`;
  }

  function renderMarkSVG(mark) {
    let body = '';
    if (NT_REG[mark]) return '<svg viewBox="0 0 240 84" role="img" aria-hidden="true"><text x="120" y="46" text-anchor="middle" font-size="13" fill="#525d73">notation not loaded</text></svg>';
    const xs = [72, 112, 152, 192];
    const ys = [51, 46.5, 42, 51]; // G4, A4, B4, G4

    const dynWords = { pp: 'pp', p: 'p', mp: 'mp', mf: 'mf', f: 'f', ff: 'ff', sfz: 'sfz', fp: 'fp' };
    if (dynWords[mark]) {
      body = staffLinesSvg(12, 228, true) +
        xs.map((x, i) => quarterNote(x, ys[i], ys[i] <= 42)).join('') +
        `<line x1="226" y1="24" x2="226" y2="60" stroke="#1d2330" stroke-width="1.4"/>` +
        `<text x="72" y="77" font-family="Georgia, Times, serif" font-style="italic" font-weight="700" font-size="18" text-anchor="middle" fill="#1d2330">${dynWords[mark]}</text>`;
    } else if (mark === 'cresc') {
      body = staffLinesSvg(12, 228, true) +
        xs.map((x, i) => quarterNote(x, ys[i], ys[i] <= 42)).join('') +
        `<polyline points="196,68 74,73 196,78" fill="none" stroke="#1d2330" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>` +
        `<text x="64" y="77" font-family="Georgia, Times, serif" font-style="italic" font-weight="700" font-size="12" text-anchor="end" fill="#1d2330">cresc.</text>`;
    } else if (mark === 'decresc') {
      body = staffLinesSvg(12, 228, true) +
        xs.map((x, i) => quarterNote(x, ys[i], ys[i] <= 42)).join('') +
        `<polyline points="74,68 196,73 74,78" fill="none" stroke="#1d2330" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>` +
        `<text x="64" y="77" font-family="Georgia, Times, serif" font-style="italic" font-weight="700" font-size="12" text-anchor="end" fill="#1d2330">dim.</text>`;
    } else if (['largo', 'adagio', 'andante', 'moderato', 'allegro', 'presto'].includes(mark)) {
      const labels = {
        largo: ['Largo', '♩ = 50'], adagio: ['Adagio', '♩ = 66'], andante: ['Andante', '♩ = 84'],
        moderato: ['Moderato', '♩ = 104'], allegro: ['Allegro', '♩ = 132'], presto: ['Presto', '♩ = 172']
      };
      const [w, bpm] = labels[mark];
      body = staffLinesSvg(12, 228, true) +
        xs.map((x, i) => quarterNote(x, ys[i], ys[i] <= 42)).join('') +
        `<text x="54" y="15" font-family="Georgia, Times, serif" font-weight="700" font-size="15" fill="#1d2330">${w}</text>` +
        `<text x="224" y="15" font-family="-apple-system, sans-serif" font-weight="600" font-size="12" text-anchor="end" fill="#525d73">${bpm}</text>`;
    } else if (mark === 'rit' || mark === 'accel' || mark === 'atempo') {
      const label = mark === 'rit' ? 'rit.' : mark === 'accel' ? 'accel.' : 'a tempo';
      body = staffLinesSvg(12, 228, true) +
        xs.map((x, i) => quarterNote(x, ys[i], ys[i] <= 42)).join('') +
        `<text x="58" y="15" font-family="Georgia, Times, serif" font-style="italic" font-weight="700" font-size="15" fill="#1d2330">${label}</text>` +
        `<line x1="112" y1="12" x2="210" y2="12" stroke="#1d2330" stroke-width="1.3" stroke-dasharray="4 4"/>`;
    } else if (mark === 'staccato') {
      body = staffLinesSvg(12, 228, true) +
        xs.map((x, i) => {
          const y = ys[i], sd = y <= 42;
          const dotY = sd ? y + 10 : y - 10;
          return quarterNote(x, y, sd, `<circle cx="${x}" cy="${dotY}" r="2.3" fill="#1d2330"/>`);
        }).join('');
    } else if (mark === 'legato') {
      body = staffLinesSvg(12, 228, true) +
        xs.map((x, i) => quarterNote(x, ys[i], ys[i] <= 42)).join('') +
        `<path d="M 72 64 Q 132 78 192 64" fill="none" stroke="#1d2330" stroke-width="2" stroke-linecap="round"/>`;
    } else if (mark === 'accent') {
      body = staffLinesSvg(12, 228, true) +
        xs.map((x, i) => {
          const y = ys[i], sd = y <= 42;
          const ay = sd ? y + 14 : y - 13;
          return quarterNote(x, y, sd, `<polyline points="${x - 6},${ay - 4} ${x + 6},${ay} ${x - 6},${ay + 4}" fill="none" stroke="#1d2330" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`);
        }).join('');
    } else if (mark === 'tenuto') {
      body = staffLinesSvg(12, 228, true) +
        xs.map((x, i) => {
          const y = ys[i], sd = y <= 42;
          const ty = sd ? y + 11 : y - 11;
          return quarterNote(x, y, sd, `<line x1="${x - 6}" y1="${ty}" x2="${x + 6}" y2="${ty}" stroke="#1d2330" stroke-width="2" stroke-linecap="round"/>`);
        }).join('');
    } else if (mark === 'marcato') {
      body = staffLinesSvg(12, 228, true) +
        xs.map((x, i) => {
          const y = ys[i], sd = y <= 42;
          return quarterNote(x, y, sd, `<polyline points="${x - 5},16 ${x},8 ${x + 5},16" fill="none" stroke="#1d2330" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>`);
        }).join('');
    } else if (mark === 'fermata') {
      body = staffLinesSvg(12, 228, true) +
        xs.map((x, i) => quarterNote(x, ys[i], ys[i] <= 42)).join('') +
        `<path d="M 180 18 A 12 10 0 0 1 204 18" fill="none" stroke="#1d2330" stroke-width="2" stroke-linecap="round"/>` +
        `<circle cx="192" cy="17" r="2.2" fill="#1d2330"/>`;
    } else if (mark === 'repeat') {
      body = staffLinesSvg(12, 228, true) +
        quarterNote(102, 51, false) + quarterNote(146, 46.5, false) +
        `<line x1="60" y1="24" x2="60" y2="60" stroke="#1d2330" stroke-width="4"/>` +
        `<line x1="66" y1="24" x2="66" y2="60" stroke="#1d2330" stroke-width="1.3"/>` +
        `<circle cx="72" cy="37.5" r="2.2" fill="#1d2330"/><circle cx="72" cy="46.5" r="2.2" fill="#1d2330"/>` +
        `<circle cx="206" cy="37.5" r="2.2" fill="#1d2330"/><circle cx="206" cy="46.5" r="2.2" fill="#1d2330"/>` +
        `<line x1="212" y1="24" x2="212" y2="60" stroke="#1d2330" stroke-width="1.3"/>` +
        `<line x1="218" y1="24" x2="218" y2="60" stroke="#1d2330" stroke-width="4"/>`;
    } else if (mark === 'dc' || mark === 'ds' || mark === 'fine') {
      const txt = mark === 'dc' ? 'D.C.' : mark === 'ds' ? 'D.S.' : 'Fine';
      body = staffLinesSvg(12, 228, true) +
        quarterNote(80, 51, false) + quarterNote(122, 46.5, false) + quarterNote(164, 51, false) +
        `<line x1="214" y1="24" x2="214" y2="60" stroke="#1d2330" stroke-width="1.3"/>` +
        `<line x1="220" y1="24" x2="220" y2="60" stroke="#1d2330" stroke-width="4"/>` +
        `<text x="218" y="16" font-family="Georgia, Times, serif" font-weight="700" font-size="15" text-anchor="end" fill="#1d2330">${txt}</text>` +
        (mark === 'ds' ? `<text x="64" y="17" font-family="Georgia, Times, serif" font-size="16" fill="#1d2330">&#119051;</text>` : '');
    } else if (mark === 'coda') {
      body = staffLinesSvg(12, 228, true) +
        quarterNote(105, 51, false) + quarterNote(165, 42, true) +
        `<g transform="translate(74, 13)">
          <circle cx="0" cy="0" r="7" fill="none" stroke="#1d2330" stroke-width="1.7"/>
          <line x1="-10" y1="0" x2="10" y2="0" stroke="#1d2330" stroke-width="1.5"/>
          <line x1="0" y1="-10" x2="0" y2="10" stroke="#1d2330" stroke-width="1.5"/>
        </g>` +
        `<text x="88" y="17" font-family="-apple-system, sans-serif" font-weight="700" font-size="12" fill="#1d2330">Coda</text>`;
    } else if (mark === 'endings') {
      body = staffLinesSvg(12, 228, true) +
        `<line x1="126" y1="24" x2="126" y2="60" stroke="#1d2330" stroke-width="1.3"/>` +
        `<line x1="176" y1="24" x2="176" y2="60" stroke="#1d2330" stroke-width="4"/>` +
        `<circle cx="170" cy="37.5" r="2" fill="#1d2330"/><circle cx="170" cy="46.5" r="2" fill="#1d2330"/>` +
        `<line x1="222" y1="24" x2="222" y2="60" stroke="#1d2330" stroke-width="4"/>` +
        quarterNote(86, 51, false) + halfNote(150, 46.5, false) + halfNote(198, 37.5, true) +
        `<polyline points="128,18 128,9 175,9 175,18" fill="none" stroke="#1d2330" stroke-width="1.5"/>` +
        `<text x="134" y="19" font-family="-apple-system, sans-serif" font-weight="700" font-size="12" fill="#1d2330">1.</text>` +
        `<polyline points="180,18 180,9 224,9" fill="none" stroke="#1d2330" stroke-width="1.5"/>` +
        `<text x="186" y="19" font-family="-apple-system, sans-serif" font-weight="700" font-size="12" fill="#1d2330">2.</text>`;
    } else if (mark === 'tie') {
      body = staffLinesSvg(12, 228, true) +
        halfNote(96, 51, false) + halfNote(168, 51, false) +
        `<path d="M 98 61 Q 132 74 166 61" fill="none" stroke="#1d2330" stroke-width="2" stroke-linecap="round"/>`;
    } else if (mark === 'breath') {
      body = staffLinesSvg(12, 228, true) +
        quarterNote(82, 51, false) + quarterNote(116, 46.5, false) +
        quarterNote(162, 42, true) + quarterNote(196, 51, false) +
        `<text x="139" y="21" font-family="Georgia, Times, serif" font-weight="700" font-size="24" text-anchor="middle" fill="#1d2330">,</text>`;
    } else if (mark === 'caesura') {
      body = staffLinesSvg(12, 228, true) +
        quarterNote(82, 51, false) + quarterNote(112, 46.5, false) +
        quarterNote(170, 42, true) + quarterNote(200, 51, false) +
        `<line x1="136" y1="32" x2="144" y2="12" stroke="#1d2330" stroke-width="2.2" stroke-linecap="round"/>` +
        `<line x1="144" y1="32" x2="152" y2="12" stroke="#1d2330" stroke-width="2.2" stroke-linecap="round"/>`;
    } else if (mark === 'tenor8') {
      body = staffLinesSvg(12, 228, true, '8') +
        quarterNote(112, 37.5, true) +
        `<text x="134" y="42" font-family="-apple-system, sans-serif" font-weight="700" font-size="12" fill="#525d73">sounds 8vb</text>`;
    } else if (mark === 'divisi' || mark === 'unison' || mark === 'tutti' || mark === 'solo' || mark === 'descant' || mark === 'acappella' || mark === 'staggered' || mark === 'round' || mark === 'diction' || mark === 'blend') {
      if (mark === 'divisi') {
        body = staffLinesSvg(12, 228, true) +
          halfNote(102, 37.5, true) + halfNote(102, 55.5, false) +
          `<text x="132" y="16" font-family="Georgia, Times, serif" font-style="italic" font-weight="700" font-size="14" fill="#1d2330">div.</text>` +
          halfNote(176, 33, true) + halfNote(176, 51, false);
      } else {
        const badge = {
          unison: 'unis. — same pitch', tutti: 'tutti — all voices', solo: 'Solo — 1 singer',
          descant: 'Descant — high melody', acappella: 'A cappella — voices only',
          staggered: 'Staggered breathing', round: 'Round (canon)', diction: 'Clear diction', blend: 'Section blend'
        }[mark] || mark;
        body = staffLinesSvg(12, 228, true) +
          xs.map((x, i) => quarterNote(x, ys[i], ys[i] <= 42)).join('') +
          (mark === 'descant' ? quarterNote(112, 24, true) + quarterNote(152, 28.5, true) : '') +
          `<text x="138" y="16" font-family="Georgia, Times, serif" font-weight="700" font-size="12.5" text-anchor="middle" fill="#1d2330">${escHtml(badge)}</text>`;
      }
    } else if (mark === 'satb') {
      body = `<line x1="28" y1="14" x2="28" y2="72" stroke="#1d2330" stroke-width="2.5"/>` +
        `<text x="40" y="25" font-family="-apple-system, sans-serif" font-weight="700" font-size="12" fill="#1d2330">S  Soprano (Treble)</text>` +
        `<text x="40" y="40" font-family="-apple-system, sans-serif" font-weight="700" font-size="12" fill="#1d2330">A  Alto (Treble)</text>` +
        `<text x="40" y="55" font-family="-apple-system, sans-serif" font-weight="700" font-size="12" fill="#1d2330">T  Tenor (Treble 8vb)</text>` +
        `<text x="40" y="70" font-family="-apple-system, sans-serif" font-weight="700" font-size="12" fill="#1d2330">B  Bass (Bass Clef)</text>`;
    } else if (mark === 'trans_bb' || mark === 'trans_eb' || mark === 'trans_f') {
      // Accurate downward transposition: Written C5 (y=37.5) -> Sounds Bb4 (y=42) / Eb4 (y=60) / F4 (y=55.5)
      const cfg = {
        trans_bb: { y: 42, flat: true, label: 'Sounds B♭4 (−M2)', inst: 'B♭ Clarinet / Trumpet' },
        trans_eb: { y: 60, flat: true, label: 'Sounds E♭4 (−M6)', inst: 'E♭ Alto / Bari Sax' },
        trans_f: { y: 55.5, flat: false, label: 'Sounds F4 (−P5)', inst: 'F Horn' }
      }[mark];
      body = staffLinesSvg(12, 228, true) +
        `<text x="86" y="15" font-family="-apple-system, sans-serif" font-weight="700" font-size="12" text-anchor="middle" fill="#1d2330">Written C5</text>` +
        halfNote(86, 37.5, true) +
        `<line x1="106" y1="39" x2="146" y2="${cfg.y}" stroke="#3b6cf6" stroke-width="2" stroke-dasharray="3 2"/>` +
        `<polygon points="150,${cfg.y} 141,${cfg.y - 4} 143,${cfg.y + 4}" fill="#3b6cf6"/>` +
        (cfg.flat ? `<text x="155" y="${cfg.y + 5}" font-family="Georgia, Times, serif" font-size="18" font-weight="700" fill="#1d2330">♭</text>` : '') +
        halfNote(172, cfg.y, cfg.y <= 42) +
        `<text x="172" y="77" font-family="-apple-system, sans-serif" font-weight="700" font-size="12" text-anchor="middle" fill="#1f6fd1">${cfg.label}</text>`;
    } else if (mark === 'alto_clef') {
      body = staffLinesSvg(12, 228, false) +
        `<text x="26" y="55" font-family="Georgia, Times, serif" font-size="36" fill="#1d2330">&#119073;</text>` +
        `<text x="138" y="46" font-family="-apple-system, sans-serif" font-weight="700" font-size="13" text-anchor="middle" fill="#1d2330">Alto Clef (C4 on line 3)</text>`;
    } else if (mark === 'bass_clef') {
      body = staffLinesSvg(12, 228, false) +
        `<text x="24" y="54" font-family="Georgia, Times, serif" font-size="36" fill="#1d2330">&#119074;</text>` +
        `<text x="138" y="46" font-family="-apple-system, sans-serif" font-weight="700" font-size="13" text-anchor="middle" fill="#1d2330">Bass Clef (F3 on line 4)</text>`;
    } else if (['woodwind', 'brass', 'strings', 'percussion'].includes(mark)) {
      const fams = {
        woodwind: ['Woodwind', 'Flute · Oboe · Clarinet · Sax · Bassoon'],
        brass: ['Brass', 'Trumpet · Horn · Trombone · Euphonium · Tuba'],
        strings: ['Strings', 'Violin · Viola · Cello · Double Bass'],
        percussion: ['Percussion', 'Snare · Timpani · Xylophone · Bells']
      }[mark];
      body = `<rect x="14" y="14" width="212" height="56" rx="10" fill="#f5f7fb" stroke="#d5dbe6"/>` +
        `<text x="120" y="36" font-family="-apple-system, sans-serif" font-weight="800" font-size="16" text-anchor="middle" fill="#1d2330">${fams[0]}</text>` +
        `<text x="120" y="56" font-family="-apple-system, sans-serif" font-weight="600" font-size="12" text-anchor="middle" fill="#525d73">${fams[1]}</text>`;
    } else if (['note_16', 'note_8', 'note_q', 'note_dq', 'note_h', 'note_w'].includes(mark)) {
      let noteSvg = '';
      if (mark === 'note_w') {
        noteSvg = `<ellipse cx="120" cy="46.5" rx="7.5" ry="4.8" fill="#ffffff" stroke="#1d2330" stroke-width="2.1"/>`;
      } else if (mark === 'note_h') {
        noteSvg = halfNote(120, 46.5, false);
      } else if (mark === 'note_q') {
        noteSvg = quarterNote(120, 46.5, false);
      } else if (mark === 'note_dq') {
        noteSvg = quarterNote(116, 46.5, false, `<circle cx="129" cy="46.5" r="2.6" fill="#1d2330"/>`);
      } else if (mark === 'note_8') {
        noteSvg = quarterNote(120, 46.5, false, `<path d="M 125 22.5 Q 135 28 131 38" fill="none" stroke="#1d2330" stroke-width="2" stroke-linecap="round"/>`);
      } else {
        noteSvg = quarterNote(120, 46.5, false,
          `<path d="M 125 22.5 Q 135 28 131 37" fill="none" stroke="#1d2330" stroke-width="2" stroke-linecap="round"/>` +
          `<path d="M 125 29 Q 135 34.5 131 43.5" fill="none" stroke="#1d2330" stroke-width="2" stroke-linecap="round"/>`);
      }
      body = staffLinesSvg(12, 228, true) + noteSvg;
    } else if (['voice_sop', 'voice_mez', 'voice_alt', 'voice_ten', 'voice_bar', 'voice_bas'].includes(mark)) {
      const vmap = {
        voice_sop: { clef: 'treble', y: 28.5, lbl: 'Soprano (High)' },
        voice_mez: { clef: 'treble', y: 37.5, lbl: 'Mezzo-soprano' },
        voice_alt: { clef: 'treble', y: 51, lbl: 'Alto' },
        voice_ten: { clef: 'tenor8', y: 37.5, lbl: 'Tenor (8vb)' },
        voice_bar: { clef: 'bass', y: 42, lbl: 'Baritone' },
        voice_bas: { clef: 'bass', y: 55.5, lbl: 'Bass (Low)' }
      }[mark];
      const clefSvg = vmap.clef === 'bass'
        ? staffLinesSvg(12, 228, false) + `<text x="18" y="54" font-family="Georgia, Times, serif" font-size="35" fill="#1d2330">&#119074;</text>`
        : staffLinesSvg(12, 228, true, vmap.clef === 'tenor8' ? '8' : '');
      body = clefSvg + halfNote(102, vmap.y, vmap.y <= 42) +
        `<text x="170" y="46" font-family="-apple-system, sans-serif" font-weight="700" font-size="12.5" text-anchor="middle" fill="#1d2330">${vmap.lbl}</text>`;
    } else {
      body = staffLinesSvg(12, 228, true) + xs.map((x, i) => quarterNote(x, ys[i], ys[i] <= 42)).join('');
    }
    return `<svg viewBox="0 0 240 84" role="img" aria-hidden="true">${body}</svg>`;
  }

  /* ---------- Concert Hall: practice points (♪) + Stage Shop. Persisted in localStorage['rehearsal-concert-hall-v1'] = {points, owned, placed}.
     Other screens (band scale grading) add to the same key, so every read goes back to localStorage first. ---------- */
  const HALL_ITEMS = [
    { id: 'curtains', name: 'Velvet Curtains', sub: 'Red curtains frame the stage', cost: 20, midi: 60, svg:
      '<rect x="0" y="0" width="96" height="262" fill="#9b1c31"/><rect x="544" y="0" width="96" height="262" fill="#9b1c31"/>' +
      '<path d="M22 0V262M44 0V262M66 0V262M574 0V262M596 0V262M618 0V262" stroke="#74111f" stroke-width="3" fill="none"/>' +
      '<path d="M0 0H640V30Q560 52 480 30Q400 52 320 30Q240 52 160 30Q80 52 0 30Z" fill="#b3263d"/><path d="M0 30Q80 52 160 30Q240 52 320 30Q400 52 480 30Q560 52 640 30" stroke="#f4c542" stroke-width="3" fill="none"/>' },
    { id: 'spots', name: 'Spotlights', sub: 'Warm light on the performers', cost: 25, midi: 64, svg:
      '<polygon points="200,22 110,262 290,262" fill="#fff3c4" opacity="0.25"/><polygon points="440,22 350,262 530,262" fill="#fff3c4" opacity="0.25"/>' +
      '<rect x="186" y="8" width="28" height="16" rx="4" fill="#2b2f3a"/><rect x="426" y="8" width="28" height="16" rx="4" fill="#2b2f3a"/><circle cx="200" cy="24" r="5" fill="#fff3c4"/><circle cx="440" cy="24" r="5" fill="#fff3c4"/>' },
    { id: 'banner', name: 'Concert Banner', sub: 'Gold banner above the stage', cost: 15, midi: 67, svg:
      '<path d="M260 0V44M380 0V44" stroke="#8b6a1a" stroke-width="2"/><rect x="236" y="44" width="168" height="44" rx="5" fill="#f4c542" stroke="#b8891a" stroke-width="2"/>' +
      '<text x="320" y="73" text-anchor="middle" font-size="22" font-weight="800" fill="#5b3b00">♪ CONCERT ♪</text>' },
    { id: 'risers', name: 'Choir Risers', sub: 'Three tiers of singers', cost: 35, midi: 55, svg:
      '<rect x="190" y="200" width="260" height="20" fill="#8a6a45"/><rect x="170" y="220" width="300" height="20" fill="#9c7a52"/><rect x="150" y="240" width="340" height="20" fill="#ae8b5f"/>' +
      '<g fill="#3b4a66"><circle cx="225" cy="186" r="9"/><circle cx="275" cy="186" r="9"/><circle cx="325" cy="186" r="9"/><circle cx="375" cy="186" r="9"/><circle cx="425" cy="186" r="9"/>' +
      '<circle cx="200" cy="206" r="9"/><circle cx="250" cy="206" r="9"/><circle cx="300" cy="206" r="9"/><circle cx="350" cy="206" r="9"/><circle cx="400" cy="206" r="9"/><circle cx="450" cy="206" r="9"/></g>' +
      '<g fill="#4d6a9c"><rect x="216" y="196" width="18" height="4" rx="2"/><rect x="316" y="196" width="18" height="4" rx="2"/><rect x="416" y="196" width="18" height="4" rx="2"/></g>' },
    { id: 'timpani', name: 'Timpani', sub: 'Two copper kettle drums', cost: 30, midi: 48, svg:
      '<path d="M488 232H548Q548 270 518 270Q488 270 488 232Z" fill="#c77b3b" stroke="#8a4f1f" stroke-width="2"/><ellipse cx="518" cy="232" rx="30" ry="7" fill="#f2e6cf" stroke="#8a4f1f" stroke-width="2"/>' +
      '<path d="M540 240H590Q590 276 565 276Q540 276 540 240Z" fill="#d68a47" stroke="#8a4f1f" stroke-width="2"/><ellipse cx="565" cy="240" rx="25" ry="6" fill="#f2e6cf" stroke="#8a4f1f" stroke-width="2"/>' },
    { id: 'piano', name: 'Grand Piano', sub: 'A shiny black grand piano', cost: 40, midi: 72, svg:
      '<path d="M96 236H262Q272 236 272 248V268H96Z" fill="#1d2330"/><path d="M96 236Q96 214 140 212L246 224Q262 226 262 236Z" fill="#2b3347"/>' +
      '<rect x="96" y="264" width="176" height="7" fill="#f7f7f2"/><path d="M112 264V271M128 264V271M144 264V271M160 264V271M176 264V271M192 264V271M208 264V271M224 264V271M240 264V271" stroke="#1d2330" stroke-width="1.5"/>' +
      '<rect x="108" y="271" width="6" height="22" fill="#1d2330"/><rect x="254" y="271" width="6" height="22" fill="#1d2330"/>' },
    { id: 'brass', name: 'Brass Section', sub: 'Trumpets ready to play', cost: 45, midi: 69, svg:
      '<g stroke="#a8791d" stroke-width="2" fill="#f4c542"><path d="M286 232H330L346 222V246L330 236H286Z"/><path d="M286 252H330L346 242V266L330 256H286Z"/><path d="M300 212H344L360 202V226L344 216H300Z"/></g>' +
      '<g fill="#a8791d"><circle cx="296" cy="234" r="3"/><circle cx="296" cy="254" r="3"/><circle cx="310" cy="214" r="3"/></g>' },
    { id: 'strings', name: 'String Section', sub: 'Violins and cellos', cost: 45, midi: 62, svg:
      '<g fill="#a0522d" stroke="#5a2d14" stroke-width="2"><ellipse cx="178" cy="276" rx="13" ry="18"/><ellipse cx="214" cy="276" rx="13" ry="18"/><ellipse cx="430" cy="276" rx="13" ry="18"/><ellipse cx="466" cy="276" rx="13" ry="18"/></g>' +
      '<path d="M178 258V226M214 258V226M430 258V226M466 258V226" stroke="#3b2412" stroke-width="4"/><path d="M160 262L196 290M196 262L160 290" stroke="#d9c08a" stroke-width="1" opacity="0"/>' },
    { id: 'chairs', name: 'Chairs', sub: 'Seats for the ensemble', cost: 15, midi: 57, svg:
      '<g fill="#5b4636"><rect x="150" y="270" width="20" height="6"/><rect x="150" y="252" width="4" height="24"/><rect x="186" y="270" width="20" height="6"/><rect x="186" y="252" width="4" height="24"/><rect x="222" y="270" width="20" height="6"/><rect x="222" y="252" width="4" height="24"/>' +
      '<rect x="398" y="270" width="20" height="6"/><rect x="398" y="252" width="4" height="24"/><rect x="434" y="270" width="20" height="6"/><rect x="434" y="252" width="4" height="24"/><rect x="470" y="270" width="20" height="6"/><rect x="470" y="252" width="4" height="24"/></g>' },
    { id: 'stands', name: 'Music Stands', sub: 'Stands with sheet music', cost: 15, midi: 65, svg:
      '<g stroke="#2b2f3a" stroke-width="3" fill="none"><path d="M248 232V296M236 296H260"/><path d="M372 232V296M360 296H384"/></g><g fill="#f7f7f2" stroke="#2b2f3a" stroke-width="1.5"><rect x="236" y="214" width="26" height="20" rx="2"/><rect x="360" y="214" width="26" height="20" rx="2"/></g>' +
      '<path d="M241 221H257M241 226H257M365 221H381M365 226H381" stroke="#8a93a6" stroke-width="1.5"/>' },
    { id: 'podium', name: 'Conductor Podium', sub: 'Podium with a conductor', cost: 15, midi: 71, svg:
      '<rect x="296" y="296" width="48" height="26" rx="3" fill="#6d4c2f"/><rect x="290" y="290" width="60" height="8" rx="2" fill="#855d39"/>' +
      '<circle cx="320" cy="250" r="9" fill="#f1c9a0"/><rect x="310" y="259" width="20" height="30" rx="4" fill="#1d2330"/><path d="M330 266L352 246" stroke="#1d2330" stroke-width="4" stroke-linecap="round"/><path d="M352 246L364 232" stroke="#f7f7f2" stroke-width="2" stroke-linecap="round"/>' },
    { id: 'flowers', name: 'Flower Bouquets', sub: 'Flowers at the stage front', cost: 10, midi: 74, svg:
      '<path d="M30 340L38 316H62L70 340Z" fill="#3b6cf6"/><path d="M570 340L578 316H602L610 340Z" fill="#3b6cf6"/>' +
      '<g fill="#ff6f91"><circle cx="42" cy="306" r="8"/><circle cx="58" cy="302" r="8"/><circle cx="50" cy="294" r="8"/><circle cx="582" cy="306" r="8"/><circle cx="598" cy="302" r="8"/><circle cx="590" cy="294" r="8"/></g>' +
      '<g fill="#ffd166"><circle cx="50" cy="303" r="4"/><circle cx="590" cy="303" r="4"/></g>' },
    { id: 'trophy', name: 'Golden Trophy', sub: 'You earned it!', cost: 60, midi: 79, svg:
      '<rect x="524" y="318" width="36" height="12" rx="2" fill="#6d4c2f"/><rect x="536" y="306" width="12" height="14" fill="#d9a521"/><path d="M522 276H562Q562 304 542 304Q522 304 522 276Z" fill="#f4c542" stroke="#a8791d" stroke-width="2"/>' +
      '<path d="M522 282Q506 282 510 294Q514 302 526 298M562 282Q578 282 574 294Q570 302 558 298" stroke="#a8791d" stroke-width="3" fill="none"/><text x="542" y="297" text-anchor="middle" font-size="16" font-weight="800" fill="#8a5f10">♪</text>' },
    { id: 'audience', name: 'Audience', sub: 'A full house', cost: 30, midi: 76, svg:
      '<rect x="0" y="338" width="640" height="22" fill="#15171c" opacity="0.88"/><g fill="#2b2f3a"><circle cx="60" cy="340" r="13"/><circle cx="150" cy="344" r="13"/><circle cx="240" cy="340" r="13"/><circle cx="330" cy="344" r="13"/><circle cx="420" cy="340" r="13"/><circle cx="510" cy="344" r="13"/><circle cx="600" cy="340" r="13"/></g>' }
  ];

  /* Singers & players: each one bought joins the stage and adds its own part to one shared 4-bar song
     (C – Am – F – G at 120 BPM). Parts are [beat, midi, beats] per bar; the more performers, the fuller it sounds. */
  const HALL_BEAT = 0.5;
  const HALL_BARS = 4;
  const PERFORMERS = [
    { id: 'p_soprano', name: 'Soprano', sub: 'Sings the melody', cost: 25, kind: 'singer', x: 214, robe: '#c2185b', skin: '#f1c9a0', voice: 'sine', gain: 0.2,
      bars: [[[0, 67, 1], [1, 72, 1], [2, 76, 1], [3, 74, 1]], [[0, 72, 2], [2, 69, 1], [3, 71, 1]], [[0, 69, 1], [1, 72, 1], [2, 77, 1], [3, 76, 1]], [[0, 74, 2], [2, 71, 1], [3, 67, 1]]] },
    { id: 'p_alto', name: 'Alto', sub: 'Sings the harmony', cost: 25, kind: 'singer', x: 262, robe: '#7b1fa2', skin: '#8d5524', voice: 'sine', gain: 0.15,
      bars: [[[0, 64, 2], [2, 67, 2]], [[0, 64, 2], [2, 60, 2]], [[0, 65, 2], [2, 69, 2]], [[0, 67, 2], [2, 62, 2]]] },
    { id: 'p_bass', name: 'Bass Singer', sub: 'Sings the low notes', cost: 25, kind: 'singer', x: 310, robe: '#1565c0', skin: '#c68642', voice: 'sine', gain: 0.24,
      bars: [[[0, 48, 4]], [[0, 45, 4]], [[0, 41, 4]], [[0, 43, 4]]] },
    { id: 'p_flute', name: 'Flute Player', sub: 'Sparkly high notes', cost: 30, kind: 'flute', x: 380, robe: '#00897b', skin: '#e0ac69', inst: 'flute', gain: 0.32,
      bars: [[[2, 84, 0.5], [2.5, 88, 0.5], [3, 91, 0.5], [3.5, 88, 0.5]], [[2, 81, 0.5], [2.5, 84, 0.5], [3, 88, 0.5], [3.5, 84, 0.5]], [[2, 81, 0.5], [2.5, 84, 0.5], [3, 89, 0.5], [3.5, 84, 0.5]], [[2, 83, 0.5], [2.5, 86, 0.5], [3, 91, 0.5], [3.5, 86, 0.5]]] },
    { id: 'p_trumpet', name: 'Trumpet Player', sub: 'Bright fanfare', cost: 35, kind: 'trumpet', x: 432, robe: '#ef6c00', skin: '#f1c9a0', inst: 'trumpet', gain: 0.34,
      bars: [[[0, 72, 0.5], [0.5, 72, 0.5], [1, 76, 1]], [[0, 69, 0.5], [0.5, 69, 0.5], [1, 72, 1]], [[0, 72, 0.5], [0.5, 72, 0.5], [1, 77, 1]], [[0, 71, 0.5], [0.5, 71, 0.5], [1, 74, 1]]] },
    { id: 'p_tuba', name: 'Tuba Player', sub: 'Oom-pah bass line', cost: 35, kind: 'tuba', x: 486, robe: '#5d4037', skin: '#8d5524', inst: 'tuba', gain: 0.42,
      bars: [[[0, 36, 1], [2, 43, 1]], [[0, 33, 1], [2, 40, 1]], [[0, 29, 1], [2, 36, 1]], [[0, 31, 1], [2, 38, 1]]] },
    { id: 'p_piano', name: 'Pianist', sub: 'Plays the chords', cost: 40, kind: 'piano', x: 128, robe: '#37474f', skin: '#c68642', voice: 'triangle', gain: 0.1,
      bars: [[0, 2].map(b => [60, 64, 67].map(m => [b, m, 1.5])).flat(), [0, 2].map(b => [57, 60, 64].map(m => [b, m, 1.5])).flat(),
        [0, 2].map(b => [57, 60, 65].map(m => [b, m, 1.5])).flat(), [0, 2].map(b => [55, 59, 62].map(m => [b, m, 1.5])).flat()] },
    { id: 'p_drums', name: 'Drummer', sub: 'Keeps the beat', cost: 40, kind: 'drums', x: 566, robe: '#c62828', skin: '#e0ac69', drums: true, bars: [] }
  ];

  // Original cartoon performers: round head, robe, and what they sing or play with.
  function performerSvg(p) {
    const x = p.x;
    const face = `<circle cx="${x}" cy="268" r="12" fill="${p.skin}"/><circle cx="${x - 4}" cy="266" r="1.6" fill="#1d2330"/><circle cx="${x + 4}" cy="266" r="1.6" fill="#1d2330"/>`;
    const mouth = p.kind === 'singer' ? `<ellipse cx="${x}" cy="273" rx="2.6" ry="3.2" fill="#7a1f2b"/>` : `<path d="M${x - 3} 272Q${x} 275 ${x + 3} 272" stroke="#7a1f2b" stroke-width="1.5" fill="none"/>`;
    const body = `<path d="M${x - 14} 318L${x - 11} 286Q${x} 280 ${x + 11} 286L${x + 14} 318Z" fill="${p.robe}"/>`;
    const extras = {
      singer: `<rect x="${x - 9}" y="292" width="18" height="12" rx="2" fill="#1d2330"/><path d="M${x} 292V304" stroke="#f4c542" stroke-width="1"/>`,
      flute: `<path d="M${x - 4} 274L${x + 26} 280" stroke="#cfd8dc" stroke-width="3" stroke-linecap="round"/>`,
      trumpet: `<path d="M${x + 4} 276H${x + 22}L${x + 30} 270V284L${x + 22} 278" fill="#f4c542" stroke="#a8791d" stroke-width="1.5"/>`,
      tuba: `<circle cx="${x + 10}" cy="300" r="12" fill="#f4c542" stroke="#a8791d" stroke-width="2"/><ellipse cx="${x + 14}" cy="280" rx="9" ry="4" fill="#f4c542" stroke="#a8791d" stroke-width="2"/>`,
      piano: `<rect x="${x + 10}" y="292" width="34" height="22" rx="2" fill="#1d2330"/><rect x="${x + 12}" y="292" width="30" height="5" fill="#f7f7f2"/>`,
      drums: `<ellipse cx="${x - 22}" cy="306" rx="12" ry="5" fill="#f2e6cf" stroke="#5a2d14" stroke-width="1.5"/><path d="M${x - 34} 306V318H${x - 10}V306" fill="#c62828"/><ellipse cx="${x + 22}" cy="298" rx="11" ry="3" fill="#f4c542"/><path d="M${x - 8} 290L${x - 20} 300M${x + 8} 290L${x + 20} 296" stroke="#5a2d14" stroke-width="2" stroke-linecap="round"/>`
    };
    // The piano sits behind the pianist; everything else is held in front.
    const behind = p.kind === 'piano' ? extras.piano : '';
    const front = p.kind === 'piano' ? '' : (extras[p.kind] || '');
    return `<g class="vg-perf" style="animation-delay:${(x % 7) * -0.07}s">${behind}${body}${face}${mouth}${front}</g>`;
  }

  // One performer's sound for one eighth-note step of the song (step 0–31).
  function performerStep(p, step) {
    const bar = Math.floor(step / 8), beat = (step % 8) / 2;
    if (p.drums) {
      if (beat % 2 === 0) playTone(40, 0, 0.16, 0.45, 'sine');
      if (beat % 2 === 1) playTone(62, 0, 0.07, 0.12, 'square');
      playTone(96, 0, 0.03, 0.035, 'square');
      return;
    }
    for (const [b, midi, len] of p.bars[bar] || []) {
      if (b !== beat) continue;
      const dur = len * HALL_BEAT * 0.95;
      if (p.inst && window.BAND_AUDIO && typeof window.BAND_AUDIO.playNote === 'function') {
        try { window.BAND_AUDIO.playNote(midi, { dur, inst: p.inst, gain: p.gain }); continue; } catch { }
      }
      playTone(midi, 0, dur, p.gain, p.voice || 'triangle');
    }
  }

  function hallStopSong(st) {
    while (st.hall.timers.length) clearTimeout(st.hall.timers.pop());
    st.hall.playing = '';
  }

  // Plays the song with the performers on stage (or just one, for "Hear"), on an eighth-note clock.
  function hallPlaySong(st, onlyId) {
    hallStopSong(st);
    stopAudioAll();
    const placed = hallRead().placed;
    const band = PERFORMERS.filter(p => (onlyId ? p.id === onlyId : placed.includes(p.id)));
    if (!band.length) return;
    st.hall.playing = onlyId || 'all';
    const steps = HALL_BARS * 8;
    for (let i = 0; i <= steps; i++) {
      st.hall.timers.push(setTimeout(() => {
        if (!st.host.isConnected) { hallStopSong(st); return; }
        if (i === steps) { st.hall.playing = ''; st.hall.timers = []; if (st.activeTab === 'hall') render(st); return; }
        band.forEach(p => performerStep(p, i));
      }, i * HALL_BEAT * 500));
    }
  }

  function hallNormalize(raw) {
    const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const uniq = a => (Array.isArray(a) ? a : []).filter((x, i, arr) => typeof x === 'string' && arr.indexOf(x) === i);
    const owned = uniq(o.owned);
    return Object.assign({}, o, { points: Math.max(0, Math.floor(Number(o.points) || 0)), owned, placed: uniq(o.placed).filter(id => owned.includes(id)) });
  }
  function hallRead() {
    let raw = null;
    try { raw = JSON.parse(localStorage.getItem(HALL_KEY)); } catch { }
    return hallNormalize(raw);
  }
  function hallWrite(h) {
    try { localStorage.setItem(HALL_KEY, JSON.stringify(h)); } catch { }
  }
  function hallBadgeHtml(st) {
    return `♪ ${hallRead().points}${st && st.gain ? `<span class="vg-gain"> +${st.gain}</span>` : ''}`;
  }
  function hallRefreshBadge(st) {
    const el = st.host.querySelector('[data-vg-points]');
    if (el) el.innerHTML = hallBadgeHtml(st);
  }
  function hallEarn(st, n) {
    const add = Math.floor(n);
    if (!(add > 0)) return;
    const h = hallRead();
    h.points += add;
    hallWrite(h);
    st.gain = add;
    if (st.gainTimer != null) clearTimeout(st.gainTimer);
    st.gainTimer = setTimeout(() => { st.gain = 0; st.gainTimer = null; if (st.host.isConnected) hallRefreshBadge(st); }, 2200);
    hallRefreshBadge(st);
  }
  const hallItem = id => HALL_ITEMS.find(i => i.id === id) || PERFORMERS.find(p => p.id === id);
  function hallBuy(id) {
    const it = hallItem(id), h = hallRead();
    if (!it || h.owned.includes(id) || h.points < it.cost) return false;
    h.points -= it.cost;
    h.owned.push(id);
    h.placed.push(id);
    hallWrite(h);
    return true;
  }
  function hallToggle(id) {
    const h = hallRead();
    if (!h.owned.includes(id)) return false;
    const i = h.placed.indexOf(id);
    if (i >= 0) h.placed.splice(i, 1); else h.placed.push(id);
    hallWrite(h);
    return true;
  }

  /* ---------- Instance State & Cleanup ---------- */
  function createState(host, opts) {
    const catalog = buildCatalog();
    return {
      host,
      embedded: !!opts?.embedded,
      standalone: !!opts?.standalone,
      catalog,
      deckId: 'all',
      singMode: false,
      activeTab: 'flash',
      mastery: loadJSON(MASTERY_KEY, {}),
      matchBest: loadJSON(MATCH_BEST_KEY, {}),
      rushBest: loadJSON(RUSH_BEST_KEY, {}),

      flash: {
        subMode: 'cards', // 'cards' | 'quiz'
        index: 0,
        flipped: false,
        orderIds: [],
        quizQueue: [],
        quizCurrent: null,
        quizAnswered: false,
        quizSelected: -1,
        quizCorrectCount: 0,
        quizTotalCount: 0
      },
      match: {
        tiles: [],
        selectedId: null,
        matchedPairs: 0,
        totalPairs: 6,
        penaltyMs: 0,
        pausedElapsedMs: 0,
        startedAt: 0,
        started: false, // tiles stay hidden behind the "Start Match" cover until clicked
        elapsedMs: 0,
        finished: false,
        timerId: null,
        mismatchTimer: null,
        mismatchIds: [],
        penaltyFlash: false,
        isNewBest: false
      },
      sorter: {
        deckId: 'dyn',
        order: [],
        lockedSlots: [],
        misplacedSlots: [],
        selectedIdx: -1,
        dragIdx: -1,
        playingIdx: -1,
        sweepTimers: [],
        solved: false
      },
      hall: { playing: '', timers: [] },
      gain: 0,
      gainTimer: null,
      pointsTimer: null,
      lastPoints: -1,
      arcade: {
        rush: {
          running: false,
          paused: false,
          gameOver: false,
          score: 0,
          streak: 0,
          lives: 3,
          xPct: 92,
          speedPctPerSec: 12,
          lastTs: 0,
          rafId: null,
          current: null,
          feedback: '',
          feedbackKind: ''
        }
      },
      keyHandler: null
    };
  }

  const matchCurrentElapsedMs = st =>
    st.match.pausedElapsedMs +
    (st.match.startedAt ? Math.max(0, performance.now() - st.match.startedAt) : 0) +
    st.match.penaltyMs;

  function clearMatchTimers(st) {
    if (st.match.startedAt && !st.match.finished) {
      st.match.pausedElapsedMs += Math.max(0, performance.now() - st.match.startedAt);
      st.match.startedAt = 0;
      st.match.elapsedMs = st.match.pausedElapsedMs + st.match.penaltyMs;
    }
    if (st.match.timerId != null) clearInterval(st.match.timerId);
    st.match.timerId = null;
    if (st.match.mismatchTimer != null) clearTimeout(st.match.mismatchTimer);
    st.match.mismatchTimer = null;
    st.match.mismatchIds = [];
    st.match.penaltyFlash = false;
  }

  function clearSorterSweep(st) {
    while (st.sorter.sweepTimers.length) clearTimeout(st.sorter.sweepTimers.pop());
    st.sorter.playingIdx = -1;
  }

  function pauseRush(st) {
    if (st.arcade.rush.rafId != null) cancelAnimationFrame(st.arcade.rush.rafId);
    st.arcade.rush.rafId = null;
    if (st.arcade.rush.running && !st.arcade.rush.gameOver) {
      st.arcade.rush.paused = true;
    }
    st.arcade.rush.lastTs = 0;
  }

  function pauseAllActivities(st) {
    clearMatchTimers(st);
    clearSorterSweep(st);
    pauseRush(st);
    hallStopSong(st);
    stopAudioAll();
  }

  function cleanupInstance(st) {
    pauseAllActivities(st);
    if (st.pointsTimer != null) { clearInterval(st.pointsTimer); st.pointsTimer = null; }
    if (st.gainTimer != null) { clearTimeout(st.gainTimer); st.gainTimer = null; }
    if (st.keyHandler) {
      document.removeEventListener('keydown', st.keyHandler);
      st.keyHandler = null;
    }
    INSTANCES.delete(st);
  }

  /* ---------- Mode 1: Smart Flash & Adaptive Learn ---------- */
  function syncFlashDeck(st, reshuffle = false) {
    const cards = cardsForDeck(st.catalog, st.deckId);
    const prevIds = st.flash.orderIds;
    const validIds = new Set(cards.map(c => c.id));
    if (reshuffle || !prevIds.length || prevIds.some(id => !validIds.has(id)) || prevIds.length !== cards.length) {
      st.flash.orderIds = reshuffle ? shuffleArray(cards.map(c => c.id)) : cards.map(c => c.id);
      st.flash.index = 0;
      st.flash.flipped = false;
    }
    initAdaptiveQueue(st);
  }

  function makeQuestionForCard(st, card) {
    const pool = cardsForDeck(st.catalog, st.deckId);
    const sameDeck = pool.filter(c => c.id !== card.id && c.deck === card.deck);
    const others = pool.filter(c => c.id !== card.id);
    const distractors = shuffleArray(sameDeck.length >= 3 ? sameDeck : others).slice(0, 3);
    const askMeaning = Math.random() < 0.55;
    const correctText = askMeaning ? applyWording(card.meaning, st.singMode) : card.term;
    const wrongTexts = distractors.map(d => askMeaning ? applyWording(d.meaning, st.singMode) : d.term);
    const options = shuffleArray([correctText, ...wrongTexts]);
    return {
      cardId: card.id,
      askMeaning,
      prompt: askMeaning ? `What does ${card.term} mean?` : `Which term means “${applyWording(card.meaning, st.singMode)}”?`,
      showSvg: askMeaning,
      options,
      answerIdx: options.indexOf(correctText),
      mark: card.mark,
      demoId: card.demoId,
      explain: `${card.term} — ${applyWording(card.meaning, st.singMode)}`
    };
  }

  function initAdaptiveQueue(st) {
    const cards = cardsForDeck(st.catalog, st.deckId);
    // Prioritize New (0) and Practicing (1) ahead of Mastered (2)
    const sorted = shuffleArray(cards).sort((a, b) => (st.mastery[a.id] || 0) - (st.mastery[b.id] || 0));
    st.flash.quizQueue = sorted.map(c => c.id);
    st.flash.quizAnswered = false;
    st.flash.quizSelected = -1;
    loadNextAdaptiveQuestion(st);
  }

  function loadNextAdaptiveQuestion(st) {
    const cards = cardsForDeck(st.catalog, st.deckId);
    if (!st.flash.quizQueue.length) {
      st.flash.quizQueue = shuffleArray(cards).map(c => c.id);
    }
    const nextId = st.flash.quizQueue.shift();
    const card = cards.find(c => c.id === nextId) || cards[0];
    st.flash.quizCurrent = card ? makeQuestionForCard(st, card) : null;
    st.flash.quizAnswered = false;
    st.flash.quizSelected = -1;
  }

  /* ---------- Mode 2: Symbol Speed Match ---------- */
  function initMatchBoard(st) {
    clearMatchTimers(st);
    const pool = shuffleArray(cardsForDeck(st.catalog, st.deckId));
    const picked = pool.slice(0, Math.min(6, pool.length));
    const tiles = [];
    picked.forEach(card => {
      tiles.push({ tileId: card.id + '_sym', pairId: card.id, kind: 'sym', card });
      tiles.push({ tileId: card.id + '_mean', pairId: card.id, kind: 'mean', card });
    });
    st.match.tiles = shuffleArray(tiles);
    st.match.selectedId = null;
    st.match.matchedPairs = 0;
    st.match.totalPairs = picked.length;
    st.match.penaltyMs = 0;
    st.match.pausedElapsedMs = 0;
    st.match.startedAt = 0;
    st.match.started = false;
    st.match.elapsedMs = 0;
    st.match.finished = false;
    st.match.isNewBest = false;
  }

  function startMatchClock(st) {
    if (st.match.timerId != null || st.match.finished) return;
    if (!st.match.startedAt) st.match.startedAt = performance.now();
    st.match.timerId = setInterval(() => {
      if (!st.host.isConnected || st.activeTab !== 'match') { clearMatchTimers(st); return; }
      st.match.elapsedMs = matchCurrentElapsedMs(st);
      const el = st.host.querySelector('[data-vg-match-time]');
      if (el) el.textContent = (st.match.elapsedMs / 1000).toFixed(1) + 's';
    }, 60);
  }

  /* ---------- Mode 3: Music Spectrum Sorter ---------- */
  function initSorterDeck(st, deckId = st.sorter.deckId) {
    clearSorterSweep(st);
    st.sorter.deckId = deckId;
    const spec = SPECTRUM_DECKS.find(d => d.id === deckId) || SPECTRUM_DECKS[0];
    let scrambled = shuffleArray(spec.items);
    if (scrambled.every((it, idx) => it.id === spec.items[idx].id)) {
      scrambled = scrambled.slice(1).concat(scrambled[0]);
    }
    st.sorter.order = scrambled;
    st.sorter.lockedSlots = spec.items.map(() => false);
    st.sorter.misplacedSlots = spec.items.map(() => false);
    st.sorter.selectedIdx = -1;
    st.sorter.solved = false;
  }

  function swapSorterSlots(st, i, j) {
    if (i === j || i < 0 || j < 0 || i >= st.sorter.order.length || j >= st.sorter.order.length) return;
    if (st.sorter.lockedSlots[i] || st.sorter.lockedSlots[j]) return;
    const arr = st.sorter.order;
    [arr[i], arr[j]] = [arr[j], arr[i]];
    st.sorter.misplacedSlots[i] = false;
    st.sorter.misplacedSlots[j] = false;
    st.sorter.selectedIdx = -1;
  }

  function checkSorterOrder(st) {
    const spec = SPECTRUM_DECKS.find(d => d.id === st.sorter.deckId) || SPECTRUM_DECKS[0];
    let allRight = true;
    st.sorter.order.forEach((it, idx) => {
      const right = it.id === spec.items[idx].id;
      st.sorter.lockedSlots[idx] = right;
      st.sorter.misplacedSlots[idx] = !right;
      if (!right) allRight = false;
    });
    st.sorter.selectedIdx = -1;
    // Points once per shuffle, not every time Check is pressed on a solved list.
    if (allRight && !st.sorter.solved) hallEarn(st, 10);
    st.sorter.solved = allRight;
    playFeedback(allRight ? 'win' : 'bad');
  }

  function playSpectrumSweep(st) {
    clearSorterSweep(st);
    stopAudioAll();
    const items = st.sorter.order;
    let delayMs = 0;
    items.forEach((it, idx) => {
      const t = setTimeout(() => {
        if (!st.host.isConnected || st.activeTab !== 'sorter') return;
        st.sorter.playingIdx = idx;
        updateSorterPlayHighlight(st);
        playTone(it.midi || 67, 0, it.dur || 0.34, it.gain || 0.34, 'triangle');
      }, delayMs);
      st.sorter.sweepTimers.push(t);
      delayMs += Math.round(((it.dur || 0.34) + 0.14) * 1000);
    });
    const endT = setTimeout(() => {
      if (!st.host.isConnected) return;
      st.sorter.playingIdx = -1;
      updateSorterPlayHighlight(st);
    }, delayMs + 80);
    st.sorter.sweepTimers.push(endT);
  }

  function updateSorterPlayHighlight(st) {
    st.host.querySelectorAll('[data-vg-sort-row]').forEach(row => {
      const idx = Number(row.dataset.vgSortRow);
      row.classList.toggle('is-playing', idx === st.sorter.playingIdx);
    });
  }

  /* ---------- Mode 4: Measure Rush ---------- */
  function makeArcadeQuestion(st) {
    const pool = cardsForDeck(st.catalog, st.deckId);
    const card = pool[Math.floor(Math.random() * pool.length)];
    return makeQuestionForCard(st, card);
  }

  function spawnRushMeasure(st) {
    st.arcade.rush.current = makeArcadeQuestion(st);
    st.arcade.rush.xPct = 90;
  }

  function startRushGame(st) {
    const r = st.arcade.rush;
    if (r.rafId) cancelAnimationFrame(r.rafId);
    r.running = true;
    r.paused = false;
    r.gameOver = false;
    r.score = 0;
    r.streak = 0;
    r.lives = 3;
    r.speedPctPerSec = 11.5;
    r.feedback = '';
    r.feedbackKind = '';
    spawnRushMeasure(st);
    r.lastTs = 0;
    render(st);
    r.rafId = requestAnimationFrame(ts => rushLoop(st, ts));
  }

  function resumeRushGame(st) {
    const r = st.arcade.rush;
    if (!r.running || r.gameOver) return startRushGame(st);
    r.paused = false;
    r.lastTs = 0;
    render(st);
    r.rafId = requestAnimationFrame(ts => rushLoop(st, ts));
  }

  function rushLoop(st, ts) {
    const r = st.arcade.rush;
    if (!st.host.isConnected || st.activeTab !== 'arcade' || !r.running || r.paused || r.gameOver) {
      r.rafId = null;
      return;
    }
    if (!r.lastTs) r.lastTs = ts;
    const dt = Math.min(0.1, (ts - r.lastTs) / 1000);
    r.lastTs = ts;
    r.xPct -= r.speedPctPerSec * dt;

    const cardEl = st.host.querySelector('[data-vg-rush-card]');
    if (cardEl) cardEl.style.left = Math.max(8, r.xPct) + '%';

    if (r.xPct <= 11) {
      handleRushMiss(st, 'Time ran out at the barline!');
      if (r.gameOver) return;
    }
    r.rafId = requestAnimationFrame(nextTs => rushLoop(st, nextTs));
  }

  function rushMultiplier(streak) {
    if (streak >= 10) return 4;
    if (streak >= 6) return 3;
    if (streak >= 3) return 2;
    return 1;
  }

  function handleRushMiss(st, reason) {
    const r = st.arcade.rush;
    r.lives -= 1;
    r.streak = 0;
    r.feedback = reason;
    r.feedbackKind = 'bad';
    playFeedback('bad');
    if (r.lives <= 0) {
      r.running = false;
      r.gameOver = true;
      if (r.rafId) { cancelAnimationFrame(r.rafId); r.rafId = null; }
      const best = Number(st.rushBest[st.deckId] || 0);
      if (r.score > best) {
        st.rushBest[st.deckId] = r.score;
        saveJSON(RUSH_BEST_KEY, st.rushBest);
      }
      // 1 practice point per 100 rush points, capped so one long game can't buy the whole shop.
      hallEarn(st, Math.min(30, Math.floor(r.score / 100)));
    } else {
      spawnRushMeasure(st);
    }
    render(st);
  }

  function handleRushAnswer(st, idx) {
    const r = st.arcade.rush;
    if (!r.running || r.paused || r.gameOver || !r.current) return;
    if (idx === r.current.answerIdx) {
      r.streak += 1;
      const mult = rushMultiplier(r.streak);
      r.score += 100 * mult;
      r.speedPctPerSec = Math.min(24, 11.5 + Math.floor(r.score / 500) * 1.4);
      r.feedback = `Nice! +${100 * mult} pts (x${mult})`;
      r.feedbackKind = 'ok';
      playFeedback('ok');
      spawnRushMeasure(st);
      render(st);
    } else {
      handleRushMiss(st, `Missed — ${r.current.explain}`);
    }
  }

  /* ---------- Renderers ---------- */
  function renderHeader(st) {
    const tabs = [
      { id: 'flash', label: 'Flash & Learn', ico: 'book', fb: 'Cards' },
      { id: 'match', label: 'Speed Match', ico: 'timer', fb: 'Match' },
      { id: 'sorter', label: 'Spectrum Sorter', ico: 'sliders', fb: 'Sort' },
      { id: 'arcade', label: 'Measure Rush', ico: 'rocket', fb: 'Rush' },
      { id: 'hall', label: 'Concert Hall', ico: 'star', fb: 'Hall' }
    ];
    return `
      <div class="vg-header">
        <div class="vg-toprow">
          <div class="vg-brand">
            <span class="vg-brand-ico">${icoHtml('music', '♪')}</span>
            <h2 class="vg-brand-title">Music Vocabulary Games</h2>
          </div>
          <div class="vg-controls">
            <label class="vg-deck-label">
              <span>Deck</span>
              <select class="vg-select" data-vg-deck aria-label="Vocabulary deck">
                ${DECKS.map(d => `<option value="${escHtml(d.id)}" ${st.deckId === d.id ? 'selected' : ''}>${escHtml(d.label)}</option>`).join('')}
              </select>
            </label>
            <div class="vg-seg" role="group" aria-label="Wording mode">
              <button type="button" class="vg-seg-btn ${!st.singMode ? 'on' : ''}" data-vg-wording="play">Play</button>
              <button type="button" class="vg-seg-btn ${st.singMode ? 'on' : ''}" data-vg-wording="sing">Sing</button>
            </div>
            <span class="vg-points" data-vg-points title="Practice points: spend them in the Concert Hall">${hallBadgeHtml(st)}</span>
          </div>
        </div>
        <div class="vg-tabs" role="tablist" aria-label="Vocabulary game modes">
          ${tabs.map(t => `
            <button type="button" role="tab" aria-selected="${st.activeTab === t.id ? 'true' : 'false'}"
              class="vg-tab ${st.activeTab === t.id ? 'on' : ''}" data-vg-tab="${t.id}">
              ${icoHtml(t.ico, t.fb)} <span>${escHtml(t.label)}</span>
            </button>
          `).join('')}
        </div>
      </div>
    `;
  }

  function renderFlashTab(st) {
    const cards = cardsForDeck(st.catalog, st.deckId);
    const counts = [0, 0, 0];
    cards.forEach(c => { counts[st.mastery[c.id] || 0]++; });
    const masteredPct = cards.length ? Math.round((counts[2] / cards.length) * 100) : 0;

    let bodyHtml = '';
    if (st.flash.subMode === 'cards') {
      const cardId = st.flash.orderIds[st.flash.index] || cards[0]?.id;
      const card = cards.find(c => c.id === cardId) || cards[0];
      const bucket = card ? (st.mastery[card.id] || 0) : 0;
      const bucketLabel = ['New', 'Practicing', 'Mastered'][bucket];
      const bucketCls = bucket === 2 ? 'ok' : bucket === 1 ? 'warn' : '';
      const meaning = card ? applyWording(card.meaning, st.singMode) : '';
      const tip = card ? applyWording(card.tip, st.singMode) : '';

      bodyHtml = card ? `
        <div class="vg-flash-stage">
          <div class="vg-flash-card ${st.flash.flipped ? 'is-back' : ''}" data-vg-flip tabindex="0" role="button" aria-label="Flip flashcard">
            <div class="vg-flash-head">
              <span class="vg-pill ${bucketCls}">${escHtml(bucketLabel)}</span>
              <span class="vg-muted vg-num">Card ${st.flash.index + 1} / ${cards.length}</span>
              <button type="button" class="vg-btn sm" data-vg-hear="${escHtml(card.demoId)}">
                ${icoHtml('loud', '🔊')} Hear It
              </button>
            </div>
            <div class="vg-flash-body">
              ${renderMarkBox(card.mark, 'lg')}
              ${!st.flash.flipped ? `
                <h3 class="vg-flash-term">${escHtml(card.term)}</h3>
                <p class="vg-muted">Click card (or press Space) to reveal meaning</p>
              ` : `
                <h3 class="vg-flash-term">${escHtml(card.term)}</h3>
                <p class="vg-flash-meaning">${escHtml(meaning)}</p>
                <p class="vg-flash-tip">${escHtml(tip)}</p>
              `}
            </div>
            <div class="vg-flash-foot">
              <button type="button" class="vg-btn sm" data-vg-card-nav="-1">${icoHtml('chevleft', '‹')} Prev</button>
              ${st.flash.flipped ? `
                <div class="vg-leitner-btns">
                  <button type="button" class="vg-btn sm bad" data-vg-rate="0">Still Learning</button>
                  <button type="button" class="vg-btn sm warn" data-vg-rate="1">Almost</button>
                  <button type="button" class="vg-btn sm ok" data-vg-rate="2">Got It!</button>
                </div>
              ` : `<button type="button" class="vg-btn sm primary" data-vg-flip-btn>Reveal Meaning</button>`}
              <button type="button" class="vg-btn sm" data-vg-card-nav="1">Next ${icoHtml('chevright', '›')}</button>
            </div>
          </div>
          <div class="vg-bar">
            <button type="button" class="vg-btn sm" data-vg-cards-shuffle>${icoHtml('reload', '↻')} Shuffle Deck</button>
            <button type="button" class="vg-btn sm" data-vg-reset-mastery>Reset Mastery</button>
          </div>
        </div>
      ` : '';
    } else {
      const q = st.flash.quizCurrent;
      bodyHtml = q ? `
        <div class="vg-card">
          <div class="vg-bar" style="margin-bottom:10px;">
            <span class="vg-pill vg-num">Score: ${st.flash.quizCorrectCount} / ${st.flash.quizTotalCount}</span>
            <button type="button" class="vg-btn sm" data-vg-hear="${escHtml(q.demoId)}">${icoHtml('loud', '🔊')} Hear It</button>
          </div>
          <div class="vg-flash-body" style="margin-bottom:12px;">
            ${q.showSvg ? renderMarkBox(q.mark) : ''}
            <h3 class="vg-flash-term" style="font-size:20px;">${escHtml(q.prompt)}</h3>
          </div>
          <div class="vg-quiz-opts">
            ${q.options.map((opt, idx) => {
              let cls = '';
              if (st.flash.quizAnswered) {
                if (idx === q.answerIdx) cls = 'correct';
                else if (idx === st.flash.quizSelected) cls = 'wrong';
              }
              return `<button type="button" class="vg-opt-btn ${cls}" data-vg-quiz-opt="${idx}" ${st.flash.quizAnswered ? 'disabled' : ''}>
                <span>${escHtml(opt)}</span>
              </button>`;
            }).join('')}
          </div>
          ${st.flash.quizAnswered ? `
            <div class="vg-feedback ${st.flash.quizSelected === q.answerIdx ? 'ok' : 'warn'}" style="margin-top:12px;">
              <span>${st.flash.quizSelected === q.answerIdx
                ? 'Correct! ' + escHtml(q.explain)
                : 'Missed — recycled back in 2–3 questions. ' + escHtml(q.explain)}</span>
              <button type="button" class="vg-btn sm primary" data-vg-quiz-next>Next Question ${icoHtml('chevright', '›')}</button>
            </div>
          ` : ''}
        </div>
      ` : '';
    }

    return `
      <div class="vg-wrap">
        <div class="vg-card">
          <div class="vg-bar" style="margin-bottom:10px;">
            <div class="vg-seg" role="group" aria-label="Study mode">
              <button type="button" class="vg-seg-btn ${st.flash.subMode === 'cards' ? 'on' : ''}" data-vg-flash-mode="cards">Flashcards</button>
              <button type="button" class="vg-seg-btn ${st.flash.subMode === 'quiz' ? 'on' : ''}" data-vg-flash-mode="quiz">Adaptive Quiz</button>
            </div>
            <div class="vg-stats">
              <span class="vg-pill vg-num">New: ${counts[0]}</span>
              <span class="vg-pill warn vg-num">Practicing: ${counts[1]}</span>
              <span class="vg-pill ok vg-num">Mastered: ${counts[2]}</span>
            </div>
          </div>
          <div class="vg-progress-track" aria-label="Mastery progress">
            <div class="vg-progress-fill" style="width:${masteredPct}%"></div>
          </div>
        </div>
        ${bodyHtml}
      </div>
    `;
  }

  function renderMatchTab(st) {
    const m = st.match;
    const bestMs = st.matchBest[st.deckId];
    const timeStr = (m.elapsedMs / 1000).toFixed(1) + 's';

    return `
      <div class="vg-wrap">
        <div class="vg-card">
          <div class="vg-bar">
            <div class="vg-stats">
              <span class="vg-pill vg-num">Time: <b data-vg-match-time>${timeStr}</b></span>
              <span class="vg-pill ok vg-num">Matched: ${m.matchedPairs} / ${m.totalPairs}</span>
              ${m.penaltyFlash ? `<span class="vg-pill warn vg-num">+1.0s penalty!</span>` : ''}
              <span class="vg-pill vg-num">Best: ${bestMs ? (bestMs / 1000).toFixed(1) + 's' : '—'}</span>
            </div>
            <button type="button" class="vg-btn sm primary" data-vg-match-reset>${icoHtml('reload', '↻')} New Shuffle</button>
          </div>
        </div>

        ${m.finished ? `
          <div class="vg-feedback ok">
            <span>All ${m.totalPairs} pairs matched in <b class="vg-num">${timeStr}</b>! ${m.isNewBest ? 'New personal best!' : ''}</span>
            <button type="button" class="vg-btn sm ok" data-vg-match-reset>Play Again</button>
          </div>
        ` : ''}

        ${!m.started && !m.finished ? `
          <div class="vg-match-cover">
            <h3>Speed Match</h3>
            <p>Match each symbol to its meaning as fast as you can. Wrong pairs add 1 second.</p>
            <button type="button" class="vg-btn primary" data-vg-match-start>${icoHtml('play', '▶')} Start Match</button>
          </div>
        ` : `
        <div class="vg-match-grid">
          ${m.tiles.map(t => {
            const isMatched = t.matched;
            const isSel = m.selectedId === t.tileId;
            const isMis = m.mismatchIds.includes(t.tileId);
            const cls = isMatched ? 'matched' : isMis ? 'mismatch' : isSel ? 'sel' : '';
            if (t.kind === 'sym') {
              return `
                <button type="button" class="vg-tile ${cls}" data-vg-tile="${escHtml(t.tileId)}" ${isMatched ? 'disabled' : ''}>
                  ${renderMarkBox(t.card.mark, 'sm')}
                  <span>${escHtml(t.card.term)}</span>
                </button>
              `;
            }
            return `
              <button type="button" class="vg-tile ${cls}" data-vg-tile="${escHtml(t.tileId)}" ${isMatched ? 'disabled' : ''}>
                <span class="vg-tile-kind">Meaning</span>
                <span>${escHtml(applyWording(t.card.meaning, st.singMode))}</span>
              </button>
            `;
          }).join('')}
        </div>
        `}
      </div>
    `;
  }

  function renderSorterTab(st) {
    const s = st.sorter;
    const spec = SPECTRUM_DECKS.find(d => d.id === s.deckId) || SPECTRUM_DECKS[0];
    return `
      <div class="vg-wrap">
        <div class="vg-card">
          <div class="vg-bar">
            <label class="vg-deck-label">
              <span>Spectrum</span>
              <select class="vg-select" data-vg-sort-deck aria-label="Spectrum deck">
                ${SPECTRUM_DECKS.map(d => `<option value="${escHtml(d.id)}" ${s.deckId === d.id ? 'selected' : ''}>${escHtml(d.label)}</option>`).join('')}
              </select>
            </label>
            <div class="vg-stats">
              <button type="button" class="vg-btn sm" data-vg-sort-hear>${icoHtml('loud', '🔊')} Hear Spectrum</button>
              <button type="button" class="vg-btn sm" data-vg-sort-shuffle>${icoHtml('reload', '↻')} Shuffle</button>
              <button type="button" class="vg-btn sm primary" data-vg-sort-check ${s.solved ? 'disabled' : ''}>${icoHtml('check', '✓')} Check Order</button>
            </div>
          </div>
          <p class="vg-muted" style="margin:8px 0 0;">
            Order from <b>${escHtml(spec.lowLabel)}</b> (#1) to <b>${escHtml(spec.highLabel)}</b> (#${s.order.length}). Drag rows, click two rows to swap, or use up/down arrows.
          </p>
        </div>

        ${s.solved ? `
          <div class="vg-feedback ok">
            <span>Perfect order! All ${s.order.length} cards locked in place.</span>
            <button type="button" class="vg-btn sm ok" data-vg-sort-shuffle>Try Another Shuffle</button>
          </div>
        ` : ''}

        <div class="vg-sorter-list">
          ${s.order.map((it, idx) => {
            const locked = !!s.lockedSlots[idx];
            const misplaced = !!s.misplacedSlots[idx];
            const sel = s.selectedIdx === idx;
            const playing = s.playingIdx === idx;
            const cls = [
              locked ? 'is-locked' : '',
              misplaced ? 'is-misplaced' : '',
              sel ? 'is-selected' : '',
              playing ? 'is-playing' : ''
            ].filter(Boolean).join(' ');
            return `
              <div class="vg-sort-row ${cls}" data-vg-sort-row="${idx}" draggable="${locked ? 'false' : 'true'}">
                <span class="vg-sort-rank vg-num">${locked ? '✓' : idx + 1}</span>
                <div class="vg-sort-main">
                  ${renderMarkBox(it.mark, 'sm')}
                  <div class="vg-sort-info">
                    <span class="vg-sort-title">${escHtml(it.term)}</span>
                    <span class="vg-sort-sub">${escHtml(it.sub)}</span>
                  </div>
                </div>
                <div class="vg-sort-actions">
                  <button type="button" class="vg-btn sm" data-vg-sort-up="${idx}" ${locked || idx === 0 || s.lockedSlots[idx - 1] ? 'disabled' : ''} title="Move up" aria-label="Move up">${icoHtml('up', '↑')}</button>
                  <button type="button" class="vg-btn sm" data-vg-sort-down="${idx}" ${locked || idx === s.order.length - 1 || s.lockedSlots[idx + 1] ? 'disabled' : ''} title="Move down" aria-label="Move down">${icoHtml('down', '↓')}</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  function renderArcadeTab(st) {
      const r = st.arcade.rush;
      const mult = rushMultiplier(r.streak);
      const best = Number(st.rushBest[st.deckId] || 0);
      const livesIcons = Array.from({ length: 3 }, (_, i) => i < r.lives ? '♥' : '♡').join(' ');
      const q = r.current;
      return `
        <div class="vg-wrap">
          <div class="vg-card">
            <div class="vg-bar">
              <div class="vg-stats">
                <span class="vg-pill vg-num">Score: <b>${r.score}</b></span>
                <span class="vg-pill ${mult > 1 ? 'ok' : ''} vg-num">Streak: ${r.streak} (x${mult})</span>
                <span class="vg-pill ${r.lives === 1 ? 'bad' : ''} vg-num">Lives: ${livesIcons}</span>
                <span class="vg-pill vg-num">Best: ${best}</span>
              </div>
              <div class="vg-stats">
                ${r.running && !r.paused ? `<button type="button" class="vg-btn sm" data-vg-rush-pause>${icoHtml('pause', '⏸')} Pause</button>` : ''}
                ${r.running && r.paused ? `<button type="button" class="vg-btn sm primary" data-vg-rush-resume>${icoHtml('play', '▶')} Resume</button>` : ''}
                <button type="button" class="vg-btn sm primary" data-vg-rush-start>${icoHtml(r.running ? 'reload' : 'play', '▶')} ${r.running ? 'Restart' : 'Start Rush'}</button>
              </div>
            </div>
          </div>

          <div class="vg-rush-lane">
            <svg class="vg-rush-stave" viewBox="0 0 800 196" preserveAspectRatio="none" aria-hidden="true">
              ${[56, 76, 96, 116, 136].map(y => `<line x1="0" y1="${y}" x2="800" y2="${y}" stroke="#cbd5e1" stroke-width="1.5"/>`).join('')}
            </svg>
            <div class="vg-rush-barline" aria-hidden="true"></div>

            ${r.running && q ? `
              <div class="vg-rush-measure" data-vg-rush-card style="left:${Math.max(8, r.xPct)}%;">
                ${q.showSvg ? renderMarkBox(q.mark, 'sm') : ''}
                <div class="vg-rush-measure-label">${escHtml(q.prompt)}</div>
              </div>
            ` : ''}

            ${!r.running || r.paused || r.gameOver ? `
              <div class="vg-rush-overlay">
                ${r.gameOver ? `
                  <h3 style="margin:0;font-size:18px;">Measure Rush Complete!</h3>
                  <p style="margin:0;" class="vg-num">Final Score: <b>${r.score}</b> · Personal Best: <b>${Math.max(best, r.score)}</b></p>
                  <button type="button" class="vg-btn primary" data-vg-rush-start>${icoHtml('reload', '↻')} Play Again</button>
                ` : r.paused ? `
                  <h3 style="margin:0;font-size:18px;">Paused</h3>
                  <button type="button" class="vg-btn primary" data-vg-rush-resume>${icoHtml('play', '▶')} Resume Rush</button>
                ` : `
                  <h3 style="margin:0;font-size:18px;">Measure Rush</h3>
                  <p style="margin:0;max-width:440px;">Match the scrolling measure before it crosses the red barline! Press keys <b>1–4</b> or tap an answer below.</p>
                  <button type="button" class="vg-btn primary" data-vg-rush-start>${icoHtml('play', '▶')} Start Measure Rush</button>
                `}
              </div>
            ` : ''}
          </div>

          ${r.feedback ? `<div class="vg-feedback ${r.feedbackKind}">${escHtml(r.feedback)}</div>` : ''}

          <div class="vg-rush-keys">
            ${(q ? q.options : ['Answer 1', 'Answer 2', 'Answer 3', 'Answer 4']).map((opt, idx) => `
              <button type="button" class="vg-opt-btn" data-vg-rush-ans="${idx}" ${!r.running || r.paused || r.gameOver ? 'disabled' : ''}>
                <span class="vg-key-badge vg-num">${idx + 1}</span>
                <span style="flex:1;">${escHtml(opt)}</span>
              </button>
            `).join('')}
          </div>
        </div>
      `;
  }

  // Concert Hall: a stage that fills up with items bought with practice points.
  // Points come from every game here.
  function renderHallStage(placed, playing) {
    const items = HALL_ITEMS.filter(it => placed.includes(it.id));
    const band = PERFORMERS.filter(p => placed.includes(p.id));
    return `<svg class="vg-hall-stage ${playing ? 'playing' : ''}" viewBox="0 0 640 360" role="img" aria-label="Your concert stage">
      <rect x="0" y="0" width="640" height="360" fill="#1d2330"/>
      <rect x="0" y="0" width="640" height="200" fill="#272d3d"/>
      <path d="M0 200H640L640 360H0Z" fill="#8a6a45"/>
      <path d="M0 200H640" stroke="#5b4636" stroke-width="3"/>
      <path d="M0 236H640M0 276H640M0 320H640" stroke="#7a5c3b" stroke-width="1.5" opacity="0.6"/>
      ${items.map(it => `<g>${it.svg}</g>`).join('')}
      ${band.map(performerSvg).join('')}
      ${items.length || band.length ? '' : '<text x="320" y="120" text-anchor="middle" font-size="20" font-weight="700" fill="#cbd5e1">An empty stage — earn ♪ and buy singers, players and more!</text>'}
    </svg>`;
  }

  function hallShopItem(h, it, isPerformer, playing) {
    const owned = h.owned.includes(it.id);
    const onStage = h.placed.includes(it.id);
    const btn = owned
      ? `<button type="button" class="vg-btn sm ${onStage ? '' : 'primary'}" data-vg-hall-toggle="${escHtml(it.id)}">${onStage ? 'Take off stage' : 'Put on stage'}</button>`
      : `<button type="button" class="vg-btn sm primary vg-num" data-vg-hall-buy="${escHtml(it.id)}" ${h.points < it.cost ? 'disabled' : ''}>Buy · ${it.cost} ♪</button>`;
    const hear = isPerformer
      ? `<button type="button" class="vg-btn sm" data-vg-hall-hear="${escHtml(it.id)}" title="Hear the part ${escHtml(it.name)} adds">${icoHtml(playing === it.id ? 'stop' : 'loud', '♪')}</button>`
      : '';
    return `
      <div class="vg-hall-item ${onStage ? 'on' : ''}">
        <div class="vg-hall-item-info">
          <span class="vg-hall-item-name">${escHtml(it.name)}</span>
          <span class="vg-muted">${escHtml(it.sub)}</span>
        </div>
        <div class="vg-hall-item-btns">${hear}${btn}</div>
      </div>`;
  }

  function renderHallTab(st) {
    const h = hallRead();
    const byCost = list => list.slice().sort((a, b) => a.cost - b.cost);
    const bandOn = PERFORMERS.filter(p => h.placed.includes(p.id)).length;
    const playingAll = st.hall.playing === 'all';
    return `
      <div class="vg-wrap">
        <div class="vg-card">
          <div class="vg-bar">
            <div class="vg-stats">
              <span class="vg-pill ok vg-num">You have ${h.points} ♪</span>
              <span class="vg-pill vg-num">Performers: ${bandOn} / ${PERFORMERS.length}</span>
            </div>
            <button type="button" class="vg-btn primary" data-vg-hall-play ${bandOn ? '' : 'disabled'}>
              ${playingAll ? icoHtml('stop', '■') + ' Stop' : icoHtml('play', '▶') + ' Play Concert'}
            </button>
          </div>
          <p class="vg-muted vg-hall-hint">${bandOn ? 'Every singer and player on stage adds their own part to the song.' : 'Buy a singer or player — each one adds a part to the song.'} Earn ♪ in every game here.</p>
        </div>
        <div class="vg-card vg-hall-card">${renderHallStage(h.placed, playingAll)}</div>
        <div class="vg-card">
          <h3 class="vg-hall-title">Singers &amp; Players</h3>
          <div class="vg-hall-shop">${byCost(PERFORMERS).map(p => hallShopItem(h, p, true, st.hall.playing)).join('')}</div>
        </div>
        <div class="vg-card">
          <h3 class="vg-hall-title">Stage Decorations</h3>
          <div class="vg-hall-shop">${byCost(HALL_ITEMS).map(it => hallShopItem(h, it, false, '')).join('')}</div>
        </div>
      </div>
    `;
  }

  function render(st) {
    if (!st.host || !st.host.isConnected) return;
    const stageEl = st.host.querySelector('.vg-stage');
    const keepScroll = stageEl ? stageEl.scrollTop : 0;

    let tabBody = '';
    if (st.activeTab === 'flash') tabBody = renderFlashTab(st);
    else if (st.activeTab === 'match') tabBody = renderMatchTab(st);
    else if (st.activeTab === 'sorter') tabBody = renderSorterTab(st);
    else if (st.activeTab === 'hall') tabBody = renderHallTab(st);
    else tabBody = renderArcadeTab(st);

    st.host.innerHTML = `
      <div class="vg-root ${st.standalone ? 'vg-standalone' : ''}">
        ${renderHeader(st)}
        <div class="vg-stage">${tabBody}</div>
      </div>
    `;

    hydrateVexHosts(st.host);

    const nextStage = st.host.querySelector('.vg-stage');
    if (nextStage && keepScroll) nextStage.scrollTop = keepScroll;
  }

  /* ---------- Event Wiring ---------- */
  function wireHost(st) {
    const h = st.host;

    h.onchange = e => {
      const deckSel = e.target.closest('[data-vg-deck]');
      if (deckSel) {
        pauseAllActivities(st);
        st.deckId = deckSel.value;
        syncFlashDeck(st, false);
        initMatchBoard(st);
        st.arcade.rush.running = false;
        st.arcade.rush.gameOver = false;
        st.arcade.rush.paused = false;
        render(st);
        return;
      }
      const sortSel = e.target.closest('[data-vg-sort-deck]');
      if (sortSel) {
        initSorterDeck(st, sortSel.value);
        render(st);
      }
    };

    h.onclick = e => {
      const hearBtn = e.target.closest('[data-vg-hear]');
      if (hearBtn) {
        e.stopPropagation();
        playDemo(hearBtn.dataset.vgHear);
        return;
      }

      const tabBtn = e.target.closest('[data-vg-tab]');
      if (tabBtn) {
        const nextTab = tabBtn.dataset.vgTab;
        if (nextTab !== st.activeTab) {
          pauseAllActivities(st);
          st.activeTab = nextTab;
          if (nextTab === 'match' && !st.match.tiles.length) initMatchBoard(st);
          if (nextTab === 'sorter' && !st.sorter.order.length) initSorterDeck(st);
          render(st);
        }
        return;
      }

      const wordBtn = e.target.closest('[data-vg-wording]');
      if (wordBtn) {
        const nextSing = wordBtn.dataset.vgWording === 'sing';
        if (nextSing !== st.singMode) {
          st.singMode = nextSing;
          if (st.flash.quizCurrent) initAdaptiveQueue(st);
          render(st);
        }
        return;
      }

      // Mode 1: Flash & Learn
      const flashMode = e.target.closest('[data-vg-flash-mode]');
      if (flashMode) {
        st.flash.subMode = flashMode.dataset.vgFlashMode;
        if (st.flash.subMode === 'quiz' && !st.flash.quizCurrent) initAdaptiveQueue(st);
        render(st);
        return;
      }
      if (e.target.closest('[data-vg-flip-btn]')) {
        e.stopPropagation();
        st.flash.flipped = !st.flash.flipped;
        render(st);
        return;
      }
      const navBtn = e.target.closest('[data-vg-card-nav]');
      if (navBtn) {
        e.stopPropagation();
        const delta = Number(navBtn.dataset.vgCardNav);
        const len = st.flash.orderIds.length || 1;
        st.flash.index = (st.flash.index + delta + len) % len;
        st.flash.flipped = false;
        render(st);
        return;
      }
      const rateBtn = e.target.closest('[data-vg-rate]');
      if (rateBtn) {
        e.stopPropagation();
        const cards = cardsForDeck(st.catalog, st.deckId);
        const cardId = st.flash.orderIds[st.flash.index];
        if (cardId) {
          const rating = Number(rateBtn.dataset.vgRate);
          st.mastery[cardId] = rating;
          saveJSON(MASTERY_KEY, st.mastery);
          playFeedback(rating === 2 ? 'ok' : 'tick');
        }
        const len = cards.length || 1;
        st.flash.index = (st.flash.index + 1) % len;
        st.flash.flipped = false;
        render(st);
        return;
      }
      if (e.target.closest('[data-vg-cards-shuffle]')) {
        syncFlashDeck(st, true);
        render(st);
        return;
      }
      if (e.target.closest('[data-vg-reset-mastery]')) {
        const cards = cardsForDeck(st.catalog, st.deckId);
        cards.forEach(c => { delete st.mastery[c.id]; });
        saveJSON(MASTERY_KEY, st.mastery);
        render(st);
        return;
      }
      if (e.target.closest('[data-vg-flip]')) {
        st.flash.flipped = !st.flash.flipped;
        render(st);
        return;
      }
      const quizOpt = e.target.closest('[data-vg-quiz-opt]');
      if (quizOpt && !st.flash.quizAnswered && st.flash.quizCurrent) {
        const idx = Number(quizOpt.dataset.vgQuizOpt);
        const q = st.flash.quizCurrent;
        st.flash.quizAnswered = true;
        st.flash.quizSelected = idx;
        st.flash.quizTotalCount += 1;
        if (idx === q.answerIdx) {
          st.flash.quizCorrectCount += 1;
          st.mastery[q.cardId] = Math.min(2, (st.mastery[q.cardId] || 0) + 1);
          hallEarn(st, 2);
          playFeedback('ok');
        } else {
          st.mastery[q.cardId] = 0;
          // Recycle missed card within 2-3 questions
          const pos = Math.min(st.flash.quizQueue.length, 2 + Math.floor(Math.random() * 2));
          st.flash.quizQueue.splice(pos, 0, q.cardId);
          playFeedback('bad');
        }
        saveJSON(MASTERY_KEY, st.mastery);
        render(st);
        return;
      }
      if (e.target.closest('[data-vg-quiz-next]')) {
        loadNextAdaptiveQuestion(st);
        render(st);
        return;
      }

      // Mode 2: Speed Match
      if (e.target.closest('[data-vg-match-reset]')) {
        initMatchBoard(st);
        render(st);
        return;
      }
      if (e.target.closest('[data-vg-match-start]')) {
        st.match.started = true;
        startMatchClock(st);
        render(st);
        return;
      }
      const tileBtn = e.target.closest('[data-vg-tile]');
      if (tileBtn) {
        const tid = tileBtn.dataset.vgTile;
        const m = st.match;
        const tile = m.tiles.find(t => t.tileId === tid);
        if (!m.started || !tile || tile.matched || m.mismatchIds.length) return;
        startMatchClock(st);
        if (m.selectedId === tid) {
          m.selectedId = null;
          render(st);
          return;
        }
        if (!m.selectedId) {
          m.selectedId = tid;
          playFeedback('tick');
          render(st);
          return;
        }
        const first = m.tiles.find(t => t.tileId === m.selectedId);
        if (!first) { m.selectedId = tid; render(st); return; }
        if (first.pairId === tile.pairId && first.tileId !== tile.tileId) {
          first.matched = true;
          tile.matched = true;
          m.selectedId = null;
          m.matchedPairs += 1;
          if (m.matchedPairs >= m.totalPairs) {
            clearMatchTimers(st);
            m.finished = true;
            m.elapsedMs = matchCurrentElapsedMs(st);
            const prevBest = Number(st.matchBest[st.deckId] || 0);
            if (!prevBest || m.elapsedMs < prevBest) {
              st.matchBest[st.deckId] = Math.round(m.elapsedMs);
              saveJSON(MATCH_BEST_KEY, st.matchBest);
              m.isNewBest = true;
            }
            hallEarn(st, m.isNewBest ? 15 : 10);
            playFeedback('win');
          } else {
            playFeedback('ok');
          }
          render(st);
        } else {
          m.penaltyMs += 1000;
          m.mismatchIds = [first.tileId, tile.tileId];
          m.selectedId = null;
          m.penaltyFlash = true;
          playFeedback('bad');
          render(st);
          m.mismatchTimer = setTimeout(() => {
            m.mismatchTimer = null;
            if (!st.host.isConnected) return;
            m.mismatchIds = [];
            m.penaltyFlash = false;
            render(st);
          }, 520);
        }
        return;
      }

      // Mode 3: Spectrum Sorter
      if (e.target.closest('[data-vg-sort-hear]')) {
        playSpectrumSweep(st);
        return;
      }
      if (e.target.closest('[data-vg-sort-shuffle]')) {
        initSorterDeck(st, st.sorter.deckId);
        render(st);
        return;
      }
      if (e.target.closest('[data-vg-sort-check]')) {
        checkSorterOrder(st);
        render(st);
        return;
      }
      const upBtn = e.target.closest('[data-vg-sort-up]');
      if (upBtn) {
        e.stopPropagation();
        const idx = Number(upBtn.dataset.vgSortUp);
        swapSorterSlots(st, idx, idx - 1);
        render(st);
        return;
      }
      const downBtn = e.target.closest('[data-vg-sort-down]');
      if (downBtn) {
        e.stopPropagation();
        const idx = Number(downBtn.dataset.vgSortDown);
        swapSorterSlots(st, idx, idx + 1);
        render(st);
        return;
      }
      const sortRow = e.target.closest('[data-vg-sort-row]');
      if (sortRow) {
        const idx = Number(sortRow.dataset.vgSortRow);
        if (st.sorter.lockedSlots[idx]) return;
        if (st.sorter.selectedIdx === -1) {
          st.sorter.selectedIdx = idx;
        } else if (st.sorter.selectedIdx === idx) {
          st.sorter.selectedIdx = -1;
        } else {
          swapSorterSlots(st, st.sorter.selectedIdx, idx);
        }
        render(st);
        return;
      }

      // Mode 4: Measure Rush
      if (e.target.closest('[data-vg-rush-start]')) { startRushGame(st); return; }
      if (e.target.closest('[data-vg-rush-pause]')) { pauseRush(st); render(st); return; }
      if (e.target.closest('[data-vg-rush-resume]')) { resumeRushGame(st); return; }
      const rushAns = e.target.closest('[data-vg-rush-ans]');
      if (rushAns) { handleRushAnswer(st, Number(rushAns.dataset.vgRushAns)); return; }

      // Concert Hall
      if (e.target.closest('[data-vg-hall-play]')) {
        if (st.hall.playing === 'all') { hallStopSong(st); stopAudioAll(); } else hallPlaySong(st);
        render(st);
        return;
      }
      const hearPart = e.target.closest('[data-vg-hall-hear]');
      if (hearPart) {
        const id = hearPart.dataset.vgHallHear;
        if (st.hall.playing === id) { hallStopSong(st); stopAudioAll(); } else hallPlaySong(st, id);
        render(st);
        return;
      }
      const buyBtn = e.target.closest('[data-vg-hall-buy]');
      if (buyBtn) {
        const it = hallItem(buyBtn.dataset.vgHallBuy);
        if (hallBuy(buyBtn.dataset.vgHallBuy)) {
          playFeedback('win');
          if (it && it.midi) playTone(it.midi, 0.45, 0.5, 0.24);
        } else playFeedback('bad');
        render(st);
        return;
      }
      const placeBtn = e.target.closest('[data-vg-hall-toggle]');
      if (placeBtn) {
        if (hallToggle(placeBtn.dataset.vgHallToggle)) playFeedback('tick');
        render(st);
      }
    };

    // Drag-and-drop for Spectrum Sorter
    h.ondragstart = e => {
      const row = e.target.closest('[data-vg-sort-row]');
      if (!row) return;
      const idx = Number(row.dataset.vgSortRow);
      if (st.sorter.lockedSlots[idx]) { e.preventDefault(); return; }
      st.sorter.dragIdx = idx;
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', String(idx));
      }
    };
    h.ondragover = e => {
      const row = e.target.closest('[data-vg-sort-row]');
      if (!row) return;
      const idx = Number(row.dataset.vgSortRow);
      if (st.sorter.lockedSlots[idx]) return;
      e.preventDefault();
      row.classList.add('is-dragover');
    };
    h.ondragleave = e => {
      const row = e.target.closest('[data-vg-sort-row]');
      if (row) row.classList.remove('is-dragover');
    };
    h.ondrop = e => {
      const row = e.target.closest('[data-vg-sort-row]');
      if (!row) return;
      e.preventDefault();
      row.classList.remove('is-dragover');
      const toIdx = Number(row.dataset.vgSortRow);
      const fromIdx = st.sorter.dragIdx;
      st.sorter.dragIdx = -1;
      if (fromIdx >= 0 && !st.sorter.lockedSlots[toIdx]) {
        swapSorterSlots(st, fromIdx, toIdx);
        render(st);
      }
    };

    st.keyHandler = e => {
      if (!h.isConnected) { cleanupInstance(st); return; }
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (h.offsetParent === null && !st.standalone) return;

      if (st.activeTab === 'arcade' && st.arcade.rush.running && !st.arcade.rush.paused && !st.arcade.rush.gameOver) {
        if (e.key >= '1' && e.key <= '4') {
          e.preventDefault();
          handleRushAnswer(st, Number(e.key) - 1);
        }
      } else if (st.activeTab === 'flash' && st.flash.subMode === 'cards') {
        if (e.code === 'Space' && (st.standalone || h.contains(document.activeElement))) {
          e.preventDefault();
          st.flash.flipped = !st.flash.flipped;
          render(st);
        } else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && (st.standalone || h.contains(document.activeElement))) {
          e.preventDefault();
          const len = st.flash.orderIds.length || 1;
          st.flash.index = (st.flash.index + (e.key === 'ArrowRight' ? 1 : -1) + len) % len;
          st.flash.flipped = false;
          render(st);
        }
      }
    };
    document.addEventListener('keydown', st.keyHandler);
  }

  function mount(host, opts = {}) {
    if (!host) return null;
    for (const existing of Array.from(INSTANCES)) {
      if (existing.host === host || !existing.host.isConnected) {
        cleanupInstance(existing);
      }
    }
    const st = createState(host, opts);
    INSTANCES.add(st);
    syncFlashDeck(st, false);
    initMatchBoard(st);
    initSorterDeck(st, 'dyn');
    wireHost(st);
    render(st);
    // Vocab Games in another window or tab can add points; keep the ♪ badge and an open Hall current.
    st.pointsTimer = setInterval(() => {
      if (!st.host.isConnected) { cleanupInstance(st); return; }
      const pts = hallRead().points;
      if (pts === st.lastPoints) return;
      const first = st.lastPoints < 0;
      st.lastPoints = pts;
      if (first) return;
      if (st.activeTab === 'hall') render(st);
      else hallRefreshBadge(st);
    }, 2000);
    return st;
  }

  function stopAll() {
    for (const st of Array.from(INSTANCES)) {
      if (!st.host.isConnected) {
        cleanupInstance(st);
      } else {
        pauseAllActivities(st);
        render(st);
      }
    }
    stopAudioAll();
  }

  window.VOCAB_GAMES = { mount, stopAll, DECKS };
  if (typeof WG_EXTRA !== 'undefined') {
    WG_EXTRA.vocabgames = h => window.VOCAB_GAMES.mount(h, { embedded: true });
  }
})();
