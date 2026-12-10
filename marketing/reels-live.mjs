// Instagram Reels recorded as real video (not screenshots): the app runs in real time, so playheads,
// metronomes and the app's own sound move at their real, steady speed. One focus per reel.
//
// How: Playwright records the page as video (WebM) while a script drives it. The page draws its own
// cursor and click rings (CURSOR below), so they're in the video. The recorder notes, in recording
// time, where each caption starts and which stretches to keep; the reel opens on a "hook": a few
// seconds of the best moment, taken from later in the recording, under the teacher's problem. Then
// Playwright's own ffmpeg turns the kept frames into PNGs and reels-compose.swift lays them out:
// caption at the top, the app filling most of the screen, the end card. The app's sound is recorded
// with reels-audio.mjs and cut the same way.
//
// Needs the local web server:  python3 -m http.server 8765 -d web
// Run:  node marketing/reels-live.mjs [live-sectionals|live-worksheet ...]
// Out:  marketing/reels/<name>.mp4  (marketing/reels/ is gitignored: never commit the videos)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, '../tools/ui-tests/package.json'));
const { webkit } = require('playwright');
const { dismissModals } = await import('../tools/ui-tests/helpers.mjs');
const audio = await import('./reels-audio.mjs');

const BASE = process.env.BASE || 'http://localhost:8765';
const OUT = path.join(here, 'reels');
const ICON = 'data:image/png;base64,' + fs.readFileSync(path.join(here, '../web/icon-512.png')).toString('base64');
const LINK = 'rehearsalmusic.com/ig';
const FONT = "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Helvetica Neue', sans-serif";
const FPS = 25;
const XF = 0.45;   // seconds each cut dissolves over (picture and sound)   // Playwright records at 25 frames a second; the reel keeps that rate
const sleep = ms => new Promise(r => setTimeout(r, ms));
const SCHOOL_DAY = '2026-12-08T';
// The app fills most of the reel: a 960×1200 page (wide enough for the app's normal layout; at 860
// it stacks) shown at 1040×1300, under a caption.
const VIEW = { width: 960, height: 1200 };
const LAYOUT = { boxTop: 505, boxMaxW: 1040, boxMaxH: 1300, captionTop: 110 };
const BG_GRAD = 'radial-gradient(120% 70% at 15% 0%, #17608f 0%, #0b3954 50%, #072a40 100%)';

// ---------- Overlays, drawn as HTML in the site's colors
const BG_HTML = `<div id="c" style="width:1080px;height:1920px;position:relative;overflow:hidden;font-family:${FONT};color:#fff;background:${BG_GRAD}">
  <div style="position:absolute;left:0;right:0;top:1828px;display:flex;justify-content:center;align-items:center;gap:16px;font-weight:700;font-size:34px;letter-spacing:-.02em">
    <img src="${ICON}" style="width:52px;height:52px;border-radius:12px"> Rehearsal
    <span style="font-weight:600;color:#cfe0ee;font-size:30px;letter-spacing:0">· ${LINK}</span></div>
</div>`;
const capHTML = (text, size = 70) => `<div id="c" style="width:1000px;height:370px;display:flex;align-items:flex-end;justify-content:center;text-align:center;
  font:800 ${size}px/1.08 ${FONT};letter-spacing:-.025em;color:#fff;padding-bottom:6px;box-sizing:border-box;text-shadow:0 4px 22px rgba(0,0,0,.35)">
  <div style="text-wrap:balance">${text.replace(/\*(.+?)\*/g, '<span style="color:#ffd166">$1</span>')}</div></div>`;
