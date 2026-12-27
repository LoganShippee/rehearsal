// Scan & Fix on a score from the Library: change the opening clef by clicking it, answer the question
// about the song's only triplet, then update the original or save a copy. Also the same question while
// a scan is running. Uses made-up music. Run from smoke.mjs.
import assert from 'node:assert/strict';
import { newPage, dismissModals } from './helpers.mjs';
import { makeScan } from './scan-fixture.mjs';

const note = (step, octave, dur, type, extra = '') => `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>${dur}</duration><voice>1</voice><type>${type}</type>${extra}</note>`;
const third = '<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>';
const HEAD = '<attributes><divisions>6</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>F</sign><line>4</line></clef></attributes>';
const bars = [
  HEAD + note('E', 3, 24, 'whole'),
  [1, 2, 3].map(() => note('G', 3, 2, 'eighth', third)).join('') + note('A', 3, 6, 'quarter') + note('B', 3, 12, 'half'),
  note('C', 4, 12, 'half') + '<attributes><clef><sign>G</sign><line>2</line></clef></attributes>' + note('C', 5, 12, 'half'),
  note('D', 5, 24, 'whole')
];
const SONG = `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="3.1"><work><work-title>Inner title</work-title></work><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">${bars.map((b, i) => `<measure number="${i + 1}">${b}</measure>`).join('')}</part></score-partwise>`;

