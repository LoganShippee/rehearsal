'use strict';
/* Teacher class settings: "Devices waiting" (approve or deny a student's new device) and the
   "New devices" switch (Ask me / Open). Fills the empty <div data-hwt-devices="CLASS_ID"> that hw-teacher.js
   puts in the class card, and refills it whenever the card is redrawn. Local Preview uses hw-demo-join.js. */

(function () {
  const POLL_MS = 15000;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const api = () => window.HW_TEACHER_API;
  const demo = () => api()?.isDemoMode?.();

  async function call(classId, kind, payload) {
    if (demo()) {
      const d = window.HW_DEMO_JOIN?.teacher;
      if (kind === 'list') return d.list(classId);
      if (kind === 'decide') return d.decide(payload);
      return d.setMode(payload.joinMode);
    }
    const base = `/api/classes/${encodeURIComponent(classId)}`;
    if (kind === 'list') return api().liveFetch(`${base}/devices`);
    if (kind === 'decide') return api().liveFetch(`${base}/devices`, { method: 'POST', json: payload });
    return api().liveFetch(`${base}/join-mode`, { method: 'PUT', json: payload });
  }

  function html(data, note = '') {
    const open = data.joinMode === 'open';
    const row = (d, acts) => `<li class="hwt-dev-row"><span><b>${esc(d.name)}</b></span><span class="row">${acts}</span></li>`;
    const btn = (d, act, label, cls = '') =>
      `<button type="button" class="btn small ${cls}" data-hwd-act="${act}" data-sid="${esc(d.studentId)}" data-dk="${esc(d.deviceKey)}">${label}</button>`;
    const waiting = data.pending.length
      ? `<ul class="hwt-dev-list">${data.pending.map(d => row(d, btn(d, 'approve', 'Approve', 'primary') + btn(d, 'deny', 'Deny'))).join('')}</ul>`
      : `<span class="small muted">No devices are waiting.</span>`;
    const approved = data.approved.length
      ? `<details class="hwt-dev-approved"><summary class="small">Approved devices (${data.approved.length})</summary>
           <ul class="hwt-dev-list">${data.approved.map(d => row(d, btn(d, 'revoke', 'Remove'))).join('')}</ul></details>` : '';
    return `
      <strong>Joining with just the Class Code</strong>
      <label class="small">New devices
        <select data-hwd-mode>
          <option value="approval" ${open ? '' : 'selected'}>Ask me first</option>
          <option value="open" ${open ? 'selected' : ''}>Let them in (younger grades)</option>
        </select>
      </label>
      <span class="small muted">Students pick their name from the list. ${open ? 'Any device can join.' : 'A new device waits here until you approve it.'}</span>
      ${note ? `<span class="small hwt-dev-error" role="alert">${esc(note)}</span>` : ''}
      <div class="hwt-dev-wait"><span class="small"><b>Devices waiting</b></span>${waiting}</div>
      ${approved}`;
  }

  // Redraws the panel only when something changed, and keeps the "Approved devices" list open if it was.
  // A failed load never empties the panel: it keeps what is shown (or says so once), so the page-watching
  // observer below doesn't see an empty box and ask again over and over.
  async function fill(box, note = '') {
    const classId = box.dataset.hwtDevices;
    if (box.__hwdBusy) { box.__hwdAgain = note || true; return; }   // draw again once the load in flight ends
    box.__hwdBusy = true;
    let res;
    try { res = await call(classId, 'list'); } catch { res = null; } finally { box.__hwdBusy = false; }
    const again = box.__hwdAgain; box.__hwdAgain = null;
    if (again && box.isConnected) { box.__hwdSig = ''; return fill(box, again === true ? '' : again); }
    if (!box.isConnected) return;
    if (!res?.ok) {
      if (!box.hasChildNodes()) box.innerHTML = `<span class="small muted hwt-dev-error">Could not check for new devices. It will try again in a moment.</span>`;
      else if (note) box.querySelector('.hwt-dev-error')?.replaceWith(Object.assign(document.createElement('span'), { className: 'small hwt-dev-error', textContent: note }));
      return;
    }
    const sig = JSON.stringify([res, note]);
    if (box.__hwdSig === sig && box.hasChildNodes()) return;
    const wasOpen = box.querySelector('details')?.open;
    box.__hwdSig = sig;
    box.innerHTML = html(res, note);
    if (wasOpen) { const d = box.querySelector('details'); if (d) d.open = true; }
  }

  const all = () => document.querySelectorAll('[data-hwt-devices]');
  const refresh = () => all().forEach(b => fill(b));

  // The class card is redrawn from scratch by hw-teacher.js; fill any new empty placeholder.
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    setTimeout(() => { queued = false; all().forEach(b => { if (!b.hasChildNodes()) fill(b); }); }, 50);
  }).observe(document.documentElement, { childList: true, subtree: true });

  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-hwd-act]');
    const box = b?.closest('[data-hwt-devices]');
    if (!b || !box) return;
    b.disabled = true;
    const res = await call(box.dataset.hwtDevices, 'decide', { studentId: b.dataset.sid, deviceKey: b.dataset.dk, action: b.dataset.hwdAct });
    fill(box, res?.ok ? '' : (res?.error || 'Could not do that. Try again.'));
  });

  document.addEventListener('change', async e => {
    const sel = e.target.closest('[data-hwd-mode]');
    const box = sel?.closest('[data-hwt-devices]');
    if (!sel || !box) return;
    const res = await call(box.dataset.hwtDevices, 'mode', { joinMode: sel.value });
    fill(box, res?.ok ? '' : (res?.error || 'Could not save that. Try again.'));
  });

  // Teachers leave this open while students join, so check for new devices now and then.
  setInterval(() => { if (!document.hidden) refresh(); }, POLL_MS);
})();