const endHTML = ({ line, sub }) => `<div id="c" style="width:1080px;height:1920px;display:flex;flex-direction:column;align-items:center;justify-content:center;
  text-align:center;font-family:${FONT};color:#fff;letter-spacing:-.02em;background:${BG_GRAD}">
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

// The page's own cursor and click rings, so they're part of the video. (Off the page until the
// first move; never in the way of clicks.)
const CURSOR = `(() => {
  const add = () => {
    if (document.getElementById('reel-cursor')) return;
    const c = document.createElement('div'); c.id = 'reel-cursor';
    c.style.cssText = 'position:fixed;left:0;top:0;width:30px;height:30px;z-index:2147483647;pointer-events:none;transform:translate(-200px,-200px)';
    c.innerHTML = '<svg width="30" height="30" viewBox="-1 -1 22 22"><path d="M0 0 L0 17 L4.2 13.2 L7 19.6 L9.8 18.4 L7.1 12.2 L12.6 12.2 Z" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round" style="filter:drop-shadow(0 2px 3px rgba(0,0,0,.4))"/></svg>';
    document.documentElement.appendChild(c);
    addEventListener('mousemove', e => { c.style.transform = 'translate(' + e.clientX + 'px,' + e.clientY + 'px)'; }, true);
    addEventListener('mousedown', e => {
      const r = document.createElement('div');
      r.style.cssText = 'position:fixed;left:' + (e.clientX - 22) + 'px;top:' + (e.clientY - 22) + 'px;width:44px;height:44px;border-radius:50%;box-sizing:border-box;border:5px solid rgba(255,209,102,.95);z-index:2147483646;pointer-events:none;transition:transform .5s ease-out,opacity .5s ease-out';
      document.documentElement.appendChild(r);
      requestAnimationFrame(() => requestAnimationFrame(() => { r.style.transform = 'scale(2)'; r.style.opacity = '0'; }));
      setTimeout(() => r.remove(), 600);
    }, true);
  };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', add); else add();
})();`;

// ---------- The recorder
class LiveReel {
  constructor(name) {
    this.name = name; this.dir = path.join(OUT, name);
    fs.rmSync(this.dir, { recursive: true, force: true }); fs.mkdirSync(this.dir, { recursive: true });
    this.keeps = []; this.caps = []; this.cams = []; this.keeping = null; this.hook = null; this.pos = [VIEW.width * 0.7, VIEW.height * 0.8];
  }
  async open(browser, { time, profileDir, sound = true } = {}) {
    if (profileDir) fs.rmSync(profileDir, { recursive: true, force: true });
    const opts = { viewport: VIEW, deviceScaleFactor: 1, recordVideo: { dir: this.dir, size: VIEW } };
    this.ctx = profileDir ? await webkit.launchPersistentContext(profileDir, opts) : await browser.newContext(opts);
    await this.ctx.addInitScript(() => { try { localStorage.setItem('rehearsal-hw-sync-ok', '1'); } catch { } });
    await this.ctx.addInitScript({ content: CURSOR });
    if (sound) await this.ctx.addInitScript({ content: audio.TAP });
    this.page = this.ctx.pages()[0] || await this.ctx.newPage();
    this.w0 = Date.now();   // the video starts with the page
    this.page.on('pageerror', e => console.log('  page error:', e.message));
    if (time) await this.page.clock.setSystemTime(new Date(time));
    return this.page;
  }
  now() { return (Date.now() - this.w0) / 1000; }
  // Keep what happens from here on (until skip()).
  keep() { if (this.keeping == null) this.keeping = this.now(); }
  skip() { if (this.keeping != null) { this.keeps.push([this.keeping, this.now()]); this.keeping = null; } }
  caption(text) { this.caps.push({ t: this.now(), text }); }
  // Frame part of the page from now on: x, y and width (the height keeps the reel's 4:5 shape), easing
  // over `ms`. The camera only moves between steps and then holds still: no panning while zoomed in.
  camera(x, y, w, ms = 700) { const h = w * VIEW.height / VIEW.width; this.cams.push({ t: this.now(), rect: [x, y, w, h], ms }); }
  camAt(t) {
    const full = [0, 0, VIEW.width, VIEW.height];
    let prev = full, cur = null;
    for (const c of this.cams) { if (c.t > t) break; prev = cur ? cur.rect : prev; cur = c; }
    if (!cur) return full;
    const u = Math.min(1, (t - cur.t) * 1000 / cur.ms), e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
    return prev.map((v, i) => v + (cur.rect[i] - v) * e);
  }
  // Mark the last `secs` seconds as the opening hook, shown first under the problem (`text`).
  hookHere(secs, text) { const t = this.now(); this.hook = { from: t - secs, to: t, text }; }
  // Glide the cursor to an element (or a point) the way a hand would: quick in the middle, slow at the ends.
  async glide(to, ms = 650) {
    let x, y;
    if (Array.isArray(to)) [x, y] = to;
    else { await to.scrollIntoViewIfNeeded({ timeout: 8000 }).catch(async e => { await this.page.screenshot({ path: path.join(this.dir, 'fail.png') }); throw new Error(`can't reach ${to}: ${e.message.split('\n')[0]}`); }); const b = await to.boundingBox(); x = b.x + b.width / 2; y = b.y + b.height / 2; }
    const [x0, y0] = this.pos, steps = Math.max(8, Math.round(ms / 16)), t0 = Date.now();
    for (let i = 1; i <= steps; i++) {
      const u = i / steps, e = u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u);
      await this.page.mouse.move(x0 + (x - x0) * e, y0 + (y - y0) * e);
      const wait = t0 + (ms * i) / steps - Date.now(); if (wait > 0) await sleep(wait);
    }
    this.pos = [x, y];
  }
  // Glide there, click (by default the element itself), then let the result sit for `after` ms.
  async click(loc, { ms = 650, after = 900, act } = {}) {
    await this.glide(loc, ms);
    await sleep(120);
    if (act) await act(); else await this.page.mouse.click(...this.pos);
    await sleep(after);
  }
  async finish(browser, end) {
    this.skip();
    const recs = this.page.__noSound ? null : await audio.collect(this.page).catch(e => { console.log('  no sound:', e.message); return null; });
    if (process.env.REEL_AUDIO_DEBUG) console.log('  recordings:', recs ? recs.length : 0);
    const video = this.page.video();
    await this.ctx.close();
    const webm = await video.path();

    // The reel: the hook, then the kept stretches, in recording time.
    const clips = [...(this.hook ? [{ ...this.hook, hook: true }] : []), ...this.keeps.map(([from, to]) => ({ from, to }))];
    const frames = path.join(this.dir, 'frames'); fs.mkdirSync(frames);
    const ff = fs.readdirSync(path.join(process.env.HOME, 'Library/Caches/ms-playwright')).find(d => d.startsWith('ffmpeg-'));
    execFileSync(path.join(process.env.HOME, 'Library/Caches/ms-playwright', ff, 'ffmpeg-mac'),
      ['-hide_banner', '-loglevel', 'error', '-i', webm, '-compression_level', '1', path.join(frames, 'v%05d.png')]);
    const have = fs.readdirSync(frames).length;

    // Captions: the hook's own, else whichever started last before that moment of the recording.
    const capFiles = {}, capKey = text => { if (!(text in capFiles)) capFiles[text] = `cap-${Object.keys(capFiles).length}.png`; return text; };
    const segs = [];
    for (const c of clips) {
      const n = Math.round((c.to - c.from) * FPS), prev = clips[clips.indexOf(c) - 1];
      for (let k = 0; k < n; k++) {
        const t = c.from + k / FPS, idx = Math.min(have, Math.max(1, Math.round(t * FPS) + 1));
        const cap = c.hook ? c.text : [...this.caps].reverse().find(x => x.t <= t + 0.05)?.text;
        const cam = this.camAt(t);
        segs.push({ img: `frames/v${String(idx).padStart(5, '0')}.png`, off: [0, 0], dur: 1 / FPS, cam0: cam, cam1: cam,
          cap: cap ? capKey(cap) : null, fade: false });
        // A cut is a dissolve: the clip before keeps playing on top for XF seconds while it fades out.
        if (prev && k < XF * FPS) {
          const pt = prev.to + k / FPS, pi = Math.min(have, Math.max(1, Math.round(pt * FPS) + 1)), u = k / (XF * FPS);
          Object.assign(segs[segs.length - 1], { under: `frames/v${String(pi).padStart(5, '0')}.png`, underCam: this.camAt(pt), underA: 1 - u * u * (3 - 2 * u) });
        }
      }
    }
    const videoLen = segs.length / FPS;
    const lastCam = segs[segs.length - 1].cam1;
    segs.push({ img: null, dur: 3.2, cam0: lastCam, cam1: lastCam, cap: null, card: 'end.png' });

    await renderOverlay(browser, BG_HTML, path.join(this.dir, 'bg.png'), 1);
    await renderOverlay(browser, endHTML(end), path.join(this.dir, 'end.png'), 1);
    const captions = {};
    for (const [text, file] of Object.entries(capFiles)) {
      const hook = this.hook && text === this.hook.text;
      await renderOverlay(browser, capHTML(text, hook ? 84 : 70), path.join(this.dir, file), 2);
      captions[text] = file;
    }

    // The sound, cut the same way (short fades at each cut, ringing on into the end card).
    let audioFile;
    const track = recs && audio.decode(recs, 44100, 'wall0');
    if (track) {
      const SR = track.sr, FADE = 0.02, RING = 0.6, out = new Float32Array(Math.ceil((videoLen + 3.2) * SR));
      let o = 0;
      if (process.env.REEL_AUDIO_DEBUG) console.log('  sound starts', ((track.p0 - this.w0) / 1000).toFixed(2), 's into the recording,', (track.pcm.length / SR).toFixed(1), 's long');
      clips.forEach((c, ci) => {
        const len = c.to - c.from, last = ci === clips.length - 1, n = Math.round((len + (last ? RING : XF)) * SR);
        const s0 = Math.round(((this.w0 + c.from * 1000) - track.p0) / 1000 * SR);
        for (let k = 0; k < n; k++) {
          const si = s0 + k, tk = k / SR; if (si < 0 || si >= track.pcm.length || o + k >= out.length) continue;
          let g = ci === 0 ? Math.min(1, tk / FADE) : Math.min(1, tk / XF);
          if (last) { if (tk > len) g *= Math.max(0, 1 - (tk - len) / RING); } else if (tk > len) g *= Math.max(0, 1 - (tk - len) / XF);
          out[o + k] += track.pcm[si] * g;
        }
        o += Math.round(len * SR);
      });
      let peak = 0; for (const v of out) peak = Math.max(peak, Math.abs(v));
      if (peak > 1e-3) {
        const gain = Math.min(0.89 / peak, 8); for (let i = 0; i < out.length; i++) out[i] *= gain;
        audioFile = audio.writeM4A(this.dir, { sr: SR, pcm: out });
      }
    }

    const tl = { fps: FPS, scale: 1, dir: this.dir, bg: 'bg.png', captions, segs, clicks: [], layout: LAYOUT, ...(audioFile ? { audio: audioFile } : {}) };
    fs.writeFileSync(path.join(this.dir, 'timeline.json'), JSON.stringify(tl));
    fs.writeFileSync(path.join(this.dir, 'captions.txt'), Object.keys(capFiles).join('\n') + '\n');
    console.log(`${this.name}: ${clips.length} clips, ${videoLen.toFixed(1)}s + end card`);
    execFileSync(compose(), [path.join(this.dir, 'timeline.json'), path.join(OUT, this.name + '.mp4')], { stdio: 'inherit' });
    fs.rmSync(frames, { recursive: true, force: true });   // big; the MP4 has them
  }
}

