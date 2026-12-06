// Takes fresh screenshots of the current web app for the marketing images (saved to marketing/screens/).
// Needs the local web server: python3 -m http.server 8765 -d web
// Run: node marketing/capture.mjs [shot ...]   (uses Playwright from tools/ui-tests)
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, '../tools/ui-tests/package.json'));
const { webkit } = require('playwright');

const BASE = process.env.BASE || 'http://localhost:8765';
const OUT = path.join(here, 'screens');
const only = process.argv.slice(2);
const browser = await webkit.launch();

// Every shot gets its own empty browser profile, so windows from one shot don't pile into the next.
async function fresh(url, viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.goto(BASE + url, { waitUntil: 'load' });
  await page.waitForTimeout(1500);
  for (const sel of ['#wn-modal [data-wn="close"]', '#wn-modal [data-wn="explore"]']) {
    const b = page.locator(sel).first();
    if (await b.count() && await b.isVisible().catch(() => false)) { await b.click().catch(() => {}); await page.waitForTimeout(300); }
  }
  // The guided tour starts a moment after load; end it the same way its backdrop click does.
  await page.waitForTimeout(800);
  await page.evaluate(() => { if (typeof endTour === 'function') endTour(); }).catch(() => {});
  await page.waitForTimeout(300);
  page.done = () => ctx.close();
  return page;
}
const tryClick = async (loc, wait = 600) => { if (await loc.count()) { await loc.first().click().catch(() => {}); await loc.page().waitForTimeout(wait); } };
const tool = (p, label) => tryClick(p.getByRole('button', { name: label, exact: true }), 1200);

const shots = {
  async present() {
    const p = await fresh('/');
    await p.screenshot({ path: `${OUT}/present.png` });
    await p.done();
  },
  async tools() {
    for (const [name, label] of [['tuner', 'Tuner & drone'], ['metronome', 'Metronome'], ['recorder', 'Recorder'], ['board', 'Board'], ['piano', 'Piano']]) {
      const p = await fresh('/');
      await tool(p, label);
      const win = p.locator('.win').last();
      if (await win.count()) await win.screenshot({ path: `${OUT}/tool-${name}.png` });
      await p.screenshot({ path: `${OUT}/present-${name}.png` });
      await p.done();
    }
  },
  // Tuner, metronome, recorder and board tiled on the class screen: "one screen" hero shot.
  async tiled() {
    const p = await fresh('/');
    for (const label of ['Tuner & drone', 'Metronome', 'Recorder', 'Board']) await tool(p, label);
    // Same as ▦ Tile in the toolbar's ⋯ menu.
    await p.evaluate(() => { if (typeof A !== 'undefined' && A['win-tile']) A['win-tile'](); });
    await p.waitForTimeout(1200);
    await p.screenshot({ path: `${OUT}/present-tiled.png` });
    await p.done();
  },
  async score() {
    const p = await fresh('/embed-score.html', { width: 1200, height: 720 });
    await p.waitForTimeout(3000);
    await tryClick(p.getByRole('button', { name: 'Solfege', exact: true }), 1200);
    await p.screenshot({ path: `${OUT}/score.png` });
    await p.done();
  },
  async sight() {
    const p = await fresh('/embed-sight.html', { width: 1200, height: 720 });
    await tryClick(p.getByRole('button', { name: 'Solfege', exact: true }), 1200);
    await tryClick(p.getByRole('button', { name: 'Syllables', exact: true }), 800);
    await p.screenshot({ path: `${OUT}/sight.png` });
    await p.done();
  },
  async builder() {
    const p = await fresh('/worksheet-builder.html', { width: 1280, height: 820 });
    await tryClick(p.getByText('Starter worksheets', { exact: true }), 800);
    await p.screenshot({ path: `${OUT}/builder-starters.png` });
    // Load the first starter so the page shows real questions on a staff.
    await tryClick(p.locator('details.wb-group[data-grp="st-Choir"] > summary'), 800);
    await p.screenshot({ path: `${OUT}/builder-starters.png` });
    await tryClick(p.locator('details.wb-group[data-grp="st-Choir"] [data-a="starter"]'), 2500);
    await p.screenshot({ path: `${OUT}/builder.png` });
    await p.done();
  },
  async pages() {
    for (const [name, url] of [['worksheet', '/worksheet.html'], ['rhythm-rush', '/rhythm-rush.html']]) {
      const p = await fresh(url, { width: 1200, height: 760 });
      await p.waitForTimeout(1500);
      await p.screenshot({ path: `${OUT}/${name}.png` });
      await p.done();
    }
  },
};

for (const [k, fn] of Object.entries(shots)) if (!only.length || only.includes(k)) { await fn(); console.log('done', k); }
await browser.close();
