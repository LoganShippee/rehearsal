// Scan & Fix: the question about something the scan changed by itself (web/scan-repair-asks.js). The made-up
// scan has a flat in one voice's key signature for two bars, which the app takes for a misread and removes.
import assert from 'node:assert/strict';
import { newPage, dismissModals } from './helpers.mjs';
import { makeScan } from './scan-fixture.mjs';

const flatForTwoBars = xml => {
  const key = fifths => `<attributes><key><fifths>${fifths}</fifths></key></attributes>`;
  return xml.replace(/<measure number="3">/, `$&${key(-1)}`).replace(/<measure number="5">(<print[^>]*>)?/, `$&${key(0)}`);
};

// The same scan in 6/8. In bars 2 and 4 the Soprano has a beamed pair and a hole where a duplet belongs, which
// the beam makes clear, and the Alto is an eighth short, which several fixes would explain.
const shortBars = xml => {
  const note = (duration, type, extra = '') => `<note><pitch><step>G</step><octave>4</octave></pitch><duration>${duration}</duration><voice>1</voice><type>${type}</type>${extra}</note>`;
  const eighths = n => Array.from({ length: n }, (_, i) =>
    note(1, 'eighth', `<beam number="1">${i === 0 ? 'begin' : i === n - 1 ? 'end' : 'continue'}</beam>`)).join('');
  const dotted = note(3, 'quarter', '<dot/>');
  const short = { P1: `${eighths(2)}<forward><duration>1</duration></forward>${eighths(3)}`, P2: dotted + note(2, 'quarter') };
  return xml.replace(/<divisions>1</g, '<divisions>2<').replace(/<beats>4<\/beats><beat-type>4</g, '<beats>6</beats><beat-type>8<')
    .replace(/<part id="(P\d)">.*?<\/part>/g, (part, id) => part.replace(/(<measure number="(\d+)">.*?)<note>.*?(<\/measure>)/g,
      (_, start, bar, end) => start + (bar === '2' || bar === '4' ? short[id] : dotted + dotted) + end));
};

async function openScan(browser, baseUrl, hints, edit = flatForTwoBars) {
  const made = await newPage(browser, { width: 1440, height: 860 });
  const { page } = made, scan = makeScan();
  scan.xml = edit(scan.xml);
  await page.goto(`${baseUrl}/index.html?demo=1`, { waitUntil: 'networkidle' });
  await dismissModals(page);
  await page.evaluate(async ({ scan, hints }) => {
    await loadInOrder(SCAN_FIX_FILES);
    const job = { ok: true, status: 'done', jobId: 'made-up-repairs', mimeType: 'application/pdf', scanMode: 'full', rawMusicxml: scan.xml, hints, partialPages: scan.partialPages };
    Object.assign(window.SCAN_CLIENT, {
      checkHealth: async () => ({ ok: true, available: true }),
      isMemberSignInRequired: () => false,
      matchLyrics: async () => ({ ok: false }),
      originalUrl: () => '',
      getJob: async () => job,
      fetchOriginal: async () => new Response(new TextEncoder().encode(scan.pdf))
    });
    document.body.innerHTML = '<div id="scan-test-host" style="position:fixed;inset:0"></div>';
    mountScanFix(document.getElementById('scan-test-host'), { jobId: job.jobId }, () => { });
  }, { scan, hints });
  await page.locator('#sf-osmd svg [data-sf-note]').first().waitFor({ state: 'attached', timeout: 20000 });
  await page.waitForTimeout(900);
  return { ...made, ask: page.locator('#sf-line-ask'), flags: () => page.locator('#sf-flag-pill').innerText() };
}

export async function runFlow21ScanRepairs(browser, baseUrl) {
  console.log('Flow 21: Scan & Fix asks about a key signature it changed by itself…');
  const { ctx, page, errors, ask, flags } = await openScan(browser, baseUrl, null);
  assert.match(await ask.innerText(), /Bars 3–4: we changed the key to no sharps or flats\. OK\?/);
  const cut = () => ask.locator('.sf-line-ask-text').evaluate(el => el.scrollWidth > el.clientWidth + 1);
  assert.equal(await cut(), false, 'the whole question should be readable');
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/repair-ask.png` });
  const before = await flags();
  assert.equal(before, 'Review (1 question)');
  await page.locator('#sf-flag-pill').click();
  await page.getByRole('button', { name: 'Go to question' }).click();
  assert.equal(await ask.locator('button:focus').count(), 1, 'the review panel returns focus to the question');
  await page.locator('[data-sf-repair-show]').click();
  await page.waitForTimeout(500);
  assert.equal(await flags(), before, 'looking should not flag anything');
  await page.locator('[data-sf-repair-answer="no"]').click();
  await page.waitForTimeout(500);
  assert.equal(await flags(), 'Review (1 flag)', '"Flag it" should add a flag');
  assert.equal(await page.locator('[data-sf-repair-answer]').count(), 0, 'the question should go once answered');
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/repair-flagged.png` });
  assert.deepEqual(errors, [], `Unexpected browser errors: ${errors.join(' | ')}`);
  await ctx.close();

  const right = await openScan(browser, baseUrl, null);
  await right.page.locator('[data-sf-repair-answer="yes"]').click();
  await right.page.waitForTimeout(500);
  assert.equal(await right.flags(), 'No flags', '"Yes" should clear the question without adding a flag');
  assert.equal(await right.page.locator('#sf-flag-next').isHidden(), true, 'disabled flag nav is hidden when clear');
  assert.equal(await right.page.locator('[data-sf-repair-answer]').count(), 0, 'and the question should go');
  await right.ctx.close();

  const told = await openScan(browser, baseUrl, { keyMode: 'single', keyFifths: 0 });
  assert.equal(await told.page.locator('[data-sf-repair-answer]').count(), 0, 'nothing to ask when the teacher gave the key before scanning');
  await told.ctx.close();
  console.log('  PASS Flow 21');
}