function compose() {
  const src = path.join(here, 'reels-compose.swift'), bin = path.join(OUT, 'compose');
  if (!fs.existsSync(bin) || fs.statSync(bin).mtimeMs < fs.statSync(src).mtimeMs)
    execFileSync('swiftc', ['-O', '-suppress-warnings', src, '-o', bin], { stdio: 'inherit' });
  return bin;
}

const clearToasts = page => page.evaluate(() => document.querySelectorAll('.toast').forEach(t => t.remove()));
async function openApp(r, browser, opts) {
  const page = await r.open(browser, opts);
  await page.goto(`${BASE}/`, { waitUntil: 'load' });
  await dismissModals(page);
  await page.evaluate(() => { if (typeof endTour === 'function') endTour(); }).catch(() => { });
  await page.getByText('Resume schedule').click({ timeout: 1500 }).catch(() => { });
  await page.waitForTimeout(300);
  await clearToasts(page);
  return page;
}

// ---------- Sectionals: "Hard to listen when you're stuck plunking parts at the piano?"
// Uses marketing/sample-chorale.musicxml, an original chorale written for these reels.
async function liveSectionals(browser) {
  const r = new LiveReel('live-sectionals');
  const page = await openApp(r, browser, { time: SCHOOL_DAY + '08:05:00', profileDir: path.join(OUT, 'profile') });
  await page.getByText('Score Practice', { exact: true }).click();
  await page.locator('[data-action="stage-max"]').click();
  await page.waitForTimeout(800);
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.locator('[data-sp="addscore"]:visible').last().click()]);
  await fc.setFiles(path.join(here, 'sample-chorale.musicxml'));
  const play = page.locator('[data-sp="play"]:visible').first();
  await play.waitFor({ timeout: 20000 });
  await page.locator('[data-sp="zoom"]').nth(1).click();
  // Play once off camera so the piano sounds are loaded before the real take.
  await play.click(); await page.waitForTimeout(2500); await play.click();
  await page.waitForTimeout(800);
  await clearToasts(page);
  await page.mouse.move(...r.pos);

  r.camera(0, 105, 760, 1);   // the voice mixer and the score, a little closer
  r.keep();
  r.caption('Drop in your score. *Turn up the altos.*');
  await sleep(700);
  await r.click(page.locator('[data-sp="focus"][data-i="1"]'), { after: 1700 });
  r.caption('Solfege *right under their notes*');
  await r.click(page.locator('[data-sp="lbl"][data-v="solfege"]'), { after: 2200 });

  const meas = page.locator('.sp-score .vf-measure');
  const sop = await meas.evaluateAll(els => els.slice(0, 8).map(e => { const b = e.getBoundingClientRect(); return [b.x, b.y]; }));
  const last = sop.reduce((k, m, i) => (Math.abs(m[1] - sop[0][1]) < 60 ? i : k), 0), first = Math.max(0, last - 3);
  r.caption('Pick *just the tricky bars*');
  await r.click(meas.nth(first), { after: 500 });
  await r.click(meas.nth(last), { after: 900, act: async () => {
    await page.keyboard.down('Shift'); await page.mouse.click(...r.pos); await page.keyboard.up('Shift');
  } });
  await r.click(page.locator('[data-sp="loop"]:visible').first(), { after: 1500 });

  r.caption('Turn on *Speed up each time*');
  r.camera(200, 105, 760);   // the settings open on the right
  await r.click(page.locator('[data-sp="settings"]:visible').first(), { after: 700 });
  await r.click(page.locator('input[data-spk="speedOn"]'), { after: 1000 });
  await r.click(page.locator('[data-sp="settings"]:visible').first(), { after: 600 });

  r.camera(0, 105, 760);
  r.caption('Press play…');
  await r.click(play, { after: 0 });
  await r.glide([VIEW.width - 40, VIEW.height - 40], 700);   // out of the way
  // Wait out the count-in (kept: it's part of the music), then let it loop.
  await sleep(4000);
  r.caption('…and walk the room. *You get to listen.*');
  await sleep(9000);
  r.hookHere(3.2, 'Stuck *plunking parts* at the piano?');
  r.caption('Each time through, *a little faster*');
  await sleep(7000);
  await r.finish(browser, { line: 'Sectionals without an accompanist:<br>focus a part, loop it, speed it up.', sub: 'Free for your classroom · works in the browser' });
}

