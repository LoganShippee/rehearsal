/*
  hw-gradebook-bulk.js — "Mark several" in the Gradebook: one assignment, many students, one mark.
  A window with the assignment, a check list of the students it was given to (with how each one stands now),
  and Excused / Absent / a score / Clear. The server saves them all together or not at all (marks.js).
  Private notes are kept, except by Clear, which deletes the whole mark (as it does for one student). Opened from hw-gradebook.js, which passes its context and the reload.
*/
(function () {
  'use strict';

  const MARKS = [
    ['excused', 'Excused', 'Left out of the average'],
    ['absent', 'Absent', 'Make-up stays open'],
    ['score', 'Score', 'The same score for everyone checked'],
    ['clear', 'Clear marks', 'Back to what was turned in'],
  ];
  const s = n => (n === 1 ? '' : 's');
  let B = null;   // { ctx, reload, dialog, asgnId, mark, score, on: Set of student ids, busy }

  // Newest work first; drafts are left out, since students can't see them yet. In-class grades are never published.
  const choices = ctx => (ctx.S_STATE.gradebook?.assignments || []).filter(a => a.published !== false || a.inClass).reverse();

  function students() {
    const { S_STATE } = B.ctx;
    const a = asgn();
    return (S_STATE.gradebook?.students || []).filter(st => !st.isTest && window.HWT_TO.isAssigned(st, a, S_STATE.assignments));
  }
  const asgn = () => choices(B.ctx).find(a => a.id === B.asgnId);
  const isOut = cell => !cell?.attempts && !cell?.mark;

  // What the cell shows, in words that stand on their own in a list.
  function standing(st) {
    const cell = st.cells?.[B.asgnId];
    if (cell?.mark === 'excused') return 'Excused';
    if (cell?.mark === 'absent' && !cell.attempts) return 'Absent';
    if (isOut(cell) && asgn().inClass) return 'Not graded';
    if (isOut(cell)) return window.HWT_GB.isPastDueMissing(cell, asgn(), B.ctx.now) ? 'Missing' : 'Not turned in';
    const d = window.HWT_GB.describeCell(cell, asgn(), B.ctx);
    return cell.mark === 'score' ? `${d.label}, your score` : [d.label, d.sub].filter(Boolean).join(', ');
  }

  function open(ctx, reload) {
    const list = choices(ctx);
    if (!list.length) { ctx.showToast('No published assignments to mark yet.'); return; }
    const focused = list.find(a => a.id === ctx.S_STATE.gbFilter.assignmentId);
    // Otherwise start on the most recent one that is already due: that's the one with people missing.
    const due = list.find(a => a.dueAt && Number(a.dueAt) < ctx.now);
    B = { ctx, reload, classId: ctx.S_STATE.selectedClassId, asgnId: (focused || due || list[0]).id, mark: 'excused', score: '', on: new Set(), busy: false };
    const dialog = B.dialog = document.createElement('dialog');
    dialog.className = 'hwt-modal hwgb-bulk';
    dialog.setAttribute('aria-labelledby', 'hwgb-bulk-title');
    document.body.appendChild(dialog);
    draw();
    dialog.addEventListener('click', onClick);
    dialog.addEventListener('change', onChange);
    dialog.addEventListener('input', onInput);
    // Enter after a search or on a checkbox would save half-picked marks; only the button and the score box may.
    dialog.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('input:not([data-b-score])')) e.preventDefault(); });
    dialog.addEventListener('submit',e => { e.preventDefault(); save(); });
    dialog.addEventListener('cancel', e => { if (B?.busy) e.preventDefault(); });
    dialog.addEventListener('close', () => { dialog.remove(); B = null; });
    dialog.showModal();
  }

  function draw() {
    const e = B.ctx.escHtml;
    const list = students();
    B.dialog.innerHTML = `
      <form class="hwgb-bulk-form" novalidate>
        <div class="hwt-modal-head"><h3 id="hwgb-bulk-title">Mark several students</h3><button type="button" class="btn small" data-b="close">Close</button></div>
        <div class="hwt-modal-body">
          <label class="fld"><span>Assignment</span>
            <select data-b-asgn>${choices(B.ctx).map(a => `<option value="${e(a.id)}" ${a.id === B.asgnId ? 'selected' : ''}>${e(a.title)}${a.dueAt ? ` (${a.inClass ? '' : 'due '}${e(B.ctx.formatDateShort(a.dueAt))})` : ''}</option>`).join('')}</select>
          </label>
          <div class="fld">
            <div class="hwgb-bulk-picks"><span>Students</span>
              <button type="button" class="btn small" data-b="out">${asgn().inClass ? 'Not graded' : 'Not turned in'} (${list.filter(st => isOut(st.cells?.[B.asgnId])).length})</button>
              <button type="button" class="btn small" data-b="all">All</button>
              <button type="button" class="btn small" data-b="none">None</button>
            </div>
            ${list.length > 12 ? '<input type="search" data-b-search placeholder="Search name or part…" aria-label="Search students">' : ''}
            ${list.length ? `<div class="hwt-class-picks" role="group" aria-label="Students">${list.map(st => `
              <label class="chk" data-to-name="${e(`${st.displayName} ${st.part || ''}`.toLowerCase())}"><input type="checkbox" data-b-stu value="${e(st.id)}" ${B.on.has(st.id) ? 'checked' : ''}>
                <span class="grow">${e(st.displayName)}${st.part ? ` <span class="muted">${e(st.part)}</span>` : ''}</span><span class="small muted">${e(standing(st))}</span></label>`).join('')}
            </div>` : '<div class="small muted">No students were given this one.</div>'}
          </div>
          <div class="fld" role="radiogroup" aria-label="Mark as"><span>Mark as</span>
            ${MARKS.map(([id, word, hint]) => `<label class="chk"><input type="radio" name="hwgb-bulk-mark" value="${id}" ${B.mark === id ? 'checked' : ''}><span>${word} <span class="muted small">${id === 'absent' && asgn().inClass ? 'Until you type a score' : hint}</span></span>${id === 'score'
              ? ` <input type="number" min="0" max="100" step="1" inputmode="numeric" data-b-score value="${e(B.score)}" aria-label="Score out of 100"> %` : ''}</label>`).join('')}
          </div>
          <div class="small" data-b-note role="status"></div>
        </div>
        <div class="hwt-modal-foot"><button type="submit" class="btn primary" data-b-save></button></div>
      </form>`;
    refresh();
  }

  // The button says exactly what will happen; the line above it warns when something would be replaced.
  function refresh(error) {
    const n = B.on.size;
    const btn = B.dialog.querySelector('[data-b-save]');
    btn.disabled = B.busy || !n;
    const words = B.busy ? 'Saving…' : !n ? 'Check some students' : B.mark === 'clear' ? `Clear ${n} mark${s(n)}`
      : B.mark === 'score' ? `Give ${n} student${s(n)} ${/^\d+$/.test(B.score) ? `${B.score}%` : 'a score'}` : `Mark ${n} ${B.mark === 'excused' ? 'Excused' : 'Absent'}`;
    // Clicking the button right after typing a score gets here mid-click; rewriting the same words would lose the click.
    if (btn.textContent !== words) btn.textContent = words;
    const picked = students().filter(st => B.on.has(st.id));
    const marked = picked.filter(st => st.cells?.[B.asgnId]?.mark).length;
    const scored = picked.filter(st => { const c = st.cells?.[B.asgnId]; return c?.attempts && !c.mark; }).length;
    const notes = picked.filter(st => st.cells?.[B.asgnId]?.markNote).length;
    const warn = [
      B.mark === 'clear' && notes ? `This also deletes ${notes} private note${s(notes)}.` : '',
      B.mark !== 'clear' && marked ? `${marked} already ${marked === 1 ? 'has' : 'have'} a mark, which this replaces.` : '',
      B.mark === 'excused' && scored ? `${scored} turned this in; their score won’t count.` : '',
      B.mark === 'score' && scored ? `${scored} turned this in; this score counts instead.` : '',
    ].filter(Boolean).join(' ');
    const note = B.dialog.querySelector('[data-b-note]');
    note.textContent = error || warn;
    note.classList.toggle('hwgb-miss', !!error);
  }

  const boxes = () => [...B.dialog.querySelectorAll('[data-b-stu]')];

  function onClick(e) {
    const what = e.target.closest('[data-b]')?.dataset.b;
    if (!what || B.busy) return;
    if (what === 'close') { B.dialog.close(); return; }
    const cells = new Map(students().map(st => [st.id, st.cells?.[B.asgnId]]));
    for (const box of boxes()) {
      // A search narrows All and None to the students it shows, so "trumpet" then All checks the trumpets.
      if (what !== 'out' && box.closest('label').style.display === 'none') continue;
      box.checked = what === 'all' || (what === 'out' && isOut(cells.get(box.value)));
      B.on[box.checked ? 'add' : 'delete'](box.value);
    }
    refresh();
  }

  function onChange(e) {
    const t = e.target;
    if (t.matches('[data-b-asgn]')) { B.asgnId = t.value; B.on.clear(); draw(); B.dialog.querySelector('[data-b-asgn]').focus(); return; }
    if (t.matches('[data-b-stu]')) B.on[t.checked ? 'add' : 'delete'](t.value);
    if (t.name === 'hwgb-bulk-mark') B.mark = t.value;
    refresh();
  }

  function onInput(e) {
    if (e.target.matches('[data-b-search]')) window.HWT_TO.search(e.target);
    if (e.target.matches('[data-b-score]')) {
      B.score = e.target.value.trim();
      B.mark = 'score';
      B.dialog.querySelector('input[value="score"]').checked = true;
      refresh();
    }
  }

  async function save() {
    if (B.busy || !B.on.size) return;
    if (B.mark === 'score' && (!/^\d{1,3}$/.test(B.score) || Number(B.score) > 100)) {
      refresh('Type a whole number from 0 to 100.');
      B.dialog.querySelector('[data-b-score]').focus();
      return;
    }
    const mine = B;
    const body = { itemId: B.asgnId, studentIds: [...B.on], mark: B.mark === 'clear' ? null : B.mark };
    if (B.mark === 'score') body.scorePct = Number(B.score);
    B.busy = true;
    refresh();
    const res = await window.HW_TEACHER_API.liveFetch(`/api/classes/${encodeURIComponent(B.classId)}/marks`, { method: 'PUT', json: body }).catch(() => null);
    const open = B === mine;   // some browsers let a second Escape close the window mid-save
    mine.busy = false;
    const { reload, classId, ctx } = mine;
    const mark = body.mark || 'clear';
    if (!res?.ok) {
      // A server from before this looks for one studentId and answers STUDENT_NOT_FOUND; nothing was saved.
      // When the connection drops, the marks may have gone in before the reply was lost.
      const why = ['NOT_FOUND', 'STUDENT_NOT_FOUND'].includes(res?.code)
        ? 'The homework server needs an update before you can mark several at once. Nothing was changed.'
        : !res || res.networkError ? 'The connection dropped, so this may not have saved. Try again; it’s safe to repeat.'
          : `${res.error || 'The homework server had a problem.'} Nothing was changed.`;
      if (open) refresh(why); else ctx.showToast(why);
      return;
    }
    if (open) mine.dialog.close();
    if (ctx.S_STATE.selectedClassId !== classId) return;
    const n = Number(res.count || 0);
    await reload(ctx, classId, mark === 'clear' ? `Cleared marks for ${n} student${s(n)}.` : `Marked ${n} student${s(n)}.`);
  }

  window.HWT_GB_BULK = { open };
})();
