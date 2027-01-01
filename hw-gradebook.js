/*
  hw-gradebook.js — the teacher Gradebook tab (the big grid of students × assignments).
  Pure IIFE exposing window.HWT_GB. hw-teacher.js owns the data and state (S_STATE.gradebook,
  S_STATE.gbFilter, S_STATE.gbScale) and passes them in through a small context object.
  Styles are in hw-gradebook.css and reuse the .hwt-gb-* table rules in hw-teacher.css.

  What it adds over the old grid:
  - a "Needs you" line that counts what to listen to, what is past due, and heads-ups (each one filters)
  - even-width columns and one-line rows; scores are plain text, color only for what needs the teacher
  - "Missing" (past due) vs a gray dash (not in yet) vs an empty cell (not due yet)
  - a quiet "n/a" for work this student wasn't given (Percussion only, say): never missing, never counted
  - a summary under each assignment title, and a "Grade N" button when takes are waiting
  - the average says what it counts, a "N missing" note under it, and a Class average row
  - the teacher's own marks (Excused, Absent, a score typed in) from a small menu on each cell;
    the server keeps them and leaves Excused and Absent work out of the student's average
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
  const isAssigned = (st, asgn, list) => window.HWT_TO.isAssigned(st, asgn, list);   // is this student meant to do it?
  const audience = (asgn, list) => window.HWT_TO.label(window.HWT_TO.configOf(asgn, list));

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

  // Not turned in, and the due day is over. Callers check isAssigned first. Used by the "missing" count and the hw-teacher.js filter.
  // A draft isn't missing: students can't see it yet. Nor is anything the teacher marked (excused, absent, scored).
  function isPastDueMissing(cell, asgn, now) {
    if (turnedIn(cell) || cell?.mark || !asgn?.dueAt || asgn.published === false || asgn.inClass) return false;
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

  // A score in this cell counts toward averages: one that came in or one the teacher typed in, unless excused.
  function counted(cell) {
    return !!cell && cell.mark !== 'excused' && !(cell.goalSec > 0) && cell.score != null && (turnedIn(cell) || cell.mark === 'score');
  }

  // The teacher's own mark wins over the automatic status. Absent with the make-up turned in shows the make-up.
  function describeMark(cell, asgn) {
    const note = cell.markNote ? ` Your note: ${cell.markNote}` : '';
    if (cell.mark === 'excused') {
      return { kind: 'mark', label: 'EX', sub: '', title: `Excused: left out of the average.${note}`, mark: true };
    }
    if (cell.mark === 'absent' && !turnedIn(cell)) {
      const open = asgn?.inClass ? 'left out of the average until you type a score' : "the make-up is open, and it stays out of the average until it's turned in";
      return { kind: 'mark', label: 'AB', sub: '', title: `Absent: ${open}.${note}`, mark: true };
    }
    if (cell.mark === 'score' && cell.score != null) {
      const n = Math.round(Number(cell.score));
      const pts = asgn?.inClass?.points;
      const got = pts && pts !== 100 ? `${Math.round(n * pts / 100)} of ${pts} points.` : 'A score you typed in.';
      return { kind: band(n), label: `${n}%`, sub: '', title: `${got}${note}`, mark: true };
    }
    return null;
  }

  // One description per cell: a short label, at most one quiet word beside it, and its look.
  // Color is only for what needs the teacher (low scores, missing, waiting); the rest is plain text.
  function describeCell(cell, asgn, ctx) {
    const m = cell?.mark ? describeMark(cell, asgn) : null;
    if (m) return m;
    const d = describeStatus(cell, asgn, ctx);
    if (cell?.mark === 'absent') {
      d.sub = d.sub && d.sub !== 'late' ? d.sub : 'make-up';   // made up after the due date is expected, not late
      d.title = `Make-up after an absence. ${d.title}`;
    }
    return d;
  }

  function describeStatus(cell, asgn, ctx) {
    const { now, formatDateShort } = ctx;
    if (!turnedIn(cell)) {
      if (asgn?.inClass) return { kind: 'notin', label: '—', sub: '', title: 'Not graded yet' };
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
    if (!isAssigned(st, asgn, ctx.S_STATE.assignments)) {
      const who = audience(asgn, ctx.S_STATE.assignments);
      return `<td class="hwt-gb-cell" data-gb-stu="${escHtml(st.id)}" data-gb-asgn="${escHtml(asgn.id)}"><span class="hwgb-chip hwgb-na" title="Not assigned to this student: ${escHtml(who)}"><span class="hwgb-sub">n/a</span></span></td>`;
    }
    const d = describeCell(cell, asgn, ctx);
    const inner = `<span class="hwgb-label">${escHtml(d.label)}</span>${d.sub ? `<span class="hwgb-sub">${escHtml(d.sub)}</span>` : ''}`;
    const cls = `hwgb-chip hwgb-${d.kind}`;
    // The cell knows its student and assignment, so a right-click anywhere can open the marks menu.
    const td = `<td class="hwt-gb-cell" data-gb-stu="${escHtml(st.id)}" data-gb-asgn="${escHtml(asgn.id)}">`;
    // Marked cells, and work that isn't in, open the marks menu. A draft stays plain: students can't see it yet.
    if (d.mark || (!turnedIn(cell) && (asgn.published !== false || asgn.inClass))) {
      const tip = d.mark ? `${d.title} Click to change.` : `${d.title}. Click to mark Excused or Absent, or type a score.`;
      return `${td}<button type="button" class="${cls}" data-hwt="gbx-mark-menu" title="${escHtml(tip)}">${inner}</button></td>`;
    }
    if (!turnedIn(cell) || d.static) {
      return `${td}<span class="${cls}" title="${escHtml(d.title)}">${inner}</span></td>`;
    }
    return `${td}<button type="button" class="${cls}" ${openAttrs(st, asgn, cell, escHtml)} title="${escHtml(d.title)}">${inner}</button></td>`;
  }

  // A worksheet cell opens that student's answers (hw-worksheets-results.js) instead of a recording.
  function openAttrs(st, asgn, cell, escHtml) {
    const open = cell.worksheet
      ? `data-hwt="ws-student" data-id="${escHtml(asgn.id)}"`
      : `data-hwt="open-sub" data-asgn="${escHtml(asgn.id)}"`;
    return `${open} data-stu="${escHtml(st.id)}"`;
  }

  // What "Copy for gradebook" puts in a cell: the same EX, AB and scores the CSV file has.
  function copyText(cell) {
    if (cell?.mark === 'excused') return 'EX';
    if (cell?.score != null && (turnedIn(cell) || cell.mark === 'score')) return Math.round(Number(cell.score));
    return cell?.mark === 'absent' ? 'AB' : '';
  }

  // Per assignment, over everyone it was assigned to (not just the rows a search shows): how many turned it in and their average.
  function columnSummary(asgn, everyone, queue, list) {
    const students = everyone.filter(st => isAssigned(st, asgn, list));
    let inCount = 0;
    let sum = 0;
    let scored = 0;
    for (const st of students) {
      const c = st.cells?.[asgn.id];
      if (turnedIn(c) || c?.mark === 'score') inCount++;
      if (counted(c)) { sum += Number(c.score); scored++; }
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
      if (asgns.some(a => isAssigned(st, a, ctx.S_STATE.assignments) && isPastDueMissing(st.cells?.[a.id], a, ctx.now))) pastdue++;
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
        ${(gb.assignments || []).length ? '<button type="button" class="btn small" data-hwt="gbx-bulk" title="Mark many students Excused or Absent, or give them the same score">Mark several</button>' : ''}
        ${(gb.students || []).length ? '<button type="button" class="btn small" data-hwt="gbx-inclass" title="Add a column for something heard or done in class, with nothing to turn in">Add in-class grade</button>' : ''}
        <span class="hwgb-key small muted" aria-label="Key">
          <span class="hwgb-k hwgb-mid">65–84%</span>
          <span class="hwgb-k hwgb-lo">under 65%</span>
          <span class="hwgb-k hwgb-wait">waiting for you</span>
          <span title="Click a cell, or right-click one that's turned in, to mark it">EX excused, AB absent</span>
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
    lastCtx = ctx;
    if (!(gb.assignments || []).length) return '<div class="empty" style="padding:16px">No assignments in this class yet.</div>';
    const rows = ctx.students;
    if (!rows.length) return '<div class="empty" style="padding:16px">No matching students found.</div>';

    const asgns = visibleAssignments(ctx);
    const everyone = realStudents(gb);
    const sums = asgns.map(a => columnSummary(a, everyone, ctx.reviewQueue, S_STATE.assignments));
    const avgs = everyone.map(s => s.averagePct).filter(v => v != null).map(Number);
    const classAvg = avgs.length ? Math.round(avgs.reduce((x, y) => x + y, 0) / avgs.length) : null;

    // Every assignment column is the same width (the <col>s below); long titles wrap to two lines.
    const head = asgns.map((a, i) => {
      const s = sums[i];
      const who = audience(a, S_STATE.assignments);
      const type = typeLabel(a.type, a);
      const due = a.dueAt ? `${a.inClass ? '' : 'due '}${shortDate(a.dueAt, now)}` : '';
      const sub = [due && due[0].toUpperCase() + due.slice(1), type.split(' ').find(w => SHORT_TYPES.includes(w)) || type].filter(Boolean).join(' · ');
      const sum = `${s.inCount}/${s.total} ${a.inClass ? 'scored' : 'in'}${s.avg != null ? ` · ${s.avg}%` : ''}`;
      const tip = `${a.title}\n${[type, due, who].filter(Boolean).join(', ')}\n${s.inCount} of ${s.total} ${a.inClass ? 'scored' : 'turned in'}${s.avg != null ? `, average ${s.avg}%` : ''}`;
      return `
        <th title="${escHtml(tip)}">
          <div class="hwgb-th-title">${escHtml(a.title)}</div>
          <div class="small muted hwgb-th-sub">${escHtml(sub)}</div>
          <div class="small hwgb-th-sum">${escHtml(sum)}</div>
          ${s.toGrade ? `<button type="button" class="hwgb-grade-link" data-hwt="gbx-grade-asgn" data-id="${escHtml(a.id)}">Grade ${s.toGrade}</button>` : ''}
          ${a.inClass ? `<button type="button" class="hwgb-grade-link" data-hwt="gbx-inclass" data-id="${escHtml(a.id)}">Scores</button>` : ''}
        </th>`;
    }).join('');

    const body = rows.map(st => {
      const miss = asgns.filter(a => isAssigned(st, a, S_STATE.assignments) && isPastDueMissing(st.cells?.[a.id], a, ctx.now)).length;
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
            <th title="Average of the scores turned in or typed in. Work not turned in, Excused and Absent are left out.">Average<div class="small muted hwgb-th-sub">of work in</div></th>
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

  // ---------- Marks menu: Excused, Absent, a typed-in score, a private note, Clear.
  // One small menu at a time, placed beside the cell. Its buttons go through hw-teacher.js's click
  // handler like every other gradebook button, so it lives inside the page, next to the table.
  let pop = null;
  let popFrom = null;    // the cell button, to put focus back on Escape
  let lastCtx = null;    // for right-click, which doesn't come through hw-teacher.js
  const DEMO_NOTE = 'Marks are saved on the homework server, so they aren\'t in Local Preview.';
  const DONE = {
    excused: 'Marked Excused.',
    absent: 'Marked Absent.',
    score: 'Score saved.',
    clear: 'Mark cleared.',
  };

  function menuHTML(st, asgn, cell, escHtml) {
    const has = cell?.mark || '';
    const opt = (mark, word, hint) => `
      <button type="button" class="hwgb-pop-opt" data-hwt="gbx-mark" data-mark="${mark}" aria-pressed="${has === mark}">
        <span>${word}</span><span class="small muted">${hint}</span>
      </button>`;
    const open = turnedIn(cell)
      ? `<button type="button" ${openAttrs(st, asgn, cell, escHtml)}>${cell.worksheet ? 'Open answers' : 'Open take'}</button>`
      : '';
    const score = has === 'score' && cell.score != null ? Math.round(Number(cell.score)) : '';
    return `
      <div class="hwgb-pop-head"><b>${escHtml(st.displayName)}</b><span class="small muted">${escHtml(asgn.title)}</span></div>
      ${open}
      ${opt('excused', 'Excused', 'Left out of the average')}
      ${opt('absent', 'Absent', asgn.inClass ? 'Until you type a score' : 'Make-up stays open')}
      <div class="hwgb-pop-score">
        <label>Score it myself <input type="number" min="0" max="100" step="1" inputmode="numeric" value="${score}" data-gb-score aria-label="Score out of 100"> %</label>
        <button type="button" data-hwt="gbx-mark-score">Save</button>
      </div>
      <label class="hwgb-pop-note small">Private note
        <input type="text" maxlength="500" value="${escHtml(cell?.markNote || '')}" placeholder="Only you see this" data-gb-note>
      </label>
      ${has ? '<button type="button" class="danger" data-hwt="gbx-mark" data-mark="clear">Clear mark</button>' : ''}`;
  }

  function openMenu(td, ctx) {
    closeMenu();
    if (!td) return;
    const api = window.HW_TEACHER_API;
    if (!api || api.isDemoMode?.()) {
      ctx.showToast(DEMO_NOTE);
      return;
    }
    const gb = ctx.S_STATE.gradebook;
    const st = (gb?.students || []).find(s => s.id === td.dataset.gbStu);
    const asgn = (gb?.assignments || []).find(a => a.id === td.dataset.gbAsgn);
    const host = td.closest('.hwgb-wrap')?.parentElement;
    if (!st || !asgn || !host) return;

    pop = document.createElement('div');
    pop.className = 'hwt-more-menu hwgb-pop';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', `Mark ${st.displayName}: ${asgn.title}`);
    pop.dataset.stu = st.id;
    pop.dataset.asgn = asgn.id;
    pop.innerHTML = menuHTML(st, asgn, st.cells?.[asgn.id], ctx.escHtml);
    host.appendChild(pop);
    popFrom = td.querySelector('button');
    place(pop, td.getBoundingClientRect());

    pop.addEventListener('keydown', onMenuKey);
    // Opening a take or worksheet from the menu is handled by hw-teacher.js; the menu just gets out of the way.
    pop.addEventListener('click', e => {
      if (e.target.closest('[data-hwt="open-sub"], [data-hwt="ws-student"]')) setTimeout(closeMenu, 0);
    });
    document.addEventListener('pointerdown', onOutside, true);
    document.addEventListener('scroll', closeMenu, true);
    window.addEventListener('resize', closeMenu);
    (pop.querySelector('[aria-pressed="true"]') || pop.querySelector('button'))?.focus({ preventScroll: true });
  }

  // Below the cell, or above it near the bottom of the window; a bottom sheet on a phone-size screen.
  function place(el, r) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (vw < 640) { el.classList.add('sheet'); return; }
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    let top = r.bottom + 4;
    if (top + h > vh - 8) top = Math.max(8, r.top - h - 4);
    el.style.left = `${Math.min(Math.max(8, r.left), vw - w - 8)}px`;
    el.style.top = `${top}px`;
  }

  function closeMenu(e) {
    if (e?.type === 'scroll' && pop?.contains(e.target)) return;
    document.removeEventListener('pointerdown', onOutside, true);
    document.removeEventListener('scroll', closeMenu, true);
    window.removeEventListener('resize', closeMenu);
    pop?.remove();
    pop = null;
  }

  function onOutside(e) {
    if (pop && !pop.contains(e.target)) closeMenu();
  }

  function onMenuKey(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      const back = popFrom;
      closeMenu();
      if (back?.isConnected) back.focus();
      return;
    }
    if (e.key === 'Enter' && e.target.matches('[data-gb-score]')) {
      e.preventDefault();
      pop?.querySelector('[data-hwt="gbx-mark-score"]')?.click();
    }
  }

  async function saveMark(ctx, mark, scorePct) {
    const api = window.HW_TEACHER_API;
    if (!pop || !api) return;
    const classId = ctx.S_STATE.selectedClassId;
    const body = {
      studentId: pop.dataset.stu,
      itemId: pop.dataset.asgn,
      mark: mark === 'clear' ? null : mark,
      note: pop.querySelector('[data-gb-note]')?.value.trim() || '',
    };
    if (mark === 'score') body.scorePct = scorePct;
    const controls = [...pop.querySelectorAll('button, input')];
    controls.forEach(c => { c.disabled = true; });
    const res = await api.liveFetch(`/api/classes/${encodeURIComponent(classId)}/marks`, { method: 'PUT', json: body });
    if (!res?.ok) {
      controls.forEach(c => { c.disabled = false; });
      // An older homework server answers a plain "not found" for the marks address.
      ctx.showToast(res?.code === 'NOT_FOUND' ? 'The homework server needs an update before marks can be saved.' : (res?.error || 'Could not save the mark.'));
      return;
    }
    closeMenu();
    await reloadGrid(ctx, classId, DONE[mark]);
  }

  // After marks change: reload so averages, counts and the Needs-you line all agree; keep the grid scrolled where it was.
  async function reloadGrid(ctx, classId, done) {
    const api = window.HW_TEACHER_API;
    const wrap = document.getElementById('hwt-gb-table-wrap');
    const keep = wrap ? [wrap.scrollLeft, wrap.scrollTop] : null;
    const gb = await api.getGradebook(classId);
    if (gb?.ok && ctx.S_STATE.selectedClassId === classId) ctx.S_STATE.gradebook = gb;
    ctx.renderMain();
    const again = document.getElementById('hwt-gb-table-wrap');
    if (again && keep) [again.scrollLeft, again.scrollTop] = keep;
    if (done) ctx.showToast(done);
  }

  // Right-click any cell (turned in or not) for the same menu; a plain click on a turned-in cell still opens the take.
  document.addEventListener('contextmenu', e => {
    const td = e.target.closest?.('.hwgb-tbl td[data-gb-stu]');
    if (!td || !lastCtx) return;
    e.preventDefault();
    openMenu(td, lastCtx);
  });

  async function act(name, btn, ctx) {
    const { S_STATE } = ctx;
    switch (name) {
      case 'gbx-mark-menu': {
        openMenu(btn.closest('td'), ctx);
        return;
      }
      case 'gbx-bulk': {
        if (window.HW_TEACHER_API?.isDemoMode?.()) { ctx.showToast(DEMO_NOTE); return; }
        window.HWT_GB_BULK.open(ctx, reloadGrid);
        return;
      }
      case 'gbx-inclass': {
        if (window.HW_TEACHER_API?.isDemoMode?.()) { ctx.showToast('In-class grades are saved on the homework server, so they aren\'t in Local Preview.'); return; }
        if (!S_STATE.capabilities?.inClass) { ctx.showToast('The homework server needs an update before you can add in-class grades.'); return; }
        window.HWT_GB_INCLASS.open(ctx, reloadGrid, btn.dataset.id || null);
        return;
      }
      case 'gbx-mark': {
        await saveMark(ctx, btn.dataset.mark);
        return;
      }
      case 'gbx-mark-score': {
        const input = pop?.querySelector('[data-gb-score]');
        const raw = (input?.value || '').trim();
        if (!/^\d{1,3}$/.test(raw) || Number(raw) > 100) {
          ctx.showToast('Type a whole number from 0 to 100.');
          input?.focus();
          return;
        }
        await saveMark(ctx, 'score', Number(raw));
        return;
      }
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

  window.HWT_GB = { pageHTML, tableHTML, act, copyText, isPastDueMissing, describeCell };
})();
