'use strict';
/* Teacher Homework tab: a theory worksheet's results, one student's answers, its settings, and assigning it
   to another class. Loaded with the builder (hw-worksheets-teacher.js loadAssets), since it draws staffs with
   WS.draw. Exposes window.HWT_WSR = { results, student, settings, copy }; each takes (id, c, m) where
   c = the Homework tab's ctx (api, escHtml, formatDateTimeShort, showToast, reload, S_STATE, writable)
   and m = an open popup from overlay() ({ body, close }). */
(() => {
  const SHOW = { after_try: 'After every try', marks: 'Right/wrong after every try, answers at the end', last_try: 'Score only, then right/wrong and answers after the last try',
    due: 'Score only, then right/wrong and answers after the due date', never: 'Never (score only)' };
  const LATE = { accept: 'Accept late work, marked late', lock: 'Don’t accept late work' };
  const KEPT = { best: 'Best try', last: 'Last try', avg: 'Average' };
  const opts = (map, v, e) => Object.keys(map).map(k => `<option value="${k}" ${k === v ? 'selected' : ''}>${e(map[k])}</option>`).join('');
  const pct = (r, t) => (t ? Math.round(r * 100 / t) : null);
  const localInput = ms => (ms ? new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '');
  const fail = (m, c, res, words) => { m.body.innerHTML = `<div style="padding:20px">${c.escHtml(res?.error || words)}</div>`; };
  const show = t => (WS.show ? WS.show(String(t)) : String(t));

  // One line saying how the worksheet is set up.
  function settingsLine(w, c) {
    const due = w.dueAt ? `Due ${c.formatDateTimeShort(w.dueAt)}` : 'No due date';
    const tries = w.maxAttempts ? `${w.maxAttempts} ${w.maxAttempts === 1 ? 'try' : 'tries'}` : 'Unlimited tries';
    return [due, tries, w.perStudent ? 'Own questions each' : 'Same for everyone', `Answers: ${SHOW[w.showAnswers] || ''}`, `Counts: ${KEPT[w.gradePolicy] || ''}`,
      w.latePolicy === 'lock' ? 'Closes at the due date' : 'Late work taken', w.published ? '' : 'Hidden from students'].filter(Boolean).join(' · ');
  }
  const bar = p => `<span class="wsr-bar" aria-hidden="true"><span style="width:${p ?? 0}%"></span></span>`;
  const toolbar = (id, e) => `<div class="wsr-tools">
    <button type="button" class="btn small" data-wsr="csv" data-id="${e(id)}">Download spreadsheet</button>
    <button type="button" class="btn small" data-wsr="settings" data-id="${e(id)}">Settings</button>
    <button type="button" class="btn small" data-wsr="copy" data-id="${e(id)}">Assign to another class</button>
    <button type="button" class="btn small" data-wsr="open-copy" data-id="${e(id)}">Open a copy in the builder</button></div>`;

  async function results(id, c, m) {
    const e = c.escHtml;
    m.body.innerHTML = '<div class="muted" style="padding:20px">Loading results…</div>';
    const res = await c.api.worksheetResults(id);
    if (!res?.ok) return fail(m, c, res, 'Could not load results.');
    const w = res.worksheet, s = res.summary, real = res.students.filter(x => !x.isTest), test = res.students.find(x => x.isTest && x.attempts);
    const parts = res.parts.filter(p => p.total).map(p => { const v = pct(p.right, p.total); return `<div class="wsr-part"><span>${e(p.label)}</span>${bar(v)}<b>${v}%</b></div>`; }).join('');
    // Hardest questions first, so a teacher sees what to reteach.
    const qs = res.questions.slice().sort((a, b) => a.right / a.total - b.right / b.total).map(q => {
      const v = pct(q.right, q.total);
      return `<tr class="${v < 60 ? 'wsr-low' : ''}"><td>${e(show(q.prompt))}</td><td>${e(show(q.answer))}</td><td>${v}%</td>
        <td>${q.topWrong ? `${e(show(q.topWrong.text))} <span class="muted small">(${q.topWrong.count})</span>` : '<span class="muted">—</span>'}</td></tr>`;
    }).join('');
    const status = st => (!st.attempts ? '<span class="muted">Not turned in</span>' : st.late ? '<span class="wsr-late">Late</span>' : 'Turned in');
    const row = st => `<tr><td>${e(st.name)}${st.part ? ` <span class="muted small">${e(st.part)}</span>` : ''}${st.isTest ? ' <span class="hwt-test-tag">Test</span>' : ''}</td>
      <td>${status(st)}</td><td>${st.attempts || ''}</td><td><b>${st.keptPct != null ? st.keptPct + '%' : ''}</b></td>
      <td>${st.attempts > 1 ? `${st.bestPct}% / ${st.lastPct}%` : ''}</td><td>${st.lastAt ? e(c.formatDateTimeShort(st.lastAt)) : ''}</td>
      <td style="text-align:right;white-space:nowrap">${st.attempts ? `<button type="button" class="btn small" data-wsr="student" data-id="${e(id)}" data-stu="${e(st.studentId)}">View</button> <button type="button" class="btn small" data-wsr="reassign" data-id="${e(id)}" data-stu="${e(st.studentId)}" data-name="${e(st.name)}">Reassign</button>` : ''}</td></tr>`;
    m.body.innerHTML = `<h3 style="margin:0 0 4px;padding-right:70px">${e(w.title)}</h3>
      <div class="muted small">${e(settingsLine(w, c))} · ${w.questionCount} questions</div>
      ${toolbar(id, e)}
      <div class="wsr-tiles"><div><b>${s.done} of ${s.students}</b><span>turned in</span></div><div><b>${s.avgPct != null ? s.avgPct + '%' : '—'}</b><span>class average (${e(KEPT[w.gradePolicy].toLowerCase())})</span></div>
        <div><b>${s.late}</b><span>late</span></div></div>
      ${parts ? `<h4>How the class did on each part</h4><div class="wsr-parts">${parts}</div>` : ''}
      ${qs ? `<h4>Each question, hardest first</h4><table class="hwt-ws-table"><thead><tr><th>Question</th><th>Right answer</th><th>Got it right</th><th>Most common wrong answer</th></tr></thead><tbody>${qs}</tbody></table>`
        : (w.perStudent && s.done ? '<div class="muted small" style="margin-top:8px">Each student had their own questions, so results are shown by part. Open a student to see their answers.</div>' : '')}
      <h4>Students</h4>
      <table class="hwt-ws-table"><thead><tr><th>Student</th><th>Status</th><th>Tries</th><th>Score</th><th>Best / latest</th><th>Last turned in</th><th></th></tr></thead>
        <tbody>${real.map(row).join('') || '<tr><td colspan="7" class="muted">No students in this class yet.</td></tr>'}${test ? row(test) : ''}</tbody></table>`;
  }

  // What a student put, in words.
  const given = (q, a) => (a === undefined || a === null || a === '' ? '' : q.type === 'choice' ? (q.options || [])[Number(a)] ?? '' : String(a));

  async function student(id, studentId, c, m, fromResults) {
    const e = c.escHtml;
    m.body.innerHTML = '<div class="muted" style="padding:20px">Loading answers…</div>';
    const res = await c.api.worksheetStudent(id, studentId);
    if (!res?.ok) return fail(m, c, res, 'Could not load this student’s answers.');
    const tries = res.attempts;
    let pick = tries.length - 1;
    const draw = () => {
      const t = tries[pick];
      const list = res.questions.map((q, i) => {
        const a = t ? given(q, t.answers[q.id]) : '', ok = t && t.per[q.id];
        return `<div class="wsr-q ${t ? (ok ? 'ok' : 'bad') : ''}"><div class="wsr-q-head"><b>${i + 1}.</b> ${e(show(q.prompt))}</div>
          ${q.notation ? `<div class="ws-staff" data-q="${i}"></div>` : ''}${q.symbols && WS.symsHTML ? WS.symsHTML(q.symbols) : ''}
          <div class="wsr-q-ans">${t ? `${ok ? '✓' : '✗'} Answered: <b>${a ? e(show(a)) : '<i>nothing</i>'}</b>` : ''}${t && !ok ? ` · Right answer: <b>${e(show(q.answerText))}</b>` : ''}</div>
          ${q.explain && t && !ok ? `<div class="muted small">${e(q.explain)}</div>` : ''}</div>`;
      }).join('');
      m.body.innerHTML = `<div class="wsr-tools" style="margin-top:0">${fromResults ? `<button type="button" class="btn small" data-wsr="results" data-id="${e(id)}">← All results</button>`
          : `<button type="button" class="btn small" data-wsr="results" data-id="${e(id)}">See class results</button>`}${tries.length ? ` <button type="button" class="btn small" data-wsr="reassign" data-id="${e(id)}" data-stu="${e(studentId)}" data-name="${e(res.student.name)}" data-back="student">Reassign</button>` : ''}${t && t.id ? ` <button type="button" class="btn small" data-wsr="del-try" data-id="${e(id)}" data-stu="${e(studentId)}" data-sub="${e(t.id)}" data-num="${t.attemptNum}">Unsubmit this try</button>` : ''}</div>
        <h3 style="margin:6px 0 2px;padding-right:70px">${e(res.student.name)}: ${e(res.worksheet.title)}</h3>
        <div class="muted small">Score kept: <b>${res.keptPct != null ? res.keptPct + '%' : '—'}</b> (${e(KEPT[res.worksheet.gradePolicy].toLowerCase())})</div>
        ${tries.length ? `<div class="wsr-tries">${tries.map((x, k) => `<button type="button" class="btn small${k === pick ? ' primary' : ''}" data-wsr="try" data-k="${k}">Try ${x.attemptNum} · ${x.scorePct}%${x.late ? ' · late' : ''}</button>`).join('')}</div>
          <div class="muted small">Turned in ${e(c.formatDateTimeShort(tries[pick].submittedAt))}${tries[pick].late ? ' (after the due date)' : ''}</div>` : '<div class="muted" style="margin:10px 0">Not turned in yet.</div>'}
        <div class="wsr-qs">${list}</div>`;
      m.body.querySelectorAll('[data-q]').forEach(el => WS.draw(el, res.questions[Number(el.dataset.q)].notation));
    };
    m.pickTry = k => { pick = k; draw(); };
    draw();
  }

  async function settings(id, c, m) {
    const e = c.escHtml;
    m.body.innerHTML = '<div class="muted" style="padding:20px">Loading…</div>';
    const res = await c.api.getWorksheet(id);
    if (!res?.ok) return fail(m, c, res, 'Could not load this worksheet.');
    const w = res.worksheet;
    const tries = [[1, '1 try'], [2, '2 tries'], [3, '3 tries'], [5, '5 tries'], ['', 'As many as they like']];
    // A number not in the list stays as it is instead of quietly turning into 1 try on Save.
    if (w.maxAttempts != null && !tries.some(t => t[0] === w.maxAttempts)) tries.splice(tries.length - 1, 0, [w.maxAttempts, `${w.maxAttempts} tries`]);
    m.body.innerHTML = `<h3 style="margin:0 0 8px;padding-right:70px">Settings: ${e(w.title)}</h3>
      <div class="muted small">The questions stay the same. To change them, use Open a copy in the builder.</div>
      <form class="wsr-form" data-wsr-form>
        <label>Name <input name="title" maxlength="120" value="${e(w.title)}" required></label>
        <label>Instructions for students <textarea name="instructions" rows="2" maxlength="1000">${e(w.instructions)}</textarea></label>
        <div class="wsr-row">
          <label>Due <input type="datetime-local" name="dueAt" value="${e(localInput(w.dueAt))}"></label>
          <label>Tries <select name="maxAttempts">${tries.map(t => `<option value="${t[0]}" ${String(w.maxAttempts ?? '') === String(t[0]) ? 'selected' : ''}>${t[1]}</option>`).join('')}</select></label>
        </div>
        <div class="wsr-row">
          <label>Show answers <select name="showAnswers">${opts(SHOW, w.showAnswers, e)}</select></label>
          <label>After the due date <select name="latePolicy">${opts(LATE, w.latePolicy, e)}</select></label>
          <label>Score kept <select name="gradePolicy">${opts(KEPT, w.gradePolicy, e)}</select></label>
        </div>
        <label class="wsr-check"><input type="checkbox" name="published" ${w.published ? 'checked' : ''}> Students can see it</label>
        <div class="wsr-hint" data-wsr-hint></div>
        <div class="wsr-tools">
          <button type="submit" class="btn primary" ${c.writable ? '' : 'disabled'}>Save</button>
          <button type="button" class="btn" data-wsr-reopen ${c.writable ? '' : 'disabled'} title="Allow students to complete or retry this worksheet even after answers were shown or the due date passed">Reopen for students</button>
          <button type="button" class="btn" data-wsr="results" data-id="${e(id)}">Cancel</button>
          <span class="wsr-msg" role="status"></span>
        </div>
      </form>`;
    const f = m.body.querySelector('[data-wsr-form]');
    const read = () => ({
      title: f.title.value.trim(), instructions: f.instructions.value.trim(), dueAt: f.dueAt.value ? new Date(f.dueAt.value).getTime() : null,
      maxAttempts: f.maxAttempts.value === '' ? null : Number(f.maxAttempts.value), showAnswers: f.showAnswers.value, latePolicy: f.latePolicy.value,
      gradePolicy: f.gradePolicy.value, published: f.published.checked,
    });
    const hint = () => {
      const v = read(), el = m.body.querySelector('[data-wsr-hint]');
      if (!WS.builder || !WS.builder.answersHint) return;
      const h = WS.builder.answersHint({ showAnswers: v.showAnswers, dueAt: f.dueAt.value, perStudent: w.perStudent, maxAttempts: v.maxAttempts == null ? '' : String(v.maxAttempts), latePolicy: v.latePolicy });
      el.innerHTML = `<div class="muted small">${e(h.words)}</div>` + h.warn.map(x => `<div class="wsr-warn">${e(x)}</div>`).join('');
    };
    f.oninput = f.onchange = hint; hint();
    const reopenBtn = m.body.querySelector('[data-wsr-reopen]');
    if (reopenBtn) {
      reopenBtn.onclick = () => {
        f.latePolicy.value = 'accept';
        f.showAnswers.value = 'after_try';
        f.published.checked = true;
        if (f.maxAttempts.value !== '' && Number(f.maxAttempts.value) < 3) f.maxAttempts.value = '';
        hint();
        const out = m.body.querySelector('.wsr-msg');
        if (out) out.textContent = 'Ready to reopen — click Save to apply.';
      };
    }
    f.onsubmit = async ev => {
      ev.preventDefault();
      const out = m.body.querySelector('.wsr-msg'), v = read();
      if (!v.title) { out.textContent = 'Give the worksheet a name.'; return; }
      out.textContent = 'Saving…';
      let r = await c.api.updateWorksheet(id, v);
      if (!r?.ok && r?.code === 'TRIES_LOCKED') {
        if (!confirm('Some students already used every try and saw the answers. Raise tries anyway so students can keep working on this worksheet?')) {
          out.textContent = '';
          return;
        }
        r = await c.api.updateWorksheet(id, { ...v, allowAfterAnswers: true });
      }
      if (!r?.ok) { out.textContent = r?.error || 'Could not save.'; return; }
      c.showToast('Worksheet settings saved.');
      await c.reload();
      results(id, c, m);
    };
  }

  function copy(id, c, m) {
    const e = c.escHtml, here = c.S_STATE.selectedClassId;
    const classes = (c.S_STATE.classes || []).filter(x => !x.archivedAt && !x.archived);
    const w = (c.S_STATE.worksheets || []).find(x => x.id === id);
    m.body.innerHTML = `<h3 style="margin:0 0 8px;padding-right:70px">Assign “${e(w?.title || 'this worksheet')}” to another class</h3>
      <div class="muted small">Same questions and settings. Each class gets its own results.</div>
      <form class="wsr-form" data-wsr-form>
        <label>Class <select name="classId">${classes.map(x => `<option value="${e(x.id)}" ${x.id !== here ? '' : 'disabled'}>${e(x.name)}${x.id === here ? ' (this class)' : ''}</option>`).join('')}</select></label>
        <label>Due <small>(optional)</small> <input type="datetime-local" name="dueAt" value="${e(localInput(w?.dueAt))}"></label>
        <div class="wsr-tools"><button type="submit" class="btn primary">Assign</button><button type="button" class="btn" data-wsr="results" data-id="${e(id)}">Cancel</button><span class="wsr-msg" role="status"></span></div>
      </form>`;
    const f = m.body.querySelector('[data-wsr-form]');
    const first = classes.find(x => x.id !== here);
    if (!first) { f.innerHTML = '<div class="muted">You have no other classes yet. Make one under Class setup first.</div>'; return; }
    f.classId.value = first.id;
    f.onsubmit = async ev => {
      ev.preventDefault();
      const out = m.body.querySelector('.wsr-msg');
      out.textContent = 'Assigning…';
      const r = await c.api.copyWorksheet(id, { classId: f.classId.value, dueAt: f.dueAt.value ? new Date(f.dueAt.value).getTime() : null });
      if (!r?.ok) { out.textContent = r?.error || 'Could not assign it.'; return; }
      const name = classes.find(x => x.id === f.classId.value)?.name || 'that class';
      m.close(); c.showToast(`Assigned to ${name}.`);
    };
  }

  async function reassign(id, studentId, name, c, m, fromStudent) {
    if (!confirm(`Unsubmit all tries and reassign this worksheet to ${name || 'this student'}? They will start fresh with 0 tries used.`)) return;
    const r = await c.api.deleteWorksheetStudentSubmissions(id, studentId);
    if (!r?.ok) { c.showToast(r?.error || 'Could not reassign this worksheet.'); return; }
    c.showToast(`Reassigned to ${name || 'student'}.`);
    await c.reload();
    if (m) return fromStudent ? student(id, studentId, c, m, true) : results(id, c, m);
  }

  async function delTry(id, studentId, subId, num, c, m) {
    if (!confirm(`Unsubmit Try ${num || ''} for this student?`)) return;
    const r = await c.api.deleteWorksheetSubmission(id, subId);
    if (!r?.ok) { c.showToast(r?.error || 'Could not unsubmit this try.'); return; }
    c.showToast('Try unsubmitted.');
    await c.reload();
    return student(id, studentId, c, m, true);
  }

  window.HWT_WSR = { results, student, settings, copy, reassign, delTry };
})();
