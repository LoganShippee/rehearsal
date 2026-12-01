'use strict';
/* Worksheets: the symbol bank. Teachers search music symbols by name ("forte", "fermata", "treble clef")
   and put them in a question, big under the question or inside its words and choices.
   The symbols are characters of the Bravura Text font (SIL Open Font License, vendor/bravura/), which
   follows the SMuFL standard: every symbol has its own character in the Private Use Area (U+E000–U+F8FF).
   ws.css maps only that range to the font, so the symbols show up anywhere worksheet text does.
   The common classroom symbols below open at once; the full list of about 2,900 names (glyphnames.json)
   loads the first time someone searches. */
var WS = globalThis.WS || (globalThis.WS = {});

WS.symbols = (() => {
  const MAX = 8;  // big symbols under one question
  // [what teachers call it, SMuFL character, other words to search by]
  const COMMON = [
    ['Dynamics', [
      ['pp (pianissimo)', 'E52B', 'very soft'], ['p (piano)', 'E520', 'soft'], ['mp (mezzo piano)', 'E52C', 'medium soft'],
      ['mf (mezzo forte)', 'E52D', 'medium loud'], ['f (forte)', 'E522', 'loud'], ['ff (fortissimo)', 'E52F', 'very loud'],
      ['sf (sforzando)', 'E524', 'sudden accent'], ['fp (fortepiano)', 'E534', 'loud then soft'],
      ['Crescendo', 'E53E', 'cresc hairpin getting louder'], ['Decrescendo', 'E53F', 'diminuendo dim hairpin getting softer'],
    ]],
    ['Clefs', [
      ['Treble clef', 'E050', 'g clef'], ['Bass clef', 'E062', 'f clef'], ['Alto / tenor clef', 'E05C', 'c clef viola'],
      ['Percussion clef', 'E069', 'drum neutral'], ['Treble clef 8 below', 'E052', 'tenor voice'],
    ]],
    ['Notes', [
      ['Whole note', 'E1D2', 'semibreve'], ['Half note', 'E1D3', 'minim'], ['Quarter note', 'E1D5', 'crotchet'],
      ['Eighth note', 'E1D7', 'quaver 8th'], ['Sixteenth note', 'E1D9', 'semiquaver 16th'], ['Dot', 'E1E7', 'dotted augmentation'],
      ['Tie', 'E1FD', 'slur'],
    ]],
    ['Rests', [
      ['Whole rest', 'E4E3', 'semibreve'], ['Half rest', 'E4E4', 'minim'], ['Quarter rest', 'E4E5', 'crotchet'],
      ['Eighth rest', 'E4E6', 'quaver 8th'], ['Sixteenth rest', 'E4E7', 'semiquaver 16th'],
    ]],
    ['Sharps and flats', [
      ['Sharp', 'E262', 'accidental'], ['Flat', 'E260', 'accidental'], ['Natural', 'E261', 'accidental'],
      ['Double sharp', 'E263', 'accidental'], ['Double flat', 'E264', 'accidental'],
    ]],
    ['Time signatures', [
      ['Common time', 'E08A', 'c 4/4'], ['Cut time', 'E08B', 'alla breve 2/2'],
    ]],
    ['Articulation', [
      ['Staccato', 'E4A2', 'short detached'], ['Accent', 'E4A0', 'stress'], ['Tenuto', 'E4A4', 'full value held'],
      ['Marcato', 'E4AC', 'strong accent'], ['Fermata', 'E4C0', 'hold pause bird eye'], ['Breath mark', 'E4CE', 'comma breathe'],
      ['Caesura', 'E4D1', 'railroad tracks stop'],
    ]],
    ['Repeats and road map', [
      ['Repeat sign (start)', 'E040', 'begin repeat'], ['Repeat sign (end)', 'E041', 'end repeat'],
      ['Double bar line', 'E031', 'barline'], ['Final bar line', 'E032', 'end barline'], ['Bar line', 'E030', 'measure line'],
      ['Segno', 'E047', 'sign ds dal segno'], ['Coda', 'E048', 'to coda'], ['D.S. (dal segno)', 'E045', 'from the sign'],
      ['D.C. (da capo)', 'E046', 'from the beginning'], ['Measure repeat', 'E500', 'simile bar'],
    ]],
    ['Ornaments and more', [
      ['Trill', 'E566', 'tr'], ['Turn', 'E567', 'gruppetto'], ['Mordent', 'E56D', 'ornament'], ['Grace note', 'E560', 'acciaccatura'],
      ['8va', 'E511', 'ottava octave higher'], ['Pedal (Ped.)', 'E650', 'piano sustain'], ['Pedal up', 'E655', 'release'],
      ['Down bow', 'E610', 'strings'], ['Up bow', 'E612', 'strings'], ['Arpeggio', 'E63C', 'rolled chord'],
    ]],
  ];
  const ch = hex => String.fromCodePoint(parseInt(hex, 16));
  const common = [];
  COMMON.forEach(([group, list]) => list.forEach(([label, hex, also]) => common.push({ label, c: ch(hex), group, words: (label + ' ' + also).toLowerCase() })));

  // Only symbol characters may go in the big row (and the server keeps nothing else).
  const isSym = c => { const n = c.codePointAt(0); return n >= 0xE000 && n <= 0xF8FF; };
  const clean = s => Array.from(String(s || '')).filter(isSym).slice(0, MAX).join('');

  // The full SMuFL list, loaded once: [{ label, c, words }] from glyphnames.json ("dynamicForte": { codepoint, description }).
  let all = null, loading = null;
  const loadAll = () => loading || (loading = fetch('vendor/bravura/glyphnames.json').then(r => r.json()).then(d => {
    const known = new Set(common.map(s => s.c));
    all = Object.keys(d).map(k => ({ label: d[k].description, c: ch(String(d[k].codepoint).slice(2)), words: (d[k].description + ' ' + k.replace(/([A-Z0-9]+)/g, ' $1')).toLowerCase() }))
      .filter(s => s.label && !known.has(s.c));
    return all;
  }).catch(() => { all = []; return all; }));   // offline before it was ever saved: the common symbols still work

  // Best matches first: every word typed must appear. Common symbols beat the full list, and a word that
  // starts a name beats one found in the middle.
  function find(q) {
    const words = String(q).toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return null;
    const score = s => words.every(w => s.words.includes(w)) ? words.reduce((n, w) => n + (new RegExp('(^|\\s)' + w.replace(/[^a-z0-9]/g, '\\$&')).test(s.words) ? 2 : 1), 0) : 0;
    const rank = list => list.map(s => [s, score(s)]).filter(x => x[1]).sort((a, b) => b[1] - a[1]).map(x => x[0]);
    return rank(common).concat(all ? rank(all) : []).slice(0, 60);
  }

  // The picker inside one of the teacher's own questions. p = { q, to } (search words, where it goes).
  function pickerHTML(i, b, p) {
    const esc = WS.esc;
    const tos = [['big', 'Big, under the question'], ['prompt', 'In the question words']]
      .concat(b.type === 'choice' ? b.options.map((_, j) => ['opt' + j, 'In choice ' + (j + 1)]) : []);
    return `<div class="wb-symp" data-symp="${i}">
      <div class="wb-symp-top"><input type="search" class="wb-symp-q" data-symq="${i}" value="${esc(p.q)}" placeholder="Search: forte, fermata, treble clef, quarter rest…" aria-label="Search symbols">
        <label class="wb-f">Put it <select data-symto="${i}">${tos.map(t => `<option value="${t[0]}" ${t[0] === p.to ? 'selected' : ''}>${esc(t[1])}</option>`).join('')}</select></label>
        <button type="button" class="ws-btn" data-a="sym-close" data-i="${i}">Done</button></div>
      <div class="wb-symp-list" data-syml="${i}">${listHTML(i, p.q)}</div></div>`;
  }
  function listHTML(i, q) {
    const esc = WS.esc, cell = s => `<button type="button" class="wb-sym" data-a="sym-add" data-i="${i}" data-c="${esc(s.c)}" title="${esc(s.label)}" aria-label="${esc(s.label)}"><span class="ws-symfont">${esc(s.c)}</span><small>${esc(s.label)}</small></button>`;
    const hits = find(q);
    if (!hits) return COMMON.map(([g]) => `<div class="wb-symg"><b>${esc(g)}</b><div>${common.filter(s => s.group === g).map(cell).join('')}</div></div>`).join('');
    const more = all ? '' : '<div class="wb-hint">Looking through all the symbols…</div>';
    return (hits.length ? '<div class="wb-symg"><div>' + hits.map(cell).join('') + '</div></div>' : all ? '<div class="wb-hint">No symbols match. Try another word.</div>' : '') + more;
  }
  // Typing in the search box redraws just the list (the full list loads on the first search).
  function search(host, i, q) {
    const show = () => { const el = host.querySelector(`[data-syml="${i}"]`), box = host.querySelector(`[data-symq="${i}"]`); if (el && box && box.value === q) el.innerHTML = listHTML(i, q); };
    show();
    if (!all && q.trim()) loadAll().then(show);
  }

  return { clean, isSym, pickerHTML, search, MAX };
})();
