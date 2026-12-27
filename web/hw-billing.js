'use strict';
/* Paying for Rehearsal: the price, the buttons on the Plan & Usage card, and coming back from Stripe's own pages.
   Card details are only ever typed on Stripe's site. */
(function () {
  const PRICE = { monthly: '$9/month', annual: '$79/year' };   // also in tools/hw-worker/src/billing.js, its DEPLOY.md and site/
  const PLAN_LINE = `Online Homework and Scan & Fix: ${PRICE.monthly} with 10 scans a month, or ${PRICE.annual} with unlimited scans.`;
  // By the plan name the server sends with the scan count (tools/hw-worker/src/scan-usage.js).
  const PLAN_NAMES = { none: 'No paid plan', monthly: 'Monthly plan', yearly: 'Yearly plan', school: 'School license', beta: 'Beta access' };
  const api = () => window.HW_TEACHER_API;

  function actionsHTML({ teacher, plan, scan, ready, offline, demo }) {
    if (demo) return '<p class="desc">This is a preview with sample classes, so there is nothing to pay here.</p>';
    const off = offline ? 'disabled' : '';
    const paying = plan.status === 'active' || plan.status === 'past_due';
    const manage = teacher.hasSubscription || paying
      ? `<button type="button" class="btn ${paying ? 'primary' : ''}" data-hwt="billing-portal" ${off}>Manage billing</button>` : '';
    if (paying || plan.status === 'po_active') {
      const toYearly = scan?.plan === 'monthly' ? `<p class="desc">Want unlimited scans? Switch to yearly (${PRICE.annual}) in Manage billing.</p>` : '';
      return manage ? `${toYearly}<div class="row">${manage}</div>` : '';
    }
    // No price until card payment opens: teachers are told by email first.
    if (!ready) return '<p class="desc">Card payment is opening soon. We’ll email you the price before anything changes.</p>';
    return `<p class="desc">${PLAN_LINE.replace('&', '&amp;')} Sales tax is added where it applies, and it renews until you cancel. <a style="color:var(--e-accent)" href="https://rehearsalmusic.com/terms" target="_blank" rel="noopener">Terms and refunds</a></p>
      <div class="row">
        <button type="button" class="btn primary" data-hwt="checkout-annual" ${off}>Subscribe · ${PRICE.annual}</button>
        <button type="button" class="btn" data-hwt="checkout-monthly" ${off}>Subscribe · ${PRICE.monthly}</button>
        ${manage}
      </div>`;
  }

  const trialLine = ready => 'Try it for 30 days, no card needed.' + (ready ? ` Then ${PRICE.monthly} or ${PRICE.annual}.` : '');

  // kind: 'monthly', 'annual' or 'portal'. onBack runs once, when the teacher looks at Rehearsal again.
  async function open(kind, onBack) {
    // The tab has to open during the click itself or browsers block it; the address is filled in when it arrives.
    const tab = IS_NATIVE ? null : window.open('', '_blank');
    const res = await (kind === 'portal' ? api().billingPortal() : api().billingCheckout(kind));
    if (!res?.ok || !res.url) {
      tab?.close();
      toast(res?.error || 'Could not open the payment page. Please try again.', 5000);
      if (res?.code === 'ALREADY_SUBSCRIBED') onBack?.();
      return;
    }
    if (tab) { tab.opener = null; tab.location.replace(res.url); }
    else if (!(IS_NATIVE && native('openExternal', { url: res.url }))) location.href = res.url;
    window.addEventListener('focus', async () => {
      await api().billingRefresh();
      onBack?.();
    }, { once: true });
  }

  // Stripe sends the teacher back to ?billing=success or ?billing=canceled.
  async function welcomeBack() {
    const url = new URL(location.href), result = url.searchParams.get('billing');
    if (!result) return;
    url.searchParams.delete('billing');
    history.replaceState(null, '', url);
    if (result !== 'success') { toast('Nothing was charged. You can subscribe any time.', 5000); return; }
    const res = api().getToken() ? await api().billingRefresh() : null;
    toast(res?.plan?.status === 'active' ? 'Your plan is on. Thank you!'
      : 'Thank you! Your plan will show as active in Rehearsal in a minute.', 6000);
    if (res?.plan?.status === 'active') window.HW_TEACHER?.openHomeworkTab('account');
  }

  window.HW_BILLING = { PRICE, PLAN_LINE, PLAN_NAMES, trialLine, actionsHTML, open };
  window.addEventListener('load', welcomeBack);
})();
