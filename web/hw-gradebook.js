/*
  hw-gradebook.js — the teacher Gradebook tab (the big grid of students × assignments).
  Pure IIFE exposing window.HWT_GB. hw-teacher.js owns the data and state (S_STATE.gradebook,
  S_STATE.gbFilter, S_STATE.gbScale) and passes them in through a small context object.
  Styles are in hw-gradebook.css and reuse the .hwt-gb-* table rules in hw-teacher.css.

  What it adds over the old grid:
  - a "Needs you" line that counts what to listen to, what is past due, and heads-ups (each one filters)
  - even-width columns and one-line rows; scores are plain text, color only for what needs the teacher
  - "Missing" (past due) vs a gray dash (not in yet) vs an empty cell (not due yet)
  - a summary under each assignment title, and a "Grade N" button when takes are waiting
  - the average says what it counts, a "N missing" note under it, and a Class average row
*/
(function () {
  'use strict';

  const DAY_MS = 86400000;
  // One word of the type ("Sight Reading" → "Sight") so it fits beside the due date; the full name is in the hover text.
  const SHORT_TYPES = ['Sight', 'Score', 'Audio', 'Theory', 'Practice'];
  const STATUS_LABELS = {
    review: 'Waiting for you',
    pastdue: 'Past due and missing',
    flagged: 'Has a heads-up',
    missing: 'Not turned in',
  };

  function sameDay(a, b) {
    const x = new Date(a);
    const y = new Date(b);
    return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
  }

  // "today", "yesterday" or "Dec 17": the year only takes room in a narrow column.
  function shortDate(ms, now) {
    if (!ms) return '';
    const t = Number(ms);
    if (sameDay(t, now)) return 'today';
    if (sameDay(t, now - DAY_MS)) return 'yesterday';
    if (sameDay(t, now + DAY_MS)) return 'tomorrow';
    try { return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); } catch { return ''; }
  }

  function turnedIn(cell) {
    return !!(cell && cell.status !== 'missing' && cell.attempts);
  }

  // Not turned in, and the due day is over. Used by the "missing" count and the hw-teacher.js filter.
  // A draft isn't missing: students can't see it yet.
  function isPastDueMissing(cell, asgn, now) {
    if (turnedIn(cell) || !asgn?.dueAt || asgn.published === false) return false;
    const due = Number(asgn.dueAt);
    const t = now || Date.now();
    return t > due && !sameDay(t, due);
  }

  function band(n) {
    return n >= 85 ? 'hi' : (n >= 65 ? 'mid' : 'lo');
  }

  function waiting(cell) {
    return !!(turnedIn(cell) && !cell.worksheet && cell.status === 'submitted' && cell.score == null && !(cell.goalSec > 0));
  }

  // One description per cell: a short label, at most one quiet word beside it, and its look.
  // Color is only for what needs the teacher (low scores, missing, waiting); the rest is plain text.
  function describeCell(cell, asgn, ctx) {
    const { now, formatDateShort } = ctx;
    if (!turnedIn(cell)) {
      if (asgn?.published === false) {
        return { kind: 'notdue', label: '', sub: '', title: 'Not assigned yet: students can\'t see this' };
      }
      if (isPastDueMissing(cell, asgn, now)) {
        return { kind: 'missing', label: 'Missing', sub: '', title: `Not turned in, and it was due ${shortDate(asgn.dueAt, now)}` };
      }
      if (!asgn?.dueAt || sameDay(now, Number(asgn.dueAt)) || now > Number(asgn.dueAt)) {
        return { kind: 'notin', label: '—', sub: '', title: asgn?.dueAt ? 'Not turned in yet (due today)' : 'Not turned in yet' };
      }
      return { kind: 'notdue', label: '', sub: '', title: `Not due yet: due ${formatDateShort(asgn.dueAt)}` };
    }

    // Practice time goal: minutes practiced out of the goal. There is no recording to open.
    if (cell.goalSec > 0) {
      const done = Number(cell.practicedSec || 0) >= cell.goalSec;
      return {
        kind: done ? 'hi' : 'goal',
        label: `${Math.floor(Number(cell.practicedSec || 0) / 60)}/${Math.round(cell.goalSec / 60)} min`,
        sub: cell.late ? 'late' : '',
        title: [done ? 'Practice goal met' : 'Minutes practiced so far', cell.late ? 'late' : ''].filter(Boolean).join(', '),
        static: true,
      };
    }

    if (waiting(cell)) {
      const when = cell.submittedAt ? `Turned in ${shortDate(cell.submittedAt, now)}` : 'Turned in';
      return { kind: 'wait', label: 'To grade', sub: '', title: [`${when}, waiting for you to listen`, cell.late ? 'late' : ''].filter(Boolean).join(', ') };
    }

    const n = Math.round(Number(cell.score));
    const words = [];
    if (cell.hasFlags) words.push('heads-up');
    if (cell.late) words.push('late');
    if (cell.overridden) words.push('you changed it');
    if (cell.attempts > 1) words.push(`${cell.attempts} tries`);
    return {
      kind: band(n),
      label: `${n}%`,
      // Only a heads-up or late shows in the cell; tries and changes are in the hover text.
      sub: words[0] === 'heads-up' || words[0] === 'late' ? words[0] : '',
      title: words.length ? `${words.join(', ')}. Click to open.` : 'Click to open this take',
    };
  }

  function cellHTML(st, asgn, ctx) {
    const { escHtml } = ctx;
    const cell = st.cells?.[asgn.id];
    const d = describeCell(cell, asgn, ctx);
    const inner = `<span class="hwgb-label">${escHtml(d.label)}</span>${d.sub ? `<span class="hwgb-sub">${escHtml(d.sub)}</span>` : ''}`;
    const cls = `hwgb-chip hwgb-${d.kind}`;
    if (!turnedIn(cell) || d.static) {
      return `<td class="hwt-gb-cell"><span class="${cls}" title="${escHtml(d.title)}">${inner}</span></td>`;
    }
    // A worksheet cell opens that student's answers (hw-worksheets-results.js) instead of a recording.
    const open = cell.worksheet
      ? `data-hwt="ws-student" data-id="${escHtml(asgn.id)}"`
      : `data-hwt="open-sub" data-asgn="${escHtml(asgn.id)}"`;
    return `<td class="hwt-gb-cell"><button type="button" class="${cls}" ${open} data-stu="${escHtml(st.id)}" title="${escHtml(d.title)}">${inner}</button></td>`;
  }

  // Per assignment, over the whole class (not just the rows a search shows): how many turned it in and their average.
  function columnSummary(asgn, students, queue) {
    let inCount = 0;
    let sum = 0;
    let scored = 0;
    for (const st of students) {
      const c = st.cells?.[asgn.id];
      if (!turnedIn(c)) continue;
      inCount++;
      if (c.score != null && !(c.goalSec > 0)) { sum += Number(c.score); scored++; }
    }
    return {
      inCount,
      total: students.length,
      avg: scored ? Math.round(sum / scored) : null,
      toGrade: queue.filter(q => q.assignmentId === asgn.id).length,
    };
  }

  function realStudents(gb) {
    return (gb?.students || []).filter(s => !s.isTest);
  }

  function counts(ctx) {
    const gb = ctx.S_STATE.gradebook;
    const asgns = visibleAssignments(ctx);
    // Counted in students (not cells), because clicking one shows those students.
    let pastdue = 0;
    let flagged = 0;
    for (const st of realStudents(gb)) {
      if (asgns.some(a => isPastDueMissing(st.cells?.[a.id], a, ctx.now))) pastdue++;
      if (asgns.some(a => st.cells?.[a.id]?.hasFlags)) flagged++;
    }
    return { review: needsQueue(ctx).length, pastdue, flagged };
  }

  // Takes waiting for a score, whole class (search and Part don't hide any), in the assignments on show.
  function needsQueue(ctx) {
    const ids = new Set(visibleAssignments(ctx).map(a => a.id));
    return ctx.reviewQueue.filter(q => ids.has(q.assignmentId));
  }

  function visibleAssignments(ctx) {
    const all = ctx.S_STATE.gradebook?.assignments || [];
    const id = ctx.S_STATE.gbFilter.assignmentId;
    return id ? all.filter(a => a.id === id) : all;
  }

  function needsHTML(ctx) {
    const { escHtml } = ctx;
    const status = ctx.S_STATE.gbFilter.status || 'all';
    const n = counts(ctx);
    const chip = (val, num, word) => num
      ? `<button type="button" class="hwgb-need ${status === val ? 'on' : ''}" data-hwt="gbx-needs" data-val="${val}" aria-pressed="${status === val}">${num} ${escHtml(word)}</button>`
      : '';
    const chips = [
      chip('review', n.review, 'to listen to'),
      chip('pastdue', n.pastdue, 'missing'),
      chip('flagged', n.flagged, n.flagged === 1 ? 'heads-up' : 'heads-ups'),
    ].filter(Boolean).join('<span class="hwgb-dot" aria-hidden="true">·</span>');
    return `
      <div class="hwgb-needs" data-gb-status="${escHtml(status)}">
        <div class="hwgb-needs-left">
          <b>Needs you</b>
          ${chips || '<span class="muted">Nothing right now. Every take is graded.</span>'}
          ${status !== 'all' ? `<span class="hwgb-showing small">Showing: ${escHtml(STATUS_LABELS[status] || status)} <button type="button" class="btn small" data-hwt="gbx-needs" data-val="all">Show everyone</button></span>` : ''}
        </div>
        ${n.review ? `<button type="button" class="btn primary hwt-review-btn" data-hwt="gbx-start">Start grading (${n.review})</button>` : ''}
      </div>`;
  }

  function toolbarHTML(ctx) {
    const { escHtml, S_STATE } = ctx;
    const gb = S_STATE.gradebook;
    const parts = [...new Set((gb.students || []).map(s => s.part).filter(Boolean))].sort();
    const compact = (S_STATE.gbScale || 100) < 100;
    const focused = !!S_STATE.gbFilter.assignmentId;
    return `
      <div class="hwgb-tools">
        <input type="search" placeholder="Search student…" value="${escHtml(S_STATE.gbFilter.search)}" data-hwt-input="gb-search" aria-label="Search student">
        ${parts.length ? `
          <select data-hwt-change="gb-part" title="Show only one part" aria-label="Part">
            <option value="">All parts</option>
            ${parts.map(p => `<option value="${escHtml(p)}" ${S_STATE.gbFilter.part === p ? 'selected' : ''}>${escHtml(p)}</option>`).join('')}
          </select>` : ''}
        <label class="small hwgb-compact"><input type="checkbox" data-hwt="gbx-compact" ${compact ? 'checked' : ''}> Compact rows</label>
        <span class="hwgb-key small muted" aria-label="Key">
          <span class="hwgb-k hwgb-mid">65–84%</span>
          <span class="hwgb-k hwgb-lo">under 65%</span>
          <span class="hwgb-k hwgb-wait">waiting for you</span>
        </span>
        <details class="hwt-more hwgb-export">
          <summary class="btn small">Export ▾</summary>
          <div class="hwt-more-menu">
            <button type="button" data-hwt="copy-gb-grid" title="Copies the grid as it is shown, ready to paste into a spreadsheet or your school gradebook">Copy for gradebook</button>
            <button type="button" data-hwt="export-class-csv">Class CSV file</button>
            ${focused ? '<button type="button" data-hwt="export-asgn-csv">This assignment as a CSV file</button>' : ''}
          </div>
        </details>
      </div>`;
  }

  function pageHTML(ctx) {
    const { escHtml, S_STATE } = ctx;
    const gb = S_STATE.gradebook;
    const focused = S_STATE.gbFilter.assignmentId
      ? (gb.assignments || []).find(a => a.id === S_STATE.gbFilter.assignmentId)
      : null;
    const back = S_STATE.gbBack || focused ? `
      <div class="hwt-gb-back">
        ${S_STATE.gbBack ? '<button type="button" class="btn small" data-hwt="gb-back">← Back to assignments</button>' : ''}
        ${focused ? `<span class="small muted">Showing only <b>${escHtml(focused.title)}</b></span><button type="button" class="btn small" data-hwt="gb-show-all">Show all assignments</button>` : ''}
      </div>` : '';
    return `
      ${back}
      ${(gb.assignments || []).length ? needsHTML(ctx) : ''}
      ${toolbarHTML(ctx)}
      <div id="hwt-gb-table-wrap" class="hwt-gb-wrap hwgb-wrap" style="--hwt-gb-s:${(S_STATE.gbScale || 100) / 100}">
        ${tableHTML(ctx)}
      </div>`;
  }

  function tableHTML(ctx) {
    const { escHtml, S_STATE, typeLabel, now } = ctx;
    const gb = S_STATE.gradebook;
    if (!gb) return '';
    if (!(gb.assignments || []).length) return '<div class="empty" style="padding:16px">No assignments in this class yet.</div>';
    const rows = ctx.students;
    if (!rows.length) return '<div class="empty" style="padding:16px">No matching students found.</div>';

    const asgns = visibleAssignments(ctx);
    const everyone = realStudents(gb);
    const sums = asgns.map(a => columnSummary(a, everyone, ctx.reviewQueue));
    const avgs = everyone.map(s => s.averagePct).filter(v => v != null).map(Number);
    const classAvg = avgs.length ? Math.round(avgs.reduce((x, y) => x + y, 0) / avgs.length) : null;

    // Every assignment column is the same width (the <col>s below); long titles wrap to two lines.
    const head = asgns.map((a, i) => {
      const s = sums[i];
      const type = typeLabel(a.type, a);
      const sub = [a.dueAt ? `Due ${shortDate(a.dueAt, now)}` : '', type.split(' ').find(w => SHORT_TYPES.includes(w)) || type].filter(Boolean).join(' · ');
      const sum = `${s.inCount}/${s.total} in${s.avg != null ? ` · ${s.avg}%` : ''}`;
      const tip = `${a.title}\n${type}${a.dueAt ? `, due ${shortDate(a.dueAt, now)}` : ''}\n${s.inCount} of ${s.total} turned in${s.avg != null ? `, average ${s.avg}%` : ''}`;
      return `
        <th title="${escHtml(tip)}">
          <div class="hwgb-th-title">${escHtml(a.title)}</div>
          <div class="small muted hwgb-th-sub">${escHtml(sub)}</div>
          <div class="small hwgb-th-sum">${escHtml(sum)}</div>
          ${s.toGrade ? `<button type="button" class="hwgb-grade-link" data-hwt="gbx-grade-asgn" data-id="${escHtml(a.id)}">Grade ${s.toGrade}</button>` : ''}
        </th>`;
    }).join('');

    const body = rows.map(st => {
      const miss = asgns.filter(a => isPastDueMissing(st.cells?.[a.id], a, ctx.now)).length;
      return `
        <tr>
          <td class="hwt-gb-sticky" title="${escHtml(st.displayName)}${st.part ? ` (${escHtml(st.part)})` : ''}">
            <span class="hwgb-name">${escHtml(st.displayName)}</span>${st.part ? `<span class="small muted hwgb-part">${escHtml(st.part)}</span>` : ''}${st.isTest ? '<span class="hwt-test-tag">Test</span>' : ''}
          </td>
          ${asgns.map(a => cellHTML(st, a, ctx)).join('')}
          <td class="hwt-gb-cell hwgb-avg">
            <b>${st.averagePct != null ? `${Math.round(Number(st.averagePct))}%` : '—'}</b>${miss ? `<span class="small hwgb-miss">${miss} missing</span>` : ''}
          </td>
        </tr>`;
    }).join('');

    return `
      <table class="hwt-gb-tbl hwgb-tbl" style="--hwgb-n:${asgns.length}">
        <colgroup><col class="hwgb-col-name">${asgns.map(() => '<col class="hwgb-col">').join('')}<col class="hwgb-col-avg"></colgroup>
        <thead>
          <tr>
            <th class="hwt-gb-sticky">Student</th>
            ${head}
            <th title="Average of the scores turned in. Work not turned in is left out.">Average<div class="small muted hwgb-th-sub">of work in</div></th>
          </tr>
        </thead>
        <tbody>${body}</tbody>
        <tfoot>
          <tr>
            <td class="hwt-gb-sticky"><b>Class average</b></td>
            ${sums.map(s => `<td class="hwt-gb-cell">${s.avg != null ? `${s.avg}%` : '—'}</td>`).join('')}
            <td class="hwt-gb-cell hwgb-avg"><b>${classAvg != null ? `${classAvg}%` : '—'}</b></td>
          </tr>
        </tfoot>
      </table>`;
  }

  async function act(name, btn, ctx) {
    const { S_STATE } = ctx;
    switch (name) {
      case 'gbx-needs': {
        const val = btn.dataset.val || 'all';
        S_STATE.gbFilter.status = S_STATE.gbFilter.status === val ? 'all' : val;
        ctx.renderMain();
        return;
      }
      case 'gbx-compact': {
        ctx.setScale(btn.checked ? 80 : 100);
        return;
      }
      case 'gbx-start':
      case 'gbx-grade-asgn': {
        const items = name === 'gbx-start'
          ? needsQueue(ctx)
          : ctx.reviewQueue.filter(q => q.assignmentId === btn.dataset.id);
        if (!items.length) { ctx.showToast('Nothing left to grade.'); return; }
        await ctx.openQueue(items);
        return;
      }
    }
  }

  window.HWT_GB = { pageHTML, tableHTML, act, isPastDueMissing, describeCell };
})();
