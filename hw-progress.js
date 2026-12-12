'use strict';
/* Rehearsal Online Homework: student progress that follows the student to any device.
   localStorage stays as the offline cache. After sign-in and after saves, the progress is sent to the server
   (PUT /api/student/progress/:kind), which keeps the best of both and sends the merged result back.
   Local preview (demo) uses web/hw-demo-progress.js, loaded only when needed.
   window.HW_PROGRESS = { sync, save, syncAll, flush } */
(function () {
  const SAVE_DELAY_MS = 3000;
  const SYNC_TIMEOUT_MS = 4000;
  const timers = {};
  let demoLoad = null;

  function readLocal(key) {
    try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; }
  }
  function writeLocal(key, obj) {
    try { localStorage.setItem(key, JSON.stringify(obj)); } catch { }
  }

  function loadDemo() {
    if (window.HW_DEMO_PROGRESS) return Promise.resolve();
    demoLoad ||= new Promise(res => {
      const s = document.createElement('script');
      s.src = 'hw-demo-progress.js';
      s.onload = s.onerror = () => res();
      document.head.appendChild(s);
    });
    return demoLoad;
  }

  // One call for both worlds: the live server, or the local-preview store. Returns the parsed reply or null.
  // `useToken` is the sign-in the progress was saved under, so a save that fires after a sign-out
  // (or after the next student signs in on a shared device) can never land in the wrong account.
  async function request(method, kind, studentId, progress, useToken, keepalive) {
    try {
      if (window.HW_API.isGuest?.() || !studentId) return null;
      if (window.HW_API.isDemoMode()) {
        await loadDemo();
        return window.HW_DEMO_PROGRESS ? window.HW_DEMO_PROGRESS.request(method, kind, studentId, progress) : null;
      }
      const current = window.HW_API.getToken();
      const tok = useToken || current;
      if (!tok || (useToken && useToken !== current) || navigator.onLine === false) return null;
      const res = await fetch(`${window.HW_API.getApiBase()}/api/student/progress/${kind}`, {
        method,
        keepalive: !!keepalive,
        headers: { Authorization: `Bearer ${tok}`, ...(progress ? { 'Content-Type': 'application/json' } : {}) },
        body: progress ? JSON.stringify({ progress }) : undefined,
      });
      const data = await res.json().catch(() => null);
      return res.ok && data?.ok ? data : null;
    } catch { return null; }
  }

  // Uploads what this device has (the server merges) and keeps the merged result as the local cache.
  async function sync(kind, studentId, localKey, legacyKey) {
    const local = readLocal(localKey) || (legacyKey ? readLocal(legacyKey) : null);
    const work = request(local ? 'PUT' : 'GET', kind, studentId, local || undefined).then(data => {
      if (!data?.progress) return local;
      writeLocal(localKey, data.progress);
      return data.progress;
    });
    return Promise.race([work, new Promise(res => setTimeout(() => res(local), SYNC_TIMEOUT_MS))]);
  }

  // Cache on this device right away; send to the server a moment later (one send per burst of saves).
  const pending = {};   // id -> what to send, remembered with the sign-in it was saved under
  async function send(id, keepalive) {
    const p = pending[id];
    if (!p) return;
    delete pending[id];
    clearTimeout(timers[id]);
    delete timers[id];
    const sent = readLocal(p.localKey) || p.stamped;
    const data = await request('PUT', p.kind, p.studentId, sent, p.tok, keepalive);
    // A newer save made while this was uploading must not be replaced by the older merged reply.
    const now = readLocal(p.localKey);
    if (data?.progress && !(now && Number(now.savedAt) > Number(sent.savedAt))) writeLocal(p.localKey, data.progress);
  }
  function save(kind, studentId, localKey, progress) {
    const stamped = { ...progress, savedAt: Date.now() };
    writeLocal(localKey, stamped);
    const id = kind + ':' + studentId;
    clearTimeout(timers[id]);
    const tok = window.HW_API.getToken();
    if (!tok && !window.HW_API.isDemoMode()) { delete pending[id]; return stamped; }   // not signed in: keep it on this device only
    pending[id] = { kind, studentId, localKey, stamped, tok };
    timers[id] = setTimeout(() => send(id), SAVE_DELAY_MS);
    return stamped;
  }
  // Send anything still waiting now (sign-out, closing the tab) instead of after the 3-second pause.
  function flush() {
    for (const id of Object.keys(pending)) send(id, true);
  }
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });

  // At sign-in: upload and merge every kind in the background.
  function syncAll(studentId) {
    for (const kind of Object.keys(window.HW_PROGRESS.keys)) {
      const k = window.HW_PROGRESS.keys[kind];
      sync(kind, studentId, k.local(studentId), k.legacy?.(studentId));
    }
  }

  window.HW_PROGRESS = {
    sync, save, syncAll, flush,
    // where each kind lives on this device (one place, so the game and sign-in agree)
    keys: {
      rhythm_rush: {
        local: id => 'rehearsal-rhythm-rush-prog-v1:' + id,
        legacy: id => 'rehearsal-rhythm-dash-prog-v1:' + id,
      },
      sight_reading: {
        local: id => 'rehearsal-hw-practice-sr:' + id,
        legacy: () => 'rehearsal-hw-practice-sr',
      },
    },
  };
})();
