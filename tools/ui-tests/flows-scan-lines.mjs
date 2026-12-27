// Scan & Fix, singers or instrument (web/scan-lines.js, scan-preflight.js): the setup question, the
// question about bars the scan was unsure of, one Undo, and the Bar menu. Uses the made-up scan.
import assert from 'node:assert/strict';
import { newPage, dismissModals } from './helpers.mjs';
import { makeScan } from './scan-fixture.mjs';

const open = async (browser, baseUrl) => {
  const made = await newPage(browser, { width: 1440, height: 860 });
  await made.page.goto(`${baseUrl}/index.html?demo=1`, { waitUntil: 'networkidle' });
  await dismissModals(made.page);
  await made.page.evaluate(async () => {
    await loadInOrder(SCAN_FIX_FILES);
    document.body.innerHTML = '<div id="scan-test-host" class="sf-host" style="position:fixed;inset:0"></div>';
  });
  return made;
};
const shot = (page, name) => process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : null;

export async function runFlow17ScanLines(browser, baseUrl) {
  console.log('Flow 17: Scan & Fix asks which line is the singers and which the instrument…');
  await setupQuestion(browser, baseUrl);
  await scanQuestions(browser, baseUrl);
  console.log('  PASS Flow 17');
}

async function setupQuestion(browser, baseUrl) {
  const { ctx, page, errors } = await open(browser, baseUrl);
  await page.evaluate(() => sfRenderPreflightScreen(document.getElementById('scan-test-host'),
    { file: { name: 'song.png' }, fileName: 'song.png', totalPages: 1, onChange: next => { window.picked = next.hints; } }));
  const lines = page.locator('#sf-hint-lines');
  const setup = page.locator('#sf-hint-setup');
  const pickup = page.locator('#sf-hint-pickup-q');
  const improve = page.locator('#sf-pf-improve');
  const hints = () => page.evaluate(() => window.picked);
  assert.equal(await setup.isVisible(), true, 'score type stays visible');
  assert.equal(await improve.evaluate(el => el.open), false, 'optional hints start collapsed');
  assert.equal(await page.locator('#sf-pf-improve-summary').innerText(), 'All automatic');
  await improve.locator('summary').click();
  assert.equal(await lines.inputValue(), 'auto', 'starts on Auto');
  await lines.selectOption('instrument');
  assert.equal((await hints()).otherLines, 'instrument');
  await page.waitForTimeout(400);
  await shot(page, 'lines-setup');
  await setup.selectOption('piano-solo');
  assert.equal(await lines.isVisible(), true, 'other lines stays visible');
  assert.equal(await lines.isDisabled(), true, 'other lines is unavailable for piano solo');
  assert.equal((await hints()).otherLines, 'auto', 'the old answer is dropped');
  await setup.selectOption('choir-piano');
  assert.equal(await lines.isEnabled(), true, 'other lines is available for choir');
  assert.equal(await pickup.isDisabled(), true);
  await page.locator('#sf-hint-pickup').selectOption('pickup');
  await pickup.selectOption('1.5');
  await page.locator('#sf-hint-key-sig').selectOption('changes');
  await page.locator('#sf-hint-time-sig').selectOption('6/8');
  const { pickupQ, keyMode, meterMode, timeSig } = await hints();
  assert.deepEqual({ pickupQ, keyMode, meterMode, timeSig },
    { pickupQ: 1.5, keyMode: 'changes', meterMode: 'single', timeSig: '6/8' });
  assert.match(await page.locator('#sf-pf-improve-summary').innerText(), /Key:.*Time: 6\/8.*Pickup:/, 'collapsed summary lists overrides');

  await page.evaluate(async pdf => {
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
    const pdfDoc = await pdfjsLib.getDocument({ data: new TextEncoder().encode(pdf), isEvalSupported: false }).promise;
    sfRenderPreflightScreen(document.getElementById('scan-test-host'), {
      file: { name: 'score.pdf' }, pdfDoc, totalPages: pdfDoc.numPages
    });
  }, makeScan().pdf);
  const preview = page.locator('.sf-pf-preview-pdf');
  const settings = page.locator('.sf-pf-settings');
  const view = page.locator('#sf-pf-preview-view');
  const fullyVisible = () => view.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight);
  await view.locator('canvas').waitFor();
  const original = await preview.boundingBox();
  const options = await settings.boundingBox();
  assert.ok(options.x >= original.x + original.width, 'page selection belongs in the right column');
  assert.ok(original.height >= options.height - 1, 'preview is at least as tall as the collapsed options');
  assert.equal(await fullyVisible(), true, 'the whole PDF page fits at default zoom');
  const beforeZoom = await view.locator('canvas').boundingBox();
  await page.getByRole('button', { name: 'Zoom in on PDF' }).click();
  await page.waitForFunction(height => document.querySelector('#sf-pf-preview-view canvas')?.getBoundingClientRect().height > height,
    beforeZoom.height);
  assert.equal(await fullyVisible(), false, 'zooming in allows the enlarged page to scroll');
  await page.getByRole('button', { name: 'Zoom out of PDF' }).click();
  await page.waitForFunction(() => {
    const el = document.getElementById('sf-pf-preview-view');
    return el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight;
  });
  assert.deepEqual(errors, []);
  await ctx.close();
}

