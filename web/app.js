'use strict';
/* Rehearsal — classroom display + automation. All data stays on this Mac. */

// ============================================================ helpers
// Shared DOM/string/toast/audio primitives ($, $$, uid, esc, pad, clamp, QS, IS_IOS, toast,
// undoToast, ac, resetAudioEngine, musicOut, metVol, avDelayMs, tone) live in web/core.js.
const TOKEN = QS.get('t') || '';
const CLIENT = uid();
const HAS_SERVER = location.protocol.startsWith('http') && !!TOKEN;
function native(cmd, data = {}) {
  try { window.webkit.messageHandlers.native.postMessage({ cmd, ...data }); return true; } catch { return false; }
}
const IS_NATIVE = !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.native);
const IS_MAC_OS = /Mac/i.test(navigator.platform || navigator.userAgent || '') && !/iPad|iPhone|iPod/.test(navigator.userAgent) && !(navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
// what to call this device in messages ("saved on this iPad")
const DEVICE = IS_NATIVE ? (window.__REHEARSAL_PLATFORM === 'windows' ? 'PC' : 'Mac') : /iPad|iPhone/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'iPad' : 'computer';
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const dateKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
function atTime(date, hhmm) { const d = new Date(date); const [h, m] = (hhmm || '0:0').split(':').map(Number); d.setHours(h || 0, m || 0, 0, 0); return d; }
function fmtHM(hhmm) {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  if (S.settings.use24h) return `${pad(h)}:${pad(m)}`;
  return `${h % 12 || 12}:${pad(m)} ${h >= 12 ? 'PM' : 'AM'}`;
}
function fmtClock(d) {
  const h = d.getHours(), m = d.getMinutes(), s = d.getSeconds();
  const sec = S.settings.showSeconds ? `:${pad(s)}` : '';
  if (S.settings.use24h) return `${pad(h)}:${pad(m)}${sec}`;
  return `${h % 12 || 12}:${pad(m)}${sec}`;
}
function fmtDur(ms) {
  const t = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}
const longDate = d => `${DAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`;
function getPath(o, path) { return path.split('.').reduce((a, k) => (a == null ? a : a[k]), o); }
function setPath(o, path, v) {
  const ks = path.split('.'); const last = ks.pop();
  const t = ks.reduce((a, k) => (a[k] ??= {}), o); t[last] = v;
}

// ============================================================ data
const THEMES = [
  { name: 'Ocean', bg: '#0b3954', accent: '#ffd166', text: '#ffffff' },
  { name: 'Forest', bg: '#1b4332', accent: '#95d5b2', text: '#ffffff' },
  { name: 'Berry', bg: '#6a1b3d', accent: '#ffb3c6', text: '#ffffff' },
  { name: 'Grape', bg: '#3c1f5c', accent: '#f4a261', text: '#ffffff' },
  { name: 'Chalk', bg: '#2f3e36', accent: '#f1fa8c', text: '#f4f4f0' },
  { name: 'Midnight', bg: '#111827', accent: '#60a5fa', text: '#f9fafb' },
  { name: 'Paper', bg: '#f6f1e7', accent: '#d1495b', text: '#1f1f1f' },
  { name: 'Sky', bg: '#e3f2fd', accent: '#1565c0', text: '#0d1b2a' },
  { name: 'Mint', bg: '#e8f8f0', accent: '#0f9d58', text: '#12301f' },
  { name: 'Sunshine', bg: '#fff4cc', accent: '#e76f51', text: '#2b2118' },
];
const SIGNALS = [
  { text: 'Silent', color: '#e63946' },
  { text: 'Whisper', color: '#f4a261' },
  { text: 'Partner talk', color: '#2a9d8f' },
  { text: 'Group work', color: '#3b6cf6' },
  { text: 'Eyes on me', color: '#7b2cbf' },
  { text: 'Raise your hand', color: '#0f9d58' },
];
const BUILTIN_SOUNDS = { chime: 'Chime', bell: 'School bell', ding: 'Ding', fanfare: 'Fanfare', alarm: 'Alarm', gong: 'Gong', none: 'No sound' };
const ACTION_TYPES = {
  message: 'Show a message', timer: 'Start a timer', sound: 'Play a sound',
  musicStart: 'Start music', musicStop: 'Stop music', resource: 'Show a resource',
  warmup: 'Show the Text tab', agenda: 'Go to agenda step', signal: 'Show a signal', clearSignal: 'Clear signal',
};

// Every new class starts with the same look: the Sky colours, the blue Stacked pages background, 85% panels and 20% dimming.
// (Pick any other colours or background in Look. Classes that already exist are never changed.)
function newClass(name = 'New class') {
  return {
    id: uid(), name, subtitle: '', theme: { ...THEMES.find(t => t.name === 'Sky'), image: 'bg:pagesblue', panel: 0.85, dim: 0.2, titleText: '#ffffff', clockText: '#ffffff' },
    agenda: [], warmup: '', resources: [], roster: [], automations: [], points: [{ name: 'Team 1', score: 0 }, { name: 'Team 2', score: 0 }], notes: {},
  };
}
// What a new copy of Rehearsal starts with: a basic music-classroom template to edit or replace.
// No students or files: each teacher adds their own.
function sampleData() {
  const today = dateKey(new Date());
  const music = (name, period, warmup) => Object.assign(newClass(name), {
    subtitle: period,
    hideWarmup: false,
    agenda: [{ text: 'Warm-up', min: 8 }, { text: 'Sight-reading', min: 10 }, { text: 'Rehearsal', min: 25 }, { text: 'Pack up', min: 5 }],
    warmup,
    resources: [
      { id: uid(), title: 'Sight Reading', sight: { mode: 'solfege' } },
      { id: uid(), title: 'Score Practice', score: {} },
      { id: uid(), title: 'Files', filesBrowser: true },
    ],
    screenNotes: {},
  });
  const p1 = music('Choir', 'Period 1', 'Hum a comfortable note, then slide up and down an octave.\nWhat key signature has one sharp?');
  const p2 = music('Band', 'Period 2', 'Assemble your instrument and play your concert B♭ scale.\nHow many beats does a dotted half note get in 4/4?');
  const p3 = music('Orchestra', 'Period 3', 'Tune with the drone, then play a D major scale.\nName the notes of the open strings on your instrument.');
  const p4 = music('General Music', 'Period 4', 'Clap the rhythm on the board.\nWhat is the difference between beat and rhythm?');
  const classes = [p1, p2, p3, p4];
  for (const c of classes) {
    c.automations = [
      { id: uid(), enabled: false, anchor: 'start', offset: 0, action: 'sound', sound: 'chime' },
      { id: uid(), enabled: false, anchor: 'start', offset: 0, action: 'message', text: `Welcome to ${c.name}! Get your music and start the warm-up.`, seconds: 8 },
      { id: uid(), enabled: false, anchor: 'end', offset: 5, action: 'timer', label: 'Pack up', minutes: 4, sound: 'bell', endMessage: 'Instruments and folders away. See you next time!' },
    ];
  }
  // a simple bell schedule: four 50-minute periods (and a shorter early-release day)
  const day = (name, times) => ({ id: uid(), name, periods: classes.map((c, i) => ({ id: uid(), classId: c.id, start: times[i][0], end: times[i][1] })) });
  const tRegular = day('Regular Day', [['08:00', '08:50'], ['08:55', '09:45'], ['09:50', '10:40'], ['10:45', '11:35']]);
  const tEarly = day('Early Release', [['08:00', '08:35'], ['08:40', '09:15'], ['09:20', '09:55'], ['10:00', '10:35']]);
  return {
    version: 1,
    settings: {
      welcome: "Good morning! Find your seat, get your music, and check today's agenda.",
      afterSchool: 'See you tomorrow!', use24h: false, showSeconds: false, hideDockAfter: 0,
      boardPaper: 'staff', rhythmSystem: 'numbers', lastPinned: p1.id,
      dock: { order: [...DOCK_DEFAULT], color: 'light', size: 'm', alpha: 90, labels: true, pos: { mode: 'header' } },
      sim: { on: false, time: '08:58', setAt: 0 }, subInfo: '',
    },
    classes,
    templates: [tRegular, tEarly],
    weekdays: { 0: '', 1: tRegular.id, 2: tRegular.id, 3: tRegular.id, 4: tRegular.id, 5: tRegular.id, 6: '' },
    overrides: {}, calDays: {},
    routines: [],
    events: [],
    files: {},
    fileFolders: [],
    fileTrash: {},
  };
}
function migrate(d) {
  const base = sampleData();
  d.settings = { ...base.settings, ...(d.settings || {}) };
  d.settings.sim = { ...base.settings.sim, ...(d.settings.sim || {}) };
  for (const k of ['classes', 'templates', 'routines', 'events', 'recordings', 'pinnedApps']) if (!Array.isArray(d[k])) d[k] = [];
  // a damaged file can hold blank or odd class entries; drop them so nothing below can throw
  d.classes = d.classes.filter(c => c && typeof c === 'object' && !Array.isArray(c));
  // repair: sight-reading windows pinned before the fix became empty web tabs
  for (const list of Object.values(d.windows || {})) for (const w of list || []) {
    if (w.kind !== 'res' || !w.sr) continue;
    for (const c of d.classes || []) { const r = (c.resources || []).find(x => x.id === w.resId); if (r && !r.url && !r.fileId && !r.sight) { r.sight = w.sr; delete r.url; r.title = (w.sr.mode === 'solfege' ? 'Solfege' : 'Rhythm') + ' reading'; } }
    delete w.sr;
  }
  for (const c of d.classes || []) c.resources = (c.resources || []).filter(r => r.url || r.fileId || r.sight || r.score || r.filesBrowser || r.widget || r.music || r.url === '');
  // live app-window status (editing etc.) never survives a restart
  for (const list of Object.values(d.windows || {})) for (const w of list || []) if (w.kind === 'app') delete w.status;
  // 1.0.8: emoji icons left over from older versions are replaced by the drawn icons (once; you can still type one back in)
  if (!d.settings.drawnIcons) {
    const EMO = /\p{Extended_Pictographic}/u, ic = d.settings.icons || {};
    for (const g of ['dock', 'kind', 'event']) for (const k in ic[g] || {}) if (EMO.test(ic[g][k])) delete ic[g][k];
    for (const c of d.classes || []) for (const r of c.resources || []) if (r.icon && EMO.test(r.icon)) delete r.icon;
    d.settings.drawnIcons = true;
  }
  // grading starts at strictness 25 (a saved overall level is kept for rhythm/pitch)
  d.settings.gradeStrictness ??= 25;
  d.settings.gradeStrictRhythm ??= d.settings.gradeStrictness;
  d.settings.gradeStrictPitch ??= d.settings.gradeStrictness;
  // the playhead now starts Off: switch saved sight-reading and score states that still have the old default (once)
  if (!d.settings.playheadOffDefault) {
    const off = o => { if (o && typeof o === 'object' && o.playhead === 'beat') o.playhead = 'off'; };
    for (const c of d.classes || []) for (const r of c.resources || []) { off(r.sight); off(r.score); }
    for (const list of Object.values(d.windows || {})) for (const w of list || []) { off(w.sight); off(w.score); off(w.sr); }
    d.settings.playheadOffDefault = true;
  }
  for (const k of ['weekdays', 'overrides', 'files', 'fileTrash', 'windows', 'calDays']) if (!d[k] || typeof d[k] !== 'object') d[k] = {};
  if (!Array.isArray(d.fileFolders)) d.fileFolders = [];
  if (d.settings.lastPinned && !d.classes.some(c => c.id === d.settings.lastPinned)) d.settings.lastPinned = '';
  for (const c of d.classes) {
    c.theme ||= { ...THEMES[7] }; c.agenda ||= []; c.resources ||= []; c.roster ||= []; c.automations ||= [];
    c.points ||= [{ name: 'Team 1', score: 0 }, { name: 'Team 2', score: 0 }]; c.notes ||= {}; c.screenNotes ||= {}; c.progress ||= [];
  }
  return d;
}

let S = null;
let IS_FRESH_INSTALL = false;
async function loadData() {
  let d = null;
  if (HAS_SERVER) {
    try {
      const r = await fetch('/api/data', { headers: { 'X-Token': TOKEN } });
      if (r.ok) { const t = await r.text(); if (t.trim()) d = JSON.parse(t); }
    } catch (e) { console.warn(e); }
  }
  if (!d) { try { d = JSON.parse(localStorage.getItem('rehearsal') || 'null'); } catch { } }
  IS_FRESH_INSTALL = !d;
  S = migrate(d || sampleData());
}
let saveTimer = null, savePending = false, saveFailWarned = false;
function save() { clearTimeout(saveTimer); savePending = true; saveTimer = setTimeout(saveNow, 350); }
// Browser version: this copy is what opens next time, so a failed save must not be silent.
// Warn once until a save works again, so typing doesn't bring up a message on every keystroke.
function warnBrowserSaveFailed() {
  if (HAS_SERVER || saveFailWarned) return;
  saveFailWarned = true;
  const backedUp = window.HWSYNC?.state === 'ready';
  toast('Rehearsal couldn’t save your latest changes in this browser (its storage may be full). '
    + (backedUp ? 'They’re still being backed up to your account.' : 'Sign in to back them up to your account.'), 9000);
}
async function saveNow() {
  clearTimeout(saveTimer); savePending = false;
  if (window.__noSave) return;
  const body = JSON.stringify(S);
  try { localStorage.setItem('rehearsal', body); saveFailWarned = false; } catch { warnBrowserSaveFailed(); }
  window.HWSYNC?.changed();   // browser version: back up to the teacher's account (hw-sync.js)
  if (HAS_SERVER) {
    try {
      const r = await fetch('/api/data', { method: 'POST', keepalive: body.length < 60000, headers: { 'X-Token': TOKEN, 'X-Client': CLIENT, 'Content-Type': 'application/json' }, body });
      if (!r.ok) throw new Error('HTTP ' + r.status);
    } catch (e) { toast('Could not save — check disk space or restart Rehearsal.'); return false; }
    return true;
  }
  return !saveFailWarned;
}
function syncPinnedFromSettings() {
  P.pinned = (S.settings.lastPinned && S.classes.some(c => c.id === S.settings.lastPinned)) ? S.settings.lastPinned : null;
}
window.__externalUpdate = async client => { if (client === CLIENT) return; await loadData(); syncPinnedFromSettings(); render(); };
// Closing or switching away within 350 ms of an edit would lose it, so save right away.
function flushSave() { if (savePending) saveNow(); }
window.addEventListener('pagehide', flushSave);
document.addEventListener('visibilitychange', () => { if (document.hidden) flushSave(); });
// Browser version: another tab saved. Take its copy first so this tab can't overwrite it with old data.
window.addEventListener('storage', e => {
  if (HAS_SERVER || e.key !== 'rehearsal' || !e.newValue || !S) return;
  try {
    const hadPending = savePending;
    clearTimeout(saveTimer); savePending = false;
    S = migrate(JSON.parse(e.newValue));
    syncPinnedFromSettings();
    render();
    if (hadPending) toast('Updated from another window.');
  } catch { }
});

// ---------- files (PDFs, images, audio)
// In the Mac app they're stored by the app; in a browser (iPad) they're kept in the browser's own
// database (IndexedDB) on the device, and loaded into memBlobs when Rehearsal opens.
const memBlobs = {}; const blobUrls = {};
let IDB_DB = null;
function idbOpen() {
  return IDB_DB ||= new Promise((res, rej) => {
    const r = indexedDB.open('rehearsal-files', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function idbDo(mode, fn) {
  const db = await idbOpen();
  return new Promise((res, rej) => {
    const tx = db.transaction('files', mode), req = fn(tx.objectStore('files'));
    tx.oncomplete = () => {
      const result = req && req.result;
      // Both startup and Quick View read files, including WebKit's byte fallback.
      res(result?.bytes instanceof Uint8Array ? new Blob([result.bytes], { type: result.type }) : result);
    };
    tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error);
  });
}
async function loadBrowserFiles() {
  if (HAS_SERVER || !window.indexedDB) return;
  try {
    for (const id of Object.keys(S.files)) {
      const b = await idbDo('readonly', st => st.get(id));
      if (b) memBlobs[id] = b;
    }
    navigator.storage?.persist?.();                            // ask the browser not to clear them when space is low
  } catch (e) { console.warn('files', e); }
}
// Adds a file to the Library. With a Library file's id it takes that file's place, wherever it is used.
// Pass { requirePersistent: true } (or replaceId) when callers must know if device storage failed
// without overwriting an existing Library original or pretending the save succeeded.
async function storeFile(file, replaceId, opts) {
  const id = replaceId || uid();
  const mime = file.type || guessMime(file.name);
  const requirePersistent = !!(opts && opts.requirePersistent) || !!replaceId;
  const silentError = !!(opts && opts.silentError);
  if (HAS_SERVER) {
    // The Mac and Windows apps refuse anything over 256 MB: say so instead of the file quietly not appearing.
    if (file.size > 256 * 1024 * 1024) {
      if (!silentError) toast('That file is too big to add (the limit is 256 MB).');
      throw new Error('That file is too big to add (the limit is 256 MB).');
    }
    let r = null;
    try { r = await fetch(`/api/file?id=${id}`, { method: 'POST', headers: { 'X-Token': TOKEN }, body: file }); } catch (e) { }
    if (!r || !r.ok) {
      if (!silentError) toast('Could not add that file. Check disk space and try again.');
      throw new Error('Could not save that file. Check disk space and try again.');
    }
  } else {
    const ab = await file.arrayBuffer();
    const blob = new Blob([ab], { type: mime });
    let stored = false;
    try {
      await idbDo('readwrite', st => st.put(blob, id));
      stored = true;
    } catch (e) {
      let lastErr = e;
      // WebKit/Safari sometimes aborts IndexedDB Blob puts even when raw bytes store cleanly.
      const isQuota = /quota/i.test(String(e?.name || e?.message || ''));
      if (!isQuota) {
        try {
          await idbDo('readwrite', st => st.put({ bytes: new Uint8Array(ab), type: mime }, id));
          stored = true;
        } catch (e2) { lastErr = e2; }
      }
      if (!stored) {
        if (requirePersistent) {
          if (!silentError) toast("Couldn't save this file on this device.");
          const err = new Error("Couldn't save this file on this device. Your browser storage may be full or restricted.");
          err.code = 'STORAGE_FAILED';
          err.cause = lastErr;
          throw err;
        }
        if (!silentError) toast("Couldn't save this file on this device, so it will be gone after you reload.");
      }
    }
    if (stored || !requirePersistent) memBlobs[id] = file;
  }
  if (blobUrls[id]) { URL.revokeObjectURL(blobUrls[id]); delete blobUrls[id]; }
  S.files[id] = { added: Date.now(), ...S.files[id], ...opts?.metadata, name: file.name, mime, size: file.size };
  if (opts?.requirePersistent) {
    // A stored file needs a durable Library entry to be found after a reload.
    if (!await saveNow()) {
      if (!replaceId && !HAS_SERVER) await deleteFile(id);
      const err = new Error('Could not save the Library entry. Download a copy or retry.');
      err.code = 'STORAGE_FAILED';
      throw err;
    }
  } else save();
  return id;
}
// PDF marks are kept per Library file (S.pdfInk[fileId] = { page: [strokes] }), so every tab or window of
// that PDF shows them. "Save copy" stores a new PDF with the marks burned in and opens it next to the original.
function pdfInkOpts(fid, where) {
  return {
    key: fid,
    name: S.files[fid]?.name || 'PDF',
    ink: () => ((S.pdfInk ||= {})[fid] ||= {}),
    saveInk: () => { const m = S.pdfInk?.[fid]; if (m) for (const p of Object.keys(m)) if (!m[p]?.length) delete m[p]; if (m && !Object.keys(m).length) delete S.pdfInk[fid]; save(); },
    saveCopy: async blob => {
      const base = (S.files[fid]?.name || 'PDF').replace(/\.pdf$/i, '');
      const name = `${base} (annotated ${new Date().toLocaleDateString()}).pdf`.replace(/[\/\\:]/g, '-');
      const id = await storeFile(new File([blob], name, { type: 'application/pdf' }));
      if (where.res) {
        const cls = S.classes.find(c => c.resources.includes(where.res));
        if (cls) { const r = { ...JSON.parse(JSON.stringify(where.res)), id: uid(), fileId: id, title: (where.res.title || base) + ' (annotated)', pdf: {} }; cls.resources.splice(cls.resources.indexOf(where.res) + 1, 0, r); P.stageKey = ''; }
        toast(`Saved “${name}” to the Library and added it as a tab next to the original.`, 4500);
      } else if (where.inFiles) {
        toast(`Saved “${name}” to your Files library.`, 4000);
        if (where.onSaved) where.onSaved(id);
      } else { addWindow({ kind: 'file', fileId: id }); toast(`Saved “${name}” to the Library and opened it.`, 4000); }
      save();
    },
  };
}
function guessMime(n) {
  const e = n.split('.').pop().toLowerCase();
  return { pdf: 'application/pdf', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', aac: 'audio/aac', ogg: 'audio/ogg', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', mp4: 'video/mp4', mov: 'video/quicktime' }[e] || 'application/octet-stream';
}
function fileDirectURL(id) {
  const m = S.files[id]; if (!m) return '';
  if (!HAS_SERVER) return memBlobs[id] ? (blobUrls[id] ||= URL.createObjectURL(memBlobs[id])) : '';
  return `/files/${id}?t=${TOKEN}&m=${encodeURIComponent(m.mime)}`;
}
async function fileBlobURL(id) {
  if (blobUrls[id]) return blobUrls[id];
  const m = S.files[id]; if (!m) return '';
  let blob = memBlobs[id];
  if (!blob) { const r = await fetch(fileDirectURL(id)); blob = new Blob([await r.arrayBuffer()], { type: m.mime }); }
  return (blobUrls[id] = URL.createObjectURL(blob));
}
async function deleteFile(id) {
  delete S.files[id]; if (S.pdfInk) delete S.pdfInk[id];
  if (HAS_SERVER) fetch(`/api/file?id=${id}`, { method: 'DELETE', headers: { 'X-Token': TOKEN } });
  else { delete memBlobs[id]; if (blobUrls[id]) URL.revokeObjectURL(blobUrls[id]); delete blobUrls[id]; idbDo('readwrite', st => st.delete(id)).catch(() => { }); }
  save();
}
const audioFiles = () => Object.entries(S.files).filter(([, f]) => f && !f.trashedAt && f.mime?.startsWith('audio/'));
function pickFile(accept, multiple = false) {
  return new Promise(res => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.multiple = multiple;
    i.onchange = () => res([...i.files]); i.click();
  });
}

// ============================================================ time & schedule
function now() {
  const sim = S.settings.sim;
  if (sim && sim.on && sim.setAt) {
    const base = atTime(new Date(sim.setAt), sim.time);
    return new Date(base.getTime() + (Date.now() - sim.setAt));
  }
  return new Date();
}
function templateFor(date) {
  const k = dateKey(date);
  if (k in S.overrides) { const v = S.overrides[k]; return v === 'none' ? null : S.templates.find(t => t.id === v) || null; }
  return S.templates.find(t => t.id === S.weekdays[date.getDay()]) || null;
}
function periodsFor(date) {
  const t = templateFor(date); if (!t) return [];
  return t.periods.filter(p => p.start && p.end && p.start < p.end).map(p => ({
    ...p, startAt: atTime(date, p.start), endAt: atTime(date, p.end), cls: S.classes.find(c => c.id === p.classId) || null,
  })).sort((a, b) => a.startAt - b.startAt);
}
// cls: the class showing (its events + school-wide ones); null = school-wide only; undefined = all
// Repeating events/announcements: e.repeat = '' | 'daily' (school days) | 'weekdays' | 'weekly' | 'biweekly' | 'monthly' | 'yearly',
// from e.date until e.until (optional); e.skip lists days taken out of the series. Old events used e.yearly.
const REPEATS = [['', 'Once'], ['daily', 'Every school day'], ['weekdays', 'Every weekday'], ['weekly', 'Every week'], ['biweekly', 'Every 2 weeks'], ['monthly', 'Every month'], ['yearly', 'Every year']];
const evRepeat = e => e.repeat != null ? e.repeat : (e.yearly ? 'yearly' : '');
const repeatSel = (e, attr) => `<select ${attr} title="Repeat">${REPEATS.map(([v, l]) => `<option value="${v}" ${evRepeat(e) === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
function evOnDay(e, d, k) {
  if (!e.date || (e.skip || []).includes(k)) return false;
  if (e.date === k) return true;
  const r = evRepeat(e);
  if (r === 'yearly') return e.date.slice(5) === k.slice(5) && (!e.until || k <= e.until);   // birthdays: any year
  if (!r || k < e.date || (e.until && k > e.until)) return false;
  const s = parseKey(e.date);
  if (r === 'daily') return !!templateFor(d);
  if (r === 'weekdays') return d.getDay() > 0 && d.getDay() < 6;
  if (r === 'weekly') return d.getDay() === s.getDay();
  if (r === 'biweekly') return d.getDay() === s.getDay() && Math.round((parseKey(k) - s) / 864e5) % 14 === 0;
  if (r === 'monthly') return d.getDate() === s.getDate();
  return false;
}
function eventsOn(date, cls) {
  const k = dateKey(date);
  return S.events.filter(e => evOnDay(e, date, k)
    && (cls === undefined || !e.classes?.length || (cls && e.classes.includes(cls.id))));
}
const evWhere = e => !e.classes?.length ? 'All classes' : e.classes.map(id => S.classes.find(c => c.id === id)?.name).filter(Boolean).join(', ') || 'All classes';
const EVENT_ICON = { birthday: 'ico:birthday', announcement: 'ico:announce', event: 'ico:events' };
const icoCfg = () => (S.settings.icons ||= {});
const iconOn = where => icoCfg().show?.[where] !== false;
const icoSp = v => v && v !== '-' ? IC(v) + ' ' : '';               // icon followed by a space, or nothing
const eventLabel = e => e.kind === 'birthday' ? `Happy Birthday, ${e.title}!` : `${e.title}`;   // plain text: this label is escaped in lists

// ============================================================ present-state
const P = {
  pinned: null,            // class id shown regardless of schedule
  agendaOverride: {},      // ctxKey -> step
  stageSel: {},            // ctxKey -> 'warmup' | resourceId
  lastStageId: null,
  companion: null,
  tour: null,
  fired: new Set(),
  timers: [],              // {id,label,total,endAt,pausedLeft,sound,endMessage,stopMusic,doneAt}
  overlayQ: [], overlay: null,
  signal: null,
  music: null,
  tools: {},               // name -> {x,y}
  ink: { on: false, tool: 'pen', color: '#e63946', size: 4, interact: false },
  inkStore: {},            // ctxKey|stage -> dataURL (kept for the session)
  searchNotice: {},        // winId | 'stage-' + resId -> last browser search query
  layoutKey: '', sideKey: '', stageKey: '',
  lastMove: Date.now(),
};

function context(t) {
  const periods = periodsFor(t);
  const cur = periods.find(p => t >= p.startAt && t < p.endAt && p.cls);
  const next = periods.find(p => p.startAt > t && p.cls);
  const prev = [...periods].reverse().find(p => p.endAt <= t);
  const template = templateFor(t);
  if (P.pinned) {
    const cls = (P.pinned === '__tour_cls' && P.tourSampleCls) || S.classes.find(c => c.id === P.pinned);
    if (cls) return { mode: 'class', cls, period: cur && cur.cls === cls ? cur : null, next, periods, template, key: 'pin:' + cls.id, pinned: true };
  }
  if (cur) return { mode: 'class', cls: cur.cls, period: cur, next, periods, template, key: dateKey(t) + ':' + cur.id };
  if (next) return { mode: prev ? 'between' : 'before', next, prev, periods, template, key: 'between' };
  return { mode: periods.length ? 'after' : 'none', periods, template, key: 'off' };
}
/** Time left in the current step, when the agenda runs by the clock (not after ‹ › moved it by hand). */
function stepTiming(ctx, t, step) {
  const items = ctx.cls.agenda, cur = items[step];
  if (!ctx.period || !cur || !(Number(cur.min) > 0) || ctx.key in P.agendaOverride) return null;
  let before = 0; for (let i = 0; i < step; i++) before += Number(items[i].min) || 0;
  const start = +ctx.period.startAt + before * 60000, len = Number(cur.min) * 60000;
  return { left: Math.max(0, start + len - +t), frac: clamp((+t - start) / len, 0, 1) };
}
function tickStepLeft(ctx, t, step) {
  const li = $('#p-side .agenda li.cur'); if (!li || P.editMode) return;
  const m = li.querySelector('.m'), tm = stepTiming(ctx, t, step);
  if (!m || !tm) { li.querySelector('.ag-prog')?.remove(); return; }
  const sec = Math.ceil(tm.left / 1000);
  m.textContent = sec >= 60 ? `${Math.ceil(sec / 60)} min left` : `${sec} s left`;
  let bar = li.querySelector('.ag-prog');
  if (!bar) { bar = document.createElement('span'); bar.className = 'ag-prog'; bar.innerHTML = '<i></i>'; li.appendChild(bar); }
  bar.firstChild.style.width = (tm.frac * 100).toFixed(1) + '%';
}
function agendaStep(ctx, t) {
  const items = ctx.cls.agenda;
  if (!items.length) return -1;
  if (ctx.key in P.agendaOverride) return clamp(P.agendaOverride[ctx.key], 0, items.length - 1);
  if (ctx.period && items.some(i => i.min > 0)) {
    let el = (t - ctx.period.startAt) / 60000, acc = 0;
    for (let i = 0; i < items.length; i++) { acc += Number(items[i].min) || 0; if (el < acc) return i; }
    return items.length - 1;
  }
  return 0;
}

// ============================================================ sound & music
// Core AudioContext / volume / latency / tone primitives live in web/core.js.
const SYNTH = {
  chime: () => [880, 1108.7, 1318.5].forEach((f, i) => tone(f, i * 0.18, 1.4, 'sine', 0.22)),
  bell: () => [0, 0.55, 1.1].forEach(t => { tone(740, t, 1.4, 'triangle', 0.3); tone(1480, t, 1.0, 'sine', 0.08); }),
  ding: () => { tone(1046.5, 0, 1.2, 'sine', 0.3); tone(2093, 0, 0.6, 'sine', 0.05); },
  fanfare: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, i * 0.16, i === 3 ? 0.9 : 0.2, 'sawtooth', 0.07)),
  alarm: () => { for (let i = 0; i < 8; i++) tone(i % 2 ? 880 : 660, i * 0.22, 0.2, 'square', 0.07); },
  gong: () => { tone(98, 0, 4, 'sine', 0.4); tone(196.5, 0, 3, 'sine', 0.15); tone(294, 0, 2, 'triangle', 0.06); },
  none: () => { },
};
async function playSound(name) {
  if (!name || name === 'none') return;
  try {
    if (ac().state !== 'running') await ac().resume();
    if (name.startsWith('file:')) {
      const a = new Audio(await fileBlobURL(name.slice(5))); a.play().catch(() => { });
    } else (SYNTH[name] || SYNTH.chime)();
  } catch (e) { console.warn(e); }
}
async function startMusic(fileId, volume = 0.7, loop = true) {
  stopMusic(true);
  if (!S.files[fileId]) return;
  const a = new Audio(await fileBlobURL(fileId)); a.loop = loop; a.volume = clamp(volume, 0, 1);
  P.music = a; a.play().catch(() => { });
}
function stopMusic(immediate = false) {
  const a = P.music; if (!a) return; P.music = null;
  if (immediate) { a.pause(); return; }
  const v0 = a.volume; let i = 0;
  const iv = setInterval(() => { i++; a.volume = Math.max(0, v0 * (1 - i / 15)); if (i >= 15) { clearInterval(iv); a.pause(); } }, 100);
}

// ============================================================ automation engine
function fire(a, cls) {
  switch (a.action) {
    case 'message': queueMessage(a.text || '', Number(a.seconds) || 8); break;
    case 'timer': startTimer({ label: a.label || 'Timer', minutes: Number(a.minutes) || 1, sound: a.sound || 'bell', endMessage: a.endMessage || '', stopMusic: !!a.stopMusic }); break;
    case 'sound': playSound(a.sound || 'chime'); break;
    case 'musicStart': if (a.fileId) {
      startMusic(a.fileId, (Number(a.volume) || 70) / 100, a.loop !== false);
      const tok = P.musicTok = uid();
      if (Number(a.minutes) > 0) setTimeout(() => { if (P.musicTok === tok) stopMusic(); }, a.minutes * 60000);
    } break;
    case 'musicStop': stopMusic(); break;
    case 'resource': if (cls && a.resourceId) { const ctx = context(now()); if (ctx.cls === cls) P.stageSel[ctx.key] = a.resourceId; } break;
    case 'warmup': { const ctx = context(now()); if (ctx.cls) P.stageSel[ctx.key] = 'warmup'; break; }
    case 'agenda': { const ctx = context(now()); if (ctx.cls) P.agendaOverride[ctx.key] = Number(a.step) || 0; break; }
    case 'signal': {
      P.signal = { text: a.text || 'Signal', color: a.color || '#e63946' };
      const tok = P.signalTok = uid();
      if (Number(a.minutes) > 0) setTimeout(() => { if (P.signalTok === tok) P.signal = null; }, a.minutes * 60000);
      break;
    }
    case 'clearSignal': P.signal = null; break;
  }
}
function runAutomations(t) {
  const day = dateKey(t), ms = t.getTime();
  const due = (key, at) => { const dt = ms - at; if (dt >= 0 && dt < 30000 && !P.fired.has(key)) { P.fired.add(key); return true; } return false; };
  for (const p of periodsFor(t)) {
    if (!p.cls) continue;
    if (P.pinned && p.cls.id !== P.pinned) continue;
    for (const a of p.cls.automations) {
      if (a.enabled === false) continue;
      const off = (Number(a.offset) || 0) * 60000;
      const at = a.anchor === 'end' ? p.endAt.getTime() - off : p.startAt.getTime() + off;
      if (due(`${day}|${p.id}|${a.id}`, at)) fire(a, p.cls);
    }
  }
  const hasSchool = periodsFor(t).length > 0;
  for (const r of S.routines) {
    if (r.enabled === false || !r.time || !(r.days || []).includes(t.getDay())) continue;
    if (r.schoolDaysOnly && !hasSchool) continue;
    if (due(`${day}|r|${r.id}`, atTime(t, r.time).getTime())) fire(r, context(t).cls);
  }
  for (const e of eventsOn(t, context(t).cls || null)) {
    if (!e.time) continue;
    if (due(`${day}|e|${e.id}`, atTime(t, e.time).getTime())) {
      if (e.kind === 'birthday') { playSound('fanfare'); confetti(); }
      queueMessage(eventLabel(e), 12);
    }
  }
}

// ---------- timers
function startTimer({ label, minutes, sound = 'bell', endMessage = '', stopMusic: sm = false }) {
  const total = minutes * 60000;
  P.timers.push({ id: uid(), label, total, endAt: onClockSecond(Date.now() + total), pausedLeft: null, sound, endMessage, stopMusic: sm, doneAt: 0 });
  renderTimers();
}
// Timers end on one of the clock's whole seconds, so their countdown ticks over together with the clock.
const clockOff = () => now().getTime() - Date.now();
const onClockSecond = ms => { const o = clockOff(); return Math.round((ms + o) / 1000) * 1000 - o; };
function timerLeft(tm) { return tm.pausedLeft != null ? tm.pausedLeft : tm.endAt - Date.now(); }
function tickTimers() {
  let changed = false;
  for (const tm of P.timers) {
    if (!tm.doneAt && tm.pausedLeft == null && timerLeft(tm) <= 0) {
      tm.doneAt = Date.now();
      changed = true;
      if (!tm.muted) playSound(tm.sound);
      if (tm.stopMusic) stopMusic();
      if (tm.endMessage) queueMessage(tm.endMessage, 8);
    }
  }
  if (changed) renderTimers(); else updateTimers();
}
function ringSVG(frac) {
  const r = 26, c = 2 * Math.PI * r;
  return `<svg class="ring" viewBox="0 0 64 64"><circle cx="32" cy="32" r="${r}" fill="none" stroke="currentColor" stroke-opacity=".2" stroke-width="7"/>
  <circle cx="32" cy="32" r="${r}" fill="none" stroke="var(--accent)" stroke-width="7" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - frac)}" transform="rotate(-90 32 32)"/></svg>`;
}
function renderTimers() {
  const el = $('#p-timers'); if (!el) return;
  const hasFull = P.timers.some(t => t.full);
  el.classList.toggle('has-full', hasFull);
  el.innerHTML = P.timers.map(tm => {
    const isFull = !!tm.full;
    const isFloat = !isFull && tm.x != null && tm.y != null;
    const sty = isFloat
      ? `left:${Math.round(tm.x)}px;top:${Math.round(tm.y)}px;${tm.w ? `width:${Math.round(tm.w)}px;` : ''}${tm.h ? `height:${Math.round(tm.h)}px;` : ''}`
      : '';
    const paused = !tm.doneAt && tm.pausedLeft != null;
    const muted = tm.muted || tm.sound === 'none';
    return `<div class="p-timer ${paused ? 'paused' : ''} ${isFloat ? 'floating' : ''} ${isFull ? 'full' : ''}" data-tid="${tm.id}" data-tdrag="${tm.id}" style="${sty}">
      <div class="tm-bar">
        <div class="tm-title-col">
          <div class="tl"><span class="tl-txt">${esc(tm.label)}</span><span class="tl-paused" ${paused ? '' : 'hidden'}>Paused</span></div>
          <button class="tm-end" data-action="timer-x" data-id="${tm.id}" title="End timer" aria-label="End timer">End</button>
        </div>
        <div class="tm-win-acts">
          <button data-action="timer-full" data-id="${tm.id}" class="${isFull ? 'on' : ''}" title="${isFull ? 'Restore timer size' : 'Maximize timer'}" aria-label="${isFull ? 'Restore timer size' : 'Maximize timer'}">${IC(isFull ? 'ico:restore' : 'ico:maximize')}</button>
        </div>
      </div>
      <div class="tm-body">
        <span class="ringwrap"></span>
        <div class="tv"></div>
      </div>
      <div class="tm-ctrls">
        ${tm.doneAt
          ? `<button data-action="timer-x" data-id="${tm.id}" class="on" title="Dismiss finished timer">${IC('ico:check')} Dismiss</button>
             <button data-action="timer-add" data-id="${tm.id}" title="Add a minute">${isFull ? '+1 min' : '+1'}</button>`
          : `<button data-action="timer-pause" data-id="${tm.id}" class="${paused ? 'on' : ''}" title="${paused ? 'Resume timer' : 'Pause timer'}" aria-label="${paused ? 'Resume timer' : 'Pause timer'}">${IC(paused ? 'ico:play' : 'ico:pause')}${isFull ? `<span>${paused ? 'Resume' : 'Pause'}</span>` : ''}</button>
             <button data-action="timer-add" data-id="${tm.id}" title="Add a minute">${isFull ? '+1 min' : '+1'}</button>
             <button data-action="timer-mute" data-id="${tm.id}" class="${muted ? 'on' : ''}" title="${tm.muted ? 'Sound off: click to turn the end sound back on' : 'Mute the end sound'}" aria-label="Toggle timer sound">${IC(muted ? 'ico:mute' : 'ico:bell')}${isFull ? `<span>${muted ? 'Muted' : 'Sound'}</span>` : ''}</button>`}
      </div>
      ${isFull ? '' : `<div class="tm-rs" data-tresize="${tm.id}" title="Drag corner to resize timer"></div>`}
    </div>`;
  }).join('');
  updateTimers();
}
function updateTimers() {
  for (const tm of P.timers) {
    const el = $(`.p-timer[data-tid="${tm.id}"]`); if (!el) continue;
    const left = timerLeft(tm), paused = !tm.doneAt && tm.pausedLeft != null;
    el.querySelector('.tv').textContent = tm.doneAt ? "Time's up!" : fmtDur(left);
    el.querySelector('.ringwrap').innerHTML = ringSVG(tm.doneAt ? 0 : clamp(left / tm.total, 0, 1));
    el.classList.toggle('warn', !tm.doneAt && !paused && left < 10000);
    el.classList.toggle('done', !!tm.doneAt);
    el.classList.toggle('paused', paused);
    const pb = el.querySelector('[data-action="timer-pause"]');
    if (pb) {
      pb.classList.toggle('on', paused);
      pb.title = pb.ariaLabel = paused ? 'Resume timer' : 'Pause timer';
      const want = (paused ? 'ico:play' : 'ico:pause') + (tm.full ? ':full' : '');
      if (pb.dataset.ic !== want) {
        pb.dataset.ic = want;
        pb.innerHTML = IC(paused ? 'ico:play' : 'ico:pause') + (tm.full ? `<span>${paused ? 'Resume' : 'Pause'}</span>` : '');
      }
    }
    const pl = el.querySelector('.tl-paused'); if (pl) pl.hidden = !paused;
  }
}

// ---------- overlay messages
function queueMessage(text, seconds = 8) { if (!text) return; P.overlayQ.push({ text, until: 0, seconds }); }
function tickOverlay() {
  const el = $('#p-overlay'); if (!el) return;
  if (P.overlay && Date.now() > P.overlay.until) { P.overlay = null; el.classList.remove('on'); el.innerHTML = ''; }
  if (!P.overlay && P.overlayQ.length) {
    P.overlay = P.overlayQ.shift(); P.overlay.until = Date.now() + P.overlay.seconds * 1000;
    el.innerHTML = `<div class="p-msg"><button type="button" class="pop-x msg-x" data-action="overlay-dismiss" aria-label="Dismiss" title="Dismiss">×</button>${esc(P.overlay.text)}<div class="sub">click to dismiss</div></div>`;
    el.classList.add('on');
  }
}
function confetti() {
  const host = $('.present'); if (!host) return;
  const box = document.createElement('div'); box.className = 'confetti';
  const colors = ['#ffd166', '#ef476f', '#06d6a0', '#118ab2', '#f78c6b', '#c77dff'];
  for (let i = 0; i < 120; i++) {
    const p = document.createElement('i');
    p.style.left = Math.random() * 100 + '%'; p.style.background = colors[i % colors.length];
    p.style.animationDuration = 2.5 + Math.random() * 2.5 + 's'; p.style.animationDelay = Math.random() * 1.2 + 's';
    box.appendChild(p);
  }
  host.appendChild(box); setTimeout(() => box.remove(), 7000);
}

// ============================================================ embeds
function embedURL(raw) {
  let u; try { u = new URL(raw); } catch { return raw; }
  const h = u.hostname.replace(/^www\./, '');
  const m = (re) => u.pathname.match(re);
  if (h === 'youtube.com' || h === 'm.youtube.com') {
    const v = u.searchParams.get('v'); if (v) return `https://www.youtube.com/embed/${v}?rel=0`;
    const s = m(/^\/shorts\/([\w-]+)/); if (s) return `https://www.youtube.com/embed/${s[1]}?rel=0`;
  }
  if (h === 'youtu.be') return `https://www.youtube.com/embed/${u.pathname.slice(1)}?rel=0`;
  if (h === 'docs.google.com') {
    let r;
    if ((r = m(/^\/presentation\/(?:u\/\d+\/)?d\/([\w-]+)/))) return `https://docs.google.com/presentation/d/${r[1]}/embed?start=false&loop=false&rm=minimal`;
    if ((r = m(/^\/document\/(?:u\/\d+\/)?d\/([\w-]+)/))) return `https://docs.google.com/document/d/${r[1]}/preview`;
    if ((r = m(/^\/spreadsheets\/(?:u\/\d+\/)?d\/([\w-]+)/))) return `https://docs.google.com/spreadsheets/d/${r[1]}/preview`;
    if ((r = m(/^\/forms\/(?:u\/\d+\/)?d\/(e\/)?([\w-]+)/))) return `https://docs.google.com/forms/d/${r[1] || ''}${r[2]}/viewform?embedded=true`;
    if ((r = m(/^\/drawings\/(?:u\/\d+\/)?d\/([\w-]+)/))) return `https://docs.google.com/drawings/d/${r[1]}/preview`;
  }
  if (h === 'drive.google.com') {
    let r;
    if ((r = m(/\/file\/(?:u\/\d+\/)?d\/([\w-]+)/))) return `https://drive.google.com/file/d/${r[1]}/preview`;
    if ((r = m(/\/folders\/([\w-]+)/))) return `https://drive.google.com/embeddedfolderview?id=${r[1]}#grid`;
  }
  if (h === 'canva.com' && u.pathname.includes('/design/')) {
    const base = u.pathname.replace(/\/(edit|view|watch).*$/, '/view'); return `https://www.canva.com${base}?embed`;
  }
  if (h === 'vimeo.com') { const r = m(/^\/(\d+)/); if (r) return `https://player.vimeo.com/video/${r[1]}`; }
  return raw;
}
function editURL(raw) {
  // Slides/Docs in edit view (lets you present + click through) instead of the embed player
  return raw.replace(/\/(embed|preview|present)(\?.*)?$/, '/edit');
}
function slidesPresentURL(raw) {
  const m = String(raw || '').match(/docs\.google\.com\/presentation\/(?:u\/\d+\/)?d\/([\w-]+)/);
  return m ? `https://docs.google.com/presentation/d/${m[1]}/preview?rm=minimal` : embedURL(raw);
}
function autoNativeWeb(raw) {
  if (!IS_NATIVE || !raw) return false;
  try {
    const u = new URL(raw), h = u.hostname.toLowerCase(), p = u.pathname.toLowerCase();
    // Simple lightweight embeds stay Embedded so drawing works immediately without switching:
    if (h === 'docs.google.com' && p.startsWith('/presentation/') && /\/(embed|preview)(\/|$)/.test(p)) return false;
    if ((h === 'www.youtube.com' || h === 'youtube.com' || h === 'www.youtube-nocookie.com') && p.startsWith('/embed/')) return false;
    if (h === 'player.vimeo.com') return false;
    // Google Workspace, Google Search, sign-in/SSO, classroom/music apps, and major sites default to Full browser:
    if (/(^|\.)(google\.com|youtube\.com|youtu\.be|microsoft\.com|office\.com|live\.com|onedrive\.live\.com|notion\.so|canva\.com|flat\.io|noteflight\.com|musescore\.com|sightreadingfactory\.com|smartmusic\.com|makemusic\.com|kahoot\.it|kahoot\.com|quizlet\.com|gimkit\.com|blooket\.com|instructure\.com|schoology\.com|clever\.com|classlink\.com|github\.com|spotify\.com|apple\.com)$/.test(h)) return true;
    return true;
  } catch {
    return true;
  }
}
function isNativeWeb(r) {
  if (!IS_NATIVE || !r) return false;
  if (r.markupMode) return false;
  if (resKind(r) === 'slides' && r.mode === 'present') return false;
  if (r.native != null) return !!r.native;
  return autoNativeWeb(r.url);
}
function resTargetURL(r, raw) {
  const u = raw ?? r?.url ?? '';
  if (!u) return '';
  if (resKind({ url: u }) === 'slides' && r?.mode === 'present') return slidesPresentURL(u);
  if (r?.mode === 'edit') return editURL(embedURL(u));
  if (isNativeWeb({ ...r, url: u })) return resKind({ url: u }) === 'slides' ? editURL(u) : u;
  return embedURL(u);
}
function kindIcon(k) { return icoCfg().kind?.[k] ?? KIND_ICON[k] ?? 'ico:attach'; }
function resIcon(r) { return r.icon || kindIcon(resKind(r)); }
function tabIcon(r) { return iconOn('tabs') ? icoSp(resIcon(r)) : ''; }
function resKind(r) {
  if (r.filesBrowser) return 'files';
  if (r.music) return r.music.kind;
  if (r.widget) return r.widget.kind;               // a pinned calendar / progress tracker              // a pinned tuner / metronome
  if (r.sight) return 'sight';
  if (r.score) return 'score';
  if (r.fileId) { const f = S.files[r.fileId]; return f ? (f.mime.startsWith('image/') ? 'image' : f.mime === 'application/pdf' ? 'pdf' : f.mime.startsWith('video/') ? 'video' : f.mime.startsWith('audio/') ? 'audio' : 'file') : 'missing'; }
  const u = r.url || '';
  if (/docs\.google\.com\/presentation/.test(u)) return 'slides';
  if (/docs\.google\.com\/document/.test(u)) return 'doc';
  if (/docs\.google\.com\/spreadsheets/.test(u)) return 'sheet';
  if (/docs\.google\.com\/forms/.test(u)) return 'form';
  if (/drive\.google\.com/.test(u)) return 'drive';
  if (/youtu/.test(u)) return 'youtube';
  if (/canva\.com/.test(u)) return 'canva';
  return 'web';
}
const KIND_ICON = { files: 'ico:folder', cal: 'ico:events', prog: 'ico:gauge', points: 'ico:points', random: 'ico:random', draw: 'ico:board', note: 'ico:warmup', tuner: 'ico:tuner', metro: 'ico:metro', sight: 'ico:sight', score: 'ico:score', slides: 'ico:slides', doc: 'ico:doc', sheet: 'ico:sheet', form: 'ico:form', drive: 'ico:folder', youtube: 'ico:youtube', canva: 'ico:look', web: 'ico:web', pdf: 'ico:file', image: 'ico:image', video: 'ico:video', audio: 'ico:audio', file: 'ico:attach', missing: 'ico:warn' };
const isGoogle = r => /google\.com/.test(r.url || '');

// ============================================================ render root
let VIEW = QS.get('view') === 'edit' ? 'edit' : 'present';
let TAB = 'classes';
let SEL_CLASS = null;
const app = () => $('#app');
function render() {
  document.body.classList.toggle('presenting', VIEW === 'present');
  if (VIEW === 'present') renderPresent(); else { renderEditor(); syncNative(); }
}
function stopMusicHosts() {
  if (typeof srStop === 'function') srStop();
  if (typeof spStop === 'function') spStop();
  if (typeof GR !== 'undefined' && (GR.on || GR.starting) && typeof grStop === 'function') grStop(false);
}
// A grade report left open for a window that is closing would point at music that is gone.
function dropGradeCard(winEl) {
  const card = document.getElementById('gr-card'); if (!card) return;
  const h = typeof GR !== 'undefined' ? GR.host : null;
  if (!h || !h.isConnected || (winEl && winEl.contains(h))) card.remove();
}
function stopAllPresentAudio(opts = {}) {
  const root = opts.root || document;
  if (opts.stageOnly) {
    stopMusicHosts();
    fbStopAudio();
    if (root && root !== document) {
      if (typeof MET !== 'undefined' && MET.id && root.querySelector(`[data-mu-win="${MET.id}"]`) && typeof metStop === 'function') metStop();
      if (typeof MU_TUNER !== 'undefined' && MU_TUNER.id && root.querySelector(`[data-mu-win="${MU_TUNER.id}"]`) && typeof muTunerStop === 'function') muTunerStop();
      if (typeof MU_DRONE !== 'undefined' && MU_DRONE.id && root.querySelector(`[data-mu-win="${MU_DRONE.id}"]`) && typeof muDroneStop === 'function') muDroneStop(0);
      if (typeof PIANO_SEQ !== 'undefined' && PIANO_SEQ.host && root.contains(PIANO_SEQ.host) && typeof pianoSeqStop === 'function') pianoSeqStop();
      if (root.querySelector('[data-wg="bandscales"]') && typeof BAND_SCALES !== 'undefined') BAND_SCALES.stopAll();
      if (root.querySelector('[data-wg="vocabgames"]') && typeof VOCAB_GAMES !== 'undefined') VOCAB_GAMES.stopAll();
    }
  } else if (opts.closing) {
    const c = opts.closing, r = winRes(c);
    if (c.kind === 'rec') { closePlayer(); if (REC.meter) recMeter(false); }
    if (c.kind === 'files' || (c.kind === 'res' && r?.filesBrowser)) fbStopAudio();
    if ((c.kind === 'piano' || r?.widget?.kind === 'piano') && typeof pianoSeqStop === 'function') pianoSeqStop();
    if ((c.kind === 'bandscales' || r?.widget?.kind === 'bandscales') && typeof BAND_SCALES !== 'undefined') BAND_SCALES.stopAll();
    if ((c.kind === 'vocabgames' || r?.widget?.kind === 'vocabgames') && typeof VOCAB_GAMES !== 'undefined') VOCAB_GAMES.stopAll();
    if ((c.kind === 'metro' || r?.music?.kind === 'metro') && typeof metStop === 'function') metStop();
    if ((c.kind === 'tuner' || r?.music?.kind === 'tuner')) {
      if (typeof muTunerStop === 'function') muTunerStop();
      if (typeof muDroneStop === 'function') muDroneStop(0);
    }
    if (['score', 'sight', 'res', 'files', 'scan'].includes(c.kind)) { stopMusicHosts(); dropGradeCard(document.querySelector(`.win[data-win="${c.id}"]`)); }
  } else {
    stopMusicHosts();
    try { if (typeof metStop === 'function') metStop(); } catch { }
    try { if (typeof muTunerStop === 'function') muTunerStop(); } catch { }
    try { if (typeof muDroneStop === 'function') muDroneStop(0); } catch { }
    try { if (typeof pianoSeqStop === 'function') pianoSeqStop(); } catch { }
    if (typeof noiseStop === 'function') noiseStop();
    if (REC.state === 'rec' || REC.state === 'countin') recStop();
    if (REC.meter) recMeter(false);
    if (opts.keepReview && REC.state === 'review') PLAY.au?.pause();
    else closePlayer();
    fbStopAudio();
    if (typeof BAND_AUDIO !== 'undefined') BAND_AUDIO.stopAll();
    if (typeof BAND_SCALES !== 'undefined') BAND_SCALES.stopAll();
    if (typeof VOCAB_GAMES !== 'undefined') VOCAB_GAMES.stopAll();
  }
  root?.querySelectorAll('.aud-host, .aud-player').forEach(el => { try { el.__audCleanup?.(); } catch { } });
}
function onClassSwitched() {
  stopAllPresentAudio({ stageOnly: true });
  refreshWidgets('random');
  refreshWidgets('points');
  refreshWidgets('cal');
  refreshWidgets('prog');
}
function go(view) {
  if (VIEW === 'present' && view !== 'present') { saveInk(); undockStageApp(false); stopAllPresentAudio({ keepReview: true }); }
  VIEW = view; P.dockNear = Date.now(); P.winMenu = false; P.gamesMenu = false; $('#games-menu')?.remove(); P.webModeMenu = null; $('#web-mode-menu')?.remove(); P.clipOpen = false; $('#clip-panel')?.remove(); P.iconsOpen = false; $('#icons-panel')?.remove(); P.sideCfgOpen = false; $('#side-cfg-panel')?.remove();
  if (view === 'present') { window.RESOURCES?.pauseScan(); P.layoutKey = P.sideKey = P.stageKey = ''; } else { document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#ffffff'); }
  render();
}

// ============================================================ PRESENT
function renderPresent() {
  app().innerHTML = `<div class="present" id="present">
    <div class="p-bg" id="p-bg"></div>
    <div class="p-companion" id="p-companion"></div>
    <div class="p-signal" id="p-signal" data-action="signal-clear" title="Click to clear"></div>
    <header class="p-head"><div class="p-title" id="p-title"></div><nav class="p-dock" id="p-dock"></nav><div class="p-clock" id="p-clock"></div><button type="button" class="p-fs-btn" id="p-fs-btn" data-action="fullscreen" title="Full screen (F)" aria-label="Full screen">${IC('ico:fullscreen')}</button><div class="p-progress"><div id="p-bar"></div></div></header>
    <div class="p-body" id="p-body"></div>
    <div class="p-wins" id="p-wins"></div>
    <div class="ink" id="ink"></div>
    <div id="win-menu-host"></div>
    <div class="p-timers" id="p-timers"></div>
    <div class="p-overlay" id="p-overlay" data-action="overlay-dismiss"></div>
    <div id="p-tools"></div>
  </div>`;
  P.layoutKey = P.sideKey = P.stageKey = ''; WIN.key = null; WIN.sig = '';
  setupInk();
  renderTimers(); renderTools(); tick(); renderDock(); syncFsBtn();
  // The header's title and clock change width (Edit adds time fields, the class name changes…):
  // re-fit the toolbar so ⋯ never gets pushed out of reach
  let fitQueued = false;
  const refit = new ResizeObserver(() => { if (fitQueued) return; fitQueued = true; requestAnimationFrame(() => { fitQueued = false; fitDock(); }); });
  ['#p-title', '#p-clock'].forEach(s => { const el = $(s); if (el) refit.observe(el); });
}
function hexA(hex, a) {
  const h = (hex || '#000000').replace('#', ''), n = parseInt(h.length === 3 ? h.replace(/./g, c => c + c) : h, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}
// Built-in backgrounds shipped with the app (web/backgrounds/*.svg). A class stores one as "bg:risers".
// The keys are saved in teachers' classes, so never rename or remove one (letters a to z only).
const BACKGROUNDS = [
  ['Simple', [['pagesblue', 'Stacked pages, blue'], ['pages', 'Stacked pages, purple'], ['waves', 'Waves'], ['rings', 'Sound rings'], ['soundwave', 'Sound wave'], ['spotlight', 'Spotlight'], ['sunset', 'Sunset']]],
  ['Choir, band and orchestra', [['voices', 'Voices'], ['strings', 'Strings'], ['piano', 'Piano'], ['seating', 'Seating plan'], ['downbeat', 'Downbeat'], ['risers', 'Risers']]],
  ['Music notes', [['melody', 'Ode to Joy'], ['clef', 'Clefs'], ['tiles', 'Music tiles'], ['staff', 'Staff'], ['notes', 'Notes'], ['keys', 'Piano keys']]],
];
// The picker, shared by the Look panel and Setup. `action` is what a click runs.
function backgroundsHTML(current, action) {
  return `<span class="lp-lbl">Rehearsal backgrounds</span>${BACKGROUNDS.map(([group, list]) => `<span class="lp-lbl lp-grp">${group}</span>${list.map(([k, n]) => `<button type="button" class="lp-bg ${current === 'bg:' + k ? 'on' : ''}" data-action="${action}" data-bg="${k}" title="${n}" aria-label="${n}" style="background-image:url(backgrounds/${k}.svg)"></button>`).join('')}`).join('')}`;
}
function themeImgURL(img) {
  if (!img) return '';
  if (img.startsWith('file:')) return fileDirectURL(img.slice(5));
  if (img.startsWith('bg:')) return `backgrounds/${img.slice(3).replace(/[^a-z]/g, '')}.svg`;
  return img;
}
function applyTheme(el, theme) {
  const th = theme || THEMES[0];
  const imgUrl = th.image ? themeImgURL(th.image) : '';
  const sig = `${th.bg}|${th.accent}|${th.text || '#fff'}|${th.titleText || ''}|${th.clockText || ''}|${th.panel ?? ''}|${th.sideLinked ?? ''}|${th.sideFont ?? ''}|${th.sidePanel ?? ''}|${th.dim ?? 0.25}|${imgUrl}`;
  if (el._themeSig === sig) return;
  el._themeSig = sig;
  // panel opacity: panels take the class background colour at the chosen strength (default = light tint)
  if (th.panel != null) { el.style.setProperty('--card', hexA(th.bg, th.panel)); el.style.setProperty('--panel-blur', th.panel > 0.4 ? '0px' : '8px'); }
  else { el.style.removeProperty('--card'); el.style.removeProperty('--panel-blur'); }
  el.classList.toggle('panel-blur', th.panel != null && th.panel <= 0.4);
  // side panel: its own text size and background strength, unless linked to the other panels
  if (th.sideLinked === false) {
    el.style.setProperty('--side-fs', (th.sideFont ?? 1) + 'em');
    el.style.setProperty('--side-card', hexA(th.bg, th.sidePanel ?? th.panel ?? 0.1));
  } else { el.style.removeProperty('--side-fs'); el.style.removeProperty('--side-card'); }
  el.style.setProperty('--bg', th.bg); el.style.setProperty('--accent', th.accent); el.style.setProperty('--text', th.text || '#fff');
  if (th.titleText) el.style.setProperty('--title-text', th.titleText); else el.style.removeProperty('--title-text');
  if (th.clockText) el.style.setProperty('--clock-text', th.clockText); else el.style.removeProperty('--clock-text');
  if (!IS_NATIVE && el.id === 'present' && document.documentElement.dataset.bg !== th.bg) {   // browser: page edges and Safari's bar match the class
    document.documentElement.dataset.bg = th.bg; document.documentElement.style.backgroundColor = th.bg;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', th.bg);
  }
  const bg = el.querySelector('#p-bg') || el;
  const dim = th.dim ?? 0.25;
  bg.style.backgroundImage = th.image ? `linear-gradient(rgba(0,0,0,${dim}),rgba(0,0,0,${dim})), url("${themeImgURL(th.image)}")` : '';
}
// ============================================================ toolbar (dock) (moved to web/dock.js)
// ============================================================ Present screen: companion bar, tick, layout

function compAppsCombined() {
  const live = P.lastApps || [], out = [], seen = new Set();
  for (const p of pinnedApps()) {
    const k = appKey(p); if (!k || seen.has(k)) continue;
    seen.add(k);
    const m = live.find(w => appKey(w) === k);
    out.push(m ? { ...p, ...m, appIcon: m.appIcon || p.appIcon, preview: m.preview || p.preview, pinned: true } : { ...p, pinned: true });
  }
  for (const w of live) {
    const k = appKey(w); if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push({ ...w, pinned: false });
  }
  return out;
}
function renderCompanionBar(ctx, t) {
  const el = $('#p-companion'); if (!el) return;
  const grip = '<div class="comp-grip" aria-hidden="true"></div>';
  if (P.compAppsOpen) {
    const items = compAppsCombined();
    const cur = P.companion?.appName ? { app: P.companion.appName, bundleId: P.companion.bundleId || '' } : null;
    const curPin = cur && isAppPinned(cur);
    const cards = items.length ? items.map(a => {
      const k = appKey(a), sub = a.title && a.title !== a.app ? a.title : '';
      return `<div class="comp-app-card ${a.pinned ? 'is-pinned' : ''}">
        <button class="comp-app-go" data-action="comp-app-switch" data-key="${esc(k)}" title="${esc(a.app + (sub ? ' — ' + sub : ''))}">
          ${a.preview ? `<div class="comp-app-thumb has-prev"><img src="${a.preview}" alt="">${a.appIcon ? `<img class="comp-app-badge" src="${a.appIcon}" alt="">` : ''}</div>`
            : `<div class="comp-app-thumb no-prev">${a.appIcon ? `<img class="comp-app-ic" src="${a.appIcon}" alt="">` : IC('ico:app')}</div>`}
          <span class="comp-app-name">${esc(a.app || 'App')}</span>
        </button>
        <button class="comp-app-pin ${a.pinned ? 'on' : ''}" data-action="comp-app-pin" data-key="${esc(k)}" title="${a.pinned ? 'Unpin app' : 'Pin app'}">${IC('ico:pin')}</button>
      </div>`;
    }).join('') : '<div class="comp-apps-empty">No other open apps found.</div>';
    const html = `<div class="comp-apps-panel">
      <div class="comp-apps-head">
        <button class="comp-back sm" data-action="companion-exit" title="Return to Rehearsal">↩ Rehearsal</button>
        <span class="comp-apps-title">Apps</span>
        ${cur ? `<button class="comp-cur-pin ${curPin ? 'on' : ''}" data-action="comp-pin-cur" title="${curPin ? 'Unpin current app' : 'Pin current app'}">${IC('ico:pin')} <span>${curPin ? 'Pinned' : 'Pin ' + esc(cur.app)}</span></button>` : ''}
        <span class="comp-spacer"></span>
        <button class="comp-icon-btn" data-action="comp-apps-refresh" title="Refresh previews">${IC('ico:reload')}</button>
        <button class="comp-icon-btn" data-action="comp-apps-close" title="Close">${IC('ico:close')}</button>
      </div>
      <div class="comp-apps-strip">${cards}</div>
    </div>${grip}`;
    setHTML('#p-companion', html);
    return;
  }
  let clsName = `${DAYS_SHORT[t.getDay()]}, ${MONTHS[t.getMonth()].slice(0, 3)} ${t.getDate()}`, leftTxt = '';
  let agItems = [], curStep = 0;
  if (ctx.mode === 'class' && ctx.cls) {
    clsName = ctx.cls.name || 'Class';
    curStep = agendaStep(ctx, t);
    const ag = ctx.cls.agenda || [];
    for (let i = curStep; i < Math.min(ag.length, curStep + 5); i++) {
      if (ag[i]?.text) agItems.push({ idx: i, text: ag[i].text, min: ag[i].min || 0, isNow: i === curStep, offset: i - curStep });
    }
    if (ctx.period) leftTxt = `${fmtDur(ctx.period.endAt - t)} left`;
  } else if (ctx.next) {
    clsName = ctx.next.cls.name || 'Next class';
    agItems.push({ idx: 0, text: `Starts ${fmtHM(ctx.next.start)}`, min: 0, isNow: true, offset: 0 });
    leftTxt = `in ${fmtDur(ctx.next.startAt - t)}`;
  }
  const timers = P.timers.filter(x => !x.doneAt).slice(0, 2).map((tm, idx) => {
    const rem = timerLeft(tm), paused = tm.pausedLeft != null;
    return `<button type="button" class="comp-timer ${idx > 0 ? 'extra' : ''} ${paused ? 'paused' : ''}" data-action="timer-pause" data-id="${tm.id}" title="${paused ? 'Click to resume timer' : 'Click to pause timer'}">${paused ? '⏸' : '⏱'} ${fmtDur(rem)}</button>`;
  }).join('');
  const quickTimerBtn = !P.timers.some(x => !x.doneAt) ? `<button type="button" class="comp-timer-add" data-action="comp-quick-timer" title="Start a quick 2-minute timer">+2m</button>` : '';
  const sig = P.signal ? `<button type="button" class="comp-sig" data-action="signal-clear" style="background:${P.signal.color}" title="Click to clear signal">${esc(P.signal.text)} ×</button>` : '';
  const pins = pinnedApps();
  const hasAgendaNav = ctx.mode === 'class' && (ctx.cls?.agenda?.length || 0) > 1;
  const agendaHTML = agItems.length
    ? agItems.map(it => {
        const clsTier = it.offset === 0 ? 'comp-ag-now' : it.offset === 1 ? 'comp-ag-next1' : it.offset === 2 ? 'comp-ag-next2' : it.offset === 3 ? 'comp-ag-next3' : 'comp-ag-next4';
        const badge = it.offset === 0 ? '<span class="comp-now-tag">NOW</span>' : it.offset === 1 ? '<span class="comp-next-tag">NEXT</span>' : `<span class="comp-num-tag">${it.idx + 1}.</span>`;
        return `<div class="comp-ag-line ${clsTier}" title="${esc(it.text)}">${badge}<span class="comp-ag-txt">${it.offset <= 1 ? `${it.idx + 1}. ` : ''}${esc(it.text)}</span>${it.min ? `<span class="comp-ag-min">${it.min}m</span>` : ''}</div>`;
      }).join('')
    : `<div class="comp-ag-line comp-ag-now comp-ag-empty"><span class="comp-ag-txt">No agenda items for ${esc(clsName)}</span></div>`;
  const html = `<div class="comp-row1">
      <button class="comp-back" data-action="companion-exit" title="Return to Rehearsal">↩ <span class="comp-back-full">Rehearsal</span><span class="comp-back-short">Back</span></button>
      <button class="comp-apps-btn" data-action="comp-apps-toggle" title="Switch or pin External Apps">${IC('ico:app')}<span class="comp-apps-lbl">Apps</span>${pins.length ? `<span class="comp-cnt">${pins.length}</span>` : ''}</button>
      <span class="comp-cls" title="${esc(clsName)}">${esc(clsName)}</span>
      <div class="comp-meta">${timers}${quickTimerBtn}${sig}<span class="comp-clock">${fmtClock(t)}</span>${leftTxt ? `<span class="comp-left-t">${esc(leftTxt)}</span>` : ''}</div>
    </div>
    <div class="comp-agenda">
      <div class="comp-agenda-list">${agendaHTML}</div>
      ${hasAgendaNav ? `<div class="comp-ag-nav"><button data-action="agenda-prev" title="Previous agenda step">‹</button><button data-action="agenda-next" title="Next agenda step">›</button></div>` : ''}
    </div>${grip}`;
  setHTML('#p-companion', html);
}

function tick() {
  if (VIEW !== 'present' || !$('#present')) return;
  const t = now();
  runAutomations(t);
  const ctx = context(t);
  const root = $('#present');
  applyTheme(root, ctx.mode === 'class' ? ctx.cls.theme : (ctx.next?.cls?.theme || S.classes[0]?.theme));
  root.classList.toggle('companion', !!P.companion);
  if (P.companion) {
    renderCompanionBar(ctx, t);
    tickTimers(); tickNoise(); syncNative();
    return;
  }

  // header
  const tmplName = ctx.template ? esc(ctx.template.name) : '';
  const testChip = S.settings.sim.on ? '<span class="chip test">TEST TIME</span>' : '';
  const hasSchedule = S.templates.some(x => x.periods?.length);
  const pinChip = ctx.pinned && hasSchedule && P.tour == null
    ? `<button type="button" class="chip pin-chip" data-action="unpin-schedule" title="Bell schedule switching is paused — click to resume your bell schedule">Manual · Resume schedule</button>` : '';
  let title = '', left = '', frac = 0;
  if (ctx.mode === 'class' && P.editMode) {
    title = ieTitle(ctx, tmplName, testChip);
    if (ctx.period) { left = `Ends in ${fmtDur(ctx.period.endAt - t)}`; frac = (t - ctx.period.startAt) / (ctx.period.endAt - ctx.period.startAt); }
  } else if (ctx.mode === 'class') {
    title = `<div class="t1" title="Double-click to rename">${esc(ctx.cls.name)}</div><div class="t2">${ctx.cls.subtitle ? `<span class="t2-sub">${esc(ctx.cls.subtitle)}</span>` : ''}${pinChip}${testChip}</div>`;
    if (ctx.period) {
      left = `Ends in ${fmtDur(ctx.period.endAt - t)}`;
      frac = (t - ctx.period.startAt) / (ctx.period.endAt - ctx.period.startAt);
    }
  } else {
    title = `<div class="t1">${longDate(t)}</div><div class="t2">${tmplName ? '' : 'No classes scheduled'}${testChip}</div>`;
    if (ctx.next) left = `${esc(ctx.next.cls.name)} in ${fmtDur(ctx.next.startAt - t)}`;
  }
  if (!ieFocused('#p-title')) setHTML('#p-title', title);
  root.classList.toggle('editing', !!P.editMode);
  root.classList.toggle('stage-max', !!P.stageMax && ctx.mode === 'class');
  setHTML('#p-clock', `<div class="time">${fmtClock(t)}</div><div class="left">${left}</div>`);
  const pBar = $('#p-bar');
  const pBarW = (clamp(frac, 0, 1) * 100).toFixed(2) + '%';
  if (pBar && pBar._w !== pBarW) { pBar.style.width = pBarW; pBar._w = pBarW; }

  // body
  const layoutKey = ctx.mode + '|' + (ctx.cls?.id || '') + '|' + ctx.key;
  if (layoutKey !== P.layoutKey) { stopMusicHosts(); P.layoutKey = layoutKey; P.sideKey = P.stageKey = ''; P.lastStageId = null; buildLayout(ctx); }
  if (ctx.mode === 'class') updateClassBody(ctx, t);
  else updateCenter(ctx, t);

  // signal
  const sg = $('#p-signal');
  if (P.signal) {
    const sigKey = `${P.signal.text}|${P.signal.color}`;
    if (sg._sig !== sigKey) {
      sg._sig = sigKey;
      sg.innerHTML = `<span>${esc(P.signal.text)}</span><button type="button" class="pop-x" data-action="signal-clear" aria-label="Dismiss" title="Dismiss">×</button>`;
      sg.style.background = P.signal.color;
      sg.style.color = '#fff';
    }
    sg.classList.add('on');
  } else {
    sg._sig = '';
    sg.classList.remove('on');
  }

  renderWins(ctx);
  tickTimers(); tickOverlay(); tickNoise(); syncNative();
  if (P.clipOpen && (clipClass()?.id || null) !== P.clipFor) renderClip();   // class changed (schedule / picker)
  if (P.sideCfgOpen && ((ctx.mode === 'class' ? ctx.cls?.id : null) || null) !== P.sideCfgFor) renderSideCfg();
  // auto-hide dock & cursor
  const hideAfter = S.settings.hideDockAfter ?? 0, since = Date.now() - P.lastMove;
  const anyTool = Object.keys(P.tools).length || P.ink.on || P.winMenu || WIN.drag || P.dockCustom || P.dockMore || P.gamesMenu || DOCKDRAG || P.editMode || P.iconsOpen || P.sideCfgOpen || P.tour != null;
  $('#p-dock').classList.toggle('hidden', hideAfter > 0 && Date.now() - (P.dockNear || 0) > hideAfter * 1000 && !anyTool);
  root.classList.toggle('hide-cursor', since > 3000 && !anyTool);
  if (!!P.music !== !!$('#p-dock [data-action="music-stop"]') || !!FB_AUDIO !== !!$('#p-dock [data-action="fb-audio-stop"]')) renderDock();
}
function setHTML(sel, html) { const el = $(sel); if (el && el._h !== html) { el.innerHTML = html; el._h = html; } }

function desiredInkKey(ctx = context(now())) {
  const base = ctx?.key || 'screen';
  const tab = P.stageSel[base] || 'warmup';
  return `${base}:annot:${tab}`;
}
function switchInkKey(nextKey = desiredInkKey()) {
  if (!inkCanvas) return;
  if (inkLoaded && P.inkKey && P.inkKey !== nextKey) saveInk();
  P.inkKey = nextKey;
  restoreInk();
}
function buildLayout(ctx) {
  const body = $('#p-body');
  if (ctx.mode === 'class') {
    body.className = 'p-body';
    body.innerHTML = `<aside class="p-side" id="p-side"></aside>
      <div class="p-split" id="p-split" title="Drag to resize · double-click to hide or show the side panel"><button class="p-split-btn" data-action="side-toggle" title="Hide/show side panel"></button></div>
      <main class="p-stage" id="p-stage"><div class="stage-tabs" id="stage-tabs"></div><div class="stage-webbar" id="stage-webbar" hidden></div><div class="stage-content" id="stage-content"></div></main>`;
    applySide(ctx.cls); watchSide();
  } else {
    body.className = 'p-body full'; body.style.gridTemplateColumns = '';
    body.innerHTML = `<div class="p-stage" id="p-stage" style="background:transparent;border:none"><div class="center-screen" id="center" style="flex:1"></div></div>`;
  }
  switchInkKey(desiredInkKey(ctx));
}

// the class's Progress tracker as a small card in the side panel (click to open the full tracker)
// ▾ on the card expands it to show every step with its check box (click a box to tick it off).
function sideProgCard(cls) {
  const items = cls.progress || [], exp = !!cls.sideProgOpen;
  return `<div class="p-card side-prog ${exp ? 'exp' : ''}" data-action="wm-prog" title="Open the Progress tracker"><h4>Progress <span class="mini-btns"><button data-action="side-prog-exp" title="${exp ? 'Show less' : 'Show the steps and check boxes'}">${exp ? '▴' : '▾'}</button></span></h4>${items.length ? `<ul>${items.map(it => {
    const st = it.steps || [], d = st.filter(x => x.done).length;
    return `<li title="${esc(progLabel(cls, it.status))}"><div class="sp-row"><i class="light ${it.status}"></i><span class="sp-t">${esc(it.title || 'Untitled')}</span>${st.length ? `<span class="sp-bar" title="${d}/${st.length} steps"><i style="width:${Math.round(d / st.length * 100)}%"></i></span>` : ''}</div>${exp && st.length ? `<div class="sp-steps">${st.map(s => `<button class="sp-step ${s.done ? 'done' : ''}" data-action="side-prog-chk" data-iid="${it.id}" data-sid="${s.id}" title="${s.done ? 'Mark not done' : 'Mark done'}"><span class="sp-box">${s.done ? '✓' : ''}</span><span>${esc(s.text || 'Step')}</span></button>`).join('')}</div>` : ''}</li>`; }).join('')}</ul>` : '<div style="opacity:.7">Nothing yet. Click to add pieces.</div>'}</div>`;
}
function updateClassBody(ctx, t) {
  const cls = ctx.cls, step = agendaStep(ctx, t);
  const evs = eventsOn(t, ctx.cls);
  const sn = cls.screenNotes || {};
  const pubNote = (sn[dateKey(t)] || sn._sticky || '').trim();
  const progSide = cls.sideProgress ? [!!cls.sideProgOpen, (cls.progress || []).map(i => [i.title, i.status, (i.steps || []).map(x => [x.text, !!x.done])])] : null;
  const sideKey = JSON.stringify([step, cls.agenda, evs.map(e => e.id), ctx.next?.id, S.settings.use24h, !!P.editMode, !!P.showPrivNotes, cls.name, pubNote, !!sn._sticky, progSide, cls.progLabels, S.settings.sideZoom, S.settings.sideAuto, cls.sideOrder || null, cls.sideHide || null]);
  if (sideKey !== P.sideKey && !ieFocused('#p-side') && !AGDRAG) {
    P.sideKey = sideKey;
    if (P.editMode) $('#p-side').innerHTML = ieSide(ctx, step, evs);
    else $('#p-side').innerHTML = `${sideCardsHTML(ctx, step, evs, pubNote)}${sideSizeHTML()}`;
  }
  tickStepLeft(ctx, t, step);
  let sel = P.stageSel[ctx.key] || 'warmup';
  const isAppTab = IS_NATIVE && typeof sel === 'string' && sel.startsWith('app:');
  const activeAppKey = isAppTab ? sel.slice(4) : '';
  const activeExtApp = isAppTab ? findStageExternalApp(activeAppKey) : null;
  if (isAppTab && !activeExtApp) sel = 'warmup';
  // warm-up tab removed for this class: show the first tab instead
  if (sel === 'agenda' && !cls.agendaTab) sel = 'warmup';
  if (!activeExtApp && cls.hideWarmup && sel !== 'agenda' && !cls.resources.some(r => r.id === sel)) sel = cls.resources[0]?.id || (cls.agendaTab ? 'agenda' : 'warmup');
  const res = activeExtApp ? null : cls.resources.find(r => r.id === sel);
  const pinnedSig = IS_NATIVE ? pinnedApps().map(p => [appKey(p), p.app, !!p.appIcon]) : [];
  const dockSig = activeExtApp ? [activeAppKey, P.dockedApp?.status || '', P.dockedApp?.title || '', isAppPinned(activeExtApp)] : null;
  const stageKey = JSON.stringify([sel, res && [res.id, res.url, res.fileId, res.mode, !!res.sight, !!res.music, !!res.widget, !!res.filesBrowser, res.native, !!res.markupMode], cls.warmup, cls.board || '', cls.resources.map(r => [r.id, r.title, r.group || '', r.icon || '']), (cls.groups || []).map(g => [g.id, g.name]), !!P.editMode, !!P.stageMax, !!cls.hideWarmup, !!cls.agendaTab, cls.tabPlace || null, pinnedSig, dockSig]);
  if (stageKey !== P.stageKey && !ieFocused('#stage-content')) {
    const prevStageId = P.lastStageId;
    P.lastStageId = sel;
    P.stageKey = stageKey;
    if (prevStageId && prevStageId !== sel) {
      stopAllPresentAudio({ root: $('#stage-content'), stageOnly: true });
      if (typeof prevStageId === 'string' && prevStageId.startsWith('app:') && !activeExtApp) {
        undockStageApp(true);
      }
      switchInkKey(desiredInkKey(ctx));
    }
    const nat = res && res.url ? isNativeWeb(res) : false;
    const isSlides = res && res.url && resKind(res) === 'slides';
    const isPresenting = isSlides && res.mode === 'present';
    $('#stage-tabs').innerHTML = `
      <div class="stage-tabs-scroll">
        ${stageTabsHTML(cls, activeExtApp ? '' : res ? res.id : sel === 'agenda' ? 'agenda' : 'warmup')}
        ${IS_NATIVE ? stageExternalAppTabsHTML(activeAppKey) : ''}
      </div>
      <div class="stage-tabs-end">
        <button class="zoom-badge" data-action="stage-zoom-reset" title="Pinch to zoom · click to reset" hidden>100%</button>
        ${isPresenting ? `<button class="mode on" data-action="stage-slideshow" title="Exit Google Slides slideshow">Exit slideshow</button>` : ''}
        <button class="stage-max" data-action="stage-max" title="${P.stageMax ? 'Back to normal size' : 'Maximize (markup tools still work)'}">${IC(P.stageMax ? 'ico:restore' : 'ico:maximize')}</button>
      </div>`;
    const sc = $('#stage-content');
    const keepSight = prevStageId === sel && res && res.sight && sc.querySelector('.stage-sr');
    const liveBoard = sc.querySelector('.board[data-board-cls] [data-board]');
    const keepBoard = prevStageId === sel && !res && !activeExtApp && sel !== 'agenda' && liveBoard
      && liveBoard.closest('.board')?.dataset.boardCls === cls.id
      && liveBoard._boardSig === (cls.warmup || '') + '\0' + (cls.board || '');
    if (!keepSight && !keepBoard) {
      if (sc.querySelector('.sr-host, .score-host')) stopMusicHosts();
      if (activeExtApp) {
        sc.innerHTML = dockedStageHTML(activeExtApp);
      } else if (res && res.filesBrowser) {
        sc.innerHTML = `<div class="files-host stage-files" data-files-win="res-${res.id}"></div>`;
      } else if (res && res.sight) {
        sc.innerHTML = `<div class="sr-host stage-sr" data-sr-res="${res.id}"></div>`; mountSightHosts(sc);
      } else if (res && res.widget) {
        sc.innerHTML = widgetHost(res.widget.kind, 'stage-wg', `data-wg-res="${res.id}"`); mountWidgets(sc);
      } else if (res && res.music) {
        sc.innerHTML = `<div class="mu-host stage-mu" data-mu-win="r-${res.id}" data-mu-res="${res.id}"></div>`; mountSightHosts(sc);
      } else if (res && res.score) {
        sc.innerHTML = `<div class="score-host stage-sp" data-score-res="${res.id}"></div>`;
      } else if (sel === 'agenda') {
        sc.innerHTML = agendaStageHTML();
      } else if (!res) {
        sc.innerHTML = boardStageHTML(cls);
        const nb = sc.querySelector('[data-board]'); if (nb) nb._boardSig = (cls.warmup || '') + '\0' + (cls.board || '');
        requestAnimationFrame(boardFitAll);
      } else if (res.fileId) {
        const k = resKind(res), src = fileDirectURL(res.fileId);
        if (k === 'image') sc.innerHTML = `<img class="res" src="${src}">`;
        else if (k === 'video') sc.innerHTML = `<video src="${src}" controls style="position:absolute;inset:0;width:100%;height:100%;background:#000"></video>`;
        else if (k === 'audio') sc.innerHTML = `<div class="aud-host" data-aud-file="${res.fileId}"></div>`;
        else if (k === 'missing') sc.innerHTML = `<div class="res-fallback">This file is missing. Re-add it in Manage → Classes.</div>`;
        else if (k === 'pdf') sc.innerHTML = `<div class="pdf-host" data-pdf-res="${res.id}"></div>`;
        else sc.innerHTML = `<iframe src="${src}"></iframe>`;
      } else if (nat) {
        sc.innerHTML = `<div class="stage-native"></div>`;          // the real browser view shows through here
      } else {
        const src = resTargetURL(res);
        sc.innerHTML = `<iframe src="${esc(src)}" allow="autoplay; fullscreen; encrypted-media; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
        const ifr = sc.querySelector('iframe');
        if (ifr && IS_NATIVE && !res.markupMode) {
          ifr.addEventListener('error', () => {
            if (!isNativeWeb(res)) { res.native = true; P.forceStageUrl = res.id; save(); P.stageKey = ''; WIN.lastSync = ''; tick(); }
          }, { once: true });
        }
      }
      mountSightHosts(sc);
    }
    setTimeout(() => {
      applyStageZoom();
      if (activeExtApp) syncDockedApp(prevStageId !== sel);
    }, 20);
  }
  if (sel === 'agenda') agendaStageTick(ctx, t, step);
  boardTick(ctx);
  const wb = $('#stage-webbar');
  if (wb) {
    if (activeExtApp) {
      wb.hidden = false;
      const pinned = isAppPinned(activeExtApp);
      const subTitle = P.dockedApp?.title && P.dockedApp.title !== activeExtApp.app ? P.dockedApp.title : (activeExtApp.title && activeExtApp.title !== activeExtApp.app ? activeExtApp.title : '');
      const barHTML = `<div class="swb-app-info">${activeExtApp.appIcon ? `<img class="swb-app-ic" src="${activeExtApp.appIcon}" alt="">` : IC('ico:app')}<b>${esc(activeExtApp.app || 'External App')}</b>${subTitle ? `<span class="swb-app-sub">${esc(subTitle)}</span>` : ''}</div>
        <div class="swb-acts">
          <button class="mode" data-action="dock-realign" title="Snap this app window cleanly inside Rehearsal's stage">${IC('ico:maximize')} Re-align</button>
          <button class="mode" data-action="dock-float" title="Switch to a full-screen app with your agenda on top">${IC('ico:app')} Float agenda</button>
          <button class="mode ${pinned ? 'on' : ''}" data-action="dock-pin" data-key="${esc(activeAppKey)}" title="${pinned ? 'Unpin from workspace tabs' : 'Pin to workspace tabs'}">${IC('ico:pin')} ${pinned ? 'Pinned' : 'Pin tab'}</button>
        </div>`;
      if (wb._h !== barHTML) { wb.innerHTML = barHTML; wb._h = barHTML; }
    } else if (res && res.url && res.mode !== 'present') {
      wb.hidden = false;
      const nav = WIN.nav['stage-' + res.id] || {};
      const nat = isNativeWeb(res);
      const isSlides = resKind(res) === 'slides';
      const drawingOn = !!res.markupMode || (!nat && P.ink.on && !P.ink.interact);
      const drawBtn = IS_NATIVE
        ? `<button class="mode ${drawingOn ? 'on' : ''}" data-action="web-markup-toggle" data-target="stage" data-id="${res.id}" title="${drawingOn ? 'Stop drawing' : 'Draw on this page'}">${IC('ico:pen')} ${drawingOn ? 'Done drawing' : 'Draw on page'}</button>`
        : '';
      const modeBtn = IS_NATIVE
        ? `<button class="mode ${P.webModeMenu?.target === 'stage' && P.webModeMenu?.id === res.id ? 'on' : ''}" data-action="web-mode-menu" data-target="stage" data-id="${res.id}" title="Switch between Embedded frame and Full browser">${nat ? 'Full browser ▾' : 'Embedded ▾'}</button>`
        : `<span class="swb-hint" title="Some sites block embedded frames in browser mode">Blocked? Use ↗</span>`;
      const actsHTML = `${isSlides ? `<button class="mode" data-action="stage-slideshow" title="Play Google Slides as a live slideshow inside Rehearsal">Slideshow</button>` : ''}${modeBtn}${drawBtn}<button data-action="bm-star" data-target="stage" data-id="${esc(res.id)}" title="Bookmark this page">${IC('ico:star')}</button><button data-action="stage-reload" title="Reload">${IC('ico:reload')}</button>${isGoogle(res) && IS_NATIVE ? `<button data-action="open-drive" data-url="${esc(res.url)}" title="Open in the Google Drive window">Drive window</button>` : ''}<button data-action="open-external" data-url="${esc(res.url)}" title="${IS_NATIVE ? 'Open in your web browser' : 'Open in a new tab'}">${IC('ico:external')}</button>`;
      const searchHint = !IS_NATIVE && P.searchNotice?.['stage-' + res.id] ? `<span class="swb-hint">Opened Google search in a new tab</span>` : '';
      const inp = wb.querySelector('.stage-url');
      if (!inp || inp.dataset.surl !== res.id) {
        wb._h = '';
        wb.innerHTML = `${IS_NATIVE ? `<button class="swb-nav" data-action="stage-back" ${nav.back ? '' : 'disabled'} title="Back">‹</button><button class="swb-nav" data-action="stage-fwd" ${nav.forward ? '' : 'disabled'} title="Forward">›</button>` : ''}<input class="stage-url" data-surl="${res.id}" placeholder="Search Google or enter a web address…" value="${esc(res.url)}" spellcheck="false">${searchHint}<div class="swb-acts">${actsHTML}</div>`;
        const a = wb.querySelector('.swb-acts'); if (a) a._h = actsHTML + '|' + searchHint;
      } else {
        if (document.activeElement !== inp && inp.value !== res.url) inp.value = res.url;
        const b = wb.querySelector('[data-action="stage-back"]'), f = wb.querySelector('[data-action="stage-fwd"]');
        if (b) b.disabled = !nav.back;
        if (f) f.disabled = !nav.forward;
        const a = wb.querySelector('.swb-acts');
        if (a && a._h !== actsHTML + '|' + searchHint) {
          wb.querySelector('.swb-search-msg')?.remove();
          if (searchHint) { const sp = document.createElement('span'); sp.className = 'swb-hint swb-search-msg'; sp.textContent = 'Opened Google search in a new tab'; a.before(sp); }
          a.innerHTML = actsHTML; a._h = actsHTML + '|' + searchHint;
        }
      }
    } else {
      wb.hidden = true;
      wb.innerHTML = '';
      wb._h = '';
    }
  }
}

function updateCenter(ctx, t) {
  const evs = eventsOn(t, ctx.cls || null);
  let html = '';
  if (ctx.mode === 'before' || ctx.mode === 'between') {
    html = `<div class="big">${fmtClock(t)}</div>
      <div class="msg">${esc(ctx.mode === 'before' ? S.settings.welcome : 'Passing period')}</div>
      <div class="next">Next: <b>${esc(ctx.next.cls.name)}</b> at ${fmtHM(ctx.next.start)} · starts in ${fmtDur(ctx.next.startAt - t)}</div>`;
  } else if (ctx.mode === 'after') {
    html = `<div class="big">${fmtClock(t)}</div><div class="msg">${esc(S.settings.afterSchool)}</div>`;
  } else {
    html = `<div class="big">${fmtClock(t)}</div><div class="msg">${longDate(t)}</div><div class="next" style="opacity:.75">No classes on the schedule today. Use ${IC('ico:pin')} in the toolbar to show a class anyway.</div>`;
  }
  if (evs.length) html += `<div class="p-card"><h4>Today</h4><ul class="ev-list">${evs.map(e => `<li>${esc(eventLabel(e))}${e.time ? ` <span style="opacity:.7">${fmtHM(e.time)}</span>` : ''}</li>`).join('')}</ul></div>`;
  setHTML('#center', html);
}

// ============================================================ free windows (moved to web/windows.js)
// Scan & fix is preparation, so it opens only in Manage → Resources (resources.js), which loads these the first time.
// PDF.js comes first: Scan & fix previews PDFs and expects it to be there already.
const SCAN_FIX_FILES = ['vendor/pdf.min.js', 'scan.css', 'scan-toolbar.css', 'scan-setup.css', 'scan-live.css', 'scan-live-feed.css', 'scan-xml-zip.js', 'scan-playback.js', 'scan-tap-map.js', 'scan-split-parts.js', 'scan-measure-copy.js', 'scan-consistency.js', 'scan-rhythm-fix.js', 'scan-markings.js', 'scan-note-input.js', 'scan-voices-tap.js', 'scan-signatures.js', 'scan-tempo-key.js', 'scan-tuplets.js', 'scan-roadmap.js', 'scan-measure-merge.js', 'scan-page-append.js', 'scan-model.js', 'scan-clef.js', 'scan-song-asks.js', 'scan-repair-asks.js', 'scan-lyric-shift.js', 'scan-verses.js', 'scan-lines.js', 'scan-line-check.js', 'scan-staves.js', 'scan-tabs.js', 'scan-wordlist.js', 'scan-consensus.js', 'scan-flags.js', 'scan-client.js', 'scan-local-client.js', 'scan-plan.js', 'scan-preflight.js', 'scan-layout.js', 'scan-page-layout.js', 'scan-page-fit.js', 'scan-ui-helpers.js', 'scan-ui-popovers.js', 'scan-ui-bar-popovers.js', 'scan-ui-save.js', 'scan-ui-plan.js', 'scan-ui-live-model.js', 'scan-ui-live-preview.js', 'scan-ui-live-qc.js', 'scan-ui-live-screen.js', 'scan-ui-flags.js', 'scan-ui.js'];

// ---------- pinch zoom: magnify around your fingers. Works on floating windows AND the class stage
// (pinned tabs, PDFs, slides, pictures, web pages). Two-finger double-tap toggles 2× / 1×.
// State: { zoom, zx, zy } — zx/zy are the pan offset as a fraction of the box size.
function zoomApply(box, st) {
  if (!box) return;
  if (box.querySelector('.sr-host, .sp-root')) { st.zoom = 1; st.zx = 0; st.zy = 0; }
  const z = st.zoom || 1, tf = z === 1 ? '' : `translate(${(st.zx || 0) * 100}%, ${(st.zy || 0) * 100}%) scale(${z})`;
  for (const m of box.querySelectorAll(':scope > iframe, :scope > img, :scope > video, :scope > img.res')) {
    if (z === 1) { m.style.transform = ''; m.style.transformOrigin = ''; }
    else { m.style.transformOrigin = '0 0'; m.style.transform = tf; }
  }
  for (const t of box.querySelectorAll('.warmup, .win-start')) t.style.zoom = z === 1 ? '' : z;
  for (const s of box.querySelectorAll('.sr-staff')) s.style.zoom = '';
  const pages = box.querySelector('.pdfv-pages');
  if (pages) {
    const r = box.getBoundingClientRect();
    pages.style.transformOrigin = '0 0';
    pages.style.transform = z === 1 ? '' : `translate(${(st.zx || 0) * r.width}px, ${(st.zy || 0) * r.height}px) scale(${z})`;
    const ctl = box.querySelector('.pdf-host')?.__pdf;
    if (ctl) { clearTimeout(box._pdfRes); box._pdfRes = setTimeout(() => ctl.setRes(z), 250); }
  }
}
function zoomAt(st, box, sx, sy, factor) {
  const r = box.getBoundingClientRect(), z = st.zoom || 1;
  const px = sx - r.left, py = sy - r.top, tx = (st.zx || 0) * r.width, ty = (st.zy || 0) * r.height;
  const cx = (px - tx) / z, cy = (py - ty) / z;                 // content point under the fingers
  const nz = clamp(z * factor, 1, 6);
  let ntx = px - nz * cx, nty = py - nz * cy;                    // keep that point under the fingers
  ntx = clamp(ntx, r.width - nz * r.width, 0); nty = clamp(nty, r.height - nz * r.height, 0);
  Object.assign(st, { zoom: nz, zx: ntx / r.width, zy: nty / r.height });
}
const stageZoomState = () => { const c = context(now()); const k = c.key + '|' + (P.stageSel[c.key] || 'warmup'); return ((P.stageZoom ||= {})[k] ||= { zoom: 1 }); };
function applyZoom(w) {
  const el = $(`.win[data-win="${w.id}"]`); if (!el) return;
  if (winIsNative(w)) {
    native('webCmd', { id: w.id, action: 'zoom', zoom: w.zoom || 1 });
  } else {
    zoomApply(el.querySelector('.win-body'), w);
  }
  const badge = el.querySelector('.zoom-badge');
  if (badge) { badge.textContent = Math.round((w.zoom || 1) * 100) + '%'; badge.hidden = (w.zoom || 1) === 1; }
}
function applyStageZoom() {
  const box = $('#stage-content'); if (!box) return;
  const st = stageZoomState(), sr = stageNativeRes();
  if (sr) native('webCmd', { id: 'stage-' + sr.id, action: 'zoom', zoom: st.zoom || 1 });
  else zoomApply(box, st);
  const b = $('#stage-tabs .zoom-badge'); if (b) { b.textContent = Math.round((st.zoom || 1) * 100) + '%'; b.hidden = (st.zoom || 1) === 1; }
}
window.__pinch = (x, y, mag, phase) => {
  const hit = document.elementsFromPoint(x, y).find(el => el !== inkCanvas && el !== inkPrev && el.id !== 'ink' && !el.classList?.contains('ink-cursor'));
  const scan = hit?.closest('.sf-host');                 // Scan & fix also opens outside the Present screen
  if (scan?.__zoomBy && (phase === 'toggle' ? scan.__zoomToggle(x, y) : scan.__zoomBy(1 + mag, x, y))) return;   // false: no matching pages showing
  if (VIEW !== 'present') return;
  const spRoot = hit?.closest('.sp-root');                // score practice zooms its own music (redrawn sharp)
  if (spRoot?.__zoomBy) { if (phase === 'toggle') spRoot.__zoomToggle?.(); else spRoot.__zoomBy(1 + mag, x, y); return; }
  const srHost = hit?.closest('.sr-host') || hit?.closest('.sr')?.parentElement;
  if (srHost?.__zoomBy) { if (phase === 'toggle') srHost.__zoomToggle?.(); else srHost.__zoomBy(1 + mag); return; }
  const pnHost = hit?.closest('.pn-seq') && hit?.closest('.wg-host');
  if (pnHost?.__pianoZoomBy) { if (phase === 'toggle') pnHost.__pianoZoomBy(1, true); else pnHost.__pianoZoomBy(1 + mag); return; }
  const pdfHost = hit?.closest('.pdf-host');
  if (pdfHost?.__zoomBy) { if (phase === 'toggle') pdfHost.__zoomToggle?.(x, y); else pdfHost.__zoomBy(1 + mag, x, y); return; }
  const db = hit?.closest('.db');
  if (db?.__zoomBy) { if (phase === 'toggle') db.__zoomToggle?.(x, y); else db.__zoomBy(1 + mag, x, y); return; }
  const winEl = hit?.closest('.win'), stageEl = hit?.closest('#stage-content');
  let st, box, after, nat = false;
  if (winEl) { const w = findWin(winEl.dataset.win); if (!w) return; st = w; box = winEl.querySelector('.win-body'); nat = winIsNative(w); after = () => { applyZoom(w); save(); }; }
  else if (stageEl) { st = stageZoomState(); box = stageEl; nat = !!stageNativeRes(); after = applyStageZoom; }
  else return;
  if (phase === 'toggle') { if ((st.zoom || 1) > 1.01) Object.assign(st, { zoom: 1, zx: 0, zy: 0 }); else if (nat) st.zoom = 1.5; else zoomAt(st, box, x, y, 2); }
  else if (nat) st.zoom = clamp((st.zoom || 1) * (1 + mag), 0.5, 3);
  else zoomAt(st, box, x, y, 1 + mag);
  if (Math.abs((st.zoom || 1) - 1) < 0.02 && phase !== 'change') Object.assign(st, { zoom: 1, zx: 0, zy: 0 });
  after();
};
// Two-finger scroll pans a zoomed picture/video (web pages & PDFs scroll themselves).
document.addEventListener('wheel', e => {
  if (VIEW !== 'present') return;
  const m = e.target.closest?.('.win-body img, .win-body video, #stage-content img, #stage-content video, .pdfv-view'); if (!m) return;
  const winEl = m.closest('.win'), st = winEl ? findWin(winEl.dataset.win) : stageZoomState();
  if (!st || (st.zoom || 1) === 1) return;
  e.preventDefault();
  const box = (m.closest('.win-body, #stage-content') || m.parentElement).getBoundingClientRect();
  st.zx = clamp((st.zx || 0) - e.deltaX / box.width, 1 - st.zoom, 0);
  st.zy = clamp((st.zy || 0) - e.deltaY / box.height, 1 - st.zoom, 0);
  winEl ? (applyZoom(st), save()) : applyStageZoom();
}, { passive: false });


// ---------- bookmarks (bar under the address bar of every web window)
// S.bookmarks: [{id, title, url} | {id, title, children:[...]}]
const BM = { profiles: null, open: null };   // open = {winId, folderId} for a folder dropdown
function bmFind(id, list = S.bookmarks || []) {
  for (const b of list) { if (b.id === id) return b; if (b.children) { const f = bmFind(id, b.children); if (f) return f; } }
  return null;
}
function bmBarHTML(w) {
  const list = S.bookmarks || [];
  if (!list.length) return '';
  return `<div class="win-bm">${list.map(b => b.children
    ? `<button class="bm folder" data-action="bm-folder" data-win="${w.id}" data-id="${b.id}" title="${esc(b.title)}">${IC('ico:folder')} ${esc(b.title)} ▾</button>`
    : `<button class="bm" data-action="bm-open" data-win="${w.id}" data-id="${b.id}" title="${esc(b.url)}">${esc(b.title || b.url)}</button>`).join('')}</div>`;
}
function renderBmMenu() {
  $('#bm-host')?.remove();
  if (!BM.open) return;
  const f = bmFind(BM.open.folderId), btn = $(`.win[data-win="${BM.open.winId}"] [data-action="bm-folder"][data-id="${BM.open.folderId}"]`);
  if (!f || !btn) { BM.open = null; return; }
  const r = btn.getBoundingClientRect();
  const host = document.createElement('div'); host.id = 'bm-host'; host.className = 'bm-menu';
  const items = (list, depth) => list.map(b => b.children
    ? `<div class="bm-sub" style="padding-left:${10 + depth * 12}px">${IC('ico:folder')} ${esc(b.title)}</div>${items(b.children, depth + 1)}`
    : `<button data-action="bm-open" data-win="${BM.open.winId}" data-id="${b.id}" style="padding-left:${10 + depth * 12}px" title="${esc(b.url)}">${esc(b.title || b.url)}</button>`).join('');
  host.innerHTML = items(f.children, 0) || '<div class="bm-sub">Empty folder</div>';
  $('#present').appendChild(host);
  host.style.left = clamp(r.left, 8, innerWidth - host.offsetWidth - 8) + 'px';
  host.style.top = r.bottom + 4 + 'px';
}
function chromeToOurs(node) {
  if (node.type === 'url') return { id: uid(), title: node.name || '', url: node.url };
  if (node.children) return { id: uid(), title: node.name || 'Folder', children: node.children.map(chromeToOurs).filter(Boolean) };
  return null;
}
window.__chromeBookmarks = ({ profiles }) => {
  BM.profiles = (profiles || []).map(p => {
    const bar = (p.roots?.bookmark_bar?.children || []).map(chromeToOurs).filter(Boolean);
    const other = (p.roots?.other?.children || []).map(chromeToOurs).filter(Boolean);
    const count = JSON.stringify([bar, other]).split('"url"').length - 1;
    return { name: p.name, dir: p.dir, bar, other, count };
  });
  if (VIEW === 'edit') renderEditor();
};
function bmCount(list = S.bookmarks || []) { return list.reduce((n, b) => n + (b.children ? bmCount(b.children) : 1), 0); }
function bookmarksCard() {
  const list = S.bookmarks || [];
  const prof = BM.profiles;
  const rows = (items, depth) => items.map(b => `<div class="bm-row" style="padding-left:${depth * 18}px">
      ${b.children ? `${IC('ico:folder')} <b>${esc(b.title)}</b>` : `<span class="grow">${esc(b.title || b.url)}</span><span class="small muted bm-url">${esc(b.url)}</span>`}
      <button class="iconbtn" data-action="bm-del" data-id="${b.id}" title="Remove">${IC('ico:close')}</button></div>${b.children ? rows(b.children, depth + 1) : ''}`).join('');
  return `<div class="card"><div class="card-head"><h2>Bookmarks</h2><span class="grow"></span>
      ${IS_NATIVE ? '<button class="btn small primary" data-action="bm-chrome">Import from Chrome…</button>' : ''}
      <button class="btn small ic-btn" data-action="bm-add">${IC('ico:plus')} Add</button>
      ${list.length ? '<button class="btn small danger" data-action="bm-clear">Remove all</button>' : ''}</div>
    <p class="desc">Shown as a bar in every web window on the Present screen. Click ${IC('ico:star')} in a web window to bookmark the page you're on. Sign in to Google once in any web window (or the Drive window) and every window stays signed in.</p>
    ${prof ? (prof.length ? `<div class="notice" style="margin-bottom:12px"><b>Choose a Chrome profile to import:</b>
        ${prof.map((p, i) => `<div class="row" style="margin-top:6px"><span class="grow">${esc(p.name)} <span class="muted small">(${p.count} bookmarks)</span></span><button class="btn small primary" data-action="bm-import" data-i="${i}">Import</button></div>`).join('')}
        <button class="btn small ghost" data-action="bm-cancel" style="margin-top:6px">Cancel</button></div>`
      : `<div class="notice" style="margin-bottom:12px">Couldn't find any Chrome bookmarks on this Mac. <button class="btn small ghost" data-action="bm-cancel">OK</button></div>`) : ''}
    ${list.length ? `<div class="bm-list">${rows(list, 0)}</div><div class="small muted" style="margin-top:6px">${bmCount()} bookmarks</div>` : '<div class="empty">No bookmarks yet.</div>'}
  </div>`;
}

// ============================================================ edit in place (Present screen) (moved to web/quick-edit.js)

// ============================================================ annotation (ink) (moved to web/ink.js)

// ============================================================ floating tools
const TOOL_TITLES = { timer: `${IC('ico:timer')} Timer`, noise: `${IC('ico:noise')} Noise meter`, signal: `${IC('ico:signal')} Signals` };
function currentClass() { const c = context(now()); return c.mode === 'class' ? c.cls : null; }
function renderTools() {
  const host = $('#p-tools'); if (!host) return;
  host.innerHTML = Object.entries(P.tools).map(([name, pos]) => `<div class="tool" data-toolwin="${name}" style="left:${pos.x}px;top:${pos.y}px">
    <div class="tool-head" data-drag="${name}">${TOOL_TITLES[name]}<button class="x" data-action="tool-close" data-tool="${name}">${IC('ico:close')}</button></div>
    <div class="tool-body">${toolBody(name)}</div></div>`).join('');
}
/** Put a tool where it was last left; if that's taken (or it's new), into the first free spot over the stage. */
function placeTool(n, fresh) {
  const el = $(`[data-toolwin="${n}"]`); if (!el) return;
  const w = el.offsetWidth, h = el.offsetHeight, gap = 12;
  const others = Object.keys(P.tools).filter(k => k !== n).map(k => $(`[data-toolwin="${k}"]`)?.getBoundingClientRect()).filter(Boolean);
  const hits = (x, y) => others.some(r => x < r.right + gap && x + w + gap > r.left && y < r.bottom + gap && y + h + gap > r.top);
  const fit = (x, y) => ({ x: clamp(x, 8, innerWidth - w - 8), y: clamp(y, 8, innerHeight - h - 8) });
  let p = fit(P.tools[n].x, P.tools[n].y);
  if (fresh || hits(p.x, p.y)) {
    const st = $('#p-stage')?.getBoundingClientRect() || $('.p-body')?.getBoundingClientRect() || { left: 40, top: 110, right: innerWidth, bottom: innerHeight };
    let found = null;
    // left to right, top to bottom over the stage, then anywhere on screen
    for (const area of [st, { left: 8, top: 80, right: innerWidth - 8, bottom: innerHeight - 8 }]) {
      for (let y = area.top + gap; !found && y + h <= area.bottom; y += 24)
        for (let x = area.left + gap; x + w <= area.right; x += 24) if (!hits(x, y)) { found = { x, y }; break; }
      if (found) break;
    }
    p = fit((found || p).x, (found || p).y);
  }
  P.tools[n] = p; el.style.left = p.x + 'px'; el.style.top = p.y + 'px';
}
function rerenderTool(name) { const el = $(`[data-toolwin="${name}"] .tool-body`); if (el) el.innerHTML = toolBody(name); if (WIDGETS[name]) refreshWidgetsKeep(name); }   // Points and Random are windows
const R_MAP = {};
let R_TIMER = 0;
function randState(cls) {
  const k = cls?.id || '_';
  return (R_MAP[k] ||= { last: '', used: new Set(), groups: null, groupN: 4, noRepeat: false });
}
const NOISE = { stream: null, analyser: null, level: 0, limit: 60, warnAt: 0, holdUntil: 0, beep: true };
function noiseLimit() { return S?.settings?.noiseLimit ?? NOISE.limit; }
function noiseBeep() { return S?.settings?.noiseBeep ?? NOISE.beep; }
let SIG_COLOR = '#3b6cf6';
const SIG_COLORS = ['#3b6cf6', '#e63946', '#2a9d8f', '#e76f51', '#7b2cbf', '#1d3557'];
function toolBody(name) {
  const cls = currentClass();
  switch (name) {
    case 'timer': {
      const T = (S.settings.timerTool ||= { min: 4, label: 'Work time', sound: 'bell' });
      return `<div class="tt">
      <div class="tt-presets">${[0.5, 1, 2, 3, 5, 10, 15].map(m => `<button data-action="quick-timer" data-m="${m}"><b>${m < 1 ? '30' : m}</b><small>${m < 1 ? 'sec' : 'min'}</small></button>`).join('')}</div>
      <div class="tt-custom">
        <div class="tt-step"><button data-action="tt-step" data-d="-0.5" title="30 seconds less" aria-label="30 seconds less">${IC('ico:minus')}</button><label><input id="tt-min" type="number" min="0.5" step="0.5" value="${T.min}" data-action-input="tt-field" data-k="min"><span>min</span></label><button data-action="tt-step" data-d="0.5" title="30 seconds more" aria-label="30 seconds more">${IC('ico:plus')}</button></div>
        <input id="tt-label" placeholder="Label (optional)" value="${esc(T.label)}" data-action-input="tt-field" data-k="label">
        <div class="tt-row"><button class="tt-snd ${T.sound === 'none' ? 'off' : ''}" data-action="tt-mute" title="${T.sound === 'none' ? 'Sound off: click to turn on' : 'Click for no sound at the end'}">${IC(T.sound === 'none' ? 'ico:mute' : 'ico:bell')}</button><select id="tt-sound" data-action-change="tt-sound">${soundOptions(T.sound === 'none' ? (T.lastSound || 'bell') : T.sound)}</select></div>
        <button class="tt-go" data-action="custom-timer">${IC('ico:play')} Start</button>
      </div></div>`;
    }
    case 'points': {
      if (!cls) return '<div class="muted">Points are kept per class. Show a class first.</div>';
      return cls.points.map((t, i) => `<div class="team"><input value="${esc(t.name)}" data-bind="${clsPath(cls)}.points.${i}.name"><button class="btn ic-btn" data-action="pt" data-i="${i}" data-d="-1" aria-label="Subtract point">${IC('ico:minus')}</button><span class="score">${t.score}</span><button class="btn primary ic-btn" data-action="pt" data-i="${i}" data-d="1" aria-label="Add point">${IC('ico:plus')}</button>${cls.points.length > 1 ? `<button class="iconbtn" data-action="pt-del-row" data-i="${i}" title="Remove ${esc(t.name)}" aria-label="Remove team">${IC('ico:close')}</button>` : ''}</div>`).join('') +
        `<div class="row"><button class="btn small ic-btn" data-action="pt-add">${IC('ico:plus')} Team</button><button class="btn small" data-action="pt-reset">Reset scores</button></div>`;
    }
    case 'noise': {
      const lim = noiseLimit(), beepOn = noiseBeep();
      return `<div class="meter" id="nm"><div></div><span class="lim" style="left:${lim}%"></span></div>
      ${S.settings.noiseDyn ? `<div class="dyn-scale">${DYNAMICS.map(d => `<span>${d}</span>`).join('')}</div>` : ''}
      <div class="meter-label" id="nm-label">${NOISE.stream ? '…' : 'Microphone off'}</div>
      <label class="fld"><span>Too-loud limit${S.settings.noiseDyn ? ` <b class="dyn" id="nm-limdyn">${dynOf(lim)}</b>` : ''}</span><input type="range" min="10" max="100" value="${lim}" data-action-input="noise-limit"></label>
      <label class="chk"><input type="checkbox" ${S.settings.noiseDyn ? 'checked' : ''} data-action-change="noise-dyn"> Show as dynamics (pp p mp mf f ff)</label>
      <label class="chk"><input type="checkbox" ${beepOn ? 'checked' : ''} data-action-change="noise-beep"> Chime when too loud</label>
      ${NOISE.stream ? '<button class="btn" data-action="noise-stop">Stop microphone</button>' : '<button class="btn primary" data-action="noise-start">Start microphone</button>'}`;
    }
    case 'random': {
      if (!cls) return '<div class="muted">Show a class to use its roster.</div>';
      if (!cls.roster.length) return `<div class="muted" style="margin-bottom:6px">No student names in ${esc(cls.name)} yet. Paste one name per line below:</div>
        <textarea id="rand-quick-ta" rows="4" placeholder="Alex\nBrianna\nCarlos…"></textarea>
        <div class="row"><button class="btn primary grow" data-action="rand-quick-add">Add names</button><button class="btn" data-action="rand-open-roster">Open setup</button></div>`;
      const rs = randState(cls);
      const left = cls.roster.filter(n => !rs.used.has(n)).length;
      return `<div class="rand-out" id="rand-out">${esc(rs.last || '—')}</div>
        <div class="row"><button class="btn primary grow" data-action="rand-pick">Pick a student</button><label class="chk small"><input type="checkbox" id="rand-norep" ${rs.noRepeat ? 'checked' : ''} data-action-change="rand-norep"> No repeats</label></div>
        ${rs.noRepeat ? `<div class="row small muted"><span>${left} of ${cls.roster.length} left</span><span class="grow"></span><button class="btn small" data-action="rand-reset">Reset</button></div>` : ''}
        <div class="row"><span class="small muted">Groups of</span><input type="number" min="2" max="12" value="${rs.groupN}" style="width:60px" data-action-input="rand-n"><button class="btn" data-action="rand-groups">Make groups</button></div>
        ${rs.groups ? `<div class="groups">${rs.groups.map((g, i) => `<div><b>Group ${i + 1}</b><br>${g.map(esc).join('<br>')}</div>`).join('')}</div>` : ''}`;
    }
    case 'signal': return `<div class="sig-grid">${SIGNALS.map((s, i) => `<button class="${P.signal?.text === s.text ? 'active' : ''}" style="background:${s.color}" data-action="signal" data-i="${i}">${s.text}</button>`).join('')}</div>
      <div class="sig-swatches">${SIG_COLORS.map(c => `<button type="button" class="sig-sw ${SIG_COLOR === c ? 'on' : ''}" style="background:${c}" data-action="sig-col" data-c="${c}" aria-label="Signal color"></button>`).join('')}</div>
      <div class="row"><input id="sig-custom" class="grow" placeholder="Custom signal…" onkeydown="if(event.key==='Enter'){event.preventDefault();A['signal-custom']();}"><button class="btn" data-action="signal-custom">Show</button></div>
      <button class="btn" data-action="signal-clear">Clear signal</button>`;
  }
  return '';
}
const clsPath = cls => `classes.${S.classes.indexOf(cls)}`;
function soundOptions(sel) {
  return Object.entries(BUILTIN_SOUNDS).map(([k, v]) => `<option value="${k}" ${sel === k ? 'selected' : ''}>${v}</option>`).join('') +
    audioFiles().map(([id, f]) => `<option value="file:${id}" ${sel === 'file:' + id ? 'selected' : ''}>${esc(f.name)}</option>`).join('');
}
async function noiseStart() {
  try {
    const c = ac(); c.resume().catch(() => {});
    NOISE.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    await c.resume();
    const src = c.createMediaStreamSource(NOISE.stream);
    NOISE.analyser = c.createAnalyser(); NOISE.analyser.fftSize = 1024; src.connect(NOISE.analyser);
    NOISE.buf = new Float32Array(NOISE.analyser.fftSize);
  } catch (e) {
    const isMac = /Mac/i.test(navigator.platform || navigator.userAgent || '');
    const msg = e?.name === 'NotAllowedError'
      ? (isMac ? 'Microphone blocked — allow Rehearsal in System Settings → Privacy & Security → Microphone.' : 'Microphone blocked — allow microphone access in your browser or system privacy settings.')
      : 'Microphone unavailable — check your mic connection and permissions.';
    toast(msg, 4500); NOISE.stream = null;
  }
  rerenderTool('noise');
}
function noiseStop() { NOISE.stream?.getTracks().forEach(t => t.stop()); NOISE.stream = null; NOISE.analyser = null; rerenderTool('noise'); }
// noise level (0–100) as a music dynamic, pp … ff, in six equal bands
const DYNAMICS = ['pp', 'p', 'mp', 'mf', 'f', 'ff'];
const dynOf = L => DYNAMICS[clamp(Math.floor(L / (100 / 6)), 0, 5)];
function tickNoise() {
  if (!NOISE.analyser || !P.tools.noise) return;
  if (Date.now() < NOISE.holdUntil) return; // pause briefly after our own warning chime so it doesn't self-trigger
  NOISE.analyser.getFloatTimeDomainData(NOISE.buf);
  let sum = 0; for (const v of NOISE.buf) sum += v * v;
  const db = 20 * Math.log10(Math.sqrt(sum / NOISE.buf.length) + 1e-6); // ~ -60 (quiet) .. 0 (loud)
  const lvl = clamp((db + 60) / 50 * 100, 0, 100);
  NOISE.level = NOISE.level * 0.7 + lvl * 0.3;
  const bar = $('#nm > div'), lab = $('#nm-label'); if (!bar) return;
  const L = NOISE.level, lim = noiseLimit();
  bar.style.width = L + '%';
  bar.style.background = L > lim ? '#e63946' : L > lim * 0.75 ? '#f4a261' : '#2a9d8f';
  const html = S.settings.noiseDyn
    ? `<span class="dyn">${dynOf(L)}</span>${L > lim ? ` <span class="dyn-warn">${IC('ico:loud')} Too loud (limit ${dynOf(lim)})</span>` : ''}`
    : L > lim ? IC('ico:loud') + ' Too loud!' : L > lim * 0.75 ? IC('ico:mid') + ' Getting loud' : L > lim * 0.4 ? IC('ico:good') + ' Good' : IC('ico:mute') + ' Quiet';
  if (lab.__h !== html) { lab.__h = html; lab.innerHTML = html; }
  if (L > lim && noiseBeep() && Date.now() - NOISE.warnAt > 5000) {
    NOISE.warnAt = Date.now();
    NOISE.holdUntil = Date.now() + 1300;
    playSound('ding');
  }
}

// ============================================================ EDITOR (moved to web/editor.js)


// ============================================================ actions
const A = {
  tab: el => { TAB = el.dataset.tab; window.RESOURCES?.pauseScan(); renderEditor(); },
  'res-files': () => { window.RESOURCES?.openTab('files'); TAB = 'resources'; renderEditor(); },
  present: () => go('present'),
  edit: () => { exitFullscreen(); go('edit'); },
  fullscreen: () => {
    if (native('fullscreen')) return;
    if (isWebFullscreen()) { exitFullscreen(); return; }
    const el = document.documentElement, req = el.requestFullscreen || el.webkitRequestFullscreen;
    const hint = () => toast('On iPad, use Share → Add to Home Screen for full screen.', 3800);
    if (!req) return hint();
    try { const p = req.call(el); if (p && typeof p.catch === 'function') p.catch(hint); } catch { hint(); }
  },
  // dock / tools
  tool: el => {
    const n = el.dataset.tool;
    if (P.tools[n]) { delete P.tools[n]; if (n === 'noise') noiseStop(); renderTools(); renderDock(); return; }
    const saved = S.settings.toolPos?.[n];
    P.tools[n] = saved ? { x: saved.x * innerWidth, y: saved.y * innerHeight } : { x: 40, y: 110 };
    renderTools(); placeTool(n, !saved); renderDock();
  },
  'tool-close': el => { const n = el.dataset.tool; delete P.tools[n]; if (n === 'noise') noiseStop(); renderTools(); renderDock(); },
  'quick-timer': el => {
    const m = Number(el.dataset.m), T = S.settings.timerTool || {};
    const typed = $('#tt-label')?.value?.trim();
    const defLbl = m < 1 ? '30 seconds' : `${m} minute${m > 1 ? 's' : ''}`;
    const label = typed && typed !== 'Work time' ? typed : defLbl;
    startTimer({ label, minutes: m, sound: T.sound || 'bell' });
    if (P.tools.timer) { delete P.tools.timer; renderTools(); renderDock(); }
  },
  'custom-timer': () => {
    const T = S.settings.timerTool || {};
    startTimer({ label: $('#tt-label').value || 'Timer', minutes: Number($('#tt-min').value) || 1, sound: T.sound || $('#tt-sound').value });
    if (P.tools.timer) { delete P.tools.timer; renderTools(); renderDock(); }
  },
  'comp-quick-timer': () => { startTimer({ label: '2 minutes', minutes: 2, sound: S.settings.timerTool?.sound || 'bell' }); tick(); },
  'unpin-schedule': () => { P.pinned = null; S.settings.lastPinned = ''; save(); P.layoutKey = ''; onClassSwitched(); renderDock(); tick(); toast('Following your bell schedule.'); },
  'fb-audio-stop': () => { fbStopAudio(); renderDock(); },
  'ie-priv-toggle': () => { P.showPrivNotes = !P.showPrivNotes; P.sideKey = ''; tick(); },
  'tl-enable-all': el => { const c = S.classes[+el.dataset.ci] || selClass(); if (!c) return; c.automations.forEach(a => a.enabled = true); save(); tlRerender(); toast(`Turned on ${c.automations.length} automations for ${c.name}.`); },
  'tt-step': el => { const T = (S.settings.timerTool ||= {}), i = $('#tt-min'); T.min = Math.max(0.5, Math.round(((Number(i?.value) || 0) + Number(el.dataset.d)) * 2) / 2); if (i) i.value = T.min; save(); },
  'tt-mute': () => { const T = (S.settings.timerTool ||= {}); if (T.sound === 'none') T.sound = T.lastSound || 'bell'; else { T.lastSound = T.sound || 'bell'; T.sound = 'none'; } save(); rerenderTool('timer'); },
  'timer-mute': el => { const tm = P.timers.find(t => t.id === el.dataset.id); if (!tm) return; if (tm.sound === 'none') { tm.sound = S.settings.timerTool?.lastSound || 'bell'; tm.muted = false; } else tm.muted = !tm.muted; renderTimers(); },
  'timer-pause': el => { const tm = P.timers.find(t => t.id === el.dataset.id); if (!tm || tm.doneAt) return; if (tm.pausedLeft != null) { tm.endAt = onClockSecond(Date.now() + tm.pausedLeft); tm.pausedLeft = null; } else tm.pausedLeft = tm.endAt - Date.now(); updateTimers(); if (P.companion) tick(); },
  'timer-add': el => { const tm = P.timers.find(t => t.id === el.dataset.id); if (!tm) return; tm.doneAt = 0; if (tm.pausedLeft != null) tm.pausedLeft += 60000; else tm.endAt = Math.max(tm.endAt, Date.now()) + 60000; tm.total = Math.max(tm.total, timerLeft(tm)); renderTimers(); },
  'timer-full': el => {
    const tm = P.timers.find(t => t.id === el.dataset.id); if (!tm) return;
    tm.full = !tm.full;
    if (tm.full) {
      P.timers.forEach(o => { if (o !== tm) o.full = false; });
      if (P.tools.timer) { delete P.tools.timer; renderTools(); renderDock(); }
    }
    renderTimers();
  },
  'timer-x': el => { P.timers = P.timers.filter(t => t.id !== el.dataset.id); renderTimers(); },
  'overlay-dismiss': () => { if (P.overlay) P.overlay.until = 0; tick(); },
  'music-stop': () => { stopMusic(); renderDock(); },
  'music-stop-ed': () => stopMusic(true),
  pt: el => { const c = currentClass(); if (!c) return; c.points[el.dataset.i].score += Number(el.dataset.d); save(); rerenderTool('points'); },
  'pt-add': () => { const c = currentClass(); if (!c) return; c.points.push({ name: `Team ${c.points.length + 1}`, score: 0 }); save(); rerenderTool('points'); },
  'pt-del-row': el => { const c = currentClass(), i = +el.dataset.i; if (!c || c.points.length <= 1 || !c.points[i]) return; const prev = JSON.parse(JSON.stringify(c.points)), name = c.points[i].name; c.points.splice(i, 1); save(); rerenderTool('points'); undoToast(`Removed “${name}”.`, () => { c.points = prev; save(); rerenderTool('points'); }); },
  'pt-reset': () => { const c = currentClass(); if (!c || !c.points.some(p => p.score)) return; const prev = JSON.parse(JSON.stringify(c.points)); c.points.forEach(p => p.score = 0); save(); rerenderTool('points'); undoToast('Reset all team scores to 0.', () => { c.points = prev; save(); rerenderTool('points'); }); },
  'noise-start': () => noiseStart(),
  'noise-stop': () => noiseStop(),
  'rand-quick-add': el => {
    // a Random window and a pinned Random tab can both be showing: read the box next to the button that was clicked
    const c = currentClass(), raw = (el?.closest('.ct, .tool')?.querySelector('#rand-quick-ta') || $('#rand-quick-ta'))?.value || '';
    if (!c) return;
    const names = raw.split(/\r?\n|,/).map(x => x.trim()).filter(Boolean);
    if (!names.length) return toast('Paste at least one student name first.');
    c.roster.push(...names); save(); rerenderTool('random');
    toast(`Added ${names.length} student${names.length === 1 ? '' : 's'} to ${c.name}.`);
  },
  // The roster is under Present screens → More, which has every class (even one not on a bell schedule).
  'rand-open-roster': () => { const c = currentClass(); if (c) SEL_CLASS = c.id; showSetupSub('screens'); SC_SEC = 'more'; go('edit'); },
  'rand-reset': () => { const c = currentClass(); if (!c) return; const rs = randState(c); rs.used.clear(); rerenderTool('random'); },
  'rand-pick': () => {
    const c = currentClass(); if (!c?.roster.length) return;
    const rs = randState(c);
    clearInterval(R_TIMER);
    let pool = c.roster; if (rs.noRepeat) { pool = c.roster.filter(n => !rs.used.has(n)); if (!pool.length) { rs.used.clear(); pool = c.roster; } }
    const outs = document.querySelectorAll('.rand-out'); let n = 0;   // the window and a pinned tab can both be showing
    R_TIMER = setInterval(() => {
      const name = c.roster[Math.floor(Math.random() * c.roster.length)]; outs.forEach(o => { o.textContent = name; });
      if (++n > 14) { clearInterval(R_TIMER); R_TIMER = 0; rs.last = pool[Math.floor(Math.random() * pool.length)]; rs.used.add(rs.last); rerenderTool('random'); playSound('ding'); }
    }, 65);
  },
  'rand-groups': () => {
    const c = currentClass(); if (!c?.roster.length) return;
    const rs = randState(c);
    const names = [...c.roster].sort(() => Math.random() - 0.5); const n = Math.max(1, Math.ceil(names.length / rs.groupN));
    rs.groups = [...Array(n)].map(() => []); names.forEach((x, i) => rs.groups[i % n].push(x)); rerenderTool('random');
  },
  'sig-col': el => { SIG_COLOR = el.dataset.c || '#3b6cf6'; rerenderTool('signal'); },
  signal: el => { P.signal = { ...SIGNALS[el.dataset.i] }; rerenderTool('signal'); tick(); },
  'signal-custom': () => { const v = $('#sig-custom')?.value.trim(); if (v) { P.signal = { text: v, color: SIG_COLOR }; rerenderTool('signal'); tick(); } },
  'signal-clear': () => { P.signal = null; rerenderTool('signal'); tick(); },
  'agenda-prev': () => { const t = now(), c = context(t); if (c.cls) P.agendaOverride[c.key] = Math.max(0, agendaStep(c, t) - 1); tick(); },
  'agenda-next': () => { const t = now(), c = context(t); if (c.cls) P.agendaOverride[c.key] = Math.min(c.cls.agenda.length - 1, agendaStep(c, t) + 1); tick(); },
  stage: el => { const c = context(now()); if (c.cls) { if ((P.stageSel[c.key] || 'warmup') !== el.dataset.id) stopMusicHosts(); P.stageSel[c.key] = el.dataset.id; } P.stageKey = ''; if (P.groupMenu) { P.groupMenu = null; renderGroupMenu(); } tick(); },
  'stage-back': () => { const r = stageNativeRes(true); if (r) native('webCmd', { id: 'stage-' + r.id, action: 'back' }); },
  'stage-fwd': () => { const r = stageNativeRes(true); if (r) native('webCmd', { id: 'stage-' + r.id, action: 'forward' }); },
  'stage-reload': () => { const r = stageNativeRes(); if (r) native('webCmd', { id: 'stage-' + r.id, action: 'reload' }); P.stageKey = ''; tick(); },
  'stage-slideshow': () => {
    const r = stageNativeRes(true); if (!r) return;
    r.mode = r.mode === 'present' ? 'embed' : 'present';
    P.forceStageUrl = r.id;
    P.webModeMenu = null; renderWebModeMenu();
    save(); P.stageKey = ''; WIN.lastSync = '';
    tick();
    if (isNativeWeb(r)) native('webCmd', { id: 'stage-' + r.id, action: 'load', url: resTargetURL(r) });
  },
  'stage-native': () => {
    const r = stageNativeRes(true); if (!r) return;
    r.native = !isNativeWeb(r);
    if (r.native) P.forceStageUrl = r.id;
    save(); P.stageKey = ''; WIN.lastSync = '';
    tick();
  },
  'web-markup-toggle': el => {
    const target = el.dataset.target, id = el.dataset.id;
    if (target === 'stage') {
      const r = findRes(id); if (!r) return;
      const turningOn = !r.markupMode;
      r.markupMode = turningOn;
      if (!turningOn) P.forceStageUrl = r.id;
      if (turningOn) {
        window.closeAllPdfAnnot?.();
        P.ink.on = true; P.ink.interact = false;
      } else if (P.ink.on) {
        P.ink.on = false; P.ink.shapesOpen = false; P.ink.interact = false;
      }
      save(); P.stageKey = ''; WIN.lastSync = '';
      updateInkUI(); renderDock();
      tick();
    } else {
      const w = findWin(id); if (!w) return;
      const t = winRes(w) || w;
      const turningOn = !t.markupMode;
      t.markupMode = turningOn;
      if (turningOn) { window.closeAllPdfAnnot?.(); P.ink.on = true; P.ink.interact = false; }
      else if (P.ink.on) { P.ink.on = false; P.ink.interact = false; }
      save(); WIN.sig = ''; WIN.lastSync = '';
      updateInkUI(); renderDock();
      renderWins(context(now()), true);
    }
  },
  'stage-app': el => {
    const a = findStageExternalApp(el.dataset.key);
    if (a) dockStageApp(a, true);
  },
  'stage-app-close': (el, e) => {
    e?.stopPropagation?.();
    const k = el.dataset.key;
    const list = pinnedApps(), idx = list.findIndex(p => appKey(p) === k);
    if (idx >= 0) list.splice(idx, 1);
    if (P.dockedApp && appKey(P.dockedApp) === k) {
      undockStageApp(true);
      P.dockedApp = null;
    }
    const ctx = context(now());
    if (ctx.mode === 'class' && P.stageSel[ctx.key] === 'app:' + k) {
      P.stageSel[ctx.key] = 'warmup';
    }
    save(); P.stageKey = ''; tick();
  },
  'dock-realign': () => {
    if (!P.dockedApp) return;
    P.lastDockRectSig = '';
    syncDockedApp(true);
  },
  'dock-float': () => {
    if (!P.dockedApp) return;
    launchCompanionApp(P.dockedApp);
  },
  'dock-pin': el => {
    const a = findStageExternalApp(el.dataset.key) || P.dockedApp;
    if (a) togglePinApp(a);
  },
  'dock-launch': el => {
    const a = findStageExternalApp(el.dataset.key) || P.dockedApp;
    if (!a) return;
    if (a.bundleId) native('launchApp', { bundleId: a.bundleId });
    toast(`Launching ${a.app || 'app'}…`);
    setTimeout(() => { native('listAppWindows'); P.lastDockRectSig = ''; syncDockedApp(true); }, 1800);
  },
  'web-mode-menu': el => {
    const target = el.dataset.target, id = el.dataset.id;
    const same = P.webModeMenu && P.webModeMenu.target === target && P.webModeMenu.id === id;
    P.webModeMenu = same ? null : { target, id };
    renderWebModeMenu();
    if (target === 'win') { WIN.sig = ''; renderWins(context(now()), true); if (P.webModeMenu) renderWebModeMenu(); }
    else tick();
  },
  'web-mode-close': () => {
    P.webModeMenu = null; renderWebModeMenu();
    WIN.sig = ''; renderWins(context(now()), true); tick();
  },
  'web-mode-set': el => {
    const target = el.dataset.target, id = el.dataset.id, wantNative = el.dataset.native === '1';
    P.webModeMenu = null; renderWebModeMenu();
    if (target === 'stage') {
      const r = findRes(id); if (!r) return;
      r.native = wantNative;
      if (r.native) P.forceStageUrl = r.id;
      save(); P.stageKey = ''; WIN.lastSync = '';
      tick();
    } else {
      const w = findWin(id); if (!w) return;
      w.native = wantNative;
      save(); WIN.sig = ''; WIN.lastSync = '';
      renderWins(context(now()), true);
    }
  },
  'open-external': el => { const u = el.dataset.url; if (!native('openExternal', { url: u })) window.open(u, '_blank'); },
  'open-drive': el => native('openDrive', { url: el.dataset.url }),
  // free windows
  'win-menu': () => { P.winMenu = !P.winMenu; renderWinMenu(); renderDock(); },
  'win-tile': () => { P.winMenu = false; renderWinMenu(); renderDock(); tileWindows(); },
  'wm-web': () => { if (!IS_NATIVE) return; const w = addWindow({ kind: 'web', url: '' }); setTimeout(() => $(`[data-wurl="${w.id}"]`)?.focus(), 30); },
  'wm-files': () => {
    const ex = winList().find(w => w.kind === 'files');
    if (ex) { P.winMenu = false; renderWinMenu(); renderDock(); bringToFront(ex); setTimeout(() => $(`.win[data-win="${ex.id}"] .fb-search`)?.focus(), 30); return; }
    const w = addWindow({ kind: 'files' }, { w: 0.46, h: 0.72 });
    setTimeout(() => $(`.win[data-win="${w.id}"] .fb-search`)?.focus(), 40);
  },
  'wm-file': async () => { P.winMenu = false; renderWinMenu(); renderDock(); const fs = await pickFile('application/pdf,image/*,video/*,audio/*,.mxl,.musicxml,.mscz,.mscx', true); for (const f of fs) { const id = await storeFile(f); addWindow(spIsScoreName(f.name) ? { kind: 'score', score: { fileId: id, name: f.name } } : { kind: 'file', fileId: id }); } },
  'wm-score': async () => {
    P.winMenu = false; renderWinMenu(); renderDock();
    // reopen the score you used last, or open Score Practice with its friendly dropzone empty state
    const lib = typeof spLibrary === 'function' ? spLibrary() : [];
    const pick = lib.find(x => x.id === S.settings.lastScore) || lib[0];
    if (pick) { const saved = S.scoreSettings?.[pick.id]; addWindow({ kind: 'score', score: saved ? JSON.parse(JSON.stringify(saved)) : { fileId: pick.id, name: S.files[pick.id]?.name } }); return; }
    addWindow({ kind: 'score', score: { name: 'Score Practice' } }, { w: 0.68, h: 0.8 }); },
  'wm-apps': () => { P.appPick = 'loading'; renderWinMenu(); native('listAppWindows'); },
  'wm-app': el => {
    const a = P.appPick?.windows?.[+el.dataset.i]; if (!a) return;
    dockStageApp(a, true);
  },
  'wm-app-float': (el, e) => {
    e?.stopPropagation?.();
    const a = P.appPick?.windows?.[+el.dataset.i]; if (!a) return;
    launchCompanionApp(a);
  },
  'wm-pin-app': el => {
    const p = pinnedApps().find(x => appKey(x) === el.dataset.key); if (!p) return;
    dockStageApp(p, true);
  },
  'wm-pin-float': (el, e) => {
    e?.stopPropagation?.();
    const p = pinnedApps().find(x => appKey(x) === el.dataset.key); if (!p) return;
    launchCompanionApp(p);
  },
  'app-pin': (el, e) => {
    e?.stopPropagation?.();
    const k = el.dataset.key;
    const live = el.dataset.i != null ? P.appPick?.windows?.[+el.dataset.i] : null;
    const item = live || (P.lastApps || []).find(w => appKey(w) === k) || pinnedApps().find(p => appKey(p) === k);
    if (item) togglePinApp(item);
  },
  'comp-apps-toggle': () => {
    P.compAppsHover = false;
    P.compAppsOpen = !P.compAppsOpen;
    if (P.compAppsOpen) native('listAppWindows');
    tick();
  },
  'comp-apps-close': () => { P.compAppsOpen = false; P.compAppsHover = false; tick(); },
  'comp-apps-refresh': () => { native('listAppWindows'); },
  'comp-app-switch': el => {
    const k = el.dataset.key;
    const item = compAppsCombined().find(a => appKey(a) === k);
    if (item) launchCompanionApp(item);
  },
  'comp-app-pin': (el, e) => {
    e?.stopPropagation?.();
    const k = el.dataset.key;
    const item = compAppsCombined().find(a => appKey(a) === k);
    if (item) togglePinApp(item);
  },
  'comp-pin-cur': () => {
    if (!P.companion?.appName) return;
    togglePinApp({ app: P.companion.appName, bundleId: P.companion.bundleId || '', title: P.companion.title || '', appIcon: P.companion.appIcon || '', preview: P.companion.preview || '' });
  },
  'companion-exit': () => { P.companion = null; P.compAppsOpen = false; P.compAppsHover = false; native('companionExit'); tick(); },
  perm: el => native('requestPermission', { which: el.dataset.which }),
  'app-done': () => { /* clicking Rehearsal already ended editing; this just re-renders */ WIN.sig = ''; },
  'app-front': el => { const w = findWin(el.dataset.id); if (!w) return; if (w.status === 'not-running') native('launchApp', { bundleId: w.bundleId }); else native('webCmd', { id: w.id, action: 'front' }); },
  'wm-cal': () => { const w = addWindow({ kind: 'cal' }); w.w = 0.62; w.h = 0.8; save(); applyWinGeom(); },
  'av-cal': () => calibrateSync(),
  'vol-test': () => { const c = acForPlayback(); [60, 64, 67, 72].forEach((m, i) => { const t = c.currentTime + 0.05 + i * 0.25, o = c.createOscillator(), g = c.createGain(); o.type = 'triangle'; o.frequency.value = 440 * Math.pow(2, (m - 69) / 12); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.4, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5); o.connect(g).connect(musicOut(c)); o.start(t); o.stop(t + 0.55); }); },
  'audio-reset': () => { stopMusicHosts(); resetAudioEngine(); toast('Sound engine reset.'); },
  'wm-yt': () => { const w = addWindow({ kind: 'yt' }); w.w = 0.6; w.h = 0.7; save(); applyWinGeom(); },
  'wm-rec': () => { const ex = winList().find(w => w.kind === 'rec'); if (ex) return bringToFront(ex); addWindow({ kind: 'rec' }, { w: 0.42, h: 0.72 }); },
  'wm-piano': () => { window.__spaceTarget = 'piano'; const ex = winList().find(w => w.kind === 'piano'); if (ex) return bringToFront(ex); addWindow({ kind: 'piano' }, { w: 0.68, h: 0.74 }); },
  'wm-solboard': () => { const ex = winList().find(w => w.kind === 'solboard'); if (ex) return bringToFront(ex); addWindow({ kind: 'solboard' }, { w: 0.34, h: 0.84 }); },
  'wm-bandscales': () => { const ex = winList().find(w => w.kind === 'bandscales'); if (ex) return bringToFront(ex); addWindow({ kind: 'bandscales' }, { w: 0.84, h: 0.86 }); },
  'wm-vocabgames': () => { const ex = winList().find(w => w.kind === 'vocabgames'); if (ex) return bringToFront(ex); addWindow({ kind: 'vocabgames' }, { w: 0.78, h: 0.84 }); },
  'games-menu': () => { P.gamesMenu = !P.gamesMenu; renderGamesMenu(); renderDock(); },
  'wm-games': () => { P.gamesPick = !P.gamesPick; renderWinMenu(); },
  'wm-theory': () => { const ex = winList().find(w => w.kind === 'theory'); if (ex) return bringToFront(ex); addWindow({ kind: 'theory' }, { w: 0.78, h: 0.84 }); },
  'side-prog-exp': () => { const c = context(now()).cls; if (!c) return; c.sideProgOpen = !c.sideProgOpen; save(); P.sideKey = ''; },
  'side-prog-chk': el => {
    const c = context(now()).cls, it = c?.progress?.find(i => i.id === el.dataset.iid), s = it?.steps?.find(x => x.id === el.dataset.sid); if (!s) return;
    s.done = !s.done; it.updated = Date.now(); if (s.done && it.status === 'red') it.status = 'yellow';
    save(); P.sideKey = ''; refreshWidgetsKeep('prog');
  },
  'wm-prog': () => { const ex = winList().find(w => w.kind === 'prog'); if (ex) return bringToFront(ex); const w = addWindow({ kind: 'prog' }); w.w = 0.5; w.h = 0.8; save(); applyWinGeom(); },
  'wm-sight': () => { const w = addWindow({ kind: 'sight', sr: srDefaults() }); w.w = 0.7; w.h = 0.85; save(); applyWinGeom(); },
  'wm-rocket': () => {
    const w = addWindow({ kind: 'rocket' }); w.w = 0.82; w.h = 0.86; save(); applyWinGeom();
    setTimeout(() => { const f = document.querySelector(`.win[data-win="${w.id}"] .rocket-frame`); try { f?.focus(); f?.contentWindow?.focus(); } catch {} }, 120);
  },
  'wm-rush': () => {
    const w = addWindow({ kind: 'rush' }); w.w = 0.78; w.h = 0.84; save(); applyWinGeom();
    setTimeout(() => { const f = document.querySelector(`.win[data-win="${w.id}"] .rush-frame`); try { f?.focus(); f?.contentWindow?.focus(); } catch {} }, 120);
    ensureRushKeyForwarder();
  },
  'wm-warmup': () => addWindow({ kind: 'warmup' }),
  'wm-res': el => addWindow({ kind: 'res', resId: el.dataset.id }),
  'wm-lib': el => { const id = el.dataset.id, n = S.files[id]?.name; addWindow(spIsScoreName(n) ? { kind: 'score', score: { fileId: id, name: n } } : { kind: 'file', fileId: id }); },
  'wm-closeall': () => { stopAllPresentAudio(); dropGradeCard($('#p-wins')); const k = curWinKey(); S.windows[k] = []; P.winMenu = false; save(); renderWinMenu(); renderDock(); renderWins(context(now()), true); },
  'win-close': el => {
    const closing = winList().find(w => w.id === el.dataset.id);
    if (closing?.kind === 'rec' && REC.state !== 'idle') {
      if (REC.state === 'rec' || REC.state === 'countin') { recStop(); return toast('Recording stopped. Save or delete it, then close the window.'); }
      if (REC.state === 'review') return toast('Save or delete the recording first.');
    }
    if (closing) stopAllPresentAudio({ closing });
    const k = curWinKey(); S.windows[k] = winList(k).filter(w => w.id !== el.dataset.id); save(); renderWins(context(now()), true);
  },
  'win-zoom-reset': el => { const w = findWin(el.dataset.id); if (w) { w.zoom = 1; applyZoom(w); save(); } },
  'bm-open': el => {
    const b = bmFind(el.dataset.id), w = findWin(el.dataset.win); BM.open = null; renderBmMenu();
    if (b?.url && w) openWebAddress(w, b.url);
  },
  'bm-folder': el => { const o = BM.open; BM.open = o && o.folderId === el.dataset.id && o.winId === el.dataset.win ? null : { winId: el.dataset.win, folderId: el.dataset.id }; renderBmMenu(); },
  'bm-star': el => {
    const isStage = el.dataset.target === 'stage';
    const target = isStage ? findRes(el.dataset.id) : findWin(el.dataset.id);
    if (!target?.url) return;
    S.bookmarks ||= [];
    if (S.bookmarks.some(b => b.url === target.url)) return toast('Already bookmarked.');
    const title = (target.title || (isStage ? guessTitle(target.url) : winTitle(target))).slice(0, 60);
    S.bookmarks.push({ id: uid(), title, url: target.url }); save(); WIN.sig = ''; toast('Bookmarked.');
  },
  'bm-chrome': () => native('chromeBookmarks'),
  'bm-cancel': () => { BM.profiles = null; renderEditor(); },
  'bm-import': el => {
    const p = BM.profiles[+el.dataset.i]; if (!p) return;
    if ((S.bookmarks || []).length && !confirm(`Replace your ${bmCount()} Rehearsal bookmarks with ${p.count} from “${p.name}”?`)) return;
    S.bookmarks = [...p.bar, ...(p.other.length ? [{ id: uid(), title: 'Other bookmarks', children: p.other }] : [])];
    BM.profiles = null; save(); renderEditor(); toast(`Imported ${bmCount()} bookmarks.`);
  },
  'bm-add': () => { const u = prompt('Web address to bookmark:'); if (!u) return; const url = /^https?:\/\//.test(u.trim()) ? u.trim() : 'https://' + u.trim(); const t = prompt('Name:', guessTitle(url)) || url; (S.bookmarks ||= []).push({ id: uid(), title: t, url }); save(); renderEditor(); },
  'bm-del': el => { const strip = list => list.filter(b => b.id !== el.dataset.id).map(b => b.children ? { ...b, children: strip(b.children) } : b); S.bookmarks = strip(S.bookmarks || []); save(); renderEditor(); },
  'bm-clear': () => { if (!confirm(IS_NATIVE ? 'Remove all bookmarks from Rehearsal? (Chrome is not affected.)' : 'Remove all bookmarks from Rehearsal?')) return; S.bookmarks = []; save(); renderEditor(); },
  'side-toggle': () => { const cls = context(now()).cls; if (!cls) return; cls.layout = { ...(cls.layout || {}), collapsed: !cls.layout?.collapsed }; applySide(cls); save(); },
  'open-music': el => {
    if (P.winMenu) { P.winMenu = false; renderWinMenu(); renderDock(); }
    const kind = el.dataset.kind, ex = winList().find(w => w.kind === kind);
    if (ex) { bringToFront(ex); return; }
    addWindow({ kind, mu: muDefaults(kind) }, kind === 'tuner' ? { w: 0.72, h: 0.78 } : { w: 0.46, h: 0.68 });
    renderDock();
  },
  'dock-custom': () => { P.dockCustom = !P.dockCustom; P.dockMore = false; renderDockCustom(); renderDock(); },
  'dock-more': () => { if (P.dockCustom) { P.dockCustom = false; renderDockCustom(); } else P.dockMore = !P.dockMore; renderDock(); renderDockMore(); },
  'dock-spot': el => {
    const cfg = dockCfg(), k = el.dataset.spot;
    cfg.pos = k === 'top' ? { mode: 'header' } : k === 'bottom' ? { mode: 'float', x: 0.5, y: 0.955 } : { mode: 'float', x: k === 'left' ? 0.03 : 0.97, y: 0.5, vertical: true };
    save(); renderDock(); renderDockCustom();
  },
  'dock-home': () => { dockCfg().pos = { mode: 'header' }; save(); renderDock(); renderDockCustom(); },
  'dock-reset': () => {
    const prevDock = JSON.parse(JSON.stringify(S.settings.dock || {})), prevHide = S.settings.hideDockAfter;
    S.settings.dock = {}; S.settings.hideDockAfter = 0; save(); renderDock(); renderDockCustom();
    undoToast('Toolbar reset to defaults.', () => { S.settings.dock = prevDock; S.settings.hideDockAfter = prevHide; save(); renderDock(); renderDockCustom(); });
  },
  'tab-group': el => { P.groupMenu = P.groupMenu === el.dataset.id ? null : el.dataset.id; renderGroupMenu(); },
  'group-out': el => {
    const c = ieClass(); if (!c) return; const list = tabItems(c.cls), r = list.find(x => x.id === el.dataset.id); if (!r) return;
    const members = list.filter(x => x.group === r.group); delete r.group;
    const last = members.filter(x => x !== r).pop();
    if (last) { list.splice(list.indexOf(r), 1); list.splice(list.indexOf(last) + 1, 0, r); }
    setTabItems(c.cls, list); tidyGroups(c.cls); save(); P.stageKey = ''; renderGroupMenu();
  },
  'group-rename': el => {
    const c = ieClass(); if (!c) return; const g = (c.cls.groups || []).find(x => x.id === el.dataset.id); if (!g) return;
    const btn = $(`.stage-tabs [data-action="tab-group"][data-id="${g.id}"]`); P.groupMenu = null; renderGroupMenu();
    if (btn) renameInline(btn, g.name, v => { g.name = v; save(); P.stageKey = ''; });
  },
  'group-dissolve': el => {
    const c = ieClass(); if (!c) return;
    for (const r of [...c.cls.resources, ...Object.values(c.cls.tabPlace || {})]) if (r.group === el.dataset.id) delete r.group;
    tidyGroups(c.cls); P.groupMenu = null; renderGroupMenu(); save(); P.stageKey = '';
  },
  'backup-now': async () => { const r = await fetch('/api/backup-now', { method: 'POST', headers: { 'X-Token': TOKEN } }); toast(r.ok ? 'Backup saved.' : 'Could not make a backup.'); loadBackups(); },
  'backup-restore': async el => {
    const n = el.dataset.name; if (!confirm(`Restore the backup from ${backupLabel(n)}? What you have now is saved as a backup first.`)) return;
    clearTimeout(saveTimer); window.__noSave = true;
    const r = await fetch('/api/restore?name=' + encodeURIComponent(n), { method: 'POST', headers: { 'X-Token': TOKEN } });
    if (!r.ok) { window.__noSave = false; return toast('Could not restore that backup.'); }
    try { localStorage.removeItem('rehearsal'); } catch { }
    location.reload();
  },
  'warmup-hide': () => {
    const c = context(now()), cls = c.cls; if (!cls) return;
    const prevSel = P.stageSel[c.key];
    cls.hideWarmup = true; if (prevSel === 'warmup') delete P.stageSel[c.key]; save(); P.stageKey = '';
    undoToast(`Hid the Text tab from ${cls.name}.`, () => { cls.hideWarmup = false; if (prevSel === 'warmup') P.stageSel[c.key] = 'warmup'; save(); P.stageKey = ''; });
  },
  'warmup-show': () => {
    const c = ieClass() || null, cls = c?.cls || selClass(); if (!cls) return; cls.hideWarmup = false;
    if (c && P.winMenu) { P.stageSel[c.key] = 'warmup'; P.winMenu = false; renderWinMenu(); renderDock(); } // from ＋ Open: show it right away
    save(); P.stageKey = ''; if (VIEW !== 'present') renderEditor();
  },
  'res-remove': el => {
    const c = context(now()), cls = c.cls; if (!cls) return;
    const idx = cls.resources.findIndex(x => x.id === el.dataset.id), r = idx >= 0 ? cls.resources[idx] : null; if (!r) return;
    cls.resources.splice(idx, 1);
    const removedWins = [];
    for (const [wk, list] of Object.entries(S.windows || {})) for (let i = list.length - 1; i >= 0; i--) if (list[i].resId === r.id) removedWins.push([wk, list.splice(i, 1)[0]]);
    const prevSel = P.stageSel[c.key];
    if (prevSel === r.id) P.stageSel[c.key] = 'warmup';
    P.stageKey = ''; WIN.sig = ''; save();
    undoToast(`Removed “${r.title || 'tab'}” from ${cls.name}.`, () => {
      cls.resources.splice(Math.min(idx, cls.resources.length), 0, r);
      for (const [wk, w] of removedWins) (S.windows[wk] ||= []).push(w);
      if (prevSel === r.id) P.stageSel[c.key] = r.id;
      P.stageKey = ''; WIN.sig = ''; save();
    });
  },
  'edit-mode': () => {
    P.firstEditClass = null;
    document.activeElement?.blur?.();
    P.editMode = !P.editMode; if (!P.editMode) { P.lookOpen = P.autoDrawer = P.showPrivNotes = false; renderLook(); renderAutoDrawer(); }
    P.sideKey = P.stageKey = ''; if ($('#p-title')) $('#p-title')._h = ''; renderDock();
    if (P.editMode && !ieClass()) toast('Pick a class first.');
  },
  'ag-add': () => { const c = ieClass(); if (!c) return; document.activeElement?.blur?.(); c.cls.agenda.push({ text: 'New step', min: 0 }); save(); P.sideKey = '';
    setTimeout(() => { const t = $$('[data-ie="agenda"]').pop(); if (t) { t.focus(); document.getSelection().selectAllChildren(t); } }, 300); },
  'ag-del': el => { const c = ieClass(); if (!c) return; document.activeElement?.blur?.(); c.cls.agenda.splice(+el.dataset.i, 1); save(); P.sideKey = ''; },
  'ag-cur': el => { const c = ieClass(); if (!c) return; document.activeElement?.blur?.(); P.agendaOverride[c.key] = +el.dataset.i; P.sideKey = ''; },
  'ie-ev-add': () => {
    const kind = $('[data-ie-evkind]').value, title = $('[data-ie-evtext]').value.trim(), time = $('[data-ie-evtime]').value;
    if (!title) return toast('Type the announcement or name first.');
    const who = $('[data-ie-evwho]')?.value, c = ieClass();
    const rep = $('[data-ie-evrep]')?.value || (kind === 'birthday' ? 'yearly' : '');
    S.events.push({ id: uid(), kind, date: dateKey(now()), title, time, repeat: rep, yearly: rep === 'yearly', classes: who === 'this' && c ? [c.cls.id] : [] }); save(); P.sideKey = '';
  },
  'ie-ev-del': el => { document.activeElement?.blur?.(); S.events = S.events.filter(e => e.id !== el.dataset.id); save(); P.sideKey = ''; },
  'clip-open': () => { P.clipOpen = !P.clipOpen; P.clipSel = null; renderClip(); if (VIEW === 'present') renderDock(); },
  'clip-copy': () => clipCopy(),
  'clip-paste': () => clipPaste(),
  'clip-all': () => clipSelectAll(true),
  'clip-none': () => clipSelectAll(false),
  'icons-open': () => { P.iconsOpen = !P.iconsOpen; P.dockCustom = false; if (typeof renderDockCustom === 'function') renderDockCustom(); renderIcons(); },
  'icons-reset': () => {
    const prevIcons = JSON.parse(JSON.stringify(S.settings.icons || {}));
    const prevRes = [];
    for (const c of S.classes) for (const r of c.resources) if (r.icon !== undefined) { prevRes.push([r, r.icon]); delete r.icon; }
    S.settings.icons = {}; save(); P.stageKey = ''; P.sideKey = ''; WIN.sig = ''; renderDock(); renderIcons();
    undoToast('Icons reset to defaults.', () => {
      S.settings.icons = prevIcons;
      for (const [r, ic] of prevRes) r.icon = ic;
      save(); P.stageKey = ''; P.sideKey = ''; WIN.sig = ''; renderDock(); renderIcons();
    });
  },
  'look-open': () => { P.lookOpen = !P.lookOpen; P.autoDrawer = false; renderAutoDrawer(); renderLook(); },
  'look-theme': el => { const c = ieClass(); if (!c) return; const th = c.cls.theme; Object.assign(th, { ...THEMES[el.dataset.k], image: th.image || '', dim: th.dim }); delete th.titleText; delete th.clockText; save(); renderLook(); },
  'look-text-reset': () => { const c = ieClass(); if (!c) return; delete c.cls.theme.titleText; delete c.cls.theme.clockText; save(); renderLook(); },
  'look-pic': async () => { const c = ieClass(); if (!c) return; const [f] = await pickFile('image/*'); if (!f) return; const id = await storeFile(f); c.cls.theme.image = 'file:' + id; save(); renderLook(); },
  'look-bg': el => { const c = ieClass(); if (!c) return; c.cls.theme.image = 'bg:' + el.dataset.bg; save(); renderLook(); },
  'look-pic-clear': () => { const c = ieClass(); if (!c) return; c.cls.theme.image = ''; save(); renderLook(); },
  'auto-open': () => { P.autoDrawer = !P.autoDrawer; P.lookOpen = false; renderLook(); renderAutoDrawer(); },
  'stage-zoom-reset': () => { Object.assign(stageZoomState(), { zoom: 1, zx: 0, zy: 0 }); applyStageZoom(); },
  'stage-max': () => { P.stageMax = !P.stageMax; P.stageKey = ''; WIN.lastSync = ''; },
  'win-snap': el => { P.snapFor = P.snapFor === el.dataset.id ? null : el.dataset.id; renderSnapMenu(); },
  'win-snap-to': el => { const w = findWin(P.snapFor); P.snapFor = null; renderSnapMenu(); if (w) snapWindow(w, +el.dataset.i); },
  'win-max': el => { const w = findWin(el.dataset.id); if (!w) return; w.max = !w.max; bringToFront(w); save(); applyWinGeom(); },
  'win-reload': el => { const w = findWin(el.dataset.id); if (!w) return; if (w.native) native('webCmd', { id: w.id, action: 'reload' }); else renderWins(context(now()), true, w.id); },
  'win-back': el => native('webCmd', { id: el.dataset.id, action: 'back' }),
  'win-fwd': el => native('webCmd', { id: el.dataset.id, action: 'forward' }),
  'win-slideshow': el => {
    const w = findWin(el.dataset.id); if (!w) return;
    const target = winRes(w) || w;
    target.mode = target.mode === 'present' ? 'embed' : 'present';
    save(); WIN.sig = ''; WIN.lastSync = '';
    if (winIsNative(w)) native('webCmd', { id: w.id, action: 'load', url: winTargetURL(w) });
    renderWins(context(now()), true);
  },
  'win-native': el => { const w = findWin(el.dataset.id); if (!w) return; w.native = !winIsNative(w); save(); renderWins(context(now()), true); },
  'win-pin': el => {
    const w = findWin(el.dataset.id), cls = currentClass(); if (!w) return;
    if (!cls) return toast('Pick a class first.');
    const r = w.kind === 'file' ? { id: uid(), title: winTitle(w).replace(/\.[^.]+$/, ''), fileId: w.fileId }
      : w.kind === 'files' ? { id: uid(), title: 'Files', filesBrowser: true }
      : w.kind === 'sight' ? { id: uid(), title: (w.sr?.mode === 'solfege' ? 'Solfege' : 'Rhythm') + ' reading', sight: JSON.parse(JSON.stringify({ ...w.sr, settingsOpen: false })) }
      : w.kind === 'score' ? { id: uid(), title: winTitle(w), score: JSON.parse(JSON.stringify(w.score)) }
      : WIDGETS[w.kind] ? { id: uid(), title: WIDGETS[w.kind].title, widget: { kind: w.kind, ...(w.wgState ? { state: JSON.parse(JSON.stringify(w.wgState)) } : {}) } }   // a Board keeps its drawing
      : w.kind === 'tuner' || w.kind === 'metro' ? { id: uid(), title: w.kind === 'tuner' ? 'Tuner' : 'Metronome', music: { kind: w.kind, mu: JSON.parse(JSON.stringify(w.mu || muDefaults(w.kind))) } }
      : { id: uid(), title: winTitle(w), url: w.url, mode: 'embed', native: !!(IS_NATIVE && w.native) };
    if (w.kind === 'web' && !w.url) return toast('Open a page first.');
    cls.resources.push(r); Object.assign(w, { kind: 'res', resId: r.id }); delete w.fileId; delete w.sr; delete w.score; delete w.mu; delete w.wgState;
    save(); P.stageKey = ''; renderWins(context(now()), true); toast(`Saved “${r.title}” to ${cls.name}`);
  },
  // ink
  'ink-toggle': () => {
    if (P.ink.on) { saveInk(); P.ink.on = false; }
    else {
      if (typeof window.closeAllPdfAnnot === 'function') window.closeAllPdfAnnot();
      saveInk(); P.ink.on = true; P.ink.interact = false;
      switchInkKey(desiredInkKey());
    }
    updateInkUI(); renderDock();
  },
  'ink-mode': el => { P.ink.interact = el.dataset.m === 'interact'; P.ink.shapesOpen = false; updateInkUI(); },
  'ink-shapes': () => { P.ink.shapesOpen = !P.ink.shapesOpen; updateInkUI(); },
  'ink-tool': el => { P.ink.tool = el.dataset.t; P.ink.interact = false; P.ink.shapesOpen = false; updateInkUI(); },
  'ink-color': el => { P.ink.color = el.dataset.c; if (P.ink.tool === 'erase') P.ink.tool = 'pen'; P.ink.interact = false; updateInkUI(); },
  'ink-interact': () => { P.ink.interact = !P.ink.interact; updateInkUI(); },
  'ink-undo': () => inkDoUndo(),
  'ink-clear': () => {
    inkPushUndo(); inkCtx.save(); inkCtx.setTransform(1, 0, 0, 1, 0, 0); inkCtx.clearRect(0, 0, inkCanvas.width, inkCanvas.height); inkCtx.restore(); saveInk();
    const t = toast('Drawing cleared.', 4500);
    const el = $('.toast');
    if (el) {
      const b = document.createElement('button');
      b.textContent = 'Undo'; b.style.cssText = 'margin-left:10px;border:1px solid rgba(255,255,255,.35);background:rgba(255,255,255,.15);color:#fff;border-radius:6px;padding:2px 8px;cursor:pointer;font-weight:700';
      b.onclick = () => { inkDoUndo(); el.remove(); };
      el.appendChild(b);
    }
  },
  'ink-close': () => {
    saveInk();
    P.ink.on = false; P.ink.shapesOpen = false;
    const sr = stageNativeRes(true);
    if (sr && sr.markupMode) { sr.markupMode = false; P.forceStageUrl = sr.id; P.stageKey = ''; WIN.lastSync = ''; }
    updateInkUI(); renderDock(); tick();
  },
  // classes
  'class-dup': () => { const c = S.classes.find(x => x.id === SEL_CLASS); const d = JSON.parse(JSON.stringify(c)); d.id = uid(); d.name += ' (copy)'; d.notes = {}; for (const k of ['automations', 'resources', 'progress']) (d[k] || []).forEach(x => { if (x && x.id) x.id = uid(); }); S.classes.push(d); SEL_CLASS = d.id; save(); renderEditor(); },
  'class-del': () => {
    const c = S.classes.find(x => x.id === SEL_CLASS);
    if (!confirm(`Delete “${c.name}” and its notes? It will also be removed from bell schedules.`)) return;
    const idx = S.classes.indexOf(c), prevPeriods = S.templates.map(t => JSON.parse(JSON.stringify(t.periods)));
    S.classes = S.classes.filter(x => x !== c); S.templates.forEach(t => t.periods = t.periods.filter(p => p.classId !== c.id)); save(); renderEditor();
    undoToast(`Deleted “${c.name}”.`, () => {
      S.classes.splice(Math.min(idx, S.classes.length), 0, c); SEL_CLASS = c.id;
      S.templates.forEach((t, i) => { if (prevPeriods[i]) t.periods = prevPeriods[i]; });
      save(); renderEditor();
    });
  },
  'class-preview': () => { P.pinned = SEL_CLASS; go('present'); },
  theme: el => { const c = selClass(); c.theme = { ...THEMES[el.dataset.k], image: c.theme.image || '', ...(c.theme.panel != null ? { panel: c.theme.panel } : {}), ...(c.theme.dim != null ? { dim: c.theme.dim } : {}) }; save(); renderEditor(); },
  'theme-text-reset': () => { const c = selClass(); if (!c) return; delete c.theme.titleText; delete c.theme.clockText; save(); renderEditor(); },
  'theme-image': async () => { const [f] = await pickFile('image/*'); if (!f) return; const id = await storeFile(f); selClass().theme.image = 'file:' + id; save(); renderEditor(); },
  'theme-bg': el => { selClass().theme.image = 'bg:' + el.dataset.bg; save(); renderEditor(); },
  'theme-image-clear': () => { selClass().theme.image = ''; save(); renderEditor(); },
  'agenda-add': () => { selClass().agenda.push({ text: '', min: 0 }); save(); renderEditor(); $$('.agenda-row input')[$$('.agenda-row').length * 2 - 2]?.focus(); },
  'agenda-del': el => { const c = VIEW === 'edit' ? selClass() : ieClass()?.cls; if (!c) return; const k = +el.dataset.k, [st] = c.agenda.splice(k, 1); if (!st) return; TL_SEL = null; save(); tlRerender(); undoToast('Step removed.', () => { c.agenda.splice(Math.min(k, c.agenda.length), 0, st); TL_SEL = null; save(); tlRerender(); }); },
  'res-add-url': () => { const u = prompt('Paste a link (Google Slides/Docs/Drive, YouTube, Canva, any web page):'); if (!u) return; const url = /^https?:\/\//.test(u.trim()) ? u.trim() : 'https://' + u.trim(); selClass().resources.push({ id: uid(), title: guessTitle(url), url, mode: 'embed' }); save(); renderEditor(); },
  'res-add-file': async () => { const fs = await pickFile('application/pdf,image/*,video/*,audio/*', true); for (const f of fs) { const id = await storeFile(f); selClass().resources.push({ id: uid(), title: f.name.replace(/\.[^.]+$/, ''), fileId: id }); } save(); renderEditor(); },
  'res-del': el => { const c = selClass(), k = +el.dataset.k, [r] = c.resources.splice(k, 1); if (!r) return; save(); renderEditor(); undoToast('Resource removed.', () => { c.resources.splice(Math.min(k, c.resources.length), 0, r); save(); renderEditor(); }); },
  'res-move': el => { const a = selClass().resources, k = +el.dataset.k, j = k + Number(el.dataset.d); if (j < 0 || j >= a.length) return; [a[k], a[j]] = [a[j], a[k]]; save(); renderEditor(); },
  'drive-browse': () => { DRIVE_TARGET = SEL_CLASS; native('openDrive', {}); },
  'drive-open': () => native('openDrive', {}),
  'tl-del': () => { const c = selClass(); if (!c) return; c.automations = c.automations.filter(a => a.id !== TL_SEL); TL_SEL = null; save(); tlRerender(); },
  'tl-dup': () => { const c = selClass(); const a = c?.automations.find(x => x.id === TL_SEL); if (!a) return; const b = { ...JSON.parse(JSON.stringify(a)), id: uid() }; b.offset = +((Number(a.offset) || 0) + 1).toFixed(2); c.automations.push(b); TL_SEL = b.id; save(); tlRerender(); },
  'auto-add': () => { selClass().automations.push({ id: uid(), enabled: true, anchor: 'start', offset: 0, action: 'message', text: '', seconds: 8 }); save(); renderEditor(); },
  'auto-del': el => { selClass().automations.splice(el.dataset.k, 1); save(); renderEditor(); },
  'test-sound': el => playSound(el.closest('.auto-row')?.querySelector('select[data-bind$=".sound"]')?.value || el.dataset.s),
  // schedule
  'tpl-dup': el => { const t = JSON.parse(JSON.stringify(S.templates[el.dataset.k])); t.id = uid(); t.name += ' (copy)'; t.periods.forEach(p => p.id = uid()); S.templates.push(t); if (typeof ST_TPL !== 'undefined') ST_TPL = t.id; save(); renderEditor(); },
  'tpl-del': el => { const t = S.templates[el.dataset.k]; if (!confirm(`Delete the “${t.name}” bell schedule?`)) return; const idx = +el.dataset.k, prevWeekdays = { ...S.weekdays }, prevOverrides = { ...S.overrides };
    S.templates.splice(idx, 1); for (const d in S.weekdays) if (S.weekdays[d] === t.id) S.weekdays[d] = ''; for (const k in S.overrides) if (S.overrides[k] === t.id) delete S.overrides[k]; save(); renderEditor();
    undoToast(`Deleted “${t.name}”.`, () => { S.templates.splice(Math.min(idx, S.templates.length), 0, t); S.weekdays = prevWeekdays; S.overrides = prevOverrides; save(); renderEditor(); }); },
  'per-del': el => { const ps = S.templates[el.dataset.k].periods, p = +el.dataset.p, [row] = ps.splice(p, 1); if (!row) return; save(); renderEditor(); undoToast('Period removed.', () => { ps.splice(Math.min(p, ps.length), 0, row); save(); renderEditor(); }); },
  'ov-add': () => { const d = new Date(); d.setDate(d.getDate() + 1); let k = dateKey(d); while (k in S.overrides) { d.setDate(d.getDate() + 1); k = dateKey(d); } S.overrides[k] = 'none'; save(); renderEditor(); },
  'ov-del': el => { const k = el.dataset.k, v = S.overrides[k]; delete S.overrides[k]; save(); renderEditor(); undoToast('Day override removed.', () => { S.overrides[k] = v; save(); renderEditor(); }); },
  // routines
  'routine-add': () => { S.routines.push({ id: uid(), enabled: true, time: '08:00', days: [1, 2, 3, 4, 5], action: 'message', text: '', seconds: 10 }); save(); renderEditor(); },
  'routine-del': el => { S.routines.splice(el.dataset.k, 1); save(); renderEditor(); },
  'routine-day': el => { const r = S.routines[el.dataset.k], d = +el.dataset.d; r.days = r.days?.includes(d) ? r.days.filter(x => x !== d) : [...(r.days || []), d]; save(); renderEditor(); },
  // notes
  'note-shift': el => { const d = parseKey(NOTE_DATE); d.setDate(d.getDate() + Number(el.dataset.d)); NOTE_DATE = dateKey(d); renderEditor(); },
  'note-today': () => { NOTE_DATE = dateKey(new Date()); renderEditor(); },
  'note-go': el => { NOTE_DATE = el.dataset.d; renderEditor(); },
  'print-note': () => { const c = S.classes.find(x => x.id === NOTE_CLASS); printHTML(`${c.name} — Lesson notes`, noteBlock(c, NOTE_DATE)); },
  'print-range': () => {
    const c = S.classes.find(x => x.id === NOTE_CLASS), a = $('#pr-from').value, b = $('#pr-to').value;
    const ks = Object.keys(c.notes).filter(k => k >= a && k <= b && c.notes[k]?.trim()).sort();
    if (!ks.length) return toast('No notes in that date range.');
    printHTML(`${c.name} — Lesson notes`, `<div class="meta">${a} to ${b}</div>` + ks.map(k => noteBlock(c, k)).join(''));
  },
  'print-sub': () => printSub($('#sub-date').value || NOTE_DATE),
  // events
  'ev-add': el => { const kind = el.dataset.kind, ev = { id: uid(), kind, date: dateKey(new Date()), title: '', time: '', yearly: kind === 'birthday' }; S.events.push(ev); save(); renderEditor(); const inp = $(`input[data-ev-id="${ev.id}"]`); if (inp) { inp.scrollIntoView({ block: 'nearest' }); inp.focus(); } },
  'ev-del': el => { S.events.splice(el.dataset.k, 1); save(); renderEditor(); },
  'ev-clear-past': () => { const k = dateKey(new Date()); S.events = S.events.filter(e => (evRepeat(e) && (!e.until || e.until >= k)) || !e.date || e.date >= k); save(); renderEditor(); },
  'ev-ics': async () => {
    const [f] = await pickFile('.ics,text/calendar'); if (!f) return;
    const evs = parseICS(await f.text()); const existing = new Set(S.events.map(e => e.date + '|' + e.title));
    let n = 0; for (const e of evs) { if (existing.has(e.date + '|' + e.title)) continue; S.events.push({ id: uid(), kind: 'event', date: e.date, title: e.title, time: '', yearly: false }); n++; }
    save(); renderEditor(); toast(`Imported ${n} event${n === 1 ? '' : 's'}.`);
  },
  // library
  'lib-add': async () => { const fs = await pickFile('audio/*,application/pdf,image/*,video/*', true); for (const f of fs) await storeFile(f); renderEditor(); if (fs.length) toast(`Added ${fs.length} file${fs.length > 1 ? 's' : ''}.`); },
  // settings
  export: () => { const text = JSON.stringify(S, null, 2), name = `rehearsal-backup-${dateKey(new Date())}.json`; if (!native('saveText', { name, text })) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = name; a.click(); } },
  import: async () => { const [f] = await pickFile('.json,application/json'); if (!f) return; try { const d = JSON.parse(await f.text()); if (!d || !Array.isArray(d.classes) || !d.classes.every(c => c && typeof c === 'object' && typeof c.id === 'string' && typeof c.name === 'string')) throw 0; if (!confirm('Replace all current data with this backup?')) return; const undo = keepOldData(); S = migrate(d); save(); renderEditor(); undoToast('Replaced.', undo); } catch { alert('That file is not a Rehearsal backup.'); } },
  reset: () => { if (!confirm('Erase everything and start over with the basic template (four music classes and a sample bell schedule)?')) return; const undo = keepOldData(); S = sampleData(); P.pinned = S.settings.lastPinned || null; save(); renderEditor(); undoToast('Replaced.', undo); },
  'upd-check': () => {
    UPD.dismissed = null;
    if (UPD.state === 'web-ready') { refreshUpdateUI(); const b = $('#upd-status'); b?.classList.add('flash'); return; }   // already downloaded: it just needs a restart
    if (!IS_NATIVE) return webUpdateCheck(true);
    UPD = { ...UPD, state: 'checking' }; refreshUpdateUI();     // show it's working right away
    native('updateCheck');
  },
  'upd-done-close': el => el.closest('.upd-banner')?.remove(),
  'upd-apply': async () => {
    if (IS_NATIVE) return native('updateApply');
    try { const reg = await navigator.serviceWorker?.getRegistration(); await reg?.update(); } catch { }
    location.reload();
  },
  'upd-install': () => native('updateInstallApp'),
  'upd-later': () => { UPD.dismissed = UPD.version; refreshUpdateUI(); },
  'tour-replay': () => { S.settings.tourDone = false; P.tourSteps = null; go('present'); setTimeout(() => startTour(), 120); },
  'feature-tour': el => {
    const g = FEATURE_GUIDES.find(x => x.id === el.dataset.fid);
    if (!g || !g.steps?.length) return;
    go('present');
    setTimeout(() => startTour(g.steps), 140);
  },
  'help-open': () => {
    TAB = 'tutorials'; go('edit');
    setTimeout(() => { $('.help-search')?.focus(); }, 80);
  },
  'whats-new': () => openWhatsNewModal(true),
  'bug-report': () => triggerBugReport(),
  'tour-prev': () => stepTour(-1),
  'tour-next': () => stepTour(1),
  'tour-skip': () => endTour(),
};
// tap along with clicks; the median gap between a click and your tap is the extra delay to allow for
function calibrateSync() {
  $('#av-cal')?.remove();
  const c = ac(); c.resume?.();
  const box = document.createElement('div'); box.id = 'av-cal'; box.className = 'av-cal';
  box.innerHTML = `<div class="av-card"><h3>Tap along with the clicks</h3><p>4 clicks to get ready, then tap the circle (or press Space) exactly on each of the next 8.</p>
    <button class="av-pad" data-av="tap"><span>Tap</span></button><div class="av-st">Starting…</div><button class="btn" data-av="close">Cancel</button></div>`;
  document.body.appendChild(box);
  const beat = 60 / 90, t0 = c.currentTime + 0.6, lead = 4, n = 8, clicks = [];
  for (let i = 0; i < lead + n; i++) { const t = t0 + i * beat; metClick(t, i % 4 === 0 ? 'down' : 'beat'); if (i >= lead) clicks.push(t); }
  const diffs = [], st = box.querySelector('.av-st'), pad = box.querySelector('.av-pad');
  const tap = e => {
    const t = typeof grTapTime === 'function' ? grTapTime(c, e) : c.currentTime;
    const k = clicks.reduce((b, x) => Math.abs(x - t) < Math.abs(b - t) ? x : b, Infinity);
    if (Math.abs(k - t) < beat / 2) diffs.push(t - k);
    pad.classList.remove('hit'); void pad.offsetWidth; pad.classList.add('hit');
    st.textContent = `${diffs.length} of ${n}`;
  };
  const key = e => {
    if (!box.isConnected) return done(true);
    if (e.code === 'Space') { e.preventDefault(); tap(e); }
    if (e.key === 'Escape') { e.preventDefault(); done(true); }
  };
  let t1 = 0, t2 = 0, timer = 0;
  const done = cancel => {
    document.removeEventListener('keydown', key, true);
    clearTimeout(t1); clearTimeout(t2); clearTimeout(timer);
    if (cancel) return box.remove();
    if (diffs.length < 5) { st.textContent = 'Not enough taps. Try again.'; pad.disabled = true; box.querySelector('[data-av="close"]').textContent = 'Close'; return; }
    const m = [...diffs].sort((a, b) => a - b)[Math.floor(diffs.length / 2)];
    const ms = setAvDelay(m * 1000);
    st.innerHTML = `Done: <b>${ms} ms</b> on this ${DEVICE}.`; pad.disabled = true; box.querySelector('[data-av="close"]').textContent = 'Close';
    document.querySelectorAll('[data-action-input="av-delay"]').forEach(v => { v.value = ms; v.nextElementSibling.textContent = ms + ' ms'; });
  };
  pad.addEventListener('pointerdown', e => { e.preventDefault(); tap(e); });
  box.querySelector('[data-av="close"]').onclick = () => done(true);
  document.addEventListener('keydown', key, true);
  t1 = setTimeout(() => { st.textContent = 'Get ready…'; }, 500);
  t2 = setTimeout(() => { st.textContent = 'Tap now!'; }, (t0 - c.currentTime + lead * beat - 0.2) * 1000);
  timer = setTimeout(() => done(false), (t0 - c.currentTime + (lead + n) * beat + 0.6) * 1000);
}
const CHANGE = {
  pin: el => { P.pinned = el.value || null; S.settings.lastPinned = P.pinned || ''; save(); P.layoutKey = ''; onClassSwitched(); renderDock(); tick(); },
  'ink-size': el => { P.ink.size = Number(el.value); },
  'noise-beep': el => { NOISE.beep = el.checked; S.settings.noiseBeep = el.checked; save(); },
  'noise-dyn': el => { S.settings.noiseDyn = el.checked; save(); rerenderTool('noise'); },
  'tt-sound': el => { const T = (S.settings.timerTool ||= {}); T.sound = el.value; if (el.value !== 'none') T.lastSound = el.value; save(); rerenderTool('timer'); },
  'rand-norep': el => { const rs = randState(currentClass()); rs.noRepeat = el.checked; rs.used.clear(); rerenderTool('random'); },
  'ov-date': el => {
    const oldK = el.dataset.old, newK = el.value;
    if (!newK || oldK === newK) return;
    if (newK in S.overrides && !confirm(`Replace the existing special day on ${longDate(parseKey(newK))}?`)) { el.value = oldK; return; }
    const val = S.overrides[oldK]; delete S.overrides[oldK]; S.overrides[newK] = val;
    save(); renderEditor();
  },
  'ie-sticky-note': el => {
    const c = ieClass(); if (!c) return;
    const today = dateKey(now());
    c.cls.screenNotes ||= {};
    const txt = $('[data-ie-pubnotes]')?.value ?? (c.cls.screenNotes[today] || c.cls.screenNotes._sticky || '');
    if (el.checked) { c.cls.screenNotes._sticky = txt; }
    else { delete c.cls.screenNotes._sticky; if (txt.trim()) c.cls.screenNotes[today] = txt; }
    save(); P.sideKey = '';
  },
  'note-class': el => { NOTE_CLASS = el.value; renderEditor(); },
  'note-date': el => { if (el.value) { NOTE_DATE = el.value; renderEditor(); } },
  'grlive-toggle': el => { if (el.checked !== grLiveOn()) grLiveToggle(); },
  'grlog-toggle': el => {
    S.settings.saveGradeRecordings = el.checked; save();
    if (!el.checked && HAS_SERVER) fetch('/api/purge-grlogs?keep=0', { method: 'POST', headers: { 'X-Token': TOKEN } }).catch(() => { });
  },
  'rhythm-sys': el => { S.settings.rhythmSystem = el.value; save(); refreshRhythmCounts(); },
  'sim-on': el => { const s = S.settings.sim; s.on = el.checked; s.setAt = Date.now(); P.fired.clear(); save(); },
  'sim-time': el => { const s = S.settings.sim; s.time = el.value || s.time; s.setAt = Date.now(); P.fired.clear(); save(); },
};
const INPUT = {
  'music-vol': el => { setMusicVol(+el.value); el.nextElementSibling.textContent = Math.round(+el.value * 100) + '%'; },
  'av-delay': el => { const ms = setAvDelay(+el.value); el.nextElementSibling.textContent = ms + ' ms'; },
  'noise-limit': el => { NOISE.limit = Number(el.value); S.settings.noiseLimit = NOISE.limit; save(); const l = $('#nm .lim'); if (l) l.style.left = NOISE.limit + '%'; const d = $('#nm-limdyn'); if (d) d.textContent = dynOf(NOISE.limit); },
  'rand-n': el => { randState(currentClass()).groupN = clamp(Number(el.value) || 4, 2, 12); },
  'tt-field': el => { const T = (S.settings.timerTool ||= {}); T[el.dataset.k] = el.dataset.k === 'min' ? (Number(el.value) || T.min) : el.value; save(); },
};
let DRIVE_TARGET = null;
const selClass = () => S.classes.find(c => c.id === SEL_CLASS);
function addMin(hhmm, n) { const [h, m] = hhmm.split(':').map(Number); const t = (h * 60 + m + n) % 1440; return `${pad(Math.floor(t / 60))}:${pad(t % 60)}`; }
function guessTitle(url) {
  const k = resKind({ url });
  return { slides: 'Slides', doc: 'Doc', sheet: 'Sheet', form: 'Form', drive: 'Drive file', youtube: 'Video', canva: 'Canva' }[k] || (() => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return 'Link'; } })();
}
function isWebFullscreen() { return !!(document.fullscreenElement || document.webkitFullscreenElement); }
function exitFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen?.().catch?.(() => {});
  else if (document.webkitFullscreenElement) document.webkitExitFullscreen?.();
}
function syncFsBtn() {
  const b = $('#p-fs-btn'); if (!b) return;
  const on = !IS_NATIVE && isWebFullscreen();
  b.classList.toggle('on', on);
  b.title = on ? 'Exit full screen (Esc)' : 'Full screen (F)';
  b.setAttribute('aria-label', on ? 'Exit full screen' : 'Full screen');
}
for (const ev of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(ev, () => { if (VIEW === 'present') { renderDock(); syncFsBtn(); } });

// Called by the native Drive window when the teacher clicks “Use this file”.
window.__drivePicked = ({ url, title }) => {
  const cls = S.classes.find(c => c.id === (DRIVE_TARGET || SEL_CLASS)) || S.classes[0];
  if (!cls) return;
  cls.resources.push({ id: uid(), title: title || guessTitle(url), url, mode: 'embed' });
  save(); toast(`Added “${title}” to ${cls.name}`);
  if (VIEW === 'edit') renderEditor(); else P.stageKey = '';
};

// ============================================================ global events
document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]'); if (!el) return;
  if (el.tagName === 'SELECT' || el.tagName === 'INPUT' && el.type !== 'button') return;
  const fn = A[el.dataset.action]; if (fn) { e.preventDefault(); fn(el, e); }
});
document.addEventListener('input', e => {
  const el = e.target;
  if (el.dataset.actionInput && INPUT[el.dataset.actionInput]) return INPUT[el.dataset.actionInput](el);
  if (el.dataset.bind && el.type !== 'checkbox' && el.tagName !== 'SELECT') bindValue(el);
});
document.addEventListener('change', e => {
  const el = e.target;
  if (el.dataset.actionChange && CHANGE[el.dataset.actionChange]) return CHANGE[el.dataset.actionChange](el);
  if (el.dataset.bind) {
    bindValue(el);
    if (el.dataset.rerender !== undefined || el.dataset.rerenderBlur !== undefined) {
      const redo = () => { if (VIEW === 'edit') renderEditor(); else if (P.autoDrawer && el.closest('#auto-drawer')) renderAutoDrawer(); };
      // Leaving a field with the mouse fires this at mouse-down; rebuilding then swallows the click. Wait for the click to finish.
      // A menu popup can swallow the pointer-up, so also redraw after a short wait.
      if (POINTER_DOWN) { pendingRerender = redo; setTimeout(() => { if (pendingRerender === redo) { pendingRerender = null; POINTER_DOWN = false; redo(); } }, 400); } else redo();
    }
  }
});
let POINTER_DOWN = false, pendingRerender = null;
document.addEventListener('pointerdown', () => { POINTER_DOWN = true; }, true);
const endPointer = () => {
  if (!POINTER_DOWN) return;
  POINTER_DOWN = false;
  // after the click has run (setTimeout 0 comes after click)
  setTimeout(() => { const f = pendingRerender; pendingRerender = null; if (f) f(); }, 0);
};
document.addEventListener('pointerup', endPointer, true);
document.addEventListener('pointercancel', endPointer, true);
function bindValue(el) {
  let v;
  if (el.type === 'checkbox') v = el.checked;
  else if (el.dataset.type === 'num') v = el.value === '' ? 0 : Number(el.value);
  else if (el.dataset.type === 'lines') v = el.value.split('\n').map(s => s.trim()).filter(Boolean);
  else v = el.value;
  setPath(S, el.dataset.bind, v);
  if (el.dataset.bind.includes('.notes.') && v === '') { const p = el.dataset.bind.split('.'); delete getPath(S, p.slice(0, -1).join('.'))[p.at(-1)]; }
  save();
}
// dragging tool windows
let drag = null;
document.addEventListener('pointerdown', e => {
  const h = e.target.closest('[data-drag]'); if (!h || e.target.closest('button')) return;
  const name = h.dataset.drag, win = h.parentElement;
  drag = { name, win, dx: e.clientX - win.offsetLeft, dy: e.clientY - win.offsetTop };
});
document.addEventListener('pointermove', e => {
  P.lastMove = Date.now();
  if (!drag) return;
  const x = clamp(e.clientX - drag.dx, 0, innerWidth - 80), y = clamp(e.clientY - drag.dy, 0, innerHeight - 40);
  drag.win.style.left = x + 'px'; drag.win.style.top = y + 'px'; P.tools[drag.name] = { x, y };
});
document.addEventListener('pointerup', () => {
  if (drag && P.tools[drag.name]) { const p = P.tools[drag.name]; (S.settings.toolPos ||= {})[drag.name] = { x: p.x / innerWidth, y: p.y / innerHeight }; save(); }   // remember where you put it
  drag = null;
});
document.addEventListener('keydown', e => {
  P.lastMove = Date.now();
  if (VIEW !== 'present' || e.target.closest('input,textarea,select,[contenteditable="true"]')) return;
  if (document.querySelector('#bug-modal, #wn-modal, #av-cal, #sr-ws-modal, #gr-card')) return;
  if (P.ink.on && (e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z') { e.preventDefault(); inkDoUndo(); return; }
  if (e.key === 'ArrowRight') A['agenda-next']();
  else if (e.key === 'ArrowLeft') A['agenda-prev']();
  else if (e.key === 'Escape') {
    if (P.tour != null) endTour();
    else if (P.winMenu) { P.winMenu = false; renderWinMenu(); renderDock(); }
    else if (P.dockMore) { P.dockMore = false; renderDockMore(); renderDock(); }
    else if (P.gamesMenu) { P.gamesMenu = false; renderGamesMenu(); renderDock(); }
    else if (P.dockCustom) { P.dockCustom = false; renderDockCustom(); renderDock(); }
    else if (P.iconsOpen) { P.iconsOpen = false; renderIcons(); }
    else if (P.sideCfgOpen) { P.sideCfgOpen = false; renderSideCfg(); }
    else if (P.clipOpen) { P.clipOpen = false; renderClip(); renderDock(); }
    else if (P.lookOpen) { P.lookOpen = false; renderLook(); }
    else if (P.autoDrawer) { P.autoDrawer = false; renderAutoDrawer(); }
    else if (P.groupMenu) { P.groupMenu = null; renderGroupMenu(); }
    else if (P.webModeMenu) { P.webModeMenu = null; renderWebModeMenu(); WIN.sig = ''; renderWins(context(now()), true); tick(); }
    else if (P.snapFor) { P.snapFor = null; renderSnapMenu(); }
    else if (BM.open) { BM.open = null; renderBmMenu(); }
    else if (P.editMode) A['edit-mode']();
    else if (typeof PDF_ACTIVE !== 'undefined' && PDF_ACTIVE?.isAnnot?.()) PDF_ACTIVE.closeAnnot();
    else if (P.stageMax) { P.stageMax = false; P.stageKey = ''; WIN.lastSync = ''; }
    else if (P.overlay) A['overlay-dismiss']();
    else if (P.ink.on) A['ink-close']();
    else P.signal = null;
  }
  else if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'f') { e.preventDefault(); A.fullscreen(); }
  else if (e.key === 'e' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); go('edit'); }
});
// The toolbar wakes only when the pointer comes near it (near the small square while it's shrunk), not on any
// mouse move or key press, and stays open while the pointer is over or near it.
function dockNearCheck(e) {
  const d = $('#p-dock'); if (!d || VIEW !== 'present') return;
  const r = d.getBoundingClientRect(), m = 40;
  let L = r.left, R = r.right, T = r.top, B = r.bottom;
  if (d.classList.contains('hidden')) {
    if (d.classList.contains('vertical')) { const c = (T + B) / 2, h = r.width / 2; T = c - h; B = c + h; }
    else { const c = (L + R) / 2, h = r.height / 2; L = c - h; R = c + h; }
  }
  if (e.clientX > L - m && e.clientX < R + m && e.clientY > T - m && e.clientY < B + m) P.dockNear = Date.now();
}
document.addEventListener('pointermove', dockNearCheck, true);
document.addEventListener('pointerdown', dockNearCheck, true);
document.addEventListener('pointerdown', () => { P.lastMove = Date.now(); if (AC && AC.state !== 'running' && AC.state !== 'closed') AC.resume().then(() => $('.sound-chip')?.remove()).catch(() => { }); }, true);

// ============================================================ boot
window.__companionState = on => { if (!on && P.companion) { P.companion = null; P.compAppsOpen = false; P.compAppsHover = false; tick(); } };
// Apps menu in Companion HUD opens on deliberate click (no accidental 240 ms hover hijack)

function tourSelectStage(mode) {
  if (typeof tourClosePopovers === 'function') tourClosePopovers();
  const ctx = context(now()), cls = ctx.cls;
  if (!cls) return;
  let next = 'warmup';
  if (mode === 'sight') next = cls.resources.find(r => r.sight)?.id || 'warmup';
  else if (mode === 'score') next = cls.resources.find(r => r.score)?.id || 'warmup';
  P.stageSel[ctx.key] = next;
  P.stageKey = '';
  tick();
}
const TOUR_STEPS = [
  { sel: '#p-cls', fallback: '#p-title', setup: () => typeof tourClosePopovers === 'function' && tourClosePopovers(), title: '1. Class Switcher & Bell Schedule', body: 'Switch between classes anytime here, or choose “Follow schedule” to let Rehearsal switch classes automatically by your bell schedule.' },
  { sel: '#p-side', fallback: '#p-body', setup: () => typeof tourClosePopovers === 'function' && tourClosePopovers(), title: '2. Agenda, Announcements & Notes', body: 'Your class agenda counts down each step on its own, alongside today’s announcements and class notes. Drag the divider to resize it, or double-click any item to edit it.' },
  { sel: '#stage-tabs', fallback: '#p-stage', setup: () => tourSelectStage('warmup'), delay: 60, title: '3. Class Tabs & Text Warm-up', body: 'Each class keeps its own tabs — warm-up text, sight reading, scores, files, slides, or websites. Click inside the Text tab to type and format a warm-up, or drag tabs together to make a folder.' },
  { sel: '.sr-top', fallback: '#p-stage', setup: () => tourSelectStage('sight'), delay: 120, title: '4. Sight Reading & Live Grading', body: 'Generate rhythm or solfège examples at any level, play them with a count-in, print a worksheet, or click Grade to score singing (microphone) or tapping (Space / touch) note by note.' },
  { sel: '.sp-top', fallback: '#p-stage', setup: () => tourSelectStage('score'), delay: 120, title: '5. Score Practice', get body() { return IS_NATIVE ? 'Open MusicXML or MuseScore files to play parts on piano, loop measures, focus or solo voices, give starting pitches, and grade any part.' : 'Open MusicXML (.mxl) files to play parts on piano, loop measures, focus or solo voices, give starting pitches, and grade any part.'; } },
  { sel: '[data-dock-id="tuner"]', fallback: '#p-dock', setup: () => tourSelectStage('warmup'), delay: 60, title: '6. Built-in Classroom & Music Tools', body: 'Launch a Timer, Annotate (draw right over slides or music), Whiteboard, Tuner & Drone, Metronome, Voice Recorder, or Piano right from the top bar.' },
  { sel: '[data-dock-id="window"]', fallback: '#p-dock', setup: () => typeof tourClosePopovers === 'function' && tourClosePopovers(), title: '7. Open Windows (＋ Open)', get body() { return `Click ＋ Open to launch floating windows for Files, YouTube, Calendar, Progress tracker, Solfège board, extra Text boxes${IS_NATIVE ? ', web pages, or live windows from another app.' : ', Rhythm Rush, and Solfege Rocket.'}`; } },
  { sel: '.win[data-win="__tour_win"]', fallback: '.win[data-win="__tour_win"] .win-bar', sampleWin: true, setup: () => typeof tourClosePopovers === 'function' && tourClosePopovers(), title: '8. Pin & Arrange Windows', body: 'Every floating window can be dragged and resized. Use Pin in its title bar to save it as a permanent class tab, or Tile and Maximize to arrange your screen.' },
  { sel: '#p-side .side-edit-btn', fallback: '#p-side', setup: () => typeof tourClosePopovers === 'function' && tourClosePopovers(), title: '9. Edit Class & Customize Toolbar', body: 'Click Edit on the Agenda card to change the class name, agenda, announcements, and colors right on screen, or ＋ to add a step. Use ⋯ → Customize toolbar to show, hide, or reorder any button.' },
  { sel: '[data-dock-id="edit"]', fallback: '#p-dock', setup: () => typeof tourClosePopovers === 'function' && tourClosePopovers(), title: '10. Manage, Online Homework & Help', body: 'Open Manage for your classes, bell schedules, Library files, Online Homework & Theory Worksheets, and backups — or click ? Help & Tutorials inside Manage anytime for step-by-step guides.' },
];
function activeTourSteps() { return P.tourSteps || TOUR_STEPS; }
function startTour(customSteps = null, force = false) {
  if (VIEW !== 'present') return;
  if (!customSteps && !force && S.settings.tourDone) return;
  if (P.tour != null) endTour(true);
  P.tourSteps = Array.isArray(customSteps) && customSteps.length ? customSteps : null;
  P.tourPrevPinned = P.pinned;
  P.tourPrevEdit = !!P.editMode;
  P.tourPrevInk = !!P.ink.on;
  const ctx0 = context(now());
  P.tourPrevStageKey = ctx0.key;
  P.tourPrevStageSel = P.stageSel[ctx0.key];
  const cur = ctx0.cls;
  const withAg = (cur && cur.agenda?.length ? cur : null) || S.classes.find(c => c.agenda && c.agenda.length > 0);
  if (withAg) {
    P.pinned = withAg.id;
  } else {
    P.tourSampleCls = Object.assign(newClass('Concert Band', 0), {
      id: '__tour_cls', __tourSample: true, subtitle: 'Sample Class',
      warmup: 'Play a concert B♭ scale in whole notes, listening for balance across the ensemble.',
      agenda: [{ text: 'Warm-up & tuning', min: 8 }, { text: 'Sight-reading exercise', min: 10 }, { text: 'Rehearsal: m. 17–48', min: 25 }],
      resources: [
        { id: '__tour_r1', title: 'Warm-up Chorale', sight: { mode: 'solfege' } },
        { id: '__tour_r2', title: 'Rehearsal Slides', url: 'https://docs.google.com/presentation', mode: 'embed' },
      ],
    });
    P.pinned = '__tour_cls';
  }
  if (P.stageMax) P.stageMax = false;
  P.tour = 0;
  P.layoutKey = P.sideKey = P.stageKey = ''; WIN.sig = '';
  // Update header/title/clock first so fitDock() measures the real class header width before placing step 1
  tick(); renderDock(); renderTour();
}
function endTour(silent = false) {
  const wasFull = !P.tourSteps;
  clearTimeout(P.tourDelayTimer);
  cancelAnimationFrame(P.tourRaf); P.tourRaf = 0;
  P.tour = null;
  P.tourSteps = null;
  P.tourWin = false;
  tourClosePopovers();
  tourRemoveTempWins();
  if (P.timers.some(t => t.__tourTemp)) {
    P.timers = P.timers.filter(t => !t.__tourTemp);
    renderTimers();
  }
  if ('tourPrevEdit' in P) { P.editMode = P.tourPrevEdit; delete P.tourPrevEdit; }
  if ('tourPrevInk' in P) {
    if (P.ink.on !== P.tourPrevInk) { P.ink.on = P.tourPrevInk; updateInkUI(); }
    delete P.tourPrevInk;
  }
  if (P.tourSampleCls) {
    S.classes = S.classes.filter(c => c.id !== '__tour_cls' && !c.__tourSample);
    P.tourSampleCls = null;
  }
  if ('tourPrevPinned' in P) {
    P.pinned = P.tourPrevPinned;
    delete P.tourPrevPinned;
  }
  if ('tourPrevStageKey' in P) {
    if (P.tourPrevStageSel !== undefined) P.stageSel[P.tourPrevStageKey] = P.tourPrevStageSel;
    else delete P.stageSel[P.tourPrevStageKey];
    delete P.tourPrevStageKey; delete P.tourPrevStageSel;
  }
  P.layoutKey = P.sideKey = P.stageKey = ''; WIN.sig = '';
  if (wasFull && !silent) { S.settings.tourDone = true; save(); }
  document.querySelectorAll('.tour-backdrop, .tour-ring, .tour-card').forEach(el => el.remove());
  tick(); renderDock();
}
function stepTour(d) {
  if (P.tour == null) return;
  const steps = activeTourSteps(), n = P.tour + d;
  if (n >= steps.length) return endTour();
  P.tour = Math.max(0, n);
  renderTour();
}
function tourTarget(step) {
  const vis = sel => {
    if (!sel) return null;
    const el = $(sel);
    return el && el.offsetWidth > 0 && el.offsetHeight > 0 ? el : null;
  };
  let target = vis(step.sel);
  // If a toolbar button got tucked into the ⋯ overflow menu on a narrow window, point at ⋯ instead of losing the ring
  if (!target && step.sel && step.sel.includes('data-dock-id')) target = vis('#p-dock .dock-more');
  if (!target) target = vis(step.fallback);
  return target;
}
function positionTour() {
  if (P.tour == null || VIEW !== 'present') return;
  const steps = activeTourSteps(), step = steps[P.tour]; if (!step) return;
  const card = $('.tour-card'); if (!card) return;
  const target = tourTarget(step);
  const r = target ? target.getBoundingClientRect() : null;
  let ring = $('.tour-ring');
  if (r) {
    if (!ring) {
      ring = document.createElement('div'); ring.className = 'tour-ring';
      document.body.insertBefore(ring, card);
    }
    const pad = 6;
    Object.assign(ring.style, { left: (r.left - pad) + 'px', top: (r.top - pad) + 'px', width: (r.width + pad * 2) + 'px', height: (r.height + pad * 2) + 'px' });
  } else if (ring) {
    ring.remove();
  }
  const cw = card.offsetWidth, ch = card.offsetHeight;
  let left = (innerWidth - cw) / 2, top = (innerHeight - ch) / 2;
  if (r) {
    if (r.width > innerWidth * 0.72 && r.height > innerHeight * 0.65) {
      left = innerWidth - cw - 20;
      top = innerHeight - ch - 20;
    } else if (r.right + 16 + cw < innerWidth - 12 && r.height > 200) {
      left = r.right + 16;
      top = clamp(r.top + 12, 12, innerHeight - ch - 12);
    } else if (r.left - 16 - cw > 12 && r.height > 200) {
      left = r.left - cw - 16;
      top = clamp(r.top + 12, 12, innerHeight - ch - 12);
    } else {
      left = clamp(r.left + r.width / 2 - cw / 2, 12, innerWidth - cw - 12);
      top = r.bottom + 14 + ch < innerHeight - 12 ? r.bottom + 14 : Math.max(12, r.top - ch - 14);
    }
  }
  card.style.left = left + 'px'; card.style.top = top + 'px';
}
function renderTour() {
  clearTimeout(P.tourDelayTimer);
  cancelAnimationFrame(P.tourRaf); P.tourRaf = 0;
  document.querySelectorAll('.tour-backdrop, .tour-ring, .tour-card').forEach(el => el.remove());
  if (P.tour == null || VIEW !== 'present') return;
  const steps = activeTourSteps(), step = steps[P.tour]; if (!step) return endTour();
  const wantWin = !!step.sampleWin;
  if (!!P.tourWin !== wantWin) { P.tourWin = wantWin; renderWins(context(now()), true); }
  if (typeof step.setup === 'function') {
    try { step.setup(); } catch { }
  }
  const paintOverlay = () => {
    if (P.tour == null || VIEW !== 'present') return;
    document.querySelectorAll('.tour-backdrop, .tour-ring, .tour-card').forEach(el => el.remove());
    const bd = document.createElement('div'); bd.className = 'tour-backdrop'; bd.onclick = () => endTour();
    document.body.appendChild(bd);
    const card = document.createElement('div'); card.className = 'tour-card';
    card.innerHTML = `<div class="tour-top"><span>Step ${P.tour + 1} of ${steps.length}</span><button data-action="tour-skip">Close</button></div>
      <h3>${esc(step.title)}</h3><p>${esc(step.body)}</p>
      <div class="tour-foot"><button data-action="tour-prev" ${P.tour === 0 ? 'disabled' : ''}>← Back</button>
      <div class="tour-dots">${steps.map((_, i) => `<i class="${i === P.tour ? 'on' : ''}"></i>`).join('')}</div>
      <button class="primary" data-action="tour-next">${P.tour === steps.length - 1 ? 'Done' : 'Next →'}</button></div>`;
    document.body.appendChild(card);
    positionTour();
    // Re-align after header ResizeObserver / fitDock / layout settles on first launch
    P.tourRaf = requestAnimationFrame(() => {
      if (P.tour == null) return;
      positionTour();
      P.tourRaf = requestAnimationFrame(positionTour);
    });
  };
  if (step.delay) P.tourDelayTimer = setTimeout(paintOverlay, step.delay);
  else paintOverlay();
}

// ---------- Searchable Files Window (Audio / PDF / Scores / Images / Video + single-file Pin)
let FB_AUDIO = null, FB_AUDIO_ID = null;
function fbStopAudio() {
  if (FB_AUDIO) { try { FB_AUDIO.pause(); } catch { } FB_AUDIO = null; FB_AUDIO_ID = null; if (VIEW === 'present') renderDock(); }
}
function fbCategoryOf(id, f) {
  if (!f) return 'other';
  if (typeof spIsScoreName === 'function' && spIsScoreName(f.name || '')) return 'score';
  const m = (f.mime || '').toLowerCase(), n = (f.name || '').toLowerCase();
  if (m.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|aac|flac)$/.test(n)) return 'audio';
  if (m === 'application/pdf' || /\.pdf$/.test(n)) return 'pdf';
  if (m.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg|bmp)$/.test(n)) return 'image';
  if (m.startsWith('video/') || /\.(mp4|mov|webm|m4v)$/.test(n)) return 'video';
  return 'other';
}
function fbPinFileToClass(id) {
  const f = S.files[id]; if (!f) return;
  const cls = currentClass();
  if (!cls) return toast('Pick a class first.');
  const cat = fbCategoryOf(id, f);
  const existing = cls.resources.find(r => r.fileId === id || r.score?.fileId === id);
  if (existing) {
    P.stageSel[context(now()).key] = existing.id;
    P.stageKey = ''; tick();
    toast(`Switched to tab “${existing.title}”`);
    return;
  }
  const cleanTitle = (f.name || 'File').replace(/\.[^.]+$/, '');
  const res = cat === 'score'
    ? { id: uid(), title: cleanTitle, score: { fileId: id, name: f.name } }
    : { id: uid(), title: cleanTitle, fileId: id };
  cls.resources.push(res);
  P.stageSel[context(now()).key] = res.id;
  save(); P.stageKey = ''; tick();
  toast(`Pinned “${cleanTitle}” to ${cls.name}`);
}
function fbUnpinFileFromClass(id) {
  const cls = currentClass(); if (!cls) return;
  const idx = cls.resources.findIndex(r => r.fileId === id || r.score?.fileId === id);
  if (idx < 0) return;
  const [removed] = cls.resources.splice(idx, 1);
  if (P.stageSel[context(now()).key] === removed.id) P.stageSel[context(now()).key] = 'warmup';
  save(); P.stageKey = ''; tick();
  toast(`Unpinned “${removed.title}” from ${cls.name}`);
}
function fbOpenFileFloating(id) {
  const f = S.files[id]; if (!f) return;
  const cat = fbCategoryOf(id, f);
  if (cat === 'score') {
    const saved = S.scoreSettings?.[id];
    addWindow({ kind: 'score', score: saved ? JSON.parse(JSON.stringify(saved)) : { fileId: id, name: f.name } });
  } else {
    const sz = cat === 'audio' ? { w: 0.36, h: 0.24 } : { w: 0.58, h: 0.78 };
    addWindow({ kind: 'file', fileId: id }, sz);
  }
}
function fbDeleteFile(id) {
  const moved = window.FILES_MANAGER.trash(id);
  if (moved) undoToast('Moved to Trash.', () => window.FILES_MANAGER.restore(id));
  return moved;
}
function fbPinBrowserToClass() {
  const cls = currentClass();
  if (!cls) return toast('Pick a class first.');
  const existing = cls.resources.find(r => r.filesBrowser);
  if (existing) {
    P.stageSel[context(now()).key] = existing.id;
    P.stageKey = ''; tick();
    toast('Switched to Files tab');
    return;
  }
  const res = { id: uid(), title: 'Files', filesBrowser: true };
  cls.resources.push(res);
  P.stageSel[context(now()).key] = res.id;
  save(); P.stageKey = ''; tick();
  toast(`Pinned Files browser to ${cls.name}`);
}
function fbUnpinBrowserFromClass() {
  const cls = currentClass(); if (!cls) return;
  const idx = cls.resources.findIndex(r => r.filesBrowser);
  if (idx < 0) return;
  const [removed] = cls.resources.splice(idx, 1);
  if (P.stageSel[context(now()).key] === removed.id) P.stageSel[context(now()).key] = 'warmup';
  save(); P.stageKey = ''; tick();
  toast(`Unpinned Files tab from ${cls.name}`);
}
function mountFilesBrowser(host) {
  if (!host) return;
  if (!host._fbState) host._fbState = { q: '', cat: 'all', openId: null, pdfState: {}, scoreState: {}, uploading: '' };
  const st = host._fbState;
  const hostKey = host.dataset.filesWin || 'fb';
  const icoOf = c => c === 'audio' ? 'ico:audio' : c === 'pdf' ? 'ico:file' : c === 'score' ? 'ico:score' : c === 'image' ? 'ico:image' : c === 'video' ? 'ico:video' : 'ico:attach';
  const render = () => {
    const cls = currentClass();
    const isPinned = id => !!cls?.resources.some(r => r.fileId === id || r.score?.fileId === id);
    const inStage = !!host.closest('#stage-content');
    const browserPinned = !!cls?.resources.some(r => r.filesBrowser);
    if (st.openId && S.files[st.openId]) {
      const id = st.openId, f = S.files[id], c = fbCategoryOf(id, f), pin = isPinned(id);
      const src = fileDirectURL(id);
      let bodyHTML = '';
      if (c === 'pdf') bodyHTML = `<div class="pdf-host" data-fb-pdf="${id}"></div>`;
      else if (c === 'score') bodyHTML = `<div class="score-host" data-fb-score="${id}"></div>`;
      else if (c === 'audio') bodyHTML = `<div class="aud-host" data-aud-file="${id}"></div>`;
      else if (c === 'image') bodyHTML = `<img class="fb-img" src="${src}" alt="${esc(f.name)}">`;
      else if (c === 'video') bodyHTML = `<video class="fb-vid" src="${src}" controls></video>`;
      else bodyHTML = `<iframe class="fb-ifr" src="${src}"></iframe>`;
      host.innerHTML = `<div class="fb-wrap fb-viewing">
        <div class="fb-vbar">
          <button class="fb-back" data-fb="back" title="Return to searchable Files list">${IC('ico:chevleft')} Files</button>
          <span class="fb-vtitle"><span class="fb-vic">${IC(icoOf(c))}</span><b>${esc(f.name)}</b></span>
          <button class="fb-btn ${pin ? 'on' : ''}" data-fb="pin-out" data-id="${id}" title="${pin ? 'Open this file\'s pinned tab' : 'Pin this single file outside as its own class tab'}">${IC('ico:pin')} <span>${pin ? 'Open tab' : 'Pin as own tab'}</span></button>
          ${pin ? `<button class="fb-btn" data-fb="unpin" data-id="${id}" title="Unpin from ${esc(cls?.name || 'class')}">${IC('ico:close')}</button>` : ''}
          ${SHOW_SCAN_FIX && c === 'score' ? `<button class="fb-btn" data-fb="editscore" data-id="${id}" title="Edit this score in Scan &amp; Fix">${IC('ico:quickedit')} <span>Edit</span></button>` : ''}
          <button class="fb-btn" data-fb="popout" data-id="${id}" title="Open this file in a separate floating window">${IC('ico:external')} <span>Pop out</span></button>
          <button class="fb-btn fb-del" data-fb="del" data-id="${id}" title="Delete this file from your library">${IC('ico:trash')}</button>
        </div>
        <div class="fb-vbody">${bodyHTML}</div>
      </div>`;
      const pdfEl = host.querySelector('[data-fb-pdf]');
      if (pdfEl && typeof mountPdf === 'function') {
        mountPdf(pdfEl, src, (st.pdfState[id] ||= {}), () => save(), pdfInkOpts(id, { inFiles: true }));
      }
      const scoreEl = host.querySelector('[data-fb-score]');
      if (scoreEl && typeof mountScore === 'function') {
        if (!st.scoreState[id]) {
          const saved = S.scoreSettings?.[id];
          st.scoreState[id] = saved ? JSON.parse(JSON.stringify(saved)) : { fileId: id, name: f.name };
        }
        mountScore(scoreEl, st.scoreState[id], () => save(), 'fb-' + hostKey + '-' + id);
      }
      const audEl = host.querySelector('[data-aud-file]');
      if (audEl && typeof mountAudioPlayer === 'function') mountAudioPlayer(audEl, id);
      return;
    }
    st.openId = null;
    const all = Object.entries(S.files || {}).filter(([, f]) => f && !f.hiddenScore);
    const counts = { all: all.length, audio: 0, pdf: 0, score: 0, image: 0, video: 0 };
    all.forEach(([id, f]) => { const c = fbCategoryOf(id, f); if (counts[c] != null) counts[c]++; });
    const q = (st.q || '').trim().toLowerCase();
    const list = all
      .filter(([id, f]) => {
        const c = fbCategoryOf(id, f);
        if (st.cat !== 'all' && c !== st.cat) return false;
        if (q && !(f.name || '').toLowerCase().includes(q) && !c.includes(q)) return false;
        return true;
      })
      .sort((a, b) => (a[1].name || '').localeCompare(b[1].name || ''));
    const cats = [
      ['all', 'All'], ['audio', 'Audio'], ['pdf', 'PDF'], ['score', 'Scores'], ['image', 'Images'], ['video', 'Video'],
    ];
    const prevVal = host.querySelector('.fb-search')?.value;
    const hadFocus = document.activeElement && host.contains(document.activeElement) && document.activeElement.classList.contains('fb-search');
    const selStart = hadFocus ? document.activeElement.selectionStart : null;
    host.innerHTML = `<div class="fb-wrap">
      <div class="fb-top">
        <input class="fb-search" placeholder="Search audio, PDFs, scores, images…" value="${esc(st.q)}">
        ${!inStage ? `<button class="fb-btn ${browserPinned ? 'on' : ''}" data-fb="${browserPinned ? 'unpin-browser' : 'pin-browser'}" title="${browserPinned ? 'Click to unpin Files tab from this class' : 'Pin this Files browser as a tab in the current class'}">${IC('ico:pin')} <span>${browserPinned ? 'Unpin tab' : 'Pin tab'}</span></button>` : ''}
        <button class="fb-add" data-fb="add" title="Import new files into your library">${IC('ico:plus')} ${st.uploading ? esc(st.uploading) : 'Add files'}</button>
      </div>
      <div class="fb-hint">Shared library stored on this ${esc(typeof DEVICE !== 'undefined' ? DEVICE : 'device')} — pin any file to a class as its own tab.</div>
      ${all.length ? `<div class="fb-cats">
        ${cats.map(([k, lbl]) => `<button class="fb-cat ${st.cat === k ? 'on' : ''}" data-fb="cat" data-v="${k}">${lbl} <span>${counts[k] || 0}</span></button>`).join('')}
      </div>` : ''}
      <div class="fb-list">
        ${list.length ? list.map(([id, f]) => {
          const c = fbCategoryOf(id, f), pin = isPinned(id), playing = FB_AUDIO_ID === id;
          const sz = f.size ? (f.size >= 1048576 ? (f.size / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(f.size / 1024)) + ' KB') : '';
          return `<div class="fb-row ${playing ? 'playing' : ''}">
            <button class="fb-open" data-fb="open" data-id="${id}" title="Open ${esc(f.name)} inside this Files browser">
              <span class="fb-ic">${IC(icoOf(c))}</span>
              <span class="fb-meta"><b class="fb-name">${esc(f.name)}</b><small>${c.toUpperCase()}${sz ? ' · ' + sz : ''}</small></span>
            </button>
            ${c === 'audio' ? `<button class="fb-btn ${playing ? 'on' : ''}" data-fb="play" data-id="${id}" title="${playing ? 'Stop audio preview' : 'Play audio preview'}">${IC(playing ? 'ico:stop' : 'ico:play')}</button>` : ''}
            <button class="fb-btn ${pin ? 'on' : ''}" data-fb="pin" data-id="${id}" title="${pin ? 'Open this pinned tab' : 'Pin this single file outside as its own tab'}">${IC('ico:pin')} <span>${pin ? 'Open tab' : 'Pin'}</span></button>
            ${pin ? `<button class="fb-btn" data-fb="unpin" data-id="${id}" title="Unpin from ${esc(cls?.name || 'class')}" aria-label="Unpin">${IC('ico:close')}</button>` : ''}
            <button class="fb-btn fb-del" data-fb="del" data-id="${id}" title="Delete ${esc(f.name)} from your library">${IC('ico:trash')}</button>
          </div>`;
        }).join('') : (all.length
          ? `<div class="fb-empty">No files match your filter. <button type="button" class="fb-btn" data-fb="cat" data-v="all">Show all (${all.length})</button></div>`
          : `<button type="button" class="fb-empty-drop" data-fb="add"><b>Drop files here or click to add</b><span>Supports PDFs, Audio (MP3/WAV/M4A), ${HAS_SERVER ? 'MusicXML / MuseScore' : 'MusicXML (.mxl)'}, Images &amp; Video</span></button>`)}
      </div>
    </div>`;
    const inp = host.querySelector('.fb-search');
    if (inp) {
      if (hadFocus && prevVal != null) { inp.focus(); if (selStart != null) try { inp.setSelectionRange(selStart, selStart); } catch { } }
      inp.addEventListener('input', () => { st.q = inp.value; render(); });
    }
  };
  const importBatch = async fs => {
    if (!fs.length) return;
    let added = 0, failed = 0, lastCat = null;
    for (let i = 0; i < fs.length; i++) {
      st.uploading = `Adding ${i + 1}/${fs.length}…`; render();
      try {
        const id = await storeFile(fs[i]);
        added++; lastCat = fbCategoryOf(id, S.files[id]);
      } catch { failed++; }
    }
    st.uploading = '';
    if (added && st.cat !== 'all' && lastCat && st.cat !== lastCat) st.cat = 'all';
    if (added) toast(`Added ${added} file${added > 1 ? 's' : ''} to library${failed ? ` (${failed} couldn't be saved)` : ''}`);
    else if (failed) toast('Could not save file — storage may be full.', 4000);
    render();
  };
  if (!host._fbBound) {
    host._fbBound = true;
    host.addEventListener('click', async e => {
      const b = e.target.closest('[data-fb]'); if (!b) return;
      const act = b.dataset.fb, id = b.dataset.id;
      if (act === 'cat') { st.cat = b.dataset.v; render(); }
      else if (act === 'open') { fbStopAudio(); st.openId = id; render(); }
      else if (act === 'back') {
        if (host.querySelector('.score-host')) stopMusicHosts();
        fbStopAudio();
        st.openId = null;
        render();
      }
      else if (SHOW_SCAN_FIX && act === 'editscore' && id) { const f = S.files[id]; const title = (f?.name || 'Score').replace(/\.(mxl|musicxml|xml|mscz|mscx)$/i, ''); window.RESOURCES?.openScan({ sourceFileId: id, title }); }
      else if (act === 'popout') fbOpenFileFloating(id);
      else if (act === 'del') {
        if (st.openId === id && host.querySelector('.score-host')) stopMusicHosts();
        if (fbDeleteFile(id)) {
          if (st.openId === id) st.openId = null;
          render();
        }
      }
      else if (act === 'pin' || act === 'pin-out') { fbPinFileToClass(id); render(); }
      else if (act === 'unpin') { fbUnpinFileFromClass(id); render(); }
      else if (act === 'pin-browser') { fbPinBrowserToClass(); render(); }
      else if (act === 'unpin-browser') { fbUnpinBrowserFromClass(); render(); }
      else if (act === 'play') {
        if (FB_AUDIO_ID === id) { fbStopAudio(); render(); return; }
        fbStopAudio();
        try {
          const a = new Audio(await fileBlobURL(id));
          FB_AUDIO = a; FB_AUDIO_ID = id;
          a.onended = () => { if (FB_AUDIO === a) { fbStopAudio(); render(); } };
          a.play().catch(() => { });
          renderDock();
        } catch { }
        render();
      } else if (act === 'add') {
        const fs = await pickFile('application/pdf,image/*,video/*,audio/*,.mxl,.musicxml,.mscz,.mscx', true);
        await importBatch(fs);
      }
    });
    host.addEventListener('dragover', e => { e.preventDefault(); host.classList.add('fb-drop'); });
    host.addEventListener('dragleave', () => host.classList.remove('fb-drop'));
    host.addEventListener('drop', async e => {
      e.preventDefault(); host.classList.remove('fb-drop');
      await importBatch([...(e.dataTransfer?.files || [])]);
    });
  }
  render();
}

// ---------- 100% In-App Bug Report Modal (auto-screenshot + explanation -> private GitHub Inbox via Cloudflare Worker)
const BUG_REPORT_EMAIL = 'RehearsalApp@pm.me';
const BUG_REPORT_ENDPOINT = 'https://rehearsal-bugs.logan-shippee.workers.dev';
let BUG_STATE = null;
const APP_ERRORS = [];
let APP_LAST_ERR = '', APP_LAST_ERR_N = 0;
function recordAppError(msg) {
  const body = String(msg || '').slice(0, 300), ts = new Date().toISOString().slice(11, 19);
  if (body === APP_LAST_ERR && APP_ERRORS.length) {
    APP_LAST_ERR_N++;
    APP_ERRORS[APP_ERRORS.length - 1] = `[${ts}] (×${APP_LAST_ERR_N}) ${body}`;
    return;
  }
  APP_LAST_ERR = body; APP_LAST_ERR_N = 1;
  APP_ERRORS.push(`[${ts}] ${body}`);
  if (APP_ERRORS.length > 20) APP_ERRORS.shift();
}
window.addEventListener('error', e => recordAppError(e.error?.stack || `${e.message} (${e.filename}:${e.lineno})`));
window.addEventListener('unhandledrejection', e => recordAppError('Unhandled promise: ' + (e.reason?.stack || e.reason)));
function triggerBugReport() {
  if (IS_NATIVE) {
    native('captureBugReport');
  } else {
    window.__bugReportOpen({ screenshot: '', os: navigator.platform || 'Web', version: WEB_VERSION || '', logTail: '' });
  }
}
window.__bugReportResult = res => {
  const m = $('#bug-modal');
  if (!m) {
    if (res?.ok) toast('Bug report sent — thank you!');
    return;
  }
  const stEl = m.querySelector('#bug-status');
  const sendBtn = m.querySelector('[data-bug="send"]');
  if (res?.ok) {
    if (stEl) {
      stEl.className = 'bug-status ok';
      stEl.innerHTML = `${IC('ico:check')} <span><b>Sent!</b> Your feedback${res.includedScreenshot ? ' and screenshot' : ''} has been sent. Thank you!</span>`;
      stEl.hidden = false;
    }
    if (sendBtn) { sendBtn.disabled = true; sendBtn.textContent = 'Sent ✓'; }
    toast('Feedback sent — thank you!');
    setTimeout(() => { $('#bug-modal')?.remove(); }, 1800);
  } else {
    if (stEl) {
      stEl.className = 'bug-status err';
      stEl.innerHTML = `${IC('ico:warn')} <span>Couldn’t send right now (${esc(res?.error || 'no internet connection')}).${res?.savedPath ? ' A backup copy was saved locally.' : ''} You can try again or click <b>Save Report File…</b></span>`;
      stEl.hidden = false;
    }
    if (sendBtn) { sendBtn.disabled = false; sendBtn.textContent = 'Retry Send'; }
  }
};
window.__bugReportOpen = data => {
  $('#bug-modal')?.remove();
  BUG_STATE = {
    screenshot: data?.screenshot || '',
    includeShot: !!(data?.screenshot),
    cat: 'Bug',
    os: data?.os || navigator.platform || 'Unknown OS',
    version: data?.version || WEB_VERSION || 'local',
    logTail: [data?.logTail || '', APP_ERRORS.length ? 'Recent JS errors:\n' + APP_ERRORS.join('\n') : ''].filter(Boolean).join('\n\n'),
    view: VIEW,
    tourDemo: !!data?.tourDemo,
  };
  const m = document.createElement('div');
  m.id = 'bug-modal';
  m.className = 'bug-backdrop';
  if (BUG_STATE.tourDemo) m.dataset.tourDemo = '1';
  const cats = [['Bug', 'Bug'], ['Confusing UI', 'Confusing UI'], ['Audio / Grading', 'Audio / Grading'], ['Idea', 'Feature idea']];
  m.innerHTML = `<div class="bug-card" role="dialog" aria-label="Report a bug">
    <div class="bug-head">
      <h3>${IC('ico:warn')} Report a Bug or Feedback</h3>
      <button class="bug-x" data-bug="close" title="Close">${IC('ico:close')}</button>
    </div>
    <div class="bug-cats">
      ${cats.map(([v, l]) => `<button type="button" class="bug-cat ${v === 'Bug' ? 'on' : ''}" data-bug="cat" data-v="${v}">${l}</button>`).join('')}
    </div>
    ${BUG_STATE.screenshot ? `<div class="bug-shot-wrap">
      <img class="bug-shot" src="${BUG_STATE.screenshot}" alt="Captured screen preview">
      <div class="bug-shot-bar">
        <label><input type="checkbox" id="bug-inc-shot" checked> Include screenshot (uncheck if student names are visible)</label>
        <button type="button" class="bug-sm-btn" data-bug="copy-shot">Copy screenshot</button>
      </div>
    </div>` : ''}
    <label class="bug-fld"><span>What went wrong? (or what would make this better?)</span>
      <textarea id="bug-desc" rows="4" placeholder="Describe what you were doing and what happened…"></textarea>
    </label>
    <label class="bug-fld"><span>Your email (optional — only if you’d like a reply)</span>
      <input type="email" id="bug-reply" placeholder="name@school.edu">
    </label>
    <div class="bug-meta">Sent directly inside Rehearsal (no sign-in required) · Rehearsal ${esc(BUG_STATE.version)} · ${esc(BUG_STATE.os)}</div>
    <div id="bug-status" class="bug-status" hidden></div>
    <div class="bug-foot">
      <button type="button" class="bug-btn" data-bug="save">Save File…</button>
      <span class="grow"></span>
      <button type="button" class="bug-btn" data-bug="close">Cancel</button>
      <button type="button" class="bug-btn primary" data-bug="send">Send report</button>
    </div>
  </div>`;
  document.body.appendChild(m);
  if (!BUG_STATE.tourDemo) m.querySelector('#bug-desc')?.focus();
  m.addEventListener('click', async e => {
    if (e.target === m) { m.remove(); return; }
    const b = e.target.closest('[data-bug]'); if (!b) return;
    const act = b.dataset.bug;
    if (act === 'close') { m.remove(); return; }
    if (act === 'cat') {
      BUG_STATE.cat = b.dataset.v;
      m.querySelectorAll('.bug-cat').forEach(x => x.classList.toggle('on', x === b));
      return;
    }
    const incShot = m.querySelector('#bug-inc-shot') ? m.querySelector('#bug-inc-shot').checked : false;
    const desc = (m.querySelector('#bug-desc')?.value || '').trim();
    const replyEmail = (m.querySelector('#bug-reply')?.value || '').trim();
    if (act === 'copy-shot') {
      if (BUG_STATE.screenshot) {
        native('copyImage', { dataUrl: BUG_STATE.screenshot });
        toast('Screenshot copied — press ⌘V / Ctrl+V to paste anywhere.');
      }
      return;
    }
    if (act === 'save') {
      const reportHTML = `<!doctype html><html><head><meta charset="utf-8"><title>Rehearsal Bug Report</title><style>body{font:14px/1.5 -apple-system,system-ui,sans-serif;max-width:860px;margin:24px auto;padding:0 16px;color:#111}pre{background:#f3f4f6;padding:12px;border-radius:8px;overflow:auto;font-size:12px}img{max-width:100%;border:1px solid #d1d5db;border-radius:8px;margin-top:8px}</style></head><body><h2>Rehearsal Feedback — ${esc(BUG_STATE.cat)}</h2><p><b>Date:</b> ${new Date().toISOString()}<br><b>Version:</b> ${esc(BUG_STATE.version)}<br><b>OS:</b> ${esc(BUG_STATE.os)}<br><b>View:</b> ${esc(BUG_STATE.view)}${replyEmail ? `<br><b>From:</b> ${esc(replyEmail)}` : ''}</p><h3>Description</h3><p style="white-space:pre-wrap">${esc(desc || '(No description entered)')}</p>${incShot && BUG_STATE.screenshot ? `<h3>Screenshot</h3><img src="${BUG_STATE.screenshot}">` : ''}${BUG_STATE.logTail ? `<h3>Recent Log</h3><pre>${esc(BUG_STATE.logTail)}</pre>` : ''}</body></html>`;
      const fname = `rehearsal-report-${new Date().toISOString().slice(0, 10)}.html`;
      if (!native('saveText', { name: fname, text: reportHTML })) {
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([reportHTML], { type: 'text/html' })); a.download = fname; a.click();
      }
      toast('Bug report saved!');
      m.remove();
      return;
    }
    if (act === 'send') {
      if (!desc) {
        const stEl = m.querySelector('#bug-status');
        if (stEl) { stEl.className = 'bug-status err'; stEl.textContent = 'Please add a short note describing what happened.'; stEl.hidden = false; }
        m.querySelector('#bug-desc')?.focus();
        return;
      }
      const sendBtn = m.querySelector('[data-bug="send"]');
      const stEl = m.querySelector('#bug-status');
      if (sendBtn) { sendBtn.disabled = true; sendBtn.textContent = 'Sending…'; }
      if (stEl) { stEl.className = 'bug-status info'; stEl.textContent = 'Sending report inside Rehearsal…'; stEl.hidden = false; }
      const payload = {
        to: BUG_REPORT_EMAIL,
        endpoint: BUG_REPORT_ENDPOINT,
        category: BUG_STATE.cat,
        description: desc,
        replyEmail,
        version: BUG_STATE.version,
        os: BUG_STATE.os,
        view: BUG_STATE.view,
        logTail: (BUG_STATE.logTail || '').slice(-2000),
        screenshot: incShot ? BUG_STATE.screenshot : '',
      };
      if (IS_NATIVE) {
        native('submitBugReport', payload);
      } else {
        try {
          const fd = new FormData();
          fd.append('_subject', `[Rehearsal ${payload.category}] ${desc.split('\n')[0].slice(0, 72)}`);
          fd.append('_captcha', 'false');
          fd.append('_template', 'table');
          if (replyEmail) fd.append('_replyto', replyEmail);
          fd.append('category', payload.category);
          fd.append('message', payload.description);
          fd.append('version', payload.version);
          fd.append('os', payload.os);
          fd.append('view', payload.view);
          if (payload.logTail) fd.append('log', payload.logTail);
          const r = await fetch(BUG_REPORT_ENDPOINT, { method: 'POST', body: fd, headers: { Accept: 'application/json' } });
          window.__bugReportResult({ ok: r.ok, status: r.status, includedScreenshot: false });
        } catch (err) {
          window.__bugReportResult({ ok: false, error: err?.message || 'Network error' });
        }
      }
    }
  });
};

// ---------- What's New & Bug Report Welcome Pop-up (shown once on the first opening after each update)
// For each future release, bump `id` to the new version and update `featured` / `items` with what's new.
const WHATS_NEW = {
  id: '1.1.8',
  title: 'Welcome to Rehearsal',
  welcomeIntro: 'Welcome to Rehearsal! Here is a quick look at what you can do.',
  intro: 'Thanks for updating Rehearsal! Here is what is new in this release.',
  featured: [
    { icon: 'ico:sight', title: 'Sight Reading with Live Grading', body: 'Generate custom rhythm or solfege exercises at any difficulty and grade students live using a microphone or the space bar.' },
    { icon: 'ico:score', title: 'Score Playback, Vocal Recording & Grading', get body() { return `Play back ${HAS_SERVER ? 'MusicXML or MuseScore' : 'MusicXML (.mxl)'} files with per-part mixing, record sung vocal tracks with custom headphone backing, and grade any voice part live.`; } },
  ],
  more: [
    'Files tab & built-in viewer',
    'Moveable & resizable timers',
    'Bell schedules & daily routines',
    'Pinned class tabs & folders',
    'Tuner, Metronome & Piano',
    'Voice Recorder & Solfege Board',
    'Annotate & Whiteboard',
    'Edit class & custom toolbar',
    'Step-by-step Tutorials tab',
  ],
};
function openWhatsNewModal(force = false) {
  if (!force && S.settings.seenWhatsNew === WHATS_NEW.id) return;
  // a brand-new copy asks what the teacher teaches and sets up one class (first-run.js)
  if (IS_FRESH_INSTALL && !force && window.FIRST_RUN) { FIRST_RUN.open(); return; }
  $('#wn-modal')?.remove();
  const isMac = /Mac/i.test(navigator.platform || navigator.userAgent || '');
  const bugKey = isMac ? '⌘⇧B' : 'Ctrl+Shift+B';
  const rowHTML = it => `<li><span class="wn-ic">${IC(it.icon)}</span><div><b>${esc(it.title)}</b><span>${esc(it.body)}</span></div></li>`;
  const markSeen = () => {
    if (S.settings.seenWhatsNew !== WHATS_NEW.id) { S.settings.seenWhatsNew = WHATS_NEW.id; save(); }
  };
  const isFirstRun = (IS_FRESH_INSTALL || (!S.settings.seenWhatsNew && !S.settings.tourDone)) && !force;
  const m = document.createElement('div');
  m.id = 'wn-modal';
  m.className = 'bug-backdrop';
  m.innerHTML = `<div class="bug-card wn-card" role="dialog" aria-label="${esc(WHATS_NEW.title)}">
    <div class="bug-head">
      <h3>${IC('ico:book')} ${esc(WHATS_NEW.title)}</h3>
      <button class="bug-x" data-wn="close" title="Close" aria-label="Close">${IC('ico:close')}</button>
    </div>
    <p class="wn-intro">${esc(isFirstRun ? (WHATS_NEW.welcomeIntro || WHATS_NEW.intro) : WHATS_NEW.intro)}</p>
    ${WHATS_NEW.featured?.length ? `<div class="wn-sec">${isFirstRun ? 'Start here' : 'Highlights'}</div><ul class="wn-list wn-featured">${WHATS_NEW.featured.map(rowHTML).join('')}</ul>` : ''}
    ${!isFirstRun && WHATS_NEW.more?.length ? `<div class="wn-sec">More features</div><ul class="wn-compact">${WHATS_NEW.more.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    ${isFirstRun ? '' : `<p class="wn-more">Walkthroughs are in <b>Manage → Help &amp; Tutorials</b>.</p>
    <div class="wn-bug">
      <span class="wn-ic">${IC('ico:warn')}</span>
      <div>
        <b>Spotted a bug or have an idea?</b>
        <p>Press <kbd>${bugKey}</kbd> or open <b>⋯ → Report a Bug</b> anytime. Rehearsal grabs a screenshot automatically (uncheck it if student names are visible) and sends your note straight from the app, with no sign-in needed.</p>
      </div>
    </div>`}
    <div class="bug-foot wn-foot">
      <button type="button" class="bug-btn" data-wn="tutorials">${IC('ico:book')} Tutorials</button>
      <button type="button" class="bug-btn" data-wn="bug">${IC('ico:warn')} Report a Bug</button>
      <span class="grow"></span>
      ${isFirstRun
        ? `<button type="button" class="bug-btn" data-wn="explore">Explore on my own</button><button type="button" class="bug-btn primary" data-wn="tour">Take the quick tour</button>`
        : `<button type="button" class="bug-btn primary" data-wn="close">Continue</button>`}
    </div>
  </div>`;
  document.body.appendChild(m);
  const close = (allowTour = false) => {
    document.removeEventListener('keydown', onWnKey, true);
    markSeen();
    m.remove();
    if (allowTour && VIEW === 'present' && !S.settings.seenBasicTour) {
      S.settings.seenBasicTour = true; save();
      setTimeout(() => startTour(null, true), 160);
    }
  };
  const onWnKey = ev => {
    if (!m.isConnected) { document.removeEventListener('keydown', onWnKey, true); return; }
    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); close(false); }
  };
  document.addEventListener('keydown', onWnKey, true);
  m.addEventListener('click', e => {
    if (e.target === m) { close(false); return; }
    const b = e.target.closest('[data-wn]'); if (!b) return;
    const act = b.dataset.wn;
    if (act === 'tutorials') {
      close(false);
      TAB = 'tutorials'; go('edit');
      setTimeout(() => { $('.help-search')?.focus(); }, 80);
    } else if (act === 'bug') {
      close(false);
      triggerBugReport();
    } else if (act === 'explore' || act === 'close') {
      close(false);
    } else if (act === 'tour') {
      close(true);
    }
  });
}

// Help search inside Manage → Tutorials
document.addEventListener('input', e => {
  if (e.target.matches('[data-help-search]')) {
    P.helpSearch = e.target.value;
    const pos = e.target.selectionStart;
    const card = $('#settings-help');
    if (card) {
      card.outerHTML = helpTutorialsCard();
      const inp = $('#settings-help [data-help-search]');
      if (inp) { inp.focus(); if (pos != null) try { inp.setSelectionRange(pos, pos); } catch { } }
    }
  }
});

// Global keyboard shortcut: Cmd/Ctrl + Shift + B opens the Subnautica-style Bug Report modal
document.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'b') {
    e.preventDefault();
    triggerBugReport();
  }
});

// Active Timer dragging & corner resizing
let TM_DRAG = null;
document.addEventListener('pointerdown', e => {
  if (VIEW !== 'present') return;
  const rs = e.target.closest('[data-tresize]');
  const dr = e.target.closest('[data-tdrag]');
  if (!rs && !dr) return;
  if (!rs && e.target.closest('button')) return;
  const tid = (rs || dr).dataset[rs ? 'tresize' : 'tdrag'];
  const tm = P.timers.find(x => x.id === tid);
  if (!tm || tm.full) return;
  const el = $(`.p-timer[data-tid="${tid}"]`); if (!el) return;
  const r = el.getBoundingClientRect();
  if (tm.x == null || tm.y == null) {
    tm.x = r.left; tm.y = r.top; tm.w = Math.max(240, r.width); tm.h = Math.max(184, r.height);
    el.classList.add('floating');
    Object.assign(el.style, { left: tm.x + 'px', top: tm.y + 'px', width: tm.w + 'px', height: tm.h + 'px' });
  }
  e.preventDefault();
  TM_DRAG = { tm, el, mode: rs ? 'resize' : 'move', sx: e.clientX, sy: e.clientY, ox: tm.x, oy: tm.y, ow: tm.w || r.width, oh: tm.h || r.height };
});
document.addEventListener('pointermove', e => {
  if (!TM_DRAG) return;
  const { tm, el, mode, sx, sy, ox, oy, ow, oh } = TM_DRAG;
  const dx = e.clientX - sx, dy = e.clientY - sy;
  if (mode === 'move') {
    tm.x = clamp(ox + dx, 8, Math.max(8, innerWidth - (tm.w || 240) - 8));
    tm.y = clamp(oy + dy, 8, Math.max(8, innerHeight - (tm.h || 184) - 8));
    el.style.left = Math.round(tm.x) + 'px';
    el.style.top = Math.round(tm.y) + 'px';
  } else {
    tm.w = clamp(ow + dx, 240, Math.min(820, innerWidth - tm.x - 12));
    tm.h = clamp(oh + dy, 184, Math.min(540, innerHeight - tm.y - 12));
    el.style.width = Math.round(tm.w) + 'px';
    el.style.height = Math.round(tm.h) + 'px';
  }
});
document.addEventListener('pointerup', () => { TM_DRAG = null; });

let LOOP_TIMER = 0, LAST_LOOP_AT = 0;
function runTickLoop() {
  clearTimeout(LOOP_TIMER);
  LAST_LOOP_AT = Date.now();
  try { tick(); } catch (e) { recordAppError('tick: ' + (e?.stack || e)); }
  const o = clockOff(), toNext = 1000 - ((Date.now() + o) % 1000 + 1000) % 1000;
  LOOP_TIMER = setTimeout(runTickLoop, Math.min(250, toNext + 8));
}
window.__displayRefresh = (resetAudio = true) => {
  if (resetAudio) AC_NEEDS_RESET = true;
  if (!S) return;
  WIN.lastSync = '';
  WIN.cutSig = '';
  if (VIEW === 'present' && $('#present')) {
    runTickLoop();
    renderDock();
    fitDock();
    requestAnimationFrame(() => {
      if (VIEW === 'present' && S && $('#present')) {
        syncNative();
        runTickLoop();
      }
    });
  }
};
for (const ev of ['focus', 'resize']) {
  window.addEventListener(ev, () => { if (S && Date.now() - LAST_LOOP_AT > 500) runTickLoop(); });
}
// Keep the screen awake like a fullscreen presentation in browsers that support Screen Wake Lock.
let WAKE_LOCK = null;
async function syncScreenWakeLock() {
  if (typeof navigator === 'undefined' || !navigator.wakeLock || document.hidden) return;
  if (WAKE_LOCK && !WAKE_LOCK.released) return;
  try {
    WAKE_LOCK = await navigator.wakeLock.request('screen');
    WAKE_LOCK.addEventListener('release', () => { WAKE_LOCK = null; });
  } catch { WAKE_LOCK = null; }
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && S && Date.now() - LAST_LOOP_AT > 500) runTickLoop();
  if (!document.hidden) syncScreenWakeLock();
});

async function boot() {
  syncScreenWakeLock();
  await loadData();
  syncPinnedFromSettings();
  await loadBrowserFiles();
  // in a browser (iPad): an offline copy of the app, refreshed from the web whenever there's a connection
  if (!IS_NATIVE && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => { });
  native('hello');   // native replies with notch spacing if we're covering the screen
  native('updateStatus');
  // grading recordings are only kept on disk when troubleshooting is turned on, or in the Rehearsal Test
  // app (then the newest 20)
  if (HAS_SERVER) fetch(`/api/purge-grlogs?keep=${S.settings.saveGradeRecordings || window.HW_AUTO_SIGNIN ? 20 : 0}`, { method: 'POST', headers: { 'X-Token': TOKEN } }).catch(() => { });
  if (S.settings.sim.on && !S.settings.sim.setAt) S.settings.sim.setAt = Date.now();
  render();
  if (VIEW === 'present') {
    if (S.settings.seenWhatsNew !== WHATS_NEW.id) setTimeout(() => openWhatsNewModal(), 550);
    else if (!S.settings.tourDone) setTimeout(startTour, 600);
  }
  // tick 4× a second, and right after each of the clock's whole seconds, so the clock and timers change together
  runTickLoop();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();

// Free-window pointer/keyboard handlers moved to web/windows.js.
// Double-click a window's title bar to maximize / restore it.
document.addEventListener('dblclick', e => {
  const bar = e.target.closest('[data-wdrag]');
  if (bar && !e.target.closest('button, input')) {
    const w = findWin(bar.dataset.wdrag); if (w) { w.max = !w.max; save(); applyWinGeom(); }
    return;
  }
  if (IS_NATIVE && e.target.closest('.p-head, .e-top') && !e.target.closest('button, a, input, select, textarea, label, [data-action], [role="button"], [contenteditable], #p-title .t1, #p-title .t2-sub, .win, .win-menu, .dock-custom, .web-mode-menu, .snap-menu, .bm-menu')) {
    native('windowZoom');
  }
});

// Native macOS window dragging anywhere on the Present header, Setup top bar, or Companion Mini-HUD.
// (-webkit-app-region: drag is ignored by WKWebView, so we hand off to NSWindow.performDrag once dragged >= 3px.)
if (IS_NATIVE) {
  document.addEventListener('mousedown', e => {
    if (e.button !== 0 || e.detail > 1) return;
    const region = e.target.closest('.p-head, .e-top, .p-companion');
    if (!region) return;
    if (e.target.closest('button, a, input, select, textarea, label, [data-action], [role="button"], [contenteditable], .win, .win-menu, .dock-custom, .web-mode-menu, .snap-menu, .bm-menu, .comp-apps-panel, .comp-grip')) return;
    if (region.classList.contains('p-companion')) {
      const edge = 10, corner = 16;
      if (e.clientX <= edge || e.clientX >= innerWidth - edge || e.clientY <= edge || e.clientY >= innerHeight - edge || (e.clientX >= innerWidth - corner && e.clientY >= innerHeight - corner)) return;
    }
    e.preventDefault();
    const sx = e.clientX, sy = e.clientY;
    const cleanup = () => {
      window.removeEventListener('mousemove', onMove, true);
      window.removeEventListener('mouseup', cleanup, true);
      window.removeEventListener('blur', cleanup);
    };
    const onMove = mv => {
      if (!(mv.buttons & 1)) { cleanup(); return; }
      if (Math.hypot(mv.clientX - sx, mv.clientY - sy) >= 3) {
        cleanup();
        native('windowDrag');
      }
    };
    window.addEventListener('mousemove', onMove, true);
    window.addEventListener('mouseup', cleanup, true);
    window.addEventListener('blur', cleanup);
  });
}
// Load the Developer menu only in the Test app, --dev-tools purple build, or ?dev=1.
if ((window.HW_AUTO_SIGNIN || window.REHEARSAL_DEV_TOOLS || QS.get('dev') === '1') && typeof loadOnce === 'function') loadOnce('dev-menu.js').catch(() => { });