// ---------- Worksheets: "Tired of spending an hour making a music worksheet?"
async function liveWorksheet(browser) {
  const r = new LiveReel('live-worksheet');
  const page = await r.open(browser, { sound: false });
  page.__noSound = true;
  await page.goto(`${BASE}/worksheet-builder.html`, { waitUntil: 'load' });
  await page.waitForTimeout(800);
  await page.evaluate(() => { window.print = () => { }; });
  await page.mouse.move(...r.pos);

  r.camera(0, 40, 700, 1);   // the sidebar
  r.keep();
  r.caption('Start from *25 ready-made worksheets*');
  await sleep(600);
  await r.click(page.locator('[data-a="add-tab"][data-t="st"]'), { after: 1200 });
  const starter = page.locator('[data-a="starter"][data-k="treble-notes"]');
  await r.click(page.locator('details', { has: starter }).locator('summary').first(), { after: 1000 });
  await r.click(starter, { after: 900 });
  r.camera(220, 40, 740);   // the worksheet
  r.caption('The lesson, the questions, *every answer*');
  await sleep(600);
  await page.mouse.wheel(0, 260); await sleep(500); await page.mouse.wheel(0, 260);
  await sleep(1600);

  r.camera(0, 40, 700);
  r.caption('Want different notes? *New set, one click.*');
  const cust = page.locator('[data-a="customize"], button:has-text("Customize")').first();
  await r.click(cust, { after: 900 });
  await r.click(page.locator('label', { hasText: 'Ledger lines' }).locator('input'), { after: 1200 });
  await r.click(page.locator('[data-a="resample"]'), { after: 1400 });
  await r.click(page.locator('[data-a="cust-done"]'), { after: 800 });

  r.camera(60, 40, 760);   // the print preview
  r.caption('Print *Versions A and B*, answer key included');
  await r.click(page.locator('[data-a="print"]'), { after: 1000 });
  const ab = page.locator('select[data-p="ab"]');
  await r.click(ab, { after: 1200, act: () => ab.selectOption({ index: 1 }) });
  await r.glide([VIEW.width - 60, VIEW.height * 0.55], 500);
  // Scroll the preview smoothly to Version B, then the answer key.
  const scrollTo = re => page.evaluate(async src => {
    const re = new RegExp(src, 'i');
    const pg = [...document.querySelectorAll('.wsp-page')].find(p => re.test(p.textContent)); if (!pg) return;
    const box = pg.closest('.wb-overlay'), from = box.scrollTop, to = pg.offsetTop - 120, t0 = performance.now();
    await new Promise(done => { const step = () => { const u = Math.min(1, (performance.now() - t0) / 1200); box.scrollTop = from + (to - from) * (u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u)); u < 1 ? requestAnimationFrame(step) : done(); }; step(); });
  }, re);
  await scrollTo('Version B');
  r.hookHere(1.6, 'An hour on one worksheet? *Try one minute.*');
  await sleep(1800);
  r.hook.to = r.now() - 0.4;   // the hook: the sheet sliding to Version B, then holding
  await scrollTo('Answer key'); await sleep(2600);
  await r.finish(browser, { line: 'Music worksheets in minutes, not an hour:<br>A and B versions and an answer key.', sub: 'Free for your classroom · works in the browser' });
}

