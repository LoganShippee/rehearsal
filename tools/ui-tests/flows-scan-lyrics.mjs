// Scan & Fix lyrics (web/scan-lyric-shift.js): correcting a word that belongs one note earlier offers
// to slide the rest of the line, and the button does it in one step that Undo takes back. Uses the
// made-up scan. Run from smoke.mjs.
import assert from 'node:assert/strict';
import { newPage, dismissModals } from './helpers.mjs';
import { makeScan } from './scan-fixture.mjs';

// Soprano, measures 1 and 2: the scan put every word one note late.
const PRINTED = ['we', 'know', 'the', 'way', 'home', 'again', 'now'];
const lateWords = xml => {
  const [, before, soprano, rest] = xml.match(/^([\s\S]*?<part id="P1">)([\s\S]*?)(<\/part>[\s\S]*)$/);
  const words = ['oh', ...PRINTED];
  let i = 0;
  const line = soprano.replace(/<lyric[\s\S]*?<\/lyric>/g, '').replace(/<\/note>/g, end => {
    const word = words[i++];
    return word ? `<lyric number="1"><syllabic>single</syllabic><text>${word}</text></lyric>${end}` : end;
  });
  return before + line + rest;
};

// The alto sings in bar 1 and not again until page 2: accepting a suggestion must not go there. Typing
// one voice at a time, that means staying put; with every voice on, the soprano would come next.
async function assertTabStaysPut(page, scan) {
  const rest = '<note><rest measure="yes"/><duration>4</duration><voice>1</voice></note>';
  const [soprano, alto] = scan.xml.split('<part id="P2">');
  const quiet = `${soprano}<part id="P2">${alto.replace(/(<measure number="(\d+)">)([\s\S]*?)(<\/measure>)/g,
    (all, open, number, body, close) => (+number > 1 && +number < 12 ? open + (body.match(/<print[^>]*>/) || [''])[0] + rest + close : all))}`;
  // The matched copy has a word on the alto's last note in bar 1.
  const [before, after] = quiet.split('<part id="P2">');
  let n = 0;
  const matched = `${before}<part id="P2">${after.replace(/<\/note>/g, end => (++n === 4 ? `<lyric number="1"><syllabic>single</syllabic><text>dove</text></lyric>${end}` : end))}`;
  await page.evaluate(({ quiet, matched }) => {
    sfSetEveryVoice(false);
    const old = SCAN_CLIENT.getJob;
    SCAN_CLIENT.getJob = async () => ({ ...await old(), rawMusicxml: quiet });
    SCAN_CLIENT.matchLyrics = async () => ({ ok: true, musicxml: matched });
    document.body.innerHTML = '<div id="scan-test-host" style="position:fixed;inset:0"></div>';
    mountScanFix(document.getElementById('scan-test-host'), { jobId: 'made-up-2' }, () => { });
  }, { quiet, matched });
  await page.locator('#sf-osmd [data-sf-note="p1_m0_e4"], #sf-osmd [data-sf-note^="p1_m0_"]').first().waitFor({ state: 'attached', timeout: 20000 });
  await page.waitForTimeout(900);
  const last = await page.evaluate(() => {
    const r = [...document.querySelectorAll('#sf-osmd [data-sf-note^="p1_m0_"]')].at(-1).querySelector('.vf-notehead').getBoundingClientRect();
    return [r.x + r.width / 2, r.y + r.height / 2];
  });
  await page.mouse.click(...last);
  await page.keyboard.press('Meta+l');
  await page.waitForTimeout(900);
  await page.keyboard.press('Tab');
  await page.waitForTimeout(900);
  const seen = await page.evaluate(() => [document.body.innerText.match(/Page \d+ of/)[0], document.querySelector('.sf-m-bar.is-current')?.dataset.sfBar,
    [...document.querySelectorAll('#sf-osmd [data-sf-lyric]')].some(e => e.textContent.trim() === 'dove')]);
  assert.deepEqual(seen, ['Page 1 of', '0', true], 'Tab should fill the word in and stay in that bar');
  await page.evaluate(() => sfSetEveryVoice(true));
}

