// Settings screen (Slide 6): 6 short sections in a searchable sidebar, one line per setting,
// "This computer" tags on device-only settings, and one unified Account & sync card.
// Every existing data-bind / data-action / mount id (#hw-settings-card, #hws-card, #upd-card, #backup-list) is preserved.
window.SETTINGS_UI = (() => {
  const SEC_KEY = 'rehearsal-settings-sec';
  const SECTIONS = [
    ['screen', 'Classroom screen'],
    ['sound', 'Sound'],
    ['reading', 'Music reading'],
    ['account', 'Account & sync'],
    ['backups', 'Backups'],
    ['files', 'Files'],
    ['advanced', 'Help & advanced'],
  ];
  let sec = (() => {
    try { const v = localStorage.getItem(SEC_KEY); return SECTIONS.some(([k]) => k === v) ? v : 'screen'; } catch { return 'screen'; }
  })();
  let query = '';
  let eventsBound = false;

  const escSafe = s => (typeof esc === 'function' ? esc(s) : String(s ?? ''));
  const localTag = () => '<span class="st-local">This computer</span>';

  function row(title, desc, ctl, opts = {}) {
    const col = opts.col ? ' st-row-col' : '';
    const kw = escSafe(`${title} ${desc} ${opts.kw || ''}`.toLowerCase());
    return `<div class="st-row${col}" data-st-row data-st-kw="${kw}">
      <div class="st-row-info"><b>${title}</b>${desc ? `<div class="st-row-desc">${desc}</div>` : ''}</div>
      <div class="st-row-ctl">${opts.local ? localTag() : ''}${ctl}</div>
    </div>`;
  }

  function blockRow(html, kw) {
    if (!html) return '';
    return `<div class="st-row st-row-col st-embed" data-st-row data-st-kw="${escSafe(kw.toLowerCase())}">${html}</div>`;
  }

  function tidyBookmarks(html) {
    if (!html || (typeof IS_NATIVE !== 'undefined' && IS_NATIVE)) return html;
    return html.replace(
      /Sign in to Google once in any web window \(or the Drive window\) and every window stays signed in\./,
      'Add quick links you open often during class.'
    );
  }

  function footerText() {
    const ver = (typeof WEB_VERSION !== 'undefined' && WEB_VERSION) || (typeof UPD !== 'undefined' && UPD.current) || '';
    const st = typeof UPD !== 'undefined' ? UPD.state : 'idle';
    const label = st === 'web-ready' || st === 'app' ? 'Update ready'
      : st === 'checking' ? 'Checking…'
      : st === 'downloading' ? 'Downloading…'
      : st === 'installing' ? 'Installing…'
      : st === 'error' ? 'Update check failed'
      : 'Up to date';
    return ver ? `Version ${ver} · ${label}` : label;
  }

  function syncBannerHTML() {
    const st = window.HWSYNC?.state;
    const isNative = typeof IS_NATIVE !== 'undefined' && IS_NATIVE;
    const hwTok = !!window.HW_TEACHER_API?.getToken?.();
    let line = isNative
      ? 'Sign in once for Online Homework and optional cloud backup of your classes and schedules.'
      : 'Your classes, schedules and settings sync to your signed-in account. Library files stay on this computer.';
    if (st === 'ready') line = 'Classes, schedules and settings are backed up to your account.';
    else if (hwTok && isNative) line = 'Signed in to Online Homework. Turn on optional backup below to sync classes across computers.';
    return `<div class="st-acct-head">
      <span class="st-acct-ic">${typeof IC === 'function' ? IC('ico:users') : '●'}</span>
      <div class="st-row-info"><b>Rehearsal account</b><div class="st-row-desc">${escSafe(line)}</div></div>
    </div>`;
  }

  function render(c) {
    bindEvents();
    const isNative = typeof IS_NATIVE !== 'undefined' && IS_NATIVE;
    const hasServer = typeof HAS_SERVER !== 'undefined' && HAS_SERVER;
    const dev = typeof DEVICE !== 'undefined' ? DEVICE : 'computer';
    const s = typeof S !== 'undefined' ? S : { settings: {} };
    const st = s.settings || {};

    const screenRows = [
      row('Before-school message', 'Shown on the Present screen before your first class starts.',
        `<textarea rows="2" class="st-input-wide" data-bind="settings.welcome" placeholder="Good morning!">${escSafe(st.welcome || '')}</textarea>`,
        { col: true, kw: 'welcome before school message present' }),
      row('After-school message', 'Shown after your last class ends.',
        `<input class="st-input-wide" data-bind="settings.afterSchool" value="${escSafe(st.afterSchool || '')}" placeholder="Have a great day!">`,
        { col: true, kw: 'after school message present' }),
      row('24-hour clock', 'Show 14:30 instead of 2:30 PM on the Present screen.',
        `<label class="chk"><input type="checkbox" data-bind="settings.use24h" ${st.use24h ? 'checked' : ''}> On</label>`,
        { kw: 'clock 24 hour time' }),
      row('Show seconds', 'Show seconds on the main Present screen clock.',
        `<label class="chk"><input type="checkbox" data-bind="settings.showSeconds" ${st.showSeconds ? 'checked' : ''}> On</label>`,
        { kw: 'clock seconds time' }),
      row('Toolbar layout', 'Change size, labels, and buttons from ⋯ → Customize toolbar on the Present screen.',
        `<button type="button" class="btn small" data-action="present">Go to Present screen</button>`,
        { kw: 'toolbar customize buttons labels size' }),
      blockRow(tidyBookmarks(c.bookmarks), 'bookmarks chrome links web window'),
      isNative ? blockRow(c.drive, 'google drive sign in window') : '',
    ].join('');

    const mv = typeof musicVol === 'function' ? musicVol() : 1;
    const mtv = typeof metVol === 'function' ? metVol() : 1;
    const av = typeof avDelayMs === 'function' ? avDelayMs() : 0;
    const soundRows = [
      row('Music volume', 'Piano, drone and practice tracks.',
        `<input type="range" min="0.5" max="3" step="0.1" value="${mv}" data-action-input="music-vol"><b class="st-val">${Math.round(mv * 100)}%</b><button type="button" class="btn small" data-action="vol-test">Test</button><button type="button" class="btn small" data-action="audio-reset" title="Restart the sound engine without reopening Rehearsal">Reset sound</button>`,
        { local: true, kw: 'music volume audio sound piano drone reset' }),
      row('Metronome volume', 'Click loudness, separate from music.',
        `<input type="range" min="0" max="2" step="0.05" value="${mtv}" data-metvol><b class="mv-v st-val">${Math.round(mtv * 100)}%</b>`,
        { local: true, kw: 'metronome volume click loudness' }),
      row('Playhead timing', 'If the moving line runs ahead of the sound, tap along to fix it.',
        `<input type="range" min="-200" max="600" step="10" value="${av}" data-action-input="av-delay"><b class="av-val st-val">${av} ms</b><button type="button" class="btn small" data-action="av-cal">Tap to fix</button>`,
        { local: true, kw: 'playhead delay sync timing calibrate bluetooth' }),
    ].join('');

    const rSys = st.rhythmSystem || 'numbers';
    const rOpts = (typeof RHYTHM_SYSTEMS !== 'undefined' ? RHYTHM_SYSTEMS : [['numbers', 'Numbers (1 e & a)']])
      .map(([v, l]) => `<option value="${escSafe(v)}" ${rSys === v ? 'selected' : ''}>${escSafe(l)}</option>`).join('');
    const readingRows = [
      row('Rhythm counts', 'Used in Sight Reading, Score Practice, and Warm-up notation.',
        `<select data-action-change="rhythm-sys">${rOpts}</select>`,
        { kw: 'rhythm counts system kodaly takadimi gordon numbers' }),
      row('Sight-reading grading', 'How close rhythm and pitch need to be when grading.',
        typeof grStrictnessSlider === 'function' ? grStrictnessSlider(80) : '',
        { col: true, kw: 'grading strictness rhythm pitch sight reading' }),
      typeof grLiveToggle === 'function' ? row('Progress while grading', 'Finished measures turn gray, and singers see a sound wave and a pitch line. The grade still comes at the end.',
        `<label class="chk"><input type="checkbox" data-action-change="grlive-toggle" ${grLiveOn() ? 'checked' : ''}> Show progress</label>`,
        { local: true, kw: 'live progress grading sound wave pitch line gray measures sight reading' }) : '',
      hasServer ? row('Save troubleshooting takes', 'Keep the last 20 takes on this Mac for troubleshooting the grader.',
        `<label class="chk"><input type="checkbox" data-action-change="grlog-toggle" ${st.saveGradeRecordings ? 'checked' : ''}> Save takes</label>`,
        { local: true, kw: 'save takes recordings troubleshooting grader' }) : '',
    ].join('');

    const cloudBlock = isNative ? c.cloud : (c.webCloud || '');
    const accountRows = [
      `<div class="st-row st-row-col" data-st-row data-st-kw="account homework sign in sync backup">${syncBannerHTML()}</div>`,
      blockRow(c.homework, 'online homework trial plan sign in teacher'),
      cloudBlock ? blockRow(cloudBlock, 'cloud sync backup account restore sign in') : '',
    ].join('');

    const backupsRows = [
      row('Export &amp; import backup', `Save a copy of your classes, schedules and settings, or move them to another computer. Library files stay on this ${escSafe(dev)}.`,
        `<button type="button" class="btn small" data-action="export">Export backup…</button><button type="button" class="btn small" data-action="import">Import backup…</button>`,
        { kw: 'export import backup json file move computer' }),
      hasServer ? row('Automatic backups', 'Dated copies kept on this computer (newest 30). Restoring saves what you have now first.',
        `<button type="button" class="btn small" data-action="backup-now">Back up now</button><div id="backup-list" class="backup-list st-full"><div class="small muted">Loading…</div></div>`,
        { col: true, local: true, kw: 'automatic backups restore dated copy' }) : '',
    ].join('');

    const filesRows = row('Your files', 'Every file in your library: PDFs, scores and recordings. Export saves one file. Edited scores export as the version you fixed in Scan & Fix.',
      `<div class="backup-list st-full" id="files-export-list">${typeof filesExportHTML === 'function' ? filesExportHTML() : ''}</div>`,
      { col: true, kw: 'files library export save pdf mxl score recording copy' });

    const advancedRows = [
      blockRow(c.updates, 'updates version check reload restart install'),
      row('Help &amp; Tutorials', 'Guided walkthroughs, What’s New, and bug reports.',
        `<button type="button" class="btn small" data-action="tab" data-tab="tutorials">Open Help &amp; Tutorials</button>`,
        { kw: 'help tutorials tour bug report whats new' }),
      c.coffee ? blockRow(c.coffee, 'support buy me a coffee') : '',
      c.danger ? `<div class="st-row st-row-col" data-st-row data-st-kw="danger zone reset template erase">${c.danger}</div>` : '',
    ].join('');

    const bodies = {
      screen: screenRows,
      sound: soundRows,
      reading: readingRows,
      account: accountRows,
      backups: backupsRows,
      files: filesRows,
      advanced: advancedRows,
    };

    const html = `<div class="st-shell" id="st-shell">
      <aside class="card st-nav" aria-label="Settings sections">
        <input type="search" class="st-search" data-st-search placeholder="Search settings" value="${escSafe(query)}" aria-label="Search settings">
        <div class="st-nav-list">
          ${SECTIONS.map(([k, label]) => `<button type="button" class="st-nav-btn${!query && sec === k ? ' on' : ''}" data-st-go="${k}">${label}</button>`).join('')}
        </div>
        <button type="button" class="st-nav-foot" data-st-go="advanced" title="Updates and version">${escSafe(footerText())}</button>
      </aside>
      <div class="st-body">
        ${SECTIONS.map(([k, label]) => `<section class="st-sec" data-st-sec="${k}"${!query && sec !== k ? ' hidden' : ''}><h2>${label}</h2><div class="card st-card">${bodies[k]}</div></section>`).join('')}
        <div class="card st-empty" hidden><p class="desc" style="margin:0 0 10px">No settings match “<span data-st-q></span>”.</p><button type="button" class="btn small" data-st-clear>Clear search</button></div>
      </div>
    </div>`;

    setTimeout(() => applyView(document.getElementById('st-shell')), 0);
    return html;
  }

  function applyView(root) {
    if (!root) return;
    const q = query.trim().toLowerCase();
    let totalHits = 0;
    root.querySelectorAll('[data-st-go]').forEach(btn => {
      if (btn.classList.contains('st-nav-btn')) btn.classList.toggle('on', !q && btn.dataset.stGo === sec);
    });
    root.querySelectorAll('[data-st-sec]').forEach(section => {
      const rows = [...section.querySelectorAll('[data-st-row]')];
      if (!q) {
        section.hidden = section.dataset.stSec !== sec;
        rows.forEach(r => { r.hidden = false; });
        return;
      }
      let hits = 0;
      rows.forEach(r => {
        const match = (r.dataset.stKw || '').includes(q) || (r.textContent || '').toLowerCase().includes(q);
        r.hidden = !match;
        if (match) hits++;
      });
      section.hidden = hits === 0;
      totalHits += hits;
    });
    const empty = root.querySelector('.st-empty');
    if (empty) {
      empty.hidden = !q || totalHits > 0;
      const qEl = empty.querySelector('[data-st-q]');
      if (qEl) qEl.textContent = query.trim();
    }
  }

  function refreshFooter() {
    const el = document.querySelector('.st-nav-foot');
    if (el) el.textContent = footerText();
  }

  function bindEvents() {
    if (eventsBound) return;
    eventsBound = true;
    document.addEventListener('click', e => {
      const goBtn = e.target.closest('[data-st-go]');
      if (goBtn) {
        sec = goBtn.dataset.stGo || 'screen';
        try { localStorage.setItem(SEC_KEY, sec); } catch { }
        query = '';
        const root = document.getElementById('st-shell');
        const inp = root?.querySelector('[data-st-search]');
        if (inp) inp.value = '';
        applyView(root);
        if (sec === 'backups' && typeof loadBackups === 'function') loadBackups();
        return;
      }
      if (e.target.closest('[data-st-clear]')) {
        query = '';
        const root = document.getElementById('st-shell');
        const inp = root?.querySelector('[data-st-search]');
        if (inp) { inp.value = ''; inp.focus(); }
        applyView(root);
      }
    });
    document.addEventListener('input', e => {
      if (!e.target.matches?.('[data-st-search]')) return;
      query = e.target.value || '';
      applyView(document.getElementById('st-shell'));
    });
  }

  return { render, refreshFooter };
})();
