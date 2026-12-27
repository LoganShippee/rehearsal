import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { webkit } from 'playwright';
import { dismissModals } from './helpers.mjs';
import { runFlow5OpenMenuSweep, runFlow6Annotate, runFlow7TeacherHomework, runFlow8StandalonePages } from './flows-present.mjs';
import { runFlow9GettingStarted, runFlow10TurnedInAndLinks, runFlow13TurnInReminder } from './flows-homework.mjs';
import { runFlow11Resources } from './flows-resources.mjs';
import { runFlow12ClassSetup } from './flows-setup.mjs';
import { runFlow14ScanReview } from './flows-scan.mjs';
import { runFlow15ScanLyricShift } from './flows-scan-lyrics.mjs';
import { runFlow16ScanVoices } from './flows-scan-voices.mjs';
import { runFlow17ScanLines } from './flows-scan-lines.mjs';
import { runFlow18ScanSaved } from './flows-scan-saved.mjs';
import { runFlow19ScoreVerses } from './flows-score-verses.mjs';
import { runFlow20ScanStaves } from './flows-scan-staves.mjs';
import { runFlow21ScanRepairs, runFlow23ScanRhythmFixes } from './flows-scan-repairs.mjs';
import { runFlow24ScanPlan } from './flows-scan-plan.mjs';
import { runFlow25ScoreEdit } from './flows-score-edit.mjs';
import { runFlow22ScanInManage } from './flows-scan-manage.mjs';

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

