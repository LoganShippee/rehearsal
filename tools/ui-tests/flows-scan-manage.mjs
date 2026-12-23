// Scan & Fix lives in Manage → Resources only, never on the classroom screen. Run from smoke.mjs.
import assert from 'node:assert/strict';
import { newPage, dismissModals } from './helpers.mjs';
import { makeScan } from './scan-fixture.mjs';

async function openResources(page) {
  const manage = page.getByRole('button', { name: 'Manage', exact: true });
  if (await manage.count()) await manage.click();
  await page.locator('.e-top .tabs [data-action="tab"][data-tab="resources"]').click();
  await page.locator('[data-res-ens="band"]').waitFor();
}

export async function runFlow22ScanInManage(browser, baseUrl) {
  console.log('Flow 22: Scan & Fix opens in Manage → Resources only, and keeps unsaved work while other tabs show…');

  // Turned off: no tab.
  const off = await newPage(browser);
  await off.page.goto(`${baseUrl}/index.html`, { waitUntil: 'networkidle' });
  await dismissModals(off.page);
  if (!await off.page.evaluate(() => SHOW_SCAN_FIX)) {
    await openResources(off.page);
    assert.equal(await off.page.locator('[data-res-ens="scan"]').count(), 0, 'the tab should be hidden while Scan & Fix is off');
  }
  await off.ctx.close();

  const { ctx, page, errors } = await newPage(browser, { width: 1440, height: 860 }, { realReader: true });
  // No scan service runs during the tests; without an answer the browser logs an error.
  // (The offline cache would make the request itself, past this stand-in, so it stays off here.)
  await page.addInitScript(() => { if (window.ServiceWorkerContainer) ServiceWorkerContainer.prototype.register = () => new Promise(() => { }); });
  await page.route(/:8788\//, r => r.fulfill({ json: { ok: false }, headers: { 'access-control-allow-origin': '*' } }));
  await page.goto(`${baseUrl}/index.html?scanTest=1`, { waitUntil: 'networkidle' });
  await dismissModals(page);

  // A Scan & Fix window saved by an older version doesn't come back, and + Open doesn't offer it.
  await page.evaluate(() => addWindow({ kind: 'scan', scan: {} }));
  assert.equal(await page.locator('#p-wins .win').count(), 0, 'an old Scan & Fix window should not show on the classroom screen');
  await page.locator('[data-dock-id="window"]').click();
  assert.doesNotMatch(await page.locator('#present').innerText(), /scan & fix/i, '+ Open should not offer Scan & Fix');
  await page.keyboard.press('Escape');

  await openResources(page);
  await page.locator('[data-res-ens="scan"]').click();
  await page.locator('#sf-drop').waitFor({ timeout: 10000 });

  // A saved score opens there; an unsaved change is still there after looking at another tab and the classroom screen.
  const ids = await page.evaluate(async xml => {
    const add = name => storeFile(new File([xml.replace('Made-Up Tune', name)], `${name}.musicxml`, { type: 'application/xml' }));
    return [await add('First tune'), await add('Second tune')];
  }, makeScan().xml);
  await page.evaluate(id => RESOURCES.openScan({ sourceFileId: id, title: 'First tune' }), ids[0]);
  const note = page.locator('#sf-osmd svg [data-sf-note]').first();
  await note.waitFor({ state: 'attached', timeout: 20000 });
  await page.waitForTimeout(600);
  await note.click({ force: true });
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(400);
  const undo = page.locator('#sf-undo');
  assert.equal(await undo.isDisabled(), false, 'the change should be undoable');
  await page.locator('[data-res-ens="choir"]').click();
  assert.equal(await page.locator('#sf-osmd').count(), 0);
  await page.locator('.e-top [data-action="present"]').first().click();
  await page.locator('#p-dock').waitFor();
  await openResources(page);
  await page.locator('[data-res-ens="scan"]').click();
  assert.equal(await undo.isDisabled(), false, 'unsaved work should still be there');

  // Opening another score asks first; Cancel keeps the work, Close without saving moves on.
  const openSecond = () => page.evaluate(id => RESOURCES.openScan({ sourceFileId: id, title: 'Second tune' }), ids[1]);
  await openSecond();
  await page.locator('[data-sf-close="cancel"]').click();
  assert.equal(await undo.isDisabled(), false, 'Cancel should keep the work');
  await openSecond();
  await page.locator('[data-sf-close="discard"]').click();
  await page.waitForFunction(() => S.resScan?.title === 'Second tune' && document.querySelector('#sf-osmd svg [data-sf-note]') && document.querySelector('#sf-undo')?.disabled, null, { timeout: 20000 });

  assert.deepEqual(errors, [], `Unexpected browser errors in Flow 22: ${errors.join(' | ')}`);
  await ctx.close();
  console.log('  PASS Flow 22');
}
