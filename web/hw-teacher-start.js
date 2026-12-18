'use strict';
/* Teacher Homework tab: the "Getting started" checklist. Exposes window.HWT_START for hw-teacher.js:
     HWT_START.cardHTML(ctx)   the card above the sub-tabs, or '' once every step is done or it was hidden
     HWT_START.hide(teacherId) hides it on this device
   ctx = { S_STATE, escHtml, writable }.
   Teachers who signed up but stopped before making a class or adding students are the reason for this:
   each step says what's next and has the one button that does it. Counts come from the class list
   (worksheetCount and turnedInCount from the server; older servers just leave those steps to the other counts). */
(() => {
  const hideKey = id => `rehearsal.hw.start-hidden:${id || 'me'}`;

  function steps(S) {
    const classes = (S.classes || []).filter(c => !c.archivedAt);
    const sum = key => classes.reduce((n, c) => n + Number(c[key] || 0), 0);
    const worksheets = S.worksheets || [];
    const turnedIn = classes.some(c => c.turnedInCount != null)
      ? sum('turnedInCount')
      : sum('submissionCount') + worksheets.reduce((n, w) => n + Number(w.studentsDone || 0), 0);
    // Step 1 has no button: the checklist only shows once a class exists (see cardHTML).
    return [
      { done: classes.length > 0, title: 'Make a class' },
      { done: sum('studentCount') > 0, title: 'Add your students',
        hint: 'Type or paste your roster so students can choose their names.' + (S.capabilities?.googleSignInEnabled ? ' They can also join with Google.' : ''), btn: ['start-add-students', 'Add students'] },
      { done: sum('assignmentCount') + sum('worksheetCount') + worksheets.length > 0, title: 'Assign homework',
        hint: 'Sight reading, a score to sing or play, a recording, or a theory worksheet.', btn: ['open-assign-picker', '+ Assign Homework'] },
      { done: turnedIn > 0, title: 'Get the first homework turned in',
        hint: 'Post the student link in Google Classroom, or use "Copy link" on an assignment so it opens right after sign-in.', btn: ['copy-portal-link', 'Copy student link'] },
    ];
  }

  function cardHTML(c) {
    const S = c.S_STATE, e = c.escHtml;
    const teacherId = S.me?.teacher?.id;
    try { if (localStorage.getItem(hideKey(teacherId)) === '1') return ''; } catch { }
    const list = steps(S);
    const left = list.filter(s => !s.done).length;
    // Class settings offers the first step until a class exists.
    if (!left || !list[0].done) return '';
    const next = list.find(s => !s.done);
    // "Copy student link" needs a class picked; the other buttons work from anywhere.
    const needsClass = id => id === 'copy-portal-link' || id === 'start-add-students';
    return `<div class="card hwt-start" aria-label="Getting started with Online Homework">
      <div class="hwt-start-head">
        <h3>Getting started <span class="muted small">${list.length - left} of ${list.length} done</span></h3>
        <button type="button" class="btn small" data-hwt="start-hide" title="Hide this checklist on this computer">Hide</button>
      </div>
      <ol class="hwt-start-steps">
        ${list.map(s => `<li class="${s.done ? 'done' : ''}${s === next ? ' next' : ''}">
          <span class="hwt-start-mark" role="img" aria-label="${s.done ? 'Done' : 'Not done yet'}">${s.done ? '✓' : ''}</span>
          <span class="hwt-start-text"><b>${e(s.title)}</b>${s === next ? `<span class="small muted">${e(s.hint)}</span>` : ''}</span>
          ${s === next ? `<button type="button" class="btn small primary" data-hwt="${s.btn[0]}" ${(!c.writable && s.btn[0] !== 'copy-portal-link') || (needsClass(s.btn[0]) && !S.selectedClassId) ? 'disabled' : ''}>${e(s.btn[1])}</button>` : ''}
        </li>`).join('')}
      </ol>
      ${c.cls?.studentCount > 0 && !c.cls.archivedAt ? `<div class="hwt-start-join">
        <div class="row">
          <button type="button" class="btn small" data-hwt="project-big">Show Class Code</button>
          <span class="small grow">Students choose their name or use a printed Student Code.${S.capabilities?.googleSignInEnabled ? ' Google sign-in is also available.' : ''}</span>
        </div>
        <div data-hwd-summary="${e(c.cls.id)}" aria-live="polite"></div>
      </div>` : ''}
    </div>`;
  }

  function hide(teacherId) {
    try { localStorage.setItem(hideKey(teacherId), '1'); } catch { }
  }

  window.HWT_START = { cardHTML, hide, steps };
})();
