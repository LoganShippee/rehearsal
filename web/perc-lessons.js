'use strict';
/* Percussion lessons: ready-made rhythm homework for drummers, in teaching order. Each unit has three
   tempo steps (Start, Goal, Stretch), so a teacher can assign the same skill again a little faster.
   Students tap the rhythm and the rhythm grader scores the timing; the printed sticking (R / L above each
   note), accents and buzz marks are for the student to play and the teacher to check, not graded.
   Two kinds of unit: Basics are generated from rhythm cells (every assignment gets a new exercise);
   Rudiments are a sticking pattern laid over one note value (pattern()), the same every time.
   PERC_LESSONS.units = the units; PERC_LESSONS.build(id) = the settings for one step ("b3-1"), or null;
   PERC_LESSONS.pattern(spec, measures) = rhythm measures for a rudiment;
   PERC_LESSONS.optionsHTML(esc, sel) = the <optgroup>s for the homework drawer's picker. */
var PERC_LESSONS = (() => {
  const FORGIVING = 25, STANDARD = 50;            // the drawer's rhythm strictness slider (0–100)
  const STEPS = ['Start', 'Goal', 'Stretch'];
  // cells = rhythms the exercise is built from (sight.js SR_SIMPLE / SR_COMPOUND); tempos = Start, Goal, Stretch.
  // noClick = metronome only counts in (from that step on), so students keep the beat themselves.
  // pat = a rudiment: note value, sticking (spaces are just for reading), accents ('>' under the stroke) and roll.
  const UNITS = [
    { id: 'b1', num: '1', group: 'Basics', title: 'Steady beat', cells: ['q'], tempos: [60, 80, 100], pass: 90, strict: FORGIVING, measures: 4, noClick: 2,
      tip: 'Alternate hands: R L R L. Keep every note the same height and volume.' },
    { id: 'b2', num: '2', group: 'Basics', title: 'Long notes and quarter rests', cells: ['q', 'h', 'w', 'qr', 'hr'], tempos: [70, 90, 110], pass: 90, strict: FORGIVING, measures: 4,
      tip: 'Count the long notes and rests out loud. Play only on the notes.' },
    { id: 'b3', num: '3', group: 'Basics', title: 'Eighth notes', cells: ['ee', 'q', 'h', 'qr'], tempos: [60, 80, 100], pass: 90, strict: FORGIVING, measures: 4,
      tip: 'Alternate hands: R L R L. Count "1 & 2 &".' },
    { id: 'b4', num: '4', group: 'Basics', title: 'Eighth rests and syncopation', cells: ['er', 'syn', 'ee', 'q', 'qr'], tempos: [60, 80, 100], pass: 85, strict: STANDARD, measures: 4,
      tip: 'Keep counting "1 & 2 &" through the rests. Right hand on the beat, left on the "&".' },
    { id: 'b5', num: '5', group: 'Basics', title: 'Sixteenth notes', cells: ['ssss', 'ess', 'sse', 'ee', 'q'], tempos: [50, 70, 90], pass: 85, strict: STANDARD, measures: 4,
      tip: 'Alternate hands: R L R L. Count "1 e & a".' },
    { id: 'b6', num: '6', group: 'Basics', title: 'Dotted rhythms and ties', cells: ['qde', 'des', 'q', 'ee'], ties: true, tempos: [60, 80, 100], pass: 85, strict: STANDARD, measures: 8,
      tip: 'Count the held notes all the way through. Don\'t play the second note of a tie.' },
    { id: 'b7', num: '7a', group: 'Basics', title: 'Triplets in 3/4', ts: '3/4', cells: ['trip', 'q', 'ee', 'h'], tempos: [60, 80, 100], pass: 85, strict: STANDARD, measures: 8,
      tip: 'Triplets alternate: R L R, L R L. Count "1-trip-let".' },
    { id: 'b7b', num: '7b', group: 'Basics', title: 'Six-eight time', ts: '6/8', cells: ['dq', 'eee', 'qe', 'eq', 'dh'], tempos: [40, 55, 70], pass: 85, strict: STANDARD, measures: 8,
      tip: 'Feel two big beats in each measure. The tempo is the dotted-quarter beat.' },
    { id: 'b8', num: '8', group: 'Basics', title: 'Tempo control', cells: ['q', 'h', 'ee', 'qr', 'er', 'syn', 'ssss', 'qde'], tempos: [72, 96, 120], pass: 85, strict: STANDARD, measures: 8, noClick: 0,
      tip: 'The metronome only counts you in. Hold the tempo steady to the end.' },
    // Rudiments, Tier 1 (John Wooton's Four Tier order). Stickings follow the PAS International Drum Rudiments.
    { id: 'r1', num: 'R1', group: 'Rudiments · Tier 1', title: 'Single stroke roll', pat: { note: '16', stick: 'RLRL' }, tempos: [70, 90, 110], pass: 85, strict: STANDARD, measures: 4,
      tip: 'Alternate every note and keep both hands the same height.' },
    { id: 'r2', num: 'R2', group: 'Rudiments · Tier 1', title: 'Double stroke open roll', pat: { note: '16', stick: 'RRLL' }, tempos: [60, 80, 100], pass: 85, strict: STANDARD, measures: 4,
      tip: 'Two even strokes per hand. Make the second stroke as loud as the first.' },
    { id: 'r3', num: 'R3', group: 'Rudiments · Tier 1', title: 'Single paradiddle', pat: { note: '16', stick: 'RLRR LRLL', acc: '>... >...' }, tempos: [60, 80, 100], pass: 85, strict: STANDARD, measures: 4,
      tip: 'Accent the first note of each group, keep the other three soft.' },
    { id: 'r4', num: 'R4', group: 'Rudiments · Tier 1', title: 'Multiple bounce (buzz) roll', pat: { note: 'h', stick: 'RL', roll: 'z' }, tempos: [60, 70, 80], pass: 85, strict: STANDARD, measures: 4,
      tip: 'Press the stick into the head and let it buzz for the whole note. Start each buzz right on the beat.' },
  ];
  // note value → [VexFlow duration, length in quarter notes, rhythm cell id (for counting syllables), notes per cell]
  const NOTE = { '16': ['16', .25, 'ssss', 4], '8': ['8', .5, 'ee', 2], q: ['q', 1, 'q', 1], h: ['h', 2, 'h', 1], w: ['w', 4, 'w', 1] };

  // Lay a sticking over one note value for `measures` bars of ts (simple meters). Each note gets
  // { h: 'R' | 'L', acc: 1, roll: 'z' } as its 4th item, which sight.js draws above the staff.
  function pattern(spec, measures, ts = '4/4') {
    const [dur, len, cellId, per] = NOTE[spec.note] || NOTE['16'];
    const stick = String(spec.stick || 'R').replace(/\s+/g, '').split('');
    const acc = String(spec.acc || '').replace(/\s+/g, '').split('');
    const barLen = typeof SR_METERS !== 'undefined' && SR_METERS[ts] ? SR_METERS[ts][0] : 4;
    const perBar = Math.round(barLen / len);
    let k = 0;
    const out = [];
    for (let m = 0; m < Math.max(1, Math.min(16, measures | 0)); m++) {
      const cells = [];
      for (let i = 0; i < perBar; i += per) {
        const ev = [];
        for (let j = 0; j < per && i + j < perBar; j++, k++) {
          const mk = { h: stick[k % stick.length] };
          if (acc.length && acc[k % acc.length] === '>') mk.acc = 1;
          if (spec.roll) mk.roll = spec.roll;
          ev.push([dur, len, 0, mk]);
        }
        cells.push({ id: cellId, ev });
      }
      out.push(cells);
    }
    return out;
  }

  function build(id) {
    const m = /^(\w+?)-(\d)$/.exec(String(id || ''));
    const u = m && UNITS.find(x => x.id === m[1]);
    const step = m ? Number(m[2]) : -1;
    if (!u || !(step >= 0 && step < STEPS.length)) return null;
    const tempo = u.tempos[step];
    const click = u.noClick == null || step < u.noClick;
    const counts = step === 0;                       // first step prints the counts, later steps read without them
    const ts = u.ts || '4/4';
    const cells = u.pat ? [(NOTE[u.pat.note] || NOTE['16'])[2]] : u.cells.slice();
    const L = {
      rhythm: { ts, measures: u.measures, tempo, metronome: click, countIn: 1, sound: 'drum', cells, ties: !!u.ties, showCounts: counts },
      showCounts: counts,
      strictness: u.strict,
      title: `${u.title} — ${tempo} BPM`,
      instructions: `Play on a practice pad or snare and tap along to record. ${u.pat ? 'Play the sticking printed above each note (R = right hand, L = left hand). ' : ''}${u.tip}${click ? '' : ' The metronome stops after the count-in.'} Goal: ${u.pass}% on your best try.`,
    };
    if (u.pat) {
      L.rhythm.pattern = { ...u.pat };
      L.measures = pattern(u.pat, u.measures, ts);
    }
    return L;
  }

  function optionsHTML(esc, sel) {
    return UNITS.map(u => `<optgroup label="${esc(`${u.group}: ${u.num}. ${u.title}`)}">${
      u.tempos.map((t, s) => { const id = `${u.id}-${s}`; return `<option value="${id}" ${sel === id ? 'selected' : ''}>${esc(`${u.title} — ${STEPS[s]} (${t} BPM)`)}</option>`; }).join('')
    }</optgroup>`).join('');
  }

  return { units: UNITS, steps: STEPS, build, pattern, optionsHTML };
})();