// With more than one verse, a note under the lyric box says which verse this is and how to switch.
async function assertVersesAreExplained(page, scan) {
  const verses = scan.xml.replace(/<lyric number="1">(<syllabic>single<\/syllabic><text>)(\w+)/g,
    (all, open, word) => `<lyric number="2">${open}${word}2</text></lyric>${all}`);
  const open = async (xml, jobId) => {
    await page.evaluate(({ xml, jobId }) => {
      const old = SCAN_CLIENT.getJob;
      SCAN_CLIENT.getJob = async () => ({ ...await old(), rawMusicxml: xml });
      SCAN_CLIENT.matchLyrics = async () => ({ ok: false });
      document.body.innerHTML = '<div id="scan-test-host" style="position:fixed;inset:0"></div>';
      mountScanFix(document.getElementById('scan-test-host'), { jobId }, () => { });
    }, { xml, jobId });
    await page.locator('#sf-osmd [data-sf-lyric]').first().waitFor({ state: 'attached', timeout: 20000 });
    await page.waitForTimeout(900);
    await page.locator('#sf-osmd [data-sf-lyric][data-sf-lyric-verse="1"]').first().dblclick();
  };
  const tip = page.locator('.sf-verse-tip'), now = page.locator('.sf-verse-now'), how = page.locator('.sf-verse-how');
  const input = page.locator('#sf-inline-in');

  await open(scan.xml, 'one-verse');
  await input.waitFor();
  assert.equal(await tip.count(), 0, 'one verse needs no note');

  await open(verses, 'two-verses');
  await tip.waitFor({ timeout: 5000 });
  assert.equal(await now.innerText(), 'Verse 1 of 2');
  assert.equal(await how.isVisible(), true, 'the first time, it says which keys to press');
  const clear = await page.evaluate(() => {
    const note = document.querySelector('.sf-verse-tip').getBoundingClientRect();
    const id = document.querySelector('#sf-osmd .sf-lyric-being-edited').dataset.sfLyric;
    return note.top >= document.querySelector(`#sf-osmd [data-sf-lyric="${id}"][data-sf-lyric-verse="2"]`).getBoundingClientRect().bottom - 1;
  });
  assert.equal(clear, true, 'the note should not cover the second verse');
  if (process.env.VERSE_SHOT) await page.screenshot({ path: process.env.VERSE_SHOT });
  const first = await input.inputValue();
  await input.press('ArrowDown');
  await page.waitForTimeout(400);
  assert.deepEqual([await now.innerText(), await input.inputValue()], ['Verse 2 of 2', `${first}2`]);
  assert.equal(await how.isVisible(), false, 'the explanation goes away once used');
  await tip.getByRole('button', { name: 'Verse above' }).click();
  await page.waitForTimeout(400);
  assert.deepEqual([await now.innerText(), await input.inputValue()], ['Verse 1 of 2', first]);
  assert.equal(await input.evaluate(el => el === document.activeElement), true, 'the buttons keep the cursor in the lyric box');
  await input.press('Escape');
  assert.equal(await tip.isVisible(), false);
}

