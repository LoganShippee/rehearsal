// Makes the Instagram Reels in marketing/reels.md from the real app (sample data only: Local Preview
// or the built-in sample classes, so every name and class on screen is made up).
//
// Playwright's WebKit records video only at 1×, which looks soft once it's zoomed for a phone. So this
// drives the app and takes a sharp 2× screenshot at each moment instead (several a second for things
// that move), notes where the cursor and "camera" should be, and reels-compose.swift turns that into
// a 1080×1920 MP4 with smooth zooms, a cursor, click ripples, captions and an end card.
//
// Needs the local web server:  python3 -m http.server 8765 -d web
// Run:  node marketing/reels-record.mjs [homework|present|practice|sightsing|subplan|warmups|worksheet|sectionals ...]
// Out:  marketing/reels/<name>.mp4  (marketing/reels/ is gitignored: never commit the videos)
//       PREVIEW=1,5,12 node marketing/reels-record.mjs homework  also saves those seconds as PNGs.
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, '../tools/ui-tests/package.json'));
const { webkit } = require('playwright');
const { dismissModals, openTeacherHomework } = await import('../tools/ui-tests/helpers.mjs');
const audio = await import('./reels-audio.mjs');

const BASE = process.env.BASE || 'http://localhost:8765';
const OUT = path.join(here, 'reels');
const ICON = 'data:image/png;base64,' + fs.readFileSync(path.join(here, '../web/icon-512.png')).toString('base64');
const LINK = 'rehearsalmusic.com/ig';   // Instagram's own short link, so visits are counted by source
const FONT = "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Helvetica Neue', sans-serif";   // single quotes: it goes inside style="…"
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- Overlays (background, captions, end card), drawn as HTML in the site's colors
const BG_HTML = `<div id="c" style="width:1080px;height:1920px;position:relative;overflow:hidden;font-family:${FONT};color:#fff;
  background:radial-gradient(120% 70% at 15% 0%, #17608f 0%, #0b3954 50%, #072a40 100%)">
  <div style="position:absolute;top:120px;left:0;right:0;text-align:center">
    <span style="display:inline-block;background:rgba(255,209,102,.16);color:#ffd166;font-weight:700;font-size:30px;padding:10px 28px;border-radius:999px">Built for music teachers</span></div>
  <div style="position:absolute;left:0;right:0;top:1712px;display:flex;justify-content:center;align-items:center;gap:18px;font-weight:700;font-size:36px;letter-spacing:-.02em">
    <img src="${ICON}" style="width:58px;height:58px;border-radius:14px"> Rehearsal
    <span style="font-weight:600;color:#cfe0ee;font-size:30px;letter-spacing:0">· ${LINK}</span></div>
</div>`;

const capHTML = text => `<div id="c" style="width:1000px;height:370px;display:flex;align-items:flex-end;justify-content:center;text-align:center;
  font:800 72px/1.08 ${FONT};letter-spacing:-.025em;color:#fff;padding-bottom:6px;box-sizing:border-box;text-shadow:0 4px 22px rgba(0,0,0,.35)">
  <div style="text-wrap:balance">${text.replace(/\*(.+?)\*/g, '<span style="color:#ffd166">$1</span>')}</div></div>`;

const endHTML = ({ line, sub }) => `<div id="c" style="width:1080px;height:1920px;display:flex;flex-direction:column;align-items:center;justify-content:center;
  gap:0;text-align:center;font-family:${FONT};color:#fff;letter-spacing:-.02em;
  background:radial-gradient(120% 70% at 15% 0%, #17608f 0%, #0b3954 50%, #072a40 100%)">
  <img src="${ICON}" style="width:230px;height:230px;border-radius:52px;box-shadow:0 30px 80px rgba(0,0,0,.45)">
  <div style="font-weight:800;font-size:104px;margin-top:56px">Rehearsal</div>
  <div style="font-weight:700;font-size:44px;color:#ffd166;margin-top:10px">Built for music teachers</div>
  <div style="font-weight:600;font-size:46px;line-height:1.25;color:#e6f0f8;margin-top:70px;max-width:900px">${line}</div>
  <div style="font-weight:600;font-size:34px;color:#cfe0ee;margin-top:22px">${sub}</div>
  <div style="margin-top:80px;background:#ffd166;color:#0b3954;font-weight:800;font-size:50px;padding:24px 54px;border-radius:999px;letter-spacing:-.01em">${LINK}</div>
  <div style="font-weight:600;font-size:32px;color:#cfe0ee;margin-top:24px">Link in bio</div>
</div>`;

async function renderOverlay(browser, html, file, scale) {
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: scale });
  await page.setContent(`<body style="margin:0;background:transparent">${html}</body>`);
  await page.locator('#c').screenshot({ path: file, omitBackground: true });
  await page.close();
}

// ---------- The recorder: screenshots plus where the camera and cursor are at each moment
class Reel {
  constructor(name) {
    this.name = name; this.dir = path.join(OUT, name);
    fs.rmSync(this.dir, { recursive: true, force: true }); fs.mkdirSync(this.dir, { recursive: true });
    this.segs = []; this.clicks = []; this.t = 0; this.n = 0; this.captions = {}; this.cap = null; this.cur = null;
    this.cam = [0, 0, 100, 100];   // until use() sets it; a card that opens a reel needs one too
    this.heard = {}; this.tracks = {};   // with sound: when each picture was taken, and each page's sound
  }
  async use(page, cam) { this.page = page; const v = page.viewportSize(); this.view = [v.width, v.height]; this.cam = cam || [0, 0, ...this.view]; this.cur = null; }
  caption(text) { const k = 'c' + Object.keys(this.captions).length; this.captions[k] = text; this.cap = k; }
  // The page's audio clock (ms) in a page that records its sound (see reels-audio.mjs), else null.
  perf() { return this.page.__reelSound ? audio.clock(this.page) : null; }
  // With sound, let the page catch up with the video (its holds and cursor moves) before doing
  // anything, so the page's sound stays in step with the picture. Measured on the audio clock once
  // the page has one (it runs slow while screenshots are taken); before that, on the wall clock.
  // A wait off camera is a cut.
  async sync() {
    if (!this.page.__reelSound) return;
    const s = this.synced;
    if (s && s.page === this.page) {
      const ahead = (this.t - s.t) * 1000;
      let c = await this.perf();
      if (s.c != null && c != null) while (c < s.c + ahead) { await sleep(Math.min(200, s.c + ahead - c)); c = await this.perf(); }
      else { const want = s.real + ahead, now = performance.now(); if (want > now) await sleep(want - now); }
    }
    this.synced = { page: this.page, t: this.t, real: performance.now(), c: await this.perf() };
  }
  async snap(clip) {
    this.img = `f${String(++this.n).padStart(3, '0')}.jpg`;
    await this.sync();
    const perf = await this.perf();
    if (perf != null) this.heard[this.img] = { page: this.page.__reelSound, perf };
    await this.page.screenshot({ path: path.join(this.dir, this.img), type: 'jpeg', quality: 92, ...(clip ? { clip: { x: clip[0], y: clip[1], width: clip[2], height: clip[3] } } : {}) });
    this.off = clip ? clip.slice(0, 2) : [0, 0];
    return perf;
  }
  push(dur, { cam, cur0 = this.cur, cur1 = cur0, card } = {}) {
    const cam0 = this.cam, cam1 = cam || cam0;
    this.segs.push({ img: card ? null : this.img, off: this.off, dur, cam0, cam1, cur0, cur1, cap: this.cap, card });
    this.cam = cam1; this.t += dur; this.cur = cur1;
  }
  hold(dur, cam) { this.push(dur, { cam }); }
  // A rectangle around an element (page px), padded, grown to the given width ÷ height, kept on the page.
  async around(loc, { pad = 24, aspect = 0.92, minW = 0 } = {}) {
    const b = await loc.boundingBox();
    let w = Math.max(b.width + 2 * pad, minW), h = b.height + 2 * pad;
    if (w / h < aspect) w = h * aspect; else h = w / aspect;
    const { width: vw, height: vh } = loc.page().viewportSize();
    if (w > vw) { w = vw; h = Math.min(vh, w / aspect); }
    if (h > vh) { h = vh; w = Math.min(vw, h * aspect); }
    const x = Math.min(Math.max(0, b.x + b.width / 2 - w / 2), vw - w), y = Math.min(Math.max(0, b.y + b.height / 2 - h / 2), vh - h);
    return [x, y, w, h].map(v => Math.round(v));
  }
  // Move the cursor to an element, click it for real, then show what happened.
  async click(loc, { cam, move = 0.6, wait = 500, after = 0.9, camAfter, cap, act } = {}) {
    await loc.scrollIntoViewIfNeeded();
    const b = await loc.boundingBox();
    const to = [b.x + b.width / 2, b.y + b.height / 2];
    if (!this.cur) this.cur = [Math.min(to[0] + 150, this.view[0] - 20), Math.min(to[1] + 110, this.view[1] - 20)];
    this.push(move, { cam, cur1: to });
    this.clicks.push({ t: this.t, x: to[0], y: to[1] });
    await this.sync();
    await (act ? act() : loc.click());
    const pre = await this.perf();   // the click's sound starts with the picture after it (a real click is instant)
    await this.page.waitForTimeout(wait);
    await this.snap();
    if (pre != null) this.heard[this.img].perf = pre;
    if (cap) this.caption(cap);
    this.push(after, { cam: camAfter });
  }
  // Keep taking screenshots for a while (things that move), played back at the speed they happened
  // (or `speed` times faster, to keep a slow stretch short).
  // With sound, each shot lasts as long as the audio clock moved, so the picture keeps pace with the sound.
  async burst(ms, clip, speed = 1) {
    const t0 = Date.now(); let last = t0, lastC = await this.snap(clip);
    while (Date.now() - t0 < ms) {
      const img = this.img, off = this.off;
      const c = await this.snap(clip), now = Date.now();
      const dur = (c != null && lastC != null ? c - lastC : now - last) / 1000 / speed;
      this.segs.push({ img, off, dur, cam0: this.cam, cam1: this.cam, cur0: this.cur, cur1: this.cur, cap: this.cap, speed });
      this.t += dur; last = now; lastC = c;
    }
    // The last picture starts now (this.t) with the sound from when it was taken: wait from there.
    if (this.page.__reelSound) this.synced = { page: this.page, t: this.t, real: last - Date.now() + performance.now(), c: lastC };
  }
  // Type into a field a few letters at a time, so the words appear quickly but visibly.
  async typeIn(loc, text, { step = 0.07, chunk = 4 } = {}) {
    await loc.click();
    for (let i = 0; i < text.length; i += chunk) {
      await loc.pressSequentially(text.slice(i, i + chunk));
      await this.snap();
      this.push(step);
    }
  }
  card(file, dur) { this.cur = null; this.push(dur, { card: file }); }
  // Done with a page: keep the sound it played (if it records sound), then close it.
  async close(page) {
    if (page.__reelSound) this.tracks[page.__reelSound] = audio.decode(await audio.collect(page));
    await page.context().close();
  }
  // A full-screen card in the middle of a reel (drawn from HTML when the reel is finished).
  htmlCard(name, html, dur) { (this.cards ||= []).push({ file: name + '.png', html }); this.card(name + '.png', dur); }

