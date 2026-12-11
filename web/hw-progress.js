'use strict';
/* Rehearsal Online Homework: student progress that follows the student to any device.
   localStorage stays as the offline cache. After sign-in and after saves, the progress is sent to the server
   (PUT /api/student/progress/:kind), which keeps the best of both and sends the merged result back.
   Local preview (demo) uses web/hw-demo-progress.js, loaded only when needed.
   window.HW_PROGRESS = { sync, save, syncAll } */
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
  async function request(method, kind, studentId, progress) {
    try {
      if (window.HW_API.isGuest?.() || !studentId) return null;
      if (window.HW_API.isDemoMode()) {
        await loadDemo();
        return window.HW_DEMO_PROGRESS ? window.HW_DEMO_PROGRESS.request(method, kind, studentId, progress) : null;
      }
      const tok = window.HW_API.getToken();
      if (!tok || navigator.onLine === false) return null;
      const res = await fetch(`${window.HW_API.getApiBase()}/api/student/progress/${kind}`, {
        method,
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
  function save(kind, studentId, localKey, progress) {
    const stamped = { ...progress, savedAt: Date.now() };
    writeLocal(localKey, stamped);
    const id = kind + ':' + studentId;
    clearTimeout(timers[id]);
    timers[id] = setTimeout(async () => {
      const data = await request('PUT', kind, studentId, readLocal(localKey) || stamped);
      if (data?.progress) writeLocal(localKey, data.progress);
    }, SAVE_DELAY_MS);
    return stamped;
  }

  // At sign-in: upload and merge every kind in the background.
  function syncAll(studentId) {
    for (const kind of Object.keys(window.HW_PROGRESS.keys)) {
      const k = window.HW_PROGRESS.keys[kind];
      sync(kind, studentId, k.local(studentId), k.legacy?.(studentId));
    }
  }

  window.HW_PROGRESS = {
    sync, save, syncAll,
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