const FREE = 'Free for your classroom · works in the browser';

// ---------- Bells: "Five minutes between classes isn't enough to reset your screen."
async function liveBells(browser) {
  const r = new LiveReel('live-bells');
  const page = await openApp(r, browser, { time: SCHOOL_DAY + '09:44:53', sound: false });
  page.__noSound = true;
  await page.mouse.move(...r.pos);
  r.keep();
  r.caption('Band ends *in a few seconds*…');
  // Wait for the bell (9:45:00) in real time.
  while (await page.evaluate(() => new Date().getMinutes() === 44)) await sleep(100);
  await sleep(300);
  r.caption('At the bell: *a calm countdown* to the next class');
  await sleep(3800);
  r.skip();
  await sleep(700);   // the dissolve plays this out
  // Five minutes later (off camera): a few seconds before Orchestra starts.
  await page.clock.setSystemTime(new Date(SCHOOL_DAY + '09:49:56'));
  await sleep(600);
  r.keep();
  r.caption('Then it *switches to Orchestra* by itself…');
  while (await page.evaluate(() => new Date().getMinutes() === 49)) await sleep(100);
  await sleep(1500);
  r.hookHere(3.0, 'Five minutes between classes? *Let the screen switch itself.*');
  await clearToasts(page);
  r.caption('…with *their* agenda, warm-up and slides');
  await sleep(1500);
  await r.click(page.getByRole('button', { name: 'Next step' }).first(), { after: 1400 });
  await r.click(page.getByRole('button', { name: 'Next step' }).first(), { after: 1600 });
  r.caption('Enter your bell schedule *once*. It does the rest.');
  await r.glide([VIEW.width - 60, VIEW.height - 60], 700);
  await sleep(2400);
  await r.finish(browser, { line: 'Your bell schedule runs the screen:<br>every class ready at the bell.', sub: FREE });
}