  async finish(browser, end) {
    await renderOverlay(browser, BG_HTML, path.join(this.dir, 'bg.png'), 1);
    await renderOverlay(browser, endHTML(end), path.join(this.dir, 'end.png'), 1);
    for (const c of this.cards || []) await renderOverlay(browser, c.html, path.join(this.dir, c.file), 1);
    const captions = {};
    for (const [k, text] of Object.entries(this.captions)) {
      captions[k] = `cap-${k}.png`;
      await renderOverlay(browser, capHTML(text), path.join(this.dir, captions[k]), 2);
    }
    this.card('end.png', 3.2);
    const sound = audio.mix(this.segs, this.heard, this.tracks);
    const tl = { fps: 30, scale: 2, dir: this.dir, bg: 'bg.png', captions, segs: this.segs, clicks: this.clicks,
      ...(sound ? { audio: audio.writeM4A(this.dir, sound) } : {}) };
    fs.writeFileSync(path.join(this.dir, 'timeline.json'), JSON.stringify(tl, null, 1));
    fs.writeFileSync(path.join(this.dir, 'captions.txt'), Object.values(this.captions).join('\n') + '\n');
    console.log(`${this.name}: ${this.segs.length} moments, ${this.t.toFixed(1)}s`);
    execFileSync(compose(), [path.join(this.dir, 'timeline.json'), path.join(OUT, this.name + '.mp4')], { stdio: 'inherit' });
  }
}

// Build the compositor if it's missing or older than its source.
function compose() {
  const src = path.join(here, 'reels-compose.swift'), bin = path.join(OUT, 'compose');
  if (!fs.existsSync(bin) || fs.statSync(bin).mtimeMs < fs.statSync(src).mtimeMs)
    execFileSync('swiftc', ['-O', '-suppress-warnings', src, '-o', bin], { stdio: 'inherit' });
  return bin;
}

// profileDir: a real (not private) browser profile. WebKit won't store files in IndexedDB in a
// private session, so the sample score needs one. sound: record what the page plays (close it with r.close).
let pages = 0;
async function newPage(browser, viewport, time, profileDir, sound) {
  if (profileDir) fs.rmSync(profileDir, { recursive: true, force: true });
  const ctx = profileDir ? await webkit.launchPersistentContext(profileDir, { viewport, deviceScaleFactor: 2 })
    : await browser.newContext({ viewport, deviceScaleFactor: 2 });
  await ctx.addInitScript(() => { try { localStorage.setItem('rehearsal-hw-sync-ok', '1'); } catch { } });
  if (sound) await ctx.addInitScript({ content: audio.TAP });
  const page = await ctx.newPage();
  if (sound) page.__reelSound = ++pages;
  page.on('pageerror', e => console.log('  page error:', e.message));
  if (time) await page.clock.setSystemTime(new Date(time));
  return page;
}
const clearToasts = page => page.evaluate(() => document.querySelectorAll('.toast').forEach(t => t.remove()));

// A Tuesday in the school year, so the sample bell schedule is running.
const SCHOOL_DAY = '2026-12-08T';

