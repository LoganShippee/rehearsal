'use strict';
/* Rehearsal Online Homework — Student Usage & Activity Stats View (.hwa-*)
   Pure IIFE exposing window.HW_ACTIVITY = { renderHTML, bindEvents, exportCSV, TOOL_META }.
   Depends on .hwa-* styles in web/hw-activity.css and uses esc() when available. */

(function () {
  const TOOL_ORDER = [
    'band_scales',
    'vocab_games',
    'sight_reading',
    'rhythm_rush',
    'solfege_rocket',
    'practice_track',
    'assignment',
    'worksheet',
  ];

  const TOOL_META = {
    band_scales:    { label: 'Scales',         color: '#3b6cf6', ico: 'music' },
    vocab_games:    { label: 'Vocab games',          color: '#7c3aed', ico: 'book' },
    sight_reading:  { label: 'Sight reading',        color: '#0891b2', ico: 'eye' },
    rhythm_rush:    { label: 'Rhythm Rush',          color: '#d97706', ico: 'zap' },
    solfege_rocket: { label: 'Solfege Rocket',       color: '#db2777', ico: 'mic' },
    practice_track: { label: 'Practice tracks',      color: '#059669', ico: 'play' },
    assignment:     { label: 'Homework assignments', color: '#2563eb', ico: 'check' },
    worksheet:      { label: 'Theory worksheets',    color: '#4f46e5', ico: 'file' },
  };

  let latestState = null;

  function escHtml(s) {
    if (typeof esc === 'function') return esc(s);
    return String(s ?? '').replace(/[&<>"']/g, c => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  function toolLabel(toolId) {
    return TOOL_META[toolId]?.label || String(toolId || 'Activity');
  }

  function toolColor(toolId) {
    return TOOL_META[toolId]?.color || '#3b6cf6';
  }

  function fmtDuration(sec) {
    const s = Math.max(0, Math.round(Number(sec || 0)));
    if (s === 0) return '0m';
    if (s < 60) return '< 1m';
    const mins = Math.round(s / 60);
    if (mins < 60) return `${mins}m`;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }

  function fmtMinutesDecimal(sec) {
    const s = Math.max(0, Number(sec || 0));
    return (s / 60).toFixed(1);
  }

  function fmtRelativeTime(ms, nowMs) {
    if (!ms) return 'Not yet';
    const now = nowMs || Date.now();
    const diff = Math.max(0, now - Number(ms));
    const min = Math.floor(diff / 60000);
    if (min < 1) return 'Just now';
    if (min < 60) return `${min}m ago`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr}h ago`;
    const days = Math.floor(hr / 24);
    if (days === 1) return 'Yesterday';
    if (days < 14) return `${days}d ago`;
    try {
      return new Date(Number(ms)).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    } catch {
      return `${days}d ago`;
    }
  }

  function fmtWindowLabel(days) {
    const d = Number(days || 7);
    if (d <= 1) return 'Today (last 24 hours)';
    return `Last ${d} days`;
  }

  function csvCell(val) {
    let s = val == null ? '' : String(val);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  }

  function safeSlug(raw, fallback) {
    const slug = String(raw || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
    return slug || fallback || 'activity';
  }

  function downloadCsvText(csv, filename) {
    try {
      if (typeof native === 'function' && native('saveText', { name: filename, text: csv })) {
        return true;
      }
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        try { document.body.removeChild(a); } catch { }
        try { URL.revokeObjectURL(url); } catch { }
      }, 1000);
      return true;
    } catch {
      return false;
    }
  }

  function getFilteredStudents(state) {
    const students = Array.isArray(state?.data?.byStudent) ? state.data.byStudent : [];
    const filter = state?.filter === 'inactive' ? 'inactive' : 'all';
    const q = String(state?.search || '').trim().toLowerCase();
    return students.filter(st => {
      if (filter === 'inactive' && Number(st.totalOpens || 0) > 0) return false;
      if (q && !String(st.name || '').toLowerCase().includes(q)) return false;
      return true;
    });
  }

  function buildTableInnerHTML(state) {
    const data = state?.data;
    if (!data) return '';
    const allStudents = Array.isArray(data.byStudent) ? data.byStudent : [];
    if (!allStudents.length) {
      return '<div class="hwa-empty">No students on this class roster yet.</div>';
    }
    const filtered = getFilteredStudents(state);
    if (!filtered.length) {
      return `<div class="hwa-empty">${
        state?.filter === 'inactive' && !String(state?.search || '').trim()
          ? 'Every student in this class has opened at least one activity in this timeframe.'
          : 'No matching students found.'
      }</div>`;
    }

    const now = data.generatedAt || Date.now();
    return `
      <table class="hwa-table">
        <thead>
          <tr>
            <th>Student</th>
            <th>Last active</th>
            <th class="num">Active time</th>
            <th class="num">Opens</th>
            <th>Tools accessed</th>
          </tr>
        </thead>
        <tbody>
          ${filtered.map(st => {
            const opens = Number(st.totalOpens || 0);
            const inactive = opens === 0;
            const tools = Array.isArray(st.tools) ? st.tools : [];
            return `
              <tr class="${inactive ? 'hwa-stu-row-inactive' : ''}">
                <td>
                  <div class="hwa-stu-cell">
                    ${st.activeNow ? '<span class="hwa-live-dot" title="Active right now"></span>' : ''}
                    <span>${escHtml(st.name || 'Student')}</span>
                  </div>
                </td>
                <td class="hwa-last-active">${escHtml(fmtRelativeTime(st.lastSeenAt, now))}</td>
                <td class="num">${escHtml(fmtDuration(st.totalDurationSec))}</td>
                <td class="num">${opens}</td>
                <td>
                  ${tools.length ? `
                    <div class="hwa-tool-chips">
                      ${tools.map(t => {
                        const tName = toolLabel(t.tool);
                        const mins = fmtDuration(t.durationSec);
                        const detail = t.lastDetail ? String(t.lastDetail).trim() : '';
                        return `
                          <span class="hwa-tool-chip" title="${escHtml(tName + (detail ? ': ' + detail : ''))}">
                            <span class="hwa-bar-dot" style="background:${toolColor(t.tool)}"></span>
                            <span class="hwa-tool-chip-name">${escHtml(tName)}</span>
                            <span class="hwa-tool-chip-meta">${escHtml(mins)}</span>
                            ${detail ? `<span class="hwa-tool-chip-detail">· ${escHtml(detail)}</span>` : ''}
                          </span>
                        `;
                      }).join('')}
                    </div>
                  ` : '<span class="small muted">No activity in timeframe</span>'}
                </td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    `;
  }

  function renderHTML(state) {
    latestState = state || {};
    const cls = state?.cls || null;
    const classes = Array.isArray(state?.classes) ? state.classes : [];
    const selectedClassId = state?.selectedClassId || cls?.id || '';
    const days = Number(state?.days || 7);
    const filter = state?.filter === 'inactive' ? 'inactive' : 'all';
    const search = String(state?.search || '');
    const loading = !!state?.loading;
    const error = String(state?.error || '');
    const data = state?.data || null;

    if (!cls) {
      return '<div class="card"><div class="empty">Select or create a class to view student activity.</div></div>';
    }

    const timeframes = [
      { days: 1, label: 'Today' },
      { days: 7, label: '7 days' },
      { days: 30, label: '30 days' },
    ];

    const topBar = `
      <div class="hwa-toolbar">
        <div class="hwa-toolbar-group">
          ${classes.length ? `
            <select data-hwt-change="select-class-dropdown" title="Class">
              ${classes.map(c => `<option value="${escHtml(c.id)}" ${c.id === selectedClassId ? 'selected' : ''}>${escHtml(c.name)}</option>`).join('')}
            </select>
          ` : ''}
          <div class="hwa-seg" role="group" aria-label="Timeframe">
            ${timeframes.map(tf => `
              <button type="button" class="hwa-seg-btn ${days === tf.days ? 'on' : ''}" data-hwa="timeframe" data-days="${tf.days}">${escHtml(tf.label)}</button>
            `).join('')}
          </div>
        </div>
        <div class="hwa-toolbar-group">
          <button type="button" class="btn small" data-hwa="refresh" ${loading ? 'disabled' : ''}>${loading ? 'Refreshing…' : 'Refresh'}</button>
          <button type="button" class="btn small primary" data-hwa="export-csv" ${data && !loading ? '' : 'disabled'}>Download CSV</button>
        </div>
      </div>
    `;

    if (error && !data) {
      return `
        <div class="hwa-wrap">
          ${topBar}
          <div class="hwa-error" role="alert">
            <span>${escHtml(error)}</span>
            <button type="button" class="btn small" data-hwa="refresh">Try again</button>
          </div>
        </div>
      `;
    }

    if (!data) {
      return `
        <div class="hwa-wrap">
          ${topBar}
          <div class="card"><div class="empty">${loading ? 'Loading student activity…' : 'Click Refresh to load student activity.'}</div></div>
        </div>
      `;
    }

    const summary = data.summary || {};
    const rosterCount = Number(summary.rosterCount || 0);
    const activeCount = Number(summary.activeStudentCount || 0);
    const inactiveCount = Number(summary.inactiveStudentCount ?? Math.max(0, rosterCount - activeCount));
    const totalOpens = Number(summary.totalOpens || 0);
    const totalDurationSec = Number(summary.totalDurationSec || 0);
    const guestOpens = Number(summary.guestOpens || 0);
    const guestDurationSec = Number(summary.guestDurationSec || 0);
    const topTool = summary.topTool || null;

    const activeNow = Array.isArray(data.activeNow) ? data.activeNow : [];
    const now = data.generatedAt || Date.now();

    const byToolMap = new Map();
    for (const row of (Array.isArray(data.byTool) ? data.byTool : [])) {
      if (row && row.tool) byToolMap.set(row.tool, row);
    }
    const toolRows = TOOL_ORDER.map(id => {
      const hit = byToolMap.get(id);
      return {
        tool: id,
        opens: Number(hit?.opens || 0),
        durationSec: Number(hit?.durationSec || 0),
        uniqueStudents: Number(hit?.uniqueStudents || 0),
        guestOpens: Number(hit?.guestOpens || 0),
      };
    }).sort((a, b) => (b.opens - a.opens) || (b.durationSec - a.durationSec));
    const maxOpens = Math.max(1, ...toolRows.map(r => r.opens));

    const topToolRow = topTool ? toolRows.find(r => r.tool === topTool) : null;
    const totalStudents = Array.isArray(data.byStudent) ? data.byStudent.length : rosterCount;

    return `
      <div class="hwa-wrap">
        ${topBar}

        ${error ? `
          <div class="hwa-error" role="alert">
            <span>${escHtml(error)}</span>
            <button type="button" class="btn small" data-hwa="refresh">Retry</button>
          </div>
        ` : ''}

        <div class="hwa-kpis">
          <div class="hwa-kpi">
            <div class="hwa-kpi-lbl">Active students</div>
            <div class="hwa-kpi-val">${activeCount} of ${rosterCount}</div>
            <div class="hwa-kpi-sub">${rosterCount === 0
              ? 'No students on roster yet'
              : (inactiveCount === 0 ? 'Everyone active in this window' : `${inactiveCount} not active yet`)}</div>
          </div>

          <div class="hwa-kpi">
            <div class="hwa-kpi-lbl">Practice &amp; HW time</div>
            <div class="hwa-kpi-val">${escHtml(fmtDuration(totalDurationSec))}</div>
            <div class="hwa-kpi-sub">${escHtml(fmtWindowLabel(data.windowDays || days))}</div>
          </div>

          <div class="hwa-kpi">
            <div class="hwa-kpi-lbl">Total opens</div>
            <div class="hwa-kpi-val">${totalOpens}</div>
            ${guestOpens > 0
              ? `<div class="hwa-kpi-guest">Includes ${guestOpens} Class Code guest open${guestOpens === 1 ? '' : 's'}${guestDurationSec >= 60 ? ` (${escHtml(fmtDuration(guestDurationSec))})` : ''}</div>`
              : `<div class="hwa-kpi-sub">Across practice &amp; assignments</div>`}
          </div>

          <div class="hwa-kpi">
            <div class="hwa-kpi-lbl">Most used tool</div>
            <div class="hwa-kpi-val">${topTool ? escHtml(toolLabel(topTool)) : '—'}</div>
            <div class="hwa-kpi-sub">${topToolRow && topToolRow.opens > 0
              ? `${topToolRow.opens} open${topToolRow.opens === 1 ? '' : 's'} · ${escHtml(fmtDuration(topToolRow.durationSec))}`
              : 'No opens recorded yet'}</div>
          </div>
        </div>

        ${activeNow.length > 0 ? `
          <section class="hwa-card">
            <div class="hwa-card-head">
              <h3 class="hwa-card-title">
                <span class="hwa-live-dot" aria-hidden="true"></span>
                <span>Active right now</span>
                <span class="hwt-pill ok">${activeNow.length}</span>
              </h3>
              <span class="small muted">Updated within the last 5 minutes</span>
            </div>
            <div class="hwa-active-list">
              ${activeNow.map(item => `
                <div class="hwa-active-chip">
                  <span class="hwa-live-dot" aria-hidden="true"></span>
                  <span class="hwa-active-name">${escHtml(item.name || 'Student')}</span>
                  <span>· ${escHtml(toolLabel(item.tool))}</span>
                  ${item.detail ? `<span class="hwa-active-detail">(${escHtml(item.detail)})</span>` : ''}
                  <span class="hwa-active-time">${escHtml(fmtRelativeTime(item.lastSeenAt, now))}</span>
                </div>
              `).join('')}
            </div>
          </section>
        ` : ''}

        <section class="hwa-card">
          <div class="hwa-card-head">
            <h3 class="hwa-card-title">What students are accessing</h3>
            <span class="small muted">${escHtml(fmtWindowLabel(data.windowDays || days))}</span>
          </div>
          <div class="hwa-bars">
            ${toolRows.map(row => {
              const pct = row.opens > 0 ? Math.max(4, Math.round((row.opens / maxOpens) * 100)) : 0;
              const stuLabel = `${row.uniqueStudents} student${row.uniqueStudents === 1 ? '' : 's'}`;
              return `
                <div class="hwa-bar-row ${row.opens === 0 ? 'is-empty' : ''}">
                  <div class="hwa-bar-lbl">
                    <span class="hwa-bar-dot" style="background:${toolColor(row.tool)}"></span>
                    <span>${escHtml(toolLabel(row.tool))}</span>
                  </div>
                  <div class="hwa-bar-track" aria-hidden="true">
                    <div class="hwa-bar-fill" style="width:${pct}%;background:${toolColor(row.tool)}"></div>
                  </div>
                  <div class="hwa-bar-stats">
                    <span><strong>${row.opens}</strong> open${row.opens === 1 ? '' : 's'}</span>
                    <span>· ${escHtml(fmtDuration(row.durationSec))}</span>
                    <span>· ${escHtml(stuLabel)}${row.guestOpens > 0 ? ` (+${row.guestOpens} guest)` : ''}</span>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </section>

        <section class="hwa-card">
          <div class="hwa-table-controls">
            <div class="hwa-toolbar-group">
              <h3 class="hwa-card-title" style="margin-right:4px">Student activity</h3>
              <div class="hwa-seg" role="group" aria-label="Filter students">
                <button type="button" class="hwa-seg-btn ${filter === 'all' ? 'on' : ''}" data-hwa="filter" data-filter="all">All students (${totalStudents})</button>
                <button type="button" class="hwa-seg-btn ${filter === 'inactive' ? 'on' : ''}" data-hwa="filter" data-filter="inactive">Not active yet (${inactiveCount})</button>
              </div>
            </div>
            <input type="search" placeholder="Search by student name…" value="${escHtml(search)}" data-hwa-input="search" style="min-width:200px">
          </div>

          <div id="hwa-table-wrap" class="hwa-table-wrap">
            ${buildTableInnerHTML(state)}
          </div>
        </section>
      </div>
    `;
  }

  function bindEvents(container, callbacks = {}) {
    if (!container || container.__hwaBound) return;
    container.__hwaBound = true;

    container.addEventListener('click', e => {
      const btn = e.target.closest('[data-hwa]');
      if (!btn) return;
      const act = btn.dataset.hwa;
      if (act === 'timeframe') {
        const days = Number(btn.dataset.days || 7);
        callbacks.onTimeframe?.(days);
      } else if (act === 'refresh') {
        callbacks.onRefresh?.();
      } else if (act === 'export-csv') {
        callbacks.onExportCsv?.();
      } else if (act === 'filter') {
        const nextFilter = btn.dataset.filter === 'inactive' ? 'inactive' : 'all';
        callbacks.onFilter?.(nextFilter);
      }
    });

    container.addEventListener('input', e => {
      const inp = e.target.closest('[data-hwa-input]');
      if (!inp) return;
      if (inp.dataset.hwaInput === 'search') {
        const val = inp.value || '';
        if (latestState) {
          latestState.search = val;
          const wrap = container.querySelector('#hwa-table-wrap');
          if (wrap) wrap.innerHTML = buildTableInnerHTML(latestState);
        }
        callbacks.onSearch?.(val);
      }
    });
  }

  function exportCSV(data, className = 'Class') {
    if (!data || !Array.isArray(data.byStudent)) {
      return { ok: false, error: 'Load activity before downloading CSV.' };
    }
    const windowDays = Number(data.windowDays || 7);
    const windowLabel = fmtWindowLabel(windowDays);
    const lines = [
      ['Class', 'Timeframe', 'Student', 'Active Right Now', 'Last Active', 'Active Time (min)', 'Opens', 'Tools Accessed']
        .map(csvCell).join(','),
    ];

    for (const st of data.byStudent) {
      const toolsStr = (Array.isArray(st.tools) ? st.tools : []).map(t => {
        const name = toolLabel(t.tool);
        const mins = `${fmtMinutesDecimal(t.durationSec)}m`;
        const det = t.lastDetail ? `: ${t.lastDetail}` : '';
        return `${name} (${t.opens || 0} opens, ${mins}${det})`;
      }).join('; ');

      let lastActiveStr = 'Never in timeframe';
      if (st.lastSeenAt) {
        try { lastActiveStr = new Date(Number(st.lastSeenAt)).toISOString(); } catch { lastActiveStr = String(st.lastSeenAt); }
      }

      lines.push([
        className || 'Class',
        windowLabel,
        st.name || 'Student',
        st.activeNow ? 'Yes' : 'No',
        lastActiveStr,
        fmtMinutesDecimal(st.totalDurationSec),
        Number(st.totalOpens || 0),
        toolsStr || 'None',
      ].map(csvCell).join(','));
    }

    const summary = data.summary || {};
    if (Number(summary.guestOpens || 0) > 0) {
      lines.push([
        className || 'Class',
        windowLabel,
        'Class Code Guests (Practice Only)',
        '—',
        '—',
        fmtMinutesDecimal(summary.guestDurationSec),
        Number(summary.guestOpens || 0),
        'Class Code practice sessions',
      ].map(csvCell).join(','));
    }

    const filename = `activity-${safeSlug(className, 'class')}-${windowDays}d.csv`;
    const ok = downloadCsvText(lines.join('\r\n'), filename);
    return ok ? { ok: true, filename } : { ok: false, error: 'Could not start CSV download.' };
  }

  window.HW_ACTIVITY = {
    renderHTML,
    bindEvents,
    exportCSV,
    TOOL_META,
  };
})();
