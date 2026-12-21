// Scan & Fix review screen (web/scan-ui.js, scan-page-layout.js, scan-page-fit.js): the digital page
// matches the scanned page, both fit without scrolling, and they zoom and scroll together. The scan
// service is replaced with a made-up finished scan. Run from smoke.mjs.
import assert from 'node:assert/strict';
import { newPage, dismissModals } from './helpers.mjs';
import { makeScan } from './scan-fixture.mjs';

// What is on screen: measures per line, both page sizes, and whether either side scrolls.
const look = page => page.evaluate(() => {
  const el = s => document.querySelector(s);
  const size = s => { const r = el(s).getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; };
  const scrolls = e => e.scrollHeight > e.clientHeight || e.scrollWidth > e.clientWidth;
  const lines = [];
  let last = Infinity;
  for (const bar of document.querySelectorAll('.sf-m-bar[data-sf-bar]')) {
    const x = parseFloat(bar.style.left);
    if (x <= last) lines.push(0);
    lines[lines.length - 1]++;
    last = x;
  }
  return {
    lines: lines.join('+'), scan: size('#sf-orig-canvas'), score: size('#sf-score-stage'),
    scrolls: scrolls(el('#sf-orig-view')) || scrolls(el('#sf-score-scroll'))
  };
});

async function assertMatching(page, lines, when) {
  let seen;
  for (let tries = 0; tries < 20; tries++) {
    await page.waitForTimeout(250);
    seen = await look(page);
    if (seen.lines === lines && !seen.scrolls && String(seen.score) === String(seen.scan)) break;
  }
  assert.equal(seen.lines, lines, `${when}: measures per line should match the scan`);
  assert.deepEqual(seen.score, seen.scan, `${when}: both pages should be the same size`);
  assert.equal(seen.scrolls, false, `${when}: a fitted page should not scroll`);
}

export async function runFlow14ScanReview(browser, baseUrl) {
  console.log('Flow 14: Scan & Fix shows matching pages that fit, zoom and scroll together…');
  const { ctx, page, errors } = await newPage(browser, { width: 1440, height: 860 });
  await page.goto(`${baseUrl}/index.html?demo=1`, { waitUntil: 'networkidle' });
  await dismissModals(page);
  const scan = makeScan();
  await page.evaluate(async scan => {
    await loadInOrder(SCAN_FIX_FILES);
    Object.assign(window.SCAN_CLIENT, {
      checkHealth: async () => ({ ok: true, available: true }),
      isMemberSignInRequired: () => false,
      matchLyrics: async () => ({ ok: false }),
      originalUrl: () => '',
      getJob: async () => ({ ok: true, status: 'done', jobId: 'made-up', mimeType: 'application/pdf', scanMode: 'full', rawMusicxml: scan.xml, partialPages: scan.partialPages }),
      fetchOriginal: async () => new Response(new TextEncoder().encode(scan.pdf))
    });
    document.body.innerHTML = '<div id="scan-test-host" style="position:fixed;inset:0"></div>';
    mountScanFix(document.getElementById('scan-test-host'), { jobId: 'made-up' }, () => { });
  }, scan);
  await page.locator('#sf-osmd svg [data-sf-note]').first().waitFor({ state: 'attached', timeout: 20000 });

  await assertMatching(page, scan.lines[0], 'page 1');
  await page.evaluate(() => { window.firstDrawing = document.querySelector('#sf-osmd svg'); });
  await page.setViewportSize({ width: 1280, height: 720 });
  await assertMatching(page, scan.lines[0], 'smaller window');
  await page.locator('#sf-flag-pill').click();
  await assertMatching(page, scan.lines[0], 'flag panel open');
  assert.equal(await page.evaluate(() => window.firstDrawing === document.querySelector('#sf-osmd svg')), true,
    'resizing should not redraw the score, which would lose half-typed words');

  // A click lands on the right note, at normal size and zoomed in.
  const clickNote = async index => {
    const note = await page.evaluate(i => {
      const el = document.querySelectorAll('#sf-osmd [data-sf-note]')[i];
      const head = el.querySelector('.vf-notehead') || el;
      head.scrollIntoView({ block: 'center', inline: 'center' });
      const r = head.getBoundingClientRect();
      return { id: el.dataset.sfNote, x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }, index);
    await page.mouse.click(note.x, note.y);
    const picked = await page.evaluate(() => [...document.querySelectorAll('#sf-osmd [class*="selected"]')].map(e => e.closest('[data-sf-note]')?.dataset.sfNote));
    assert.ok(picked.includes(note.id), `clicking note ${index} should select it, got ${picked}`);
  };
  await clickNote(2);
  for (let i = 0; i < 3; i++) await page.locator('#sf-page-zin').click();
  await page.waitForTimeout(400);
  assert.equal(await page.locator('#sf-page-zoom').innerText(), '200%');
  const tops = await page.evaluate(async () => {
    const scan = document.querySelector('#sf-orig-view'), score = document.querySelector('#sf-score-scroll');
    const settle = () => new Promise(r => setTimeout(r, 150));
    score.scrollTop = 200;
    await settle();
    const followed = scan.scrollTop;
    scan.scrollTop = 0;
    await settle();
    return [followed, score.scrollTop];
  });
  assert.deepEqual(tops, [200, 0], 'each side should follow the other');
  await clickNote(5);
  await page.locator('#sf-page-zfit').click();

  await page.locator('[data-sf-view="h"]').click();
  await page.waitForTimeout(700);
  assert.equal(await page.locator('.sf-root.is-paged').count(), 0, 'Line by line should not use page sizing');
  await page.locator('[data-sf-view="v"]').click();
  await assertMatching(page, scan.lines[0], 'back from Line by line');
  await page.locator('#sf-pdf-next').click();
  await assertMatching(page, scan.lines[1], 'page 2');

  assert.deepEqual(errors, [], `Unexpected browser errors in Flow 14: ${errors.join(' | ')}`);
  await ctx.close();
  console.log('  PASS Flow 14');
}
