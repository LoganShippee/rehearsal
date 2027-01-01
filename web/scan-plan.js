'use strict';
/* Scan & Fix: may this teacher start a new scan? The homework server keeps the count (tools/hw-worker/src/scan-usage.js);
   the scan itself runs on this computer. Only new scans are ever held back: opening, fixing and exporting always work. */
(function () {
  const KEY = 'rehearsal-scan-plan';   // {unlimited, counted, plan, included, monthLeft, at, unsent}; hw-teacher-api.js deletes it at sign-out
  const TRUST_MS = 7 * 24 * 60 * 60 * 1000;   // a plan checked this recently still counts without internet
  const WAIT_MS = 6000;
  const api = () => window.HW_TEACHER_API;

  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
  const store = change => {
    if (api()?.isEphemeral()) return;   // a shared computer keeps nothing
    try { localStorage.setItem(KEY, JSON.stringify({ ...load(), ...change })); } catch { }
  };
  const timed = promise => Promise.race([promise, new Promise(r => setTimeout(() => r({ ok: false, status: 0 }), WAIT_MS))]);
  let last = null;   // the answer the scan now running was allowed on

  // Scans finished without internet are counted at the next chance.
  async function sendUnsent() {
    for (const hash of load().unsent || []) {
      const res = await timed(api().scanUsed(hash));
      if (!res.ok && ![400, 404].includes(res.status)) return;
      store({ unsent: (load().unsent || []).filter(h => h !== hash) });
    }
  }

  // {allowed, unlimited, counted, left, included, plan: 'none' | 'monthly' | 'yearly' | 'school' | 'beta'} or {allowed: false, reason: 'signin' | 'offline' | 'used'}
  async function check(hash = '') {
    last = await ask(hash);
    return last;
  }
  // Signing in is only asked for once billing is on.
  async function askSignedOut() {
    const caps = await timed(api().getCapabilities());
    return caps.billingEnabled ? { allowed: false, reason: 'signin' } : { allowed: true, unlimited: true };
  }
  async function ask(hash) {
    if (!api() || api().isDemoMode()) return { allowed: true, unlimited: true };
    if (!api().getToken()) return askSignedOut();
    await sendUnsent();
    const res = await timed(api().scanAccess(hash));
    if (res.ok) {
      store({ unlimited: res.scan.unlimited, counted: res.scan.counted, plan: res.scan.plan, included: res.scan.included, monthLeft: res.scan.plan === 'monthly' ? res.scan.left : 0, at: Date.now() });
      return res.scan.allowed ? res.scan : { ...res.scan, reason: 'used' };
    }
    if (res.status === 404) return { allowed: true, unlimited: true };   // a server from before scans were counted
    if (res.status === 401) return askSignedOut();   // the sign-in ran out
    // No answer. Someone never checked before gets the benefit of the doubt, and the scan is counted later.
    const { unlimited, counted, plan, included, monthLeft, at, unsent = [] } = load();
    if (at === undefined || (unlimited && !counted && !plan)) return { allowed: true, counted: true };   // nor someone last seen before billing was on
    const paid = unlimited || monthLeft > unsent.length;
    return paid && Date.now() - at < TRUST_MS ? { allowed: true, unlimited, counted, plan, included, left: monthLeft - unsent.length } : { allowed: false, reason: 'offline' };
  }

  // A file was read. Reading the same one again doesn't count twice (the server checks).
  async function used(hash) {
    if (!hash || !api()?.getToken() || api().isDemoMode() || (last && (!last.counted || last.known))) return;
    store({ unsent: [...new Set([...(load().unsent || []), hash])] });
    if (api().isEphemeral()) await timed(api().scanUsed(hash));
    else await sendUnsent();
  }

  const KEPT = 'Scores you’ve scanned still open, edit and export.';
  const INCLUDED = 2;   // INCLUDED_SCANS in tools/hw-worker/src/scan-usage.js

  // The counter on the first screen: {left, plan, label}. Null when there is nothing to count (billing is off) or to say.
  function counter(scan) {
    if (scan.reason === 'signin') return { left: 'Sign in to scan', plan: `${INCLUDED} scans a month included`, label: 'Sign in' };
    const plan = window.HW_BILLING.PLAN_NAMES[scan.plan];
    if (!plan) return null;
    if (scan.unlimited) return { left: 'Unlimited scans', plan };
    if (scan.left === undefined) return null;
    return { left: `${scan.left} of ${scan.included} scans left this month`, plan, label: scan.plan === 'monthly' ? 'Get unlimited scans' : 'See plans' };
  }

  // What to show instead of starting a scan.
  function stopScreen(scan) {
    if (scan.reason === 'signin') return { title: 'Sign in to scan', text: `Your account includes ${INCLUDED} scans a month.`, label: 'Sign in' };
    if (scan.reason === 'offline') return { title: 'Connect to the internet to scan', text: `Rehearsal checks your plan before a new scan. ${KEPT}`, label: 'Try again', retry: true };
    return {
      title: `You’ve used your ${scan.included} scans this month`,
      text: scan.plan === 'monthly' ? `You get ${scan.included} more when your plan renews, or unlimited scans on the yearly plan. ${KEPT}`
        : `You get ${scan.included} more on the 1st. For more now, one plan covers ${window.HW_BILLING.PLAN_LINE} ${KEPT}`,
      label: 'See the plan'
    };
  }

  window.SCAN_PLAN = { check, used, counter, stopScreen };
})();
