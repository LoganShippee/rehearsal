// Edit on Score Practice's top bar and in Resources → Files → More: opens the score in Scan & Fix at the measure
// the teacher is on, and Back to score returns to the player with the saved fix. Run from smoke.mjs.
import assert from 'node:assert/strict';
import { newPage, dismissModals } from './helpers.mjs';

const BARS = 60;
const SONG = `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list><part id="P1">${Array.from({ length: BARS }, (_, i) => `<measure number="${i + 1}">${i ? '' : '<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>'}${'<note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>'.repeat(4)}</measure>`).join('')}</part></score-partwise>`;

export async function runFlow25ScoreEdit(browser, baseUrl) {
  console.log('Flow 25: Edit in Score Practice and in the Files menu opens the score in Scan & Fix, and Back to score returns…');
  const { ctx, page, errors } = await newPage(browser, { width: 1440, height: 860 }, { realReader: true });
  await page.addInitScript(() => { if (window.ServiceWorkerContainer) ServiceWorkerContainer.prototype.register = () => new Promise(() => { }); });
  await page.route(/:8788\//, r => r.fulfill({ json: { ok: false }, headers: { 'access-control-allow-origin': '*' } }));
  await page.goto(`${baseUrl}/index.html?scanTest=1`, { waitUntil: 'networkidle' });
  await dismissModals(page);
  const shot = name => process.env.SCAN_SHOT ? page.screenshot({ path: `${process.env.SCAN_SHOT}-${name}.png` }) : null;

  const id = await page.evaluate(async song => {
    const id = await storeFile(new File([song], 'Edit me.musicxml', { type: 'application/xml' }));
    await storeFile(new File(['%PDF-1.4'], 'Plain.pdf', { type: 'application/pdf' }));
    addWindow({ kind: 'score', score: { fileId: id, name: 'Edit me.musicxml' } }, { w: 0.95, h: 0.85 });
    return id;
  }, SONG);
  const player = page.locator('#p-wins .sp-root');
  await player.locator('.sp-osmd svg').first().waitFor({ state: 'attached', timeout: 20000 });
  await page.waitForFunction(() => document.querySelector('#p-wins .sp-root')?.__spCtl?.sc);
  assert.equal(await player.locator('[data-sp="editscore"]').count(), 1, 'one Edit button, on the top bar');

  await page.evaluate(() => document.querySelector('#p-wins .sp-root').__spCtl.selectTo(44));
  await shot('player');
  await player.locator('.sp-top [data-sp="editscore"]').click();
  const bar45 = page.locator('#sf-ov [data-sf-play="44"]');
  await bar45.waitFor({ state: 'attached', timeout: 20000 });
  // Bar 45 is far enough down that it only shows if the editor went there.
  await page.waitForFunction(() => {
    const b = document.querySelector('#sf-ov [data-sf-play="44"]')?.closest('.sf-m-bar')?.getBoundingClientRect();
    const v = document.querySelector('#sf-score-scroll')?.getBoundingClientRect();
    return b && v && document.querySelector('#sf-score-scroll').scrollTop > 0 && b.top >= v.top - 1 && b.bottom <= v.bottom + 1;
  }, null, { timeout: 10000 });
  assert.equal(await page.evaluate(() => 'openAt' in S.resScan), false, 'a reload should start at the top as usual');
  await shot('editor');

  // A change, then Back to score: asks first, saves, and the same player shows it.
  await page.locator('#sf-osmd svg [data-sf-note]').first().click({ force: true });
  await page.keyboard.press('ArrowUp');
  await page.waitForFunction(() => !document.querySelector('#sf-undo')?.disabled);
  await page.locator('#sf-back-score').click();
  await page.locator('[data-sf-close="cancel"]').click();
  assert.equal(await page.locator('#sf-undo').isDisabled(), false, 'Cancel should keep the work');
  await page.locator('#sf-back-score').click();
  await page.locator('[data-sf-close="update"]').click();
  await player.locator('.sp-osmd svg').first().waitFor({ state: 'attached', timeout: 20000 });
  await page.waitForFunction(() => document.querySelector('#p-wins .sp-root')?.__spCtl?.sc);
  const after = await page.evaluate(() => {
    const c = document.querySelector('#p-wins .sp-root').__spCtl;
    return { windows: document.querySelectorAll('#p-wins .win').length, at: c.startAt, file: c.st.fileId, changed: c.sc.events.some(e => e.midi !== 67) };
  });
  assert.deepEqual(after, { windows: 1, at: 44, file: id, changed: true });

  // Resources → Files → More → Edit score: scores only, and no way "back" to a player it didn't come from.
  await page.evaluate(() => { RESOURCES.openTab('files'); TAB = 'resources'; go('edit'); });
  const row = page.locator(`.fm-row[data-fm-id="${id}"]`);
  await row.locator('summary').click();
  await shot('files');
  assert.equal(await page.locator('[data-fm-edit]').count(), 1, 'a PDF should not offer Edit score');
  await row.locator('[data-fm-edit]').click();
  await page.locator('#sf-osmd svg [data-sf-note]').first().waitFor({ state: 'attached', timeout: 20000 });
  assert.equal(await page.locator('#sf-back-score').count(), 0);

  // Edit from a Quick View closes the Quick View, which would otherwise cover the editor.
  await page.evaluate(id => { RESOURCES.openTab('files'); renderEditor(); FILES_MANAGER.openPreview(id); }, id);
  await page.locator('.fm-preview-overlay .sp-top [data-sp="editscore"]').click();
  await page.locator('#sf-osmd svg [data-sf-note]').first().waitFor({ state: 'attached', timeout: 20000 });
  assert.equal(await page.locator('.fm-preview-overlay').count(), 0);

  assert.deepEqual(errors, [], `Unexpected browser errors in Flow 25: ${errors.join(' | ')}`);
  await ctx.close();
  console.log('  PASS Flow 25');
}