// ---------- Reel 1: homework follow-up
async function homework(browser) {
  const r = new Reel('homework');
  const view = { width: 760, height: 940 };
  const page = await newPage(browser, view, SCHOOL_DAY + '15:40:00');
  await page.goto(`${BASE}/?demo=1`, { waitUntil: 'load' });
  await dismissModals(page);
  const root = await openTeacherHomework(page);
  await page.evaluate(() => { navigator.clipboard.writeText = async () => { }; });   // no clipboard in a headless browser
  await root.locator('[data-hwt="subtab"][data-subtab="assignments"]').click();
  await page.waitForTimeout(600);
  await clearToasts(page);
  const card = root.locator('.hwt-asgn-card', { has: page.locator('[data-hwt="asgn-missing"]') }).first();
  await card.evaluate(el => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(300);
  // Hook: the count, up close, then out to the whole assignment.
  const cardCam = await r.around(card, { pad: 30, aspect: 1.0 });
  await r.use(page, await r.around(card.getByText(/Turned in:/).first(), { pad: 40, aspect: 1.1, minW: 380 }));
  r.caption('Who *still* hasn’t turned it in?');
  await r.snap();
  r.hold(1.7);
  r.hold(0.8, cardCam);

  // Who hasn't? → only the missing students.
  await r.click(card.locator('[data-hwt="asgn-missing"]'), { cap: 'One click: *just the students who are missing*', wait: 700, after: 0.4 });
  const table = root.locator('table').first();
  r.hold(0.6, await r.around(table, { pad: 20, aspect: 1.2 }));
  r.hold(1.8);

  // Copy link.
  r.caption('Send them a link *straight to it*');
  await r.click(root.locator('[data-hwt="subtab"][data-subtab="assignments"]'), { move: 0.5, wait: 500, after: 0.3,
    act: async () => { await root.locator('[data-hwt="subtab"][data-subtab="assignments"]').click(); await clearToasts(page); await card.evaluate(el => el.scrollIntoView({ block: 'center' })); } });
  r.hold(0.5, cardCam);
  await r.click(card.locator('[data-hwt="copy-asgn-link"]'), { wait: 350, after: 0.4 });
  // Down to the "Homework link copied." note at the bottom, keeping the card in view.
  const cb = await card.boundingBox();
  r.hold(0.5, [0, Math.round(cb.y - 30), view.width, Math.round(view.height - cb.y + 30)]);
  r.hold(1.1);
  await page.context().close();

  // The student opens the link and lands on that homework.
  const stu = await newPage(browser, view, SCHOOL_DAY + '15:42:00');
  await stu.goto(`${BASE}/hw.html?demo=1&hw=asgn_audio_scale`, { waitUntil: 'load' });
  await stu.waitForTimeout(800);
  await r.use(stu);
  r.caption('They sign in and *land right on it*');
  await r.snap();
  const maya = stu.locator('[data-demo-stu="0"]');
  r.hold(0.6, await r.around(stu.locator('.hw-signin, form, main').first(), { pad: 10, aspect: 0.8 }).catch(() => undefined));
  await r.click(maya, { move: 0.7, wait: 1200, after: 0.4, camAfter: [0, 0, view.width, Math.round(view.width / 1.05)] });
  r.hold(1.6);
  await stu.context().close();

  // Theory worksheets, ready to assign.
  const t2 = await newPage(browser, view, SCHOOL_DAY + '15:44:00');
  await t2.goto(`${BASE}/?demo=1`, { waitUntil: 'load' });
  await dismissModals(t2);
  const root2 = await openTeacherHomework(t2);
  await root2.locator('[data-hwt="subtab"][data-subtab="assignments"]').click();
  await t2.waitForTimeout(500);
  await clearToasts(t2);
  await root2.evaluate(el => el.scrollIntoView({ block: 'start' }));
  await r.use(t2);
  r.caption('Plus *theory worksheets*, ready to assign');
  await r.snap();
  const wsBtn = root2.locator('[data-hwt="new-ws"], button:has-text("Theory worksheet")').first();
  const wb = await wsBtn.boundingBox();
  r.hold(0.5, [0, Math.max(0, Math.round(wb.y - 300)), view.width, 640]);
  await r.click(wsBtn, { wait: 1500, after: 0.3,
    act: async () => { await wsBtn.click(); await t2.getByRole('tab', { name: /Starter\s*worksheets/ }).click({ timeout: 15000 }).catch(() => { }); } });
  await r.snap();
  r.hold(0.3, [0, 0, view.width, view.height]);
  await t2.locator('[data-pal-q]').fill('treble clef').catch(() => { });
  await t2.waitForTimeout(500);
  const starter = t2.locator('[data-a="starter"][data-k="treble-notes"]');
  await r.click(starter, { wait: 1500, after: 2.2 });
  await t2.context().close();

  await r.finish(browser, { line: 'Online Homework for music class:<br>see who’s missing, send the link.', sub: 'Free during launch · no card needed' });
}

// ---------- Reel 2: the class screen runs your rehearsal
async function present(browser) {
  const r = new Reel('present');
  const view = { width: 1280, height: 800 };
  // 9:44:40 on a school day: Band (period 2) is about to end. Following the schedule, the screen moves on by itself.
  const page = await newPage(browser, view, SCHOOL_DAY + '09:44:44');
  await page.goto(`${BASE}/`, { waitUntil: 'load' });
  await dismissModals(page);
  await page.evaluate(() => { if (typeof endTour === 'function') endTour(); }).catch(() => { });
  await page.getByText('Resume schedule').click().catch(() => { });
  await page.waitForTimeout(400);
  await clearToasts(page);
  await r.use(page, [0, 0, 700, 640]);
  const full = [0, 0, 1280, 800];

  r.caption('The bell rings…');
  await r.snap();
  r.hold(0.4);
  // Wait for the bell (9:45:00), and show the moment the screen moves on.
  while (await page.evaluate(() => new Date().getSeconds() < 59 && new Date().getMinutes() === 44)) await sleep(100);
  r.hold(0.8);
  await sleep(1400);
  await clearToasts(page);
  await r.snap();
  r.caption('…and your screen *switches classes by itself*');
  r.hold(0.4, [330, 150, 620, 600]);
  r.hold(2.0);

  // Jump to the next class, already set up (as at 9:50, period 3).
  await page.clock.setSystemTime(new Date(SCHOOL_DAY + '09:50:30'));
  await page.waitForTimeout(1500);
  await clearToasts(page);
  await r.snap();
  r.caption('Then it *switches classes by itself*, all set up');
  r.hold(0.5, [0, 0, 820, 760]);
  r.hold(1.7);

  // Tuner & drone.
  r.caption('Tuner and drone, *one click*');
  const tuner = page.getByRole('button', { name: 'Tuner & drone', exact: true });
  await r.click(tuner, { wait: 900, after: 0.3 });
  const win = () => page.locator('#p-wins > .win[data-win]').last();
  r.hold(0.5, await r.around(win(), { pad: 10, aspect: 1.0 }));
  r.hold(1.3);

  // Metronome, running.
  r.caption('A metronome *the back row can see*');
  await r.click(page.getByRole('button', { name: 'Metronome', exact: true }), { wait: 900, after: 0.2, camAfter: full });
  const mw = win();
  const mcam = await r.around(mw, { pad: 16, aspect: 1.05 });
  r.hold(0.5, mcam);
  await r.click(mw.getByRole('button', { name: 'Start', exact: true }), { wait: 150, after: 0.1 });
  await r.burst(2600, mcam);
  await r.snap();

  // Board and recorder too, then tile them.
  r.caption('Board, recorder, *everything*…');
  r.hold(0.3, full);
  await r.click(page.getByRole('button', { name: 'Recorder', exact: true }), { move: 0.4, wait: 700, after: 0.3 });
  await r.click(page.getByRole('button', { name: 'Board', exact: true }), { move: 0.35, wait: 700, after: 0.4 });
  r.caption('…*on one screen*');
  await r.click(page.locator('[data-dock-id="window"]'), { move: 0.4, wait: 400, after: 0.25 });
  await r.click(page.locator('.wm-tile[data-action="win-tile"]').first(), { move: 0.4, wait: 1100, after: 0.4 });

  // Annotate: draw a check over it.
  r.caption('And draw right on top of it');
  await r.click(page.locator('[data-dock-id="annotate"]'), { move: 0.5, wait: 400, after: 0.2 });
  const pts = [];
  for (let i = 0; i <= 14; i++) pts.push([560 + i * 9, 430 + i * 9]);
  for (let i = 1; i <= 26; i++) pts.push([686 + i * 14, 556 - i * 16]);
  await page.mouse.move(...pts[0]);
  r.push(0.4, { cur1: pts[0] });
  await page.mouse.down();
  for (let i = 1; i < pts.length; i += 4) {
    for (let j = i; j < Math.min(i + 4, pts.length); j++) await page.mouse.move(...pts[j]);
    await r.snap();
    r.push(0.09, { cur1: pts[Math.min(i + 3, pts.length - 1)] });
  }
  await page.mouse.up();
  await r.snap();
  r.hold(0.5, [470, 90, 660, 560]);
  r.hold(1.3);
  await page.context().close();

  await r.finish(browser, { line: 'Your bell schedule, tuner, metronome,<br>board and slides in one free screen.', sub: 'Free for your classroom · works in the browser' });
}

// ---------- Reel 3: sight reading that grades itself, and score practice
async function practice(browser) {
  const r = new Reel('practice');
  const view = { width: 960, height: 900 };
  const page = await newPage(browser, view, SCHOOL_DAY + '09:20:00', path.join(OUT, 'profile'));
  await page.goto(`${BASE}/`, { waitUntil: 'load' });
  await dismissModals(page);
  await page.evaluate(() => { if (typeof endTour === 'function') endTour(); }).catch(() => { });
  await page.getByText('Sight Reading', { exact: true }).click();
  await page.locator('[data-action="stage-max"]').click();
  await page.waitForTimeout(1200);
  await clearToasts(page);
  await r.use(page);
  const staffCam = await r.around(page.locator('.sr-staff').first(), { pad: 0, aspect: 1.25 });
  const toolCam = [0, 80, view.width, view.height - 80];

  r.caption('A *new* sight-reading example');
  await r.snap();
  r.hold(0.2, toolCam);
  const nu = page.locator('[data-sr="new"]').first();
  await r.click(nu, { move: 0.45, wait: 450, after: 0.45 });
  r.caption('A new sight-reading example. *Every time.*');
  await r.click(nu, { move: 0.2, wait: 450, after: 0.45 });
  await r.click(nu, { move: 0.2, wait: 450, after: 0.6 });

  r.caption('Solfege or counts, *right under the notes*');
  await r.click(page.locator('[data-sr="show"]').first(), { move: 0.45, wait: 600, after: 0.2 });
  r.hold(1.6, staffCam);

  // Tap it: Grade → Tap rhythm, then taps on time (one a little late).
  r.caption('Students tap it (or sing it)…');
  r.hold(0.4, toolCam);
  await r.click(page.locator('[data-sr="grade"]').first(), { move: 0.5, wait: 400, after: 0.4 });
  await r.click(page.locator('[data-sr="gradego"][data-v="tap"]').first(), { move: 0.4, wait: 50, after: 0.05,
    act: async () => {
      await page.locator('[data-sr="gradego"][data-v="tap"]').first().click();
      await page.waitForFunction(() => typeof GR !== 'undefined' && GR.on, null, { timeout: 5000 });
      // Taps scheduled inside the page on the audio clock, so they land on time while screenshots are taken.
      await page.evaluate(() => {
        const t0 = GR.c.currentTime, w0 = performance.now();
        GR.exp.forEach((e, i) => {
          const at = (GR.T0 + e.t * GR.q - t0) * 1000 + (i === 5 ? 190 : 0);
          setTimeout(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true })), Math.max(0, at - (performance.now() - w0)));
        });
      });
    } });
  r.cur = null;
  const ms = await page.evaluate(() => (GR.end - GR.c.currentTime) * 1000);
  r.hold(0.1, staffCam);
  await r.burst(Math.min(ms, 7000), staffCam);
  await page.waitForFunction(() => !GR.on, null, { timeout: 15000 });
  await page.waitForTimeout(900);
  await r.snap();
  r.caption('…and *it’s graded right away*');
  r.hold(0.5, [view.width - 700, view.height - 680, 700, 680]);
  r.hold(2.0);
  await page.locator('#gr-card [data-action], #gr-card button[title*="lose"], #gr-card .gr-x').first().click().catch(() => page.evaluate(() => document.getElementById('gr-card')?.remove()));

  // Score practice with the sample piece.
  r.caption('Practice your *concert music* too');
  await r.snap();
  r.hold(0.3, toolCam);
  await r.click(page.getByText('Score Practice', { exact: true }), { move: 0.5, wait: 900, after: 0.2 });
  const play = page.locator('[data-sp="play"]:visible').first();
  await r.click(page.locator('[data-sp="sample"]:visible').first(), { move: 0.5, wait: 0, after: 0.5,
    act: async () => { await page.locator('[data-sp="sample"]:visible').first().click(); await play.waitFor({ timeout: 20000 }); await page.waitForTimeout(1500); } });
  // Focus the melody (louder; the other parts play softly), then play it with the score up close.
  r.caption('Turn up *one part*, the rest play softly');
  await r.click(page.locator('[data-sp="focus"]:visible').first(), { move: 0.5, wait: 400, after: 0.9, cam: [0, 110, 800, 560] });
  const scoreCam = [20, 400, 560, 430];
  await r.click(play, { move: 0.45, wait: 150, after: 0.1 });
  r.cur = null;
  r.hold(0.5, scoreCam);
  await r.burst(3600, scoreCam);
  await r.snap();
  r.hold(0.4);
  await page.context().close();

  await r.finish(browser, { line: 'Sight reading with grading,<br>score practice, warm-ups and more.', sub: 'Free for your classroom · works in the browser' });
}

// ---------- Reel 4: sight-singing examples, made and edited in seconds (no grading shown)
// Cards that compare with the usual ways. Kept generic (no product names) and fair to each.
const CARD_BG = 'background:radial-gradient(120% 70% at 15% 0%, #17608f 0%, #0b3954 50%, #072a40 100%)';
const usualWaysHTML = () => {
  const row = (name, why) => `<div style="display:flex;gap:30px;align-items:flex-start;text-align:left">
    <div style="flex:none;width:78px;height:78px;border-radius:50%;background:rgba(231,111,81,.2);color:#ff9b82;display:grid;place-items:center;font-size:44px;font-weight:800">✕</div>
    <div><div style="font-weight:800;font-size:56px">${name}</div><div style="font-weight:500;font-size:40px;color:#cfe0ee;margin-top:6px">${why}</div></div></div>`;
  return `<div id="c" style="width:1080px;height:1920px;box-sizing:border-box;padding:0 90px;display:flex;flex-direction:column;justify-content:center;gap:64px;
    font-family:${FONT};color:#fff;letter-spacing:-.02em;${CARD_BG}">
    <div style="font-weight:800;font-size:76px;line-height:1.08;text-align:center;margin-bottom:10px;text-wrap:balance">The usual ways to get sight-singing examples</div>
    ${row('A sight-reading book', 'The same examples every year')}
    ${row('Notation software', 'You write out every one yourself')}
    ${row('The whiteboard', 'Draw the staff, write it, erase it')}
    <div style="font-weight:800;font-size:64px;color:#ffd166;text-align:center;margin-top:20px">There’s a faster way.</div></div>`;
};
const compareHTML = () => {
  const Y = '<span style="color:#ffd166;font-weight:900">✓</span>', N = '<span style="color:#7f98ad;font-weight:700">✕</span>';
  const rows = [
    ['A new example every time', N, N, Y],
    ['Your key, range and parts', N, Y, Y],
    ['Ready in seconds', Y, N, Y],
    ['Change any note', N, Y, Y],
    ['Solfege under the notes', 'Some', 'By hand', Y],
    ['Plays it for your singers', N, Y, Y],
  ];
  const cell = (v, hi) => `<td style="text-align:center;font-size:${v.length > 3 && !v.startsWith('<') ? 32 : 54}px;font-weight:700;color:#cfe0ee;padding:26px 6px;${hi ? 'background:rgba(255,209,102,.12)' : ''}">${v}</td>`;
  return `<div id="c" style="width:1080px;height:1920px;box-sizing:border-box;padding:0 50px;display:flex;flex-direction:column;justify-content:center;gap:50px;
    font-family:${FONT};color:#fff;letter-spacing:-.02em;${CARD_BG}">
    <div style="font-weight:800;font-size:76px;text-align:center;line-height:1.08">How they compare</div>
    <table style="border-collapse:collapse;width:100%">
      <tr style="font-size:34px;font-weight:800;color:#cfe0ee"><td></td><td style="text-align:center;padding:0 6px 18px">Book</td><td style="text-align:center;padding:0 6px 18px">Notation<br>software</td>
        <td style="text-align:center;padding:18px 6px;color:#ffd166;background:rgba(255,209,102,.12);border-radius:24px 24px 0 0">Rehearsal</td></tr>
      ${rows.map(([label, ...v], i) => `<tr style="border-top:2px solid rgba(255,255,255,.1)"><td style="font-size:40px;font-weight:700;padding:26px 10px 26px 0;width:42%">${label}</td>${v.map((x, j) => cell(x, j === 2)).join('')}</tr>`).join('')}
    </table></div>`;
};

