'use strict';
/* Student homework: theory worksheets. Adds cards to the "Homework" list and a screen to answer one.
   The server builds this student's questions and does the grading, so nothing here knows the answers
   until the server sends them (only once no tries are left). Uses hw-student.js helpers ($, esc, HW_STATE, HW_API). */

function hwWsDue(w) { return w.dueAt ? `Due ${hwFmtDue(w.dueAt)}` : ''; }

// Add worksheet cards under the assignments (or alone when there are no other assignments).
function hwWsAppendCards(grid) {
  const list = HW_STATE.worksheets || [];
  if (!list.length) return;
  const readOnly = HW_STATE.session?.class?.acceptingSubmissions === false;
  const html = list.map(w => {
    const used = Number(w.attemptsUsed || 0), left = w.attemptsRemaining;
    const done = w.bestPct != null, exhausted = left != null && left <= 0;
    const pill = done ? `<span class="hw-pill score">Done ✓ ${w.bestPct}%</span>` : '<span class="hw-pill draft">To do</span>';
    const tries = w.maxAttempts != null && w.maxAttempts > 1 && !exhausted ? `${left} ${left === 1 ? 'try' : 'tries'} left` : '';
    const cta = exhausted || (readOnly && done) ? 'View' : (done ? 'Try again' : 'Start →');
    return `<article class="hw-asgn-card${done || exhausted ? ' is-done' : ''}" data-ws="${esc(w.id)}">
      <div style="display:flex;flex-direction:column;gap:8px">
        <div class="hw-asgn-badges"><span class="hw-pill type">Theory worksheet</span>${pill}</div>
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

async function hwWsOpen(id) {
  const host = $('#hw-ws-view');
  if (!host) return;
  hwSetView('worksheet');   // hides the list; the sheet's own screen is shown below
  host.hidden = false;
  host.innerHTML = '<div class="hw-empty">Loading your worksheet…</div>';
  const res = await HW_API.getWorksheet(id);
  if (!res.ok) {
    host.innerHTML = `<div class="hw-auth-err">${esc(res.error || 'Could not open this worksheet.')}</div><button type="button" class="hw-btn" id="hw-ws-back">← All assignments</button>`;
    $('#hw-ws-back').onclick = hwWsBack;
    return;
  }
  const w = res.worksheet, left = w.attemptsRemaining;
  host.innerHTML = `<div class="hw-back-bar"><button type="button" class="hw-btn primary hw-back-btn" id="hw-ws-back"><span class="hw-back-arrow" aria-hidden="true">←</span> All assignments</button>
      <span class="hw-back-title">${esc(w.title)}</span></div>
    ${w.instructions ? `<p class="hw-asgn-desc">${esc(w.instructions)}</p>` : ''}
    <div class="hw-submeta" id="hw-ws-meta"></div>
    <div id="hw-ws-note" class="hw-auth-err" hidden role="alert"></div>
    <div class="ws-page ws-embed" id="hw-ws-sheet"></div>`;
  $('#hw-ws-back').onclick = hwWsBack;
  const meta = $('#hw-ws-meta'), note = $('#hw-ws-note');
  const metaText = (best, remaining) => [hwWsDue(w), best != null ? `Best score ${best}%` : '',
    remaining != null ? (remaining > 0 ? `${remaining} ${remaining === 1 ? 'try' : 'tries'} left` : 'No tries left') : ''].filter(Boolean).join(' · ');
  meta.textContent = metaText(w.bestPct, left);
  if (left != null && left <= 0) { note.hidden = false; note.textContent = 'You have used all your tries on this worksheet.'; return; }

  const sheet = WS.mount($('#hw-ws-sheet'), {
    blocks: res.questions, practice: false, server: true,
    onSubmit: async answers => {
      note.hidden = true;
      const r = await HW_API.submitWorksheet(id, answers);
      if (!r.ok) { note.hidden = false; note.textContent = r.error || 'Could not turn this in. Try again.'; $('#hw-ws-sheet .ws-score').textContent = ''; return; }
      const s = r.submission, remaining = r.attemptsRemaining;
      sheet.showResults(r.results, r.answerKey, `Score: ${s.scorePct}% (${s.earned} of ${s.possible}).` + (remaining === 0 ? ' No tries left.' : (remaining ? ` ${remaining} ${remaining === 1 ? 'try' : 'tries'} left, so you can fix your answers and turn it in again.` : '')), remaining === 0);
      meta.textContent = metaText(Math.max(w.bestPct ?? 0, s.scorePct), remaining);
      hwRefreshAssignments().catch(() => { });   // so the list shows it as done when you go back
    },
  });
}