export async function runFlow18ScanSaved(browser, baseUrl) {
  console.log('Flow 18: Scan & Fix changes the opening clef, asks about a lone triplet, and updates or copies a Library score…');
  const { ctx, page, errors } = await newPage(browser, { width: 1440, height: 860 });
  await page.goto(`${baseUrl}/index.html?demo=1`, { waitUntil: 'networkidle' });
  await dismissModals(page);
  const id = await page.evaluate(async song => {
    await loadInOrder(SCAN_FIX_FILES);
    Object.assign(window.SCAN_CLIENT, { checkHealth: async () => ({ ok: false }), isMemberSignInRequired: () => false });
    const id = await storeFile(new File([song], 'My song.musicxml', { type: 'application/xml' }));
    document.body.innerHTML = '<div id="player" style="position:fixed;inset:0;visibility:hidden"></div><div id="scan-test-host" style="position:fixed;inset:0"></div>';
    window.__win = { sourceFileId: id, title: 'My song' };
    mountScanFix(document.getElementById('scan-test-host'), window.__win, () => { });
    return id;
  }, SONG);
  await page.locator('#sf-osmd svg .vf-clef').first().waitFor({ state: 'attached', timeout: 20000 });
  await page.waitForTimeout(600);

  // Reads a Library file back the way Score Practice does.
  const stored = fid => page.evaluate(async fid => {
    delete SP_XML[fid];
    const m = await sfParseScoreInput(await spGetXml({ fileId: fid }, () => { }), { finished: true });
    return {
      name: S.files[fid].name,
      notes: m.parts[0].measures.map(b => b.entries.filter(e => e.kind === 'note').map(e => e.step + e.octave).join(' ')).join(' | '),
      clefs: m.parts[0].measures.map((b, i) => (i ? '' : b.clefs[0].sign) + sfGetMeasureClefChanges(m, i).map(c => c.sign).join('')).join('.')
    };
  }, fid);
  const scores = () => page.evaluate(() => Object.values(S.files).map(f => f.name).filter(n => /^My song/.test(n)).sort());

  // MusicXML without a scan uses the full workspace width and starts with a compact tool row.
  assert.equal(await page.locator('.sf-orig-pane').isVisible(), false, 'no empty original pane for MusicXML-only');
  assert.equal(await page.locator('#sf-tab-tools').isVisible(), false, 'detailed tools start collapsed');
  assert.equal(await page.locator('#sf-flag-next').isHidden(), true, 'disabled flag nav stays hidden when no flags');

  // The question about the only triplet, which never holds up Save.
  const ask = page.locator('#sf-line-ask');
  assert.match(await ask.innerText(), /Found 1 triplet \(bar 2\)\. Does this song use triplets\?/);
  assert.equal(await page.locator('#sf-save-btn').isDisabled(), false, 'a question should not hold up Save');
  await ask.locator('[data-sf-ask-show]').click();
  await page.waitForTimeout(300);
  if (process.env.SCAN_SHOT) await page.screenshot({ path: `${process.env.SCAN_SHOT}-ask.png` });
  await ask.locator('[data-sf-answer="no"]').click();
  assert.match(await ask.innerText(), /Found 1 clef change \(bar 3\)\. Does this song switch clefs\?/, 'one question at a time');
  await ask.locator('[data-sf-answer="yes"]').click();
  assert.match(await ask.innerText(), /1 triplet flagged to fix/);
  assert.equal(await page.locator('[data-sf-badge="1"]').count(), 1, '"No" should flag its bar');
  await ask.locator('[data-sf-answer="yes"]').click();
  assert.equal(await ask.locator('button').count(), 0, 'the question goes away once answered');
  assert.equal(await page.locator('[data-sf-badge="1"]').count(), 0, 'and its flag too');
  assert.equal(await page.locator('#sf-flag-pill').innerText(), 'No flags', 'clear score shows No flags');

  // Click the opening clef and choose another.
  const clickClef = async n => {
    const box = await page.locator('#sf-osmd svg .vf-clef').nth(n).boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  };
  await clickClef(0);
  const pop = page.locator('.sf-clef-pop');
  await pop.waitFor({ timeout: 5000 });
  if (process.env.SCAN_SHOT) await page.screenshot({ path: `${process.env.SCAN_SHOT}-clef.png` });
  assert.match(await pop.innerText(), /m\. 1 · Piano/);
  assert.equal(await pop.locator('.sf-ebtn.on').innerText(), 'Bass');
  assert.equal(await pop.locator('#sf-clef-remove').count(), 0, 'an opening clef can not be removed');
  await pop.locator('[data-sf-clef="treble"]').click();
  await page.waitForTimeout(800);
  assert.equal(await pop.count(), 0);

  // Update the original: same file, same kind, same name, and an open player shows the change.
  await page.evaluate(id => {
    const player = document.getElementById('player');
    player.dataset.scoreWin = 'none';
    mountScore(player, { fileId: id, name: 'My song.musicxml' }, null, 'flow18');
  }, id);
  await page.locator('#player .sp-osmd svg').first().waitFor({ state: 'attached', timeout: 15000 });
  await page.locator('#sf-save-btn').click();
  await page.locator('.sf-save-pop').waitFor({ timeout: 5000 });
  if (process.env.SCAN_SHOT) await page.screenshot({ path: `${process.env.SCAN_SHOT}-save.png` });
  assert.equal(await page.locator('.sf-save-pop .sf-btn.primary').count(), 0, 'Update and Save a copy have equal visual weight');
  assert.match(await page.locator('.sf-save-fname').innerText(), /My song\.musicxml/);
  await page.locator('[data-sf-save="update"]').click();
  await page.locator('#sf-saved-banner').waitFor({ timeout: 5000 });
  assert.match(await page.locator('#sf-saved-msg').innerText(), /^Updated "My song\.musicxml"/);
  assert.equal(await page.locator('#sf-save-btn').innerText(), 'Saved', 'save button shows Saved until next edit');
  assert.deepEqual(await stored(id), { name: 'My song.musicxml', notes: 'C5 | E5 E5 E5 F5 G5 | A5 C5 | D5', clefs: 'G...' });
  assert.deepEqual(await scores(), ['My song.musicxml'], 'an update adds nothing to the Library');
  assert.equal(await page.evaluate(() => !!SP_CACHE.flow18), false, 'an open player should read the new version');

  // Browser storage failure: never announces green success, protects existing original, offers retry & download.
  await clickClef(0);
  await pop.locator('[data-sf-clef="bass"]').click();
  await page.waitForTimeout(700);
  assert.equal(await page.locator('#sf-save-btn').innerText(), 'Save to Library', 'next edit restores Save to Library');
  await page.evaluate(() => {
    document.querySelectorAll('.toast').forEach(t => t.remove());
    window.__origIdbDo = idbDo;
    idbDo = async () => { throw new Error('QuotaExceededError'); };
  });
  await page.locator('#sf-save-btn').click();
  await page.locator('[data-sf-save="update"]').click();
  await page.locator('#sf-save-error-banner').waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await page.locator('#sf-saved-banner').isVisible(), false, 'green banner must stay hidden on storage failure');
  assert.equal(await page.locator('.toast').count(), 0, 'no overlapping error/success toasts on storage failure');
  assert.equal((await stored(id)).clefs, 'G...', 'existing original stays intact after failed update');
  await page.evaluate(() => { idbDo = window.__origIdbDo; });
  await page.locator('#sf-save-retry').click();
  await page.locator('#sf-saved-banner').waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await page.locator('#sf-save-error-banner').isVisible(), false, 'retry clears persistent warning');
  // Restore treble before copy check
  await clickClef(0);
  await pop.locator('[data-sf-clef="treble"]').click();
  await page.waitForTimeout(700);
  await page.locator('#sf-save-btn').click();
  await page.locator('[data-sf-save="update"]').click();
  await page.locator('#sf-saved-banner').waitFor({ state: 'visible', timeout: 5000 });

  // Save a copy: the original stays as it was.
  await clickClef(0);
  await pop.locator('[data-sf-clef="alto"]').click();
  await page.waitForTimeout(800);
  await page.locator('#sf-save-btn').click();
  // IndexedDB still works, but the browser cannot persist the Library index.
  await page.evaluate(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'rehearsal') throw new DOMException('Full', 'QuotaExceededError');
      return set.call(this, key, value);
    };
    window.restoreStorage = () => { Storage.prototype.setItem = set; };
  });
  await page.locator('[data-sf-save="copy"]').click();
  await page.locator('#sf-save-error-banner').waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await page.locator('#sf-saved-banner').isVisible(), false);
  assert.deepEqual(await scores(), ['My song.musicxml']);
  await page.evaluate(() => window.restoreStorage());
  await page.locator('#sf-save-retry').click();
  await page.waitForFunction(() => /^Saved "My song \(copy\)\.mxl"/.test(document.querySelector('#sf-saved-msg')?.textContent || ''));
  assert.equal((await stored(id)).clefs, 'G...', 'the original keeps its clef');
  assert.deepEqual(await scores(), ['My song (copy).mxl', 'My song.musicxml']);

  // Reopening an answered score does not ask again.
  await page.evaluate(id => {
    const old = document.getElementById('scan-test-host');
    old.__sfCleanup?.();
    old.outerHTML = '<div id="scan-test-host" style="position:fixed;inset:0"></div>';
    mountScanFix(document.getElementById('scan-test-host'), { sourceFileId: id, title: 'My song' }, () => { });
  }, id);
  await page.locator('#sf-osmd svg .vf-clef').first().waitFor({ state: 'attached', timeout: 20000 });
  assert.equal(await page.locator('#sf-line-ask button').count(), 0, 'an answer is saved with the score');

  // The same question while a scan is running.
  const scan = makeScan();
  await page.evaluate(({ scan, song }) => {
    const job = { ok: true, status: 'processing', jobId: 'live', progress: 50, currentPage: 2, totalPages: 2, mimeType: 'application/pdf', scanMode: 'full', partialPages: [{ ...scan.partialPages[0], page: 1 }] };
    Object.assign(window.SCAN_CLIENT, {
      partialPageImageUrl: () => 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
      getJob: async () => job, originalUrl: () => '', matchLyrics: async () => ({ ok: false }),
      fetchOriginal: async () => new Response(new TextEncoder().encode(scan.pdf)),
      fetchPartialPageXml: async () => ({ ok: true, xml: song }),
      pollJob: async (_, opts) => { const t = setInterval(() => opts.onProgress(job, 1000), 200); await new Promise(r => { window.__stopScan = r; }); clearInterval(t); return { status: 'cancelled' }; }
    });
    const old = document.getElementById('scan-test-host');
    old.__sfCleanup?.();
    old.outerHTML = '<div id="scan-test-host" style="position:fixed;inset:0"></div>';
    window.__live = { jobId: 'live' };
    mountScanFix(document.getElementById('scan-test-host'), window.__live, () => { });
  }, { scan, song: SONG });
  const live = page.locator('#sf-qc-batch');
  await live.locator('[data-sf-answer]').first().waitFor({ timeout: 15000 });
  if (process.env.SCAN_SHOT) await page.screenshot({ path: `${process.env.SCAN_SHOT}-live.png` });
  assert.match(await live.innerText(), /Found 1 triplet \(page 1, bar 2\)\. Does this song use triplets\?/);
  assert.equal(await live.locator('[data-sf-ask-show]').innerText(), 'Show bar 2');
  await live.locator('[data-sf-ask-show]').click();
  await page.waitForTimeout(300);
  assert.equal(await page.locator('#sf-live-osmd-ov .sf-lo-bar.is-spotlight').count(), 1, 'Show bar 2 highlights bar in preview');
  assert.equal(await live.locator('[data-sf-answer="later"]').innerText(), 'Review later');
  await live.locator('[data-sf-answer="yes"]').click();
  assert.match(await live.innerText(), /Does this song switch clefs\?[\s\S]*Triplets: keeping them/);
  await live.locator('[data-sf-answer="no"]').click();
  await page.waitForTimeout(600);
  assert.match(await live.innerText(), /Clef changes: flagging them to fix/);
  assert.deepEqual(await page.evaluate(() => window.__live.songAnswers), { triplet: 'yes', clef: 'no' });
  await page.evaluate(() => window.__stopScan());

  assert.deepEqual(errors, [], `Unexpected browser errors in Flow 18: ${errors.join(' | ')}`);
  await ctx.close();
  console.log('  PASS Flow 18');
}