async function sightsing(browser) {
  const r = new Reel('sightsing');
  const view = { width: 960, height: 900 };
  const page = await newPage(browser, view, SCHOOL_DAY + '09:20:00', null, true);
  await page.goto(`${BASE}/`, { waitUntil: 'load' });
  await dismissModals(page);
  await page.evaluate(() => { if (typeof endTour === 'function') endTour(); }).catch(() => { });
  await page.getByText('Sight Reading', { exact: true }).click();
  await page.locator('[data-action="stage-max"]').click();
  await page.waitForTimeout(600);
  await page.locator('[data-sr="show"]').first().click();   // solfege under the notes
  await page.waitForTimeout(600);
  await clearToasts(page);
  const topCam = [0, 100, 960, 800];
  await r.use(page, topCam);

  // Hook: a fresh example on every click.
  r.caption('Still copying sight-singing from *the same book*?');
  await r.snap();
  r.hold(0.3);
  const nu = page.locator('[data-sr="new"]').first();
  await r.click(nu, { move: 0.35, wait: 350, after: 0.35 });
  for (let i = 0; i < 3; i++) await r.click(nu, { move: 0.12, wait: 350, after: 0.35 });

  r.htmlCard('usual', usualWaysHTML(), 3.3);

  // Settings: key and parts.
  r.caption('Pick your key, your range, *up to 3 parts*');
  await r.click(page.locator('[data-sr="settings"]').first(), { move: 0.4, wait: 500, after: 0.2 });
  const setCam = [440, 230, 520, 600];
  r.hold(0.4, setCam);
  const pick = (k, v) => r.click(page.locator(`select[data-k="${k}"]`), { move: 0.4, wait: 500, after: 0.5,
    act: async () => { await page.locator(`select[data-k="${k}"]`).selectOption(v); } });
  await pick('key', 'G');
  await pick('parts', '2');
  await r.click(page.locator('[data-sr="settings"]').first(), { move: 0.4, wait: 500, after: 0.2 });
  r.hold(0.4, [0, 230, 960, 670]);
  r.hold(1.0);

  // Build: tap solfege to write your own, then change a note.
  r.caption('Or write your own: *tap the solfege*');
  await r.click(page.locator('[data-sr="mode"][data-v="build"]'), { move: 0.45, wait: 500, after: 0.2, camAfter: [0, 230, 960, 670] });
  for (const d of [0, 1, 2, 3, 4, 2, 1, 0]) await r.click(page.locator(`[data-sr="bsyl"][data-d="${d}"]`), { move: 0.17, wait: 120, after: 0.12 });
  r.hold(0.5);
  r.caption('Change a note? *Click it, pick a new one*');
  await r.click(page.locator('.sr-staff .vf-stavenote').nth(4), { move: 0.5, wait: 250, after: 0.45 });
  await r.click(page.locator('[data-sr="bsyl"][data-d="7"]'), { move: 0.5, wait: 300, after: 1.0 });

  // Hear it and sing.
  r.caption('Solfege under the notes. *Press Play and sing.*');
  await r.click(page.locator('[data-sr="play"]').first(), { move: 0.5, wait: 100, after: 0.1, cam: topCam });
  const played = Date.now();
  r.cur = null;
  // It sounds the starting pitch, then waits about two seconds before the first note: keep the
  // pitch, cut the wait (off camera, so the sound cuts with it), then sing along.
  await r.burst(1300, topCam);
  await page.waitForTimeout(Math.max(0, 3550 - (Date.now() - played)));
  await r.burst(3000, topCam);
  await r.close(page);

  r.htmlCard('compare', compareHTML(), 4.6);
  await r.finish(browser, { line: 'Sight-singing in seconds:<br>make it, change it, sing it.', sub: 'Free for your classroom · works in the browser' });
}

// ---------- Reels 5–14 (marketing/reels-next.md). These are cut faster: a caption every 2 seconds or so.
// A big-text card (Reel 5's hook).
const bigCardHTML = lines => `<div id="c" style="width:1080px;height:1920px;box-sizing:border-box;padding:0 90px;display:flex;flex-direction:column;justify-content:center;align-items:center;gap:34px;
  text-align:center;font-family:${FONT};color:#fff;letter-spacing:-.025em;${CARD_BG}">${lines.map(([t, size, color]) => `<div style="font-weight:800;font-size:${size}px;line-height:1.05;color:${color || '#fff'}">${t}</div>`).join('')}</div>`;

// Open the Present screen on a school-day time, with the welcome and tour out of the way.
async function openApp(browser, view, time, profileDir, sound) {
  const page = await newPage(browser, view, time, profileDir, sound);
  await page.goto(`${BASE}/`, { waitUntil: 'load' });
  await dismissModals(page);
  await page.evaluate(() => { if (typeof endTour === 'function') endTour(); }).catch(() => { });
  await page.getByText('Resume schedule').click({ timeout: 1500 }).catch(() => { });
  await page.waitForTimeout(300);
  await clearToasts(page);
  return page;
}

// Reel 5: a sub plan for every period, in one click.
async function subplan(browser) {
  const r = new Reel('subplan');
  const view = { width: 1100, height: 860 };
  const page = await openApp(browser, view, '2026-12-09T05:45:00');
  // Made-up lesson notes, sub info, rosters and an announcement for today (sample data only).
  await page.evaluate(() => {
    const day = '2026-12-09';
    const notes = {
      Choir: 'Sing through “Shenandoah” mm. 1–24 twice. Sopranos and altos on the left risers.',
      Band: 'Concert B♭ scale and chorale. Then play through “Winter March” from letter A.',
      Orchestra: 'Tune with the drone. Play “Simple Gifts” twice; second time, watch the bowings at B.',
      'General Music': 'Clap the four rhythms on the board, then the rhythm worksheet in the blue folder.',
    };
    const names = ['Ava', 'Ben', 'Carlos', 'Dina', 'Eli', 'Fatima', 'Gus', 'Hana', 'Ivan', 'Jada', 'Kai', 'Lena'];
    S.classes.forEach((c, i) => { c.notes[day] = notes[c.name] || 'Review last week’s music.'; c.roster = names.slice(i, i + 8); });
    S.settings.subInfo = 'Take attendance on the computer by 8:10. Seating charts are in the top desk drawer.';
    S.events.push({ id: 'reel-sub-ev', kind: 'announcement', date: day, title: 'Winter concert dress rehearsal after school, 3:30' });
    window.print = () => { };   // the print window can't open in a headless browser; the page is shown in print layout instead
  });
  await page.getByRole('button', { name: 'Setup', exact: true }).click();
  await page.locator('.e-top .tabs [data-action="tab"][data-tab="planning"]').click();
  await page.locator('[data-action="plan-sub"][data-sub="notes"]').click();
  await page.waitForTimeout(500);
  await clearToasts(page);

  r.htmlCard('sick', bigCardHTML([['5:45 AM', 150, '#ffd166'], ['You’re sick.', 100], ['The sub plan isn’t written.', 64, '#cfe0ee']]), 1.9);

  await r.use(page);
  r.caption('Your lesson notes are *already here*');
  await r.snap();
  const nb = await page.locator('.notes-area').first().boundingBox();
  r.hold(0.25, [Math.round(nb.x - 24), Math.round(nb.y - 110), 640, 520]);
  r.hold(1.6);

  r.caption('Pick the day. *One click.*');
  const printBtn = page.locator('[data-action="print-sub"]');
  await printBtn.evaluate(el => el.scrollIntoView({ block: 'center' }));
  await r.snap();
  const pb = await printBtn.boundingBox();
  r.hold(0.4, [Math.max(0, Math.round(pb.x - 330)), Math.round(pb.y - 230), 640, 512]);
  await r.click(page.locator('#sub-date'), { move: 0.4, wait: 50, after: 0.25, act: async () => { } });
  await r.click(printBtn, { move: 0.35, wait: 200, after: 0.3 });

  // The sub plan, as it prints: shown in print layout and scrolled from top to bottom.
  await page.emulateMedia({ media: 'print' });
  const PW = 600, PH = 650;   // a narrow page, so the printed text reads at phone size
  await page.setViewportSize({ width: PW, height: 900 });
  await page.waitForTimeout(300);
  const H = Math.min(3200, await page.evaluate(() => document.getElementById('print-area').scrollHeight + 30));
  await page.setViewportSize({ width: PW, height: H });
  await page.waitForTimeout(300);
  await r.use(page, [0, 0, PW, PH]);
  r.caption('Every period: *warm-up, agenda, notes, roster*');
  await r.snap();
  r.hold(0.8);
  r.hold(3.6, [0, H - PH, PW, PH]);
  r.caption('Print it, or *save a PDF to email*');
  r.hold(1.5, [0, 0, PW, PH]);
  await page.context().close();

  await r.finish(browser, { line: 'A sub plan for every period,<br>in one click.', sub: 'Free for your classroom · works in the browser' });
}

