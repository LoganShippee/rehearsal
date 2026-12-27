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
  // The whole question must be readable in a narrow window too, with the two pages still level.
  for (const width of [820, 1300, 1440]) {
    await page.setViewportSize({ width, height: 860 });
    await page.waitForTimeout(700);
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/ask-${width}.png` });
    const fit = await page.evaluate(() => {
      const t = document.querySelector('.sf-line-ask-text'), heads = [...document.querySelectorAll('.sf-pane-head')];
      return { cut: t.scrollWidth - t.clientWidth, heights: new Set(heads.map(h => h.offsetHeight)).size };
    });
    assert.deepEqual(fit, { cut: 0, heights: 1 }, `the question should fit at ${width}`);
  }
  await page.locator('[data-sf-extra="percussion"]').click();
  await page.waitForTimeout(1500);
  assert.equal((await page.evaluate(() => window.asked))[0]?.otherLines, 'percussion', 'the answer should reach the scanner');
  assert.equal(await page.locator('[data-sf-extra]').count(), 0, 'the question should go once every staff is back');

  const notes = () => page.evaluate(() => document.querySelectorAll('#sf-osmd [data-sf-note]').length);
  const press = async key => { await page.keyboard.press(key); await page.waitForTimeout(700); };
  const before = await notes();
  const spotOfNote = () => page.evaluate(() => {
    const el = document.querySelectorAll('#sf-osmd [data-sf-note]')[1];
    const r = (el.querySelector('.vf-notehead') || el).getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  const spot = await spotOfNote();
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

  // The same two deletes with the Delete button: it must not move away from the second click.
  const spot2 = await spotOfNote();
  await page.mouse.click(spot2.x, spot2.y);
  await page.waitForTimeout(300);
  const del = await page.locator('[data-sf-ed="del"]').boundingBox();
  for (let i = 0; i < 2; i++) { await page.mouse.click(del.x + del.width / 2, del.y + del.height / 2); await page.waitForTimeout(700); }
  assert.equal(await notes(), before - 1);
  assert.equal(await page.locator('.sf-gap-marker').count(), 0, 'clicking Delete twice should close the gap too');
  await press('Meta+z');
  await press('Meta+z');

  // Every tab opens its own tools, by mouse and by arrow key, without moving the music or shutting the flag panel.
  const top = () => page.evaluate(() => Math.round(document.querySelector('#sf-score-scroll').getBoundingClientRect().top));
  const openTabs = () => page.evaluate(() => [...document.querySelectorAll('.sf-tab.on')].map(t => t.textContent).join());
  await page.locator('#sf-flag-pill').click();
  const tops = [];
  for (const id of ['bars', 'staves', 'time', 'words', 'voices', 'notes']) {
    await page.locator(`#sf-tab-${id}`).click();
    tops.push(await top());
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/tab-${id}.png` });
  }
  assert.equal(new Set(tops).size, 1, `the music should stay put between tabs: ${tops}`);
  assert.ok(await page.locator('#sf-flag-panel').isVisible(), 'the flag panel should stay open while tabs change');
  await page.locator('#sf-flag-pill').click();
  await page.locator('#sf-tab-notes').focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await openTabs(), 'Bars');
  await page.keyboard.press('End');
  assert.equal(await openTabs(), 'Voices');
  await page.locator('#sf-tab-bars').click();
  await page.locator('[data-sf-pop="bar"]').click();
  assert.equal(await page.locator('.sf-bar-pop').count(), 1);
  await page.locator('#sf-tab-time').click();
  assert.equal(await page.locator('.sf-bar-pop').count(), 0, 'changing tabs should shut an open panel');

  // Whole staves, from the tab and its All staves panel: add one below the first, name it, take it away again.
  await page.locator('#sf-tab-staves').click();
  const panel = page.locator('.sf-staves-pop');
  const names = () => page.evaluate(() => [...document.querySelectorAll('.sf-staves-pop [data-sf-staff-name]')].map(i => i.value));
  const openStaves = async () => { if (!await panel.count()) await page.locator('[data-sf-pop="staves"]').click(); return names(); };
  const tools = page.locator('#sf-tab-tools');
  await tools.locator('[data-sf-staff-clef]').selectOption('bass');
  await tools.locator('[data-sf-staff-act="add-below"]').click();
  await page.waitForTimeout(900);
  assert.equal((await openStaves()).length, 3, 'a staff should be added');
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/staves-panel.png` });
  await page.keyboard.press('Escape');
  await tools.locator('[data-sf-staff-name="1"]').fill('Tenor <1>');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(700);
  assert.equal(await tools.locator('[data-sf-staff-name="1"]').inputValue(), 'Tenor <1>', 'the new name should stick');
  assert.equal((await openStaves())[1], 'Tenor <1>');
  await panel.locator('[data-sf-staff-act="delete"][data-i="1"]').click();
  await page.locator('.sf-del-staff-pop').waitFor({ state: 'visible', timeout: 5000 });
  assert.match(await page.locator('.sf-del-staff-pop').innerText(), /Tenor <1>/, 'delete confirmation names the staff');
  await page.locator('[data-sf-confirm-del-staff="1"]').click();
  await page.waitForTimeout(700);
  assert.equal((await openStaves()).length, 2, 'the staff should be gone');
  assert.equal(await notes(), before, 'the other staves keep their notes');

  // While a name is typed the toolbar must hold still: a redraw would send the next letters to the music.
  // Lyric matching that ends in the background is what redraws it.
  await page.keyboard.press('Escape');
  await page.evaluate(() => { SCAN_CLIENT.matchLyrics = () => new Promise(done => { window.endLyrics = () => done({ ok: false }); }); });
  await page.locator('#sf-tab-words').click();
  for (let i = 0; i < 2; i++) await page.locator('[data-sf-ed="toggle-auto-suggest"]').click();
  await page.locator('#sf-tab-staves').click();
  await tools.locator('[data-sf-staff-clef]').selectOption('bass');
  const box = tools.locator('[data-sf-staff-name]');
  await box.click();
  await box.fill('Ten');
  await page.evaluate(() => window.endLyrics());
  await page.waitForTimeout(500);
  await page.keyboard.type('or');
  assert.equal(await box.inputValue(), 'Tenor');
  // One click on another button saves the name and does its own job, with the clef still chosen.
  const mouse = async sel => {
    const r = await tools.locator(sel).boundingBox();
    await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
    await page.waitForTimeout(900);
  };
  await mouse('[data-sf-staff-act="add-below"]');
  assert.equal(await tools.locator('[data-sf-staff-clef]').inputValue(), 'bass', 'the clef choice should last');
  assert.equal((await openStaves()).length, 3, 'the first click after naming should add the staff');
  assert.ok((await names()).includes('Tenor'), 'and save the name');
  await page.keyboard.press('Escape');
  // Deleting the staff being named must not pass its name to the next one.
  await box.click();
  await box.fill('Gone');
  await mouse('[data-sf-staff-act="delete"]');
  await page.locator('.sf-del-staff-pop').waitFor({ state: 'visible', timeout: 5000 });
  assert.match(await page.locator('.sf-del-staff-pop').innerText(), /Gone/, 'delete confirmation names the renamed staff');
  await page.locator('[data-sf-confirm-del-staff]').click();
  await page.waitForTimeout(700);
  const left = await openStaves();
  assert.equal(left.length, 2);
  assert.ok(!left.includes('Gone'), `no other staff should take the name: ${left}`);

  // Narrow window (820 px): Notes row stays on one row, and one-pane Original / Digital switch retains bar and zoom.
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 820, height: 860 });
  await page.locator('#sf-tab-notes').click();
  await page.waitForTimeout(400);
  const notesRows = await page.evaluate(() => {
    const btns = [...document.querySelectorAll('#sf-tab-tools button')].filter(b => b.offsetParent !== null);
    return new Set(btns.map(b => Math.round(b.getBoundingClientRect().top / 10))).size;
  });
  assert.equal(notesRows, 1, 'Notes controls stay on one row at 820px');
  await page.locator('#sf-page-zin').click();
  await page.waitForTimeout(300);
  const zoomBefore = await page.locator('#sf-page-zoom').innerText();
  await page.locator('[data-sf-pane="score"]').click();
  await page.waitForTimeout(250);
  await page.locator('[data-sf-pane="orig"]').click();
  await page.waitForTimeout(250);
  assert.equal(await page.locator('#sf-page-zoom').innerText(), zoomBefore, 'one-pane switch retains zoom');
  await page.locator('[data-sf-pane="split"]').click();
  await page.setViewportSize({ width: 1440, height: 860 });
  await page.locator('#sf-tab-staves').click();
  await page.keyboard.press('Escape');
  await box.click();
  await box.fill('Lead');
  await page.locator('#sf-tab-bars').click();
  assert.equal(await openTabs(), 'Bars', 'a tab should open on the first click after naming');
  await page.locator('#sf-tab-staves').click();
  assert.ok((await openStaves()).includes('Lead'));
  assert.deepEqual(errors, [], `Unexpected browser errors: ${errors.join(' | ')}`);
  await ctx.close();
  console.log('  PASS Flow 20');
}