// A line with a verse fewer than its neighbours gets one question, and a line of words can change verse.
async function assertVersesCanBeFixed(page, scan) {
  // Soprano lines: bars 1-4, 5-7, 8-9 on page 1, then 10-12 and 13-14. Bars 5 to 7 lost verse 2.
  const [soprano, alto] = scan.xml.replace(/<lyric[\s\S]*?<\/lyric>/g, '').split('<part id="P2">');
  const lyric = (verse, text) => `<lyric number="${verse}"><syllabic>single</syllabic><text>${text}</text></lyric>`;
  const xml = `${soprano.replace(/(<measure number="(\d+)">)([\s\S]*?)(<\/measure>)/g, (all, open, number, body, close) =>
    open + body.replace(/<\/note>/g, end => (body.includes('<rest') ? '' : lyric(1, `one${number}`) + (+number >= 5 && +number <= 7 ? '' : lyric(2, `two${number}`))) + end) + close)}<part id="P2">${alto}`;
  await page.evaluate(xml => {
    const old = SCAN_CLIENT.getJob;
    SCAN_CLIENT.getJob = async () => ({ ...await old(), rawMusicxml: xml });
    document.body.innerHTML = '<div id="scan-test-host" style="position:fixed;inset:0"></div>';
    mountScanFix(document.getElementById('scan-test-host'), { jobId: 'lost-verse' }, () => { });
  }, xml);
  const ask = page.locator('#sf-line-ask'), input = page.locator('#sf-inline-in');
  await ask.getByRole('button', { name: 'Add verse 2' }).waitFor({ timeout: 20000 });
  await page.waitForTimeout(900);
  assert.match(await ask.innerText(), /^Bars 5–7: is this the chorus, or is a verse missing\?/);
  if (process.env.VERSE_SHOT) await page.screenshot({ path: process.env.VERSE_SHOT.replace('.png', '-ask.png') });
  await ask.getByRole('button', { name: 'Add verse 2' }).click();
  await input.waitFor();
  assert.deepEqual([await page.locator('.sf-verse-now').innerText(), await input.inputValue()], ['Verse 2 of 2', ''], 'it opens the missing verse, ready to type');
  assert.equal(await ask.locator('button').count(), 0, 'an answered question goes away');
  await input.press('Escape');

  const verses = async () => page.evaluate(() => [...document.querySelectorAll('#sf-osmd [data-sf-lyric]')]
    .filter(el => /^(one|two)(1|4)$/.test(el.textContent.trim())).map(el => el.textContent.trim() + el.dataset.sfLyricVerse).filter((t, i, all) => all.indexOf(t) === i).sort().join(' '));
  assert.equal(await verses(), 'one11 one41 two12 two42');
  await page.locator('#sf-osmd [data-sf-lyric][data-sf-lyric-verse="1"]').first().click();
  await page.locator('#sf-tab-words').click();
  if (process.env.VERSE_SHOT) await page.screenshot({ path: process.env.VERSE_SHOT.replace('.png', '-move.png') });
  await page.getByRole('button', { name: 'Swap with verse 2' }).click();
  await page.waitForTimeout(900);
  assert.equal(await verses(), 'one12 one42 two11 two41', 'the whole line trades verses');
  await page.locator('#sf-undo').click();
  await page.waitForTimeout(900);
  assert.equal(await verses(), 'one11 one41 two12 two42', 'one Undo puts the line back');
}

async function assertEditFillsMatchingPart(page) {
  const [soprano, alto] = makeScan().xml.split('<part id="P2">');
  const xml = soprano + '<part id="P2">' + alto.replace(/<lyric[\s\S]*?<\/lyric>/g, '');
  await page.evaluate(xml => {
    const old = SCAN_CLIENT.getJob;
    SCAN_CLIENT.getJob = async () => ({ ...await old(), rawMusicxml: xml });
    SCAN_CLIENT.matchLyrics = async () => ({ ok: false });
    document.body.innerHTML = '<div id="scan-test-host" style="position:fixed;inset:0"></div>';
    mountScanFix(document.getElementById('scan-test-host'), { jobId: 'fill-lyrics' }, () => { });
  }, xml);
  const sopranoWord = page.locator('#sf-osmd [data-sf-lyric^="p0_m0_"]').first();
  const altoWord = page.locator('#sf-osmd [data-sf-lyric^="p1_m0_"]').first();
  await sopranoWord.dblclick();
  const input = page.locator('#sf-inline-in');
  await input.fill('night');
  await input.press('Space');
  await altoWord.waitFor({ state: 'attached' });
  assert.equal((await altoWord.textContent()).trim(), 'night', 'the first edit fills Alto before leaving the bar');
  await input.press('Tab');
  await input.press('Escape');
  await page.locator('#sf-undo').click();
  await altoWord.waitFor({ state: 'detached' });
  assert.equal((await sopranoWord.textContent()).trim(), 'night', 'one Undo keeps the teacher’s edit');
}

