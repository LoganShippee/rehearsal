'use strict';
/* Percussion lessons: ready-made rhythm homework for drummers, in teaching order. Each unit has three
   tempo steps (Start, Goal, Stretch), so a teacher can assign the same skill again a little faster.
   Students tap the rhythm and the rhythm grader scores the timing; stickings in the instructions are
   for practice and are not graded.
   PERC_LESSONS.units = the units; PERC_LESSONS.build(id) = the settings for one step ("b3-1"), or null;
   PERC_LESSONS.optionsHTML(esc, sel) = the <optgroup>s for the homework drawer's picker. */
var PERC_LESSONS = (() => {
  const FORGIVING = 25, STANDARD = 50;            // the drawer's rhythm strictness slider (0–100)
  const STEPS = ['Start', 'Goal', 'Stretch'];
  // cells = rhythms the exercise is built from (sight.js SR_SIMPLE / SR_COMPOUND); tempos = Start, Goal, Stretch.
  // noClick = metronome only counts in (from that step on), so students keep the beat themselves.
  const UNITS = [
    { id: 'b1', num: '1', title: 'Steady beat', cells: ['q'], tempos: [60, 80, 100], pass: 90, strict: FORGIVING, measures: 4, noClick: 2,
      tip: 'Alternate hands: R L R L. Keep every note the same height and volume.' },
    { id: 'b2', num: '2', title: 'Long notes and quarter rests', cells: ['q', 'h', 'w', 'qr', 'hr'], tempos: [70, 90, 110], pass: 90, strict: FORGIVING, measures: 4,
      tip: 'Count the long notes and rests out loud. Play only on the notes.' },
    { id: 'b3', num: '3', title: 'Eighth notes', cells: ['ee', 'q', 'h', 'qr'], tempos: [60, 80, 100], pass: 90, strict: FORGIVING, measures: 4,
      tip: 'Alternate hands: R L R L. Count "1 & 2 &".' },
    { id: 'b4', num: '4', title: 'Eighth rests and syncopation', cells: ['er', 'syn', 'ee', 'q', 'qr'], tempos: [60, 80, 100], pass: 85, strict: STANDARD, measures: 4,
      tip: 'Keep counting "1 & 2 &" through the rests. Right hand on the beat, left on the "&".' },
    { id: 'b5', num: '5', title: 'Sixteenth notes', cells: ['ssss', 'ess', 'sse', 'ee', 'q'], tempos: [50, 70, 90], pass: 85, strict: STANDARD, measures: 4,
      tip: 'Alternate hands: R L R L. Count "1 e & a".' },
    { id: 'b6', num: '6', title: 'Dotted rhythms and ties', cells: ['qde', 'des', 'q', 'ee'], ties: true, tempos: [60, 80, 100], pass: 85, strict: STANDARD, measures: 8,
      tip: 'Count the held notes all the way through. Don\'t play the second note of a tie.' },
    { id: 'b7', num: '7a', title: 'Triplets in 3/4', ts: '3/4', cells: ['trip', 'q', 'ee', 'h'], tempos: [60, 80, 100], pass: 85, strict: STANDARD, measures: 8,
      tip: 'Triplets alternate: R L R, L R L. Count "1-trip-let".' },
    { id: 'b7b', num: '7b', title: 'Six-eight time', ts: '6/8', cells: ['dq', 'eee', 'qe', 'eq', 'dh'], tempos: [40, 55, 70], pass: 85, strict: STANDARD, measures: 8,
      tip: 'Feel two big beats in each measure. The tempo is the dotted-quarter beat.' },
    { id: 'b8', num: '8', title: 'Tempo control', cells: ['q', 'h', 'ee', 'qr', 'er', 'syn', 'ssss', 'qde'], tempos: [72, 96, 120], pass: 85, strict: STANDARD, measures: 8, noClick: 0,
      tip: 'The metronome only counts you in. Hold the tempo steady to the end.' },
  ];

  function build(id) {
    const m = /^(\w+?)-(\d)$/.exec(String(id || ''));
    const u = m && UNITS.find(x => x.id === m[1]);
    const step = m ? Number(m[2]) : -1;
    if (!u || !(step >= 0 && step < STEPS.length)) return null;
    const tempo = u.tempos[step];
    const click = u.noClick == null || step < u.noClick;
    const counts = step === 0;                       // first step prints the counts, later steps read without them
    return {
      rhythm: { ts: u.ts || '4/4', measures: u.measures, tempo, metronome: click, countIn: 1, sound: 'drum', cells: u.cells.slice(), ties: !!u.ties, showCounts: counts },
      showCounts: counts,
      strictness: u.strict,
      title: `${u.title} — ${tempo} BPM`,
      instructions: `Play on a practice pad or snare and tap along to record. ${u.tip}${click ? '' : ' The metronome stops after the count-in.'} Goal: ${u.pass}% on your best try.`,
    };
  }

  function optionsHTML(esc, sel) {
    return UNITS.map(u => `<optgroup label="${esc(`${u.num}. ${u.title}`)}">${
      u.tempos.map((t, s) => { const id = `${u.id}-${s}`; return `<option value="${id}" ${sel === id ? 'selected' : ''}>${esc(`${u.title} — ${STEPS[s]} (${t} BPM)`)}</option>`; }).join('')
    }</optgroup>`).join('');
  }

  return { units: UNITS, steps: STEPS, build, optionsHTML };
})();
