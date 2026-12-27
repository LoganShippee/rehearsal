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

// With the only errors on page 2, the editor still opens on page 1, and Next flag goes to the first one.
async function assertOpensAtStart(page, scan) {
  const short = bar => { scan.xml = scan.xml.replace(new RegExp(`(<measure number="${bar}">(?:(?!</measure>)[\\s\\S])*?)<note>(?:(?!</note>)[\\s\\S])*?</note>`), '$1'); };
  short(12);
  short(14);
  await page.evaluate(xml => {
    const old = SCAN_CLIENT.getJob;
    SCAN_CLIENT.getJob = async () => ({ ...await old(), rawMusicxml: xml });
    document.body.innerHTML = '<div id="scan-test-host" style="position:fixed;inset:0"></div>';
    mountScanFix(document.getElementById('scan-test-host'), { jobId: 'made-up-2' }, () => { });
  }, scan.xml);
  await page.locator('#sf-osmd svg [data-sf-note]').first().waitFor({ state: 'attached', timeout: 20000 });
  await page.waitForTimeout(900);
  const now = () => page.evaluate(() => [document.body.innerText.match(/Page \d+ of/)[0], document.querySelector('.sf-m-bar.is-current')?.dataset.sfBar]);
  assert.deepEqual(await now(), ['Page 1 of', '0'], 'the editor should open at the start of the music');
  await page.locator('#sf-flag-next').click();
  await page.waitForTimeout(900);
  assert.deepEqual(await now(), ['Page 2 of', '11'], 'Next flag should go to the first flagged measure');
  await page.locator('#sf-flag-next').click();
  await page.waitForTimeout(600);
  assert.deepEqual(await now(), ['Page 2 of', '13'], 'then on to the next one');
}

// A repeat that starts on page 1 and ends on page 2: page 1 must not end with a repeat sign nobody wrote.
async function assertNoInventedRepeat(page, scan) {
  const xml = scan.xml
    .replaceAll('<measure number="3">', '<measure number="3"><barline location="left"><repeat direction="forward"/></barline>')
    .replace(/(<measure number="14">[\s\S]*?)<\/measure>/g, '$1<barline location="right"><repeat direction="backward"/></barline></measure>');
  await page.evaluate(xml => {
    const O = opensheetmusicdisplay.OpenSheetMusicDisplay.prototype, draw = O.render;
    O.render = function () { window.drawn = this; return draw.call(this); };
    const old = SCAN_CLIENT.getJob;
    SCAN_CLIENT.getJob = async () => ({ ...await old(), rawMusicxml: xml });
    document.body.innerHTML = '<div id="scan-test-host" style="position:fixed;inset:0"></div>';
    mountScanFix(document.getElementById('scan-test-host'), { jobId: 'made-up-3' }, () => { });
  }, xml);
  await page.locator('#sf-osmd svg [data-sf-note]').first().waitFor({ state: 'attached', timeout: 20000 });
  await page.waitForTimeout(900);
  // Barline types 4 and 5 are the renderer's start and end repeat signs.
  const signs = () => page.evaluate(() => drawn.GraphicSheet.MeasureList.flatMap((row, i) =>
    row[0].stave.modifiers.filter(m => m.type === 4 || m.type === 5).map(m => `${m.type === 4 ? 'start' : 'end'} ${i + 1}`)));
  assert.deepEqual(await signs(), ['start 3'], 'page 1 should only show the start repeat');
  await page.locator('#sf-pdf-next').click();
  await page.waitForTimeout(900);
  assert.deepEqual(await signs(), ['end 5'], 'page 2 should still show the real end repeat');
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

  // Edits never move the view. 400% is wider than the size the page is drawn at, which once made
  // every edit there redraw the page smaller and slide the music away.
  for (let i = 0; i < 3; i++) await page.locator('#sf-page-zin').click();
  await page.waitForTimeout(400);
  const where = () => page.evaluate(() => {
    const score = document.querySelector('#sf-score-scroll'), scan = document.querySelector('#sf-orig-view');
    const bars = [...document.querySelectorAll('.sf-m-bar')].map(b => Math.round(parseFloat(b.style.top)));
    return { score: [score.scrollLeft, score.scrollTop], scan: [scan.scrollLeft, scan.scrollTop],
      drawn: Math.round(document.querySelector('#sf-osmd svg').getBoundingClientRect().width), bars };
  });
  const press = async key => { await page.keyboard.press(key); await page.waitForTimeout(600); };
  await clickNote(5);
  await page.waitForTimeout(200);
  const before = await where();
  for (const key of ['ArrowUp', '4', 'Meta+z', 'r', 'Meta+z']) {
    await press(key);
    assert.deepEqual(await where(), before, `editing with ${key} should not move or resize the page`);
  }
  // Deleting a note whose neighbour is off screen must not chase that neighbour.
  await page.evaluate(() => {
    const score = document.querySelector('#sf-score-scroll'), v = score.getBoundingClientRect();
    const r = document.querySelector('#sf-osmd .sf-note-selected').getBoundingClientRect();
    score.scrollLeft += r.right - (v.left + score.clientWidth) + 3;
  });
  await page.waitForTimeout(200);
  const edge = await where();
  await press('Backspace');
  assert.deepEqual((await where()).score, edge.score, 'deleting at the edge should not scroll');
  assert.notDeepEqual(await page.evaluate(() => document.querySelector('#sf-undo').disabled), true);
  await press('Meta+z');
  await page.locator('#sf-page-zfit').click();

  await page.locator('#sf-view-menu summary').click();
  await page.locator('[data-sf-view="h"]').click();
  await page.waitForTimeout(700);
  assert.equal(await page.locator('.sf-root.is-paged').count(), 0, 'Line by line should not use page sizing');
  await clickNote(4);
  const staffAt = () => page.evaluate(() => {
    const e = document.querySelectorAll('#sf-osmd [data-sf-note]')[3].getBoundingClientRect();
    return [Math.round(e.x), Math.round(e.y)];
  });
  const [x, y] = await staffAt();
  await press('Shift+ArrowUp');
  await press('Shift+ArrowUp');
  const [x2, y2] = await staffAt();
  assert.ok(Math.abs(x2 - x) <= 2 && Math.abs(y2 - y) <= 2, `a high note should not push the staff around (${x},${y} to ${x2},${y2})`);
  await press('Shift+ArrowUp');   // too high to make room for, so the staff may move here
  for (let i = 0; i < 3; i++) await press('Meta+z');
  assert.deepEqual(await staffAt(), [x, y], 'undoing the high notes should put the staff back');
  await page.locator('#sf-view-menu summary').click();
  await page.locator('[data-sf-view="v"]').click();
  await assertMatching(page, scan.lines[0], 'back from Line by line');
  await page.locator('#sf-pdf-next').click();
  await assertMatching(page, scan.lines[1], 'page 2');

  await assertNoInventedRepeat(page, scan);
  await assertOpensAtStart(page, scan);
  assert.deepEqual(errors, [], `Unexpected browser errors in Flow 14: ${errors.join(' | ')}`);
  await ctx.close();
  console.log('  PASS Flow 14');
}
