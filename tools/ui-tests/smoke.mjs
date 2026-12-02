import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { webkit } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');
const WEB_DIR = path.resolve(ROOT_DIR, 'web');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
  '.musicxml': 'application/xml',
  '.mxl': 'application/octet-stream',
};

function startServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      try {
        const cleanPath = decodeURIComponent((req.url || '/').split('?')[0]);
        if (cleanPath === '/version.json') {
          const ver = (await fs.readFile(path.join(ROOT_DIR, 'release/VERSION'), 'utf8')).trim();
          const nat = Number((await fs.readFile(path.join(ROOT_DIR, 'release/NATIVE'), 'utf8')).trim());
          const win = Number((await fs.readFile(path.join(ROOT_DIR, 'release/NATIVE_WIN'), 'utf8')).trim());
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ version: ver, native: nat, nativeWin: win }));
          return;
        }
        let rel = cleanPath === '/' ? 'index.html' : cleanPath.replace(/^\/+/, '');
        let filePath = path.resolve(WEB_DIR, rel);
        if (!filePath.startsWith(WEB_DIR)) { res.writeHead(403); res.end(); return; }
        const st = await fs.stat(filePath).catch(() => null);
        if (!st || st.isDirectory()) { res.writeHead(404); res.end('Not found'); return; }
        const data = await fs.readFile(filePath);
        res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
        res.end(data);
      } catch (e) {
        res.writeHead(500);
        res.end(String(e));
      }
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function dismissModals(page) {
  await page.waitForTimeout(700);
  const wnBtn = page.locator('#wn-modal [data-wn="explore"], #wn-modal [data-wn="close"]').first();
  if (await wnBtn.count()) {
    await wnBtn.click();
    await page.waitForTimeout(150);
  }
  const tourClose = page.locator('[data-action="tour-end"], .tour-skip').first();
  if (await tourClose.count()) {
    await tourClose.click();
    await page.waitForTimeout(150);
  }
}

async function selectTextMatch(page, boxSelector, needle) {
  const ok = await page.evaluate(({ boxSelector, needle }) => {
    const box = document.querySelector(boxSelector);
    if (!box) return false;
    const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const idx = node.data.indexOf(needle);
      if (idx >= 0) {
        const range = document.createRange();
        range.setStart(node, idx);
        range.setEnd(node, idx + needle.length);
        const sel = getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        document.dispatchEvent(new Event('selectionchange'));
        return true;
      }
    }
    return false;
  }, { boxSelector, needle });
  assert.equal(ok, true, `Could not find "${needle}" inside ${boxSelector}`);
}

async function inspectLines(page, boxSelector, needles) {
  return page.evaluate(({ boxSelector, needles }) => {
    const box = document.querySelector(boxSelector);
    if (!box) return { error: `missing ${boxSelector}` };
    const boxRect = box.getBoundingClientRect();
    const out = {
      boxWidth: boxRect.width,
      boxHeight: boxRect.height,
      innerText: box.innerText,
      lines: {},
    };
    for (const needle of needles) {
      const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
      let node, found = null;
      while ((node = walker.nextNode())) {
        const idx = node.data.indexOf(needle);
        if (idx >= 0) {
          const r = document.createRange();
          r.setStart(node, idx);
          r.setEnd(node, idx + needle.length);
          const rects = [...r.getClientRects()];
          const weight = getComputedStyle(node.parentElement).fontWeight;
          found = {
            weight: Number(weight) || weight,
            rectCount: rects.length,
            rects: rects.map(rc => ({
              w: rc.width,
              h: rc.height,
              inBox: rc.top >= boxRect.top - 4 && rc.bottom <= boxRect.bottom + 4 && rc.left >= boxRect.left - 4 && rc.right <= boxRect.right + 4,
            })),
          };
          break;
        }
      }
      out.lines[needle] = found;
    }
    return out;
  }, { boxSelector, needles });
}

