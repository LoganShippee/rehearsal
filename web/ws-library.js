'use strict';
/* The worksheet builder's named drafts and saved-question folders. Kept on this device (localStorage) and,
   when the teacher is signed in to Online Homework, on their account too, so they follow them to every device.
     drafts:  [{ id, updated, state }]          state = the builder's worksheet
     folders: [{ id, updated, name, qs }]       qs = saved questions (ws-saved.js)
   A deleted item stays as { id, updated, deleted: true } for a while, so another device that still has it
   learns it was deleted instead of bringing it back. Two copies merge item by item: the newer edit wins.
   WS.library.connect(remote, ownerId) syncs with the account (remote = { get(), put(data, baseRev) }).
   Each signed-in teacher gets their own copy on a shared computer. */
var WS = globalThis.WS || (globalThis.WS = {});

WS.library = (() => {
  const BASE = 'rehearsal.ws.library', CURRENT = 'rehearsal.ws.current', LEGACY_DONE = 'rehearsal.ws.legacyMoved';
  const MAX_ITEMS = 60;                     // the server's limit per list, deleted ones included
  const MAX_LIVE = 40;                      // drafts or folders a teacher can keep
  const KEEP_DELETED_MS = 30 * 864e5;
  const PUSH_DELAY = 2000;

  let owner = '', lib = null, remote = null, timer = null, pushing = null, status = 'local', problem = '';
  const watchers = new Set();
  const ls = () => { try { return globalThis.localStorage || null; } catch (e) { return null; } };
  const keyFor = o => BASE + (o ? ':' + o : '');
  const now = () => Date.now();
  const clone = v => JSON.parse(JSON.stringify(v));
  const newId = p => (p || 'x') + now().toString(36) + Math.random().toString(36).slice(2, 8);
  const empty = () => ({ drafts: [], folders: [], rev: 0, dirty: false });

  const okItem = x => x && typeof x === 'object' && typeof x.id === 'string' && x.id && x.id.length <= 40;
  function tidy(d) {
    if (!d || typeof d !== 'object') return null;
    return {
      drafts: (Array.isArray(d.drafts) ? d.drafts : []).filter(x => okItem(x) && (x.deleted || (x.state && Array.isArray(x.state.blocks)))),
      folders: (Array.isArray(d.folders) ? d.folders : []).filter(x => okItem(x) && (x.deleted || Array.isArray(x.qs))),
      rev: Number.isInteger(d.rev) ? d.rev : 0, dirty: !!d.dirty,
    };
  }
  function read(key) { try { return tidy(JSON.parse(ls()?.getItem(key) || 'null')); } catch (e) { return null; } }
  function write() { try { ls()?.setItem(keyFor(owner), JSON.stringify(lib)); return true; } catch (e) { return false; } }

  // The single draft and the folders kept by earlier versions of the builder, moved in once per device.
  function legacy() {
    const out = empty(), s = ls();
    if (!s || s.getItem(LEGACY_DONE)) return out;
    try {
      const d = JSON.parse(s.getItem('rehearsal.ws.draft') || 'null');
      if (d && Array.isArray(d.blocks) && (d.blocks.length || String(d.title || '').trim())) out.drafts.push({ id: newId('d'), updated: now(), state: d });
      const f = JSON.parse(s.getItem('rehearsal.ws.saved') || 'null');
      if (f && Array.isArray(f.folders)) f.folders.forEach(x => { if (x && Array.isArray(x.qs)) out.folders.push({ id: newId('f'), updated: now(), name: String(x.name || 'Folder'), qs: x.qs }); });
    } catch (e) { /* a damaged old copy is just left behind */ }
    try { s.setItem(LEGACY_DONE, '1'); } catch (e) { /* storage blocked */ }
    out.dirty = !!(out.drafts.length || out.folders.length);
    return out;
  }

  function ensure() {
    if (lib) return lib;
    lib = read(keyFor(owner));
    if (!lib && owner) {
      // First sign-in on this device: what was made here before signing in becomes this teacher's.
      lib = read(keyFor('')) || legacy();
      lib.dirty = lib.dirty || !!(lib.drafts.length || lib.folders.length);
      try { ls()?.removeItem(keyFor('')); } catch (e) { /* fine */ }
    }
    if (!lib) lib = legacy();
    write();
    return lib;
  }

  // ---------- merging two copies (pure, tested in tests/ws-worker-test.mjs)
  function mergeList(a, b, t) {
    const m = new Map();
    for (const it of [...(a || []), ...(b || [])]) {
      if (!okItem(it)) continue;
      const o = m.get(it.id);
      if (!o || (Number(it.updated) || 0) > (Number(o.updated) || 0)) m.set(it.id, it);
    }
    let out = [...m.values()].filter(it => !it.deleted || t - (Number(it.updated) || 0) < KEEP_DELETED_MS);
    if (out.length > MAX_ITEMS) {   // drop the oldest deletions first, then the oldest items
      const order = out.slice().sort((x, y) => (x.deleted ? 0 : 1) - (y.deleted ? 0 : 1) || (Number(x.updated) || 0) - (Number(y.updated) || 0));
      const drop = new Set(order.slice(0, out.length - MAX_ITEMS).map(x => x.id));
      out = out.filter(x => !drop.has(x.id));
    }
    return out;
  }
  const merge = (a, b, t = now()) => ({ drafts: mergeList(a && a.drafts, b && b.drafts, t), folders: mergeList(a && a.folders, b && b.folders, t) });
  const sig = d => JSON.stringify(['drafts', 'folders'].map(k => (d && d[k] ? d[k] : []).slice().sort((x, y) => (x.id < y.id ? -1 : 1))));

  // ---------- syncing with the account
  const tell = () => watchers.forEach(fn => { try { fn(status, problem); } catch (e) { /* a watcher's own problem */ } });
  const setStatus = (s, p = '') => { status = s; problem = p; tell(); };

  async function connect(r, ownerId) {
    const o = String(ownerId || '');
    if (o !== owner || !lib) { owner = o; lib = null; ensure(); }
    remote = r;
    if (!r) { setStatus('local'); return status; }
    setStatus('syncing');
    const res = await Promise.resolve().then(() => r.get()).catch(() => null);
    if (!res || !res.ok) { setStatus('offline'); return status; }
    const theirs = tidy(res.data) || empty(), mine = merge(lib, theirs);
    const differs = sig(mine) !== sig(theirs);
    Object.assign(lib, mine, { rev: Number(res.rev) || 0, dirty: differs });
    write();
    if (differs) await push(); else setStatus('synced');
    return status;
  }

  function push() {
    if (!remote || !lib || !lib.dirty) return Promise.resolve();
    if (pushing) return pushing;
    clearTimeout(timer);
    pushing = (async () => {
      for (let k = 0; k < 4 && lib.dirty; k++) {
        // Clear out old deletions (oldest first past the server's 60 per list), so a busy session never sends too many.
        Object.assign(lib, merge(lib, null));
        const sent = sig(lib);
        const res = await Promise.resolve().then(() => remote.put({ drafts: lib.drafts, folders: lib.folders }, lib.rev)).catch(() => null);
        if (res && res.ok) {
          lib.rev = Number(res.rev) || lib.rev;
          if (sig(lib) === sent) lib.dirty = false;   // edits made while it was sending go next time
          write();
        } else if (res && res.status === 409) {
          // Another device saved first: take both, newest edit of each item wins, and send that.
          Object.assign(lib, merge(lib, tidy(res.data) || empty()), { rev: Number(res.rev) || 0 });
          write();
        } else {
          setStatus(res && res.status ? 'error' : 'offline', (res && res.error) || '');
          return;
        }
      }
      setStatus(lib.dirty ? 'pending' : 'synced');
    })().finally(() => { pushing = null; if (lib && lib.dirty && status === 'pending') schedule(); });
    return pushing;
  }
  function schedule() { clearTimeout(timer); timer = setTimeout(push, PUSH_DELAY); }

  function changed() {
    lib.dirty = true;
    const ok = write();
    if (remote) { if (status !== 'offline' && status !== 'error') setStatus('pending'); schedule(); }
    return ok;
  }
  // Send what's waiting straight away (the builder closing, or the page being hidden).
  const flush = () => (remote && lib && lib.dirty ? push() : Promise.resolve());
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });

  function put(list, item) {
    const i = list.findIndex(x => x.id === item.id);
    if (i >= 0) list[i] = item; else list.push(item);
  }

  // ---------- drafts
  function drafts() {
    ensure();
    return lib.drafts.filter(d => !d.deleted).sort((a, b) => b.updated - a.updated)
      .map(d => ({ id: d.id, updated: d.updated, title: String(d.state.title || ''), parts: d.state.blocks.length }));
  }
  function getDraft(id) { ensure(); const d = lib.drafts.find(x => x.id === id && !x.deleted); return d ? clone(d.state) : null; }
  function putDraft(id, state) { ensure(); put(lib.drafts, { id, updated: now(), state: clone(state) }); return changed(); }
  function removeDraft(id) { ensure(); if (!lib.drafts.some(x => x.id === id)) return true; put(lib.drafts, { id, updated: now(), deleted: true }); return changed(); }
  const current = () => { try { return ls()?.getItem(CURRENT + ':' + owner) || ''; } catch (e) { return ''; } };
  const setCurrent = id => { try { ls()?.setItem(CURRENT + ':' + owner, id || ''); } catch (e) { /* fine */ } };

  // ---------- saved-question folders (ws-saved.js)
  function folders() { ensure(); return lib.folders.filter(f => !f.deleted).map(clone); }
  function putFolder(f) { ensure(); put(lib.folders, Object.assign(clone(f), { updated: now() })); return changed(); }
  function removeFolder(id) { ensure(); put(lib.folders, { id, updated: now(), deleted: true }); return changed(); }

  function watch(fn) { watchers.add(fn); return () => watchers.delete(fn); }
  const state = () => ({ status, problem, synced: !!remote });

  return { connect, flush, watch, state, drafts, getDraft, putDraft, removeDraft, current, setCurrent, folders, putFolder, removeFolder, newId, merge, MAX_LIVE, owner: () => owner };
})();