// Reel 6: the classroom piano runs the choir warm-up.
async function warmups(browser) {
  const r = new Reel('warmups');
  const view = { width: 960, height: 860 };
  const page = await openApp(browser, view, SCHOOL_DAY + '08:02:00', null, true);
  await page.evaluate(() => A['wm-piano']());   // (off camera) at this width the Piano button sits in the ⋯ menu
  await page.waitForTimeout(900);
  const win = page.locator('#p-wins > .win[data-win]').last();
  await win.locator('[data-action="win-max"]').click();
  await page.waitForTimeout(700);
  if (!(await win.locator('.pq-staff').count())) await win.locator('[data-pn="seq-toggle"]').click();
  for (let i = 0; i < 2; i++) await win.locator('[data-pn="zoom"][data-d="1"]').click();   // bigger notes on the staff
  await page.waitForTimeout(700);
  await clearToasts(page);
  // Close on the middle of the keyboard (where the warm-up plays) and the staff under it.
  const kb = await win.locator('.pn-keys').boundingBox(), sb = await win.locator('.pq-staff').boundingBox();
  const W = 660, cx = sb.x + sb.width / 2, y0 = Math.round(kb.y - 40);
  const winCam = [Math.round(cx - W / 2), y0, W, Math.round(sb.y + sb.height + 70 - y0)];
  const ps = await win.locator('select[data-pn-k="pattern"]').boundingBox(), cr = await win.locator('.pn-chords').boundingBox();
  const seqCam = [Math.round(sb.x - 10), Math.round(sb.y - 60), 700, Math.round(ps.y + ps.height + 40 - (sb.y - 60))];
  const chordsCam = [Math.round(cr.x - 20), Math.round(cr.y - 30), 860, Math.round(sb.y + sb.height + 20 - (cr.y - 30))];
  await r.use(page, winCam);

  r.caption('Your choir warm\u2011up. *Hands-free.*');
  await r.snap();
  r.hold(0.35);
  await r.click(win.locator('[data-pn="seq-play"]'), { move: 0.4, wait: 100, after: 0.1 });
  r.cur = null;
  await r.burst(1900);
  r.caption('It *moves up a key* by itself');
  // Cut ahead to just before the key changes (at real speed, so the sound fits), so the wait doesn't drag.
  await page.waitForTimeout(1500);
  for (let i = 0; i < 30 && !/Key 2/.test(await win.locator('.pq-cnt').textContent()); i++) await r.burst(250);
  await r.burst(1300);
  await win.locator('[data-pn="seq-play"]').click();   // stop

  r.caption('*26 warm\u2011ups* to choose from');
  const pat = win.locator('select[data-pn-k="pattern"]');
  r.hold(0.3, seqCam);
  for (const name of ['Rossini 9-Note Scale', 'Zing-a-Mama'])
    await r.click(pat, { move: 0.3, wait: 350, after: 0.45, act: () => pat.selectOption({ label: name }) });
  // Hear one (and not three seconds of silence).
  await r.click(win.locator('[data-pn="seq-play"]'), { move: 0.35, wait: 100, after: 0.1 });
  await r.burst(1700);
  await win.locator('[data-pn="seq-play"]').click();   // stop

  r.caption('Or play it yourself: *chords in any key*');
  r.hold(0.3, chordsCam);
  const keySel = win.locator('select[data-pn-k="keyPc"]');
  await r.click(keySel, { move: 0.35, wait: 300, after: 0.3, act: () => keySel.selectOption('7') });
  for (const c of ['I', 'IV', 'V7', 'I'])
    await r.click(win.locator('[data-pn="chord"]', { hasText: new RegExp(`^${c}$`) }), { move: 0.25, wait: 90, after: 0.3 });

  r.caption('*Pin it* to your class');
  await r.click(win.locator('[data-action="win-pin"]'), { move: 0.4, wait: 900, after: 0.3, camAfter: [0, 0, ...Object.values(view)] });
  r.hold(1.2);
  await r.close(page);

  await r.finish(browser, { line: 'A classroom piano that runs<br>your choir warm-up for you.', sub: 'Free for your classroom · works in the browser' });
}

// Reel 7: a theory worksheet with A and B versions and an answer key.
async function worksheet(browser) {
  const r = new Reel('worksheet');
  const view = { width: 1100, height: 900 };
  const page = await newPage(browser, view);
  await page.goto(`${BASE}/worksheet-builder.html`, { waitUntil: 'load' });
  await page.waitForTimeout(800);
  await page.locator('input[data-s="title"]').fill('Note names and dynamics');
  await page.evaluate(() => { window.print = () => { }; });
  await r.use(page, [0, 60, 560, 600]);

  r.caption('A theory worksheet in *seconds*');
  await r.snap();
  r.hold(0.3);
  await r.click(page.locator('.wb-group[data-grp="Notes and keys"] summary'), { move: 0.35, wait: 250, after: 0.15 });
  const qCam = [290, 85, 790, 640];
  await r.click(page.locator('[data-a="add"][data-gen="noteNames"]'), { move: 0.35, wait: 600, after: 0.2, camAfter: qCam });
  r.caption('The questions are made for you, *answers too*');
  r.hold(1.8);
  r.caption('Ledger lines? New set? *One click.*');
  r.hold(0.25, [0, 85, 820, 660]);
  await r.click(page.locator('label', { hasText: 'Ledger lines' }).locator('input'), { move: 0.4, wait: 500, after: 0.6 });
  await r.click(page.locator('[data-a="resample"]'), { move: 0.4, wait: 400, after: 0.7 });
  await page.locator('[data-a="cust-done"]').click();

  r.caption('Your own question? *It fills in the wrong answers.*');
  await r.click(page.locator('[data-a="add-own"]'), { move: 0.4, wait: 500, after: 0.1 });
  const own = page.locator('textarea[data-s="prompt"]').last(), fill = page.locator('[data-a="suggest"]').last();
  await fill.evaluate(el => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(200);
  await r.snap();
  const ob = await own.boundingBox(), fb = await fill.boundingBox();
  r.hold(0.3, [Math.round(ob.x - 20), Math.round(ob.y - 50), 640, Math.round(fb.y + fb.height + 30 - (ob.y - 50))]);
  await r.typeIn(own, 'Which dynamic means loud?', { step: 0.06, chunk: 5 });
  await r.typeIn(page.locator('input[data-s="option"][data-j="0"]').last(), 'forte', { step: 0.06, chunk: 5 });
  // The wrong answers are picked at random. Try fixed shuffles (off camera) until they're ones a teacher
  // would expect next to forte, so every run shows the same thing.
  const opts = page.locator('input[data-s="option"]');
  await r.click(fill, { move: 0.4, wait: 300, after: 1.5, act: async () => {
    for (let seed = 1; seed < 60; seed++) {
      for (const o of await opts.all()) if (await o.inputValue() !== 'forte') await o.fill('');
      await page.evaluate(s => { let a = s * 2654435761 >>> 0; Math.random = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }, seed);
      await fill.click();
      const v = await opts.evaluateAll(a => a.map(x => x.value));
      if (v.includes('piano') && v.some(x => x.startsWith('mezzo')) && v.every(x => !/^s|rinf|issimo$/.test(x) || x === 'fortissimo')) break;
    }
  } });
  await page.locator('[data-a="own-done"]').last().click();

  r.caption('*A and B versions*, answer key included');
  await r.click(page.locator('[data-a="print"]'), { move: 0.45, wait: 900, after: 0.2, camAfter: [120, 20, 860, 760] });
  const ab = page.locator('select[data-p="ab"]');
  await r.click(ab, { move: 0.4, wait: 800, after: 0.5, act: () => ab.selectOption({ index: 1 }) });
  r.cur = null;
  // Page through the preview: Version B, then the answer key.
  const pageCam = [150, 235, 620, 600];
  for (const i of [1, 2]) {
    await page.evaluate(n => { const pg = document.querySelectorAll('.wsp-page')[n]; pg.closest('.wb-overlay').scrollTop = pg.offsetTop - 240; }, i);
    await page.waitForTimeout(250);
    await r.snap();
    r.hold(0.3, pageCam);
    r.hold(i === 2 ? 1.5 : 1.1);
  }
  await page.context().close();

  await r.finish(browser, { line: 'Theory worksheets in seconds,<br>with A and B versions and an answer key.', sub: 'Free for your classroom · works in the browser' });
}

// Reel 10: sectionals with score practice. Uses marketing/sample-chorale.musicxml, an original
// eight-bar SATB chorale written for this reel (so there's no copyright question).
async function sectionals(browser) {
  const file = path.join(here, 'sample-chorale.musicxml');
  const r = new Reel('sectionals');
  const view = { width: 960, height: 1000 };
  const page = await openApp(browser, view, SCHOOL_DAY + '08:05:00', path.join(OUT, 'profile'), true);
  await page.getByText('Score Practice', { exact: true }).click();
  await page.locator('[data-action="stage-max"]').click();
  await page.waitForTimeout(800);
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.locator('[data-sp="addscore"]:visible').last().click()]);
  await fc.setFiles(file);
  const play = page.locator('[data-sp="play"]:visible').first();
  await play.waitFor({ timeout: 20000 });
  await page.locator('[data-sp="zoom"]').nth(1).click();
  await page.locator('[data-sp="zoom"]').nth(1).click();
  await page.waitForTimeout(1200);
  await clearToasts(page);
  const meas = page.locator('.sp-score .vf-measure');   // on one line: soprano m1–8, then alto, tenor, bass
  const sysBox = async () => {   // (before solfege, all eight measures are on one line)
    const m1 = await meas.nth(0).boundingBox(), bass = await meas.nth(24).boundingBox();
    return [Math.round(m1.y - 60), Math.round(bass.y + bass.height + 30)];
  };
  const mixer = page.locator('[data-sp="focus"][data-i="1"]');
  const solB = await page.locator('[data-sp="lbl"][data-v="solfege"]').boundingBox();
  const [, bot0] = await sysBox();
  // The left half: the Show row (Solfege), the voice mixer (Alto's Focus) and the first measures.
  const y0 = Math.round(solB.y - 40);
  const topCam = [0, y0, 620, bot0 + 40 - y0];
  await r.use(page, topCam);

  r.caption('Altos, *this one’s for you.*');
  await r.snap();
  r.hold(0.3);
  await r.click(mixer, { move: 0.4, wait: 400, after: 0.9 });
  r.caption('Solfege for *just their part*');
  await r.click(page.locator('[data-sp="lbl"][data-v="solfege"]'), { move: 0.4, wait: 600, after: 1.2 });

  r.caption('*Starting pitches* for every section');
  await r.click(page.locator('[data-sp="pitch"][data-w="order"]'), { move: 0.4, wait: 500, after: 1.4 });

  // Loop the last four measures on the first line of music (with solfege on, the score wraps).
  const sop = await meas.evaluateAll(els => els.slice(0, 8).map(e => { const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; }));
  const last = sop.reduce((k, m, i) => (Math.abs(m[1] - sop[0][1]) < 60 ? i : k), 0), first = Math.max(0, last - 3);
  r.caption(`Drill *just measures ${first + 1}–${last + 1}*`);
  // Click by position: the score's drawing layer sits on top of the measures.
  const at = async (n, shift) => {
    const b = await meas.nth(n).boundingBox();
    if (shift) await page.keyboard.down('Shift');
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    if (shift) await page.keyboard.up('Shift');
  };
  await r.click(meas.nth(first), { move: 0.4, wait: 200, after: 0.25, act: () => at(first) });
  await r.click(meas.nth(last), { move: 0.35, wait: 300, after: 0.3, act: () => at(last, true) });
  await r.click(page.locator('[data-sp="loop"]:visible').first(), { move: 0.4, wait: 400, after: 0.5 });

  r.caption('Start slow. *It speeds up each time.*');
  await page.locator('[data-sp="settings"]:visible').first().click();
  await page.locator('input[data-spk="speedOn"]').check();
  await page.locator('[data-sp="settings"]:visible').first().click();
  await page.waitForTimeout(400);
  await r.snap();
  r.hold(0.5, await r.around(page.locator('[data-sp="tempo-edit"]').first(), { pad: 40, aspect: 1.5, minW: 380 }));
  r.hold(0.6);
  await r.click(play, { move: 0.4, wait: 150, after: 0.1 });
  r.cur = null;
  // Cut past the count-in (and the piano sounds loading, in a fresh profile): wait until the playhead
  // has moved on from where it started. By then the score has scrolled to the loop too.
  const phX = () => page.evaluate(() => { const p = document.querySelector('.sp-ph'); return p && !p.hidden ? Math.round(p.getBoundingClientRect().x) : null; });
  const x0 = await phX();
  for (let i = 0; i < 80 && (await phX()) === x0; i++) await page.waitForTimeout(250);
  await page.waitForTimeout(300);
  // Those measures, close up, while it plays.
  const mA = await meas.nth(first).boundingBox(), mB = await meas.nth(last).boundingBox();
  // The bass staff of the same measure: the lowest measure box straight below it, on the same line of music.
  const bottom = await meas.evaluateAll((els, b) => Math.max(...els.map(e => e.getBoundingClientRect())
    .filter(q => Math.abs(q.x - b.x) < 6 && q.y >= b.y - 5 && q.y < b.y + 420).map(q => q.bottom)), mB);
  const top = Math.round(Math.min(mA.y, mB.y) - 50), bot = Math.round(bottom + 25);
  const loopCam = [Math.round(mA.x - 40), top, Math.round(mB.x + mB.width - mA.x + 70), bot - top];
  await r.snap();
  r.hold(0.3, loopCam);
  await r.burst(4200);
  await r.close(page);

  await r.finish(browser, { line: 'Sectionals without an accompanist:<br>focus a part, loop it, speed it up.', sub: 'Free for your classroom · works in the browser' });
}

