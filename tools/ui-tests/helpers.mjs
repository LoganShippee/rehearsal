// Shared pieces for the WebKit UI tests: page setup with error capture, and closing the
// first-run welcome/tour so it doesn't cover the toolbar.

// A fresh page in its own context (so localStorage starts empty) that records page errors
// and console errors, including missing files (a 404 shows up as a console error).
export async function newPage(browser, viewport = { width: 1280, height: 800 }) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`); });
  return { ctx, page, errors };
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
