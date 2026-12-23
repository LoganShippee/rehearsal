// Shared pieces for the WebKit UI tests: page setup with error capture, and closing the
// first-run welcome/tour so it doesn't cover the toolbar.

// A fresh page in its own context (so localStorage starts empty) that records page errors
// and console errors, including missing files (a 404 shows up as a console error).
// The scan tests fake SCAN_CLIENT; Scan & Fix uses that fake in place of the browser's own music
// reader too, unless the test asks for realReader.
export async function newPage(browser, viewport = { width: 1280, height: 800 }, { realReader = false } = {}) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  if (!realReader) await page.addInitScript(() => Object.defineProperty(window, 'SCAN_LOCAL_CLIENT', { get: () => window.SCAN_CLIENT, set() { } }));
  const errors = [];
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`); });
  return { ctx, page, errors };
}

// Manage → Homework, signed in to Local Preview (?demo=1), whose made-up server shows the code on screen.
// Returns the #hw-teacher-root locator. Call after the page is open and dismissModals has run.
export async function openTeacherHomework(page) {
  const manage = page.getByRole('button', { name: 'Manage', exact: true });
  if (await manage.count()) await manage.click();
  await page.locator('.e-top .tabs [data-action="tab"][data-tab="homework"]').click();
  const root = page.locator('#hw-teacher-root');
  await root.waitFor();
  const email = root.locator('[data-hwt-input="auth-email"]');
  if (await email.count()) {
    await email.fill('teacher@example.edu');
    await root.locator('[data-hwt="auth-send-code"]').click();
    await root.locator('[data-hwt="auth-use-devcode"]').click({ timeout: 5000 });
  }
  await root.locator('[data-hwt="subtab"]').first().waitFor({ timeout: 5000 });
  return root;
}

// On first run the welcome opens; after that (e.g. a reload) the guided tour starts instead.
// Both appear a moment after boot, so wait for whichever comes first.
export async function dismissModals(page) {
  const wnBtn = page.locator('#wn-modal [data-wn="explore"], #wn-modal [data-wn="close"]').first();
  const tourClose = page.locator('[data-action="tour-skip"]').first();
  await wnBtn.or(tourClose).first().waitFor({ timeout: 2500 }).catch(() => { });
  if (await wnBtn.count()) {
    await wnBtn.click();
    await page.waitForTimeout(150);
  }
  if (await tourClose.count()) {
    await tourClose.click();
    await page.waitForTimeout(150);
  }
}