// ---------- Tools: "Stop jumping between four apps just to run rehearsal."
async function liveApps(browser) {
  const r = new LiveReel('live-apps');
  const page = await openApp(r, browser, { time: SCHOOL_DAY + '08:10:00' });
  const win = () => page.locator('#p-wins > .win[data-win]').last();
  // The metronome and recorder live in the ＋ Open menu.
  const fromOpen = async (label, after) => {
    await r.click(page.locator('[data-dock-id="window"]'), { after: 600 });
    await r.click(page.locator('.win-menu').getByText(label, { exact: true }).first(), { after });
  };
  await page.mouse.move(...r.pos);
  r.keep();
  r.caption('Tuner and drone: *one click*');
  await sleep(500);
  await r.click(page.getByRole('button', { name: 'Tuner & drone', exact: true }), { after: 900 });
  await r.click(win().locator('.dr-play'), { after: 3000 });
  await r.click(win().locator('.dr-play'), { after: 500 });   // stop the drone
  r.caption('A metronome *the back row can see*');
  await fromOpen('Metronome', 900);
  const metWin = page.locator('#p-wins > .win[data-win]', { has: page.getByRole('button', { name: 'Count-off' }) }).first();
  await r.click(metWin.getByRole('button', { name: 'Start', exact: true }), { after: 2600 });
  r.caption('Record the group and *play it right back*');
  await fromOpen('Recorder', 1000);
  r.caption('*All on one screen*, still in time');
  await r.click(page.locator('[data-dock-id="window"]'), { after: 600 });
  await r.click(page.locator('.wm-tile[data-action="win-tile"]').first(), { after: 2400 });
  r.caption('And *draw right on top of it*');
  const ann = page.locator('[data-dock-id="annotate"]');
  if (await ann.isVisible()) await r.click(ann, { after: 500 });
  else {   // a crowded bar tucks it into ⋯
    await r.click(page.locator('.dock-more'), { after: 600 });
    await r.click(page.locator('#dock-more-menu').getByText('Annotate').first(), { after: 500 });
  }
  // A hand-drawn loop around the metronome's big beat number (open space all round it, so the pen
  // never lands on a button): lopsided, overshooting, quick in the middle.
  const tempo = await metWin.evaluate(w => {
    const el = [...w.querySelectorAll('*')].filter(e => e.children.length === 0 && /^\d$/.test(e.textContent.trim()))
      .sort((a, b) => b.getBoundingClientRect().height - a.getBoundingClientRect().height)[0];
    const rg = document.createRange(); rg.selectNodeContents(el);   // the digit itself, not its (wide) box
    const b = rg.getBoundingClientRect(); return [b.x, b.y, b.width, b.height];
  });
  const mb = await metWin.boundingBox();
  r.camera(Math.min(VIEW.width - 620, Math.max(0, mb.x - 60)), Math.max(0, mb.y - 40), 620);   // closer on the metronome while drawing
  const cx = tempo[0] + tempo[2] / 2, cy = tempo[1] + tempo[3] / 2, rx = tempo[2] / 2 + 34, ry = tempo[3] / 2 - 4;
  const pts = [];
  for (let i = 0; i <= 50; i++) {
    const u = i / 50, e = u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u), th = Math.PI * 0.08 + e * 2 * Math.PI * 1.12, grow = 1 + 0.07 * e;
    const wob = 1 + 0.035 * Math.sin(3 * th + 0.8) + 0.02 * Math.sin(5 * th + 2.1);
    pts.push([cx + rx * grow * wob * Math.cos(th) + 3 * e, cy + ry * grow * wob * Math.sin(th) - 2 * e]);
  }
  await r.glide(pts[0], 600);
  await page.mouse.down();
  for (const p of pts) { await page.mouse.move(...p); await sleep(16); }
  await page.mouse.up();
  r.pos = pts[pts.length - 1];
  await sleep(600);
  r.hookHere(3.2, 'Jumping between *four apps* to run rehearsal?');
  await sleep(1800);
  await r.finish(browser, { line: 'Tuner, drone, metronome and recorder<br>in one free screen.', sub: FREE });
}