// "Double, double, toil": the alto answers two beats after the soprano. After the soprano's bar the box
// moves to the alto, suggests the same words, and comes back.
async function assertEveryVoiceBarByBar(page) {
  const rest = '<note><rest/><duration>2</duration><voice>1</voice><type>half</type></note>';
  const [soprano, alto] = makeScan().xml.replace(/<lyric[\s\S]*?<\/lyric>/g, '').split('<part id="P2">');
  const half = (part, first) => part.replace(/(<measure number="[19]">)([\s\S]*?)(<\/measure>)/g, (all, open, body, close) => {
    const notes = body.match(/<note>[\s\S]*?<\/note>/g).slice(0, 2).join('');
    return open + body.replace(/<note>[\s\S]*<\/note>/, first ? notes + rest : rest + notes) + close;
  });
  const xml = `${half(soprano, true)}<part id="P2">${half(alto, false)}`;
  await page.evaluate(xml => {
    const old = SCAN_CLIENT.getJob;
    SCAN_CLIENT.getJob = async () => ({ ...await old(), rawMusicxml: xml });
    SCAN_CLIENT.matchLyrics = async () => ({ ok: false });
    document.body.innerHTML = '<div id="scan-test-host" style="position:fixed;inset:0"></div>';
    mountScanFix(document.getElementById('scan-test-host'), { jobId: 'double' }, () => { });
  }, xml);
  const input = page.locator('#sf-inline-in'), tip = page.locator('.sf-route-tip');
  const where = () => page.evaluate(() => document.activeElement?.id === 'sf-inline-in' &&
    [document.querySelector('.sf-m-bar.is-current')?.dataset.sfBar, document.querySelector('.sf-route-now')?.textContent || '', document.activeElement.placeholder]);
  const startAt = async (bar = 0) => {
    const note = page.locator(`#sf-osmd [data-sf-note^="p0_m${bar}_"] .vf-notehead`).first();
    await note.waitFor({ state: 'attached', timeout: 20000 });
    await page.waitForTimeout(900);
    const r = await note.boundingBox();
    await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
    await page.keyboard.press('Meta+l');
    await input.waitFor();
  };
  await startAt();
  await input.pressSequentially('Dou-');
  await page.waitForTimeout(400);
  assert.equal(await tip.count(), 0, 'nothing to explain in the first voice');
  await input.pressSequentially('ble, ');
  await tip.waitFor({ timeout: 5000 });
  await page.waitForTimeout(700);
  assert.deepEqual(await where(), ['0', 'Alto, bar 1', 'Dou-'], 'the alto comes next, with the soprano’s first word offered');
  assert.match(await tip.innerText(), /you’ll go back to Soprano\.[\s\S]*Every voice, bar by bar[\s\S]*Turn off/);
  if (process.env.ROUTE_SHOT) await page.screenshot({ path: process.env.ROUTE_SHOT });
  await input.press('Tab');
  await page.waitForTimeout(500);
  assert.equal((await where())[2], 'ble,');
  await tip.getByRole('button', { name: 'Got it' }).click();
  assert.equal(await tip.innerText(), 'Alto, bar 1', 'only the short label stays');
  if (process.env.ROUTE_SHOT) await page.screenshot({ path: process.env.ROUTE_SHOT.replace('.png', '-label.png') });
  await input.press('Tab');
  await page.waitForTimeout(700);
  assert.deepEqual(await where(), ['1', '', ''], 'then back to the soprano, one bar on');
  // Bar 2 has the same rhythm in both voices, so it fills in and the soprano carries on.
  await input.pressSequentially('toil and trou- ');
  await page.waitForTimeout(300);
  await input.pressSequentially('ble ');
  await page.waitForTimeout(700);
  assert.deepEqual(await where(), ['2', '', ''], 'a bar that filled itself in is not visited');
  await input.press('Escape');

  // Turned off, it stays in one voice.
  await page.locator('#sf-tab-words').click();
  const toggle = page.locator('[data-sf-ed="toggle-every-voice"]');
  assert.equal(await toggle.getAttribute('aria-pressed'), 'true', 'on to begin with');
  if (process.env.ROUTE_SHOT) await page.screenshot({ path: process.env.ROUTE_SHOT.replace('.png', '-tab.png') });
  await toggle.click();
  assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
  await toggle.click();
  assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
  const reopen = async (bar = 0) => {
    await page.evaluate(() => {
      localStorage.removeItem('sfLyricsEveryVoiceSeen');
      document.body.innerHTML = '<div id="scan-test-host" style="position:fixed;inset:0"></div>';
      mountScanFix(document.getElementById('scan-test-host'), { jobId: 'double-2' }, () => { });
    });
    await startAt(bar);
    await input.pressSequentially('Dou-ble, ');
    await page.waitForTimeout(700);
  };
  // Bar 9 is on the page's last line, where there is no room under the staff.
  await reopen(8);
  if (process.env.ROUTE_SHOT) await page.screenshot({ path: process.env.ROUTE_SHOT.replace('.png', '-low.png') });
  assert.equal(await page.evaluate(() => {
    const note = document.querySelector('.sf-route-tip').getBoundingClientRect(), box = document.activeElement.getBoundingClientRect();
    const music = document.querySelector('#sf-score-scroll').getBoundingClientRect();
    return note.bottom <= music.bottom && note.top >= music.top && (note.bottom <= box.top || note.top >= box.bottom);
  }), true, 'the whole note shows, without covering the lyric box');
  await input.press('Escape');

  await reopen();
  await tip.getByRole('button', { name: 'Turn off' }).click();
  await page.waitForTimeout(700);
  assert.deepEqual(await where(), ['1', '', ''], 'Turn off goes back to the soprano');
  await input.press('Escape');
  assert.equal(await page.evaluate(() => sfEveryVoiceOn()), false);
  await reopen();
  assert.deepEqual(await where(), ['1', '', ''], 'one voice at a time when it is off');
  await input.press('Escape');
  await page.evaluate(() => sfSetEveryVoice(true));
}