// ---------- Problem reels: one for each "Everyday headaches, solved" item on the website (site/index.html).
// Each opens on the teacher's problem, then shows Rehearsal fixing it. Slower than Reels 5–10: every
// caption stays up about 2.5–3 seconds, and each click's result stays on screen before the next one.
// No music is baked in (add it in Instagram when posting); the app's own sound is, where it makes one.
const hookHTML = text => bigCardHTML([['Sound familiar?', 46, '#ffd166'], [text.replace(/\*(.+?)\*/g, '<span style="color:#ffd166">$1</span>'), 96]]);
const HOOK = 3.0;
const FREE = 'Free for your classroom · works in the browser';

// "Tired of spending an hour making a music worksheet?"
async function problemWorksheet(browser) {
  const r = new Reel('problem-worksheet');
  const view = { width: 1100, height: 900 };
  const page = await newPage(browser, view);
  await page.goto(`${BASE}/worksheet-builder.html`, { waitUntil: 'load' });
  await page.waitForTimeout(800);
  await page.evaluate(() => { window.print = () => { }; });
  r.htmlCard('hook', hookHTML('Spending *an hour* making one music worksheet?'), HOOK);
  await r.use(page, [0, 60, 560, 600]);

  r.caption('Start from *25 ready-made worksheets*');
  await r.snap();
  r.hold(0.5);
  await r.click(page.locator('[data-a="add-tab"][data-t="st"]'), { move: 0.5, wait: 400, after: 1.9 });
  const starter = page.locator('[data-a="starter"][data-k="treble-notes"]');
  await r.click(page.locator('details', { has: starter }).locator('summary').first(), { move: 0.45, wait: 300, after: 0.8 });
  r.caption('Open one. *Every answer is already made.*');
  await r.click(starter, { move: 0.5, wait: 900, after: 0.4, camAfter: [290, 60, 790, 700] });
  r.hold(2.3);

  r.caption('Your own question? *It fills in the wrong answers.*');
  await page.locator('[data-a="add-tab"][data-t="q"]').click();
  await r.click(page.locator('[data-a="add-own"]'), { move: 0.5, wait: 500, after: 0.2, camAfter: [0, 60, 560, 600] });
  const own = page.locator('textarea[data-s="prompt"]').last(), fill = page.locator('[data-a="suggest"]').last();
  await fill.evaluate(el => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(200);
  await r.snap();
  const ob = await own.boundingBox(), fb = await fill.boundingBox();
  r.hold(0.4, [Math.round(ob.x - 20), Math.round(ob.y - 50), 640, Math.round(fb.y + fb.height + 30 - (ob.y - 50))]);
  await r.typeIn(own, 'Which dynamic means loud?', { step: 0.08, chunk: 4 });
  await r.typeIn(page.locator('input[data-s="option"][data-j="0"]').last(), 'forte', { step: 0.08, chunk: 5 });
  // The wrong answers are random: try fixed shuffles (off camera) until they're ones a teacher would expect.
  const opts = page.locator('input[data-s="option"]');
  await r.click(fill, { move: 0.5, wait: 300, after: 2.4, act: async () => {
    for (let seed = 1; seed < 60; seed++) {
      for (const o of await opts.all()) if (await o.inputValue() !== 'forte') await o.fill('');
      await page.evaluate(s => { let a = s * 2654435761 >>> 0; Math.random = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }, seed);
      await fill.click();
      const v = await opts.evaluateAll(a => a.map(x => x.value));
      if (v.includes('piano') && v.some(x => x.startsWith('mezzo')) && v.every(x => !/^s|rinf|issimo$/.test(x) || x === 'fortissimo')) break;
    }
  } });
  await page.locator('[data-a="own-done"]').last().click();

  r.caption('Print *Versions A and B*, answer key included');
  await r.click(page.locator('[data-a="print"]'), { move: 0.5, wait: 900, after: 0.4, camAfter: [120, 20, 860, 760] });
  const ab = page.locator('select[data-p="ab"]');
  await r.click(ab, { move: 0.5, wait: 800, after: 0.8, act: () => ab.selectOption({ index: 1 }) });
  r.cur = null;
  // Page through the preview: the first page of Version B, then the answer key.
  const pageCam = [150, 235, 620, 600];
  for (const [label, hold] of [[/Version B/, 2.0], [/Answer key/i, 2.6]]) {
    await page.evaluate(src => {
      const re = new RegExp(src.s, src.f);
      const pg = [...document.querySelectorAll('.wsp-page')].find(p => re.test(p.textContent));
      if (pg) pg.closest('.wb-overlay').scrollTop = pg.offsetTop - 240;
    }, { s: label.source, f: label.flags });
    await page.waitForTimeout(300);
    await r.snap();
    r.hold(0.4, pageCam);
    r.hold(hold);
  }
  await page.context().close();
  await r.finish(browser, { line: 'Music worksheets in minutes, not an hour:<br>A and B versions and an answer key.', sub: FREE });
}

// "Five minutes between classes isn't enough to reset your screen."
async function problemBells(browser) {
  const r = new Reel('problem-bells');
  const view = { width: 1280, height: 800 };
  const full = [0, 0, 1280, 800];
  const page = await openApp(browser, view, SCHOOL_DAY + '09:44:50');
  r.htmlCard('hook', hookHTML('Five minutes between classes *isn’t enough* to reset your screen?'), HOOK);
  await r.use(page, [0, 0, 820, 700]);

  r.caption('Enter your bell schedule *once*…');
  await r.snap();
  r.hold(2.6);
  // Wait for the bell (9:45:00), then show the screen after it.
  while (await page.evaluate(() => new Date().getMinutes() === 44)) await sleep(100);
  await sleep(1500);
  await clearToasts(page);
  await r.snap();
  r.caption('…at the bell, *a calm countdown* to the next class');
  r.hold(0.5, full);
  r.hold(2.6);

  // Period 3 (9:50): already set up.
  await page.clock.setSystemTime(new Date(SCHOOL_DAY + '09:50:30'));
  await page.waitForTimeout(1500);
  await clearToasts(page);
  await r.snap();
  r.caption('Then it *switches classes by itself*, all set up');
  r.hold(0.5, [0, 0, 820, 760]);
  r.hold(2.6);
  await page.context().close();

  // Out sick: the sub plan (made-up notes for tomorrow).
  const sub = await openApp(browser, { width: 1100, height: 860 }, '2026-12-09T05:45:00');
  await sub.evaluate(() => {
    const day = '2026-12-09';
    const notes = {
      Choir: 'Sing through “Shenandoah” mm. 1–24 twice. Sopranos and altos on the left risers.',
      Band: 'Concert B♭ scale and chorale. Then play through “Winter March” from letter A.',
      Orchestra: 'Tune with the drone. Play “Simple Gifts” twice; second time, watch the bowings at B.',
      'General Music': 'Clap the four rhythms on the board, then the rhythm worksheet in the blue folder.',
    };
    const names = ['Ava', 'Ben', 'Carlos', 'Dina', 'Eli', 'Fatima', 'Gus', 'Hana', 'Ivan', 'Jada', 'Kai', 'Lena'];
    S.classes.forEach((c, i) => { c.notes[day] = notes[c.name] || 'Review last week’s music.'; c.roster = names.slice(i, i + 8); });
    S.settings.subInfo = 'Take attendance on the computer by 8:10. Seating charts are in the top desk drawer.';
    window.print = () => { };
  });
  await sub.getByRole('button', { name: 'Setup', exact: true }).click();
  await sub.locator('.e-top .tabs [data-action="tab"][data-tab="planning"]').click();
  await sub.locator('[data-action="plan-sub"][data-sub="notes"]').click();
  await sub.waitForTimeout(500);
  await clearToasts(sub);
  const printBtn = sub.locator('[data-action="print-sub"]');
  await printBtn.evaluate(el => el.scrollIntoView({ block: 'center' }));
  await r.use(sub);
  await r.snap();
  const pb = await printBtn.boundingBox();
  r.caption('Out sick? *Your sub plan prints in one click.*');
  r.hold(0.4, [Math.max(0, Math.round(pb.x - 330)), Math.round(pb.y - 230), 640, 512]);
  r.hold(0.6);
  await r.click(printBtn, { move: 0.5, wait: 200, after: 0.4 });
  await sub.emulateMedia({ media: 'print' });
  const PW = 600, PH = 650;
  await sub.setViewportSize({ width: PW, height: 900 });
  await sub.waitForTimeout(300);
  const H = Math.min(3200, await sub.evaluate(() => document.getElementById('print-area').scrollHeight + 30));
  await sub.setViewportSize({ width: PW, height: H });
  await sub.waitForTimeout(300);
  await r.use(sub, [0, 0, PW, PH]);
  r.caption('Every period: *agenda, notes and roster*');
  await r.snap();
  r.hold(1.2);
  r.hold(4.0, [0, H - PH, PW, PH]);
  await sub.context().close();
  await r.finish(browser, { line: 'Your bell schedule runs the screen,<br>and the sub plan writes itself.', sub: FREE });
}

// "Hard to listen when you're stuck plunking parts at the piano?"
async function problemParts(browser) {
  const file = path.join(here, 'sample-chorale.musicxml');
  const r = new Reel('problem-parts');
  const view = { width: 960, height: 1000 };
  const page = await openApp(browser, view, SCHOOL_DAY + '08:05:00', path.join(OUT, 'profile'), true);
  await page.getByText('Score Practice', { exact: true }).click();
  await page.locator('[data-action="stage-max"]').click();
  await page.waitForTimeout(800);
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.locator('[data-sp="addscore"]:visible').last().click()]);
  await fc.setFiles(file);
  const play = page.locator('[data-sp="play"]:visible').first();
  await play.waitFor({ timeout: 20000 });
  await page.locator('[data-sp="zoom"]').nth(1).click();
  await page.locator('[data-sp="zoom"]').nth(1).click();
  await page.waitForTimeout(1200);
  await clearToasts(page);
  const meas = page.locator('.sp-score .vf-measure');
  const m1 = await meas.nth(0).boundingBox(), bass0 = await meas.nth(24).boundingBox();
  const solB = await page.locator('[data-sp="lbl"][data-v="solfege"]').boundingBox();
  const y0 = Math.round(solB.y - 40);
  const topCam = [0, y0, 620, Math.round(bass0.y + bass0.height + 70) - y0];
  r.htmlCard('hook', hookHTML('Stuck *plunking parts* at the piano?'), HOOK);
  await r.use(page, topCam);

  r.caption('Drop in your score. *Turn up the altos.*');
  await r.snap();
  r.hold(0.6);
  await r.click(page.locator('[data-sp="focus"][data-i="1"]'), { move: 0.5, wait: 400, after: 1.7 });
  r.caption('Solfege *right under their notes*');
  await r.click(page.locator('[data-sp="lbl"][data-v="solfege"]'), { move: 0.5, wait: 600, after: 2.0 });

  // Loop the last four measures on the first line of music (with solfege on, the score wraps).
  const sop = await meas.evaluateAll(els => els.slice(0, 8).map(e => { const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; }));
  const last = sop.reduce((k, m, i) => (Math.abs(m[1] - sop[0][1]) < 60 ? i : k), 0), first = Math.max(0, last - 3);
  r.caption('Loop *just the tricky bars*');
  const at = async (n, shift) => {   // by position: the score's drawing layer sits on top of the measures
    const b = await meas.nth(n).boundingBox();
    if (shift) await page.keyboard.down('Shift');
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    if (shift) await page.keyboard.up('Shift');
  };
  await r.click(meas.nth(first), { move: 0.5, wait: 200, after: 0.4, act: () => at(first) });
  await r.click(meas.nth(last), { move: 0.45, wait: 300, after: 0.5, act: () => at(last, true) });
  await r.click(page.locator('[data-sp="loop"]:visible').first(), { move: 0.5, wait: 400, after: 1.2 });

  r.caption('Press play. *It speeds up each time through.*');
  await page.locator('[data-sp="settings"]:visible').first().click();
  await page.locator('input[data-spk="speedOn"]').check();
  await page.locator('[data-sp="settings"]:visible').first().click();
  await page.waitForTimeout(400);
  await r.snap();
  r.hold(0.5, await r.around(page.locator('[data-sp="tempo-edit"]').first(), { pad: 40, aspect: 1.5, minW: 380 }));
  r.hold(1.0);
  await r.click(play, { move: 0.5, wait: 150, after: 0.1 });
  r.cur = null;
  // Cut past the count-in (and the piano sounds loading): wait until the playhead has moved on.
  const phX = () => page.evaluate(() => { const p = document.querySelector('.sp-ph'); return p && !p.hidden ? Math.round(p.getBoundingClientRect().x) : null; });
  const x0 = await phX();
  for (let i = 0; i < 80 && (await phX()) === x0; i++) await page.waitForTimeout(250);
  await page.waitForTimeout(300);
  r.caption('You walk the room *and listen*');
  const mA = await meas.nth(first).boundingBox(), mB = await meas.nth(last).boundingBox();
  const bottom = await meas.evaluateAll((els, b) => Math.max(...els.map(e => e.getBoundingClientRect())
    .filter(q => Math.abs(q.x - b.x) < 6 && q.y >= b.y - 5 && q.y < b.y + 420).map(q => q.bottom)), mB);
  const top = Math.round(Math.min(mA.y, mB.y) - 50), bot = Math.round(bottom + 25);
  await r.snap();
  r.hold(0.3, [Math.round(mA.x - 40), top, Math.round(mB.x + mB.width - mA.x + 70), bot - top]);
  await r.burst(5500);
  await r.close(page);

  // Warm-ups that play themselves (the classroom piano).
  const wp = await openApp(browser, { width: 960, height: 860 }, SCHOOL_DAY + '08:02:00', null, true);
  await wp.evaluate(() => A['wm-piano']());
  await wp.waitForTimeout(900);
  const win = wp.locator('#p-wins > .win[data-win]').last();
  await win.locator('[data-action="win-max"]').click();
  await wp.waitForTimeout(700);
  if (!(await win.locator('.pq-staff').count())) await win.locator('[data-pn="seq-toggle"]').click();
  for (let i = 0; i < 2; i++) await win.locator('[data-pn="zoom"][data-d="1"]').click();
  await wp.waitForTimeout(700);
  await clearToasts(wp);
  const kb = await win.locator('.pn-keys').boundingBox(), sb = await win.locator('.pq-staff').boundingBox();
  const W = 660, cx = sb.x + sb.width / 2, wy = Math.round(kb.y - 40);
  await r.use(wp, [Math.round(cx - W / 2), wy, W, Math.round(sb.y + sb.height + 70 - wy)]);
  r.caption('Warm-ups that *play themselves*');
  await r.snap();
  r.hold(0.6);
  await r.click(win.locator('[data-pn="seq-play"]'), { move: 0.5, wait: 100, after: 0.1 });
  r.cur = null;
  await r.burst(3000);
  r.caption('…and *move up a key* on their own');
  await wp.waitForTimeout(1200);
  for (let i = 0; i < 30 && !/Key 2/.test(await win.locator('.pq-cnt').textContent()); i++) await r.burst(250);
  await r.burst(2200);
  await win.locator('[data-pn="seq-play"]').click();
  await r.close(wp);
  await r.finish(browser, { line: 'Sectionals and warm-ups without<br>an accompanist: you get to listen.', sub: FREE });
}

