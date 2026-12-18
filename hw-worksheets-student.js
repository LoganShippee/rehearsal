'use strict';
/* Student homework: theory worksheets. Adds cards to the "Homework" list and a screen to answer one.
   The server builds this student's questions and does the grading, so nothing here knows the answers
   until the server sends them (when the teacher's "Show answers" setting allows). Answers in progress are
   kept on this device, so a closed tab or a dead battery doesn't lose them.
   Uses hw-student.js helpers ($, esc, HW_STATE, HW_API). */

function hwWsDue(w) { return w.dueAt ? `Due ${hwFmtDue(w.dueAt)}` : ''; }

// When this worksheet shows right/wrong and the answers, in words (matches worksheets-rules.js feedbackFor).
function hwWsWhenAnswers(w) {
  const due = w.dueAt != null, limited = w.maxAttempts != null, atDue = due && (!w.perStudent || w.latePolicy === 'lock');
  const later = !w.perStudent && due ? 'after the due date' : [limited ? 'after your last try' : '', atDue ? 'after the due date' : ''].filter(Boolean).join(' or ');
  if (w.showAnswers === 'after_try') return 'You see the right answers after every try.';
  if (w.showAnswers === 'never') return 'You see your score after each try.';
  if (w.showAnswers === 'marks') return 'You see which answers are right after every try.' + (later ? ` The right answers show ${later}.` : '');
  if (w.showAnswers === 'due') return due ? 'Your score shows after each try. Right and wrong answers show after the due date.' : limited ? 'Right and wrong answers show after your last try.' : 'You see your score after each try.';
  return 'You see your score after each try.' + (later ? ` Right and wrong answers show ${later}.` : '');
}

// Answers in progress, kept on this device for each student and worksheet.
const hwWsDraftKey = id => `rehearsal.hw.ws:${HW_STATE.session?.student?.id || 'me'}:${id}`;
function hwWsDraft(id) { try { return JSON.parse(localStorage.getItem(hwWsDraftKey(id)) || 'null'); } catch { return null; } }
function hwWsKeep(id, answers) { try { localStorage.setItem(hwWsDraftKey(id), JSON.stringify(answers)); } catch { } }
function hwWsForget(id) { try { localStorage.removeItem(hwWsDraftKey(id)); } catch { } }

// Add worksheet cards under the assignments (or alone when there are no other assignments).
function hwWsAppendCards(grid) {
  const list = HW_STATE.worksheets || [];
  if (!list.length) return;
  const readOnly = HW_STATE.session?.class?.acceptingSubmissions === false;
  const html = list.map(w => {
    const left = w.attemptsRemaining, score = w.scorePct ?? w.bestPct;
    const done = score != null, closed = !!w.closed || (left != null && left <= 0);
    const pills = [done ? `<span class="hw-pill score">Done · ${score}%</span>` : (closed ? '<span class="hw-pill locked">Closed</span>' : '<span class="hw-pill draft">To do</span>'),
      w.late ? '<span class="hw-pill flag">Late</span>' : (!done && w.pastDue && !closed ? '<span class="hw-pill flag">Past due</span>' : '')].join('');
    const tries = w.maxAttempts != null && w.maxAttempts > 1 && !closed ? `${left} ${left === 1 ? 'try' : 'tries'} left` : '';
    const cta = closed || (readOnly && done) ? 'View' : (done ? 'Try again' : (hwWsDraft(w.id) ? 'Keep going' : 'Open'));
    return `<article class="hw-asgn-card${done || closed ? ' is-done' : ''}" data-ws="${esc(w.id)}">
      <div style="display:flex;flex-direction:column;gap:8px">
        <div class="hw-asgn-badges"><span class="hw-pill type">Theory worksheet</span>${pills}</div>
        <h3>${esc(w.title)}</h3>
        ${w.instructions ? `<p class="hw-asgn-desc">${esc(w.instructions)}</p>` : ''}
      </div>
      <div class="hw-asgn-foot">
        <div class="hw-asgn-meta">${w.dueAt ? `<span>${esc(hwWsDue(w))}</span>` : ''}${tries ? `<span class="${w.dueAt ? 'hw-meta-dot' : ''}">${esc(tries)}</span>` : ''}</div>
        <button type="button" class="hw-btn" data-open-ws="${esc(w.id)}">${cta}</button>
      </div></article>`;
  }).join('');
  grid.insertAdjacentHTML('beforeend', html);
  grid.querySelectorAll('[data-open-ws]').forEach(b => { b.onclick = () => hwWsOpen(b.dataset.openWs); });
}

function hwWsBack() {
  hwSetView('list');
  hwRenderAssignmentList();
}

// The line under the title: due date, the score that counts, tries left.
function hwWsMeta(w) {
  const left = w.attemptsRemaining, score = w.scorePct ?? w.bestPct;
  const scoreWord = { last: 'Score (last try)', avg: 'Score (average of tries)' }[w.gradePolicy] || 'Best score';
  return [hwWsDue(w), w.late ? 'Turned in late' : '', score != null ? `${scoreWord} ${score}%` : '',
    left != null && !w.closed ? `${left} ${left === 1 ? 'try' : 'tries'} left` : ''].filter(Boolean).join(' · ');
}

