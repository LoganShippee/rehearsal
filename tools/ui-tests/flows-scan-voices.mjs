// Scan & Fix with two voices on one staff (web/scan-ui.js, scan-model.js, scan-page-fit.js): take one
// note out of a chord, add a note partway through a rest, delete without turning the page, and pinch
// to zoom. Uses the made-up scan. Run from smoke.mjs.
import assert from 'node:assert/strict';
import { newPage, dismissModals } from './helpers.mjs';
import { makeScan } from './scan-fixture.mjs';

const note = (pitch, chord) => `<note>${chord ? '<chord/>' : ''}<pitch><step>${pitch[0]}</step><octave>${pitch[1]}</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type></note>`;
const chords = list => list.split(' ').map(c => c.split('+').map((p, i) => note(p, i > 0)).join('')).join('');
const time = divisions => `<attributes><divisions>${divisions}</divisions></attributes>`;
// Bar 1: beats 2 and 3 have a low B that should be its own quarter note. Bar 2: the lower voice is a
// half rest on beats 1 and 2, then another.
const HALF_REST = '<note><rest/><duration>4</duration><voice>2</voice><type>half</type></note>';
const BARS = [
  chords('A4 A4 B3+E4+G4 E4 B3+F4 E4 A4 A4'),
  `${chords('A4 A4 G4 E4 F4 E4 A4 A4')}<backup><duration>8</duration></backup>${HALF_REST}${HALF_REST}`
];
const withVoices = xml => {
  let bar = 0;
  const HALF = '<note><rest/><duration>2</duration><voice>1</voice><type>half</type></note>';
  xml = xml.replace(/(<part id="P2">[\s\S]*?<measure number="2">)[\s\S]*?(<\/measure>)/, `$1${HALF}${HALF}$2`);
  return xml.replace(/(<measure number="([123])">)([\s\S]*?)(<\/measure>)/g, (all, open, number, body, close) => {
    if (++bar > 3) return all;   // the soprano only
    const attributes = (body.match(/<attributes>[\s\S]*?<\/attributes>/) || [''])[0].replace('<divisions>1<', '<divisions>2<');
    return number === '3' ? open + time(1) + body + close : open + attributes + BARS[number - 1] + close;
  });
};

export async function runFlow16ScanVoices(browser, baseUrl) {
  console.log('Flow 16: Scan & Fix edits a second voice, and pinching zooms both pages…');
  for (const mode of ['entry', 'repair']) {
    const { ctx, page, errors } = await newPage(browser, { width: 1440, height: 860 });
    await page.goto(`${baseUrl}/index.html?demo=1`, { waitUntil: 'networkidle' });
    await dismissModals(page);
    const scan = makeScan();
    scan.xml = withVoices(scan.xml);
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
      const exportXml = sfExportMusicXml;   // runs for every drawing, so this is always the score on screen
      window.sfExportMusicXml = model => { window.scanModel = model; return exportXml(model); };
      document.body.innerHTML = '<div id="scan-test-host" style="position:fixed;inset:0"></div>';
      mountScanFix(document.getElementById('scan-test-host'), { jobId: 'made-up' }, () => { });
    }, scan);
    await page.locator('#sf-osmd svg [data-sf-note]').first().waitFor({ state: 'attached', timeout: 20000 });
    await page.waitForTimeout(900);
    await walk(page, mode);
    assert.deepEqual(errors, [], `Unexpected browser errors in Flow 16: ${errors.join(' | ')}`);
    await ctx.close();
  }
  console.log('  PASS Flow 16');
}

