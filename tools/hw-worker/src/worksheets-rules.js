// Theory worksheet rules with no database in them, so they can be tested on their own:
// when a student sees right/wrong and the answers, whether a try is late or closed, which try counts,
// and how a class did on each part. worksheets.js uses these for students, results and the gradebook.

import { WS } from './worksheets-core.js';

export const SHOW_ANSWERS = ['after_try', 'marks', 'last_try', 'due', 'never'];
export const LATE_POLICIES = ['accept', 'lock'];
export const GRADE_POLICIES = ['best', 'last', 'avg'];

const dueOf = row => (row.due_at != null ? Number(row.due_at) : null);
export const isPastDue = (row, now) => { const d = dueOf(row); return d != null && now > d; };
export const isLate = (row, submittedAt) => isPastDue(row, Number(submittedAt));

// What a student may see right now. remaining = tries left (null = unlimited).
//   marks: which questions were right; key: the right answers and explanations.
// Answers wait for the last try, or for the due date when that comes first. When everyone has the same
// questions and there is a due date, they wait for the due date, so the first student done can't hand them out.
export function feedbackFor(row, remaining, now) {
  const mode = SHOW_ANSWERS.includes(row.show_answers) ? row.show_answers : 'last_try';
  const pastDue = isPastDue(row, now), hasDue = dueOf(row) != null, lastTryDone = remaining === 0;
  const shared = !Number(row.per_student);
  // Same questions for everyone: answers wait for the due date (if there is one), so nobody can pass them on.
  // Own questions each: after the last try, or at the due date only when late work isn't taken anyway, so a
  // student with tries left who is still allowed to turn it in late isn't shown the answers and shut out.
  const later = shared && hasDue ? pastDue : (lastTryDone || (pastDue && row.late_policy === 'lock'));
  if (mode === 'never') return { marks: false, key: false };
  if (mode === 'after_try') return { marks: true, key: true };
  if (mode === 'marks') return { marks: true, key: later };
  if (mode === 'due') { const k = hasDue ? pastDue : lastTryDone; return { marks: k, key: k }; }
  return { marks: later, key: later };   // last_try
}

// Can this student turn in another try? Answers in plain words when not.
export function closedReason(row, used, now, maxEver) {
  const max = row.max_attempts != null ? Number(row.max_attempts) : null;
  if (used >= maxEver || (max != null && used >= max)) return 'You have used all your tries on this worksheet.';
  if (row.late_policy === 'lock' && isPastDue(row, now)) return 'This worksheet was due already, so it can’t be turned in now.';
  // Answers shown because the due date passed (not because the teacher shows them after every try): a new try
  // now could just copy them.
  // With the same questions for everyone, that holds for a student who hasn't started too.
  if (row.show_answers !== 'after_try' && (used > 0 || !Number(row.per_student)) && feedbackFor(row, max != null ? max - used : null, now).key) {
    return 'The answers are showing now, so this worksheet is closed.';
  }
  return '';
}

// The score that counts for a student's tries (each { score_pct }), as a whole number, or null with no tries.
export function keptScore(tries, policy) {
  if (!tries || !tries.length) return null;
  const pcts = tries.map(t => Number(t.score_pct));
  if (policy === 'last') return pcts[pcts.length - 1];
  if (policy === 'avg') return Math.round(pcts.reduce((s, p) => s + p, 0) / pcts.length);
  return Math.max(...pcts);
}
// The try a teacher looks at first: the last one for "last" and "avg", the best one otherwise (latest of equal bests).
export function keptTry(tries, policy) {
  if (!tries || !tries.length) return null;
  if (policy !== 'best') return tries[tries.length - 1];
  return tries.reduce((b, t) => (Number(t.score_pct) >= Number(b.score_pct) ? t : b), tries[0]);
}

export const answerText = b => (b.type === 'choice' ? b.options[b.answer] : b.answer);
// What a student put, in words (a choice's text rather than its number).
export function givenText(q, a) {
  if (a === undefined || a === null || a === '') return '';
  if (q.type === 'choice') { const t = q.options && q.options[Number(a)]; return t === undefined ? '' : String(t); }
  return String(a);
}

// A short name for each part of a worksheet: a question set's name, or the teacher's own question.
export function partLabels(sheet) {
  const out = {};
  (sheet.blocks || []).forEach((b, i) => {
    if (b.type === 'lesson') return;   // a lesson has no questions, so it isn't a part to score (numbers still count it, as the builder does)
    const name = b.type === 'gen' ? (WS.GEN_INFO[b.gen] ? WS.GEN_INFO[b.gen].label : b.gen) : 'Your question: ' + String(b.prompt || '').slice(0, 60);
    out[b.id] = `Part ${i + 1}: ${name}`;
  });
  return out;
}
export const partOf = qid => String(qid).split('.')[0];

/* How the class did on each part, and on each question when everyone had the same questions.
   graded = [{ questions, answers }] — one per student who turned it in (their counting try).
   Returns { parts: [{ id, label, right, total }], questions: [{ id, part, prompt, answer, right, total, topWrong }] }. */
export function itemAnalysis(sheet, graded, shared) {
  const labels = partLabels(sheet), parts = new Map(), qs = new Map();
  for (const id of Object.keys(labels)) parts.set(id, { id, label: labels[id], right: 0, total: 0 });
  for (const g of graded) {
    for (const q of g.questions) {
      const ok = WS.gradeBlock(q, g.answers[q.id]), p = parts.get(partOf(q.id));
      if (p) { p.total++; if (ok) p.right++; }
      if (!shared) continue;
      let e = qs.get(q.id);
      if (!e) { e = { id: q.id, part: partOf(q.id), prompt: q.prompt, answer: answerText(q), right: 0, total: 0, wrongs: {} }; qs.set(q.id, e); }
      e.total++;
      if (ok) e.right++;
      else { const t = givenText(q, g.answers[q.id]) || '(no answer)'; e.wrongs[t] = (e.wrongs[t] || 0) + 1; }
    }
  }
  const questions = [...qs.values()].map(e => {
    const top = Object.entries(e.wrongs).sort((a, b) => b[1] - a[1])[0];
    const { wrongs, ...rest } = e;
    return { ...rest, topWrong: top ? { text: top[0], count: top[1] } : null };
  });
  return { parts: [...parts.values()], questions };
}