// "Stop jumping between four apps just to run rehearsal."
async function problemApps(browser) {
  const r = new Reel('problem-apps');
  const view = { width: 1280, height: 800 };
  const full = [0, 0, 1280, 800];
  const page = await openApp(browser, view, SCHOOL_DAY + '09:50:30', null, true);
  const win = () => page.locator('#p-wins > .win[data-win]').last();
  r.htmlCard('hook', hookHTML('Jumping between *four apps* just to run rehearsal?'), HOOK);
  await r.use(page, full);

  r.caption('Tuner and drone, *one click*');
  await r.snap();
  r.hold(0.5);
  await r.click(page.getByRole('button', { name: 'Tuner & drone', exact: true }), { move: 0.5, wait: 900, after: 0.3 });
  const tcam = await r.around(win(), { pad: 10, aspect: 1.0 });
  r.hold(0.5, tcam);
  await r.click(win().locator('.dr-play'), { move: 0.5, wait: 100, after: 0.1 });
  r.cur = null;
  await r.burst(2600, tcam);
  await win().locator('.dr-play').click();   // stop the drone

  r.caption('A metronome *the back row can see*');
  await r.click(page.getByRole('button', { name: 'Metronome', exact: true }), { move: 0.5, wait: 900, after: 0.2, camAfter: full });
  const mw = win();
  const mcam = await r.around(mw, { pad: 16, aspect: 1.05 });
  r.hold(0.5, mcam);
  await r.click(mw.getByRole('button', { name: 'Start', exact: true }), { move: 0.4, wait: 150, after: 0.1 });
  r.cur = null;
  await r.burst(3000, mcam);
  await mw.getByRole('button', { name: 'Stop', exact: true }).click().catch(() => { });

  r.caption('A recorder and *a music-staff board*');
  r.hold(0.4, full);
  await r.click(page.getByRole('button', { name: 'Recorder', exact: true }), { move: 0.5, wait: 700, after: 0.9 });
  await r.click(page.getByRole('button', { name: 'Board', exact: true }), { move: 0.45, wait: 700, after: 1.0 });
  r.caption('*All on one screen*');
  await r.click(page.locator('[data-dock-id="window"]'), { move: 0.5, wait: 400, after: 0.4 });
  await r.click(page.locator('.wm-tile[data-action="win-tile"]').first(), { move: 0.5, wait: 1100, after: 2.2 });

  r.caption('And *draw right on top of it*');
  await r.click(page.locator('[data-dock-id="annotate"]'), { move: 0.5, wait: 400, after: 0.3 });
  // Circle the metronome's tempo the way a hand would: a slightly lopsided loop that overshoots where
  // it started, quick in the middle and slower at the ends (a straight-line check looked fake).
  const metWin = page.locator('#p-wins > .win[data-win]', { has: page.getByRole('button', { name: 'Count-off' }) }).first();
  const tempo = await metWin.evaluate(w => {
    const el = [...w.querySelectorAll('*')].find(e => e.children.length === 0 && e.textContent.trim() === '100' && e.getBoundingClientRect().width > 0);
    const b = el.getBoundingClientRect(); return [b.x, b.y, b.width, b.height];
  });
  const cx = tempo[0] + tempo[2] / 2, cy = tempo[1] + tempo[3] / 2, rx = tempo[2] / 2 + 34, ry = tempo[3] / 2 + 20;
  const N = 46, pts = [];   // starts just below the number, on plain space: a press on a button would not draw
  for (let i = 0; i <= N; i++) {
    const u = i / N, e = u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u);   // ease in and out
    const th = Math.PI * 0.6 + e * 2 * Math.PI * 1.12, grow = 1 + 0.07 * e;
    const wob = 1 + 0.035 * Math.sin(3 * th + 0.8) + 0.02 * Math.sin(5 * th + 2.1);
    pts.push([cx + rx * grow * wob * Math.cos(th) + 3 * e, cy + ry * grow * wob * Math.sin(th) - 2 * e]);
  }
  const drawCam = await r.around(metWin, { pad: 30, aspect: 1.05 });
  await page.mouse.move(...pts[0]);
  r.push(0.5, { cam: drawCam, cur1: pts[0] });
  await page.mouse.down();
  for (let i = 1; i < pts.length; i += 3) {
    for (let j = i; j < Math.min(i + 3, pts.length); j++) await page.mouse.move(...pts[j]);
    await r.snap();
    r.push(0.05, { cur1: pts[Math.min(i + 2, pts.length - 1)] });
  }
  await page.mouse.up();
  await r.snap();
  r.hold(2.4);
  await r.close(page);
  await r.finish(browser, { line: 'Tuner, drone, metronome, recorder<br>and board in one free screen.', sub: FREE });
}

