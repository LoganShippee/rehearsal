// Grading card wording: why a take scored the way it did, one thing to try next, and the short
// list of notes to find on the music. It only reads grAnalyze()'s result (grade.js) and never
// changes a score. Loaded after grade.js on every page that shows the grading card.

// The mark a note gets on the music. Same rule as grDrawMarks, score.js and the teacher review.
function grNoteMark(n) {
  // n.restOnly: its only slip was the rest after it, which gets the mark instead
  return !n.match ? 'missed' : (n.pitch && n.pitch !== 'ok') ? 'pitch' : n.status === 'timing' && !n.restOnly ? 'timing' : 'ok';
}
// Where a rest is, as a student counts it: "bar 2, beat 3", "bar 2, the & of 3", or just "bar 2".
const grRestAt = r => {
  const b = r.beat, w = b == null ? null : Math.round(b * 2) / 2;
  return `bar ${r.bar}${w == null || Math.abs(b - w) > 0.01 ? '' : w % 1 ? `, the & of ${Math.floor(w)}` : `, beat ${w}`}`;
};
// The rests sung, played or tapped over (res.restHits), one each, with their index for the picker.
const grRestSlips = res => {
  const seen = new Set(), out = [];
  (res.restHits || []).forEach((r, k) => { if (!seen.has(r.t)) { seen.add(r.t); out.push({ k, r }); } });
  return out;
};
const grBare = m => grName(m).replace(/-?\d+$/, '');
const grHalfSteps = k => `${Math.abs(k)} half step${Math.abs(k) === 1 ? '' : 's'}`;
// beats to the nearest half, as a student counts them: 1½, 2, ½
const grBeats = x => { const h = Math.round(x * 2) / 2, w = Math.floor(h); return (w || h === w ? String(w) : '') + (h > w ? '½' : ''); };
const grHeld = s => `held ${grBeats(s.held)} of ${grBeats(s.of)} beat${grBeats(s.of) === '1' ? '' : 's'}`;
const GR_NUM = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

// Every slip worth telling the student about; a note can have two (late, and the wrong note).
// When the whole take was in another key, a note only counts as a pitch slip if it was off even
// in the key the student sang in (the key itself is told once, not note by note).
function grSlips(res, gradePitch) {
  const out = [], key = !!(gradePitch && res.keyOff);
  res.notes.forEach((n, i) => {
    if (typeof grHasExtraTaps === 'function' && grHasExtraTaps(n)) { out.push({ i, n, kind: 'extra' }); return; }
    if (n.lost) return;   // tapped, but taps in the rest after it cost all of it: the rest is the slip
    if (!n.match) { out.push({ i, n, kind: 'missed' }); return; }
    if (n.status === 'timing' && !n.shortOnly && !n.restOnly) out.push({ i, n, kind: (n.errMs || 0) < 0 ? 'early' : 'late' });
    if (n.short) out.push({ i, n, kind: 'short' });   // a long note let go too early (gr-hold.js)
    if (gradePitch && n.pitch && n.pitch !== 'ok' && !(key && n.ownOk && n.pitch !== 'none'))
      out.push({ i, n, kind: n.pitch === 'none' ? 'none' : n.pitch === 'octave' ? 'octave' : 'wrong' });
  });
  // a rest sung, played or tapped over is a slip of its own, found on the rest (i: 'r' + its index)
  for (const { k, r } of grRestSlips(res)) out.push({ i: 'r' + k, n: { bar: r.bar, match: !res.notes[r.i]?.lost }, r, kind: r.held ? 'heldRest' : res.input === 'tap' ? 'tapRest' : 'rest' });
  return out;
}

