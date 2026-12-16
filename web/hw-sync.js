'use strict';
/* Rehearsal web sign-in gate + account backup.
   Only active in the BROWSER version (not the Mac/Windows apps). Teachers must sign in (Google or email code,
   the same Online Homework teacher account) and their settings, classes, schedules and events are backed up
   to that account. Library files (PDFs, audio, images) stay on this device and are never uploaded.
   Local-first: the app always works from the copy on this device, so it keeps working offline.
   Server contract: GET/PUT /api/teacher/data (see tools/hw-worker). Sign-in sends syncOnly:true so signing in here
   does not start the 30-day Online Homework trial (it starts the first time the teacher uses Online Homework).
   Skipped on localhost (so the recorder and local testing work) unless ?gate=1, and always skipped with ?demo=1.
   A ?t= token only skips the gate on localhost (the Mac app's own server), never on the public website. */
(function () {
  const api = window.HW_TEACHER_API;
  if (!api) return;

  const QS = new URLSearchParams(location.search);
  const isLocalHost = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  const native = !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.native);
  const hasServer = isLocalHost && location.protocol.startsWith('http') && !!QS.get('t');
  const gateOn = !native && !hasServer && QS.get('demo') !== '1' && (!isLocalHost || QS.get('gate') === '1');
  // Mac/Windows apps: sign-in is never required. Teachers can turn on the same backup from Settings ("optional" mode).
  const optional = (native || hasServer) && QS.get('demo') !== '1';
  if (!gateOn && !optional) return;

  const META_KEY = 'rehearsal-hw-sync';
  const PRE_RESTORE_KEY = 'rehearsal-pre-restore';
  const DEMO_SERVER_KEY = 'rehearsal-hw-sync-demo-server';   // stands in for the server when no worker is reachable (?hwApi=demo)
  const MAX_BYTES = 1400000;
  const PUSH_DELAY = 4000;
  const BLOB_KEY = /^(blob|blobs|filedata|dataurl|base64|audio|pdfdata)$/i;

  let state = 'checking';       // checking | signedout | ready   (optional mode: off | signedout (sign-in expired) | ready)
  let chipState = 'idle';       // idle | saving | saved | offline | error | toolarge
  let me = null, meta = loadMeta(), pushTimer = null, pushing = false, dirty = false;
  let restorePending = null;    // the open restore question (a promise), so only one is ever shown and no push runs meanwhile
  let overlay = null, chip = null, ui = { step: 'start', email: '', code: '', busy: false, error: '', notice: '', handoff: null };

  function loadMeta() { try { return JSON.parse(localStorage.getItem(META_KEY) || '{}') || {}; } catch { return {}; } }
  function saveMeta() { try { localStorage.setItem(META_KEY, JSON.stringify(meta)); } catch { } }
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- what gets backed up
  function stripBlobs(v, depth = 0) {
    if (depth > 40) return undefined;
    if (typeof v === 'string') return /^data:[^,]{0,80};base64,/i.test(v) && v.length > 2048 ? undefined : v;
    if (Array.isArray(v)) return v.map(x => stripBlobs(x, depth + 1)).filter(x => x !== undefined);
    if (v !== null && typeof v === 'object') {
      const out = {};
      for (const k of Object.keys(v)) {
        if (BLOB_KEY.test(k)) continue;
        const r = stripBlobs(v[k], depth + 1);
        if (r !== undefined) out[k] = r;
      }
      return out;
    }
    return v;
  }

  function snapshot() {
    if (typeof S === 'undefined' || !S) return null;
    const copy = JSON.parse(JSON.stringify(S));
    delete copy.files;                                  // library file info stays on this device
    return stripBlobs(copy);
  }

  // ---------- server calls (real worker, or a local stand-in in preview mode)
  async function remote(method, body) {
    if (api.isDemoMode()) {
      let srv = {}; try { srv = JSON.parse(localStorage.getItem(DEMO_SERVER_KEY) || '{}') || {}; } catch { }
      if (method === 'GET') return { ok: true, status: 200, data: srv.data || null, rev: srv.rev || 0, updatedAt: srv.updatedAt || 0 };
      if ((srv.rev || 0) !== (body.baseRev || 0)) return { ok: false, status: 409, rev: srv.rev, updatedAt: srv.updatedAt || 0, data: srv.data };
      const next = { data: body.data, rev: (srv.rev || 0) + 1, updatedAt: Date.now() };
      try { localStorage.setItem(DEMO_SERVER_KEY, JSON.stringify(next)); } catch { }
      return { ok: true, status: 200, rev: next.rev, updatedAt: next.updatedAt };
    }
    return api.liveFetch('/api/teacher/data', { method, json: body });
  }

  // ---------- push (debounced, called from saveNow)
  // Homework practice (made-up students) points the homework connection at this device, so backup waits until it ends.
  const practicing = () => !!(api.isPractice && api.isPractice());

  function changed() {
    if (state !== 'ready') return;   // optional mode: only after the teacher turned backup on
    dirty = true;
    if (restorePending || practicing()) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(push, PUSH_DELAY);
    setChip('saving');
  }

  async function push() {
    if (state !== 'ready' || pushing || restorePending || practicing()) return;
    const data = snapshot(); if (!data) return;
    const json = JSON.stringify(data);
    if (json === meta.hash) { dirty = false; setChip('saved'); return; }
    if (json.length > MAX_BYTES) { setChip('toolarge'); return; }
    pushing = true;
    const r = await remote('PUT', { data, baseRev: meta.rev || 0 });
    pushing = false;
    if (r.ok) {
      meta.rev = r.rev; meta.hash = json; saveMeta();
      dirty = false; setChip('saved');
      if (JSON.stringify(snapshot()) !== json) changed();   // edited while we were saving
    } else if (r.status === 409) {
      await offerRestore(r.data, r.rev, true, r.updatedAt);
    } else if (r.status === 401) {
      signedOut('Your sign-in expired. Please sign in again.');
    } else {
      setChip(r.offline ? 'offline' : 'error');
      clearTimeout(pushTimer); pushTimer = setTimeout(push, 60000);   // try again in a minute
    }
  }

  // ---------- pull after sign-in / on load
  async function syncDown() {
    const r = await remote('GET');
    if (r.status === 401) return signedOut('Your sign-in expired. Please sign in again.');
    if (!r.ok) { setChip(r.offline ? 'offline' : 'error'); return; }
    const mine = JSON.stringify(snapshot());
    if (!r.data) { meta.rev = r.rev || 0; saveMeta(); return push(); }          // nothing on the account yet: back up this device
    if (JSON.stringify(r.data) === mine) { meta.rev = r.rev; meta.hash = mine; saveMeta(); return setChip('saved'); }
    // Desktop backup is opt-in, so "fresh install" never forces a restore there.
    const fresh = !optional && typeof IS_FRESH_INSTALL !== 'undefined' && IS_FRESH_INSTALL;
    if (fresh || (r.rev || 0) > (meta.rev || 0)) return offerRestore(r.data, r.rev, false, r.updatedAt);
    return push();
  }

  function summarizeComparison(localData, remoteData, updatedAt) {
    const lines = [];
    if (updatedAt > 0) {
      try {
        const when = new Date(updatedAt).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
        lines.push(`Account copy saved ${when}`);
      } catch { }
    }
    const locCls = Array.isArray(localData?.classes) ? localData.classes : [];
    const remCls = Array.isArray(remoteData?.classes) ? remoteData.classes : [];
    lines.push(`Account: ${remCls.length} class${remCls.length === 1 ? '' : 'es'} · This device: ${locCls.length} class${locCls.length === 1 ? '' : 'es'}`);

    const locById = new Map(locCls.map((c, i) => [c?.id || `loc_${i}`, c]));
    const remById = new Map(remCls.map((c, i) => [c?.id || `rem_${i}`, c]));
    const diffs = [];
    for (const [id, rc] of remById) {
      const lc = locById.get(id);
      const name = rc?.name || 'Untitled class';
      if (!lc) diffs.push(`Only in account: ${name}`);
      else if (JSON.stringify(lc) !== JSON.stringify(rc)) diffs.push(`Changed: ${name} (agenda, tabs, or look)`);
    }
    for (const [id, lc] of locById) {
      if (!remById.has(id)) diffs.push(`Only on this device: ${lc?.name || 'Untitled class'}`);
    }
    for (const d of diffs.slice(0, 3)) lines.push(d);
    if (diffs.length > 3) lines.push(`Plus ${diffs.length - 3} more class difference${diffs.length - 3 === 1 ? '' : 's'}`);

    const locT = Array.isArray(localData?.templates) ? localData.templates.length : 0;
    const remT = Array.isArray(remoteData?.templates) ? remoteData.templates.length : 0;
    const locE = Array.isArray(localData?.events) ? localData.events.length : 0;
    const remE = Array.isArray(remoteData?.events) ? remoteData.events.length : 0;
    if (locT !== remT) lines.push(`Bell schedules: ${remT} in account vs. ${locT} on this device`);
    if (locE !== remE) lines.push(`Events: ${remE} in account vs. ${locE} on this device`);
    return lines;
  }

  function hasPreRestore() {
    try {
      const raw = localStorage.getItem(PRE_RESTORE_KEY);
      if (!raw) return false;
      const d = JSON.parse(raw);
      return !!(d && typeof d === 'object' && !Array.isArray(d) && (d.classes || d.settings));
    } catch {
      return false;
    }
  }

  async function undoLastRestore() {
    let raw = null, d = null;
    try {
      raw = localStorage.getItem(PRE_RESTORE_KEY);
      if (!raw) return false;
      d = JSON.parse(raw);
    } catch { }
    if (!d || typeof d !== 'object' || Array.isArray(d) || (!d.classes && !d.settings)) {
      try { localStorage.removeItem(PRE_RESTORE_KEY); } catch { }
      return false;
    }
    if (!confirm('Switch back to the classes, schedules and settings from right before your last account restore?')) return false;

    if (optional && typeof HAS_SERVER !== 'undefined' && HAS_SERVER) {
      try { await fetch('/api/backup-now', { method: 'POST', headers: { 'X-Token': TOKEN } }); } catch { }
      window.__noSave = true;
      try { if (typeof saveTimer !== 'undefined') clearTimeout(saveTimer); } catch { }
      try {
        const w = await fetch('/api/data', { method: 'POST', headers: { 'X-Token': TOKEN, 'X-Client': CLIENT, 'Content-Type': 'application/json' }, body: JSON.stringify(d) });
        if (!w.ok) throw new Error('save failed');
      } catch {
        window.__noSave = false;
        alert('Could not undo the restore. Nothing on this computer was changed.');
        return false;
      }
      try { localStorage.removeItem('rehearsal'); } catch { }
    } else {
      try {
        localStorage.setItem('rehearsal', raw);
      } catch {
        alert('Could not undo the restore because browser storage is full.');
        return false;
      }
    }
    try { localStorage.removeItem(PRE_RESTORE_KEY); } catch { }
    meta.hash = ''; saveMeta();
    window.__noSave = true;
    location.reload();
    return true;
  }

  function offerRestore(serverData, rev, conflict, updatedAt = 0) {
    if (restorePending) return restorePending;          // one question at a time
    // A copy that is not a real saved document must never replace what is on this device.
    const valid = serverData && typeof serverData === 'object' && !Array.isArray(serverData) && (serverData.classes || serverData.settings);
    if (!valid) { meta.rev = rev || 0; saveMeta(); return push(); }
    const fresh = !optional && typeof IS_FRESH_INSTALL !== 'undefined' && IS_FRESH_INSTALL;
    const summary = fresh ? [] : summarizeComparison(snapshot(), serverData, updatedAt);
    if (fresh && updatedAt > 0) {
      try {
        const when = new Date(updatedAt).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
        summary.push(`Account copy saved ${when}`);
      } catch { }
    }
    css();                                              // desktop never drew the overlay first, so make sure the styles exist
    restorePending = new Promise(resolve => {
      const m = document.createElement('div');
      m.className = 'hws-modal';
      // On a brand-new install this device only holds sample data, so overwriting the account is never offered.
      m.innerHTML = `<div class="hws-card" role="dialog" aria-modal="true" aria-labelledby="hws-rt">
        <h2 id="hws-rt">Restore from your account?</h2>
        <p>${conflict ? 'Your account has a newer saved copy than this device.' : 'Your account has saved classes and schedules.'} Restoring replaces the classes, schedules and settings on this device. Your library files stay as they are.</p>
        ${summary.length ? `<ul class="hws-diff">${summary.map(line => `<li>${esc(line)}</li>`).join('')}</ul>` : ''}
        <div class="hws-row"><button class="hws-btn hws-primary" data-a="restore">Restore from my account</button>
        ${fresh ? '' : '<button class="hws-btn" data-a="keep">Keep this device instead</button>'}</div></div>`;
      document.body.appendChild(m);
      m.addEventListener('click', async e => {
        const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
        if (a === 'keep' && !confirm('Replace the copy saved in your account with what is on this device? The saved copy in your account will be lost.')) return;
        m.remove();
        if (a === 'restore') {
          try {
            const cur = (optional && typeof HAS_SERVER !== 'undefined' && HAS_SERVER)
              ? (typeof S !== 'undefined' && S ? JSON.stringify(S) : localStorage.getItem('rehearsal'))
              : localStorage.getItem('rehearsal');
            if (cur) localStorage.setItem(PRE_RESTORE_KEY, cur);
          } catch { }   // so a restore can be undone
          const d = JSON.parse(JSON.stringify(serverData));
          d.files = (typeof S !== 'undefined' && S && S.files) || {};
          if (optional && typeof HAS_SERVER !== 'undefined' && HAS_SERVER) {
            // Mac/Windows app: the real copy lives in the app's own folder. Keep a dated backup, then replace it.
            try { await fetch('/api/backup-now', { method: 'POST', headers: { 'X-Token': TOKEN } }); } catch { }
            window.__noSave = true;
            try { if (typeof saveTimer !== 'undefined') clearTimeout(saveTimer); } catch { }
            try {
              const w = await fetch('/api/data', { method: 'POST', headers: { 'X-Token': TOKEN, 'X-Client': CLIENT, 'Content-Type': 'application/json' }, body: JSON.stringify(d) });
              if (!w.ok) throw new Error('save failed');
            } catch { window.__noSave = false; alert('Could not restore from your account. Nothing on this computer was changed.'); restorePending = null; resolve(); return; }
            try { localStorage.removeItem('rehearsal'); } catch { }
          } else {
            try { localStorage.setItem('rehearsal', JSON.stringify(d)); } catch { }
          }
          meta.rev = rev; meta.hash = JSON.stringify(stripBlobs(serverData)); saveMeta();
          window.__noSave = true;                       // don't overwrite the restored copy while reloading
          location.reload();
        } else {
          meta.rev = rev || 0; saveMeta();
          restorePending = null;
          await push();
        }
        restorePending = null;
        resolve();
      });
      m.querySelector('[data-a=restore]').focus();
    });
    return restorePending;
  }

  // ---------- sign-in gate
  function css() {
    if (document.getElementById('hws-css')) return;
    const st = document.createElement('style'); st.id = 'hws-css';
    st.textContent = `
    :root{--hws-bg:#f6f4ef;--hws-card:#fff;--hws-ink:#1c1b19;--hws-mut:#6b675f;--hws-line:#ddd8cc;--hws-acc:#2f5fd0;--hws-acc-ink:#fff;--hws-err:#b3261e}
    @media (prefers-color-scheme: dark){:root:not([data-theme="light"]){--hws-bg:#141413;--hws-card:#201f1d;--hws-ink:#f1eee8;--hws-mut:#a39e93;--hws-line:#3a3834;--hws-acc:#7ba0ff;--hws-acc-ink:#101010;--hws-err:#ff8a80}}
    :root[data-theme="dark"]{--hws-bg:#141413;--hws-card:#201f1d;--hws-ink:#f1eee8;--hws-mut:#a39e93;--hws-line:#3a3834;--hws-acc:#7ba0ff;--hws-acc-ink:#101010;--hws-err:#ff8a80}
    .hws-gate,.hws-modal{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:16px;font:16px/1.45 system-ui,-apple-system,Segoe UI,sans-serif;color:var(--hws-ink)}
    .hws-gate{background:var(--hws-bg)}
    .hws-modal{background:rgba(0,0,0,.5);z-index:2147483100}
    .hws-card{background:var(--hws-card);border:1px solid var(--hws-line);border-radius:16px;padding:28px;width:100%;max-width:400px;box-shadow:0 10px 40px rgba(0,0,0,.15)}
    .hws-modal .hws-card{max-width:460px}
    .hws-diff{margin:0 0 16px;padding:10px 12px 10px 26px;background:var(--hws-bg);border:1px solid var(--hws-line);border-radius:10px;font-size:13.5px;color:var(--hws-ink)}
    .hws-diff li{margin:3px 0}
    .hws-card h1,.hws-card h2{margin:0 0 6px;font-size:22px}
    .hws-card p{margin:0 0 16px;color:var(--hws-mut)}
    .hws-card input{width:100%;box-sizing:border-box;padding:11px 12px;font:inherit;border:1px solid var(--hws-line);border-radius:10px;background:transparent;color:inherit;margin-bottom:10px}
    .hws-btn{font:inherit;padding:11px 14px;border-radius:10px;border:1px solid var(--hws-line);background:transparent;color:inherit;cursor:pointer;width:100%;margin-bottom:8px}
    .hws-primary{background:var(--hws-acc);color:var(--hws-acc-ink);border-color:var(--hws-acc)}
    .hws-btn:disabled{opacity:.6;cursor:default}
    .hws-or{text-align:center;color:var(--hws-mut);font-size:13px;margin:6px 0 10px}
    .hws-err{color:var(--hws-err);margin:0 0 10px;font-size:14px}.hws-note{color:var(--hws-mut);margin:0 0 10px;font-size:14px}
    .hws-chip{position:fixed;left:10px;bottom:10px;z-index:2147482000;font:12px system-ui,sans-serif;padding:5px 10px;border-radius:999px;border:1px solid var(--hws-line);background:var(--hws-card);color:var(--hws-mut);cursor:pointer;opacity:.85}
    .hws-chip:hover{opacity:1}
    .hws-menu{position:fixed;left:10px;bottom:44px;z-index:2147482000;background:var(--hws-card);color:var(--hws-ink);border:1px solid var(--hws-line);border-radius:12px;padding:12px;font:13px system-ui,sans-serif;min-width:200px}
    .hws-menu .hws-btn{margin:8px 0 0;padding:7px 10px;font-size:13px}
    .hws-foot{margin-top:12px;text-align:center;font-size:12.5px;color:var(--hws-mut);display:flex;gap:8px;justify-content:center;flex-wrap:wrap}.hws-foot a{color:inherit;text-decoration:underline}`;
    document.head.appendChild(st);
  }

  function setInert(on) {
    for (const el of document.body.children) {
      if (el === overlay || el === chip || el.classList.contains('hws-modal') || el.classList.contains('hws-menu')) continue;
      try { on ? el.setAttribute('inert', '') : el.removeAttribute('inert'); } catch { }
    }
  }

  function render() {
    if (state === 'ready' || (optional && !ui.open)) { overlay?.remove(); overlay = null; if (!optional) setInert(false); paintCard(); return; }
    css();
    if (!overlay) { overlay = document.createElement('div'); overlay.className = 'hws-gate'; document.body.appendChild(overlay); }
    if (!optional) setInert(true);
    let body;
    if (state === 'checking') body = `<h1>Rehearsal</h1><p>Checking your sign-in…</p>`;
    else if (ui.step === 'code') body = `<h1>Check your email</h1><p>We sent a 6-digit code to ${esc(ui.email)}.</p>
      ${ui.notice ? `<p class="hws-note">${esc(ui.notice)}</p>` : ''}
      <input id="hws-code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="6-digit code" value="${esc(ui.code)}">
      ${ui.error ? `<p class="hws-err">${esc(ui.error)}</p>` : ''}
      <button class="hws-btn hws-primary" data-a="verify" ${ui.busy ? 'disabled' : ''}>Sign in</button>
      <button class="hws-btn" data-a="back">Use a different email</button>`;
    else body = `<h1>${optional ? 'Back up to your account' : 'Sign in to Rehearsal'}</h1><p>${optional ? 'Sign in with Google or an email code and your classes, schedules and settings are saved to your account, so you can restore them on a new computer. This is optional.' : 'Rehearsal is free. Sign in so your classes, schedules, and settings are backed up and follow you to any computer. Library files (PDFs, audio, scores) stay on this device. Signing in does not start the Online Homework trial.'}</p>
      ${ui.handoff ? `<p class="hws-note">Finish signing in with Google in the window that opened…</p><button class="hws-btn" data-a="cancelg">Cancel</button>` :
        `<button class="hws-btn hws-primary" data-a="google" ${ui.busy ? 'disabled' : ''}>Sign in with Google</button><div class="hws-or">or use an email code</div>`}
      <input id="hws-email" type="email" autocomplete="email" placeholder="you@school.org" value="${esc(ui.email)}">
      ${ui.error ? `<p class="hws-err">${esc(ui.error)}</p>` : ''}
      <button class="hws-btn" data-a="sendcode" ${ui.busy ? 'disabled' : ''}>Email me a code</button>
      ${optional ? '<button class="hws-btn" data-a="close">Not now</button>' : '<div class="hws-foot"><a href="privacy.html" target="_blank" rel="noopener">Privacy</a><span>·</span><a href="privacy-sdpc.html" target="_blank" rel="noopener">Data summary (SDPC)</a><span>·</span><a href="it-whitelisting.html" target="_blank" rel="noopener">For IT</a></div>'}`;
    overlay.innerHTML = `<div class="hws-card" role="dialog" aria-modal="true">${body}</div>`;
  }

  async function onClick(e) {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (!a || !overlay || !overlay.contains(e.target)) return;
    ui.error = '';
    const emailEl = overlay.querySelector('#hws-email'); if (emailEl) ui.email = emailEl.value.trim();
    const codeEl = overlay.querySelector('#hws-code'); if (codeEl) ui.code = codeEl.value.replace(/\s+/g, '');
    if (a === 'back') { ui.step = 'start'; ui.code = ''; return render(); }
    if (a === 'close') { stopHandoff(); ui = { step: 'start', email: '', code: '', busy: false, error: '', notice: '', handoff: null, open: false }; return render(); }
    if (a === 'cancelg') { stopHandoff(); return render(); }
    if (a === 'sendcode') {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ui.email)) { ui.error = 'Enter a valid email address.'; return render(); }
      ui.busy = true; render();
      const r = await api.emailStart({ email: ui.email });
      ui.busy = false;
      if (!r || !r.ok) { ui.error = r?.error || 'Could not send the code.'; return render(); }
      ui.step = 'code'; ui.notice = r.devCode ? `Preview mode: your code is ${r.devCode}.` : ''; return render();
    }
    if (a === 'verify') {
      if (!/^\d{6}$/.test(ui.code)) { ui.error = 'Enter the 6-digit code.'; return render(); }
      ui.busy = true; render();
      const r = await api.emailVerify({ email: ui.email, code: ui.code, ephemeral: false, syncOnly: true });
      ui.busy = false;
      if (!r || !r.ok) { ui.error = r?.error || 'Could not verify the code.'; return render(); }
      return signedIn();
    }
    if (a === 'google') return startGoogle();
  }

  function stopHandoff() {
    if (ui.handoff) { clearInterval(ui.handoff.timer); clearTimeout(ui.handoff.stop); ui.handoff = null; }
  }

  async function startGoogle() {
    const win = window.open('', '_blank');                 // opened now so the pop-up blocker allows it
    ui.busy = true; render();
    const caps = await api.getCapabilities().catch(() => ({}));
    const s = await api.oauthHandoffStart({ ephemeral: false, syncOnly: true });
    ui.busy = false;
    if (!s?.ok || !s.state || !s.pollSecret) {
      try { win && win.close(); } catch { }
      ui.error = s?.error || 'Could not start Google sign-in. Try the email code instead.'; return render();
    }
    const url = api.getOAuthHandoffUrl({ state: s.state, googleClientId: caps?.googleClientId || window.HW_GOOGLE_CLIENT_ID || '' });
    if (win) win.location.href = url; else window.open(url, '_blank');
    const h = ui.handoff = {};
    h.timer = setInterval(async () => {
      const r = await api.oauthHandoffPoll({ state: s.state, pollSecret: s.pollSecret, ephemeral: false });
      if (ui.handoff !== h) return;
      if (r?.ok && r.status === 'complete' && r.token) { stopHandoff(); signedIn(); }
      else if (r && r.status === 410) { stopHandoff(); ui.error = 'That sign-in link expired. Please try again.'; render(); }
    }, 1500);
    h.stop = setTimeout(() => { if (ui.handoff === h) { stopHandoff(); ui.error = 'That sign-in link expired. Please try again.'; render(); } }, 65000);
    render();
  }

  async function signedIn() {
    const r = await api.getMe();
    me = r?.teacher || null;
    const email = me?.email || '';
    if (optional) {
      // Desktop app: never wipe or reload local data. A different account just starts a fresh sync with this account.
      if (meta.email && email && meta.email !== email) meta = { email };
      meta.email = email; meta.enabled = true; saveMeta();
      state = 'ready'; ui = { step: 'start', email: '', code: '', busy: false, error: '', notice: '', handoff: null, open: false };
      render(); setChip('saving'); await syncDown();
      return;
    }
    if (meta.email && email && meta.email !== email) {
      // A different teacher on this browser: never carry the last teacher's classes into this account.
      meta = { email }; saveMeta();
      stashLocalData();
      window.__noSave = true;
      location.reload();
      return;
    }
    meta.email = email; saveMeta();
    state = 'ready'; ui = { step: 'start', email: '', code: '', busy: false, error: '', notice: '', handoff: null };
    render(); setChip('saving'); await syncDown();
  }

  // Keep a private copy aside and clear the live one, so the next person on this browser starts clean.
  function stashLocalData() {
    try {
      const cur = localStorage.getItem('rehearsal');
      if (cur) localStorage.setItem('rehearsal-prev-account', cur);
      localStorage.removeItem('rehearsal');
    } catch { }
  }

  function signedOut(msg) {
    api.clearSession();
    state = 'signedout'; me = null; ui.step = 'start'; ui.error = msg || '';
    if (optional) { ui.error = ''; render(); return; }   // desktop: the Settings card says "sign in again"
    render(); setChip('idle');
  }

  // ---------- desktop only: the Settings card (Mac and Windows apps)
  const CARD_ID = 'hws-card';
  function renderCard() { return optional ? `<div class="card" id="${CARD_ID}"></div>` : ''; }
  function paintCard() {
    if (!optional) return;
    const el = document.getElementById(CARD_ID); if (!el) return;
    const signedInHere = !!(api.getAccountToken || api.getToken)();
    let status, buttons;
    const undoBtn = hasPreRestore() ? `<button class="btn" data-hws="undo-restore">Undo last restore</button>` : '';
    const largeHint = state === 'ready' && chipState === 'toolarge'
      ? `<p class="small muted">Too large to back up — try removing large pasted images or export a backup file instead.</p>`
      : '';
    if (state === 'ready') {
      status = `Backing up to <b>${esc(me?.email || meta.email || 'your account')}</b>. ${esc(CHIP[chipState] || CHIP.saved)}.`;
      buttons = `<button class="btn" data-hws="now">Back up now</button><button class="btn" data-hws="off">Stop backing up</button>${undoBtn}`;
    } else if (meta.enabled && !signedInHere) {
      status = 'Your sign-in expired, so backing up is paused.';
      buttons = `<button class="btn primary" data-hws="signin">Sign in again</button><button class="btn" data-hws="off">Stop backing up</button>${undoBtn}`;
    } else if (signedInHere) {
      status = `You're signed in to Online Homework${me?.email ? ` as <b>${esc(me.email)}</b>` : ''}. Backup is off.`;
      buttons = `<button class="btn primary" data-hws="on">Turn on backup</button>${undoBtn}`;
    } else {
      status = 'Backup is off.';
      buttons = `<button class="btn primary" data-hws="signin">Sign in to back up</button>${undoBtn}`;
    }
    if (practicing()) { status = 'Backup is paused while you practice Homework with made-up students.'; buttons = ''; }
    el.innerHTML = `<h2>Back up to my account <span class="small muted">(optional)</span></h2>
      <p class="desc">Sign in with Google or an email code and Rehearsal saves your classes, schedules and settings to your account, so you can restore them on a new computer. Library files (scores, PDFs, pictures) are not uploaded. You don't need an account to use Rehearsal, and the daily backups on this ${esc(typeof DEVICE !== 'undefined' ? DEVICE : 'computer')} keep running either way. Signing in here does not start the Online Homework trial.</p>
      <p class="small">${status}</p>${largeHint}
      <div class="row">${buttons}</div>`;
  }
  async function turnOn() {
    me = (await api.getMe())?.teacher || me;
    if (me?.email && meta.email && meta.email !== me.email) meta = { email: me.email };   // a different account: forget the old copy's revision
    meta.enabled = true; meta.email = me?.email || meta.email; saveMeta();
    state = 'ready'; setChip('saving'); await syncDown();
  }
  document.addEventListener('click', async e => {
    const a = optional && e.target.closest('[data-hws]')?.dataset.hws; if (!a) return;
    if (a === 'signin') { ui = { step: 'start', email: '', code: '', busy: false, error: '', notice: '', handoff: null, open: true }; return render(); }
    if (a === 'on') return turnOn();
    if (a === 'now') { clearTimeout(pushTimer); return push(); }
    if (a === 'undo-restore') return undoLastRestore();
    if (a === 'off') {
      if (!confirm('Stop backing up to your account? The copy already saved there stays. Your Online Homework sign-in is not affected.')) return;
      clearTimeout(pushTimer); meta.enabled = false; saveMeta(); state = 'off'; paintCard();
    }
  });
  // Settings cards are rebuilt when the page redraws, so fill ours in shortly after.
  if (optional) new MutationObserver(() => { const el = document.getElementById(CARD_ID); if (el && !el.firstChild) paintCard(); }).observe(document.documentElement, { childList: true, subtree: true });

  // ---------- status chip
  const CHIP = { idle: 'Backed up to your account', saved: 'Backed up to your account', saving: 'Saving…', offline: 'Offline: will back up later',
    error: 'Could not back up', toolarge: 'Too large to back up' };
  function setChip(s) {
    chipState = s;
    if (optional) { paintCard(); return; }          // desktop: status shows in the Settings card instead of a floating chip
    if (!chip) {
      css(); chip = document.createElement('button'); chip.className = 'hws-chip'; chip.type = 'button';
      chip.addEventListener('click', toggleMenu); document.body.appendChild(chip);
    }
    chip.hidden = false;
    chip.textContent = state === 'ready' ? CHIP[s] || CHIP.saved : 'Sign in to save';
  }

  function toggleMenu() {
    const old = document.querySelector('.hws-menu');
    if (old) return old.remove();
    if (state !== 'ready') { render(); return; }
    const m = document.createElement('div'); m.className = 'hws-menu';
    const undoBtn = hasPreRestore() ? '<button class="hws-btn" data-a="undo-restore">Undo last restore</button>' : '';
    const largeHint = chipState === 'toolarge'
      ? '<div class="hws-note" style="margin:6px 0 0;font-size:12px">Too large to back up — try removing large pasted images or export a backup file instead.</div>'
      : '';
    m.innerHTML = `<div>Signed in${me?.email ? ` as<br><strong>${esc(me.email)}</strong>` : ''}</div>${largeHint}<button class="hws-btn" data-a="now">Back up now</button>${undoBtn}<button class="hws-btn" data-a="out">Sign out</button>`;
    m.addEventListener('click', async e => {
      const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
      m.remove();
      if (a === 'now') { clearTimeout(pushTimer); await push(); }
      if (a === 'undo-restore') { await undoLastRestore(); }
      if (a === 'out') { clearTimeout(pushTimer); if (dirty) await push(); state = 'signedout'; await api.logout(); me = null; meta = {}; saveMeta(); stashLocalData(); window.__noSave = true; location.reload(); }
    });
    document.body.appendChild(m);
  }

  // ---------- start
  async function start() {
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', e => { if (e.key === 'Enter' && overlay && e.target.matches('input')) overlay.querySelector('[data-a=verify],[data-a=sendcode]')?.click(); });
    window.addEventListener('online', () => { if (state === 'ready' && (dirty || chipState === 'offline' || chipState === 'error')) push(); });
    if (optional) {
      // Desktop: nothing happens unless the teacher turned backup on and is still signed in.
      state = 'off';
      if (meta.enabled && api.getToken()) {
        const r = await api.getMe();
        if (r?.ok) {
          me = r.teacher || null;
          if (me?.email && meta.email && meta.email !== me.email) meta = { email: me.email, enabled: true };
          state = 'ready'; setChip('saving'); syncDown();
        }
        else if (r && (r.status === 401 || r.status === 403)) { api.clearSession(); state = 'signedout'; }
        else { state = 'ready'; setChip('offline'); }
      }
      paintCard();
      return;
    }
    if (!api.getToken()) { state = 'signedout'; render(); setChip('idle'); return; }
    render();
    const r = await api.getMe();
    if (r?.ok) { me = r.teacher || null; state = 'ready'; if (me?.email && meta.email && meta.email !== me.email) meta = { email: me.email }; meta.email = me?.email || meta.email; saveMeta(); render(); setChip('saving'); syncDown(); }
    else if (r && (r.status === 401 || r.status === 403)) signedOut('');
    else { state = 'ready'; render(); setChip('offline'); }   // offline or a server hiccup: keep the sign-in and work from the copy on this device
  }

  // Reopened mid-practice: wait until practice ends before checking the account. The web sign-in gate never waits
  // for someone who isn't signed in for real.
  let started = false;
  function boot() {
    if (started) return;
    if (practicing()) {
      if (gateOn && !api.getAccountToken()) api.leavePractice();
      else { paintCard(); return; }
    }
    started = true;
    start();
  }
  window.addEventListener('hw-practice-change', () => {
    if (!started) { boot(); return; }
    paintCard();
    if (!practicing() && dirty) changed();   // changes made while practicing get backed up now
  });

  window.HWSYNC = { changed, push, renderCard, hasPreRestore, undoLastRestore, active: true, get state() { return state; } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