export async function runFlow23ScanRhythmFixes(browser, baseUrl) {
  console.log('Flow 23: Scan & Fix says how sure it is of each rhythm fix, and Undo takes one back…');
  const { ctx, page, errors, flags } = await openScan(browser, baseUrl, null, shortBars);
  const fixes = page.locator('[data-sf-autofix]');
  const title = page.locator('#sf-flag-panel-title');
  await page.evaluate(() => {
    const real = window.sfSuggestRhythmFixes;
    window.barsAskedAbout = [];
    window.sfSuggestRhythmFixes = (model, report) => {
      window.barsAskedAbout.push(report.measures.map(m => m.measureIndex + 1).join());
      return real(model, report);
    };
  });
  const before = await flags();
  assert.match(await page.locator('#sf-save-gate-hint').innerText(), /Review \d+ flags? to save/, 'save gate hint sits beside disabled Save');
  await page.locator('#sf-flag-next').click();
  await fixes.first().waitFor({ timeout: 5000 });
  assert.match(await page.locator('.sf-flag-strip-title').innerText(), /^Bar 2 is missing/, 'flag leads with plain musical headline');
  assert.match(await page.locator('.sf-flag-confidence').innerText(), /Scan confidence: \d+%/, 'confidence sits below musical explanation');
  await page.locator('[data-sf-fix-preview="autofix:0"]').click();
  await page.locator('#sf-fix-preview-card').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('#sf-fix-preview-cancel').click();
  assert.equal(await page.locator('#sf-fix-preview-card').count(), 0, 'canceling preview closes it cleanly');
  const labels = await fixes.allInnerTexts();
  assert.equal(labels[0], 'Likely fix for Soprano: change 2 notes from G4 on beat 1 to a duplet');
  assert.ok(labels.length > 1 && labels.length <= 4, `a few choices at most: ${labels.join(' | ')}`);
  assert.ok(labels.slice(1).every(l => l.startsWith('Possible fix for Alto: ')), labels.join(' | '));
  assert.doesNotMatch(await page.locator('#sf-flag-strip').innerText(), /auto-fix/i);
  const cut = await fixes.evaluateAll(els => els.some(el => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1));
  assert.equal(cut, false, 'every label should be readable');
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/rhythm-fixes.png` });

  await fixes.first().click();
  await page.waitForTimeout(500);
  assert.ok(!(await fixes.allInnerTexts()).some(l => l.includes('Soprano')), 'a click fixes the Soprano');
  await page.locator('#sf-undo').click();
  await page.waitForTimeout(500);
  assert.deepEqual(await fixes.allInnerTexts(), labels, 'one Undo brings the bar and its choices back');
  assert.equal(await flags(), before);

  for (let left = 4; left && await fixes.count(); left--) {
    await fixes.first().click();
    await page.waitForTimeout(500);
  }
  assert.equal(await fixes.count(), 0, 'once both voices fill the bar there is nothing left to offer');
  assert.deepEqual(await page.evaluate(() => [...new Set(window.barsAskedAbout)]), ['2'], 'only the open bar is worked out');

  await page.locator('#sf-flag-next').click();
  await fixes.first().waitFor({ timeout: 5000 });
  assert.equal(await title.innerText(), 'Measure 4');
  assert.deepEqual(await fixes.allInnerTexts(), labels, 'a later bar gets its own fixes for both voices');
  await fixes.first().click();
  await page.waitForTimeout(500);
  assert.equal(await title.innerText(), 'Measure 4');
  assert.ok(!(await fixes.allInnerTexts()).some(l => l.includes('Soprano')), 'and a click changes that bar');
  assert.deepEqual(errors, [], `Unexpected browser errors: ${errors.join(' | ')}`);
  await ctx.close();
  console.log('  PASS Flow 23');
}
