'use strict';
/* Interactive worksheets: checking answers (pure code, no screen). The same code can run on the
   homework server so a student's score is never taken on trust. */
var WS = globalThis.WS || (globalThis.WS = {});

// One question: is the answer right? `ans` is what the student gave (choice: the option number; others: text).
WS.gradeBlock = (b, ans) => {
  if (ans == null || String(ans).trim() === '') return false;
  if (b.type === 'choice') { const n = Number(ans); return Number.isInteger(n) && n === b.answer; }
  if (b.type === 'noteName' || b.type === 'text') {
    const accepted = [b.answer].concat(b.accept || []);
    // Note names keep their spelling (F# is not Gb); plain text normalizes accidental glyphs, case and spacing.
    const clean = b.type === 'text' ? s => String(s).trim().replace(/♯/g, '#').replace(/♭/g, 'b').replace(/♮/g, '').replace(/\s+/g, ' ').toLowerCase() : WS.norm;
    return accepted.some(a => clean(a) === clean(ans));
  }
  return false;
};

// Why the choice a student picked is wrong, when the question has a reason for it (gv 3 sets). '' otherwise.
WS.hintFor = (b, ans) => {
  if (b.type !== 'choice' || !b.hints || ans == null || String(ans).trim() === '') return '';
  const n = Number(ans);
  return Number.isInteger(n) && n !== b.answer ? String(b.hints[n] || '') : '';
};
// The reasons for every wrong choice picked: { questionId: hint }. Only call this when right/wrong may be shown.
WS.hintsFor = (blocks, answers) => {
  const out = {};
  for (const b of blocks) { const h = WS.hintFor(b, answers && answers[b.id]); if (h) out[b.id] = h; }
  return out;
};

// Whole worksheet: answers is { questionId: answer }. Unanswered questions score 0.
WS.gradeSheet = (blocks, answers) => {
  let earned = 0, possible = 0;
  const per = {};
  for (const b of blocks) {
    const pts = b.points || 1, ok = WS.gradeBlock(b, answers && answers[b.id]);
    per[b.id] = ok; possible += pts; if (ok) earned += pts;
  }
  return { earned, possible, pct: possible ? Math.round(earned * 100 / possible) : 0, per };
};