async function runFlow4HomeworkAndEmbeds(browser, baseUrl) {
  console.log('Flow 4: Homework Free Sight Reading, assignments, and embed notation layouts…');
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`); });

  const boxInfo = sel => page.evaluate(s => {
    const el = document.querySelector(s);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { w: Math.round(r.width), h: Math.round(r.height), svgs: el.querySelectorAll('svg').length, hidden: el.hidden };
  }, sel);

  // 1. Free Sight Reading Practice (desktop + narrow viewport)
  await page.goto(`${baseUrl}/hw.html?demo=1&auto=1`, { waitUntil: 'networkidle' });
  await page.locator('#hw-practice-sr').click();
  await page.waitForSelector('.sr-staff svg', { timeout: 10000 });
  await page.waitForTimeout(250);

  const freeWrap = await boxInfo('.sr-body-wrap');
  const freeStaff = await boxInfo('.sr-staff');
  assert.ok(freeWrap && freeWrap.h >= 250, `Free SR .sr-body-wrap collapsed: ${JSON.stringify(freeWrap)}`);
  assert.ok(freeStaff && freeStaff.h >= 250 && freeStaff.svgs >= 1, `Free SR .sr-staff missing notation: ${JSON.stringify(freeStaff)}`);
  assert.equal(await page.locator('.sr-fs-btn').count(), 0, 'Fullscreen button should be hidden when notation-fs.js is absent');
  const overflowDesktop = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  assert.equal(overflowDesktop, false, 'Free SR desktop has horizontal overflow');

  await page.locator('.sr-top [data-sr="settings"]').click();
  await page.waitForTimeout(200);
  const freeSettings = await boxInfo('.sr-settings');
  const freeStaffWithSettings = await boxInfo('.sr-staff');
  assert.ok(freeSettings && !freeSettings.hidden && freeSettings.h >= 200, `Free SR .sr-settings collapsed: ${JSON.stringify(freeSettings)}`);
  assert.ok(freeStaffWithSettings && freeStaffWithSettings.h >= 200, `Free SR .sr-staff squished with Settings open: ${JSON.stringify(freeStaffWithSettings)}`);

  await page.setViewportSize({ width: 760, height: 700 });
  await page.waitForTimeout(200);
  const narrowStaff = await boxInfo('.sr-staff');
  const narrowSettings = await boxInfo('.sr-settings');
  assert.ok(narrowStaff && narrowStaff.h >= 200, `Free SR narrow .sr-staff collapsed: ${JSON.stringify(narrowStaff)}`);
  assert.ok(narrowSettings && !narrowSettings.hidden && narrowSettings.h >= 200, `Free SR narrow .sr-settings collapsed: ${JSON.stringify(narrowSettings)}`);
  const overflowNarrow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  assert.equal(overflowNarrow, false, 'Free SR narrow viewport has horizontal overflow');

  // 2. Sample class Sight Reading & Score Practice assignments
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.locator('#hw-back-list').click();
  await page.waitForSelector('.hw-asgn-card [data-open-asgn]', { timeout: 5000 });
  const cardCount = await page.locator('.hw-asgn-card [data-open-asgn]').count();
  let sawSightAsgn = false, sawScoreAsgn = false;
  for (let i = 0; i < cardCount && (!sawSightAsgn || !sawScoreAsgn); i++) {
    await page.locator('.hw-asgn-card [data-open-asgn]').nth(i).click();
    await page.waitForSelector('#hw-runner-wrap:not([hidden])', { timeout: 5000 });
    await page.waitForTimeout(700);
    const sr = await boxInfo('.sr-staff');
    const sp = await boxInfo('.sp-score');
    const cover = await boxInfo('#hw-study-cover');
    if (cover) {
      assert.ok(cover.h >= 200, `True Sight-Read cover collapsed: ${JSON.stringify(cover)}`);
    } else if (sr && sr.svgs >= 1) {
      assert.ok(sr.h >= 200, `Sight assignment .sr-staff collapsed: ${JSON.stringify(sr)}`);
      sawSightAsgn = true;
    } else if (sp && sp.svgs >= 1) {
      assert.ok(sp.h >= 200, `Score assignment .sp-score collapsed: ${JSON.stringify(sp)}`);
      sawScoreAsgn = true;
    }
    await page.locator('#hw-back-list').click();
    await page.waitForSelector('.hw-asgn-card [data-open-asgn]', { timeout: 5000 });
  }
  assert.equal(sawSightAsgn, true, 'Expected at least one Sight Reading assignment in sample class');
  assert.equal(sawScoreAsgn, true, 'Expected at least one Score Practice assignment in sample class');

  // 3. embed-sight.html and embed-score.html
  await page.goto(`${baseUrl}/embed-sight.html`, { waitUntil: 'networkidle' });
  await page.waitForSelector('.sr-staff svg', { timeout: 10000 });
  const embSight = await boxInfo('.sr-staff');
  assert.ok(embSight && embSight.h >= 200 && embSight.svgs >= 1, `embed-sight .sr-staff broken: ${JSON.stringify(embSight)}`);
  assert.equal(await page.locator('.sr-fs-btn').count(), 0, 'embed-sight should not render .sr-fs-btn');
  await page.locator('.sr-top [data-sr="settings"]').click();
  await page.waitForTimeout(200);
  const embSightSettings = await boxInfo('.sr-settings');
  assert.ok(embSightSettings && !embSightSettings.hidden && embSightSettings.h >= 200, `embed-sight .sr-settings broken: ${JSON.stringify(embSightSettings)}`);

  await page.goto(`${baseUrl}/embed-score.html`, { waitUntil: 'networkidle' });
  await page.waitForSelector('.sp-score svg', { timeout: 10000 });
  const embScore = await boxInfo('.sp-score');
  assert.ok(embScore && embScore.h >= 200 && embScore.svgs >= 1, `embed-score .sp-score broken: ${JSON.stringify(embScore)}`);
  assert.equal(await page.locator('.sp-fs-btn').count(), 0, 'embed-score should not render .sp-fs-btn');
  await page.locator('[data-sp="settings"]').click();
  await page.waitForTimeout(200);
  const embScoreSettings = await boxInfo('.sp-settings');
  assert.ok(embScoreSettings && !embScoreSettings.hidden && embScoreSettings.h >= 200, `embed-score .sp-settings broken: ${JSON.stringify(embScoreSettings)}`);

  assert.deepEqual(errors, [], `Unexpected browser errors in Flow 4: ${errors.join(' | ')}`);
  await ctx.close();
  console.log('  PASS Flow 4');
}

const { server, url } = await startServer();
const browser = await webkit.launch();
try {
  const flows = [
    runFlow1CleanBoot, runFlow2TextEditor, runFlow3WindowIsolation, runFlow4HomeworkAndEmbeds,
    runFlow5OpenMenuSweep, runFlow6Annotate, runFlow7TeacherHomework, runFlow8StandalonePages,
    runFlow9GettingStarted, runFlow10TurnedInAndLinks, runFlow11Resources, runFlow12ClassSetup,
    runFlow13TurnInReminder, runFlow14ScanReview, runFlow15ScanLyricShift, runFlow16ScanVoices,
    runFlow17ScanLines, runFlow18ScanSaved, runFlow19ScoreVerses, runFlow20ScanStaves,
    runFlow21ScanRepairs, runFlow22ScanInManage, runFlow23ScanRhythmFixes, runFlow24ScanPlan, runFlow25ScoreEdit,
  ];
  // FLOWS=1,5,12 runs only those, so groups can run side by side. Leave it out to run them all.
  const only = (process.env.FLOWS || '').split(',').filter(Boolean).map(Number);
  if (only.some(n => !flows[n - 1])) throw new Error(`FLOWS takes numbers from 1 to ${flows.length}`);
  for (const [i, flow] of flows.entries()) if (!only.length || only.includes(i + 1)) await flow(browser, url);
  console.log(only.length ? `UI flows ${only.join(', ')} passed.` : 'All WebKit UI smoke tests passed!');
} finally {
  await browser.close();
  server.close();
}