function assertLinesVisibleAndStyled(info, expectedWeights, label) {
  assert.ok(!info.error, `${label}: ${info.error}`);
  assert.ok(info.boxWidth > 20 && info.boxHeight > 15, `${label}: box collapsed (${info.boxWidth}x${info.boxHeight})`);
  for (const [needle, wantWeight] of Object.entries(expectedWeights)) {
    const line = info.lines[needle];
    assert.ok(line, `${label}: missing text "${needle}"`);
    assert.ok(line.rectCount > 0 && line.rects.some(r => r.w > 5 && r.h > 5 && r.inBox),
      `${label}: text "${needle}" not visibly rendered inside box: ${JSON.stringify(line)}`);
    const gotWeight = line.weight === 'bold' ? 700 : line.weight === 'normal' ? 400 : Number(line.weight);
    assert.equal(gotWeight, wantWeight, `${label}: "${needle}" expected fontWeight ${wantWeight}, got ${line.weight}`);
  }
}

async function runFlow1CleanBoot(browser, baseUrl) {
  console.log('Flow 1: Clean boot & zero errors…');
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`); });

  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await dismissModals(page);

  for (const sel of ['#present', '#stage-content', '#p-side']) {
    const box = await page.locator(sel).boundingBox();
    assert.ok(box && box.width > 50 && box.height > 50, `Expected ${sel} visible with non-zero size, got ${JSON.stringify(box)}`);
  }
  assert.deepEqual(errors, [], `Unexpected browser errors on boot: ${errors.join(' | ')}`);
  await ctx.close();
  console.log('  PASS Flow 1');
}

async function runFlow2TextEditor(browser, baseUrl) {
  console.log('Flow 2: Text editor styles & visibility across window switch + reload…');
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`); });

  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await dismissModals(page);

  const stageSel = '#stage-content [data-board]';
  const stageBox = page.locator(stageSel);
  await stageBox.click();
  await page.evaluate(sel => {
    const el = document.querySelector(sel);
    el.focus();
    const r = document.createRange();
    r.selectNodeContents(el);
    const s = getSelection();
    s.removeAllRanges();
    s.addRange(r);
    document.execCommand('delete');
  }, stageSel);
  await page.keyboard.type('Welcome to Band!');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Warm up on Bb scale');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Measure 16 rehearsal');

  await selectTextMatch(page, stageSel, 'Warm up on Bb scale');
  await page.locator('#stage-content .board-bar [data-action="board-cmd"][data-cmd="bold"]').click();

  // Open a floating Text window
  await page.locator('[data-dock-id="window"]').click();
  await page.locator('[data-action="wm-note"]').click();
  const noteSel = '.win[data-win] .board [data-board]';
  const noteBox = page.locator(noteSel).first();
  await noteBox.click();
  await page.keyboard.type('Chorale warm-up');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Hold fermata');

  await selectTextMatch(page, noteSel, 'Hold fermata');
  await page.locator('.win[data-win] .board-bar [data-action="board-cmd"][data-cmd="bold"]').first().click();

  // Move focus back to stage Text tab across tick(), then back to floating Text window across tick()
  await stageBox.click();
  await page.waitForTimeout(450);
  await noteBox.click();
  await page.waitForTimeout(450);

  const stageBeforeReload = await inspectLines(page, stageSel, ['Welcome to Band!', 'Warm up on Bb scale', 'Measure 16 rehearsal']);
  assertLinesVisibleAndStyled(stageBeforeReload, {
    'Welcome to Band!': 700,
    'Warm up on Bb scale': 400,
    'Measure 16 rehearsal': 700,
  }, 'stage before reload');

  const noteBeforeReload = await inspectLines(page, noteSel, ['Chorale warm-up', 'Hold fermata']);
  assertLinesVisibleAndStyled(noteBeforeReload, {
    'Chorale warm-up': 700,
    'Hold fermata': 400,
  }, 'note window before reload');

  // Wait for debounced save(), reload, and re-verify
  await page.waitForTimeout(550);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector(stageSel);
  await page.waitForSelector(noteSel);
  await page.waitForTimeout(350);

  const stageAfterReload = await inspectLines(page, stageSel, ['Welcome to Band!', 'Warm up on Bb scale', 'Measure 16 rehearsal']);
  assertLinesVisibleAndStyled(stageAfterReload, {
    'Welcome to Band!': 700,
    'Warm up on Bb scale': 400,
    'Measure 16 rehearsal': 700,
  }, 'stage after reload');

  const noteAfterReload = await inspectLines(page, noteSel, ['Chorale warm-up', 'Hold fermata']);
  assertLinesVisibleAndStyled(noteAfterReload, {
    'Chorale warm-up': 700,
    'Hold fermata': 400,
  }, 'note window after reload');

  assert.deepEqual(errors, [], `Unexpected browser errors in Flow 2: ${errors.join(' | ')}`);
  await ctx.close();
  console.log('  PASS Flow 2');
}