async function scanQuestions(browser, baseUrl) {
  const scan = makeScan();
  scan.xml = scan.xml.replace(/Alto/g, 'Flute');
  const { ctx, page, errors } = await open(browser, baseUrl);
  await page.evaluate(async scan => {
    const q = (startBar, endBar) => ({ startBar, endBar, page: 1, lineIndex: 0, partIndex: 0, otherPartIndex: 1, guess: 'voice' });
    Object.assign(window.SCAN_CLIENT, {
      checkHealth: async () => ({ ok: true, available: true }),
      isMemberSignInRequired: () => false,
      matchLyrics: async (...args) => { window.lyricParts = args[4]; return { ok: false }; },
      originalUrl: () => '',
      getJob: async () => ({ ok: true, status: 'done', jobId: 'made-up', mimeType: 'application/pdf', scanMode: 'full', rawMusicxml: scan.xml, partialPages: scan.partialPages, lineQuestions: [q(1, 2), q(5, 6)] }),
      fetchOriginal: async () => new Response(new TextEncoder().encode(scan.pdf))
    });
    const exportXml = sfExportMusicXml;   // runs for every drawing, so this is always the score on screen
    window.sfExportMusicXml = model => { window.scanModel = model; return exportXml(model); };
    mountScanFix(document.getElementById('scan-test-host'), { jobId: 'made-up' }, () => { });
  }, scan);
  await page.locator('#sf-osmd svg [data-sf-note]').first().waitFor({ state: 'attached', timeout: 20000 });
  await page.waitForTimeout(900);

  const ask = page.locator('#sf-line-ask');
  // Where the bars on the top line came from: 0 is the top line itself, 1 the line below.
  const sources = () => page.evaluate(() => sfLineSourceParts(window.scanModel)[0].slice(0, 7).join(''));
  const view = () => page.evaluate(() => {
    const s = document.querySelector('#sf-score-scroll'), box = s.getBoundingClientRect();
    return { page: document.querySelector('#sf-page-label, .sf-page-label')?.textContent || '', top: s.scrollTop, left: s.scrollLeft, y: Math.round(box.y), h: Math.round(box.height), w: Math.round(box.width) };
  });
  const settle = () => page.waitForTimeout(700);

  const before = await view();
  assert.match(await ask.textContent(), /Bars 2–3: is the top line singers or the instrument\?/);
  const [askBox, scoreBox] = [await ask.boundingBox(), await page.locator('#sf-score-scroll').boundingBox()];
  assert.ok(askBox.y + askBox.height <= scoreBox.y + 1, 'the question sits above the music, not on it');
  for (const width of [1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 860 });
    await settle();
    const heads = await page.locator('.sf-pane-head').evaluateAll(els => els.map(el => Math.round(el.getBoundingClientRect().height)));
    assert.equal(heads[0], heads[1], `the two pages stay level at ${width}`);
    await shot(page, `lines-question-${width}`);
  }
  await shot(page, 'lines-question');

  await ask.getByRole('button', { name: 'Instrument' }).click();
  await settle();
  assert.equal(await sources(), '0110000', 'only bars 2 and 3 moved');
  assert.match(await ask.textContent(), /Bars 6–7/, 'one question at a time');
  await ask.getByRole('button', { name: 'Singers' }).click();
  await settle();
  assert.equal(await sources(), '0110000', 'agreeing with the scan moves nothing');
  assert.equal((await ask.textContent()).trim(), '', 'no more questions');
  assert.deepEqual(await view(), before, 'answering never moves, scrolls or resizes the score');

  await page.locator('#sf-undo').click();
  await settle();
  assert.match(await ask.textContent(), /Bars 6–7/, 'one Undo brings the last question back');
  await page.locator('#sf-undo').click();
  await settle();
  assert.equal(await sources(), '0000000', 'and one more puts the bars back');
  assert.match(await ask.textContent(), /Bars 2–3/);
  assert.deepEqual(await view(), before, 'Undo keeps the view too');

  // By hand, from Bars, More.
  await ask.getByRole('button', { name: 'Show me' }).click();
  await page.locator('#sf-tab-bars').click();
  await page.locator('[data-sf-pop="bar"]').click();
  await shot(page, 'lines-menu');
  await page.locator('.sf-bar-pop [data-sf-line-role="instrument"]').click();
  await settle();
  assert.equal(await sources(), '0100000', 'only the chosen bar moved');
  assert.match(await ask.textContent(), /Bars 6–7/, 'the scan does not ask about bars already set by hand');
  await page.locator('#sf-undo').click();
  await settle();
  assert.equal(await sources(), '0000000', 'one Undo puts it back');
  const sent = await page.evaluate(() => window.lyricParts);
  if (sent) assert.equal(sent.length, 2, 'lyric matching is told where each bar came from');
  assert.deepEqual(errors, [], `Unexpected browser errors in Flow 17: ${errors.join(' | ')}`);
  await ctx.close();
}
