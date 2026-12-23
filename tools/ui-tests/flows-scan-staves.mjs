// Scan & Fix: the question about staves the teacher didn't count (web/scan-line-check.js), and Delete twice
// to take a note out and close up the gap it leaves. The scan service is a made-up finished scan.
import assert from 'node:assert/strict';
import { newPage, dismissModals } from './helpers.mjs';
import { makeScan } from './scan-fixture.mjs';

async function openScan(page, scan) {
  await page.evaluate(async scan => {
    await loadInOrder(SCAN_FIX_FILES);
    const job = {
      ok: true, status: 'done', jobId: 'made-up-staves', mimeType: 'application/pdf', scanMode: 'full', rawMusicxml: scan.xml,
      hints: { setup: 'choir-piano', voiceCount: 1 },
      partialPages: scan.partialPages.map(p => ({ ...p, parts: ['Voice', 'Voice', 'Voice', 'Voice', 'Voice', 'Voice', 'Piano'] }))
    };
    window.asked = [];
    Object.assign(window.SCAN_CLIENT, {
      checkHealth: async () => ({ ok: true, available: true }),
      isMemberSignInRequired: () => false,
      matchLyrics: async () => ({ ok: false }),
      originalUrl: () => '',
      getJob: async () => job,
      relines: async (id, hints) => { window.asked.push(hints); return { ...job, hints, partialPages: scan.partialPages, lineCheck: null }; },
      fetchOriginal: async () => new Response(new TextEncoder().encode(scan.pdf))
    });
    document.body.innerHTML = '<div id="scan-test-host" style="position:fixed;inset:0"></div>';
    mountScanFix(document.getElementById('scan-test-host'), { jobId: job.jobId }, () => { });
  }, scan);
  await page.locator('#sf-osmd svg [data-sf-note]').first().waitFor({ state: 'attached', timeout: 20000 });
  await page.waitForTimeout(900);
}

export async function runFlow20ScanStaves(browser, baseUrl) {
  console.log('Flow 20: Scan & Fix asks about staves that were not counted, and Delete twice closes the gap…');
  const { ctx, page, errors } = await newPage(browser, { width: 1440, height: 860 });
  const dialogs = [];
  page.on('dialog', d => { dialogs.push(d.message()); d.accept().catch(() => { }); });
  await page.goto(`${baseUrl}/index.html?demo=1`, { waitUntil: 'networkidle' });
  await dismissModals(page);
  await openScan(page, makeScan());

  const ask = page.locator('#sf-line-ask');
  assert.match(await ask.innerText(), /page 1 has 6/, 'the editor should say how many staves the page has');
  await page.locator('[data-sf-extra="percussion"]').click();
  await page.waitForTimeout(1500);
  assert.equal((await page.evaluate(() => window.asked))[0]?.otherLines, 'percussion', 'the answer should reach the scanner');
  assert.equal(await page.locator('[data-sf-extra]').count(), 0, 'the question should go once every staff is back');

  const notes = () => page.evaluate(() => document.querySelectorAll('#sf-osmd [data-sf-note]').length);
  const press = async key => { await page.keyboard.press(key); await page.waitForTimeout(700); };
  const before = await notes();
  const spot = await page.evaluate(() => {
    const el = document.querySelectorAll('#sf-osmd [data-sf-note]')[1];
    const r = (el.querySelector('.vf-notehead') || el).getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await page.mouse.click(spot.x, spot.y);
  await page.waitForTimeout(300);
  await press('Backspace');
  assert.equal(await page.locator('.sf-gap-marker.selected').count(), 1, 'the gap a delete leaves should be selected');
  await press('Backspace');
  assert.equal(await page.locator('.sf-gap-marker').count(), 0, 'a second Delete should remove the gap');
  assert.equal(await notes(), before - 1, 'only the deleted note should be gone');
  assert.deepEqual(dialogs, [], 'the second Delete should not stop to ask');
  await press('Meta+z');
  await press('Meta+z');
  assert.equal(await notes(), before, 'undo should bring the note back');

  // Whole staves: add one below the first, name it, then take it away again.
  const names = () => page.evaluate(() => [...document.querySelectorAll('[data-sf-staff-name]')].map(i => i.value));
  const openStaves = async () => { await page.locator('#sf-staves-btn').click(); return names(); };
  assert.equal((await openStaves()).length, 2, 'the panel should list both staves');
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/staves-panel.png` });
  await page.locator('[data-sf-staff-clef]').selectOption('bass');
  await page.locator('[data-sf-staff-act="add-below"]').click();
  await page.waitForTimeout(900);
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/staves-added.png` });
  assert.equal((await openStaves()).length, 3, 'a staff should be added');
  await page.locator('[data-sf-staff-name="1"]').fill('Tenor <1>');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(700);
  await page.keyboard.press('Escape');
  assert.equal((await openStaves())[1], 'Tenor <1>', 'the new name should stick');
  await page.locator('[data-sf-staff-act="delete"][data-i="1"]').click();
  await page.waitForTimeout(700);
  assert.equal((await openStaves()).length, 2, 'the staff should be gone');
  assert.equal(await notes(), before, 'the other staves keep their notes');
  assert.deepEqual(errors, [], `Unexpected browser errors: ${errors.join(' | ')}`);
  await ctx.close();
  console.log('  PASS Flow 20');
}