async function runFlow3WindowIsolation(browser, baseUrl) {
  console.log('Flow 3: Opening/closing a second window does not reset the first…');
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`); });

  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await dismissModals(page);

  await page.locator('[data-dock-id="window"]').click();
  await page.locator('[data-action="wm-note"]').click();
  const firstWin = page.locator('#p-wins > .win[data-win]').first();
  await firstWin.waitFor();
  const firstWinId = await firstWin.getAttribute('data-win');
  assert.ok(firstWinId, 'First window missing data-win');

  const noteBox = firstWin.locator('[data-board]');
  await noteBox.click();
  await page.keyboard.type('Keep this window alive');
  await page.waitForTimeout(100);

  await page.evaluate(id => {
    const el = document.querySelector(`#p-wins > .win[data-win="${id}"]`);
    if (el) el.__probe = 'alive';
  }, firstWinId);

  // Open a second window (Metronome)
  await page.locator('[data-dock-id="window"]').click();
  await page.locator('#win-menu-host [data-action="open-music"][data-kind="metro"]').click();
  await page.waitForTimeout(350);

  const countAfterOpen = await page.locator('#p-wins > .win[data-win]').count();
  assert.equal(countAfterOpen, 2, `Expected 2 open windows, got ${countAfterOpen}`);

  const afterOpen = await page.evaluate(id => {
    const el = document.querySelector(`#p-wins > .win[data-win="${id}"]`);
    return { exists: !!el, probe: el?.__probe || null, text: el?.querySelector('[data-board]')?.innerText || '' };
  }, firstWinId);
  assert.equal(afterOpen.exists, true, 'First window disappeared after opening second window');
  assert.equal(afterOpen.probe, 'alive', 'First window DOM node was rebuilt/reset when opening second window');
  assert.ok(afterOpen.text.includes('Keep this window alive'), `First window text lost: ${afterOpen.text}`);

  // Close the second window and verify first window still wasn't rebuilt
  const secondClose = page.locator(`#p-wins > .win[data-win]:not([data-win="${firstWinId}"]) [data-action="win-close"]`).first();
  await secondClose.click();
  await page.waitForTimeout(350);

  const afterClose = await page.evaluate(id => {
    const el = document.querySelector(`#p-wins > .win[data-win="${id}"]`);
    return { exists: !!el, probe: el?.__probe || null, text: el?.querySelector('[data-board]')?.innerText || '' };
  }, firstWinId);
  assert.equal(afterClose.exists, true, 'First window disappeared after closing second window');
  assert.equal(afterClose.probe, 'alive', 'First window DOM node was rebuilt/reset when closing second window');
  assert.ok(afterClose.text.includes('Keep this window alive'), `First window text lost after close: ${afterClose.text}`);

  assert.deepEqual(errors, [], `Unexpected browser errors in Flow 3: ${errors.join(' | ')}`);
  await ctx.close();
  console.log('  PASS Flow 3');
}

const { server, url } = await startServer();
const browser = await webkit.launch();
try {
  await runFlow1CleanBoot(browser, url);
  await runFlow2TextEditor(browser, url);
  await runFlow3WindowIsolation(browser, url);
  console.log('All WebKit UI smoke tests passed!');
} finally {
  await browser.close();
  server.close();
}
