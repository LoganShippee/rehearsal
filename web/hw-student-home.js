// Student homework home: greeting, streak, "Next up" hero, compact rows, inline mic check.
// Re-parents the cards hw-student.js / hw-worksheets-student.js already render, so every
// .hw-asgn-card keeps its data-open-asgn / data-open-ws button and click handler.
(function () {
  'use strict';
  const MIC_KEY = 'rehearsal-hw-mic-ready', PHONES_KEY = 'rehearsal-hw-headphones';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const st = () => (typeof HW_STATE !== 'undefined' ? HW_STATE : {});
  const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const sid = () => st().session?.student?.id || 'me';
  const streakKey = () => `rehearsal-hw-streak-v1:${sid()}`;
  let pre = { stream: null, ctx: null, raf: 0 }, preReqId = 0;

  function readDays() { try { const a = JSON.parse(localStorage.getItem(streakKey()) || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } }
  function recordDay() {
    try {
      const cut = new Date(); cut.setDate(cut.getDate() - 14);
      const days = readDays().filter(d => d >= ymd(cut));
      const t = ymd(new Date());
      if (!days.includes(t)) days.push(t);
      localStorage.setItem(streakKey(), JSON.stringify(days));
    } catch { }
  }
  function daysThisWeek() {
    // The week runs Monday to Sunday, the same as the class leaderboard.
    const sun = new Date(); sun.setHours(0, 0, 0, 0); sun.setDate(sun.getDate() - ((sun.getDay() + 6) % 7));
    const set = new Set(readDays().filter(d => d >= ymd(sun)));
    const stamp = v => { const n = Number(v); if (n && n >= sun.getTime()) set.add(ymd(new Date(n))); };
    const S = st(), me = S.session?.student?.id;
    for (const a of S.assignments || []) { stamp(a.bestSubmission?.submittedAt); stamp(a.latestSubmission?.submittedAt); }
    for (const w of S.worksheets || []) { stamp(w.submittedAt); stamp(w.lastSubmittedAt); }
    // Recordings kept on this device belong to whoever made them, not to whoever is signed in now.
    for (const t of S.takes || []) if (t.studentId === me) stamp(t.createdAt || t.submittedAt);
    return set.size;
  }

  function isMicReady() { try { return sessionStorage.getItem(MIC_KEY) === '1' || (typeof hwSyncIsDone === 'function' && hwSyncIsDone()); } catch { return false; } }
  function resetMicReady() { try { sessionStorage.removeItem(MIC_KEY); sessionStorage.removeItem(PHONES_KEY); } catch { } }
  function needsMic(it) {
    if (!it || it.kind === 'ws') return false;
    const a = it.a || {}, cfg = a.config || {}, sr = cfg.srState || a.sr || a.sight || cfg;
    const gm = a.gradeMode || cfg.gradeMode || cfg.spState?.gradeMode || '';
    const tap = a.input === 'tap' || a.inputMode === 'tap' || cfg.input === 'tap' || gm === 'tap' || gm === 'rhythm';
    const rhythm = a.srMode === 'rhythm' || sr.mode === 'rhythm' || (sr.mode === 'solfege' && !!sr.solRhythm) || (sr.mode === 'build' && sr.build?.kind === 'rhythm');
    if (a.type === 'score') return !tap;
    if (a.type === 'sight') return !rhythm;
    return true;
  }

  function stopPreMic() {
    preReqId++;
    if (pre.raf) cancelAnimationFrame(pre.raf);
    try { pre.stream?.getTracks().forEach(t => t.stop()); } catch { }
    try { pre.ctx?.close(); } catch { }
    pre = { stream: null, ctx: null, raf: 0 };
  }
  async function startPreMic(root) {
    stopPreMic();
    const reqId = preReqId;
    const msg = root.querySelector('.hw-pre-msg'), bar = root.querySelector('.hw-pre-meter > i');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (reqId !== preReqId) { try { stream.getTracks().forEach(t => t.stop()); } catch { } return; }
      pre.stream = stream;
      const AC = window.AudioContext || window.webkitAudioContext;
      pre.ctx = new AC();
      try { pre.ctx.resume?.().catch(() => { }); } catch { }   // iOS starts audio contexts suspended
      const an = pre.ctx.createAnalyser(); an.fftSize = 512;
      pre.ctx.createMediaStreamSource(pre.stream).connect(an);
      const buf = new Uint8Array(an.fftSize);
      msg.textContent = 'Say something. The bar should move.';
      const tick = () => {
        if (reqId !== preReqId || !pre.stream) return;
        an.getByteTimeDomainData(buf);
        let m = 0; for (const v of buf) m = Math.max(m, Math.abs(v - 128));
        bar.style.width = Math.min(100, m * 2.2) + '%';
        pre.raf = requestAnimationFrame(tick);
      };
      tick();
    } catch { msg.textContent = 'We could not use your microphone. Allow it in the browser, then try again.'; }
  }
  function preCardHtml(compact) {
    let ph = false; try { ph = sessionStorage.getItem(PHONES_KEY) === '1'; } catch { }
    return `<section class="hw-pre-card${compact ? ' is-compact' : ''}" aria-label="Before you record">
      <div class="hw-pre-top"><b>Before you record</b>${compact ? '<button type="button" class="hw-pre-x" aria-label="Dismiss">×</button>' : ''}</div>
      <div class="hw-pre-meter" aria-hidden="true"><i></i></div>
      <p class="hw-pre-msg">Test your mic so your take is heard.</p>
      <label class="hw-pre-chk"><input type="checkbox" class="hw-pre-ph"${ph ? ' checked' : ''}> Headphones in (recommended)</label>
      <div class="hw-pre-btns">
        <button type="button" class="hw-btn hw-pre-test">Test mic</button>
        <button type="button" class="hw-btn hw-pre-timing">Check timing</button>
        <button type="button" class="hw-btn primary hw-pre-ready">Ready</button>
      </div></section>`;
  }
  function wirePre(root) {
    root.querySelector('.hw-pre-test').onclick = () => startPreMic(root);
    root.querySelector('.hw-pre-timing').onclick = () => { stopPreMic(); window.hwOpenSyncModal?.(false); };
    root.querySelector('.hw-pre-ph').onchange = e => { try { sessionStorage.setItem(PHONES_KEY, e.target.checked ? '1' : '0'); } catch { } };
    root.querySelector('.hw-pre-ready').onclick = () => {
      stopPreMic();
      try { sessionStorage.setItem(MIC_KEY, '1'); } catch { }
      document.querySelectorAll('.hw-pre-card').forEach(n => n.remove());
      document.querySelector('.hw-hero-grid')?.classList.remove('has-pre');
    };
    const x = root.querySelector('.hw-pre-x'); if (x) x.onclick = () => { stopPreMic(); root.remove(); };
  }
  function runnerStrip() {
    const rb = document.getElementById('hw-runner-body'), S = st(), a = S.activeAssignment;
    if (!rb || !a || S.teacherOpen || S.previewMode || document.body.classList.contains('hw-auto-demo') || isMicReady() || !needsMic({ a }) || rb.querySelector('.hw-pre-card')) return;
    rb.insertAdjacentHTML('afterbegin', preCardHtml(true));
    wirePre(rb.querySelector('.hw-pre-card'));
  }

  function header(head) {
    const S = st().session || {}, cls = S.class || {}, guest = !!S.guest;
    const first = String(S.student?.firstName || S.student?.displayName || S.student?.name || '').trim().split(/\s+/)[0];
    const n = guest ? 0 : daysThisWeek();
    head.innerHTML = `<div class="hw-greet">
      <h2>${guest ? 'Practice mode' : `Hi${first ? ', ' + esc(first) : ''}`}</h2>
      <div class="hw-submeta">${esc(cls.name || 'My Class')}${cls.teacherName ? ' · ' + esc(cls.teacherName) : ''}</div>
      ${cls.acceptingSubmissions === false ? '<div class="hw-auth-err" style="margin-top:8px">This class is currently not accepting new submissions. You can still review past scores.</div>' : ''}
    </div>${n > 0 ? `<span class="hw-streak-pill">🔥 Practiced ${n} ${n === 1 ? 'day' : 'days'} this week</span>` : ''}`;
  }

  function items(grid) {
    const S = st(), out = [];
    grid.querySelectorAll(':scope > .hw-asgn-card').forEach((card, i) => {
      const aid = card.dataset.asgn, wid = card.dataset.ws;
      const a = aid ? (S.assignments || []).find(x => String(x.id) === aid) : null;
      const w = wid ? (S.worksheets || []).find(x => String(x.id) === wid) : null;
      if (!a && !w) return;
      const done = card.classList.contains('is-done') || !!card.querySelector('.hw-pill.queued');
      const due = Number((a || w).dueAt) || Infinity;
      out.push({ card, a, w, kind: w ? 'ws' : 'asgn', done, due, i });
    });
    return out;
  }
  function dueLabel(it) {
    if (!isFinite(it.due)) return 'NEXT UP';
    const d = new Date(it.due), t = new Date(); t.setHours(0, 0, 0, 0);
    const days = Math.round((new Date(d).setHours(0, 0, 0, 0) - t.getTime()) / 864e5);
    if (it.due < Date.now()) return 'NEXT UP · OVERDUE';   // includes "was due earlier today"
    if (days === 0) return 'NEXT UP · DUE TODAY';
    if (days === 1) return 'NEXT UP · DUE TOMORROW';
    return 'NEXT UP · DUE ' + d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }).toUpperCase();
  }
  function summary(it) {
    if (it.kind === 'ws') return 'Answer the questions on this worksheet.';
    const t = it.a.type;
    if (t === 'sight') return it.a.mode === 'true_sight_read' ? 'Sight-read a new exercise. You get one try.' : 'Read the notes and play or sing them.';
    if (t === 'score') return 'Practice a piece of our music and turn in a take.';
    return 'Sing or play your part and turn in a recording.';
  }
  function icon(it) { return it.kind === 'ws' ? '📝' : (needsMic(it) ? '🎤' : '🎵'); }
  function triesText(it) {
    const x = it.a || it.w, left = x.attemptsRemaining, max = x.maxAttempts;
    return max != null && max > 1 ? `${left != null ? left : max} ${left === 1 ? 'try' : 'tries'}` : '';
  }
  function dateText(it) { return isFinite(it.due) ? 'Due ' + new Date(it.due).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : ''; }

  function enhance(head, grid) {
    if (head) header(head);
    stopPreMic();
    window.HW_BOARD?.mountStudent(grid);   // "Our class" card: leaderboard + classroom (hw-leaderboard.js)
    const list = items(grid);
    if (!list.length) return;
    list.sort((x, y) => (x.done - y.done) || (x.due - y.due) || (x.i - y.i));
    const todo = list.filter(x => !x.done), done = list.filter(x => x.done);
    const next = todo[0], rest = todo.slice(1);
    const frag = document.createDocumentFragment();
    const mk = (tag, cls, html) => { const e = document.createElement(tag); e.className = cls; if (html != null) e.innerHTML = html; return e; };
    const rowize = it => {
      const c = it.card, btn = c.querySelector('[data-open-asgn],[data-open-ws]'), pill = c.querySelector('.hw-pill.score,.hw-pill.queued,.hw-pill.locked');
      const title = (it.a || it.w).title;
      const flag = c.querySelector('.hw-pill.flag');   // worksheet "Late" / "Past due"
      const status = (pill ? pill.outerHTML : `<span class="hw-due-date">${esc(dateText(it))}</span>`) + (flag ? flag.outerHTML : '');
      c.className = 'hw-asgn-card hw-due-row' + (it.done ? ' is-done' : '');
      c.innerHTML = `<span class="hw-due-ico" aria-hidden="true">${icon(it)}</span>
        <div class="hw-due-main"><h3>${esc(title)}</h3><p class="hw-due-sum">${esc(summary(it))}</p></div>
        <div class="hw-due-side">${status}</div>`;
      c.querySelector('.hw-due-side').appendChild(btn);
      return c;
    };
    if (next) {
      const c = next.card, btn = c.querySelector('[data-open-asgn],[data-open-ws]');
      const x = next.a || next.w, started = next.kind === 'ws' ? !!window.hwWsDraft?.(x.id) : false;
      const mic = needsMic(next), tries = triesText(next);
      c.className = 'hw-asgn-card hw-next-card is-next';
      c.innerHTML = `<div class="hw-next-eyebrow">${esc(dueLabel(next))}</div><h3>${esc(x.title)}</h3>
        <p class="hw-next-desc">${esc(summary(next))}</p><div class="hw-next-foot"></div>
        <div class="hw-next-meta">${mic ? '🎤 Uses your microphone' : 'No microphone needed'}${tries ? ' · ' + esc(tries) : ''}${isFinite(next.due) ? ' · ' + esc(dateText(next)) : ''}</div>`;
      btn.className = 'hw-btn hw-next-btn';
      btn.textContent = started || (next.a && (next.a.attemptsUsed > 0)) ? 'Keep going' : 'Start';
      c.querySelector('.hw-next-foot').appendChild(btn);
      const showPre = mic && !isMicReady();
      const hero = mk('div', 'hw-hero-grid' + (showPre ? ' has-pre' : ''));
      hero.appendChild(c);
      if (showPre) { const p = mk('div', 'hw-pre-wrap', preCardHtml(false)); hero.appendChild(p); wirePre(p); }
      frag.appendChild(hero);
    } else if (done.length) {
      frag.appendChild(mk('div', 'hw-caught-up', '<b>You’re all caught up</b><span>Nice work. Everything is turned in.</span>'));
    }
    if (rest.length) { frag.appendChild(mk('h2', 'hw-section-title hw-sub-title', 'Also due')); rest.forEach(it => frag.appendChild(rowize(it))); }
    if (done.length) { frag.appendChild(mk('h2', 'hw-section-title hw-sub-title', 'Completed')); done.forEach(it => frag.appendChild(rowize(it))); }
    grid.innerHTML = '';
    grid.appendChild(frag);
    // Safe on guest/no-op too; the runner strip is added when an assignment opens.
  }

  window.HW_STUDENT_HOME = { enhance, header, runnerStrip, recordDay, stopPreMic, resetMicReady, isMicReady, needsMic };
})();
