// Manage → Resources (web/resources.js): the printable charts and sheets. Run from smoke.mjs.
import assert from 'node:assert/strict';
import { newPage, dismissModals } from './helpers.mjs';

export async function runFlow11Resources(browser, baseUrl) {
  console.log('Flow 11: Manage → Resources opens sheets and band charts, and cleans up after itself…');
  const { ctx, page, errors } = await newPage(browser);
  await page.goto(`${baseUrl}/index.html`, { waitUntil: 'networkidle' });
  await dismissModals(page);
  const manage = page.getByRole('button', { name: 'Manage', exact: true });
  if (await manage.count()) await manage.click();
  await page.locator('.e-top .tabs [data-action="tab"][data-tab="resources"]').click();

  // Band: one fingering chart card per Band Scales instrument, each with a drawing.
  await page.locator('[data-res-band="chart"]').first().waitFor({ timeout: 8000 });
  const fing = await page.locator('[data-res-band="chart"]').count();
  assert.ok(fing >= 15, `expected a fingering chart card for every band instrument, got ${fing}`);
  assert.equal(await page.locator('[data-res-band="chart"] .res-thumb svg').count(), fing, 'every fingering card should have a thumbnail');

  // Every group shows printables and charts, each with a drawing (a chart's drawing becomes its PNG once made).
  for (const ens of ['band', 'choir', 'orchestra', 'everyone']) {
    await page.locator(`[data-res-ens="${ens}"]`).click();
    assert.equal(await page.locator('.res-kind-head h3').allInnerTexts().then(t => t.join('|')), 'Printables|Charts', `${ens} should show Printables then Charts`);
    const p = await page.locator('[data-res-sheet] .res-thumb svg').count(), c = await page.locator('[data-res-chart] .res-thumb :is(svg, img)').count();
    assert.ok(p >= 2, `${ens} should show printables with thumbnails, got ${p}`);
    assert.ok(c >= 4, `${ens} should show charts with thumbnails, got ${c}`);
  }

  // The sheets drawn in res-sheets.js show in their groups, as printables or charts.
  for (const [ens, kind, names] of [['choir', 'chart', ['vocalRanges']], ['orchestra', 'sheet', ['violinFingers', 'violaFingers', 'celloFingers', 'bassFingers']],
    ['orchestra', 'chart', ['fingerPatterns', 'bowingMarks']], ['everyone', 'sheet', ['practiceLog', 'staffPaper']]]) {
    await page.locator(`[data-res-ens="${ens}"]`).click();
    for (const n of names) assert.equal(await page.locator(`[data-res-${kind}="${n}"] .res-thumb`).count(), 1, `${ens} should show ${n} as a ${kind}`);
  }

  // Charts turn into draggable PNG pictures; one opens with Copy / Save PNG / Print, and Save PNG downloads it.
  await page.locator('[data-res-ens="everyone"]').click();
  await page.locator('[data-res-chart="circleOfFifths"] .res-thumb img[draggable="true"]').waitFor({ timeout: 10000 });
  await page.locator('[data-res-chart="circleOfFifths"]').click();
  await page.locator('.res-print-overlay .res-big img').waitFor();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('.res-print-overlay [data-rp="save"]').click()]);
  assert.equal(dl.suggestedFilename(), 'Circle of fifths.png');
  await page.locator('.res-print-overlay [data-rp="print"]').click();
  await page.locator('.res-print-overlay .res-page .wsp-mark').waitFor();
  assert.match(await page.locator('.res-print-overlay .wsp-mark').innerText(), /rehearsalmusic\.com/, 'printed pages carry the mark');
  await page.keyboard.press('Escape');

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

  // Search finds a band chart and a picture chart from any group.
  await page.locator('[data-res-search]').fill('trumpet');
  assert.equal(await page.locator('[data-res-band="chart"][data-inst="trumpet"]').count(), 1, 'search should find the trumpet chart');
  await page.locator('[data-res-search]').fill('voice');
  assert.equal(await page.locator('[data-res-chart="vocalRanges"]').count(), 1, 'search should find the voice ranges chart');
  await page.locator('[data-res-search]').fill('');

  // Worksheets: the starter worksheets load on first open, grouped; one opens on paper with an answer key,
  // "New questions" draws a different set, and Escape closes it.
  await page.locator('[data-res-ens="worksheets"]').click();
  await page.locator('[data-res-ws]').first().waitFor({ timeout: 10000 });
  assert.ok(await page.locator('[data-res-ws]').count() >= 20, 'the Worksheets tab should list the starter worksheets');
  assert.ok(await page.locator('.res-list h4').count() >= 5, 'worksheets should be in groups');
  // Each card gets a picture of its first page, one at a time; a lesson that fits on the page keeps its pictures.
  await page.locator('[data-res-ws] .res-ws-page').nth(3).waitFor({ timeout: 20000 });
  await page.locator('[data-res-ws="major-scales"] .res-ws-page').waitFor({ timeout: 30000 });
  assert.equal(await page.locator('[data-res-ws="major-scales"] .res-ws-page .ws-diagram').count(), 1, 'a lesson that fits stays whole on page 1');
  await page.locator('[data-res-ws]').first().click();
  await page.locator('.res-print-overlay .wsp-page.wsp-key').first().waitFor({ timeout: 8000 });
  assert.equal(await page.locator('.res-print-overlay .wsp-mark').count(), 1, 'a starter worksheet carries the mark once');
  assert.equal(await page.locator('.res-print-overlay .wsp-key .wsp-mark').count(), 0, 'the answer key goes without the mark');
  assert.equal(await page.locator('.res-print-overlay .wsp-page:not(.wsp-key)').count(), 2, 'a starter is two pages before its key');
  assert.equal(await page.locator('.res-print-overlay .wsp-page:not(.wsp-key)').last().locator('.wsp-mark').count(), 1, 'the mark goes under the last question');
  assert.equal(await page.locator('.res-print-overlay .wsp-head .wsp-brand').count(), 1, 'page 1 carries the logo top right');
  const keyText = () => page.locator('.res-print-overlay .wsp-page.wsp-key').first().innerText();
  const before = await keyText();
  let changed = false;
  for (let i = 0; i < 4 && !changed; i++) {
    await page.locator('.res-print-overlay [data-rp="fresh"]').click();
    await page.waitForTimeout(150);
    changed = (await keyText()) !== before;
  }
  assert.ok(changed, 'New questions should change the answer key');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.res-print-overlay').count(), 0, 'Escape should close the worksheet preview');

  // "Change this worksheet" opens that starter in the worksheet builder; not signed in, it saves on this computer.
  const firstTitle = (await page.locator('[data-res-ws] .res-name').first().innerText()).trim();
  await page.locator('[data-res-ws]').first().click();
  await page.locator('.res-print-overlay [data-rp="edit"]').click();
  assert.equal(await page.locator('.res-print-overlay').count(), 0, 'the preview should close for the builder');
  await page.locator('#hwt-ws-modal .wb-title').waitFor({ timeout: 15000 });
  assert.equal(await page.locator('#hwt-ws-modal .wb-title').inputValue(), firstTitle, 'the builder should open with that starter');
  assert.match(await page.locator('#hwt-ws-modal .hwt-ws-for').innerText(), /Saved on this computer/, 'not signed in, the builder saves locally');
  assert.equal(await page.locator('#hwt-ws-modal [data-a="assign"]').innerText(), 'Assign settings…', 'with no class there is no Assign');
  await page.locator('#hwt-ws-modal .hwt-ws-close').click();
  await page.waitForTimeout(300);
  if (await page.locator('#hwt-ws-modal .wb-ask').count()) await page.locator('#hwt-ws-modal [data-ask="drop"]').click();
  await page.locator('#hwt-ws-modal').waitFor({ state: 'detached', timeout: 5000 });
  // "Create a worksheet" opens the same builder (empty, so its "Add to your worksheet" picker is open); Escape closes it.
  await page.locator('[data-res-ws-new]').click();
  await page.locator('#hwt-ws-modal .wb-title').waitFor({ timeout: 15000 });
  for (let i = 0; i < 3 && await page.locator('#hwt-ws-modal').count(); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(300); }
  assert.equal(await page.locator('#hwt-ws-modal').count(), 0, 'Escape should close the builder');
  await page.locator('[data-res-search]').fill('triads');
  assert.ok(await page.locator('[data-res-ws]').count() >= 1, 'search should find a worksheet');
  await page.locator('[data-res-search]').fill('');

  // A band chart opens Band Scales' print window; switching its tabs keeps it open, closing it removes the hidden helper.
  await page.locator('[data-res-ens="band"]').click();
  await page.locator('[data-res-band="chart"][data-inst="clarinet"]').click();
  await page.locator('.bs-print-overlay').waitFor({ timeout: 8000 });
  await page.locator('.bs-print-overlay [data-pm-tab="sheet"]').click();
  await page.waitForTimeout(200);
  assert.equal(await page.locator('#res-bs-host').count(), 1, 'switching print tabs should keep the print window');
  assert.equal(await page.locator('.bs-print-overlay .wsp-mark').count(), 1, 'a band print carries the mark once');
  await page.locator('.bs-print-overlay button:has-text("Close")').first().click();
  await page.waitForTimeout(200);
  assert.equal(await page.locator('.bs-print-overlay, #res-bs-host').count(), 0, 'closing should remove the print window and its helper');

  // Files opens a large Quick View before any file action is chosen.
  await page.locator('[data-res-ens="files"]').click();
  const fileId = await page.evaluate(async () => {
    S.classes = [{ id: 'quick-view-class', name: 'Quick View class', resources: [], theme: {}, automations: [] }];
    const id = await storeFile(new File(
      ['<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30" fill="#3b6cf6"/></svg>'],
      'Quick View check.svg', { type: 'image/svg+xml' }));
    FILES_MANAGER.render(document.querySelector('#res-files-host'));
    return id;
  });
  const previewButton = page.locator(`[data-fm-preview="${fileId}"]`);
  await previewButton.waitFor();
  await previewButton.click();
  const quickView = page.locator('.fm-preview-modal[role="dialog"]');
  await quickView.waitFor();
  const viewSize = await quickView.evaluate(el => ({ width: el.getBoundingClientRect().width, height: el.getBoundingClientRect().height }));
  assert.ok(viewSize.width >= 1000 && viewSize.height >= 650, `Quick View should use most of the screen, got ${viewSize.width}×${viewSize.height}`);
  const image = page.locator('.fm-preview-browser .fb-img');
  await image.waitFor();
  await page.waitForFunction(() => document.querySelector('.fm-preview-browser .fb-img')?.naturalWidth > 0);
  assert.equal(await page.locator('.fm-preview-browser .fb-vbar [data-fb="pin-out"], .fm-preview-browser .fb-vbar [data-fb="unpin"], .fm-preview-browser .fb-vbar [data-fb="popout"], .fm-preview-browser .fb-vbar [data-fb="del"]').count(), 0, 'Quick View should not show context-free file actions');
  const addClass = page.locator('.fm-preview-add-to-class select');
  assert.equal(await addClass.count(), 1, 'Quick View should offer Add to class');
  page.once('dialog', async dialog => { assert.match(dialog.message(), /new tab.*another tab/i); await dialog.dismiss(); });
  await addClass.selectOption('quick-view-class');
  assert.equal(await page.evaluate(() => S.classes[0].resources.length), 0, 'cancelling confirmation should not add a class tab');
  page.once('dialog', async dialog => { assert.match(dialog.message(), /Quick View check\.svg.*Quick View class/); await dialog.accept(); });
  await addClass.selectOption('quick-view-class');
  assert.equal(await page.evaluate(() => S.classes[0].resources.length), 1, 'confirming should add one class tab');
  let duplicatePrompted = false;
  const dismissUnexpectedPrompt = async dialog => { duplicatePrompted = true; await dialog.dismiss(); };
  page.on('dialog', dismissUnexpectedPrompt);
  await addClass.selectOption('quick-view-class');
  page.off('dialog', dismissUnexpectedPrompt);
  assert.equal(duplicatePrompted, false, 'an already-added file should not prompt to create another tab');
  assert.equal(await page.evaluate(() => S.classes[0].resources.length), 1, 'an already-added file should not create a duplicate class tab');
  await page.keyboard.press('Escape');
  await quickView.waitFor({ state: 'detached' });

  // The buttons themselves: add, rename, folders, Trash with Undo, and a restore after a reload.
  const names = () => page.locator('.fm-row .fm-open').allInnerTexts();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.fm-head [data-fm-add]').click()]);
  await chooser.setFiles({ name: 'Warm-up plan.txt', mimeType: 'text/plain', buffer: Buffer.from('sing') });
  await page.locator('.fm-row', { hasText: 'Warm-up plan.txt' }).waitFor();
  const choose = async (row, action) => {
    await page.locator('.fm-row', { hasText: row }).locator('summary').click();
    await page.locator('.fm-row', { hasText: row }).locator(action).click();
  };
  page.once('dialog', d => d.accept('Warm-up A'));
  await choose('Warm-up plan.txt', '[data-fm-rename]');
  await page.locator('.fm-row', { hasText: 'Warm-up A.txt' }).waitFor();
  page.once('dialog', d => d.accept('Spring'));
  await page.locator('[data-fm-folder-new]').click();
  assert.equal(await page.locator('.fm-row').count(), 0, 'a new folder opens empty');
  await page.locator('[data-fm-folder]').selectOption('*');
  page.once('dialog', d => d.accept());
  await choose('Quick View check.svg', '[data-fm-trash]');
  assert.deepEqual(await names(), ['Warm-up A.txt'], 'Trash takes the file off the list');
  assert.equal(await page.evaluate(() => S.classes[0].resources.length), 0, 'Trash hides the class tab');
  await page.locator('.toast button:has-text("Undo")').click();
  await page.locator('.fm-row', { hasText: 'Quick View check.svg' }).waitFor({ timeout: 3000 });
  assert.equal(await page.evaluate(() => S.classes[0].resources.length), 1, 'Undo brings the class tab back');
  page.once('dialog', d => d.accept());
  await choose('Quick View check.svg', '[data-fm-trash]');
  await page.waitForTimeout(1200);   // let it save
  await page.reload({ waitUntil: 'load' });
  await dismissModals(page);
  await page.evaluate(() => { go('edit'); A['res-files'](); });
  await page.locator('.fm-tools [data-fm-view="trash"]').click();
  await choose('Quick View check.svg', '[data-fm-restore]');
  await page.locator('[data-fm-view="files"]').click();
  await page.locator(`[data-fm-preview="${fileId}"]`).click();
  await page.locator('.fm-preview-modal').waitFor();
  // Playwright's private WebKit can't keep files over a reload (the app says so), so the picture is only checked where it can.
  const kept = await page.evaluate(id => idbDo('readonly', st => st.get(id)).then(b => !!b, () => false), fileId);
  if (kept) await page.waitForFunction(() => document.querySelector('.fm-preview-browser .fb-img')?.naturalWidth > 0);
  else console.log('    (this browser keeps no files over a reload: picture not checked)');
  await page.keyboard.press('Escape');

  assert.deepEqual(errors, [],`Unexpected browser errors in Flow 11: ${errors.join(' | ')}`);
  await ctx.close();
  console.log('  PASS Flow 11');
}
