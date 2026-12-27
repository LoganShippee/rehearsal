// Scan & Fix: the question about something the scan changed by itself (web/scan-repair-asks.js). The made-up
// scan has a flat in one voice's key signature for two bars, which the app takes for a misread and removes.
import assert from 'node:assert/strict';
import { newPage, dismissModals } from './helpers.mjs';
import { makeScan } from './scan-fixture.mjs';

async function openScan(browser, baseUrl, hints) {
  const made = await newPage(browser, { width: 1440, height: 860 });
  const { page } = made, scan = makeScan();
  const key = fifths => `<attributes><key><fifths>${fifths}</fifths></key></attributes>`;
  scan.xml = scan.xml.replace(/<measure number="3">/, `$&${key(-1)}`).replace(/<measure number="5">(<print[^>]*>)?/, `$&${key(0)}`);
  await page.goto(`${baseUrl}/index.html?demo=1`, { waitUntil: 'networkidle' });
  await dismissModals(page);
  await page.evaluate(async ({ scan, hints }) => {
    await loadInOrder(SCAN_FIX_FILES);
    const job = { ok: true, status: 'done', jobId: 'made-up-repairs', mimeType: 'application/pdf', scanMode: 'full', rawMusicxml: scan.xml, hints, partialPages: scan.partialPages };
    Object.assign(window.SCAN_CLIENT, {
      checkHealth: async () => ({ ok: true, available: true }),
      isMemberSignInRequired: () => false,
      matchLyrics: async () => ({ ok: false }),
      originalUrl: () => '',
      getJob: async () => job,
      fetchOriginal: async () => new Response(new TextEncoder().encode(scan.pdf))
    });
    document.body.innerHTML = '<div id="scan-test-host" style="position:fixed;inset:0"></div>';
    mountScanFix(document.getElementById('scan-test-host'), { jobId: job.jobId }, () => { });
  }, { scan, hints });
  await page.locator('#sf-osmd svg [data-sf-note]').first().waitFor({ state: 'attached', timeout: 20000 });
  await page.waitForTimeout(900);
  return { ...made, ask: page.locator('#sf-line-ask'), flags: () => page.locator('#sf-flag-pill').innerText() };
}

export async function runFlow21ScanRepairs(browser, baseUrl) {
  console.log('Flow 21: Scan & Fix asks about a key signature it changed by itself…');
  const { ctx, page, errors, ask, flags } = await openScan(browser, baseUrl, null);
  assert.match(await ask.innerText(), /Bars 3–4: we changed the key to no sharps or flats\. OK\?/);
  const cut = () => ask.locator('.sf-line-ask-text').evaluate(el => el.scrollWidth > el.clientWidth + 1);
  assert.equal(await cut(), false, 'the whole question should be readable');
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/repair-ask.png` });
  const before = await flags();
  assert.equal(before, 'Review (1 question)');
  await page.locator('#sf-flag-pill').click();
  await page.getByRole('button', { name: 'Go to question' }).click();
  assert.equal(await ask.locator('button:focus').count(), 1, 'the review panel returns focus to the question');
  await page.locator('[data-sf-repair-show]').click();
  await page.waitForTimeout(500);
  assert.equal(await flags(), before, 'looking should not flag anything');
  await page.locator('[data-sf-repair-answer="no"]').click();
  await page.waitForTimeout(500);
  assert.equal(await flags(), 'Review (1 flag)', '"Flag it" should add a flag');
  assert.equal(await page.locator('[data-sf-repair-answer]').count(), 0, 'the question should go once answered');
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/repair-flagged.png` });
  assert.deepEqual(errors, [], `Unexpected browser errors: ${errors.join(' | ')}`);
  await ctx.close();

  const right = await openScan(browser, baseUrl, null);
  await right.page.locator('[data-sf-repair-answer="yes"]').click();
  await right.page.waitForTimeout(500);
  assert.equal(await right.flags(), 'Review', '"Yes" should clear the question without adding a flag');
  assert.equal(await right.page.locator('#sf-flag-next').isDisabled(), true);
  assert.equal(await right.page.locator('[data-sf-repair-answer]').count(), 0, 'and the question should go');
  await right.ctx.close();

  const told = await openScan(browser, baseUrl, { keyMode: 'single', keyFifths: 0 });
  assert.equal(await told.page.locator('[data-sf-repair-answer]').count(), 0, 'nothing to ask when the teacher gave the key before scanning');
  await told.ctx.close();
  console.log('  PASS Flow 21');
}
