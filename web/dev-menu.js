/* Developer menu: Rehearsal Test app only (it sets window.HW_AUTO_SIGNIN), or a browser with ?dev=1.
   This Mac's purple app built with ./build.sh --dev-tools sets window.REHEARSAL_DEV_TOOLS instead:
   it gets only the Scan & Fix server controls (start / restart / stop / connect), nothing else.
   Real teachers never see it. A small button sits next to the full-screen button on the Present screen
   and next to Help & Tutorials in Class setup / Homework. The panel has two parts:
     Try an experience  start any first-time popup, tour or guide again, or begin as a brand-new teacher
                        (the current test data is set aside in this app's own storage and can be brought back)
     Recent changes     dev-changes.json, written by tools/dev-changes.py during ./build.sh --test:
                        what isn't released yet, uncommitted edits, then the last few releases. */
(function () {
  if (!window.HW_AUTO_SIGNIN && !window.REHEARSAL_DEV_TOOLS && new URLSearchParams(location.search).get('dev') !== '1') return;
  const localPurple = !!window.REHEARSAL_DEV_TOOLS && !window.HW_AUTO_SIGNIN;   // purple build on this Mac: Scan & Fix server controls only
  const SET_ASIDE = 'rehearsal-dev-setaside';
  const SEEN_LS_PREFIXES = ['rehearsal.hw.start-hidden:', 'rehearsal-hw-glink-skip-'];
  let changes = null;   // the loaded list, or 'none' when this copy has no list
  let scanSrv = null;   // null while checking, or the status object from /api/dev/scan-server
  let scanSrvBusy = ''; // '' | 'start' | 'restart' | 'stop'
  let scanSrvSeq = 0;   // bumps on every GET/action so stale GET responses are ignored

  loadOnce('dev-menu.css');

  // ---------------------------------------------------------------- button (kept in place across renders)
  function mount() {
    const present = document.querySelector('#p-fs-btn');
    if (present && !present.parentNode.querySelector('.dev-btn')) present.insertAdjacentHTML('beforebegin', buttonHTML('dev-btn dev-btn-present'));
    const edit = document.querySelector('.setup-top-actions');
    if (edit && !edit.querySelector('.dev-btn')) edit.insertAdjacentHTML('afterbegin', buttonHTML('dev-btn dev-btn-edit'));
  }
  const buttonHTML = cls => `<button type="button" class="${cls}" data-dev="toggle" title="Developer menu (${localPurple ? 'this Mac only' : 'Test app only'})" aria-label="Developer menu">${IC('ico:sliders')}<span>Dev</span></button>`;
  new MutationObserver(mount).observe(document.body, { childList: true, subtree: true });
  mount();

  // ---------------------------------------------------------------- experiences
  const go2 = (view, fn, wait = 160) => { if (VIEW !== view) go(view); setTimeout(fn, wait); };
  const toEdit = tab => { TAB = tab; VIEW === 'edit' ? renderEditor() : go('edit'); };
  const EXPERIENCES = [
    { id: 'fresh', title: 'Start as a brand-new teacher', note: 'Sets your test data aside and opens the first-time welcome.', run: freshTeacher },
    { id: 'whats-new', title: 'What’s New popup', note: 'The card returning teachers see after an update.', run: () => go2('present', () => openWhatsNewModal(true)) },
    { id: 'tour', title: 'Present screen tour', note: 'The full walkthrough of the classroom screen.', run: () => A['tour-replay']() },
    { id: 'setup-guide', title: 'Classroom Setup Guide', note: 'Classes, bell times, look, tabs and plan, step by step.', run: () => A['setup-guide'] ? A['setup-guide']() : toast('The Classroom Setup Guide isn’t loaded.') },
    { id: 'hw-guide', title: 'Homework Setup Guide', note: 'Set up a class for Online Homework, step by step.', run: () => A['hw-guide'] ? A['hw-guide']() : toast('The Homework Setup Guide isn’t loaded.') },
    { id: 'hw-start', title: 'Homework “Getting started” checklist', note: 'Shows it again if it was hidden.', run: showHwChecklist },
    { id: 'student', title: 'Student view (test student)', note: 'Opens the selected Homework class as its test student.', run: openTestStudent },
    { id: 'gr-live', title: 'Live progress and pitch line (on / off)', note: 'While Grade listens in Sight Reading, finished measures turn gray and a line shows the pitch sung. The sound wave and grade come at the end. Same switch as Settings → Music reading.', run: () => toast(window.grLiveToggle?.() ? 'Live progress is on.' : 'Live progress is off.') },
    { id: 'gr-hold', title: 'Hold long notes in Tap grading (on / off)', note: 'Half notes, dotted quarters and longer must be held down until about 0.2 s before they end. Off by default.', run: () => toast(window.grHoldToggle?.() ? 'Hold long notes is on.' : 'Hold long notes is off.') },
    { id: 'reset-seen', title: 'Reset all “seen it” flags', note: 'Every first-time popup shows again next time it would.', run: resetSeen },
  ];

  async function freshTeacher() {
    // In a browser signed in to a real account, the sample data would replace that account's backup.
    if (!HAS_SERVER && window.HWSYNC?.active) { toast('Not in a browser with account backup on. Use the Rehearsal Test app.', 5000); return; }
    if (localStorage.getItem(SET_ASIDE)) {
      if (!confirm('Test data is already set aside from an earlier fresh start. Start fresh again without saving what you have now?')) return;
    } else {
      try { localStorage.setItem(SET_ASIDE, JSON.stringify({ at: Date.now(), data: S })); }
      catch { toast('Couldn’t set your test data aside (too big for this app’s storage). Nothing changed.', 6000); return; }
    }
    if (HAS_SERVER) await fetch('/api/backup-now', { method: 'POST', headers: { 'X-Token': TOKEN } }).catch(() => { });   // a dated copy too, before the sample replaces it
    S = migrate(sampleData());   // exactly what a new copy starts with
    IS_FRESH_INSTALL = true;
    syncPinnedFromSettings();
    saveNow();
    closePanel();
    go('present');
    setTimeout(() => openWhatsNewModal(), 300);
  }

  async function restoreSetAside() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(SET_ASIDE) || 'null'); } catch { }
    if (!saved?.data) { toast('No test data is set aside.'); return; }
    if (!confirm('Bring back the test data you set aside? What’s here now will be replaced.')) return;
    S = migrate(saved.data);
    IS_FRESH_INSTALL = false;
    syncPinnedFromSettings();
    // Keep the set-aside copy until the app has really saved the restored data.
    let stored = !HAS_SERVER;
    if (HAS_SERVER) {
      try { stored = (await fetch('/api/data', { method: 'POST', headers: { 'X-Token': TOKEN, 'X-Client': CLIENT, 'Content-Type': 'application/json' }, body: JSON.stringify(S) })).ok; } catch { }
    }
    await saveNow();
    if (stored) localStorage.removeItem(SET_ASIDE);
    $('#wn-modal')?.remove();
    closePanel();
    P.layoutKey = P.sideKey = P.stageKey = '';
    render();
    toast(stored ? 'Your test data is back.' : 'Couldn’t save the restored data. It’s still set aside; try again.', 6000);
  }

  function resetSeen() {
    delete S.settings.seenWhatsNew; delete S.settings.seenBasicTour;
    S.settings.tourDone = false;
    save();
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i));
    keys.filter(k => SEEN_LS_PREFIXES.some(p => k.startsWith(p))).forEach(k => localStorage.removeItem(k));
    toast('Reset. Reopen the app (or switch screens) to see first-time popups again.', 4000);
  }

  function showHwChecklist() {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i));
    keys.filter(k => k.startsWith('rehearsal.hw.start-hidden:')).forEach(k => localStorage.removeItem(k));
    toEdit('homework');
  }

  function openTestStudent() {
    // The Homework tab's own "Open as student" button knows the class; use it if it's on screen.
    const btn = document.querySelector('[data-hwt="open-test-student"]:not([disabled])');
    if (btn) { closePanel(); btn.click(); return; }
    toEdit('homework');
    toast('Pick a class, open its Students page, then click the menu again.', 5000);
  }

  // ---------------------------------------------------------------- Scan & Fix server
  const normSrvUrl = u => {
    const s = String(u || '').trim().replace(/\/+$/, '');
    if (!s) return '';
    try {
      const p = new URL(s);
      if (p.hostname === 'localhost') p.hostname = '127.0.0.1';
      return p.toString().replace(/\/+$/, '');
    } catch {
      return s.replace(/^(https?:\/\/)localhost(?=[:/]|$)/i, '$1127.0.0.1');
    }
  };
  const getScanClientUrl = () => {
    if (typeof window.SCAN_CLIENT?.getBaseUrl === 'function') return window.SCAN_CLIENT.getBaseUrl() || '';
    try { return localStorage.getItem('rehearsal-omr-api') || ''; } catch { return ''; }
  };
  const hostPortLabel = u => {
    try { return new URL(u).host; } catch { return String(u || '').replace(/^https?:\/\//, ''); }
  };
  const portLabel = u => {
    try { const p = new URL(u); return p.port || (p.protocol === 'https:' ? '443' : '80'); } catch { return ''; }
  };
  function renderScanServer() {
    const el = $('#dev-scan-srv');
    if (el) el.innerHTML = scanServerHTML();
  }
  async function loadScanServer() {
    if (scanSrvBusy) return;
    if (!HAS_SERVER) {
      scanSrv = { browserOnly: true };
      renderScanServer();
      return;
    }
    const seq = ++scanSrvSeq;
    let next;
    try {
      const r = await fetch('/api/dev/scan-server', { headers: { 'X-Token': TOKEN }, cache: 'no-store' });
      next = r.ok ? await r.json() : { ok: false, available: false, online: false, error: 'Could not check the scan server.' };
    } catch {
      next = { ok: false, available: false, online: false, error: 'Could not check the scan server.' };
    }
    if (seq !== scanSrvSeq || scanSrvBusy) return;
    scanSrv = next;
    renderScanServer();
  }
  function syncScanClientUrl(url) {
    if (!url) return;
    try { window.SCAN_CLIENT?.setBaseUrl?.(url); } catch { }
    try { localStorage.setItem('rehearsal-omr-api', url); } catch { }
    const input = document.querySelector('#sf-srv-url');
    const saveBtn = document.querySelector('#sf-srv-save');
    if (input && saveBtn) {
      input.value = url;
      saveBtn.click();
    }
    window.dispatchEvent(new CustomEvent('rehearsal-scan-server-changed', { detail: scanSrv }));
  }
  async function runScanServer(action) {
    if (action === 'connect') {
      if (!scanSrv?.url) return;
      syncScanClientUrl(scanSrv.url);
      renderScanServer();
      toast('Scan & Fix connected to ' + scanSrv.url + '.');
      return;
    }
    if (scanSrvBusy) return;
    ++scanSrvSeq;
    scanSrvBusy = action;
    renderScanServer();
    try {
      const r = await fetch('/api/dev/scan-server?action=' + encodeURIComponent(action), {
        method: 'POST',
        headers: { 'X-Token': TOKEN }
      });
      scanSrv = r.ok ? await r.json() : { ok: false, available: false, online: false, error: 'Could not reach this app’s own server.' };
    } catch {
      scanSrv = { ok: false, available: false, online: false, error: 'Could not reach this app’s own server.' };
    }
    scanSrvBusy = '';
    if (scanSrv.online && (action === 'start' || action === 'restart')) {
      const curUrl = getScanClientUrl();
      if (scanSrv.url && normSrvUrl(curUrl) !== normSrvUrl(scanSrv.url)) syncScanClientUrl(scanSrv.url);
      else window.dispatchEvent(new CustomEvent('rehearsal-scan-server-changed', { detail: scanSrv }));
    }
    renderScanServer();
    if (action === 'start') toast(scanSrv.ok ? 'Scan server running.' : (scanSrv.error || 'Could not start the scan server.'));
    else if (action === 'restart') toast(scanSrv.ok ? 'Scan server restarted.' : (scanSrv.error || 'Could not restart the scan server.'));
    else if (action === 'stop') toast(scanSrv.ok ? 'Scan server stopped.' : (scanSrv.error || 'Could not stop the scan server.'));
  }
  function scanServerHTML() {
    let body = '';
    if (!scanSrv) {
      body = `<div class="dev-srv-row"><span class="dev-srv-status" aria-live="polite"><i class="dev-srv-dot" aria-hidden="true"></i>Checking…</span></div>`;
    } else if (scanSrv.browserOnly) {
      body = `<p class="dev-srv-note">Available in the Rehearsal Test Mac app.</p>`;
    } else if (!scanSrv.available) {
      body = `<div class="dev-srv-row"><span class="dev-srv-status" aria-live="polite"><i class="dev-srv-dot off" aria-hidden="true"></i>Not set up on this Mac</span></div>`
        + (scanSrv.error ? `<p class="dev-srv-note">${esc(scanSrv.error)}</p>` : '');
    } else if (scanSrvBusy) {
      const label = scanSrvBusy === 'start' ? 'Starting…' : scanSrvBusy === 'restart' ? 'Restarting…' : 'Stopping…';
      const actions = scanSrvBusy === 'start'
        ? `<button type="button" class="dev-srv-btn primary" disabled>Start server</button>`
        : `<button type="button" class="dev-srv-btn" disabled>Restart</button><button type="button" class="dev-srv-btn" disabled>Stop</button>`;
      body = `<div class="dev-srv-row"><span class="dev-srv-status" aria-live="polite"><i class="dev-srv-dot busy" aria-hidden="true"></i>${esc(label)}</span><span class="dev-srv-actions">${actions}</span></div>`;
    } else if (scanSrv.online) {
      const appUrl = getScanClientUrl();
      const srvHost = hostPortLabel(scanSrv.url);
      const mismatch = !!(appUrl && scanSrv.url && normSrvUrl(appUrl) !== normSrvUrl(scanSrv.url));
      const active = Number(scanSrv.activeJobs) > 0 ? ` · ${Number(scanSrv.activeJobs)} active` : '';
      const runningLabel = srvHost ? `Running · ${srvHost}` : 'Running';
      const statusText = mismatch
        ? `${runningLabel} (app using :${portLabel(appUrl) || appUrl})`
        : `${runningLabel}${active}`;
      const connectBtn = mismatch ? `<button type="button" class="dev-srv-btn primary" data-dev-srv="connect">Connect</button>` : '';
      body = `<div class="dev-srv-row"><span class="dev-srv-status" aria-live="polite"><i class="dev-srv-dot on" aria-hidden="true"></i>${esc(statusText)}</span>`
        + `<span class="dev-srv-actions">${connectBtn}<button type="button" class="dev-srv-btn" data-dev-srv="restart">Restart</button><button type="button" class="dev-srv-btn" data-dev-srv="stop">Stop</button></span></div>`;
    } else {
      body = `<div class="dev-srv-row"><span class="dev-srv-status" aria-live="polite"><i class="dev-srv-dot off" aria-hidden="true"></i>Offline</span>`
        + `<span class="dev-srv-actions"><button type="button" class="dev-srv-btn primary" data-dev-srv="start">Start server</button></span></div>`;
    }
    const showNote = scanSrv && !scanSrv.browserOnly && scanSrv.available && !scanSrvBusy && scanSrv.error;
    return `<h4>Scan &amp; Fix server</h4><div class="dev-srv-card">${body}${showNote ? `<p class="dev-srv-note">${esc(scanSrv.error)}</p>` : ''}</div>`;
  }

  // ---------------------------------------------------------------- recent changes
  async function loadChanges() {
    if (changes) return;
    try {
      const r = await fetch('dev-changes.json', { cache: 'no-store' });
      changes = r.ok ? await r.json() : 'none';
    } catch { changes = 'none'; }
  }
  const dateLabel = d => {
    const t = new Date(d + 'T12:00:00');
    return isNaN(t) ? '' : t.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  };
  const listHTML = items => items.length
    ? `<ul class="dev-list">${items.map(c => `<li><span class="dev-date">${esc(dateLabel(c.date))}</span><span>${esc(c.text)}</span></li>`).join('')}</ul>`
    : '<p class="dev-empty">Nothing here.</p>';
  function changesHTML() {
    if (!changes) return '<p class="dev-empty">Loading…</p>';
    if (changes === 'none') return '<p class="dev-empty">No change list in this copy. Run <code>./build.sh --test</code> to make one.</p>';
    const c = changes;
    return `
      <h4>Not released yet <span class="dev-count">${c.unreleased.length}</span></h4>
      <p class="dev-sub">Since ${esc(c.lastRelease || 'the start')}${c.lastReleaseDate ? ` (${esc(dateLabel(c.lastReleaseDate))})` : ''}. Built ${esc(c.built)} from ${esc(c.commit)}.</p>
      ${listHTML(c.unreleased)}
      ${c.uncommitted?.length ? `<h4>Edits not committed yet <span class="dev-count">${c.uncommitted.length}</span></h4>
        <ul class="dev-list dev-files">${c.uncommitted.map(f => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
      ${(c.releases || []).map(r => `<details class="dev-rel"><summary>${esc(r.tag)} <span class="dev-sub">${esc(dateLabel(r.date))}, ${r.items.length} change${r.items.length === 1 ? '' : 's'}</span></summary>${listHTML(r.items)}</details>`).join('')}`;
  }

  // ---------------------------------------------------------------- panel
  function panelHTML() {
    const setAside = !!localStorage.getItem(SET_ASIDE);
    return `<div class="dev-head"><b>Developer menu</b><span class="dev-sub">${localPurple ? 'This Mac only' : 'Test app only'}</span><span class="grow"></span>
        <button type="button" class="bug-x" data-dev="close" aria-label="Close">${IC('ico:close')}</button></div>
      <div class="dev-body">
        <section id="dev-scan-srv">${scanServerHTML()}</section>
        ${localPurple ? '' : `<section>
          <h4>Try an experience</h4>
          ${setAside ? `<div class="dev-aside">Your test data is set aside. <button type="button" class="btn small" data-dev="restore">Bring my test data back</button></div>` : ''}
          <div class="dev-exps">${EXPERIENCES.map(x => `<button type="button" class="dev-exp" data-dev-exp="${x.id}"><b>${esc(x.title)}</b><span>${esc(x.note)}</span></button>`).join('')}</div>
        </section>
        <section id="dev-changes">${changesHTML()}</section>`}
      </div>`;
  }
  function openPanel() {
    let p = $('#dev-panel');
    if (!p) { p = document.createElement('div'); p.id = 'dev-panel'; p.className = 'dev-panel'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', 'Developer menu'); document.body.appendChild(p); }
    p.innerHTML = panelHTML();
    loadScanServer();
    if (!localPurple) loadChanges().then(() => { const s = $('#dev-changes'); if (s) s.innerHTML = changesHTML(); });
  }
  function closePanel() { $('#dev-panel')?.remove(); }

  document.addEventListener('click', e => {
    const t = e.target.closest('[data-dev], [data-dev-exp], [data-dev-srv]');
    if (!t) {
      if (e.isTrusted && $('#dev-panel') && !e.target.closest('#dev-panel')) closePanel();
      return;
    }
    e.preventDefault(); e.stopPropagation();
    if (t.dataset.devSrv) return runScanServer(t.dataset.devSrv);
    const what = t.dataset.dev;
    if (what === 'toggle') return $('#dev-panel') ? closePanel() : openPanel();
    if (what === 'close') return closePanel();
    if (what === 'restore') return restoreSetAside();
    const x = EXPERIENCES.find(y => y.id === t.dataset.devExp);
    if (!x) return;
    if (x.id !== 'student') closePanel();
    x.run();
  }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#dev-panel')) { e.stopPropagation(); closePanel(); } }, true);
})();
