'use strict';
/* Teacher Homework tab: "This week" overview (Slide 7). Exposes window.HWT_WEEK for hw-teacher.js:
     HWT_WEEK.renderHTML(ctx)
   Left column ("Needs you") surfaces unreviewed recordings/submissions, missing work, locked-out students,
   and not-yet-signed-in students. Right column ("Due this week") lists active assignments with progress bars. */
(() => {
  function dueSort(a, b) {
    const da = a.dueAt ? Number(a.dueAt) : Number.MAX_SAFE_INTEGER;
    const db = b.dueAt ? Number(b.dueAt) : Number.MAX_SAFE_INTEGER;
    if (da !== db) return da - db;
    return Number(a.createdAt || 0) - Number(b.createdAt || 0);
  }

  function namesPreview(items) {
    const unique = [];
    for (const it of items) {
      if (it.studentName && !unique.includes(it.studentName)) unique.push(it.studentName);
    }
    if (unique.length <= 3) return unique.join(', ');
    return `${unique.slice(0, 3).join(', ')} and ${unique.length - 3} more`;
  }

  function renderHTML(c) {
    const S = c.S_STATE;
    const e = c.escHtml;
    const cls = c.cls;
    const writable = !!c.writable;
    const online = !!c.online;

    if (!cls) {
      return `
        ${S.classForm.open ? `<div class="card">${c.renderNewClassFormHTML()}</div>` : ''}
        <div class="card">
          <h2 style="margin-top:0">Get Started in 3 Easy Steps</h2>
          <p class="desc">Set up your first Online Homework class in under 2 minutes — students sign in with simple 6-character codes (no student email addresses required).</p>
          <ol style="margin:0 0 16px 20px;padding:0;display:flex;flex-direction:column;gap:8px;font-size:13.5px">
            <li><strong>Create a class</strong> (or copy the roster from one of your Rehearsal classroom periods).</li>
            <li><strong>Add students &amp; print Student Code slips</strong> so everyone has their 6-character sign-in code.</li>
            <li><strong>Assign Sight Reading, Score Practice, or Audio Check-Ins</strong> and listen to recordings in the Gradebook.</li>
          </ol>
          <div class="row">
            <button type="button" class="btn primary" data-hwt="toggle-new-class" ${writable ? '' : 'disabled'}>+ Create Your First Class</button>
          </div>
        </div>
      `;
    }

    const rosterCount = Number(cls.studentCount || 0);
    const activeStudents = c.realStudents().filter(st => !st.archivedAt);
    const liveAsgns = (S.assignments || []).filter(a => a.published && !a.archivedAt).slice().sort(dueSort);
    const liveWs = (S.worksheets || []).filter(w => w.published !== false && !w.archivedAt).slice().sort(dueSort);
    const asgnById = new Map((S.assignments || []).map(a => [a.id, a]));

    // 1. Submissions / recordings needing review (grouped per assignment)
    const reviewItems = c.getReviewQueueItems({ unfiltered: true });
    const reviewByAsgn = new Map();
    for (const it of reviewItems) {
      let arr = reviewByAsgn.get(it.assignmentId);
      if (!arr) { arr = []; reviewByAsgn.set(it.assignmentId, arr); }
      arr.push(it);
    }

    const needCards = [];
    for (const [asgnId, items] of reviewByAsgn.entries()) {
      const a = asgnById.get(asgnId);
      const n = items.length;
      const isAudio = a?.type === 'audio';
      const noun = isAudio ? (n === 1 ? 'recording' : 'recordings') : (n === 1 ? 'submission' : 'submissions');
      const title = `${n} ${noun} to review`;
      const sub = `${namesPreview(items)} · ${a?.title || items[0]?.assignmentTitle || 'Homework'}`;
      needCards.push(`
        <div class="hwt-need-card">
          <div class="hwt-need-title">${e(title)}</div>
          <div class="small muted">${e(sub)}</div>
          <div class="row"><button type="button" class="btn small primary" data-hwt="week-review" data-id="${e(asgnId)}">${isAudio ? 'Listen' : 'Review'}</button></div>
        </div>
      `);
    }

    // 2. Missing work on published assignments (up to 3)
    let missingShown = 0;
    for (const a of liveAsgns) {
      if (missingShown >= 3) break;
      const turnedIn = Math.min(rosterCount || Infinity, Number(a.turnedInCount ?? a.uniqueStudentCount ?? 0));
      const missing = rosterCount - turnedIn;
      if (missing <= 0) continue;
      missingShown++;
      const sub = `${a.title}${a.dueAt ? ' · due ' + c.formatDateShort(a.dueAt) : ''}`;
      needCards.push(`
        <div class="hwt-need-card">
          <div class="hwt-need-title">${missing} ${missing === 1 ? 'hasn’t' : 'haven’t'} turned in</div>
          <div class="small muted">${e(sub)}</div>
          <div class="row"><button type="button" class="btn small" data-hwt="asgn-missing" data-id="${e(a.id)}">See who</button></div>
        </div>
      `);
    }

    // 3. Locked-out students (10 wrong code attempts or cooldown)
    const now = Date.now();
    const locked = activeStudents.filter(st => st.codeLocked || (st.codeCooldownUntil && st.codeCooldownUntil > now));
    for (const st of locked) {
      needCards.push(`
        <div class="hwt-need-card">
          <div class="hwt-need-title">${e(st.displayName)} can’t sign in</div>
          <div class="small muted">Too many wrong codes. Give a new one.</div>
          <div class="row"><button type="button" class="btn small" data-hwt="stu-new-code" data-id="${e(st.id)}" ${writable ? '' : 'disabled'}>New code</button></div>
        </div>
      `);
    }

    // 4. Students who haven't signed in yet
    const neverSignedIn = activeStudents.filter(st => !st.lastActiveAt && !Number(st.submissionCount || 0));
    if (neverSignedIn.length) {
      const n = neverSignedIn.length;
      needCards.push(`
        <div class="hwt-need-card subtle">
          <div class="row" style="justify-content:space-between;align-items:center">
            <span class="hwt-need-title">${n} ${n === 1 ? 'student hasn’t' : 'students haven’t'} signed in yet</span>
            <button type="button" class="btn small" data-hwt="goto-subtab" data-subtab="classes">View students</button>
          </div>
        </div>
      `);
    }

    const needsCount = reviewByAsgn.size + missingShown + locked.length + (neverSignedIn.length ? 1 : 0);
    const hasDue = liveAsgns.some(a => a.dueAt) || liveWs.some(w => w.dueAt);
    const shownAsgns = liveAsgns.slice(0, 6);
    const remainingSlots = Math.max(0, 6 - shownAsgns.length);
    const shownWs = liveWs.slice(0, remainingSlots);

    const wsRows = shownWs.map(w => {
      const doneN = rosterCount ? Math.min(w.studentsDone || 0, rosterCount) : (w.studentsDone || 0);
      const pct = rosterCount > 0 ? Math.min(100, Math.round((doneN / rosterCount) * 100)) : 0;
      const due = w.dueAt ? `due ${c.formatDateShort(w.dueAt)}` : 'no due date';
      const avg = w.studentsDone ? ` · avg ${w.avgPct}%` : '';
      return `
        <div class="hwt-asgn-card">
          <div class="row" style="justify-content:space-between;align-items:flex-start;flex-wrap:nowrap">
            <div style="min-width:0">
              <h3>${e(w.title)}</h3>
              <div class="small muted">Theory worksheet · ${e(due)}</div>
            </div>
            <button type="button" class="btn small" data-hwt="ws-results" data-id="${e(w.id)}" ${online ? '' : 'disabled'}>Results</button>
          </div>
          <div class="hwt-prog-row">
            <div class="hwt-prog-bar"><i style="width:${pct}%"></i></div>
            <span class="hwt-asgn-meta"><b>${doneN}${rosterCount ? ` of ${rosterCount}` : ''} turned in</b>${e(avg)}</span>
          </div>
        </div>
      `;
    }).join('');

    return `
      <div class="hwt-week-grid">
        <div class="hwt-week-col">
          <div class="hwt-week-hd"><h3>Needs you${needsCount ? ` · ${needsCount}` : ''}</h3></div>
          ${needCards.length ? needCards.join('') : `
            <div class="card hwt-caught-up">
              <b>You’re all caught up</b>
              <div class="small muted">Nothing needs review or a new code right now.</div>
            </div>
          `}
        </div>
        <div class="hwt-week-col">
          <div class="hwt-week-hd">
            <h3>${hasDue ? 'Due this week' : 'Active homework'}</h3>
            ${(liveAsgns.length + liveWs.length) > 6 ? `<button type="button" class="btn small" data-hwt="goto-subtab" data-subtab="assignments">All (${liveAsgns.length + liveWs.length}) →</button>` : ''}
          </div>
          ${shownAsgns.length || shownWs.length ? `
            ${shownAsgns.map(a => c.renderAssignmentCardHTML(a, writable, online, { fromWeek: true })).join('')}
            ${wsRows}
          ` : `
            <div class="card">
              <div class="empty" style="padding:18px 8px">
                No active homework in ${e(cls.name)} yet.
                <div class="row" style="justify-content:center;margin-top:10px">
                  <button type="button" class="btn small primary" data-hwt="open-assign-picker" ${writable ? '' : 'disabled'}>+ Assign</button>
                </div>
              </div>
            </div>
          `}
        </div>
      </div>
    `;
  }

  window.HWT_WEEK = { renderHTML };
})();
