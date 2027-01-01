'use strict';
/* Worksheet builder: "Fill in wrong answers" for the teacher's own pick-one questions. Works on this device, with no
   internet and nothing sent anywhere. It looks at the right answer (or the symbol in the question) and finds
   wrong answers of the same kind: other symbols in its group, other terms from the Musical terms lists, nearby
   note names, intervals, keys, numbers, or a word from a known family (Major / Minor / Diminished…).
   WS.suggest(block, r) answers { right, wrongs } (right is filled in only when the teacher left it empty),
   { need: 'answer' } when there's nothing to go on, or null when it doesn't recognise the answer. */
var WS = globalThis.WS || (globalThis.WS = {});

WS.suggest = (() => {
  // Families of answers where any member makes a fair wrong answer for another.
  const FAMILIES = [
    ['Major', 'Minor', 'Diminished', 'Augmented'],
    ['Major', 'Minor', 'Harmonic minor', 'Melodic minor', 'Natural minor', 'Chromatic'],
    ['Root position', 'First inversion', 'Second inversion', 'Third inversion'],
    ['Treble', 'Bass', 'Alto', 'Tenor'], ['Treble clef', 'Bass clef', 'Alto clef', 'Tenor clef'],
    ['Woodwind', 'Brass', 'Strings', 'Percussion'],
    ['Soprano', 'Alto', 'Tenor', 'Bass'],
    ['Tonic', 'Supertonic', 'Mediant', 'Subdominant', 'Dominant', 'Submediant', 'Leading tone'],
    ['do', 're', 'mi', 'fa', 'sol', 'la', 'ti'],
    ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii°'],
    ['Authentic', 'Plagal', 'Half', 'Deceptive'], ['Authentic cadence', 'Plagal cadence', 'Half cadence', 'Deceptive cadence'],
    ['2/4', '3/4', '4/4', '2/2', '3/8', '6/8', '9/8', '12/8'],
    ['Simple duple', 'Simple triple', 'Simple quadruple', 'Compound duple', 'Compound triple', 'Compound quadruple'],
    ['Whole note', 'Half note', 'Quarter note', 'Eighth note', 'Sixteenth note', 'Dotted half note', 'Dotted quarter note'],
    ['Whole rest', 'Half rest', 'Quarter rest', 'Eighth rest', 'Sixteenth rest'],
    ['Sharp', 'Flat', 'Natural', 'Double sharp', 'Double flat'],
    ['Half step', 'Whole step'], ['Unison', 'Octave', 'Fifth', 'Fourth', 'Third'],
    ['Perfect', 'Major', 'Minor', 'Augmented', 'Diminished'],
    ['Measure', 'Bar line', 'Staff', 'Clef', 'Time signature', 'Key signature', 'Ledger line'],
    ['Melody', 'Harmony', 'Rhythm', 'Tempo', 'Dynamics', 'Timbre', 'Form', 'Texture'],
    ['Monophonic', 'Homophonic', 'Polyphonic', 'Heterophonic'],
    ['Binary', 'Ternary', 'Rondo', 'Theme and variations', 'Strophic', 'Through-composed'],
    ['Baroque', 'Classical', 'Romantic', 'Renaissance', 'Medieval', '20th century'],
  ];
  const INTERVALS = ['P1', 'm2', 'M2', 'm3', 'M3', 'P4', 'P5', 'm6', 'M6', 'm7', 'M7', 'P8'];
  const ROMAN = ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii°'];
  const low = s => String(s).trim().toLowerCase();
  // Match the teacher's style: an answer typed in lower case gets lower-case choices ("forte" gets "piano";
  // "3/4 time" leaves "Cut time" alone). Not where capitals carry the meaning: M3 / m3, IV / iv.
  const caseMatters = a => INTERVALS.includes(a.trim()) || ROMAN.includes(a.trim());
  const styleLike = (a, list) => /^[a-z]/.test(a.trim()) && !caseMatters(a) ? list.map(s => s.toLowerCase()) : list;
  const others = (a, list) => list.filter(s => low(s) !== low(a));
  // No choice twice, and never the right answer itself (capitals only count where they carry the meaning).
  const unique = (a, list) => {
    const k = s => caseMatters(a) ? String(s).trim() : low(s), seen = new Set([k(a)]);
    return list.filter(s => !seen.has(k(s)) && seen.add(k(s)));
  };

  // Terms match by the whole term, or by the word before the brackets ("forte" for "Forte (f)").
  const termForms = t => [t, t.replace(/\s*\(.*\)$/, '')].concat((/\((.+)\)/.exec(t) || [])[1] || []).map(low);
  function fromTerms(a) {
    for (const list of Object.values(WS.TERMS || {})) {
      const term = list.find(x => termForms(x[0]).includes(low(a)));
      // Leave out the matched term itself in every form: "pp" must not get "Pianissimo".
      if (term) {
        const bare = low(term[0]) !== low(a);   // they typed "forte", so offer "piano", not "Piano (p)"
        return list.filter(x => x !== term).map(x => bare ? x[0].replace(/\s*\(.*\)$/, '') : x[0]);
      }
      const meant = list.find(x => low(x[1]) === low(a));
      if (meant) return list.filter(x => x !== meant).map(x => x[1]);
    }
    return null;
  }

  function noteNames(a) {
    const m = /^([A-Ga-g])([#b♯♭]?)$/.exec(a.trim());
    if (!m) return null;
    const L = m[1].toUpperCase(), acc = m[2] ? (/[#♯]/.test(m[2]) ? 1 : -1) : 0, i = WS.LETTERS.indexOf(L);
    const sym = m[2] && /[♯♭]/.test(m[2]);
    const nm = (l, ac) => l + (ac > 0 ? (sym ? '♯' : '#') : ac < 0 ? (sym ? '♭' : 'b') : '');
    const near = [nm(L, acc === 0 ? 1 : 0), nm(L, acc === 0 ? -1 : -acc), nm(WS.LETTERS[(i + 1) % 7], acc), nm(WS.LETTERS[(i + 6) % 7], acc), nm(WS.LETTERS[(i + 2) % 7], acc)];
    return others(nm(L, acc), near);
  }

  function keys(a) {
    const m = /^([A-Ga-g])([#b♯♭]?)\s+(major|minor)$/i.exec(a.trim());
    if (!m) return null;
    const minor = /minor/i.test(m[3]), name = m[1].toUpperCase() +(m[2] ? (/[#♯]/.test(m[2]) ? '#' : 'b') : '');
    const list = minor ? WS.MINOR_KEYS : WS.MAJOR_KEYS, f = list.indexOf(name);
    if (f < 0) return null;
    const word = minor ? m[3] : m[3], other = minor ? 'major' : 'minor', cap = s => /^[A-Z]/.test(m[3]) ? s[0].toUpperCase() + s.slice(1) : s;
    const show = (k, w) => WS.show(k) + ' ' + w;
    const near = [list[f + 1], list[f - 1], list[f + 2], list[f - 2]].filter(Boolean).map(k => show(k, word));
    near.push(show(name, cap(other)), show((minor ? WS.MAJOR_KEYS : WS.MINOR_KEYS)[f], cap(other)));   // parallel and relative
    return others(show(name, word), near);
  }

  function numbers(a) {
    if (!/^\d+(\.\d+)?$/.test(a.trim())) return null;
    const n = Number(a), fmt = x => String(Math.round(x * 100) / 100);
    return others(a, [n + 1, n - 1, n * 2, n / 2, n + 2, n + 0.5].filter(x => x > 0).map(fmt));
  }

  // The symbol bank: a symbol answer gets other symbols from its group; a symbol's name gets other names.
  function fromSymbols(a) {
    const S = WS.symbols;
    if (!S || !S.about) return null;
    const chars = S.parts(a.trim());
    // Leave out the matched symbol itself: "D.S. (dal segno)" must not get "Dal segno".
    if (chars.length === 1 && S.isSym(chars[0])) { const s = S.about(chars[0]); return s ? S.group(s.group).filter(x => x !== s).map(x => x.c) : null; }
    const s = S.byName(a);
    return s ? S.group(s.group).filter(x => x !== s).map(x => x.name) : null;
  }

  function wrongsFor(a, b) {
    const fam = FAMILIES.find(f => f.some(s => low(s) === low(a)));
    const iv = INTERVALS.includes(a.trim()) ? INTERVALS : null;   // unique() below takes out the answer itself (m3, not M3)
    const hasDynSym = b && WS.symbols && WS.symbols.about && WS.symbols.parts(b.symbols || '').some(ch => WS.symbols.about(ch)?.group === 'Dynamics');
    const dynCtx = b && (hasDynSym || /\b(dynamic|loud|soft|forte|piano|volume|term|symbol|mean|marking|italic)\b/i.test(b.prompt || ''));
    const noteCtx = b && /\b(note|pitch|staff|clef|line|space|enharmonic|tonic|root)\b/i.test(b.prompt || '');
    const isUpperNote = /^[A-G]([#b♯♭])?$/.test(a.trim());
    const got = fromSymbols(a)
      || ((isUpperNote || noteCtx) && !dynCtx ? noteNames(a) || fromTerms(a) : fromTerms(a) || noteNames(a))
      || keys(a) || iv || numbers(a) || fam;
    const list = got ? unique(a, styleLike(a, got)) : [];
    return list.length ? list : null;
  }

  return (b, r) => {
    let right = String((b.options || [])[b.answer] || '').trim(), filled = '';
    // No right answer yet: use the symbol the question shows ("What is this?" under a quarter rest).
    if (!right) {
      const S = WS.symbols, c = S && S.about ? S.parts((b.symbols || '') + (b.prompt || '')).find(ch => S.isSym(ch) && S.about(ch)) : null;
      if (!c) return { need: 'answer' };
      right = filled = S.about(c).name;
    }
    const wrongs = wrongsFor(right, b);
    if (!wrongs) return null;
    // same(x, y): whether two choices count as the same answer (m3 and M3 don't), for checking typed choices.
    const k = s => caseMatters(right) ? String(s).trim() : low(s);
    return { right: filled, wrongs: r.shuffle(wrongs), same: (x, y) => k(x) === k(y) };
  };
})();