const settle = page => page.waitForTimeout(600);
// Where everything is, to show that nothing moved.
const place = page => page.evaluate(() => {
  const score = document.querySelector('#sf-score-scroll');
  return [document.body.innerText.match(/Page \d+ of \d+/)[0], score.scrollLeft, score.scrollTop];
});
const centre = (page, id) => page.evaluate(i => {
  const el = document.querySelector(`#sf-osmd [data-sf-note="${i}"]`);
  const r = (el.querySelector('.vf-notehead') || el).getBoundingClientRect();
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
}, id);
// The notes and rests drawn in a bar, left to right.
const drawn = (page, bar) => page.evaluate(b => [...document.querySelectorAll(`#sf-osmd [data-sf-note^="p0_m${b}_"]`)]
  .map(el => {
    const r = (el.querySelector('.vf-notehead') || el).getBoundingClientRect();
    return { id: el.dataset.sfNote, x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }).sort((p, q) => p.x - q.x || p.y - q.y), bar);

// The second voice of a soprano bar, as it would be saved: pitch or r, @beat (from 0), :length.
const voiceTwo = (page, bar) => page.evaluate(b => window.scanModel.parts[0].measures[b].entries
  .filter(e => String(e.voice) === '2' && e.kind !== 'forward')
  .map(e => `${e.kind === 'rest' ? 'r' : e.step}@${e.onsetQ}:${e.durationQ}`).join(' '), bar);

async function walk(page, mode) {
  const shot = async name => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/v-${mode}-${name}.png` }); };
  await page.evaluate(m => {
    const pick = [...document.querySelectorAll('select')].find(s => [...s.options].some(o => o.value === 'repair'));
    pick.value = m;
    pick.dispatchEvent(new Event('change', { bubbles: true }));
  }, mode);
  await settle(page);

  // Pinching over either page zooms both, and the music under the fingers stays there.
  for (const pane of ['#sf-score-scroll', '#sf-orig-view']) {
    const target = await centre(page, 'p0_m1_e2');
    const at = await page.evaluate(([sel, t]) => {
      const r = document.querySelector(sel).getBoundingClientRect(), s = document.querySelector('#sf-score-scroll').getBoundingClientRect();
      return { x: t.x - s.x + r.x, y: t.y - s.y + r.y };
    }, [pane, target]);
    await page.evaluate(([sel, p]) => {
      for (let i = 0; i < 8; i++) document.querySelector(sel).dispatchEvent(new WheelEvent('wheel', { deltaY: -6, ctrlKey: true, clientX: p.x, clientY: p.y, bubbles: true, cancelable: true }));
    }, [pane, at]);
    await settle(page);
    const now = await centre(page, 'p0_m1_e2');
    assert.ok(parseInt(await page.locator('#sf-page-zoom').innerText(), 10) > 125, 'pinching out should zoom in');
    assert.ok(Math.abs(now.x - target.x) <= 3 && Math.abs(now.y - target.y) <= 12, `pinching over ${pane} should hold the note in place: ${JSON.stringify([target, now])}`);
  }
  assert.equal(await page.evaluate(() => {
    const r = document.querySelector('#sf-score-scroll').getBoundingClientRect();
    window.__pinch(r.x + 200, r.y + 100, 0, 'toggle');   // the Mac app's two-finger double tap
    return document.querySelector('#sf-page-zoom').textContent.trim();
  }), '100%', 'a double tap should go back to the whole page');
  for (let i = 0; i < 3; i++) await page.evaluate(() => { const r = document.querySelector('#sf-score-scroll').getBoundingClientRect(); window.__pinch(r.x + 160, r.y + 60, 0.3, 'change'); });
  await settle(page);
  await shot('1-zoomed');

  // Bar 1: click the low B, move only that note to voice 2, make it a quarter note. Same on beat 3.
  const upper = async () => (await drawn(page, 0)).filter(n => n.y < lowY - 5).map(n => `${Math.round(n.x)},${Math.round(n.y)}`);
  const lowY = (await centre(page, 'p0_m0_e3')).y;
  const before = { view: await place(page), notes: await upper() };
  const lows = (await drawn(page, 0)).filter(n => Math.abs(n.y - lowY) < 3);
  assert.equal(lows.length, 2);
  for (const low of lows) {
    await page.mouse.click(low.x, low.y);
    await settle(page);
    const move = page.locator('[data-voice-move="note"]');
    const menu = page.locator('.sf-edit-menu summary', { hasText: 'Note tools' });
    await menu.click();
    await move.click();
    await settle(page);
    await menu.click();   // it covers the next note
    await page.keyboard.press('5');
    await settle(page);
  }
  await shot('2-low-notes');
  assert.deepEqual({ view: await place(page), notes: await upper() }, before, 'the rest of each chord should stay exactly where it was');
  assert.equal(await voiceTwo(page, 0), 'B@1:1 B@2:1', 'each low B should be a quarter note on its own beat');

  // Bar 2: click the lower voice's half rest, then add a quarter note under beat 2.
  const [rest] = (await drawn(page, 1)).filter(n => n.id === 'p0_m1_e9');
  await page.mouse.click(rest.x, rest.y);
  await settle(page);
  const onScreen = await place(page);
  await page.keyboard.press('n');
  await page.keyboard.press('5');
  const beat2 = await centre(page, 'p0_m1_e2');
  await page.mouse.move(beat2.x, lowY);
  await settle(page);
  await shot('3-adding');
  await page.mouse.click(beat2.x, lowY);
  await settle(page);
  await page.keyboard.press('n');
  await settle(page);
  await shot('4-added');
  assert.equal(await voiceTwo(page, 1), 'r@0:1 B@1:1 r@2:2', 'the note should land on beat 2 and leave the rests around it');
  assert.deepEqual(await place(page), onScreen, 'adding a note should not turn the page or scroll');

  // The alto counts in half notes here: a note added under the soprano's second eighth still lands there.
  const alto = () => page.evaluate(() => window.scanModel.parts[1].measures[1].entries.map(e => `${e.kind === 'rest' ? 'r' : e.step}@${e.onsetQ}`).join(' '));
  const eighth = await centre(page, 'p0_m1_e1'), altoRest = await centre(page, 'p1_m1_e0');
  await page.mouse.click(altoRest.x, altoRest.y);
  await settle(page);
  await page.keyboard.press('n');
  await page.mouse.move(eighth.x, altoRest.y);
  await settle(page);
  await page.mouse.click(eighth.x, altoRest.y);
  await settle(page);
  await page.keyboard.press('n');
  await settle(page);
  assert.match(await alto(), /^r@0 [A-G]@0\.5 /, 'the note should land where the preview showed it');

  // Deleting the last rest leaves a gap (Freeform) and never turns the page or hides music.
  const last = await page.evaluate(() => window.scanModel.parts[0].measures[1].entries.filter(e => String(e.voice) === '2').at(-1).id);
  await page.evaluate(() => { document.querySelector('#sf-score-scroll').scrollLeft += 200; });   // the end of the bar is off screen
  await settle(page);
  const inView = await place(page);
  const spot = await centre(page, last);
  await page.mouse.click(spot.x, spot.y);
  await settle(page);
  await page.keyboard.press('Backspace');
  await settle(page);
  await shot('5-deleted');
  assert.deepEqual(await voiceTwo(page, 1), mode === 'repair' ? 'r@0:1 B@1:1' : 'r@0:1 B@1:1 r@2:2', 'Delete should act on the rest that was clicked');
  assert.deepEqual(await place(page), inView, 'deleting should not turn the page or scroll');
  const gaps = await page.evaluate(() => {
    const heads = [...document.querySelectorAll('#sf-osmd .vf-notehead')].map(h => h.getBoundingClientRect());
    return [...document.querySelectorAll('.sf-gap-marker')].map(g => {
      const r = g.getBoundingClientRect();
      return heads.filter(h => h.right > r.left && h.left < r.right && h.bottom > r.top && h.top < r.bottom).length;
    });
  });
  assert.deepEqual(gaps, mode === 'repair' ? [0] : [], 'a gap marker should not cover any note');

  if (mode === 'repair') { await page.keyboard.press('Meta+z'); await settle(page); }

  // Click one bar of a staff, Shift-click another, press Delete: those bars empty on that staff only.
  const noteCounts = () => page.evaluate(() => window.scanModel.parts.map(p => p.measures.slice(0, 4).map(m => m.entries.filter(e => e.kind === 'note').length).join(' ')));
  const full = await noteCounts();
  const blank = bar => page.evaluate(b => {   // a spot on the alto staff between two notes
    const [p, q] = [...document.querySelectorAll(`#sf-osmd [data-sf-note^="p1_m${b}_"]`)].map(e => (e.querySelector('.vf-notehead') || e).getBoundingClientRect());
    return [(p.right + q.left) / 2, p.y + 4];
  }, bar);
  await page.mouse.click(...await blank(0));
  await settle(page);
  await page.locator('#sf-flag-panel').getByRole('button', { name: 'Close' }).click();   // it covers the next bar
  await settle(page);
  await page.keyboard.down('Shift');
  await page.mouse.click(...await blank(1));
  await page.keyboard.up('Shift');
  await settle(page);
  await shot('6-bars');
  assert.equal(await page.evaluate(() => String(getSelection())), '', 'Shift-click should not highlight text');
  const chosen = await place(page);
  await page.keyboard.press('Backspace');
  await settle(page);
  const [soprano, alto2] = await noteCounts();
  assert.equal(soprano, full[0], 'the other staff should keep its notes');
  assert.match(alto2, /^0 0 [1-9]/, 'Delete should empty both chosen bars and no more');
  assert.deepEqual(await place(page), chosen, 'emptying bars should not move the page');
  await page.keyboard.press('Meta+z');
  await settle(page);
  assert.deepEqual(await noteCounts(), full, 'one Undo should bring every bar back');

  await page.keyboard.press('Escape');
  await page.keyboard.press('Backspace');
  await settle(page);
  assert.deepEqual(await noteCounts(), full, 'Delete with nothing chosen should do nothing, and stay in the editor');
}
