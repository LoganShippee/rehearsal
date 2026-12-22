// Score Practice by verse (web/score-verses.js): the Verse choice shows only for songs with verses, the
// other verses fade, the chorus stays dark, and "All verses" follows along as it plays.
// Uses a made-up hymn. Run from smoke.mjs.
import assert from 'node:assert/strict';
import { newPage } from './helpers.mjs';

// Two bars with verses 1 and 2, then a two-bar chorus.
const hymn = verses => `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Soprano</part-name></score-part></part-list><part id="P1">${[1, 2, 3, 4].map(bar =>
  `<measure number="${bar}">${bar > 1 ? '' : '<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>'}${['C', 'D', 'E', 'F'].map((step, n) =>
    `<note><pitch><step>${step}</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type>${(bar < 3 ? verses : [1]).map(v =>
      `<lyric number="${v}"><syllabic>${n === 0 ? 'begin' : n === 1 ? 'end' : 'single'}</syllabic><text>${bar < 3 ? 'v' + v : 'all'}</text></lyric>`).join('')}</note>`).join('')}</measure>`).join('')}</part></score-partwise>`;

export async function runFlow19ScoreVerses(browser, baseUrl) {
  console.log('Flow 19: Score Practice plays one verse or all of them, and fades the other words…');
  const { ctx, page, errors } = await newPage(browser, { width: 1280, height: 800 });
  await page.goto(`${baseUrl}/embed-score.html`, { waitUntil: 'networkidle' });
  const open = async (xml, key) => {
    await page.evaluate(({ xml, key }) => {
      spStop();
      document.querySelector('.emb-stage').innerHTML = '<div class="score-host" id="verse-host"></div>';
      window.st = { fileId: hwRegisterFile(new Blob([xml]), `${key}.musicxml`), name: key, countIn: 0, metronome: false, tempo: 150 };
      window.ctl = mountScore(document.getElementById('verse-host'), window.st, () => { }, key);
    }, { xml, key });
    await page.locator('#verse-host .sp-osmd .lyrics').first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(500);
  };
  // The words still dark, once each.
  const dark = () => page.evaluate(() => [...new Set([...document.querySelectorAll('#verse-host .sp-osmd .lyrics')]
    .filter(el => getComputedStyle(el).opacity === '1').map(el => el.textContent.trim()))].sort().join(' '));
  const plays = () => page.evaluate(() => ctl.sc.perf.length);
  const choice = page.locator('#verse-host .sp-verse select');

  await open(hymn([1]), 'one-verse');
  assert.equal(await choice.count(), 0, 'a song with one verse has no Verse choice');
  assert.equal(await dark(), 'all v1');

  await open(hymn([1, 2]), 'two-verses');
  assert.deepEqual(await choice.locator('option').allInnerTexts(), ['Verse 1', 'Verse 2', 'All verses']);
  assert.deepEqual([await dark(), await plays()], ['all v1', 4], 'it starts on verse 1, with the chorus dark');
  const dashes = await page.evaluate(() => [...document.querySelectorAll('#verse-host .sp-osmd .dash')].map(el => el.classList.contains('sp-verse-off')).sort().join());
  assert.match(dashes, /false.*true/, 'hyphens fade with their verse');
  await choice.selectOption('2');
  assert.deepEqual([await dark(), await plays(), await page.evaluate(() => st.verse)], ['all v2', 4, 2]);
  if (process.env.VERSE_SHOT) await page.screenshot({ path: process.env.VERSE_SHOT });
  await page.evaluate(() => { ctl.lastW = 0; ctl.relayout(); });
  assert.equal(await dark(), 'all v2', 'a redraw keeps the choice');

  await choice.selectOption('all');
  assert.deepEqual([await dark(), await plays()], ['all v1 v2', 8], 'All plays the song twice and fades nothing until it plays');
  await page.evaluate(() => spPlay(ctl));
  await page.waitForFunction(() => ctl.playing && document.querySelector('#verse-host .sp-verse-off'));
  assert.equal(await dark(), 'all v1');
  await page.waitForFunction(() => [...document.querySelectorAll('#verse-host .sp-verse-off')].some(el => el.textContent.trim() === 'v1'), null, { timeout: 25000 });
  assert.equal(await dark(), 'all v2', 'the second time through shows verse 2');
  await page.evaluate(() => spStop());
  assert.equal(await dark(), 'all v1 v2');

  await page.evaluate(() => { Object.assign(st.loop, { on: true, a: 0, b: 0 }); spPlay(ctl); });
  await page.waitForFunction(() => [...document.querySelectorAll('#verse-host .sp-verse-off')].some(el => el.textContent.trim() === 'v1'), null, { timeout: 15000 });
  assert.equal(await dark(), 'all v2', 'looping a bar moves on to the next verse each time');
  await page.evaluate(() => spStop());

  assert.deepEqual(errors, [], `Unexpected browser errors in Flow 19: ${errors.join(' | ')}`);
  await ctx.close();
  console.log('  PASS Flow 19');
}
