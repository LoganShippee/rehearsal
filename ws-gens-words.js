'use strict';
/* Worksheet question sets about words and instruments: dynamics, tempo, articulation and road-map signs;
   instrument families, clefs and ranges; transposing instruments. Loaded after ws-gens.js (uses WS.genKit).
   The fact tables are kept short and plain, and each wrong answer comes from the same table, so every choice
   is a real term and only one meaning fits. Transposed notes are spelled with WS.above, not looked up. */
var WS = globalThis.WS || (globalThis.WS = {});
(() => {
  const K = WS.genKit;
  const kindsOf = K.kinds;
  const fill = (o, d, make) => { const out = [], n = K.count(o, d); for (let t = 0; out.length < n && t < n * 30; t++) { const q = make(out.length); if (q) out.push(q); } return out; };

  // ---------- musical terms. Each list is [term, meaning, its picture in ws-marks.js]; meanings within a list never overlap.
  const TERMS = {
    dynamics: [['Pianissimo (pp)', 'Very soft', 'pp'], ['Piano (p)', 'Soft', 'p'], ['Mezzo piano (mp)', 'Medium soft', 'mp'], ['Mezzo forte (mf)', 'Medium loud', 'mf'], ['Forte (f)', 'Loud', 'f'], ['Fortissimo (ff)', 'Very loud', 'ff'],
      ['Crescendo (cresc.)', 'Gradually louder', 'cresc'], ['Decrescendo (decresc. or dim.)', 'Gradually softer', 'decresc'], ['Sforzando (sfz)', 'A sudden, strong accent', 'sfz'], ['Fortepiano (fp)', 'Loud, then suddenly soft', 'fp']],
    tempo: [['Largo', 'Very slow and broad', 'largo'], ['Adagio', 'Slow', 'adagio'], ['Andante', 'At a walking pace', 'andante'], ['Moderato', 'At a moderate speed', 'moderato'], ['Allegro', 'Fast and lively', 'allegro'], ['Presto', 'Very fast', 'presto'],
      ['Ritardando (rit.)', 'Gradually slower', 'rit'], ['Accelerando (accel.)', 'Gradually faster', 'accel'], ['A tempo', 'Back to the original speed', 'atempo']],
    articulation: [['Staccato', 'Short and separated', 'staccato'], ['Legato', 'Smooth and connected', 'legato'], ['Accent (>)', 'Play with extra emphasis', 'accent'], ['Tenuto (–)', "Hold the note for its full value", 'tenuto'],
      ['Fermata', 'Hold the note longer than its value', 'fermata']],
    signs: [['Repeat sign', 'Go back and play the section again', 'repeat'], ['Da capo (D.C.)', 'Go back to the beginning', 'dc'], ['Dal segno (D.S.)', 'Go back to the sign', 'ds'], ['Fine', 'The end', 'fine'],
      ['Coda', 'A separate ending section', 'coda'], ['1st and 2nd endings', 'Play a different ending the second time', 'endings'], ['Tie', 'Join two notes of the same pitch into one longer sound', 'tie']],
  };
  // More terms for worksheets made since gv: 3 (older sheets keep the lists above, so their questions stay the same).
  // A fourth entry marks a term only players of that instrument need, left out of choir ("sing") sheets.
  const EXTRA = {
    dynamics: [['Pianississimo (ppp)', 'As soft as possible', ''], ['Fortississimo (fff)', 'As loud as possible', '']],
    tempo: [['Allegretto', 'A little slower than allegro', ''], ['Rubato', 'Flexible: speeding up and slowing down with feeling', '']],
    articulation: [['Pizzicato (pizz.)', 'Pluck the strings with your finger', '', 'inst'], ['Arco', 'Play with the bow', '', 'inst'], ['Con sordino', 'Play with a mute', '', 'inst'],
      ['Glissando (gliss.)', 'Slide from one note to the next', ''], ['Trill (tr)', 'Quickly alternate between two neighboring notes', ''], ['Vibrato', 'A small, quick wavering of the pitch', '']],
    signs: [['Double bar line', 'The end of a section', ''], ['Final bar line', 'The end of the piece', '']],
  };
  const TERMS3 = {}; Object.keys(TERMS).forEach(g => { TERMS3[g] = TERMS[g].concat(EXTRA[g] || []); });
  // Terms whose meanings could both fit one answer ("slow" is Adagio and, in a way, Largo): gv 3 never puts them in the same question.
  const CLASH = [['Fine', 'Final bar line', 'Double bar line'], ['Largo', 'Adagio'],['Tenuto (–)', 'Fermata'], ['Repeat sign', 'Da capo (D.C.)', 'Dal segno (D.S.)'], ['Coda', '1st and 2nd endings'],
    ['Pianissimo (pp)', 'Pianississimo (ppp)'], ['Fortissimo (ff)', 'Fortississimo (fff)'], ['Double bar line', 'Final bar line'], ['Tutti', 'Unison']];
  const clash = (a, b) => CLASH.some(g => g.includes(a) && g.includes(b));
  // Signs and symbols read oddly as "What does a repeat sign mean?"; these ask what they do.
  const ASK = { 'Repeat sign': 'What does a repeat sign tell you to do?', '1st and 2nd endings': 'What do 1st and 2nd endings tell you to do?', Tie: 'What does a tie do?',
    Coda: 'What is a coda?', 'Double bar line': 'What does a double bar line show?', 'Final bar line': 'What does a final bar line show?' };
  // Choirs can ask for singer wording ("Sing with extra emphasis"). Only the words change, never the random picks.
  const sung = s => s.replace(/\bplay\b/i, w => w[0] === 'P' ? 'Sing' : 'sing');
  function genTerms(r, o) {
    const groups = kindsOf(o, Object.keys(TERMS)), say = o.sing ? sung : s => s, v3 = o.gv >= 3;
    // gv 3: each group runs through all its terms before any repeats, and clashing terms stay out of each other's choices.
    const lists = {}, decks = {};
    const listOf = g => (lists[g] ||= (v3 ? TERMS3 : TERMS)[g].filter(x => !(v3 && o.sing && x[3])).map(x => [x[0], say(x[1]), x[2]]));
    return fill(o, 8, i => {
      const g = groups[i % groups.length], all = listOf(g), pick = v3 ? (decks[g] ||= K.deck(r, all))() : r.pick(all);
      const [term, meaning, mark] = pick, list = v3 ? all.filter(x => x === pick || !clash(x[0], term)) : all;
      // "What does it mean?" can show the symbol; "which one means…" can't, since the picture would give it away.
      const pic = o.pics && WS.markPicture ? WS.markPicture(mark) : null;
      if (r() < 0.5) return K.choice(r, ASK[term] || 'What does ' + term + ' mean?', meaning, list.map(x => x[1]), Object.assign({ explain: term + ': ' + meaning.toLowerCase() + '.' }, pic ? { notation: pic } : {}));
      return K.choice(r, 'Which one means “' + meaning.toLowerCase() + '”?', term, list.map(x => x[0]), { explain: term + ': ' + meaning.toLowerCase() + '.' });
    });
  }

  // ---------- voices and choir: SATB parts and where they sit on the page, which voice is higher, choral words.
  const VOICES = ['soprano', 'mezzo-soprano', 'alto', 'tenor', 'baritone', 'bass'];   // highest to lowest
  const VOICE_ORDER = 'From highest to lowest: soprano, mezzo-soprano, alto, tenor, baritone, bass.';
  // [question, right answer, the other choices, why]. The score questions say "open" or "closed" score,
  // since a tenor reads treble clef (with an 8) on a staff of their own but the bass-clef staff in a hymnal.
  const SATB = ['Soprano', 'Alto', 'Tenor', 'Bass'], CLEF_WORDS = ['Treble clef', 'Bass clef', 'Treble clef with a small 8 below', 'Alto clef'];
  const PAIRS = ['Soprano and alto', 'Tenor and bass', 'Alto and tenor', 'Soprano and bass'];
  const PARTS = [
    ['In SATB, what does the S stand for?', 'Soprano', SATB.concat('Solo'), 'SATB stands for soprano, alto, tenor and bass.'],
    ['In SATB, what does the A stand for?', 'Alto', SATB.concat('A cappella'), 'SATB stands for soprano, alto, tenor and bass.'],
    ['In SATB, what does the T stand for?', 'Tenor', SATB.concat('Tutti'), 'SATB stands for soprano, alto, tenor and bass.'],
    ['In SATB, what does the B stand for?', 'Bass', SATB.concat('Baritone'), 'SATB stands for soprano, alto, tenor and bass.'],
    ['In choir music, which order are the parts printed in, top to bottom?', 'Soprano, alto, tenor, bass', ['Alto, soprano, tenor, bass', 'Soprano, tenor, alto, bass', 'Bass, tenor, alto, soprano'], 'The highest part is on top: soprano, alto, tenor, bass.'],
    ['In open score, which clef does the soprano part read?', 'Treble clef', CLEF_WORDS, 'Sopranos read treble clef.'],
    ['In open score, which clef does the alto part read?', 'Treble clef', CLEF_WORDS, 'Altos read treble clef. (The alto clef is for violas, not alto singers.)'],
    ['In open score, which clef does the tenor part read?', 'Treble clef with a small 8 below', CLEF_WORDS, 'Tenors read treble clef with a small 8 below it: they sing an octave lower than written.'],
    ['In open score, which clef does the bass part read?', 'Bass clef', CLEF_WORDS, 'Basses read bass clef.'],
    ['What does a small 8 under a treble clef mean?', 'Sing an octave lower than written', ['Sing an octave higher than written', 'Sing 8 beats', 'Sing in 8 parts'], 'The 8 below the clef means the notes sound an octave lower than written.'],
    ['In closed score (two staves), which parts sing from the treble staff?', 'Soprano and alto', PAIRS, 'In closed score the treble staff holds soprano and alto; the bass staff holds tenor and bass.'],
    ['In closed score (two staves), which parts sing from the bass staff?', 'Tenor and bass', PAIRS, 'In closed score the treble staff holds soprano and alto; the bass staff holds tenor and bass.'],
    ['In closed score, which part sings the stems-up notes on the treble staff?', 'Soprano', SATB, 'Treble staff: soprano stems up, alto stems down. Bass staff: tenor stems up, bass stems down.'],
    ['In closed score, which part sings the stems-down notes on the treble staff?', 'Alto', SATB, 'Treble staff: soprano stems up, alto stems down. Bass staff: tenor stems up, bass stems down.'],
    ['In closed score, which part sings the stems-up notes on the bass staff?', 'Tenor', SATB, 'Treble staff: soprano stems up, alto stems down. Bass staff: tenor stems up, bass stems down.'],
    ['In closed score, which part sings the stems-down notes on the bass staff?', 'Bass', SATB, 'Treble staff: soprano stems up, alto stems down. Bass staff: tenor stems up, bass stems down.'],
  ];
  // [term, meaning]; no two meanings could fit the same term. (Fermata is left out: Musical terms already asks it.)
  const CHOIR_TERMS = [['A cappella', 'Singing with no instruments'], ['Unison', 'Everyone sings the same melody'], ['Divisi (div.)', 'One part splits into two or more parts'],
    ['Tutti', 'All voices come back in together'], ['Solo', 'One singer alone'], ['Descant', 'A higher melody sung above the tune'],
    ['Breath mark (,)', 'A place to take a breath'], ['Caesura (//)', 'A short, silent stop in the sound'], ['Staggered breathing', 'Singers breathe at different times so the sound never stops'],
    ['Round', 'The same melody started at different times'], ['Diction', 'Saying the words clearly'], ['Blend', 'Voices sounding as one, with no one sticking out']];
  // gv 3: the four "what does the S stand for" questions are dropped (the matching first letter gave them away), and
  // there are more parts questions and choir words. Older sheets keep the lists above.
  const PARTS3 = PARTS.slice(4).concat([
    ['Which of these is not one of the four SATB parts?', 'Baritone', ['Soprano', 'Alto', 'Tenor', 'Baritone'], 'SATB stands for soprano, alto, tenor and bass.'],
    ['Which of these is not one of the four SATB parts?', 'Mezzo-soprano', ['Alto', 'Tenor', 'Bass', 'Mezzo-soprano'], 'SATB stands for soprano, alto, tenor and bass.'],
    ['Which two parts are the highest voices in SATB?', 'Soprano and alto', PAIRS, 'From the top: soprano, alto, tenor, bass.'],
    ['Which two parts are the lowest voices in SATB?', 'Tenor and bass', PAIRS, 'From the top: soprano, alto, tenor, bass.'],
    ['In SATB, which part sits between alto and bass?', 'Tenor', SATB, 'From the top: soprano, alto, tenor, bass.'],
  ]);
  const CHOIR_TERMS3 = CHOIR_TERMS.concat([['Sotto voce', 'Very softly, in a hushed voice'], ['Vibrato', 'A small, quick wavering of the pitch'], ['Intonation', 'How well the notes are in tune'],
    ['Cutoff', 'The gesture that ends a note together'], ['Ostinato', 'A short pattern repeated over and over'], ['Harmony', 'Different notes sung together at the same time']]);
  function genVoices(r, o) {
    const kinds = kindsOf(o, ['parts', 'range', 'terms']), seen = new Set(), v3 = o.gv >= 3;
    const decks = v3 ? { parts: K.deck(r, PARTS3), terms: K.deck(r, CHOIR_TERMS3) } : null;
    let tries = 0;
    // The fact lists are short, so skip a question already asked; after 10 misses in a row, allow a repeat.
    return fill(o, 8, i => {
      // A choir word is the same fact asked either way round, so it's keyed by its explanation.
      const kind = kinds[i % kinds.length], q = voiceQuestion(r, kind, decks), key = kind === 'terms' ? q.explain : q.prompt + '|' + q.options[q.answer];
      if (seen.has(key) && ++tries < 10) return null;
      seen.add(key); tries = 0;
      return q;
    });
  }
  function voiceQuestion(r, kind, decks) {
    if (kind === 'parts') { const [q, right, all, why] = decks ? decks.parts() : r.pick(PARTS); return K.choice(r, q, right, all, { explain: why }); }
    if (kind === 'terms') {
      const pick = decks ? decks.terms() : r.pick(CHOIR_TERMS), [term, meaning] = pick, why = { explain: term + ': ' + meaning.toLowerCase() + '.' };
      const list = decks ? CHOIR_TERMS3.filter(x => x === pick || !clash(x[0], term)) : CHOIR_TERMS;
      if (r() < 0.5) return K.choice(r, 'What does ' + term + ' mean?', meaning, list.map(x => x[1]), why);
      return K.choice(r, 'Which one means “' + meaning.toLowerCase() + '”?', term, list.map(x => x[0]), why);
    }
    // range: the one voice between two others, or the highest/lowest of four.
    if (r() < 0.4) {
      const v = r.int(1, VOICES.length - 2);
      return K.choice(r, 'Which voice sits between ' + VOICES[v - 1] + ' and ' + VOICES[v + 1] + '?', K.cap(VOICES[v]), VOICES.map(K.cap), { explain: VOICE_ORDER });
    }
    const four = r.shuffle(VOICES.map((v, k) => k)).slice(0, 4), high = r() < 0.5, right = high ? Math.min(...four) : Math.max(...four);
    return K.choice(r, 'Which of these voices sings ' + (high ? 'highest' : 'lowest') + '?', K.cap(VOICES[right]), four.filter(k => k !== right).map(k => K.cap(VOICES[k])), { explain: VOICE_ORDER });
  }

  // ---------- instruments: [name, family, clef it usually reads, 'high' or 'low' if clearly at one end]
  // Only instruments whose lowest notes are far apart are compared, so "which is lowest" is never a close call.
  const INST = [['flute', 'Woodwind', 'Treble', 'high'], ['piccolo', 'Woodwind', 'Treble', 'high'], ['oboe', 'Woodwind', 'Treble', 'high'], ['clarinet', 'Woodwind', 'Treble', 'high'],
    ['bassoon', 'Woodwind', 'Bass', 'low'], ['alto saxophone', 'Woodwind', 'Treble', ''], ['tenor saxophone', 'Woodwind', 'Treble', ''], ['baritone saxophone', 'Woodwind', 'Treble', 'low'],
    ['trumpet', 'Brass', 'Treble', 'high'], ['French horn', 'Brass', 'Treble', ''], ['trombone', 'Brass', 'Bass', ''], ['tuba', 'Brass', 'Bass', 'low'],
    ['violin', 'Strings', 'Treble', 'high'], ['viola', 'Strings', 'Alto', ''], ['cello', 'Strings', 'Bass', 'low'], ['double bass', 'Strings', 'Bass', 'low'],
    ['snare drum', 'Percussion', '', ''], ['timpani', 'Percussion', 'Bass', ''], ['xylophone', 'Percussion', 'Treble', ''], ['bass drum', 'Percussion', '', '']];
  const a = name => /^[aeiou]/i.test(name) ? 'an ' : 'a ';
  // gv 3: more instruments; clefs only for instruments with one main clef (trombone, bassoon and cello also read tenor
  // clef, the horn also reads bass); and high or low worked out from real lowest and highest notes (MIDI numbers), so
  // the names no longer give it away (a "double bass" and a "bassoon" are low, but so are a tuba and a cello).
  const EXTRA_INST = [['euphonium', 'Brass', '', ''], ['cornet', 'Brass', 'Treble', ''], ['English horn', 'Woodwind', 'Treble', ''], ['bass clarinet', 'Woodwind', 'Treble', ''],
    ['recorder', 'Woodwind', 'Treble', ''], ['harp', 'Strings', '', ''], ['glockenspiel', 'Percussion', 'Treble', ''], ['marimba', 'Percussion', '', ''],
    ['tambourine', 'Percussion', '', ''], ['cymbals', 'Percussion', '', '']];
  const SEVERAL_CLEFS = ['trombone', 'bassoon', 'cello', 'French horn'];
  const RANGE = { piccolo: [74, 108], flute: [60, 96], oboe: [58, 91], clarinet: [50, 94], bassoon: [34, 75], 'alto saxophone': [49, 81], 'tenor saxophone': [44, 76], 'baritone saxophone': [36, 69],
    trumpet: [55, 82], 'French horn': [34, 77], trombone: [40, 72], tuba: [28, 65], violin: [55, 100], viola: [48, 88], cello: [36, 81], 'double bass': [28, 67], timpani: [40, 55], xylophone: [65, 108] };
  // Four instruments, one clearly the lowest (or highest) by at least a 4th.
  function rangeQuestion(r, low) {
    const at = low ? 0 : 1, sign = low ? 1 : -1;
    for (let t = 0; t < 40; t++) {
      const four = r.shuffle(Object.keys(RANGE)).slice(0, 4).sort((x, y) => sign * (RANGE[x][at] - RANGE[y][at]));
      if (sign * (RANGE[four[1]][at] - RANGE[four[0]][at]) < 5) continue;
      return K.choice(r, 'Which of these plays the ' + (low ? 'lowest' : 'highest') + ' notes?', K.cap(four[0]), four.slice(1).map(K.cap), { explain: 'The ' + four[0] + ' plays ' + (low ? 'lower' : 'higher') + ' than the others.' });
    }
    return null;
  }
  function genInstruments(r, o) {
    const kinds = kindsOf(o, ['family', 'clef', 'range']), v3 = o.gv >= 3, list = v3 ? INST.concat(EXTRA_INST) : INST;
    // gv 3: every family comes up before any repeats, and treble and bass more often than alto (only the viola reads it).
    const nextFam = v3 ? K.deck(r, ['Woodwind', 'Brass', 'Strings', 'Percussion']) : null, nextClef = v3 ? K.deck(r, ['Treble', 'Treble', 'Bass', 'Bass', 'Alto']) : null;
    return fill(o, 6, i => {
      const kind = kinds[i % kinds.length];
      if (kind === 'family') {
        const want = v3 && nextFam(), [name, fam] = v3 ? r.pick(list.filter(x => x[1] === want)) : r.pick(INST), adj = fam === 'Strings' ? 'string' : fam.toLowerCase();
        return K.choice(r, 'Which instrument family is the ' + name + ' in?', fam, ['Woodwind', 'Brass', 'Strings', 'Percussion'], { explain: 'The ' + name + ' is ' + a(adj) + adj + ' instrument.' });
      }
      if (kind === 'clef') {
        const want = v3 && nextClef(), [name, , clef] = v3 ? r.pick(list.filter(x => x[2] === want && !SEVERAL_CLEFS.includes(x[0]))) : r.pick(INST.filter(x => x[2]));
        return K.choice(r, 'Which clef does the ' + name + ' usually read?', clef, ['Treble', 'Bass', 'Alto', 'Tenor'], { explain: 'The ' + name + ' usually reads ' + clef.toLowerCase() + ' clef.' });
      }
      const low = r() < 0.5;
      if (v3) return rangeQuestion(r, low);
      const ends = t => INST.filter(x => x[3] === t).map(x => x[0]);
      const right = K.cap(r.pick(ends(low ? 'low' : 'high'))), wrongs = r.shuffle(ends(low ? 'high' : 'low')).slice(0, 3).map(K.cap);
      return K.choice(r, 'Which of these plays the ' + (low ? 'lowest' : 'highest') + ' notes?', right, wrongs, { explain: 'The ' + right.toLowerCase() + ' plays ' + (low ? 'lower' : 'higher') + ' than the others.' });
    });
  }

  // ---------- transposing instruments. Each sounds lower than written by [letters, half steps] (note names
  // only, so the tenor and bari sax's extra octave doesn't change the answer; their explanations say it).
  const TRANS = { bb: [[['B♭ clarinet', 'a major 2nd'], ['B♭ trumpet', 'a major 2nd'], ['tenor saxophone', 'an octave and a major 2nd']], 1, 2],
    eb: [[['alto saxophone', 'a major 6th'], ['baritone saxophone', 'an octave and a major 6th']], 5, 9], f: [[['French horn', 'a perfect 5th']], 4, 7] };
  function genTranspose(r, o) {
    const insts = o.insts && o.insts.length ? o.insts : Object.keys(TRANS), kinds = kindsOf(o, ['concert', 'written', 'key']);
    const v3 = o.gv >= 3, nextInst = v3 ? K.deck(r, insts) : () => r.pick(insts);   // gv 3: each kind of instrument before any repeats
    return fill(o, 6, i => {
      const t = TRANS[nextInst()], [name, gap] = r.pick(t[0]), [, steps, semis] = t, kind = kinds[i % kinds.length];
      const down = n => WS.above(n, -steps, -semis), upTo = n => WS.above(n, steps, semis);
      // Wrong answers never sound the same as the right one (no enharmonic look-alikes).
      const pick = (right, cands) => cands.filter(x => x && WS.pc(x) !== WS.pc(right)).map(WS.name);
      if (kind === 'key') {
        const f = r.int(-4, 3), concert = WS.keyOf(f, false), c = { l: concert[0], acc: concert.length > 1 ? (concert[1] === '#' ? 1 : -1) : 0, oct: 4 };
        const w = upTo(c);
        if (!w || !WS.MAJOR_KEYS.includes(WS.name(w))) return null;
        const wrongs = [c, down(c), WS.above(c, 2, 4), WS.above(c, 4, 7), WS.above(c, 3, 5)].filter(x => x && WS.MAJOR_KEYS.includes(WS.name(x)));
        return K.choice(r, 'The band plays in concert ' + concert + ' major. What key is the ' + name + ' part in?', WS.name(w) + ' major', pick(w, wrongs).map(s => s + ' major'),
          { explain: 'The ' + name + ' sounds ' + gap + ' lower than written, so its part is written ' + gap + ' higher: ' + WS.name(w) + ' major.' });
      }
      const n = K.fromAbs(r.int(K.abs('C', 4), K.abs('C', 5)));
      if (r() < 0.3) n.acc = v3 ? K.pickAcc(r, n) : r.pick([-1, 1]);
      if (kind === 'concert') {
        const s = down(n);
        if (!s) return null;
        return K.choice(r, 'The ' + name + ' reads this note. Which note name do you hear?', WS.name(s), pick(s, [n, upTo(n), WS.above(n, -1, -2), WS.above(n, -2, -3), WS.above(n, -4, -7), WS.above(n, -5, -9)]),
          { notation: { clef: 'treble', notes: [[n]] }, explain: 'The ' + name + ' sounds ' + gap + ' lower than written: ' + WS.name(n) + ' sounds ' + WS.name(s) + '.' });
      }
      const w = upTo(n);
      if (!w) return null;
      return K.choice(r, 'This is the note you want to hear. Which note name does the ' + name + ' read?', WS.name(w), pick(w, [n, down(n), WS.above(n, 1, 2), WS.above(n, 2, 3), WS.above(n, 4, 7), WS.above(n, 5, 9)]),
        { notation: { clef: 'treble', notes: [[n]] }, explain: 'The ' + name + ' reads ' + gap + ' higher than concert pitch: concert ' + WS.name(n) + ' is written ' + WS.name(w) + '.' });
    });
  }

  Object.assign(WS.GENS, { terms: genTerms, voices: genVoices, instruments: genInstruments, transposition: genTranspose });
  WS.TERMS = TERMS;   // read (never changed) by the builder's Fill in wrong answers (ws-suggest.js) and the Vocab games cards; the gv 3 extras stay worksheet-only
  Object.assign(WS.GEN_INFO, {
    terms: { group: 'Terms and symbols', label: 'Musical terms', blurb: 'Dynamics, tempo, articulation, repeats and road signs.', opts: { count: 8, pics: true } },
    voices: { group: 'Terms and symbols', label: 'Voices and choir', blurb: 'SATB parts and their staves, high and low voices, choir words.', opts: { count: 8 } },
    instruments: { group: 'Instruments', label: 'Instrument families and ranges', blurb: 'Families, which clef each reads, and high or low.', opts: { count: 6 } },
    transposition: { group: 'Instruments', label: 'Transposing instruments', blurb: 'Written vs concert pitch for B♭, E♭ and F instruments.', opts: { count: 6 } },
  });
  Object.assign(WS.GEN_FIELDS, {
    terms: [{ k: 'kinds', label: 'Topics', multi: [['dynamics', 'Dynamics'], ['tempo', 'Tempo'], ['articulation', 'Articulation'], ['signs', 'Repeats and road signs']] },
      { k: 'pics', label: 'Show the symbol on the music' }, { k: 'sing', label: 'Say “sing” instead of “play” (for choirs)' }],
    voices: [{ k: 'kinds', label: 'Questions', multi: [['parts', 'SATB parts and staves'], ['range', 'Higher or lower voice'], ['terms', 'Choir words']] }],
    instruments: [{ k: 'kinds', label: 'Questions', multi: [['family', 'Instrument family'], ['clef', 'Which clef'], ['range', 'Highest or lowest']] }],
    transposition: [{ k: 'kinds', label: 'Questions', multi: [['concert', 'Written to concert'], ['written', 'Concert to written'], ['key', 'Key of the part']] },
      { k: 'insts', label: 'Instruments', multi: [['bb', 'B♭ (clarinet, trumpet, tenor sax)'], ['eb', 'E♭ (alto and bari sax)'], ['f', 'F horn']] }],
  });
})();
