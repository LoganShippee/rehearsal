// Setup → Resources (web/resources.js): the printable charts and sheets. Run from smoke.mjs.
import assert from 'node:assert/strict';
import { newPage, dismissModals } from './helpers.mjs';

export async function runFlow11Resources(browser, baseUrl) {
  console.log('Flow 11: Setup → Resources opens sheets and band charts, and cleans up after itself…');
  const { ctx, page, errors } = await newPage(browser);
  await page.goto(`${baseUrl}/index.html`, { waitUntil: 'networkidle' });
  await dismissModals(page);
  const setup = page.getByRole('button', { name: 'Setup', exact: true });
  if (await setup.count()) await setup.click();
  await page.locator('.e-top .tabs [data-action="tab"][data-tab="resources"]').click();

  // Band: one fingering chart card per Band Scales instrument, each with a drawing.
  await page.locator('[data-res-band="chart"]').first().waitFor({ timeout: 8000 });
  const fing = await page.locator('[data-res-band="chart"]').count();
  assert.ok(fing >= 15, `expected a fingering chart card for every band instrument, got ${fing}`);
  assert.equal(await page.locator('[data-res-band="chart"] .res-thumb svg').count(), fing, 'every fingering card should have a thumbnail');

  // Every group shows at least a few sheets with drawings.
  for (const ens of ['choir', 'orchestra', 'everyone']) {
    await page.locator(`[data-res-ens="${ens}"]`).click();
    const n = await page.locator('[data-res-sheet] .res-thumb svg').count();
    assert.ok(n >= 4, `${ens} should show sheets with thumbnails, got ${n}`);
  }

  // The sheets drawn in res-sheets.js show in their groups.
  for (const [ens, names] of [['choir', ['vocalRanges']], ['orchestra', ['violinFingers', 'violaFingers', 'celloFingers', 'bassFingers', 'fingerPatterns', 'bowingMarks']], ['everyone', ['practiceLog', 'staffPaper']]]) {
    await page.locator(`[data-res-ens="${ens}"]`).click();
    for (const n of names) assert.equal(await page.locator(`[data-res-sheet="${n}"] .res-thumb svg`).count(), 1, `${ens} should show ${n}`);
  }

  // A string chart prints like the others: its preview shows the drawing.
  await page.locator('[data-res-ens="orchestra"]').click();
  await page.locator('[data-res-sheet="violinFingers"]').click();
  await page.locator('.res-print-overlay .res-fig svg').waitFor();
  assert.match(await page.locator('.res-print-overlay h1').first().innerText(), /Violin fingering chart/);
  await page.keyboard.press('Escape');

  // A reference sheet: preview, four to a page, Escape closes it.
  await page.locator('[data-res-ens="everyone"]').click();
  await page.locator('[data-res-sheet]').first().click();
  await page.locator('.res-print-overlay .res-page').waitFor();
  await page.locator('.res-print-overlay [data-rp="per"]').selectOption('4');
  assert.equal(await page.locator('.res-print-overlay .res-cell').count(), 4, '4 copies on a page');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.res-print-overlay').count(), 0, 'Escape should close the sheet preview');

  // Search finds a band chart from any group.
  await page.locator('[data-res-search]').fill('trumpet');
  assert.equal(await page.locator('[data-res-band="chart"][data-inst="trumpet"]').count(), 1, 'search should find the trumpet chart');
  await page.locator('[data-res-search]').fill('');

  // A band chart opens Band Scales' print window; switching its tabs keeps it open, closing it removes the hidden helper.
  await page.locator('[data-res-ens="band"]').click();
  await page.locator('[data-res-band="chart"][data-inst="clarinet"]').click();
  await page.locator('.bs-print-overlay').waitFor({ timeout: 8000 });
  await page.locator('.bs-print-overlay [data-pm-tab="sheet"]').click();
  await page.waitForTimeout(200);
  assert.equal(await page.locator('#res-bs-host').count(), 1, 'switching print tabs should keep the print window');
  await page.locator('.bs-print-overlay button:has-text("Close")').first().click();
  await page.waitForTimeout(200);
  assert.equal(await page.locator('.bs-print-overlay, #res-bs-host').count(), 0, 'closing should remove the print window and its helper');

  assert.deepEqual(errors, [],`Unexpected browser errors in Flow 11: ${errors.join(' | ')}`);
  await ctx.close();
  console.log('  PASS Flow 11');
}