async function hwWsOpen(id) {
  const host = $('#hw-ws-view');
  if (!host) return;
  hwSetView('worksheet');   // hides the list; the sheet's own screen is shown below
  host.hidden = false;
  host.innerHTML = '<div class="hw-empty">Loading your worksheet…</div>';
  // Staffs are drawn with VexFlow, which the student page loads on first use (hw-notation.js).
  const [res] = await Promise.all([HW_API.getWorksheet(id), typeof hwVexReady === 'function' ? hwVexReady() : null]);
  if (!res.ok) {
    host.innerHTML = `<div class="hw-auth-err">${esc(res.error || 'Could not open this worksheet.')}</div><button type="button" class="hw-btn" id="hw-ws-back">← All assignments</button>`;
    $('#hw-ws-back').onclick = hwWsBack;
    return;
  }
  let w = res.worksheet;
  const review = res.review;
  host.innerHTML = `<div class="hw-back-bar"><button type="button" class="hw-btn hw-back-btn" id="hw-ws-back"><span class="hw-back-arrow" aria-hidden="true">←</span> All assignments</button>
      <span class="hw-back-title">${esc(w.title)}</span></div>
    <div class="hw-card hw-ws-card">
      <div class="hw-ws-head">
        ${w.instructions ? `<p class="hw-instr">${esc(w.instructions)}</p>` : ''}
        <div class="hw-submeta" id="hw-ws-meta"></div>
        <div class="hw-submeta" id="hw-ws-when"></div>
        <div id="hw-ws-note" class="hw-auth-err" hidden role="alert"></div>
      </div>
      <div class="ws-page ws-embed" id="hw-ws-sheet"></div>
    </div>`;
  $('#hw-ws-back').onclick = hwWsBack;
  const meta = $('#hw-ws-meta'), note = $('#hw-ws-note'), say = t => { note.hidden = !t; note.textContent = t || ''; };
  meta.textContent = hwWsMeta(w);
  const hasQs = Array.isArray(res.questions) && res.questions.length > 0;
  $('#hw-ws-when').hidden = !hasQs;
  if (hasQs) $('#hw-ws-when').textContent = hwWsWhenAnswers(w);

  // Closed (no tries left, past due, or the answers are out): show the last try, marked as far as the teacher allows.
  if (w.closed) {
    say(w.closedReason || 'This worksheet is closed.');
    hwWsForget(id);
    if (!review) return;
    const ro = WS.mount($('#hw-ws-sheet'), { blocks: res.questions, trailingLessons: res.trailingLessons || [], practice: false, server: true, initial: review.answers, onSubmit: () => { } });
    ro.showResults(hasQs ? review.results : null, hasQs ? review.answerKey : null, hasQs ? `Try ${review.attemptNum}: ${review.scorePct}%` : 'Marked as read.', true, review.hints);
    return;
  }

  // Coming back for another try: their saved answers, or the last try's, with its marks if the teacher shows them.
  const draft = hwWsDraft(id);
  const sheet = WS.mount($('#hw-ws-sheet'), {
    blocks: res.questions, trailingLessons: res.trailingLessons || [], practice: false, server: true,
    initial: draft || (review && review.answers) || null,
    onChange: answers => hwWsKeep(id, answers),
    onSubmit: async answers => {
      say('');
      const r = await HW_API.submitWorksheet(id, answers);
      if (!r.ok) { say(r.error || 'Could not turn this in. Try again.'); $('#hw-ws-sheet .ws-score').textContent = ''; return; }
      hwWsForget(id);
      window.HW_STUDENT_HOME?.recordDay();
      const s = r.submission, remaining = r.attemptsRemaining;
      if (r.worksheet) w = r.worksheet;
      const lock = remaining === 0 || !!w.closed;
      const more = lock ? (remaining === 0 ? ' No tries left.' : '')
        : remaining ? ` ${remaining} ${remaining === 1 ? 'try' : 'tries'} left, so you can fix your answers and turn it in again.`
          : ' You can fix your answers and turn it in again.';
      const msg = hasQs ? `Score: ${s.scorePct}% (${s.earned} of ${s.possible}).${s.late ? ' Turned in after the due date.' : ''}${more}` : 'Marked as read.';
      sheet.showResults(hasQs ? r.results : null, hasQs ? r.answerKey : null, msg, lock, r.hints);
      meta.textContent = hwWsMeta(w);
      hwRefreshAssignments().catch(() => { });   // so the list shows it as done when you go back
    },
  });
  // The marks belong to the last try's answers, so they only go on when those are the answers showing.
  if (review && !draft && (review.results || review.answerKey)) sheet.showResults(hasQs ? review.results : null, hasQs ? review.answerKey : null, hasQs ? `Last try: ${review.scorePct}%` : 'Marked as read.', false, review.hints);
  else if (review) $('#hw-ws-sheet .ws-score').textContent = hasQs ? `Last try: ${review.scorePct}%` : 'Marked as read.';
}