export async function runFlow15ScanLyricShift(browser, baseUrl) {
  console.log('Flow 15: Scan & Fix offers to shift the rest of a line that is one note off…');
  const { ctx, page, errors } = await newPage(browser, { width: 1440, height: 860 });
  await page.goto(`${baseUrl}/index.html?demo=1`, { waitUntil: 'networkidle' });
  await dismissModals(page);
  const scan = makeScan();
  scan.xml = lateWords(scan.xml);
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
  await page.locator('#sf-osmd svg [data-sf-lyric]').first().waitFor({ state: 'attached', timeout: 20000 });
  await page.waitForTimeout(800);

  const line = async () => (await page.locator('#sf-osmd [data-sf-lyric]').allTextContents()).map(t => t.trim()).slice(0, 8);
  const lineBecomes = async (want, when) => {
    let seen;
    for (let tries = 0; tries < 20; tries++) {
      seen = await line();
      if (String(seen) === String(want)) return;
      await page.waitForTimeout(200);
    }
    assert.deepEqual(seen, want, when);
  };
  const late = ['oh', ...PRINTED];
  await lineBecomes(late, 'the scan starts one note late');

  await page.locator('#sf-osmd [data-sf-lyric]').first().dblclick();
  const input= page.locator('#sf-inline-in');
  await input.fill('oh!');
  await input.press('Space');
  await page.waitForTimeout(400);
  assert.equal(await page.locator('.sf-lyric-shift').count(), 0, 'respelling a word should not offer a shift');

  await page.locator('#sf-osmd [data-sf-lyric]').first().dblclick();
  await input.fill('we');
  await input.press('Space');
  const offer = page.locator('.sf-lyric-shift');
  await offer.waitFor({ timeout: 5000 });
  if (process.env.SCAN_SHOT) await page.screenshot({ path: process.env.SCAN_SHOT });
  assert.match(await offer.innerText(), /^Shift the next 6 words to match\?$/);
  assert.equal(await input.evaluate(el => el === document.activeElement), true, 'the offer should not take the cursor');
  await lineBecomes(['we', ...PRINTED], 'showing the offer does not shift any words');
  await offer.click();
  await page.waitForTimeout(600);
  assert.equal(await input.inputValue(), 'know', 'the lyric box should show the shifted word');
  assert.equal(await offer.count(), 0, 'the offer goes away once used');
  await input.press('Escape');
  // The alto's only word comes next once the soprano has one fewer.
  await lineBecomes([...PRINTED, 'la'], 'every word moves one note earlier');
  await page.locator('#sf-undo').click();
  await lineBecomes(['we', ...PRINTED], 'one Undo takes the whole shift back');

  await assertTabStaysPut(page, scan);
  await assertVersesAreExplained(page, scan);
  await assertVersesCanBeFixed(page, scan);
  await assertEditFillsMatchingPart(page);
  await assertEveryVoiceBarByBar(page);
  assert.deepEqual(errors, [], `Unexpected browser errors in Flow 15: ${errors.join(' | ')}`);
  await ctx.close();
  console.log('  PASS Flow 15');
}
