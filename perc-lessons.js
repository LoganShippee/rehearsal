'use strict';
/* Percussion lessons: ready-made rhythm homework for drummers, in teaching order. Picking one fills in the
   rhythms, a starting tempo, strictness and instructions; the teacher sets the tempo in the normal Tempo
   setting (each lesson suggests a Start → Goal → Stretch ladder so the same skill can be assigned again faster).
   Students tap the rhythm and the rhythm grader scores the timing; the printed sticking (R / L above each
   note), grace notes (flams, drags), accents and buzz marks are for the student to play and the teacher to
   check, not graded.
   Two kinds of lesson: Basics are generated from rhythm cells (every assignment gets a new exercise);
   Rudiments are a sticking pattern laid over a repeating rhythm (pattern()), the same every time.
   PERC_LESSONS.units = the lessons; PERC_LESSONS.build(id) = the settings for one lesson ("b3"), or null;
   PERC_LESSONS.pattern(spec, measures) = rhythm measures for a rudiment;
   PERC_LESSONS.hint(id) = the suggested tempos, for under the picker;
   PERC_LESSONS.optionsHTML(esc, sel) = the <optgroup>s for the homework drawer's picker. */
var PERC_LESSONS = (() => {
  const FORGIVING = 25, STANDARD = 50;            // the drawer's rhythm strictness slider (0–100)
  // cells = rhythms the exercise is built from (sight.js SR_SIMPLE / SR_COMPOUND); tempos = suggested Start, Goal, Stretch.
  // click: false = the metronome only counts in, so students keep the beat themselves.
  // pat = a rudiment: rh = the rhythm (RH keys below, repeated), stick = sticking (lowercase = grace notes before the
  // next main note: l = flam, ll = drag; spaces are just for reading), acc = '>' under the accented main notes, roll = 'z'.
  const UNITS = [
    // One new skill per lesson, in the same order as the band's Rhythm units (ids never change; only nums and order do).
    { id: 'b1', num: '1', group: 'Basics', title: 'Steady beat', cells: ['q'], tempos: [60, 80, 100], pass: 80, strict: FORGIVING, measures: 4,
      tip: 'Alternate hands: R L R L. Keep every note the same height and volume.' },
    { id: 'b2', num: '2', group: 'Basics', title: 'Long notes and rests', cells: ['q', 'h', 'w', 'qr', 'hr'], tempos: [70, 90, 110], pass: 80, strict: FORGIVING, measures: 4,
      tip: 'Count the long notes and rests out loud. Play only on the notes.' },
    { id: 'b3', num: '3', group: 'Basics', title: 'Eighth notes', cells: ['ee', 'q', 'h', 'qr'], tempos: [60, 80, 100], pass: 80, strict: FORGIVING, measures: 4,
      tip: 'Alternate hands: R L R L. Count "1 & 2 &".' },
    { id: 'b6t', num: '4', group: 'Basics', title: 'Ties', cells: ['q', 'h', 'ee'], ties: true, tempos: [60, 80, 100], pass: 85, strict: FORGIVING, measures: 4,
      tip: 'Play the first note of a tie and keep counting through the second. Don\'t play the second note.' },
    { id: 'b34', num: '5', group: 'Basics', title: 'Three-four time', ts: '3/4', cells: ['hd', 'h', 'q', 'ee', 'qr'], tempos: [60, 80, 100], pass: 85, strict: FORGIVING, measures: 4,
      tip: 'Count "1 2 3" in every measure. Hold the dotted half note for all three beats.' },
    { id: 'b6q', num: '6', group: 'Basics', title: 'Dotted quarter and eighth', cells: ['qde', 'q', 'ee', 'h'], tempos: [60, 80, 100], pass: 85, strict: FORGIVING, measures: 4,
      tip: 'Count "1 & 2" inside the dotted quarter, then play the eighth right on the "&".' },
    { id: 'b4', num: '7', group: 'Basics', title: 'Eighth rests and syncopation', cells: ['er', 'syn', 'ee', 'q', 'qr'], tempos: [60, 80, 100], pass: 85, strict: FORGIVING, measures: 4,
      tip: 'Keep counting "1 & 2 &" through the rests. Right hand on the beat, left on the "&".' },
    { id: 'b5a', num: '8', group: 'Basics', title: 'Steady sixteenth notes', cells: ['ssss', 'ee', 'q', 'qr'], tempos: [50, 70, 90], pass: 85, strict: FORGIVING, measures: 4,
      tip: 'Alternate hands: R L R L on each group of four. Count "1 e & a".' },
    { id: 'b5', num: '9', group: 'Basics', title: 'Sixteenth notes', cells: ['ssss', 'ess', 'sse', 'ee', 'q'], tempos: [50, 70, 90], pass: 85, strict: STANDARD, measures: 4,
      tip: 'Alternate hands: R L R L. Count "1 e & a".' },
    { id: 'b6', num: '10', group: 'Basics', title: 'Dotted rhythms and ties', cells: ['qde', 'des', 'q', 'ee'], ties: true, tempos: [60, 80, 100], pass: 85, strict: STANDARD, measures: 8,
      tip: 'Count the held notes all the way through. Don\'t play the second note of a tie.' },
    { id: 'b7', num: '11', group: 'Basics', title: 'Triplets in 3/4', ts: '3/4', cells: ['trip', 'q', 'ee', 'h'], tempos: [60, 80, 100], pass: 85, strict: STANDARD, measures: 8,
      tip: 'Triplets alternate: R L R, L R L. Count "1-trip-let".' },
    { id: 'b7b', num: '12', group: 'Basics', title: 'Six-eight time', ts: '6/8', cells: ['dq', 'eee', 'qe', 'eq', 'dh'], tempos: [40, 55, 70], pass: 85, strict: STANDARD, measures: 8,
      tip: 'Feel two big beats in each measure. The tempo is the dotted-quarter beat.' },
    { id: 'b8', num: '13', group: 'Basics', title: 'Tempo control', cells: ['q', 'h', 'ee', 'qr', 'er', 'syn', 'ssss', 'qde'], tempos: [72, 96, 120], pass: 85, strict: STANDARD, measures: 8, click: false,
      tip: 'The metronome only counts you in. Hold the tempo steady to the end.' },
    // Rudiments in John Wooton's Four Tier order. Stickings follow the PAS International Drum Rudiments.
    { id: 'r1', num: 'R1', group: 'Rudiments · Tier 1', title: 'Single stroke roll', pat: { rh: ['s4'], stick: 'RLRL' }, tempos: [70, 90, 110],
      tip: 'Alternate every note and keep both hands the same height.' },
    { id: 'r2', num: 'R2', group: 'Rudiments · Tier 1', title: 'Double stroke open roll', pat: { rh: ['s4'], stick: 'RRLL' }, tempos: [60, 80, 100],
      tip: 'Two even strokes per hand. Make the second stroke as loud as the first.' },
    { id: 'r3', num: 'R3', group: 'Rudiments · Tier 1', title: 'Single paradiddle', pat: { rh: ['s4'], stick: 'RLRR LRLL', acc: '>... >...' }, tempos: [60, 80, 100],
      tip: 'Accent the first note of each group, keep the other three soft.' },
    { id: 'r4', num: 'R4', group: 'Rudiments · Tier 1', title: 'Flam', pat: { rh: ['q'], stick: 'lR rL' }, tempos: [60, 80, 100],
      tip: 'The small grace note is a low, soft tap just before the main note. Both sticks land almost together: "fLAM".' },
    { id: 'r5', num: 'R5', group: 'Rudiments · Tier 1', title: 'Drag (ruff)', pat: { rh: ['q'], stick: 'llR rrL' }, tempos: [60, 75, 90],
      tip: 'Two soft bounces with one hand, then the main note with the other.' },
    { id: 'r6', num: 'R6', group: 'Rudiments · Tier 1', title: 'Multiple bounce (buzz) roll', pat: { rh: ['q'], stick: 'RL', roll: 'z' }, tempos: [60, 70, 80],
      tip: 'Press the stick into the head and let it buzz for the full length of the note. Start each buzz right on the beat.' },
    { id: 't1', num: 'T1', group: 'Rudiments · Tier 2', title: 'Single stroke four', pat: { rh: ['t16e'], stick: 'RLRL' }, tempos: [60, 80, 100],
      tip: 'Three quick notes starting on the beat, then a fourth on the "&". All single strokes. Count "1 la li &".' },
    { id: 't2', num: 'T2', group: 'Rudiments · Tier 2', title: 'Single stroke seven', pat: { rh: ['sx6', 'q'], stick: 'RLRLRLR LRLRLRL', acc: '......> ......>' }, tempos: [60, 75, 90],
      tip: 'Six even single strokes, then an accent on the next beat.' },
    { id: 't3', num: 'T3', group: 'Rudiments · Tier 2', title: 'Double paradiddle', pat: { rh: ['t8'], stick: 'RLRLRR LRLRLL', acc: '>..... >.....' }, tempos: [60, 80, 100],
      tip: 'Four singles, then a double. Accent the first note of each group.' },
    { id: 't4', num: 'T4', group: 'Rudiments · Tier 2', title: 'Triple paradiddle', pat: { rh: ['s4'], stick: 'RLRLRLRR LRLRLRLL', acc: '>....... >.......' }, tempos: [60, 80, 100],
      tip: 'Six singles, then a double. Accent the first note of each group.' },
    { id: 't5', num: 'T5', group: 'Rudiments · Tier 2', title: 'Paradiddle-diddle', pat: { rh: ['t8'], stick: 'RLRRLL', acc: '>.....' }, tempos: [60, 80, 100],
      tip: 'Two singles, then two doubles. Every group starts with the same hand.' },
    { id: 't6', num: 'T6', group: 'Rudiments · Tier 2', title: 'Five stroke roll', pat: { rh: ['s4', 'e_r'], stick: 'RRLLR LLRRL', acc: '....> ....>' }, tempos: [60, 75, 90],
      tip: 'Two doubles, then an accented single. Count the rest before the next roll.' },
    { id: 't7', num: 'T7', group: 'Rudiments · Tier 2', title: 'Seven stroke roll', pat: { rh: ['s4', 'sse'], stick: 'LLRRLLR RRLLRRL', acc: '......> ......>' }, tempos: [60, 75, 90],
      tip: 'Three doubles, then an accented single on the "&".' },
    { id: 't8', num: 'T8', group: 'Rudiments · Tier 2', title: 'Nine stroke roll', pat: { rh: ['s4', 's4', 'q', 'qr'], stick: 'RRLLRRLLR LLRRLLRRL', acc: '........> ........>' }, tempos: [60, 75, 90],
      tip: 'Four doubles, then an accented single on beat 3. Rest on beat 4.' },
    { id: 't9', num: 'T9', group: 'Rudiments · Tier 2', title: 'Flam tap', pat: { rh: ['e2'], stick: 'lRR rLL', acc: '>. >.' }, tempos: [60, 80, 100],
      tip: 'An accented flam, then a soft tap with the same hand. The grace note switches hands each beat.' },
    { id: 't10', num: 'T10', group: 'Rudiments · Tier 2', title: 'Flam accent', pat: { rh: ['t8'], stick: 'lRLR rLRL', acc: '>.. >..' }, tempos: [60, 80, 100],
      tip: 'Accented flam on the beat, then two soft taps. Count "1-trip-let".' },
    { id: 't11', num: 'T11', group: 'Rudiments · Tier 2', title: 'Single drag tap', pat: { rh: ['e2'], stick: 'llRL rrLR', acc: '.> .>' }, tempos: [60, 75, 90],
      tip: 'A soft drag on the beat, then an accented tap with the other hand on the "&".' },
    { id: 't12', num: 'T12', group: 'Rudiments · Tier 2', title: 'Lesson 25', pat: { rh: ['sse'], stick: 'llRLR rrLRL', acc: '..> ..>' }, tempos: [60, 75, 90],
      tip: 'Drag, tap, then an accented note on the "&". Then start the other hand.' },
    { id: 'p11', num: 'T13', group: 'Rudiments · Tier 3', title: 'Eleven stroke roll', pat: { rh: ['s4', 's4', 'sse', 'qr'], stick: 'RRLLRRLLRRL LLRRLLRRLLR', acc: '..........> ..........>' }, tempos: [60, 75, 90],
      tip: 'Five doubles into an accented release on the "&" of beat 3. Rest on beat 4 (PAS #12).' },
    { id: 'p13', num: 'T14', group: 'Rudiments · Tier 3', title: 'Thirteen stroke roll', pat: { rh: ['s4', 's4', 's4', 'q'], stick: 'RRLLRRLLRRLLR LLRRLLRRLLRRL', acc: '............> ............>' }, tempos: [60, 75, 90],
      tip: 'Six doubles into an accented release on beat 4 (PAS #13).' },
    { id: 'p15', num: 'T15', group: 'Rudiments · Tier 3', title: 'Fifteen stroke roll', pat: { rh: ['s4', 's4', 's4', 'sse'], stick: 'RRLLRRLLRRLLRRL LLRRLLRRLLRRLLR', acc: '..............> ..............>' }, tempos: [56, 72, 88],
      tip: 'Seven doubles into an accented release on the "&" of 4 (PAS #14).' },
    { id: 'p23', num: 'T16', group: 'Rudiments · Tier 3', title: 'Flamacue', pat: { rh: ['s4', 'q'], stick: 'lRLRLlR rLRLRrL', acc: '.>... .>...' }, tempos: [60, 75, 90],
      tip: 'Flam on the beat, accent the second sixteenth note ("e"), then end with a flam (PAS #23).' },
    { id: 'p28', num: 'T17', group: 'Rudiments · Tier 3', title: 'Swiss army triplet', pat: { rh: ['t8'], stick: 'lRRL', acc: '>..' }, tempos: [60, 80, 100],
      tip: 'Accented flam, a second tap on the same hand, then a tap on the other hand. The same hand leads every beat (PAS #28).' },
    { id: 'p38', num: 'T18', group: 'Rudiments · Tier 3', title: 'Single ratamacue', pat: { rh: ['t8', 'q'], stick: 'llRLRL rrLRLR', acc: '...> ...>' }, tempos: [56, 72, 88],
      tip: 'Soft drag into an eighth-note triplet ending on an accented quarter note (PAS #38).' },
  ];
  // rudiments all use these unless a unit says otherwise (Tier 1 is a student's first rudiments, so it's gentler)
  for (const u of UNITS) if (u.pat) Object.assign(u, /Tier 1/.test(u.group) ? { pass: 80, strict: FORGIVING, measures: 4 } : { pass: 85, strict: STANDARD, measures: 4 }, { ...u });

  // Rhythms a rudiment repeats (one beat-group each, simple meters). id = the sight.js rhythm cell it matches
  // (for counting), tup / tupN / tupOf = tuplet: how many notes, how many of the cell's notes, in the time of how many.
  const T = 1 / 6;
  const RH = {
    s4: { id: 'ssss', ev: [['16', .25], ['16', .25], ['16', .25], ['16', .25]] },
    e2: { id: 'ee', ev: [['8', .5], ['8', .5]] },
    q: { id: 'q', ev: [['q', 1]] },
    qr: { id: 'qr', ev: [['q', 1, 1]] },
    h: { id: 'h', ev: [['h', 2]] },
    w: { id: 'w', ev: [['w', 4]] },
    sse: { id: 'sse', ev: [['16', .25], ['16', .25], ['8', .5]] },
    e_r: { id: 'e_r', ev: [['8', .5], ['8', .5, 1]] },
    t8: { id: 'trip', ev: [['8', 1 / 3], ['8', 1 / 3], ['8', 1 / 3]], tup: 3 },
    t16e: { id: 't16e', ev: [['16', T], ['16', T], ['16', T], ['8', .5]], tup: 3, tupN: 3 },
    sx6: { id: 'sx6', ev: [['16', T], ['16', T], ['16', T], ['16', T], ['16', T], ['16', T]], tup: 6, tupOf: 4 },
  };
  const NOTE_RH = { '16': 's4', '8': 'e2', q: 'q', h: 'h', w: 'w' };       // older single-note-value patterns
  const lenOf = c => c.ev.reduce((a, e) => a + e[1], 0);

  // "lRLR rLRL" → [{ g: 'l', h: 'R' }, { h: 'L' }, …]
  function strokes(stick) {
    const out = [], re = /([rl]*)([RL])/g; let m;
    const s = String(stick || 'R').replace(/\s+/g, '');
    while ((m = re.exec(s))) out.push(m[1] ? { g: m[1], h: m[2] } : { h: m[2] });
    return out.length ? out : [{ h: 'R' }];
  }

  // Lay a sticking over a repeating rhythm for `measures` bars of ts (simple meters). Each played note gets
  // { h: 'R' | 'L', g: 'l', acc: 1, roll: 'z' } as its 4th item, which sight.js draws above the staff.
  function pattern(spec, measures, ts = '4/4') {
    const rh = (spec.rh || [NOTE_RH[spec.note] || 's4']).map(k => RH[k] || RH.s4);
    const st = strokes(spec.stick);
    const acc = String(spec.acc || '').replace(/\s+/g, '').split('');
    const barLen = typeof SR_METERS !== 'undefined' && SR_METERS[ts] ? SR_METERS[ts][0] : 4;
    let k = 0, ri = 0;
    const out = [];
    for (let m = 0; m < Math.max(1, Math.min(16, measures | 0)); m++) {
      const cells = [];
      let pos = 0;
      while (pos < barLen - 1e-9) {
        const c = rh[ri++ % rh.length];
        if (pos + lenOf(c) > barLen + 1e-9) break;
        const ev = c.ev.map(e => {
          if (e[2]) return e.slice();
          const mk = { ...st[k % st.length] };
          if (acc.length && acc[k % acc.length] === '>') mk.acc = 1;
          if (spec.roll) mk.roll = spec.roll;
          k++;
          return [e[0], e[1], 0, mk];
        });
        const cell = { id: c.id, ev };
        for (const f of ['tup', 'tupN', 'tupOf']) if (c[f]) cell[f] = c[f];
        cells.push(cell);
        pos += lenOf(c);
      }
      out.push(cells);
    }
    return out;
  }

  const find = id => UNITS.find(u => u.id === String(id || '').replace(/-\d$/, ''));   // "b3-1" (older Start/Goal/Stretch picks) → b3

  function build(id, tempoOverride) {
    const u = find(id);
    if (!u) return null;
    const tempo = tempoOverride != null && Number.isFinite(Number(tempoOverride)) ? Number(tempoOverride) : u.tempos[0];
    const click = u.click !== false;
    const ts = u.ts || '4/4';
    const cells = u.pat ? [...new Set(u.pat.rh.map(k => RH[k].id))].filter(c => typeof SR_SIMPLE === 'undefined' || SR_SIMPLE[c]) : u.cells.slice();
    const L = {
      rhythm: { ts, measures: u.measures, tempo, metronome: click, countIn: 1, sound: 'drum', cells: cells.length ? cells : ['ssss'], ties: !!u.ties, showCounts: true },
      showCounts: true,
      strictness: u.strict,
      title: u.title,
      instructions: `Play on a practice pad or snare into your microphone to record. ${u.pat ? 'Play the sticking printed above each note (R = right hand, L = left hand; small letters are grace notes). ' : ''}${u.tip}${click ? '' : ' The metronome stops after the count-in.'} Goal: ${u.pass}% on your best try.`,
    };
    if (u.pat) {
      L.rhythm.pattern = { ...u.pat, rh: u.pat.rh.slice() };
      L.measures = pattern(u.pat, u.measures, ts);
    }
    return L;
  }

  function hint(id) {
    const u = find(id);
    return u ? `Suggested tempos: ${u.tempos.join(' → ')} BPM (Start, Goal, Stretch). Set the tempo below.` : '';
  }

  function optionsHTML(esc, sel) {
    const cur = find(sel)?.id;
    return [...new Set(UNITS.map(u => u.group))].map(g => `<optgroup label="${esc(g)}">${
      UNITS.filter(u => u.group === g).map(u => `<option value="${u.id}" ${cur === u.id ? 'selected' : ''}>${esc(`${u.num}. ${u.title}`)}</option>`).join('')
    }</optgroup>`).join('');
  }

  function tempoLevels(id) {
    const u = find(id);
    if (!u) return [];
    return [
      { id: 'bronze', label: 'Bronze', bpm: u.tempos[0] },
      { id: 'silver', label: 'Silver', bpm: u.tempos[1] },
      { id: 'gold',   label: 'Gold',   bpm: u.tempos[2] },
    ];
  }

  return { units: UNITS, rhythms: RH, build, pattern, hint, optionsHTML, tempoLevels };
})();