// "Hard to get students practicing the right notes at home?"
async function problemHome(browser) {
  const r = new Reel('problem-home');
  const view = { width: 430, height: 900 };
  const page = await newPage(browser, view, SCHOOL_DAY + '16:40:00', null, true);
  await page.goto(`${BASE}/hw.html?demo=1`, { waitUntil: 'load' });
  await page.waitForTimeout(800);
  await page.locator('[data-demo-stu="0"]').click();
  await page.waitForTimeout(1500);
  const practice = page.getByText('Practice tracks', { exact: true });
  await practice.evaluate(el => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(300);
  r.htmlCard('hook', hookHTML('Students practicing *the wrong notes* at home?'), HOOK);
  const pb = await practice.boundingBox();
  await r.use(page, [0, Math.round(pb.y - 300), 430, 520]);   // phone screens up close, so they read on a phone

  r.caption('Post *practice tracks* for your class');
  await r.snap();
  r.hold(0.6);
  await r.click(practice, { move: 0.5, wait: 700, after: 0.5, camAfter: [0, 0, 430, 520] });
  await r.click(page.locator('[data-open-track]').first(), { move: 0.5, wait: 2200, after: 1.4, camAfter: [0, 290, 430, 540] });

  r.caption('They pick *their part*; the rest play softly');
  const part = page.locator('select').filter({ hasText: 'Bass' }).first();
  await r.click(part, { move: 0.5, wait: 600, after: 1.4, act: () => part.selectOption({ label: 'Bass' }) });
  const playBtn = page.locator('[data-sp="play"]').first();
  r.caption('…and *hear the right notes*, every time');
  await r.click(playBtn, { move: 0.5, wait: 150, after: 0.1 });
  r.cur = null;
  await page.waitForTimeout(300);
  await r.burst(5000);
  await playBtn.click().catch(() => { });

  r.caption('Plus *fun drills* on any phone or Chromebook');
  await page.getByText('← Practice tracks').click().catch(() => { });
  await page.getByText('← All assignments').click().catch(() => { });
  await page.waitForTimeout(600);
  const rush = page.getByText('Rhythm Rush', { exact: true });
  await rush.evaluate(el => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(300);
  await r.snap();
  const rb = await rush.boundingBox();
  r.hold(0.8, [0, Math.round(rb.y - 260), 430, 520]);
  await r.click(rush, { move: 0.5, wait: 2200, after: 2.6, camAfter: [0, 220, 430, 560] });
  await r.close(page);
  await r.finish(browser, { line: 'Practice tracks and games<br>students can use at home.', sub: 'Students are always free · no student email needed' });
}

// "Grading 100 recordings shouldn't take your whole weekend."
async function problemGrading(browser) {
  const r = new Reel('problem-grading');
  const view = { width: 760, height: 940 };   // narrow, so the scores read large on a phone
  const page = await newPage(browser, view, SCHOOL_DAY + '15:40:00');
  await page.goto(`${BASE}/?demo=1`, { waitUntil: 'load' });
  await dismissModals(page);
  const root = await openTeacherHomework(page);
  const toAssignments = async () => {
    await root.locator('[data-hwt="subtab"][data-subtab="assignments"]').click();
    await page.waitForTimeout(600);
    await clearToasts(page);
  };
  await toAssignments();
  const card = t => root.locator('.hwt-asgn-card', { hasText: t }).first();
  await card('Vocal Part Check-In').evaluate(el => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(300);
  r.htmlCard('hook', hookHTML('Grading 100 recordings *all weekend?*'), HOOK);
  await r.use(page, await r.around(card('Vocal Part Check-In'), { pad: 30, aspect: 1.2 }));

  r.caption('Every recording is *scored for you*');
  await r.snap();
  r.hold(0.5);
  await r.click(card('Vocal Part Check-In').locator('[data-hwt="review-asgn"]'), { move: 0.5, wait: 1000, after: 0.3 });
  r.hold(0.5, await r.around(root.locator('table').first(), { pad: 16, aspect: 1.0 }));
  r.hold(1.6);

  r.caption('*Rhythm and pitch*, scored separately');
  await r.click(page.locator('[data-hwt="open-sub"][data-stu="stu_maya"]').first(), { move: 0.5, wait: 1200, after: 0.3 });
  const stats = page.getByText('Effective Grade').first();
  const sb = await stats.boundingBox();
  r.hold(0.5, [Math.max(0, Math.round(sb.x - 24)), Math.round(sb.y - 90), 700, 600]);
  r.hold(2.2);

  r.caption('See *every note*, on time or not');
  await page.locator('[data-hwt="sub-close"]').last().click();
  await toAssignments();
  await card('Rhythm Tap Drill').locator('[data-hwt="review-asgn"]').click();
  await page.waitForTimeout(900);
  await page.locator('[data-hwt="open-sub"]').first().click();
  await page.waitForTimeout(1500);
  const music = page.getByText('On the music:').first();
  const mb = await music.boundingBox();
  await r.snap();
  r.hold(0.5, [Math.max(0, Math.round(mb.x - 24)), Math.round(mb.y - 80), 640, 360]);
  r.hold(2.3);

  r.caption('You always have *the final word*');
  const ov = page.locator('[data-hwt-input="sub-override"]').last();
  await ov.evaluate(el => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(300);
  await r.snap();
  const ovb = await ov.boundingBox();
  r.hold(0.5, [Math.max(0, Math.round(ovb.x - 24)), Math.round(ovb.y - 50), 620, 340]);
  await r.typeIn(ov, '90', { step: 0.15, chunk: 1 });
  await r.click(page.locator('[data-hwt="sub-chip"]').first(), { move: 0.5, wait: 300, after: 1.6 });
  await page.locator('[data-hwt="sub-close"]').last().click();

  r.caption('Set how strict it is with *simple sliders*');
  await toAssignments();
  await card('Rhythm Tap Drill').locator('[data-hwt="edit-asgn"]').click();
  await page.waitForTimeout(1000);
  const box = page.locator('.hwt-strict-box'), slider = page.locator('[data-hwt-input="strict-rhythm"]');
  await box.evaluate(el => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(300);
  await r.snap();
  const bb = await box.boundingBox();
  r.hold(0.5, [Math.max(0, Math.round(bb.x - 24)), Math.round(bb.y - 200), 600, 520]);
  // (Advanced Grading Settings is folded away: open it.)
  await r.click(box.locator('summary'), { move: 0.5, wait: 500, after: 0.4, act: async () => {
    await box.locator('summary').click();
    await page.waitForTimeout(300);
    await slider.evaluate(el => el.scrollIntoView({ block: 'center' }));
  } });
  const sl = await slider.boundingBox();
  r.hold(0.5, [Math.max(0, Math.round(sl.x - 24)), Math.round(sl.y - 120), 600, 360]);
  await r.click(slider, { move: 0.5, wait: 400, after: 1.0, act: async () => {
    await slider.evaluate(el => { el.value = '20'; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); });
  } });
  await r.click(slider, { move: 0.3, wait: 400, after: 1.4, act: async () => {
    await slider.evaluate(el => { el.value = '80'; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); });
  } });
  await page.context().close();
  await r.finish(browser, { line: 'Online Homework that grades itself.<br>You always have the final word.', sub: 'Free during launch · no card needed' });
}

const REELS = { homework, present, practice, sightsing, subplan, warmups, worksheet, sectionals,
  'problem-worksheet': problemWorksheet, 'problem-bells': problemBells, 'problem-parts': problemParts,
  'problem-apps': problemApps, 'problem-home': problemHome, 'problem-grading': problemGrading };
const only = process.argv.slice(2);
fs.mkdirSync(OUT, { recursive: true });
const browser = await webkit.launch();
try {
  for (const [name, fn] of Object.entries(REELS)) if (!only.length || only.includes(name)) await fn(browser);
} finally { await browser.close(); }
