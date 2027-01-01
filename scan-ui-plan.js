'use strict';

// Scan & Fix screens for the teacher's plan: scans left on the first screen, the stop screen, and counting a finished scan.
// The rules live in scan-plan.js; loaded before web/scan-ui.js via SCAN_FIX_FILES.

(function () {
  // On the first screen: the counter (filled in by showUsage) and what scanning is good at.
  const usageHTML = () => `<div class="sf-usage" id="sf-usage" hidden></div>
            <div class="sf-honest">
              <dl>
                <div><dt>Usually good</dt><dd>Notes, rhythms and most words, on clear printed music</dd></div>
                <div><dt>Needs your help</dt><dd>Words it can’t read clearly are left blank for you to fill in</dd></div>
                <div><dt>Sometimes missed</dt><dd>Markings, such as dynamics and tempo words</dd></div>
              </dl>
              <p>Check every scan before you use it. Bars that look wrong are flagged, but not every mistake is caught.</p>
            </div>`;

  function sfCreateScanPlan(ctx) {
    const { host, state, winState, onChange } = ctx;
    const openPlanCard = () => window.HW_TEACHER?.openHomeworkTab('account');   // shows the sign-in form to someone signed out

    // How many scans are left and on which plan, on the first screen.
    async function showUsage() {
      const usage = window.SCAN_PLAN.counter(await window.SCAN_PLAN.check());
      const box = host.querySelector('#sf-usage');
      if (!box) return;
      box.hidden = !usage;
      if (!usage) return;
      box.innerHTML = `<span><strong>${esc(usage.left)}</strong> · ${esc(usage.plan)}</span>${usage.label ? `<button type="button" class="sf-btn" id="sf-usage-go">${esc(usage.label)}</button>` : ''}`;
      box.querySelector('#sf-usage-go')?.addEventListener('click', openPlanCard);
    }

    // Counts a scan once it has been read, also when Rehearsal was closed or reloaded before it finished.
    function countScan(jobId) {
      const { id, hash } = winState.countJob || {};
      if (!id || id !== jobId) return;
      winState.countJob = null;
      if (typeof onChange === 'function') onChange();
      window.SCAN_PLAN.used(hash);
    }

    // A new scan can't start: out of included scans, signed out, or no internet to check.
    function showPlanStop(file, scan) {
      const { title, text, label, retry } = window.SCAN_PLAN.stopScreen(scan);
      state.screen = 'plan';
      host.innerHTML = `<div class="sf-root">
        <div class="sf-center">
          <div class="sf-card">
            <div class="sf-card-head">
              <div>
                <h2>${esc(title)}</h2>
                <p class="sf-sub">${esc(text)}</p>
              </div>
            </div>
            <div class="sf-or-row" style="border-top:none;padding-top:4px">
              <button type="button" class="sf-btn primary" id="sf-plan-go">${esc(label)}</button>
              <button type="button" class="sf-btn" id="sf-plan-back">Back</button>
            </div>
          </div>
        </div>
      </div>`;
      const back = () => {
        ctx.cleanupMedia();
        state.file = null;
        state.title = '';
        state.screen = 'upload';
        ctx.renderUpload();
      };
      host.querySelector('#sf-plan-back').addEventListener('click', back);
      host.querySelector('#sf-plan-go').addEventListener('click', () => {
        if (retry) { ctx.openPreflight(file); return; }
        back();
        openPlanCard();
      });
    }

    return { usageHTML, showUsage, countScan, showPlanStop };
  }

  window.sfCreateScanPlan = sfCreateScanPlan;
})();
