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
      if (kind === 'list') return d.list();
      if (kind === 'decide') return d.decide(payload);
      return d.setMode(payload.joinMode);
    }
    const base = `/api/classes/${encodeURIComponent(classId)}`;
    if (kind === 'list') return api().liveFetch(`${base}/devices`);
    if (kind === 'decide') return api().liveFetch(`${base}/devices`, { method: 'POST', json: payload });
    return api().liveFetch(`${base}/join-mode`, { method: 'PUT', json: payload });
  }

  function html(data) {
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
      <div class="hwt-dev-wait"><span class="small"><b>Devices waiting</b></span>${waiting}</div>
      ${approved}`;
  }

  async function fill(box) {
    const classId = box.dataset.hwtDevices;
    const res = await call(classId, 'list');
    if (!box.isConnected) return;
    if (!res?.ok) { box.innerHTML = ''; return; }
    box.innerHTML = html(res);
  }

  const all = () => document.querySelectorAll('[data-hwt-devices]');
  const refresh = () => all().forEach(fill);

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
    if (!res?.ok) window.alert(res?.error || 'Could not do that. Try again.');
    fill(box);
  });

  document.addEventListener('change', async e => {
    const sel = e.target.closest('[data-hwd-mode]');
    const box = sel?.closest('[data-hwt-devices]');
    if (!sel || !box) return;
    const res = await call(box.dataset.hwtDevices, 'mode', { joinMode: sel.value });
    if (!res?.ok) window.alert(res?.error || 'Could not save that. Try again.');
    fill(box);
  });

  // Teachers leave this open while students join, so check for new devices now and then.
  setInterval(() => { if (!document.hidden) refresh(); }, POLL_MS);
})();