// { why, tip, hearStart } in plain words, or null when nothing was heard (the card says so itself).
function grWhy(res, gradePitch) {
  if (!res?.notes || !res.diag || res.diag.heard === 0) return null;
  const tap = res.input === 'tap', band = !!res.band, unit = tap ? 'tap' : 'note';
  const many = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`;
  const nm = n => gradePitch && n.written != null ? ` (${grBare(n.written)})` : '';
  const at = n => `bar ${n.bar}, note ${n.idx}`;

  if (gradePitch && res.keyOff) {
    let why = `you ${band ? 'played' : 'sang'} the whole exercise about ${grHalfSteps(res.keyOff)} too ${res.keyOff < 0 ? 'low' : 'high'}.`;
    const own = res.ownKey;
    if (own && own.of >= 3 && own.ok / own.of >= 0.6) why += ` Your notes moved the right way — ${own.ok} of ${own.of} were right in the key you ${band ? 'played' : 'sang'} in.`;
    return { why, tip: band ? 'listen to the starting pitch, then match it on your instrument.' : 'listen to the starting pitch, hum it, then sing your first note on it.', hearStart: res.startMidi != null };
  }

  const S = grSlips(res, gradePitch);
  if (!S.length) {
    const d = gradePitch ? res.driftCents : null;
    if (d != null && Math.abs(d) >= 40) return {
      why: `every note was on time and in tune, but you drifted ${d < 0 ? 'flat' : 'sharp'} by the end.`,
      tip: d < 0 ? 'keep your breath steady and think the last notes a little higher.' : 'relax on the last notes so they don’t creep up.',
    };
    return { why: gradePitch ? 'every note was on time and in tune.' : `every ${unit} was on time.`, tip: '' };
  }

  const firstTiming = s => s.i === 0 && (s.kind === 'early' || s.kind === 'late');
  const TIP = {
    first: 'breathe in on the last count-in beat and come in right on beat 1.',
    rest: 'stop the sound right on each rest and count it in your head.',
    octave: band ? 'on leaps, hear the next note in your head before you play it.' : 'on leaps, hear the next note in your head before you sing it.',
    none: band ? 'use a clear, steady tone and hold each note.' : 'sing on a clear, steady vowel and hold each note.',
    short: 'keep the key down and count every beat of a long note; lift just as the next note comes.',
    extra: 'tap once at the start of each note, and stay still on rests.',
    tapRest: 'tap once at the start of each note, and stay still on rests.',
    heldRest: 'let go of the key when a note ends, and stay still on rests.',
    missed: tap ? 'tap once at the start of every note, including held notes.' : band ? 'play a little louder and keep playing to the end, even after a mistake.' : 'sing a little louder and keep singing to the end, even after a mistake.',
  };

  // what happened to one note, with or without saying where it is
  const sung = n => n.sungAs ? n.sungAs.replace(/-?\d+$/, '') : 'another note';
  const verb = {
    missed: () => tap ? 'got no tap' : 'wasn’t heard', early: () => 'came early', late: () => 'came late',
    wrong: n => band ? `was played as ${sung(n)}` : `came out as ${sung(n)}`, octave: n => `was the right note, an octave too ${n.octave > 0 ? 'high' : 'low'}`,
    none: () => 'had no clear pitch', short: n => `was ${grHeld(n.short)}`,
    extra: n => `got ${n.taps} taps instead of one`,
  };
  const said = s => s.kind === 'rest' ? `you ${band ? 'played' : 'sang'} over the rest in ${grRestAt(s.r)}`
    : s.kind === 'tapRest' ? `you tapped during the rest in ${grRestAt(s.r)}`
    : s.kind === 'heldRest' ? `you held the key into the rest in ${grRestAt(s.r)}` : `${at(s.n)}${nm(s.n)} ${verb[s.kind](s.n)}`;
  const tipFor = s => firstTiming(s) ? TIP.first : s.kind !== 'missed' && TIP[s.kind] ? TIP[s.kind] : '';
  const catOf = k => k === 'early' || k === 'late' ? 'timing' : k === 'octave' ? 'wrong' : k === 'tapRest' ? 'extra' : k;

  if (S.length === 1) return { why: `only one thing to fix: ${said(S[0])}.`, tip: tipFor(S[0]) };
  // two different slips: name them both
  if (S.length === 2 && catOf(S[0].kind) !== catOf(S[1].kind)) {
    const [a, b] = S;
    const both = a.i === b.i && !/rest/i.test(a.kind) && !/rest/i.test(b.kind) ? `${said(a)} and ${verb[b.kind](b.n)}` : `${said(a)}, and ${said(b)}`;
    return { why: `two things to fix: ${both}.`, tip: tipFor(a) || tipFor(b) };
  }

  // group the slips; the biggest group (by how much it cost) is the one explained
  const W = { missed: gradePitch ? 2 : 1, early: 0.5, late: 0.5, rest: 0.5, heldRest: 0.5, wrong: 1, octave: 1, none: 1, short: 0.5 };
  // one extra tap cost half the note, two or more all of it
  const cost = s => s.kind === 'extra' ? (s.n.match ? 0.5 : 1) : s.kind === 'tapRest' ? (s.n.match ? 0.5 : 1) : W[s.kind];
  const cats = {};
  for (const s of S) { const c = catOf(s.kind); (cats[c] ||= { c, list: [], w: 0 }).list.push(s); cats[c].w += cost(s); }
  const order = Object.values(cats).sort((a, b) => b.w - a.w), total = order.reduce((p, c) => p + c.w, 0), top = order[0];
  const barW = {}; for (const s of S) barW[s.n.bar] = (barW[s.n.bar] || 0) + cost(s);
  const worstBar = +Object.keys(barW).sort((a, b) => barW[b] - barW[a] || a - b)[0];
  const notesHit = new Set(S.map(s => s.i)).size;

  if (top.w <= 0.5 * total && order.length >= 2 && S.length >= 3) {
    const PART = {
      wrong: k => `${GR_NUM[k] || k} wrong note${k === 1 ? '' : 's'}`, early: k => `${GR_NUM[k] || k} early`, late: k => `${GR_NUM[k] || k} late`,
      missed: k => `${GR_NUM[k] || k} ${tap ? 'with no tap' : 'not heard'}`, rest: k => `${GR_NUM[k] || k} ${band ? 'played' : 'sung'} over a rest`,
      octave: k => `${GR_NUM[k] || k} in the wrong octave`, none: k => `${GR_NUM[k] || k} with no clear pitch`,
      short: k => `${GR_NUM[k] || k} let go too early`, extra: k => `${GR_NUM[k] || k} with extra taps`,
      tapRest: k => `${GR_NUM[k] || k} tapped during a rest`,
      heldRest: k => `${GR_NUM[k] || k} held into a rest`,
    };
    const kinds = ['wrong', 'octave', 'none', 'early', 'late', 'short', 'missed', 'rest', 'extra', 'tapRest', 'heldRest'].map(k => [k, S.filter(s => s.kind === k).length]).filter(([, k]) => k);
    return { why: `${many(notesHit, unit)} slipped: ${kinds.map(([k, c]) => PART[k](c)).join(', ')}.`, tip: `listen back to bar ${worstBar}, then try again.` };
  }

  const L = top.list, k = L.length, bars = L.map(s => s.n.bar), was = k === 1 ? 'was' : 'were';
  const barText = () => { const a = Math.min(...bars), b = Math.max(...bars); return a === b ? `in bar ${a}` : `in bars ${a}–${b}`; };
  if (top.c === 'timing') {
    const byBar = {}; for (const s of L) (byBar[s.n.bar] ||= []).push(s);
    const [bb, inBar] = Object.entries(byBar).sort((a, b) => b[1].length - a[1].length)[0];
    const early = inBar.filter(s => s.kind === 'early').length, late = inBar.length - early;
    if (inBar.length >= 2 && inBar.length >= k / 2 && early !== late) return early > late
      ? { why: `bar ${bb} rushed — ${many(early, unit)} came early.`, tip: `tap your foot with the count-in and keep it steady through bar ${bb}.` }
      : { why: `bar ${bb} dragged — ${many(late, unit)} came late.`, tip: `keep the beat moving through bar ${bb}: count it in your head as you ${band ? 'play' : 'sing'}.` };
    const e = L.filter(s => s.kind === 'early').length;
    const how = e === k ? 'early' : e === 0 ? 'late' : 'in early or late';
    return { why: `${many(k, unit)} came ${how}.`, tip: 'tap your foot with the count-in and keep it going the whole way.' };
  }
  if (top.c === 'short') return { why: `${many(k, 'long note')} ${barText()} ${was} let go too early.`, tip: TIP.short };
  if (top.c === 'missed') return { why: `${many(k, unit)} ${barText()} ${tap ? (k === 1 ? 'got no tap' : 'got no taps') : k === 1 ? 'wasn’t heard' : 'weren’t heard'}.`, tip: TIP.missed };
  if (top.c === 'extra') {
    const inRest = L.filter(s => s.kind === 'tapRest').length;
    return { why: inRest === k ? `you tapped during ${many(k, 'rest')}.` : `${many(k - inRest, 'note')} ${barText()} got extra taps${inRest ? `, and you tapped during ${many(inRest, 'rest')}` : ''}.`, tip: TIP.extra };
  }
  if (top.c === 'heldRest') return { why: `you held the key into ${many(k, 'rest')}.`, tip: TIP.heldRest };
  if (top.c === 'rest') return { why: `you ${band ? 'played' : 'sang'} over ${many(k, 'rest')}.`, tip: TIP.rest };
  if (top.c === 'none') return { why: `${many(k, unit)} ${barText()} had no clear pitch.`, tip: TIP.none };
  // pitch: wrong notes and octave slips together, so the count matches the purple marks
  const oct = L.filter(s => s.kind === 'octave').length, wrong = L.filter(s => s.kind === 'wrong');
  if (!wrong.length) return { why: `${many(k, unit)} ${was} the right note in the wrong octave.`, tip: TIP.octave };
  // the same written note missed again and again is one habit to fix (only when it always went the same way)
  const pcOf = m => ((Math.round(m) % 12) + 12) % 12;
  const byPc = {};
  for (const s of wrong) if (s.n.written != null) (byPc[pcOf(s.n.written)] ||= []).push(s);
  const [pc, all] = Object.entries(byPc).sort((a, b) => b[1].length - a[1].length)[0] || [];
  const hi = (all || []).filter(s => (s.n.cents || 0) > 0), lo = (all || []).filter(s => (s.n.cents || 0) <= 0);
  const up = hi.length > lo.length, same = up ? hi : lo;
  if (same.length >= 2) {
    const of = res.notes.filter(n => n.match?.midi != null && n.written != null && pcOf(n.written) === +pc).length;
    if (same.length >= (2 / 3) * of) {
      const name = grBare(+pc);
      const heard = {}; for (const s of same) if (s.n.sungAs) { const h = s.n.sungAs.replace(/-?\d+$/, ''); heard[h] = (heard[h] || 0) + 1; }
      const near = Object.entries(heard).sort((a, b) => b[1] - a[1])[0]?.[0];
      return {
        why: `${name} ${band ? 'was played' : 'came out'} too ${up ? 'high' : 'low'} ${same.length === of ? `all ${of} times` : `${same.length} of ${of} times`}${near ? ` (closer to ${near})` : ''}.`,
        tip: `${band ? 'play' : 'sing'} ${name} a little ${up ? 'lower' : 'higher'}. Listen back and match it to the example.`,
      };
    }
  }
  const wb = +Object.entries(bars.reduce((m, b) => (m[b] = (m[b] || 0) + 1, m), {})).sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
  const octs = oct ? ` (${oct} in the wrong octave)` : '';
  const inWb = bars.filter(b => b === wb).length, uniq = [...new Set(bars)].sort((a, b) => a - b);
  const why = inWb === k ? `${many(k, unit)} in bar ${wb} ${was} off pitch${octs}.`
    : inWb > 1 ? `${many(k, unit)} ${was} off pitch${octs}, most in bar ${wb}.`
    : `${many(k, unit)} ${was} off pitch${octs}, in bars ${uniq.slice(0, -1).join(', ')} and ${uniq[uniq.length - 1]}.`;
  return { why, tip: `listen back to bar ${wb}, then try again.` };
}

// The notes to find on the music, one row each: { i (note index, -1 for the whole take), cls, where, text }.
function grFixList(res, gradePitch) {
  if (!res?.notes || !res.diag || res.diag.heard === 0) return [];
  const tap = res.input === 'tap', band = !!res.band, key = !!(gradePitch && res.keyOff), rows = [];
  if (key) rows.push({ i: -1, cls: 'pitch', where: 'All notes', text: grHalfSteps(res.keyOff) + (res.keyOff < 0 ? ' low' : ' high') });
  const byNote = new Map();
  for (const s of grSlips(res, gradePitch)) { if (!byNote.has(s.i)) byNote.set(s.i, []); byNote.get(s.i).push(s.kind); }
  for (const [i, kinds] of byNote) {
    if (typeof i === 'string') continue;   // rests: listed after the notes
    const n = res.notes[i], has = k => kinds.includes(k);
    const when = has('early') ? 'Early' : has('late') ? 'Late' : '';
    const hold = has('short') ? grHeld(n.short) : '';
    const time = when && hold ? `${when}, ${hold}` : when || (hold && hold.charAt(0).toUpperCase() + hold.slice(1));
    const want = n.written != null ? grBare(n.written) : '';
    const sung = n.sungAs ? n.sungAs.replace(/-?\d+$/, '') : '';
    const pitch = has('wrong') ? (key ? 'off even in your own key' : time ? `${band ? 'played' : 'sang'} ${sung} (should be ${want})` : `${band ? 'played' : 'sang'} ${sung}, should be ${want}`)
      : has('octave') ? `${time ? '' : 'right note, '}an octave too ${n.octave > 0 ? 'high' : 'low'}`
      : has('none') ? 'no clear pitch' : '';
    const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
    const text = has('extra') ? `${n.taps} taps, should be one`
      : has('missed') ? (tap ? 'No tap' : 'Not heard')
      : time && pitch ? `${time}, ${has('none') ? 'with' : 'and'} ${pitch}` : cap(time || pitch);
    rows.push({ i, cls: grNoteMark(n), where: `Bar ${n.bar}, note ${n.idx}`, text });
  }
  res.notes.forEach((n, i) => {
    if (n.lost && !(typeof grHasExtraTaps === 'function' && grHasExtraTaps(n))) rows.push({ i, cls: 'missed', where: `Bar ${n.bar}, note ${n.idx}`, text: 'No credit: taps in the rest after it' });
  });
  for (const { k, r } of grRestSlips(res)) {
    const at = grRestAt(r);
    rows.push({ i: 'r' + k, cls: 'timing', where: `Bar ${r.bar}, rest`, text: `${r.held ? 'Held into it' : tap ? 'Tapped during it' : band ? 'Played over it' : 'Sang over it'}${at.includes(',') ? ` (${at.split(', ')[1]})` : ''}` });
  }
  return rows;
}

// The counts beside the marks key: [{ cls, k, label }], only marks that appear on this take.
function grKeyCounts(res, gradePitch) {
  if (!res?.notes) return [];
  const tap = res.input === 'tap', key = !!(gradePitch && res.keyOff), c = { ok: 0, timing: 0, missed: 0, pitch: 0 };
  for (const n of res.notes) c[grNoteMark(n)]++;
  const out = key
    ? [{ cls: 'ok', k: res.notes.filter(n => n.match && (n.status !== 'timing' || n.restOnly)).length, label: 'on time' }]
    : [{ cls: 'ok', k: c.ok, label: gradePitch ? 'right' : 'on time' }];
  out.push({ cls: 'timing', k: c.timing, label: res.notes.some(n => n.short) ? 'early, late or let go early' : res.notes.some(n => n.match && n.extraTaps) ? 'early, late or extra tap' : 'early or late' }, { cls: 'missed', k: c.missed, label: !tap ? 'not heard' : res.notes.some(n => n.lost || (!n.match && n.extraTaps >= 2)) ? 'no tap or extra taps' : 'no tap' });
  const rests = grRestSlips(res).length;
  const held = (res.restHits || []).some(r => r.held), tapped = (res.restHits || []).some(r => !r.held);
  if (rests) out.push({ cls: 'timing', k: rests, label: `${rests === 1 ? 'rest' : 'rests'} ${tap ? (held && tapped ? 'tapped during or held into' : held ? 'held into' : 'tapped during') : res.band ? 'played over' : 'sung over'}` });
  if (gradePitch) out.push({ cls: 'pitch', k: c.pitch, label: key ? `too ${res.keyOff < 0 ? 'low' : 'high'}` : c.pitch === 1 ? 'wrong note' : 'wrong notes' });
  out.push({ cls: 'extra', k: res.extra > 0 ? res.extra : 0, label: 'extra' });
  return out.filter(x => x.k > 0);
}

if (typeof window !== 'undefined') Object.assign(window, { grNoteMark, grWhy, grFixList, grKeyCounts });
