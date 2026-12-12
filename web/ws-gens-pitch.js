'use strict';
/* Worksheet question sets about pitch, keys and chords: scale degrees, scales, relative and parallel keys,
   the circle of fifths, enharmonics, reading other clefs, inversions, seventh chords, Roman numerals, cadences.
   Loaded after ws-gens.js (it uses WS.genKit). Answers are spelled from the music rules (WS.above walks up by
   letter and half step), never typed into a table, so a key or chord can't be misspelled by hand. */
var WS = globalThis.WS || (globalThis.WS = {});
(() => {
  const K = WS.genKit;
  const MAJ = [0, 2, 4, 5, 7, 9, 11], NAT = [0, 2, 3, 5, 7, 8, 10], HARM = [0, 2, 3, 5, 7, 8, 11], MEL = [0, 2, 3, 5, 7, 9, 11];
  const parse = s => ({ l: s[0], acc: s.length > 1 ? (s[1] === '#' ? 1 : -1) : 0 });
  const lowAbs = clef => { const lo = WS.CLEF_RANGE[clef][0]; return K.abs(lo[0], lo[1]); };
  // Put a letter low on the staff (from two steps under the bottom line), so a scale or chord above it still fits.
  const place = (n, clef) => ({ l: n.l, acc: n.acc, oct: Math.ceil((lowAbs(clef) - 2 - WS.LETTERS.indexOf(n.l)) / 7) });
  // Move a chord down an octave when it would sit high above the staff.
  const fit = (ch, clef) => K.abs(ch[0].l, ch[0].oct) > lowAbs(clef) + 4 ? ch.map(n => ({ l: n.l, acc: n.acc, oct: n.oct - 1 })) : ch;
  const up = n => ({ l: n.l, acc: n.acc, oct: n.oct + 1 });
  // A scale's 8 notes (with the top tonic), or null if a note would need a double sharp or flat.
  const scale = (tonic, steps) => { const s = steps.map((x, i) => WS.above(tonic, i, x)); return s.every(Boolean) ? s.concat([up(tonic)]) : null; };
  const names = ns => ns.map(WS.name).join(' ');
  const keyWords = (f, minor) => f >= -7 && f <= 7 ? WS.keyOf(f, minor) + (minor ? ' minor' : ' major') : null;
  const maxAcc = o => Math.max(1, Math.min(7, o.maxAccidentals || 4));
  // The key signature for a question: the teacher's chosen key, or any key up to the most sharps or flats.
  // (A set with no key chosen draws from the random numbers exactly as before, so its questions don't change.)
  const keyFifths = (r, o, max) => WS.MAJOR_KEYS.includes(o.key) ? WS.MAJOR_KEYS.indexOf(o.key) - 7 : r.int(-max, max);
  const kindsOf = K.kinds;
  // Most sets loop until they have enough questions, skipping the rare pick that can't be spelled simply.
  const fill = (o, d, make) => { const out = [], n = K.count(o, d); for (let t = 0; out.length < n && t < n * 30; t++) { const q = make(out.length); if (q) out.push(q); } return out; };

  // ---------- scale degrees and solfège
  const SOLFEGE = ['Do', 'Re', 'Mi', 'Fa', 'Sol', 'La', 'Ti'];
  const LA_MINOR = ['La', 'Ti', 'Do', 'Re', 'Mi', 'Fa', 'Sol'];   // la-based minor: the minor scale starts on la
  function genDegrees(r, o) {
    const kinds = kindsOf(o, ['note', 'number', 'solfege']), max = maxAcc(o);
    return fill(o, 6, i => {
      // "Minor keys only" skips the coin flip; without it the draws are exactly as before.
      const f = keyFifths(r, o, max), minor = o.minorOnly ? true : !!o.minor && r() < 0.5, clef = K.clefFor(r, o), tName = WS.keyOf(f, minor);
      const la = minor && o.minorSol === 'la', syl = la ? LA_MINOR : SOLFEGE;
      let kind = kinds[i % kinds.length];
      if (kind === 'solfege' && minor && !la) kind = 'number';   // movable-do in minor varies by school, so minor keys get numbers unless la-based is chosen
      const sc = scale(place(parse(tName), clef), minor ? NAT : MAJ), key = keyWords(f, minor);
      if (!sc) return null;
      // "Do to sol only" (upTo 5) keeps beginners on the first five notes; the whole scale draws exactly as before.
      const n = o.upTo === 5 ? 5 : 7, d = r.int(kind === 'note' ? 1 : 0, n - 1), note = sc[d];
      if (kind === 'note') {
        return K.choice(r, 'In ' + key + ', which note is scale degree ' + (d + 1) + (minor && !la ? '' : ' (' + syl[d].toLowerCase() + ')') + '?', WS.name(note), sc.slice(0, n).map(WS.name),
          { notation: { clef, keySig: WS.keyOf(f, false), notes: [] }, explain: 'The ' + key + ' scale is ' + names(sc.slice(0, 7)) + '; degree ' + (d + 1) + ' is ' + WS.name(note) + '.' });
      }
      const right = kind === 'number' ? String(d + 1) : syl[d], all = (kind === 'number' ? ['1', '2', '3', '4', '5', '6', '7'] : syl).slice(0, n);
      return K.choice(r, 'In ' + key + ', which ' + (kind === 'number' ? 'scale degree' : 'solfège syllable') + ' is this note?', right, all,
        { notation: { clef, keySig: WS.keyOf(f, false), notes: [[note]] }, explain: WS.name(note) + ' is degree ' + (d + 1) + (minor && !la ? '' : ' (' + syl[d].toLowerCase() + ')') + ' in ' + key + (la ? ', where ' + WS.name(sc[0]) + ' is la' : '') + '.' });
    });
  }

  // ---------- major and minor scales: name one from the staff, or pick its spelling
  const FORMS = { major: [MAJ, 'major', false], natural: [NAT, 'natural minor', true], harmonic: [HARM, 'harmonic minor', true], melodic: [MEL, 'melodic minor', true] };
  function genScales(r, o) {
    const forms = o.forms && o.forms.length ? o.forms : ['major', 'natural', 'harmonic'], kinds = kindsOf(o, ['identify', 'spell']), max = maxAcc(o), v3 = o.gv >= 3;
    // gv 3: every form and every key comes up before any repeats.
    const nextForm = v3 ? K.deck(r, forms) : () => r.pick(forms), nextF = v3 ? K.deck(r, Array.from({ length: 2 * max + 1 }, (_, k) => k - max)) : () => r.int(-max, max);
    return fill(o, 6, i => {
      const form = nextForm(), [steps, word, minor] = FORMS[form], f = nextF(), clef = K.clefFor(r, o), tName = WS.keyOf(f, minor);
      const sc = scale(place(parse(tName), clef), steps), right = tName + ' ' + word;
      if (!sc) { if (v3) { nextForm.back(form); nextF.back(f); } return null; }
      if (kinds[i % kinds.length] === 'identify') {
        // Wrong answers: the same starting note in another form (only real keys), and the keys next door.
        const same = Object.keys(FORMS).filter(k => k !== form && (FORMS[k][2] ? WS.MINOR_KEYS : WS.MAJOR_KEYS).includes(tName)).map(k => tName + ' ' + FORMS[k][1]);
        const near = [f - 1, f + 1, f + 2, f - 2].filter(x => x >= -7 && x <= 7).map(x => WS.keyOf(x, minor) + ' ' + word);
        return K.choice(r, 'Which scale is this?', right, same.concat(near), { notation: { clef, notes: sc.map(n => [n]), durs: sc.map(() => 'q') }, explain: 'It is ' + right + ': ' + names(sc.slice(0, 7)) + '.' });
      }
      // Wrong answers: the right spelling with one note (not the first) moved a half step.
      let wrongs = r.shuffle([1, 2, 3, 4, 5, 6]).map(k => { const m = sc.slice(0, 7).map(n => Object.assign({}, n)); m[k].acc += m[k].acc ? -m[k].acc : r.pick([-1, 1]); return names(m); });
      if (v3) {
        // Four near-copies of one spelling give it away: the right one is the one closest to all the others. So the
        // copies cluster around a "hub" that is the right spelling only one time in four; otherwise it is a wrong one.
        const base = sc.slice(0, 7), order = r.shuffle([1, 2, 3, 4, 5, 6]), hubIsRight = r() < 0.25;
        const tweak = (ns, k) => ns.map((n, j) => j !== k ? n : Object.assign({}, n, { acc: n.acc ? 0 : r.pick([-1, 1]) }));
        const hub = hubIsRight ? base : tweak(base, order[0]);
        wrongs = (hubIsRight ? [tweak(base, order[0]), tweak(base, order[1]), tweak(base, order[2])] : [hub, tweak(hub, order[1]), tweak(hub, order[2])]).map(names);
      }
      return K.choice(r, 'Which notes spell the ' + right + ' scale?', names(sc.slice(0, 7)), wrongs, { explain: right + ': ' + names(sc.slice(0, 7)) + '.' });
    });
  }

  // ---------- relative and parallel keys
  function genRelKeys(r, o) {
    const kinds = kindsOf(o, ['relative', 'parallel']), max = maxAcc(o);
    return fill(o, 6, i => {
      const f = r.int(-max, max), fromMinor = r() < 0.5, toMinor = !fromMinor, from = keyWords(f, fromMinor), tName = WS.keyOf(f, fromMinor);
      const mode = toMinor ? 'minor' : 'major';
      if (kinds[i % kinds.length] === 'relative') {
        const right = keyWords(f, toMinor), par = (toMinor ? WS.MINOR_KEYS : WS.MAJOR_KEYS).includes(tName) ? tName + ' ' + mode : null;
        return K.choice(r, 'What is the relative ' + mode + ' of ' + from + '?', right, [par, keyWords(f - 1, toMinor), keyWords(f + 1, toMinor), keyWords(f + 2, toMinor), keyWords(f - 2, toMinor)].filter(Boolean),
          { explain: 'Relative keys share a key signature (' + WS.sigWords(f) + '): ' + from + ' and ' + right + '.',
            why: o.gv >= 3 ? t => t === par ? 'That one starts on the same note as ' + from + ' (a parallel key). Relative keys share the key signature.'
              : 'That key has a different key signature from ' + from + '.' : null });
      }
      const idx = (toMinor ? WS.MINOR_KEYS : WS.MAJOR_KEYS).indexOf(tName);
      if (idx < 0) return null;
      const pf = idx - 7, right = tName + ' ' + mode;
      return K.choice(r, 'What is the parallel ' + mode + ' of ' + from + '?', right, [keyWords(f, toMinor), keyWords(pf - 1, toMinor), keyWords(pf + 1, toMinor), keyWords(pf + 2, toMinor), keyWords(pf - 2, toMinor)].filter(Boolean),
        { explain: 'Parallel keys start on the same note: ' + from + ' and ' + right + '.',
          why: o.gv >= 3 ? t => t === keyWords(f, toMinor) ? 'That one shares the key signature with ' + from + ' (a relative key). Parallel keys start on the same note.'
            : 'That key starts on ' + t.split(' ')[0] + ', but a parallel key starts on ' + tName + '.' : null });
    });
  }

  // ---------- circle of fifths and the order of sharps and flats
  const ORDER = { sharps: 'FCGDAEB', flats: 'BEADGCF' }, NTH = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh'];
  function genCircle(r, o) {
    const kinds = kindsOf(o, ['next', 'order']), v3 = o.gv >= 3, lim = o.maxAccidentals ? maxAcc(o) : 6;
    // gv 3: every step (key and direction) and every place in the order comes up before any repeats, and the
    // keys stop at 6 sharps or flats unless more were asked for (C♯ and C♭ major are rarely taught).
    const steps = [], places = [];
    for (let f = -lim; f <= lim; f++) [1, -1].forEach(dir => { if (Math.abs(f + dir) <= lim) steps.push([f, dir]); });
    ['sharps', 'flats'].forEach(w => { for (let k = 0; k < 7; k++) places.push([w, k]); });
    const nextStep = v3 ? K.deck(r, steps) : null, nextPlace = v3 ? K.deck(r, places) : null;
    return fill(o, 6, i => {
      if (kinds[i % kinds.length] === 'next') {
        let f, dir;
        if (v3) [f, dir] = nextStep(); else { dir = r.pick([1, -1]); f = r.int(-7, 7); }
        const to = f + dir;
        if (to < -7 || to > 7) return null;
        const right = WS.keyOf(to, false) + ' major', way = dir > 0 ? 'clockwise' : 'counterclockwise';
        const away = [f - dir, f + 2 * dir, f - 2 * dir, f + 3 * dir].concat(v3 ? [f + 4 * dir] : []);
        return K.choice(r, 'Going ' + way + ' on the circle of fifths, which key comes after ' + WS.keyOf(f, false) + ' major?', right,
          away.map(x => keyWords(x, false)).filter(Boolean), { explain: 'After ' + WS.keyOf(f, false) + ' major comes ' + right + '.',
            why: v3 ? t => t === keyWords(f - dir, false) ? 'That is the key before ' + WS.keyOf(f, false) + ', the other way round the circle.' : 'That is more than one step away on the circle.' : null });
      }
      const [which, k] = v3 ? nextPlace() : [r.pick(['sharps', 'flats']), r.int(0, 6)], sign = which === 'sharps' ? '#' : 'b', list = ORDER[which].split('').map(l => l + sign);
      return K.choice(r, 'In the order of ' + which + ', which ' + which.slice(0, -1) + ' comes ' + NTH[k] + '?', list[k], list,
        { explain: 'The order of ' + which + ' is ' + list.join(' ') + '.' });
    });
  }

  // ---------- enharmonics: another name for the same sound
  const BLACK = [1, 3, 6, 8, 10];
  function genEnharmonics(r, o) {
    // gv 3: every sound (the five black keys, or all twelve with "white-key" spellings) comes up before any repeats.
    const v3 = o.gv >= 3, nextPc = v3 ? K.deck(r, o.naturals ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] : BLACK) : null;
    return fill(o, 6, () => {
      const clef = K.clefFor(r, o), lo = lowAbs(clef);
      let note;
      if (v3) {   // that sound, written one of the ways it can be spelled, at a height that fits the staff
        const pc = nextPc(), ways = [];
        WS.LETTERS.forEach(l => [-1, 0, 1].forEach(acc => { if (WS.pc({ l, acc }) === pc && (o.naturals || acc)) ways.push({ l, acc }); }));
        const w = r.pick(ways), spots = [];
        for (let a = lo; a <= lo + 7; a++) if (K.fromAbs(a).l === w.l) spots.push(a);
        note = K.fromAbs(r.pick(spots)); note.acc = w.acc;
      } else {
        note = K.fromAbs(r.int(lo, lo + 7));
        note.acc = o.naturals ? r.pick([-1, 0, 1]) : r.pick([-1, 1]);
      }
      const pc = WS.pc(note), spell = [];
      WS.LETTERS.forEach(l => [-1, 0, 1].forEach(acc => { const x = { l, acc }; if (l !== note.l && WS.pc(x) === pc) spell.push(x); }));
      // Without "white-key" spellings (E♯, F♭, B♯, C♭), only the black keys' sharp/flat pairs are used.
      const ok = o.naturals ? spell : BLACK.includes(pc) ? spell.filter(x => x.acc) : [];
      if (!ok.length) return null;
      const ans = r.pick(ok), wrongs = [];
      [note.l, ans.l, WS.LETTERS[(WS.LETTERS.indexOf(ans.l) + 1) % 7], WS.LETTERS[(WS.LETTERS.indexOf(note.l) + 6) % 7]].forEach(l => [-1, 0, 1].forEach(acc => {
        const x = { l, acc }; if (WS.pc(x) !== pc && !(v3 && !o.naturals && K.odd(x))) wrongs.push(WS.name(x));   // gv 3: no E♯, B♯, F♭, C♭ choices unless white-key spellings are on
      }));
      return K.choice(r, 'Which note is an enharmonic of this one?', WS.name(ans), wrongs,
        { notation: { clef, notes: [[note]] }, explain: WS.name(note) + ' and ' + WS.name(ans) + ' are the same key on the piano.' });
    });
  }

  // ---------- reading other clefs: note names with octaves, and where middle C sits
  const MIDDLE_C = { treble: 'One ledger line below the staff', bass: 'One ledger line above the staff', alto: 'The middle line', tenor: 'The 4th line from the bottom' };
  function genClefs(r, o) {
    const clefs = o.clefs && o.clefs.length ? o.clefs : ['treble', 'bass', 'alto', 'tenor'], kinds = kindsOf(o, ['octave', 'middleC']);
    // gv 3: every clef comes up before any repeats, and "where is middle C" no longer names the clef (the staff shows it).
    const v3 = o.gv >= 3, nextClef = v3 ? K.deck(r, clefs) : () => r.pick(clefs);
    return fill(o, 6, i => {
      const clef = nextClef(), [lo, hi] = WS.CLEF_RANGE[clef];
      if (kinds[i % kinds.length] === 'middleC') {
        return K.choice(r, v3 ? 'Where is middle C on this staff?' : 'Where is middle C on this staff (' + clef + ' clef)?', MIDDLE_C[clef], Object.values(MIDDLE_C).concat(['The bottom line', 'The top line']),
          { notation: { clef, notes: [] }, explain: 'In ' + clef + ' clef, middle C is ' + MIDDLE_C[clef].toLowerCase() + '.' });
      }
      const a = r.int(K.abs(lo[0], lo[1]), K.abs(hi[0], hi[1])), n = K.fromAbs(a), nm = x => x.l + x.oct;
      return K.choice(r, 'Name this note and its octave number (middle C is C4).', nm(n), [nm({ l: n.l, oct: n.oct - 1 }), nm({ l: n.l, oct: n.oct + 1 }), nm(K.fromAbs(a - 1)), nm(K.fromAbs(a + 1)), nm(K.fromAbs(a + 2))],
        { notation: { clef, notes: [[n]] }, explain: 'It is ' + nm(n) + '.' });
    });
  }

  // ---------- triad inversions
  const POS = ['Root position', '1st inversion', '2nd inversion'], FIG = ['5/3', '6', '6/4'];
  function genInversions(r, o) {
    const kinds = kindsOf(o, ['position', 'figure', 'root']), quals = o.qualities && o.qualities.length ? o.qualities : ['major', 'minor'];
    const v3 = o.gv >= 3, nextInv = v3 ? K.deck(r, [0, 1, 2]) : () => r.int(0, 2);   // gv 3: every position before any repeats
    return fill(o, 6, i => {
      const clef = K.clefFor(r, o), lo = lowAbs(clef), root = K.fromAbs(r.int(lo - 1, lo + 3));
      if (r() < 0.3) root.acc = v3 ? K.pickAcc(r, root) : r.pick([-1, 1]);
      const t = WS.triad(root, r.pick(quals));
      if (!t) return null;
      const inv = nextInv(), chord = [t, [t[1], t[2], up(t[0])], [t[2], up(t[0]), up(t[1])]][inv], nt = { clef, notes: [chord] };
      const why = 'The chord is ' + names(t) + ' with ' + WS.name(chord[0]) + ' on the bottom, so it is in ' + POS[inv].toLowerCase() + '.';
      const kind = kinds[i % kinds.length];
      if (kind === 'position') { const q = K.choice(r, 'Which position is this chord in?', POS[inv], POS, { notation: nt, explain: why }); return v3 ? K.order(q, s => POS.indexOf(s)) : q; }
      if (kind === 'figure') {
        // gv 3 offers only the three triad figures (7 and 4/2 belong to seventh chords, so they were easy to rule out).
        const q = K.choice(r, 'Which figured-bass numbers go with this chord?', FIG[inv], v3 ? FIG : FIG.concat(['7', '4/2']), { notation: nt, explain: why + ' Its figures are ' + FIG[inv] + '.' });
        return v3 ? K.order(q, s => FIG.indexOf(s)) : q;
      }
      const next = { l: WS.LETTERS[(WS.LETTERS.indexOf(root.l) + 1) % 7], acc: root.acc };
      return K.choice(r, 'What is the root of this chord?', WS.name(root), [WS.name(t[1]), WS.name(t[2])].concat(v3 && K.odd(next) ? [] : [WS.name(next)]), { notation: nt, explain: 'Stacked in 3rds it is ' + names(t) + ', so the root is ' + WS.name(root) + '.' });
    });
  }

  // ---------- seventh chords
  const SEV = { maj7: ['Major 7th', [4, 7, 11]], dom7: ['Dominant 7th', [4, 7, 10]], min7: ['Minor 7th', [3, 7, 10]], half: ['Half-diminished 7th', [3, 6, 10]], dim7: ['Diminished 7th', [3, 6, 9]] };
  const seventh = (root, q) => { const s = SEV[q][1], ns = [root, WS.above(root, 2, s[0]), WS.above(root, 4, s[1]), WS.above(root, 6, s[2])]; return ns.every(Boolean) ? ns : null; };
  function genSevenths(r, o) {
    const quals = o.sevenths && o.sevenths.length ? o.sevenths : Object.keys(SEV), kinds = kindsOf(o, ['identify', 'spell']);
    const v3 = o.gv >= 3, nextQ = v3 ? K.deck(r, quals) : () => r.pick(quals);   // gv 3: every kind of 7th before any repeats
    return fill(o, 6, i => {
      const clef = K.clefFor(r, o), lo = lowAbs(clef), root = K.fromAbs(r.int(lo - 1, lo + 2)), q = nextQ();
      if (r() < 0.3) root.acc = v3 ? K.pickAcc(r, root) : r.pick([-1, 1]);
      const ch = seventh(root, q), label = SEV[q][0];
      if (!ch) { if (o.gv >= 3) nextQ.back(q); return null; }
      if (kinds[i % kinds.length] === 'identify') {
        return K.choice(r, 'What kind of 7th chord is this?', label, Object.values(SEV).map(s => s[0]), { notation: { clef, notes: [ch] }, explain: names(ch) + ' is a ' + label.toLowerCase() + ' chord.' });
      }
      const wrongs = Object.keys(SEV).filter(k => k !== q).map(k => seventh(root, k)).filter(Boolean).map(names);
      if (wrongs.length < 2) return null;
      return K.choice(r, 'Which notes spell ' + WS.name(root) + ' ' + label.toLowerCase() + '?', names(ch), wrongs, { explain: WS.name(root) + ' ' + label.toLowerCase() + ' = ' + names(ch) + '.' });
    });
  }

  // ---------- Roman numerals. Minor keys use the raised 7th for V and vii°, as most classes teach.
  const RN = { major: ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii°'], minor: ['i', 'ii°', 'III', 'iv', 'V', 'VI', 'vii°'] };
  const chordOn = (tonic, minor, d) => [d, d + 2, d + 4].map(i => WS.above(tonic, i, (minor ? NAT : MAJ)[i % 7] + 12 * Math.floor(i / 7) + (minor && i % 7 === 6 && (d === 4 || d === 6) ? 1 : 0)));
  function genRoman(r, o) {
    const kinds = kindsOf(o, ['name', 'build']), max = maxAcc(o), nextD = o.gv >= 3 ? K.deck(r, [0, 1, 2, 3, 4, 5, 6]) : () => r.int(0, 6);   // gv 3: every chord of the key before any repeats
    return fill(o, 6, i => {
      const f = keyFifths(r, o, max), minor = !!o.minor && r() < 0.5, clef = K.clefFor(r, o), tName = WS.keyOf(f, minor), tonic = place(parse(tName), clef);
      const key = keyWords(f, minor), rn = RN[minor ? 'minor' : 'major'], d = nextD(), raw = chordOn(tonic, minor, d);
      if (!raw.every(Boolean)) { if (o.gv >= 3) nextD.back(d); return null; }
      const ch = fit(raw, clef);
      if (kinds[i % kinds.length] === 'name') {
        return K.choice(r, 'In ' + key + ', what Roman numeral is this chord?', rn[d], rn, { notation: { clef, keySig: WS.keyOf(f, false), notes: [ch] }, explain: names(ch) + ' is built on degree ' + (d + 1) + ' of ' + key + ': ' + rn[d] + '.' });
      }
      const wrongs = [0, 1, 2, 3, 4, 5, 6].filter(x => x !== d).map(x => chordOn(tonic, minor, x)).filter(c => c.every(Boolean)).map(names);
      return K.choice(r, 'In ' + key + ', which notes make the ' + rn[d] + ' chord?', names(ch), wrongs, { explain: rn[d] + ' in ' + key + ' is ' + names(ch) + '.' });
    });
  }

  // ---------- cadences
  const CADS = [['V', 'I', 'Authentic'], ['IV', 'I', 'Plagal'], ['I', 'V', 'Half'], ['ii', 'V', 'Half'], ['IV', 'V', 'Half'], ['V', 'vi', 'Deceptive']];
  const CAD_NAMES = ['Authentic', 'Plagal', 'Half', 'Deceptive'];
  function genCadences(r, o) {
    const kinds = kindsOf(o, ['numerals', 'chords']), max = maxAcc(o);
    // gv 3: the four cadences come up evenly (Half has three chord pairs, so picking a pair gave it half the questions).
    const nextName = o.gv >= 3 ? K.deck(r, CAD_NAMES) : null;
    return fill(o, 6, i => {
      const c = nextName ? (name => r.pick(CADS.filter(x => x[2] === name)))(nextName()) : r.pick(CADS), why = c[0] + ' → ' + c[1] + ' is ' + K.art(c[2]) + c[2].toLowerCase() + ' cadence.';
      // gv 3: a wrong cadence name comes with what that cadence really is.
      const hint = o.gv >= 3 ? t => ({ Authentic: 'An authentic cadence is V → I.', Plagal: 'A plagal cadence is IV → I.', Half: 'A half cadence ends on V.', Deceptive: 'A deceptive cadence is V → vi.' }[t] + ' This one is ' + c[0] + ' → ' + c[1] + '.') : null;
      if (kinds[i % kinds.length] === 'numerals') return K.choice(r, 'A phrase ends with the chords ' + c[0] + ' → ' + c[1] + '. What kind of cadence is it?', c[2], CAD_NAMES, { explain: why, why: hint });
      const f = r.int(-max, max), clef = K.clefFor(r, o), tName = WS.keyOf(f, false), tonic = place(parse(tName), clef);
      const chords = c.slice(0, 2).map(x => chordOn(tonic, false, RN.major.indexOf(x)));
      if (!chords.every(ch => ch.every(Boolean))) return null;
      return K.choice(r, 'This phrase in ' + tName + ' major ends with these two chords. What kind of cadence is it?', c[2], CAD_NAMES,
        { notation: { clef, keySig: tName, notes: chords.map(ch => fit(ch, clef)) }, explain: names(chords[0]) + ' (' + c[0] + ') → ' + names(chords[1]) + ' (' + c[1] + '): ' + why, why: hint });
    });
  }

  Object.assign(WS.GENS, { scaleDegrees: genDegrees, scales: genScales, relKeys: genRelKeys, circle: genCircle, enharmonics: genEnharmonics, clefReading: genClefs,
    inversions: genInversions, sevenths: genSevenths, roman: genRoman, cadences: genCadences });
  const keys = 'Notes and keys', chords = 'Intervals and chords';
  Object.assign(WS.GEN_INFO, {
    scaleDegrees: { group: keys, label: 'Scale degrees and solfège', blurb: 'Find degree 5, or name a note as a number or syllable.', opts: { count: 6, clef: 'treble', minor: false, maxAccidentals: 4 } },
    scales: { group: keys, label: 'Major and minor scales', blurb: 'Name a scale from the staff, or pick its spelling.', opts: { count: 6, clef: 'treble', forms: ['major', 'natural', 'harmonic'], maxAccidentals: 4 } },
    relKeys: { group: keys, label: 'Relative and parallel keys', blurb: 'Find the relative or parallel major or minor.', opts: { count: 6, maxAccidentals: 4 } },
    circle: { group: keys, label: 'Circle of fifths', blurb: 'The next key around the circle, and the order of sharps and flats.', opts: { count: 6 } },
    enharmonics: { group: keys, label: 'Enharmonic notes', blurb: 'Another name for the same sound (F♯ = G♭).', opts: { count: 6, clef: 'treble', naturals: false } },
    clefReading: { group: keys, label: 'Reading other clefs', blurb: 'Notes with octave numbers in any clef, and where middle C sits.', opts: { count: 6, clefs: ['treble', 'bass', 'alto', 'tenor'] } },
    inversions: { group: chords, label: 'Triad inversions', blurb: 'Root position or inversion, figured bass, and finding the root.', opts: { count: 6, clef: 'treble', qualities: ['major', 'minor'] } },
    sevenths: { group: chords, label: 'Seventh chords', blurb: 'Name or spell major, dominant, minor and diminished 7ths.', opts: { count: 6, clef: 'treble', sevenths: ['maj7', 'dom7', 'min7'] } },
    roman: { group: chords, label: 'Roman numerals', blurb: 'Name a chord in a key (IV, V, vii°), or spell one.', opts: { count: 6, clef: 'treble', minor: false, maxAccidentals: 4 } },
    cadences: { group: chords, label: 'Cadences', blurb: 'Authentic, plagal, half and deceptive.', opts: { count: 6, clef: 'treble', maxAccidentals: 4 } },
  });
  const C = K.CLEFS, most = { k: 'maxAccidentals', label: 'Most sharps or flats', num: true, choices: [[2, '2'], [4, '4'], [7, 'All 7']] };
  // One key for the whole set, named by its signature (minor keys, when on, use the same signature).
  const keyField = { k: 'key', label: 'Key', choices: [['', 'Any key']].concat(WS.MAJOR_KEYS.map((k, i) => [k, WS.show(k) + ' major / ' + WS.show(WS.MINOR_KEYS[i]) + ' minor (' + WS.sigWords(i - 7) + ')'])) };
  Object.assign(WS.GEN_FIELDS, {
    scaleDegrees: [{ k: 'kinds', label: 'Questions', multi: [['note', 'Which note is degree 5'], ['number', 'Which degree is this note'], ['solfege', 'Which solfège syllable']] },
      { k: 'clef', label: 'Clef', choices: C }, { k: 'minor', label: 'Minor keys too' }, keyField, most,
      { k: 'upTo', label: 'Notes', num: true, choices: [[7, 'Whole scale (do to ti)'], [5, 'Do to sol only']] },
      { k: 'minorOnly', label: 'Minor keys only' }, { k: 'minorSol', label: 'Solfège in minor', choices: [['', 'Use numbers instead'], ['la', 'La-based (la, ti, do…)']] }],
    scales: [{ k: 'kinds', label: 'Questions', multi: [['identify', 'Name the scale'], ['spell', 'Spell the scale']] },
      { k: 'forms', label: 'Scales', multi: [['major', 'Major'], ['natural', 'Natural minor'], ['harmonic', 'Harmonic minor'], ['melodic', 'Melodic minor']] },
      { k: 'clef', label: 'Clef', choices: C }, most],
    relKeys: [{ k: 'kinds', label: 'Questions', multi: [['relative', 'Relative keys'], ['parallel', 'Parallel keys']] }, most],
    circle: [{ k: 'kinds', label: 'Questions', multi: [['next', 'Next key around the circle'], ['order', 'Order of sharps and flats']] }],
    enharmonics: [{ k: 'clef', label: 'Clef', choices: C }, { k: 'naturals', label: 'Include E♯, F♭, B♯, C♭' }],
    clefReading: [{ k: 'kinds', label: 'Questions', multi: [['octave', 'Name the note and octave'], ['middleC', 'Where middle C is']] },
      { k: 'clefs', label: 'Clefs', multi: [['treble', 'Treble'], ['bass', 'Bass'], ['alto', 'Alto'], ['tenor', 'Tenor']] }],
    inversions: [{ k: 'kinds', label: 'Questions', multi: [['position', 'Which position'], ['figure', 'Figured bass'], ['root', 'Find the root']] },
      { k: 'clef', label: 'Clef', choices: C }, { k: 'qualities', label: 'Include diminished and augmented', on: ['major', 'minor', 'diminished', 'augmented'], off: ['major', 'minor'] }],
    sevenths: [{ k: 'kinds', label: 'Questions', multi: [['identify', 'Name the 7th chord'], ['spell', 'Spell the 7th chord']] },
      { k: 'sevenths', label: 'Chords', multi: [['maj7', 'Major 7th'], ['dom7', 'Dominant 7th'], ['min7', 'Minor 7th'], ['half', 'Half-diminished'], ['dim7', 'Diminished 7th']] },
      { k: 'clef', label: 'Clef', choices: C }],
    roman: [{ k: 'kinds', label: 'Questions', multi: [['name', 'Name the chord'], ['build', 'Spell the chord']] }, { k: 'clef', label: 'Clef', choices: C }, { k: 'minor', label: 'Minor keys too' }, keyField, most],
    cadences: [{ k: 'kinds', label: 'Questions', multi: [['numerals', 'From Roman numerals'], ['chords', 'From chords on the staff']] }, { k: 'clef', label: 'Clef', choices: C }, most],
  });
})();
