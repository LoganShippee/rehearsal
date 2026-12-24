// Student homework home: greeting, streak, distinct section cards, "Next up" hero, compact rows, leaderboard at bottom.
// Re-parents the cards hw-student.js / hw-worksheets-student.js already render, so every
// .hw-asgn-card keeps its data-open-asgn / data-open-ws button and click handler.
(function () {
  'use strict';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const st = () => (typeof HW_STATE !== 'undefined' ? HW_STATE : {});
  const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const sid = () => st().session?.student?.id || 'me';
  const streakKey = () => `rehearsal-hw-streak-v1:${sid()}`;
  const NOT_IN = '<span class="hw-pill draft">Not turned in</span>';   // same pill as My takes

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

  function isMicReady() { try { return typeof hwSyncIsDone === 'function' && hwSyncIsDone(); } catch { return false; } }
  function resetMicReady() { try { sessionStorage.removeItem('rehearsal-hw-mic-ready'); sessionStorage.removeItem('rehearsal-hw-headphones'); } catch { } }
  function needsMic(it) {
    if (!it || it.kind === 'ws') return false;
    if (window.HW_PGOAL?.isGoal(it.a)) return false;   // practice time: Record is optional
    const a = it.a || {}, cfg = a.config || {}, sr = cfg.srState || a.sr || a.sight || cfg;
    const gm = a.gradeMode || cfg.gradeMode || cfg.spState?.gradeMode || '';
    const tap = a.input === 'tap' || a.inputMode === 'tap' || cfg.input === 'tap' || gm === 'tap' || gm === 'rhythm';
    if (a.type === 'score') return !tap;
    if (a.type === 'sight') return (a.srMode !== 'rhythm' && hwSightEffectiveKind(sr) !== 'rhythm') || hwRhythmInput(cfg) === 'mic';
    return true;
  }

  function stopPreMic() { }
  function runnerStrip() { }

  function ensureSectionStructure(grid) {
    if (grid) grid.classList.add('hw-section-card', 'hw-assignments-card');
    const box = document.getElementById('hw-practice');
    if (box && !box.closest('.hw-practice-card')) {
      const prev = box.previousElementSibling;
      const card = document.createElement('section');
      card.className = 'hw-section-card hw-practice-card';
      box.parentNode.insertBefore(card, (prev && prev.classList.contains('hw-section-title')) ? prev : box);
      if (prev && prev.classList.contains('hw-section-title')) {
        prev.className = 'hw-section-card-title';
        card.appendChild(prev);
      }
      card.appendChild(box);
    }
    const listView = document.getElementById('hw-list-view');
    const lb = document.getElementById('hwb-student');
    if (lb && listView) {
      lb.classList.add('hw-section-card');
      listView.appendChild(lb);
    }
  }

  function header(head) {
    const S = st().session || {}, cls = S.class || {}, guest = !!S.guest;
    const first = String(S.student?.firstName || S.student?.displayName || S.student?.name || '').trim().split(/\s+/)[0];
    const n = guest ? 0 : daysThisWeek();
    head.innerHTML = `<div class="hw-greet">
      <h2>${guest ? 'Practice mode' : `Hi${first ? ', ' + esc(first) : ''}`}</h2>
      <div class="hw-submeta">${esc(cls.name || 'My Class')}${cls.teacherName ? ' · ' + esc(cls.teacherName) : ''}</div>
      ${cls.acceptingSubmissions === false ? '<div class="hw-auth-err" style="margin-top:8px">This class is currently not accepting new submissions. You can still review past scores.</div>' : ''}
    </div>${n > 0 ? `<span class="hw-streak-pill">Practiced ${n} ${n === 1 ? 'day' : 'days'} this week</span>` : ''}`;
    ensureSectionStructure(document.getElementById('hw-asgn-grid'));
  }

  function items(grid) {
    const S = st(), out = [];
    grid.querySelectorAll(':scope > .hw-asgn-card').forEach((card, i) => {
      const aid = card.dataset.asgn, wid = card.dataset.ws;
      const a = aid ? (S.assignments || []).find(x => String(x.id) === aid) : null;
      const w = wid ? (S.worksheets || []).find(x => String(x.id) === wid) : null;
      if (!a && !w) return;
      const pending = !!card.querySelector('.hw-pill.queued');
      const done = card.classList.contains('is-done');
      const due = Number((a || w).dueAt) || Infinity;
      out.push({ card, a, w, kind: w ? 'ws' : 'asgn', pending, done, due, i });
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
  function hasDraft(it) {
    if (!it.a || it.pending || it.done || it.a.mode === 'true_sight_read') return false;
    const student = st().previewMode ? 'teacher_preview' : st().session?.student?.id;
    return !!student && (st().takes || []).some(t => t.studentId === student &&
      t.assignmentId === it.a.id && hwIsPracticeTake(t));
  }
  function summary(it) {
    if (it.pending) return it.a.bestSubmission || it.a.latestSubmission
      ? 'Earlier take turned in. New take waiting to send.' : 'Your teacher hasn’t received this take yet.';
    if (it.kind === 'ws') return 'Answer the questions on this worksheet.';
    if (hasDraft(it)) return 'Recorded, but your teacher can’t hear it until you turn it in.';
    const t = it.a.type, goal = window.HW_PGOAL?.listInfo(it.a);
    if (goal) return goal.met ? 'Practice goal met. Extra practice still counts.' : goal.practicedSec >= 60 ? `${goal.label} practiced. Nothing to turn in.` : `Practice for ${Math.round(goal.goalSec / 60)} minute${goal.goalSec === 60 ? '' : 's'}. Nothing to turn in.`;
    if (!needsMic(it)) return 'Tap the rhythm on screen or press Space.' + (it.a.mode === 'true_sight_read' ? ' You get one try.' : '');
    if (t === 'sight') return it.a.mode === 'true_sight_read' ? 'Sight-read a new exercise. You get one try.' : 'Read the notes and play or sing them.';
    if (t === 'score') return 'Practice a piece of our music and turn in a take.';
    return 'Sing or play your part and turn in a recording.';
  }
  function icon(it) {
    const k = it.kind === 'ws' ? 'notes' : (needsMic(it) ? 'mic' : 'music');
    return typeof IC === 'function' ? IC('ico:' + k) : '';
  }
  function triesText(it) {
    const x = it.a || it.w, left = x.attemptsRemaining, max = x.maxAttempts;
    return max != null && max > 1 ? `${left != null ? left : max} ${left === 1 ? 'try' : 'tries'}` : '';
  }
  function dateText(it) { return isFinite(it.due) ? 'Due ' + new Date(it.due).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : ''; }

  // Scores for things heard in class (a playing test). Nothing to open or turn in, so a row has no button.
  function inClassHTML() {
    const list = st().inClassGrades || [];
    if (!list.length) return '';
    return `<h3 class="hw-section-title hw-sub-title" id="hw-inclass-grades">Graded in class</h3>${list.map(g => {
      const day = g.date ? new Date(g.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';
      const score = g.mark === 'score', word = score ? '' : g.mark === 'absent' ? 'Absent' : 'Excused';
      const note = g.mark === 'absent' ? 'Ask your teacher about making it up.' : score ? '' : 'This one doesn’t count.';
      const points = g.points === 100 ? '' : `${Math.round(g.markScorePct * g.points / 100)} / ${g.points} · `;
      return `<article class="hw-asgn-card hw-due-row is-done">
        <span class="hw-due-ico" aria-hidden="true">${typeof IC === 'function' ? IC('ico:music') : ''}</span>
        <div class="hw-due-main"><h3>${esc(g.title)}</h3><p class="hw-due-sum">${esc([day, note].filter(Boolean).join(' · '))}</p></div>
        <div class="hw-due-side">${score ? `<span class="hw-pill score">${points}${Number(g.markScorePct)}%</span>` : `<span class="hw-due-date">${word}</span>`}</div>
      </article>`;
    }).join('')}`;
  }

  function enhance(head, grid) {
    if (head) header(head);
    window.HW_BOARD?.mountStudent(grid);   // "Our class" card: leaderboard (hw-leaderboard.js)
    ensureSectionStructure(grid);
    const list = items(grid);
    if (!list.length) {
      if (grid && !grid.querySelector('.hw-section-card-title')) {
        grid.insertAdjacentHTML('afterbegin', '<h2 class="hw-section-card-title">Assignments</h2>');
        grid.insertAdjacentHTML('beforeend', inClassHTML());
      }
      return;
    }
    list.sort((x, y) => (x.done - y.done) || (x.due - y.due) || (x.i - y.i));
    const pending = list.filter(x => x.pending);
    const todo = list.filter(x => !x.pending && !x.done), done = list.filter(x => !x.pending && x.done);
    const next = todo[0], rest = todo.slice(1);
    const frag = document.createDocumentFragment();
    const mk = (tag, cls, html) => { const e = document.createElement(tag); e.className = cls; if (html != null) e.innerHTML = html; return e; };
    frag.appendChild(mk('h2', 'hw-section-card-title', 'Assignments'));
    const overview = mk('nav', 'hw-student-overview', `
      ${todo.length ? `<a href="#hw-next-work">${todo.length} to do</a>` : ''}
      ${pending.length ? `<a href="#hw-waiting-work">${pending.length} waiting to send</a>` : ''}
      ${done.length ? `<a href="#hw-finished-work">${done.length} completed</a>` : ''}
      ${document.getElementById('hw-practice') ? '<a href="#hw-practice">Free practice</a>' : ''}`);
    overview.setAttribute('aria-label', 'Homework overview');
    frag.appendChild(overview);
    const rowize = it => {
      const c = it.card, btn = c.querySelector('[data-open-asgn],[data-open-ws]'), pill = c.querySelector('.hw-pill.score,.hw-pill.queued,.hw-pill.locked');
      const title = (it.a || it.w).title;
      const flag = c.querySelector('.hw-pill.flag');   // worksheet "Late" / "Past due"
      const status = (pill ? pill.outerHTML : `<span class="hw-due-date">${esc(dateText(it))}</span>`) + (flag ? flag.outerHTML : '')
        + (hasDraft(it) ? NOT_IN : '');
      c.className = 'hw-asgn-card hw-due-row' + (it.done && !it.pending ? ' is-done' : '');
      c.innerHTML = `<span class="hw-due-ico" aria-hidden="true">${icon(it)}</span>
        <div class="hw-due-main"><h3>${esc(title)}</h3><p class="hw-due-sum">${esc(summary(it))}</p></div>
        <div class="hw-due-side">${status}</div>`;
      if (!it.pending) c.querySelector('.hw-due-side').appendChild(btn);
      return c;
    };
    if (next) {
      const c = next.card, btn = c.querySelector('[data-open-asgn],[data-open-ws]');
      const x = next.a || next.w, started = next.kind === 'ws' ? !!window.hwWsDraft?.(x.id) : false;
      const mic = needsMic(next), tries = triesText(next);
      c.className = 'hw-asgn-card hw-next-card is-next';
      c.id = 'hw-next-work';
      c.innerHTML = `<div class="hw-next-main">
          <div class="hw-next-eyebrow">${esc(dueLabel(next))}</div>
          <h3>${esc(x.title)}</h3>
          <p class="hw-next-desc">${esc(summary(next))}</p>
          <div class="hw-next-meta">${hasDraft(next) ? NOT_IN + ' ' : ''}${mic ? 'Uses your microphone' : 'No microphone needed'}${tries ? ' · ' + esc(tries) : ''}</div>
        </div>
        <div class="hw-next-foot"></div>`;
      btn.className = 'hw-btn primary hw-next-btn';
      btn.textContent = next.a?.mode === 'true_sight_read' ? 'View instructions'
        : hasDraft(next) ? 'Turn in your take' : started || next.a?.attemptsUsed > 0 ? 'Keep going' : 'Start';
      c.querySelector('.hw-next-foot').appendChild(btn);
      frag.appendChild(c);
    } else if (done.length && !hwQueuedOfflineTakes(true).length) {
      frag.appendChild(mk('div', 'hw-caught-up', '<b>You’re all caught up</b><span>Nice work. Everything is turned in.</span>'));
    }
    if (pending.length) { frag.appendChild(mk('h3', 'hw-section-title hw-sub-title', 'Waiting to send')).id = 'hw-waiting-work'; pending.forEach(it => frag.appendChild(rowize(it))); }
    if (rest.length) { frag.appendChild(mk('h3', 'hw-section-title hw-sub-title', 'Also due')); rest.forEach(it => frag.appendChild(rowize(it))); }
    if (done.length) { frag.appendChild(mk('h3', 'hw-section-title hw-sub-title', 'Completed')).id = 'hw-finished-work'; done.forEach(it => frag.appendChild(rowize(it))); }
    grid.innerHTML = '';
    grid.appendChild(frag);
    grid.insertAdjacentHTML('beforeend', inClassHTML());
    ensureSectionStructure(grid);
  }

  // Leaving an assignment with a take that was never turned in. Resolves true to leave, false to stay.
  // Turning in from here still counts as the student's own choice; nothing is ever sent on its own.
  function confirmLeave({ take, count, triesLeft, send }) {
    return new Promise(resolve => {
      const back = document.activeElement;
      const pct = take?.overallPct != null ? ` (${take.overallPct}%)` : '';
      const ov = document.createElement('div');
      ov.className = 'hw-sync-overlay';
      ov.innerHTML = `<div class="hw-sync-card" role="alertdialog" aria-modal="true" aria-labelledby="hw-leave-title" aria-describedby="hw-leave-msg">
        <button type="button" class="hw-sync-x" data-leave="stay" aria-label="Keep working" title="Keep working">×</button>
        <h2 id="hw-leave-title">Your take isn’t turned in</h2>
        <p id="hw-leave-msg">You recorded ${count === 1 ? 'a take' : count + ' takes'}, but your teacher can’t hear ${count === 1 ? 'it' : 'them'} until you turn one in.${triesLeft != null ? ` This uses 1 of your ${triesLeft} ${triesLeft === 1 ? 'try' : 'tries'}.` : ''}</p>
        <div class="row" style="justify-content:center;gap:10px;flex-wrap:wrap">
          <button type="button" class="hw-btn primary" data-leave="send">Turn in ${count === 1 ? 'my take' : 'my best take'}${esc(pct)}</button>
          <button type="button" class="hw-btn" data-leave="go">Leave without turning in</button>
        </div>
      </div>`;
      const done = ok => {
        document.removeEventListener('keydown', onKey, true);
        ov.remove();
        if (!ok && back?.focus) back.focus();
        resolve(ok);
      };
      const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); } };
      ov.addEventListener('click', async e => {
        const act = e.target.closest('[data-leave]')?.dataset.leave || (e.target === ov ? 'stay' : '');
        if (act === 'stay') return done(false);
        if (act === 'go') return done(true);
        if (act !== 'send') return;
        ov.querySelectorAll('button').forEach(b => { b.disabled = true; });
        e.target.closest('button').textContent = 'Turning in…';
        const out = await send();
        // Sent, or kept on this device to send once Wi-Fi is back: either way it's on its way.
        done(!!(out?.ok || out?.networkError));
      });
      document.addEventListener('keydown', onKey, true);
      document.body.appendChild(ov);
      ov.querySelector('[data-leave="send"]').focus();
    });
  }

  window.HW_STUDENT_HOME = { enhance, header, runnerStrip, recordDay, stopPreMic, resetMicReady, isMicReady, needsMic, confirmLeave };
})();