// ---------- Practice tracks: "Hard to get students practicing the right notes at home?"
async function liveHome(browser) {
  const r = new LiveReel('live-home');
  const page = await r.open(browser, { time: SCHOOL_DAY + '16:40:00' });
  await page.goto(`${BASE}/hw.html?demo=1`, { waitUntil: 'load' });
  await page.waitForTimeout(800);
  await page.locator('[data-demo-stu="0"]').click();
  await page.waitForTimeout(1500);
  const practice = page.getByText('Practice tracks', { exact: true });
  await practice.evaluate(el => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(300);
  await page.mouse.move(...r.pos);
  r.keep();
  r.caption('Post *practice tracks* for your class');
  await sleep(600);
  await r.click(practice, { after: 900 });
  await r.click(page.locator('[data-open-track]').first(), { after: 1800 });
  r.camera(0, 110, 720);   // the part picker, the play controls and the music
  r.caption('Each student picks *their own part*…');
  const part = page.locator('select').filter({ hasText: 'Bass' }).first();
  await r.click(part, { after: 1500, act: () => part.selectOption({ label: 'Bass' }) });
  r.caption('…and hears it *loud and clear*, the rest softly');
  const playBtn = page.locator('[data-sp="play"]').first();
  await r.click(playBtn, { after: 0 });
  await r.glide([VIEW.width - 40, VIEW.height - 40], 700);
  await sleep(6500);
  r.hookHere(3.0, 'Practicing *the wrong notes* at home?');
  r.caption('Slow it down. *Loop the hard part.*');
  await r.click(page.locator('[data-sp="tempo-step"][data-d="-5"]').first(), { after: 400 });
  await r.click(page.locator('[data-sp="tempo-step"][data-d="-5"]').first(), { after: 3500 });
  await r.glide([VIEW.width - 40, VIEW.height - 40], 600);
  await sleep(2500);
  await r.finish(browser, { line: 'Practice tracks students can use at home,<br>on any phone or Chromebook.', sub: 'Students are always free · no student email needed' });
}

// ---------- Grading: "Grading 100 recordings shouldn't take your whole weekend."
async function liveGrading(browser) {
  const { openTeacherHomework } = await import('../tools/ui-tests/helpers.mjs');
  const r = new LiveReel('live-grading');
  const page = await r.open(browser, { time: SCHOOL_DAY + '15:40:00', sound: false });
  page.__noSound = true;
  await page.goto(`${BASE}/?demo=1`, { waitUntil: 'load' });
  await dismissModals(page);
  const root = await openTeacherHomework(page);
  await root.locator('[data-hwt="subtab"][data-subtab="assignments"]').click();
  await page.waitForTimeout(800);
  await clearToasts(page);
  const card = t => root.locator('.hwt-asgn-card', { hasText: t }).first();
  await card('Vocal Part Check-In').evaluate(el => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(300);
  await page.mouse.move(...r.pos);
  r.keep();
  r.caption('Students sing their part at home. *It’s scored for you.*');
  await sleep(800);
  await r.click(card('Vocal Part Check-In').locator('[data-hwt="review-asgn"]'), { after: 1500 });
  await r.click(page.locator('[data-hwt="open-sub"][data-stu="stu_maya"]').first(), { after: 600 });
  r.camera(90, 40, 780);   // the submission
  r.caption('*Rhythm and pitch*, scored separately');
  await sleep(2600);
  r.caption('Next student: *one click*');
  await r.click(page.locator('[data-hwt="sub-next-stu"]').first(), { after: 2400 });
  r.skip();
  await sleep(700);   // the dissolve plays this out
  await page.locator('[data-hwt="sub-close"]').last().click();
  r.camera(0, 0, VIEW.width, 1);
  await root.locator('[data-hwt="subtab"][data-subtab="assignments"]').click();
  await page.waitForTimeout(500);
  await card('Rhythm Tap Drill').locator('[data-hwt="review-asgn"]').click();
  await page.waitForTimeout(900);
  await page.locator('[data-hwt="open-sub"]').first().click();
  await page.waitForTimeout(1200);
  r.camera(90, 40, 780, 1);
  r.keep();
  r.caption('See *every note*: on time, early or late');
  await sleep(3000);
  r.hookHere(2.6, 'Grading 100 recordings *all weekend?*');
  r.caption('You always have *the final word*');
  const ov = page.locator('[data-hwt-input="sub-override"]').last();
  await ov.evaluate(el => el.scrollIntoView({ block: 'center' }));
  await sleep(500);
  await r.click(ov, { after: 200 });
  await page.keyboard.type('90', { delay: 180 });
  await sleep(500);
  await r.click(page.locator('[data-hwt="sub-chip"]').first(), { after: 900 });
  await r.click(page.locator('[data-hwt="sub-save-next"]').first(), { after: 2200 });
  await r.finish(browser, { line: 'Online Homework that grades itself.<br>You always have the final word.', sub: 'Free during launch · no card needed' });
}

const REELS = { 'live-sectionals': liveSectionals, 'live-worksheet': liveWorksheet, 'live-bells': liveBells,
  'live-apps': liveApps, 'live-home': liveHome, 'live-grading': liveGrading };
const only = process.argv.slice(2);
fs.mkdirSync(OUT, { recursive: true });
const browser = await webkit.launch();
try {
  for (const [name, fn] of Object.entries(REELS)) if (!only.length || only.includes(name)) await fn(browser);
} finally { await browser.close(); }
