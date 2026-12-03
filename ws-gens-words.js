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
  // Choirs can ask for singer wording ("Sing with extra emphasis"). Only the words change, never the random picks.
  const sung = s => s.replace(/\bplay\b/i, w => w[0] === 'P' ? 'Sing' : 'sing');
  function genTerms(r, o) {
    const groups = kindsOf(o, Object.keys(TERMS)), say = o.sing ? sung : s => s;
    return fill(o, 8, i => {
      const list = TERMS[groups[i % groups.length]].map(x => [x[0], say(x[1]), x[2]]), [term, meaning, mark] = r.pick(list);
      // "What does it mean?" can show the symbol; "which one means…" can't, since the picture would give it away.
      const pic = o.pics && WS.markPicture ? WS.markPicture(mark) : null;
      if (r() < 0.5) return K.choice(r, 'What does ' + term + ' mean?', meaning, list.map(x => x[1]), Object.assign({ explain: term + ': ' + meaning.toLowerCase() + '.' }, pic ? { notation: pic } : {}));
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
    ['In open score (each part on its own staff), which clef does the soprano part use?', 'Treble clef', CLEF_WORDS, 'Sopranos read treble clef.'],
    ['In open score (each part on its own staff), which clef does the alto part use?', 'Treble clef', CLEF_WORDS, 'Altos read treble clef. (The alto clef is for violas, not alto singers.)'],
    ['In open score (each part on its own staff), which clef does the tenor part use?', 'Treble clef with a small 8 below', CLEF_WORDS, 'Tenors read treble clef with a small 8 below it: they sing an octave lower than written.'],
    ['In open score (each part on its own staff), which clef does the bass part use?', 'Bass clef', CLEF_WORDS, 'Basses read bass clef.'],
    ['What does the small 8 under a tenor’s treble clef mean?', 'Sing an octave lower than written', ['Sing an octave higher than written', 'Sing 8 beats', 'Sing in 8 parts'], 'The 8 below the clef means the notes sound an octave lower than written.'],
    ['In closed score (two staves, like a hymnal), which parts sing from the treble staff?', 'Soprano and alto', PAIRS, 'In closed score the treble staff holds soprano and alto; the bass staff holds tenor and bass.'],
    ['In closed score (two staves, like a hymnal), which parts sing from the bass staff?', 'Tenor and bass', PAIRS, 'In closed score the treble staff holds soprano and alto; the bass staff holds tenor and bass.'],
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
  function genVoices(r, o) {
    const kinds = kindsOf(o, ['parts', 'range', 'terms']), seen = new Set();
    let tries = 0;
    // The fact lists are short, so skip a question already asked; after 10 misses in a row, allow a repeat.
    return fill(o, 8, i => {
      // A choir word is the same fact asked either way round, so it's keyed by its explanation.
      const kind = kinds[i % kinds.length], q = voiceQuestion(r, kind), key = kind === 'terms' ? q.explain : q.prompt + '|' + q.options[q.answer];
      if (seen.has(key) && ++tries < 10) return null;
      seen.add(key); tries = 0;
      return q;
    });
  }
  function voiceQuestion(r, kind) {
    if (kind === 'parts') { const [q, right, all, why] = r.pick(PARTS); return K.choice(r, q, right, all, { explain: why }); }
    if (kind === 'terms') {
      const [term, meaning] = r.pick(CHOIR_TERMS), why = { explain: term + ': ' + meaning.toLowerCase() + '.' };
      if (r() < 0.5) return K.choice(r, 'What does ' + term + ' mean?', meaning, CHOIR_TERMS.map(x => x[1]), why);
      return K.choice(r, 'Which one means “' + meaning.toLowerCase() + '”?', term, CHOIR_TERMS.map(x => x[0]), why);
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
  function genInstruments(r, o) {
    const kinds = kindsOf(o, ['family', 'clef', 'range']);
    return fill(o, 6, i => {
      const kind = kinds[i % kinds.length];
      if (kind === 'family') {
        const [name, fam] = r.pick(INST), adj = fam === 'Strings' ? 'string' : fam.toLowerCase();
        return K.choice(r, 'Which instrument family is the ' + name + ' in?', fam, ['Woodwind', 'Brass', 'Strings', 'Percussion'], { explain: 'The ' + name + ' is ' + a(adj) + adj + ' instrument.' });
      }
      if (kind === 'clef') {
        const [name, , clef] = r.pick(INST.filter(x => x[2]));
        return K.choice(r, 'Which clef does the ' + name + ' usually read?', clef, ['Treble', 'Bass', 'Alto', 'Tenor'], { explain: 'The ' + name + ' usually reads ' + clef.toLowerCase() + ' clef.' });
      }
      const low = r() < 0.5, ends = t => INST.filter(x => x[3] === t).map(x => x[0]);
      const right = K.cap(r.pick(ends(low ? 'low' : 'high'))), wrongs = r.shuffle(ends(low ? 'high' : 'low')).slice(0, 3).map(K.cap);
      return K.choice(r, 'Which of these instruments can play the ' + (low ? 'lowest' : 'highest') + ' notes?', right, wrongs, { explain: 'The ' + right.toLowerCase() + ' plays ' + (low ? 'lower' : 'higher') + ' than the others.' });
    });
  }

  // ---------- transposing instruments. Each sounds lower than written by [letters, half steps] (note names
  // only, so the tenor and bari sax's extra octave doesn't change the answer; their explanations say it).
  const TRANS = { bb: [[['B♭ clarinet', 'a major 2nd'], ['B♭ trumpet', 'a major 2nd'], ['tenor saxophone', 'an octave and a major 2nd']], 1, 2],
    eb: [[['alto saxophone', 'a major 6th'], ['baritone saxophone', 'an octave and a major 6th']], 5, 9], f: [[['French horn', 'a perfect 5th']], 4, 7] };
  function genTranspose(r, o) {
    const insts = o.insts && o.insts.length ? o.insts : Object.keys(TRANS), kinds = kindsOf(o, ['concert', 'written', 'key']);
    return fill(o, 6, i => {
      const t = TRANS[r.pick(insts)], [name, gap] = r.pick(t[0]), [, steps, semis] = t, kind = kinds[i % kinds.length];
      const down = n => WS.above(n, -steps, -semis), upTo = n => WS.above(n, steps, semis);
      // Wrong answers never sound the same as the right one (no enharmonic look-alikes).
      const pick = (right, cands) => cands.filter(x => x && WS.pc(x) !== WS.pc(right)).map(WS.name);
      if (kind === 'key') {
        const f = r.int(-4, 3), concert = WS.keyOf(f, false), c = { l: concert[0], acc: concert.length > 1 ? (concert[1] === '#' ? 1 : -1) : 0, oct: 4 };
        const w = upTo(c);
        if (!w || !WS.MAJOR_KEYS.includes(WS.name(w))) return null;
        const wrongs = [c, down(c), WS.above(c, 2, 4), WS.above(c, 4, 7), WS.above(c, 3, 5)].filter(x => x && WS.MAJOR_KEYS.includes(WS.name(x)));
        return K.choice(r, 'The band plays a piece in concert ' + concert + ' major. What key is the ' + name + ' part written in?', WS.name(w) + ' major', pick(w, wrongs).map(s => s + ' major'),
          { explain: 'The ' + name + ' sounds ' + gap + ' lower than written, so its part is written ' + gap + ' higher: ' + WS.name(w) + ' major.' });
      }
      const n = K.fromAbs(r.int(K.abs('C', 4), K.abs('C', 5)));
      if (r() < 0.3) n.acc = r.pick([-1, 1]);
      if (kind === 'concert') {
        const s = down(n);
        if (!s) return null;
        return K.choice(r, 'The ' + name + ' plays this written note. What concert pitch sounds?', WS.name(s), pick(s, [n, upTo(n), WS.above(n, -1, -2), WS.above(n, -2, -3), WS.above(n, -4, -7), WS.above(n, -5, -9)]),
          { notation: { clef: 'treble', notes: [[n]] }, explain: 'The ' + name + ' sounds ' + gap + ' lower than written: ' + WS.name(n) + ' sounds ' + WS.name(s) + '.' });
      }
      const w = upTo(n);
      if (!w) return null;
      return K.choice(r, 'This is a concert pitch. What written note does the ' + name + ' play to sound it?', WS.name(w), pick(w, [n, down(n), WS.above(n, 1, 2), WS.above(n, 2, 3), WS.above(n, 4, 7), WS.above(n, 5, 9)]),
        { notation: { clef: 'treble', notes: [[n]] }, explain: 'The ' + name + ' reads ' + gap + ' higher than concert pitch: concert ' + WS.name(n) + ' is written ' + WS.name(w) + '.' });
    });
  }

  Object.assign(WS.GENS, { terms: genTerms, voices: genVoices, instruments: genInstruments, transposition: genTranspose });
  WS.TERMS = TERMS;   // read (never changed) by the builder's Fill in wrong answers (ws-suggest.js)
  Object.assign(WS.GEN_INFO, {
    terms: { group: 'Terms and symbols', label: 'Musical terms', blurb: 'Dynamics, tempo, articulation and road-map signs.', opts: { count: 8, pics: true } },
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
