'use strict';
/* Symbol pictures for worksheet questions: a short bar of music showing one marking (a dynamic, an
   articulation, a tempo word, a repeat or road-map sign). A picture is ordinary notation with a `mark`
   ({ clef, notes, durs, mark: 'staccato' }), so it draws everywhere a staff does: online, on paper and in
   "Copy as image". A teacher's own staff can carry a mark too (staccato dots on their own notes).
   WS.MARKS lists them, WS.markPicture(key) makes the standard bar for one, and WS.drawMark is called by
   WS.draw (ws-render.js) at three moments: 'stave' (before the staff is drawn: barlines, signs), 'notes'
   (before the notes are spaced: dots, accents, words) and 'after' (once they're drawn: hairpins, slurs, ties).
   The server loads this file too (the musical-terms set puts pictures on its questions), so nothing here
   touches the page until drawing time. */
var WS = globalThis.WS || (globalThis.WS = {});
(() => {
  // [label for the teacher, what it draws]. Words: [text, 'above'|'below', font style].
  WS.MARKS = {
    pp: ['Pianissimo (pp)', { word: ['pp', 'below', 'dyn'] }], p: ['Piano (p)', { word: ['p', 'below', 'dyn'] }],
    mp: ['Mezzo piano (mp)', { word: ['mp', 'below', 'dyn'] }], mf: ['Mezzo forte (mf)', { word: ['mf', 'below', 'dyn'] }],
    f: ['Forte (f)', { word: ['f', 'below', 'dyn'] }], ff: ['Fortissimo (ff)', { word: ['ff', 'below', 'dyn'] }],
    sfz: ['Sforzando (sfz)', { word: ['sfz', 'below', 'dyn'] }], fp: ['Fortepiano (fp)', { word: ['fp', 'below', 'dyn'] }],
    cresc: ['Crescendo (hairpin)', { hairpin: 1 }], decresc: ['Decrescendo (hairpin)', { hairpin: 2 }],
    largo: ['Largo', { word: ['Largo', 'above', 'tempo'] }], adagio: ['Adagio', { word: ['Adagio', 'above', 'tempo'] }],
    andante: ['Andante', { word: ['Andante', 'above', 'tempo'] }], moderato: ['Moderato', { word: ['Moderato', 'above', 'tempo'] }],
    allegro: ['Allegro', { word: ['Allegro', 'above', 'tempo'] }], presto: ['Presto', { word: ['Presto', 'above', 'tempo'] }],
    rit: ['Ritardando (rit.)', { word: ['rit.', 'above', 'ital'] }], accel: ['Accelerando (accel.)', { word: ['accel.', 'above', 'ital'] }],
    atempo: ['A tempo', { word: ['a tempo', 'above', 'ital'] }],
    staccato: ['Staccato', { art: 'a.' }], accent: ['Accent', { art: 'a>' }], tenuto: ['Tenuto', { art: 'a-' }],
    fermata: ['Fermata', { art: 'a@a', lastOnly: true }], legato: ['Legato (slur)', { slur: true }], tie: ['Tie', { tie: true }],
    repeat: ['Repeat sign', { repeat: true }], dc: ['Da capo (D.C.)', { word: ['D.C.', 'end', 'tempo'] }], ds: ['Dal segno (D.S.)', { word: ['D.S.', 'end', 'tempo'] }],
    fine: ['Fine', { word: ['Fine', 'end', 'tempo'], end: true }], coda: ['Coda', { coda: true }], endings: ['1st and 2nd endings', { endings: true }],
  };

  // How the builder's "Symbol picture" list is grouped.
  WS.MARK_GROUPS = [['Dynamics', ['pp', 'p', 'mp', 'mf', 'f', 'ff', 'sfz', 'fp', 'cresc', 'decresc']],
    ['Tempo', ['largo', 'adagio', 'andante', 'moderato', 'allegro', 'presto', 'rit', 'accel', 'atempo']],
    ['Articulation', ['staccato', 'accent', 'tenuto', 'fermata', 'legato', 'tie']],
    ['Repeats and road signs', ['repeat', 'dc', 'ds', 'fine', 'coda', 'endings']]];

  const n = (l, oct) => [{ l, acc: 0, oct }];
  // The bar each picture uses: four quarter notes, two tied half notes, or three short bars for the endings.
  WS.markPicture = key => {
    const m = WS.MARKS[key] && WS.MARKS[key][1];
    if (!m) return null;
    if (m.tie) return { clef: 'treble', notes: [n('G', 4), n('G', 4)], durs: ['h', 'h'], mark: key };
    // Short 2/4 bars, so the music and both endings fit on one line.
    if (m.endings) return { clef: 'treble', time: '2/4', notes: [n('G', 4), n('A', 4), n('G', 4), n('C', 5)], durs: ['q', 'q', 'h', 'h'], mark: key };
    return { clef: 'treble', notes: [n('G', 4), n('A', 4), n('B', 4), n('G', 4)], durs: ['q', 'q', 'q', 'q'], mark: key };
  };

  const FONTS = { dyn: ['Times', 20, 'bold italic'], tempo: ['Times', 15, 'bold'], ital: ['Times', 15, 'italic'] };
  // c = { VF, ctx, stave, notes, m: which bar (from 0), bars: how many }
  WS.drawMark = (phase, key, c) => {
    const m = WS.MARKS[key] && WS.MARKS[key][1], VF = c.VF;
    if (!m) return;
    const first = c.m === 0, last = c.m === c.bars - 1;
    if (phase === 'stave') {
      const B = VF.Barline.type, R = VF.Repetition.type;
      if (m.repeat) { if (first) c.stave.setBegBarType(B.REPEAT_BEGIN); if (last) c.stave.setEndBarType(B.REPEAT_END); }
      if (m.endings) {
        if (first) c.stave.setBegBarType(B.REPEAT_BEGIN);
        // The music, then a 1st ending that repeats back, then the 2nd ending to finish.
        if (c.m === c.bars - 2) { c.stave.setVoltaType(VF.Volta.type.BEGIN_END, '1.', -5); c.stave.setEndBarType(B.REPEAT_END); }
        if (last) { c.stave.setVoltaType(VF.Volta.type.BEGIN_END, '2.', -5); c.stave.setEndBarType(B.END); }
      }
      if (m.coda && first) c.stave.setRepetitionTypeLeft(R.CODA_LEFT, 0);
      if (m.end && last) c.stave.setEndBarType(B.END);
      return;
    }
    const ns = c.notes.filter(sn => !sn.isRest());
    if (!ns.length) return;
    if (phase === 'notes') {
      // Words: dynamics under the first note, tempo words over it, D.C. / D.S. / Fine over the last.
      const [text, where, font] = m.word || [], atEnd = where === 'end';
      if (m.word && (atEnd ? last : first)) {
        const J = VF.Annotation, a = new J(text);
        a.setFont(...FONTS[font]);
        a.setVerticalJustification(where === 'below' ? J.VerticalJustify.BOTTOM : J.VerticalJustify.TOP);
        if (where !== 'below') a.setJustification(atEnd ? J.Justify.RIGHT : J.Justify.LEFT);
        (atEnd ? ns[ns.length - 1] : ns[0]).addAnnotation(0, a);
      }
      // Dots, accents and lines go by the notehead (the side away from the stem); a fermata always sits on top.
      // (Stems point down from the middle line up, so that's where the marks flip.)
      const P = VF.Modifier.Position, stemDown = sn => sn.getKeyProps()[0].line >= 3;
      if (m.art) (m.lastOnly ? (last ? [ns[ns.length - 1]] : []) : ns).forEach(sn => sn.addArticulation(0,
        new VF.Articulation(m.art).setPosition(m.lastOnly || stemDown(sn) ? P.ABOVE : P.BELOW)));
      return;
    }
    // 'after': lines that join notes, inside one bar.
    const ctx = c.ctx, a = ns[0], z = ns[ns.length - 1];
    if (a === z) return;
    if (m.hairpin) new VF.StaveHairpin({ first_note: a, last_note: z }, m.hairpin).setContext(ctx).setPosition(VF.Modifier.Position.BELOW)
      .setRenderOptions({ height: 14, y_shift: -6, left_shift_px: 0, right_shift_px: 0 }).draw();
    if (m.slur) new VF.Curve(a, z, { cps: [{ x: 0, y: 12 }, { x: 0, y: 12 }] }).setContext(ctx).draw();
    if (m.tie) new VF.StaveTie({ first_note: a, last_note: z, first_indices: [0], last_indices: [0] }).setContext(ctx).draw();
  };
})();
