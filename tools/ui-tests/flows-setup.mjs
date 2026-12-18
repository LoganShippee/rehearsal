// Manage → Class setup (web/setup-times.js, web/setup-screens.js): the three side pages, adding a class
// at the schedule's usual length, a roster from its row, and copying one screen to another class. Run from smoke.mjs.
import assert from 'node:assert/strict';
import { newPage, dismissModals } from './helpers.mjs';

export async function runFlow12ClassSetup(browser, baseUrl) {
  console.log('Flow 12: Class setup adds a class at the usual length, edits a roster, and copies a screen…');
  const { ctx, page, errors } = await newPage(browser);
  await page.goto(`${baseUrl}/index.html`, { waitUntil: 'networkidle' });
  await dismissModals(page);
  const manage = page.getByRole('button', { name: 'Manage', exact: true });
  if (await manage.count()) await manage.click();
  await page.locator('.e-top .tabs [data-action="tab"][data-tab="classes"]').click();
  assert.deepEqual(await page.locator('.cs-nav-btn > span:first-child').allInnerTexts(), ['Classes & times', 'Present screens', 'Routines & events']);

  // Classes & times: a new class goes after the last one, using this schedule's class length.
  await page.locator('[data-action="setup-sub"][data-sub="times"]').click();
  await page.locator('.st-times').waitFor();
  const len = page.locator('.st-std input').first();
  await len.fill('45');
  await page.waitForFunction(() => /lasts 45 min/.test(document.querySelector('[data-st-hint]')?.textContent || ''));
  await page.locator('[data-action-change="st-add-sel"]').selectOption('__new');
  await page.keyboard.type('Strings');
  await page.keyboard.press('Tab');
  const added = await page.evaluate(() => {
    const c = S.classes.find(x => x.name === 'Strings'), t = S.templates.find(x => x.id === ST_TPL);
    const p = c && t.periods.find(x => x.classId === c.id);
    return p && (+p.end.slice(0, 2) * 60 + +p.end.slice(3)) - (+p.start.slice(0, 2) * 60 + +p.start.slice(3));
  });
  assert.equal(added, 45, 'the new class should last the schedule’s 45 minutes');

  // The roster opens under its row and the count follows typing.
  const row = page.locator('.st-trow').first();
  await row.locator('.st-roster-btn').click();
  await page.locator('.st-trow.open textarea').fill('Avery\nJordan\nSam');
  assert.equal(await page.locator('.st-trow.open [data-st-n]').innerText(), '3');

  // Present screens: copy the first class's look and plan to the second, then undo.
  await page.locator('[data-action="setup-sub"][data-sub="screens"]').click();
  assert.equal(await page.locator('.scr-card').count(), await page.evaluate(() => S.classes.length), 'one screen per class');
  const before = await page.evaluate(() => JSON.stringify(S.classes[1]));
  await page.locator('.scr-card').first().locator('.scr-copy').click();
  await page.locator('#scr-bar').waitFor();
  assert.ok(await page.locator('.scr-apply').isDisabled(), 'Copy waits for a class to be ticked');
  await page.locator('.scr-card').nth(1).locator('input[type="checkbox"]').check();
  await page.locator('.scr-part[data-k="plan"]').click();
  await page.locator('.scr-apply').click();
  const same = await page.evaluate(() => JSON.stringify(S.classes[0].theme) === JSON.stringify(S.classes[1].theme)
    && S.classes[0].agenda.map(a => a.text).join('|') === S.classes[1].agenda.map(a => a.text).join('|'));
  assert.ok(same, 'the second class should get the first one’s look and plan');
  await page.locator('.toast button', { hasText: 'Undo' }).click();
  assert.equal(await page.evaluate(() => JSON.stringify(S.classes[1])), before, 'Undo puts the second class back');

  // Quick edit: the section tabs switch, and the live preview is there.
  await page.locator('[data-action="scr-sec"][data-k="look"]').click();
  await page.locator('.scr-edit .themes').waitFor();
  await page.locator('#sc-screen-box .sc-screen').waitFor();

  assert.deepEqual(errors, [], 'no page errors');
  await ctx.close();
  console.log('  PASS Flow 12');
}
