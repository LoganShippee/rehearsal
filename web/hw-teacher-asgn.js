/* Teacher homework: the Assignments page as a compact list on the left and the chosen assignment on the right.
   window.HWT_ASGN.pageHTML(c) draws it; hw-teacher.js owns the state (asgnSel, asgnOpen) and the clicks.
   c = { list, selId, open, roster, students, escHtml, typeLabel, formatDateTimeShort, cellNeedsReview, menuHTML, writable }
   Wide screens show both halves. Narrow ones show the list, or the detail with a Back button once a row is opened. */
(function () {
  'use strict';

  const num = v => Math.round(Number(v));

  // How one student stands on one assignment, in words, so colour is never the only clue.
  function standing(cell, a, c) {
    if (cell?.mark === 'excused') return { rank: 3, cls: 'none', label: 'Excused', exempt: true };
    if (cell?.mark === 'score' && cell.score != null) {
      return { rank: 2, cls: 'sub', label: `${num(cell.score)}% · teacher score`, open: !!cell.attempts };
    }
    if (!cell || cell.status === 'missing' || !cell.attempts) {
      if (!a.isWs && a.published === false) return { rank: 3, cls: 'none', label: 'Draft' };
      if (cell?.mark === 'absent') return { rank: 1, cls: 'none', label: 'Absent · make-up' };
      if (a.config?.practiceGoal?.goalMinutes) return { rank: 1, cls: 'none', label: 'Not started' };
      const late = window.HWT_GB.isPastDueMissing(cell, a);
      return { rank: 1, cls: late ? 'lo' : 'none', label: late ? 'Missing' : 'Not turned in', open: false };
    }
    // Practice time goal: minutes practiced out of the goal; nothing to open.
    if (cell.goalSec > 0) {
      const met = Number(cell.practicedSec || 0) >= cell.goalSec;
      return { rank: met ? 3 : 1, cls: met ? 'hi' : 'sub', label: `${Math.floor(Number(cell.practicedSec || 0) / 60)} / ${Math.round(cell.goalSec / 60)} min${met ? ' · goal met' : ' · in progress'}`, open: false, incomplete: !met };
    }
    if (cell.score != null) {
      const n = num(cell.score);
      return { rank: 2, cls: n >= 85 ? 'hi' : (n >= 65 ? 'mid' : 'lo'), label: `${n}%`, open: true };
    }
    if (c.cellNeedsReview(cell)) return { rank: 0, cls: 'sub', label: 'Needs grading', open: true };
    return { rank: 2, cls: 'sub', label: 'Submitted', open: true };
  }

  // A thin progress bar with "turned in / roster · average", shown under the assignment's name.
  const progHTML = (turned, roster, pct, avg) =>
    `<span class="hwt-arow-prog"><span class="hwt-prog-bar"><i style="width:${pct}%"></i></span><span class="small"><b>${turned}${roster ? `/${roster}` : ''}</b>${avg != null ? ` · avg ${num(avg)}%` : ''}</span></span>`;

  const audBadge = a => {
    const tg = a?.config?.targetGroup;
    if (tg === 'winds') return ' <span class="hwt-pill info">Winds &amp; Brass</span>';
    if (tg === 'percussion') return ' <span class="hwt-pill warn">Percussion only</span>';
    return '';
  };

  function assignedStudents(a, c) {
    const group = a.config?.targetGroup;
    return c.students.filter(st => {
      if (st.isTest) return false;
      if (!st.part?.trim() || st.cells?.[a.id]?.attempts || !['percussion', 'winds'].includes(group)) return true;
      return (CURRICULUM.matchBandPart(st.part).kind === 'perc') === (group === 'percussion');
    });
  }

  function rowHTML(a, c) {
    const e = c.escHtml;
    const students = assignedStudents(a, c).filter(st => st.cells?.[a.id]?.mark !== 'excused');
    const roster = c.students.length ? students.length : c.roster;
    const turned = !a.archivedAt && c.students.length
      ? students.filter(st => {
        const cell = st.cells?.[a.id];
        return cell?.mark === 'score' || (cell?.goalSec ? cell.practicedSec >= cell.goalSec : !!cell?.attempts);
      }).length : Math.min(roster || Infinity, Number(a.turnedInCount ?? a.uniqueStudentCount ?? 0));
    const pct = roster > 0 ? Math.min(100, Math.round((turned / roster) * 100)) : 0;
    const review = students.filter(st => c.cellNeedsReview(st.cells?.[a.id])).length;
    const due = a.dueAt ? `Due ${c.formatDateTimeShort(a.dueAt)}` : 'No due date';
    return `<button type="button" class="hwt-arow ${a.id === c.selId ? 'on' : ''}" data-hwt="asgn-select" data-id="${e(a.id)}">
      <span class="hwt-arow-main">
        <span class="hwt-arow-title">${e(a.title)}${audBadge(a)}${!a.published ? ' <span class="hwt-pill muted">Draft</span>' : ''}${a.archivedAt ? ' <span class="hwt-pill muted">Archived</span>' : ''}</span>
        <span class="small muted">${e(c.typeLabel(a.type, a))} · ${e(due)}</span>
        ${progHTML(turned, roster, pct, a.avgPct)}
      </span>
      ${review ? `<span class="hwt-pill warn">${review} to grade</span>` : ''}
    </button>`;
  }

  function detailHTML(a, c) {
    const e = c.escHtml;
    const rows = assignedStudents(a, c).map(st => ({ st, s: standing(st.cells?.[a.id], a, c) }))
      .sort((x, y) => x.s.rank - y.s.rank);
    const review = rows.filter(r => r.s.rank === 0).length;
    const missing = rows.filter(r => r.s.rank === 1 && !r.s.incomplete).length;
    const incomplete = rows.filter(r => r.s.incomplete).length;
    const expected = rows.filter(r => !r.s.exempt).length;
    const done = expected - missing - incomplete;
    // Before the due date, someone who hasn't turned it in yet isn't "missing" (the rows say "Not turned in").
    const overdue = window.HWT_GB.isPastDueMissing(null, a);
    // The gradebook leaves archived assignments out, so there are no per-student rows to show for them.
    const archived = !!a.archivedAt;
    const turnedCount = Math.min(rows.length || Infinity, Number(a.turnedInCount ?? a.uniqueStudentCount ?? 0));
    const policy = ({ last: 'last try counts', avg: 'average of all tries counts' })[a.gradePolicy] || 'best try counts';
    const goalMin = Number(a.config?.practiceGoal?.goalMinutes || 0);
    const tries = goalMin ? `${goalMin} min goal` : a.maxAttempts ?`${a.maxAttempts} ${a.maxAttempts === 1 ? 'try' : 'tries'} max` : policy;
    return `<section class="hwt-adetail card">
      <div class="hwt-adetail-head">
        <button type="button" class="btn small hwt-aback" data-hwt="asgn-back">← All assignments</button>
        <div class="grow" style="min-width:0">
          <h3 style="margin:0">${e(a.title)}${audBadge(a)}</h3>
          <div class="small muted">${e(c.typeLabel(a.type, a))} · ${a.dueAt ? `Due ${e(c.formatDateTimeShort(a.dueAt))}` : 'No due date'} · ${e(tries)}</div>
        </div>
        ${review ? `<button type="button" class="btn small primary" data-hwt="week-review" data-id="${e(a.id)}">Grade ${review}</button>` : ''}
        ${c.menuHTML(a)}
      </div>
      ${a.instructions ? `<p class="small muted" style="margin:8px 0 0">${e(a.instructions)}</p>` : ''}
      <div class="hwt-adetail-stats">
        ${archived
          ? `<span><b>${turnedCount}</b> of ${rows.length} turned in</span>`
          : !a.isWs && a.published === false ? '<span>Draft · hidden from students</span>'
          : `<span><b>${done}</b> of ${expected} ${goalMin ? 'met the goal' : 'turned in'}</span>
        ${missing ? `<span><b>${missing}</b> ${goalMin ? 'not started' : overdue ? 'missing' : 'not turned in yet'}</span>` : ''}
        ${incomplete ? `<span><b>${incomplete}</b> in progress</span>` : ''}
        ${review ? `<span><b>${review}</b> to grade</span>` : ''}`}
        ${a.avgPct != null ? `<span>Average <b>${num(a.avgPct)}%</b></span>` : ''}
      </div>
      ${!archived && (a.published || a.isWs) && (missing || incomplete) ? `<div class="hwt-adetail-filter-row">
        <button type="button" class="btn small" data-hwt="asgn-outstanding" aria-pressed="false">Show unfinished (${missing + incomplete})</button></div>` : ''}
      ${!archived && ['score', 'sight'].includes(a.type) && !goalMin ? `
        <div class="hwi">
          <button type="button" class="btn small" data-hwt="insights" data-id="${e(a.id)}" aria-expanded="false" aria-controls="hwi-report">Insights</button>
          <div id="hwi-report" aria-live="polite" hidden></div>
        </div>` : ''}
      ${archived ? `<p class="small muted" style="margin:10px 0 0">This assignment is archived, so the class grid doesn't list it. Restore it from the ⋯ menu to see who has turned it in.</p>` : `<table class="hwt-adetail-tbl">
        <tbody>${rows.map(({ st, s }) => `<tr${s.rank === 1 ? ' data-unfinished' : ''}>
          <td><b>${e(st.displayName)}</b>${st.part ? ` <span class="small muted">${e(st.part)}</span>` : ''}</td>
          <td><span class="hwt-astatus ${s.cls}">${e(s.label)}</span></td>
          <td class="small muted">${st.cells?.[a.id]?.attempts > 1 ? `${st.cells[a.id].attempts} tries` : ''}${st.cells?.[a.id]?.late ? ' · late' : ''}</td>
          <td style="text-align:right;white-space:nowrap">${s.open ? `<button type="button" class="btn small" data-hwt="${a.isWs ? 'ws-student' : 'open-sub'}" ${a.isWs ? `data-id="${e(a.id)}"` : `data-asgn="${e(a.id)}"`} data-stu="${e(st.id)}">Open</button> <button type="button" class="btn small" data-hwt="${a.isWs ? 'ws-reassign' : 'asgn-reassign'}" ${a.isWs ? `data-id="${e(a.id)}"` : `data-asgn="${e(a.id)}"`} data-stu="${e(st.id)}" data-name="${e(st.displayName)}">Reassign</button>` : ''}</td>
        </tr>`).join('')}</tbody>
      </table>
      <div class="row" style="margin-top:10px"><button type="button" class="btn small" data-hwt="review-asgn" data-id="${e(a.id)}">Open in the whole-class grid</button></div>`}
    </section>`;
  }

  function pageHTML(c) {
    if (!c.list.length) return '';
    const sel = c.list.find(a => a.id === c.selId) || c.list[0];
    c.selId = sel.id;
    return `<div class="hwt-asplit ${c.open ? 'open' : ''}">
      <div class="hwt-alist">${c.list.map(a => rowHTML(a, c)).join('')}</div>
      ${detailHTML(sel, c)}
    </div>`;
  }

  // Every class as a closed row; opening one shows that class's assignments (fetched when first opened).
  // c = { classes, open (Set of class ids), data ({ classId: list | null while loading }), selectedId, ...same helpers }
  function allClassesHTML(c) {
    const e = c.escHtml;
    if (!c.classes.length) return '<div class="card"><div class="empty">No classes yet. Add one in Class setup.</div></div>';
    return `<div class="hwt-allc">${c.classes.map(cl => {
      const isOpen = c.open.has(cl.id);
      const list = c.data[cl.id];
      const roster = Number(cl.studentCount || 0);
      // Recordings and worksheets both count; once the list is fetched, its length is the truest number.
      const count = Array.isArray(list) ? list.length : Number(cl.assignmentCount || 0) + Number(cl.worksheetCount || 0);
      const body = !isOpen ? '' : (list === 'error'
        ? `<div class="small" style="padding:10px 14px">Could not load this class's assignments. <button type="button" class="btn small" data-hwt="allclass-retry" data-id="${e(cl.id)}">Try again</button></div>`
        : list === undefined || list === null
        ? '<div class="muted small" style="padding:10px 14px">Loading…</div>'
        : (list.length ? list.map(a => {
          const turned = Math.min(roster || Infinity, Number(a.turnedInCount ?? a.uniqueStudentCount ?? 0));
          const pct = roster > 0 ? Math.min(100, Math.round((turned / roster) * 100)) : 0;
          return `<button type="button" class="hwt-arow" data-hwt="allclass-open" data-cls="${e(cl.id)}" data-id="${e(a.id)}">
            <span class="hwt-arow-main"><span class="hwt-arow-title">${e(a.title)}${!a.published ? ' <span class="hwt-pill muted">Draft</span>' : ''}</span>
              <span class="small muted">${e(c.typeLabel(a.type, a))} · ${a.dueAt ? `Due ${e(c.formatDateTimeShort(a.dueAt))}` : 'No due date'}</span>
              ${progHTML(turned, roster, pct, a.avgPct)}</span>
          </button>`;
        }).join('') : '<div class="muted small" style="padding:10px 14px">No assignments yet.</div>'));
      return `<div class="hwt-allc-class ${isOpen ? 'open' : ''}">
        <button type="button" class="hwt-allc-head" data-hwt="allclass-toggle" data-id="${e(cl.id)}" aria-expanded="${isOpen}">
          <span class="hwt-allc-caret" aria-hidden="true">${isOpen ? '▾' : '▸'}</span>
          <span class="grow"><b>${e(cl.name)}</b>${cl.id === c.selectedId ? ' <span class="hwt-pill info">Current</span>' : ''}</span>
          <span class="small muted">${count} assignment${count === 1 ? '' : 's'} · ${roster} student${roster === 1 ? '' : 's'}</span>
        </button>
        ${isOpen ? `<div class="hwt-allc-body">${body}</div>` : ''}
      </div>`;
    }).join('')}</div>`;
  }

  window.HWT_ASGN = { pageHTML, allClassesHTML };
})();
