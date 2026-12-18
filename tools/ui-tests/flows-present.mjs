// More WebKit UI flows: everything in ＋ Open, drawing with Annotate, the teacher Homework
// screen in Local Preview mode, and the stand-alone pages. Run from smoke.mjs.
import assert from 'node:assert/strict';
import { newPage, dismissModals, openTeacherHomework } from './helpers.mjs';

// Menu items that open a system file picker, go full screen or rearrange other windows:
// nothing to check on their own, and a picker would hang the test.
const OPEN_MENU_SKIP = new Set(['win-menu', 'wm-file', 'fullscreen', 'win-tile', 'clip-open']);

const winCount = page => page.locator('#p-wins > .win[data-win]').count();

async function openWindowMenu(page) {
  await page.locator('[data-dock-id="window"]').click();
  await page.locator('#win-menu-host [data-action]').first().waitFor();
}

// Floating tools (Noise, Signal…) sit above windows, so close those first.
async function closeAllWindows(page) {
  const toolClose = page.locator('#p-tools [data-action="tool-close"]');
  for (let i = 0; i < 10 && await toolClose.count(); i++) {
    await toolClose.first().click();
    await page.waitForTimeout(150);
  }
  for (let i = 0; i < 20 && await winCount(page); i++) {
    await page.locator('#p-wins > .win[data-win] [data-action="win-close"]').first().click();
    await page.waitForTimeout(150);
  }
}

// Painted (non-transparent) pixels on the Annotate canvas.
const inkPixels = page => page.evaluate(() => {
  const c = document.querySelector('#ink canvas');
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let n = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i]) n++;
  return n;
});

async function drawStroke(page, x, y) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 15; i++) await page.mouse.move(x + i * 12, y + i * 6);
  await page.mouse.up();
  await page.waitForTimeout(150);
}

async function checkWelcome(browser, baseUrl) {
  for (const choice of ['empty', 'sample', 'close']) {
    const { ctx, page, errors } = await newPage(browser, { width: 900, height: 700 });
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.locator(`[data-fr-prog="${choice === 'empty' ? 3 : 1}"]`).click();
    if (choice === 'close') await page.keyboard.press('Escape');
    else {
      await page.locator(`[data-wn="${choice}"]`).click();
      const field = choice === 'empty' ? '[data-ie-pubnotes]' : '#p-stage [data-board]';
      assert.ok(await page.locator(field).evaluate(el => document.activeElement === el));
      if (choice === 'empty') {
        assert.equal(await page.locator('[data-ie-notes]').count(), 0);
        for (const sel of ['.ie-done', '[data-action="ag-add"]', field]) {
          assert.ok(await page.locator(sel).evaluate(el => {
            const r = el.getBoundingClientRect(), side = el.closest('#p-side').getBoundingClientRect();
            return r.top >= side.top - 1 && r.bottom <= side.bottom + 1;
          }), `${sel} should be visible in the first editor`);
        }
      }
      await page.keyboard.type('First rehearsal prompt');
      await page.keyboard.press('Tab');
      await page.waitForTimeout(700); // public notes save after the teacher stops typing
      if (choice === 'empty') await page.locator('.ie-done').click();
      assert.equal(await page.locator('[data-action="tour-skip"]').count(), 0);
    }
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#p-title').waitFor();
    await page.waitForTimeout(850); // cover the delayed welcome and tour
    assert.equal(await page.locator('#wn-modal, [data-action="tour-skip"]').count(), 0);
    if (choice === 'close') assert.equal(await page.evaluate(() => S.classes.length), 4);
    else {
      assert.match(await page.locator('#p-title').innerText(), choice === 'sample' ? /Band/ : /General Music/);
      assert.match(await page.locator('#p-body').innerText(), /First rehearsal prompt/);
    }
    assert.deepEqual(errors, []);
    await ctx.close();
  }
}

export async function runFlow5OpenMenuSweep(browser, baseUrl) {
  await checkWelcome(browser, baseUrl);
  console.log('Flow 5: Every ＋ Open menu item opens without errors…');
  const { ctx, page, errors } = await newPage(browser);
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await dismissModals(page);

  // Give each item a selector from its own data-* attributes (plus its place among
  // items with the same attributes), so the list stays right if the menu is rebuilt.
  await openWindowMenu(page);
  const items = await page.evaluate(skip => {
    const seen = {};
    return [...document.querySelectorAll('#win-menu-host [data-action]')]
      .filter(el => !skip.includes(el.dataset.action))
      .map(el => {
        const sel = '#win-menu-host ' + [...el.attributes]
          .filter(a => a.name.startsWith('data-'))
          .map(a => `[${a.name}="${CSS.escape(a.value)}"]`).join('');
        const nth = seen[sel] = (seen[sel] ?? -1) + 1;
        return { sel, nth, label: `${el.dataset.action} "${el.textContent.trim().slice(0, 30)}"` };
      });
  }, [...OPEN_MENU_SKIP]);
  await page.keyboard.press('Escape');
  assert.ok(items.length >= 15, `Expected at least 15 items in ＋ Open, found ${items.length}`);

  let windowsOpened = 0;
  const problems = [];
  for (const it of items) {
    await openWindowMenu(page);
    const target = page.locator(it.sel).nth(it.nth);
    if (!(await target.count())) { problems.push(`${it.label}: missing from the menu on reopen`); continue; }
    const before = await winCount(page);
    const errBefore = errors.length;
    await target.click();
    await page.waitForTimeout(900);
    const after = await winCount(page);
    if (after > before) {
      windowsOpened++;
      const box = await page.evaluate(() => {
        const wins = document.querySelectorAll('#p-wins > .win[data-win]');
        const w = wins[wins.length - 1];
        const r = w.getBoundingClientRect();
        const body = [...w.children].find(c => !c.matches('.win-bar, .win-rs'));
        const br = body?.getBoundingClientRect();
        return { w: Math.round(r.width), h: Math.round(r.height), bodyH: Math.round(br?.height || 0), bodyKids: body?.childElementCount || 0 };
      });
      if (box.w < 200 || box.h < 150) problems.push(`${it.label}: window too small ${JSON.stringify(box)}`);
      if (box.bodyH < 80 || !box.bodyKids) problems.push(`${it.label}: window opened empty ${JSON.stringify(box)}`);
    }
    if (errors.length > errBefore) problems.push(`${it.label}: ${errors.slice(errBefore).join(' | ')}`);
    await page.keyboard.press('Escape');
    await closeAllWindows(page);
  }
  assert.deepEqual(problems, [], `＋ Open problems:\n  ${problems.join('\n  ')}`);
  assert.ok(windowsOpened >= 12, `Expected at least 12 ＋ Open items to open a window, got ${windowsOpened}`);
  assert.deepEqual(errors, [], `Unexpected browser errors in Flow 5: ${errors.join(' | ')}`);
  await ctx.close();
  console.log(`  PASS Flow 5 (${items.length} items, ${windowsOpened} windows)`);
}

export async function runFlow6Annotate(browser, baseUrl) {
  console.log('Flow 6: Annotate draws, undoes, and never blocks the toolbar or window buttons…');
  const { ctx, page, errors } = await newPage(browser);
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await dismissModals(page);

  // A window to click through to while the pen is on.
  await openWindowMenu(page);
  await page.locator('#win-menu-host [data-action="open-music"][data-kind="metro"]').click();
  await page.waitForTimeout(400);
  assert.equal(await winCount(page), 1, 'Metronome window did not open');

  await page.locator('[data-dock-id="annotate"]').click();
  await page.waitForTimeout(250);
  assert.equal(await page.locator('#ink').evaluate(el => el.classList.contains('on')), true, 'Annotate did not turn on');
  assert.ok(await page.locator('.ink-bar').isVisible(), 'Drawing bar is not visible');

  // Nothing covers the toolbar or the drawing bar while annotating: each button is the top
  // element at its own center. (In the default layout the drawing layer starts below the
  // header, so this doesn't prove the header's z-index on its own.)
  const blocked = await page.evaluate(() => [...document.querySelectorAll('.p-dock [data-dock-id], .ink-bar [data-action]')]
    .filter(b => b.offsetWidth)
    .filter(b => {
      const r = b.getBoundingClientRect();
      return !b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
    })
    .map(b => b.dataset.dockId || b.dataset.action));
  assert.deepEqual(blocked, [], `Toolbar buttons covered while annotating: ${blocked.join(', ')}`);

  // Draw on an empty part of the stage, away from the window.
  const stage = await page.locator('#stage-content').boundingBox();
  const win = await page.locator('#p-wins > .win[data-win]').boundingBox();
  const startX = win.x > stage.x + 260 ? stage.x + 30 : win.x + win.width + 30;
  const startY = stage.y + stage.height - 140;
  assert.equal(await inkPixels(page), 0, 'Canvas should start blank');
  await drawStroke(page, startX, startY);
  const drawn = await inkPixels(page);
  assert.ok(drawn > 100, `Pen stroke did not draw (painted pixels: ${drawn})`);

  // Undo clears the stroke.
  await page.locator('.ink-bar [data-action="ink-undo"]').click();
  await page.waitForTimeout(150);
  assert.equal(await inkPixels(page), 0, 'Undo did not remove the stroke');

  // With the pen still on, a window's close button gets the click, and no ink lands there.
  const closeBtn = page.locator('#p-wins > .win[data-win] [data-action="win-close"]').first();
  const cb = await closeBtn.boundingBox();
  await page.mouse.move(cb.x + cb.width / 2, cb.y + cb.height / 2, { steps: 4 });
  await page.waitForTimeout(100);
  await page.mouse.click(cb.x + cb.width / 2, cb.y + cb.height / 2);
  await page.waitForTimeout(300);
  assert.equal(await winCount(page), 0, 'Window close button did not get the click while annotating');
  assert.equal(await inkPixels(page), 0, 'Clicking a window button drew ink');

  // After leaving the button, the pen comes back.
  await drawStroke(page, startX, startY);
  assert.ok(await inkPixels(page) > 100, 'Pen did not come back after clicking a button');

  // Esc closes Annotate.
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  assert.equal(await page.locator('#ink').evaluate(el => el.classList.contains('on')), false, 'Esc did not close Annotate');

  assert.deepEqual(errors, [], `Unexpected browser errors in Flow 6: ${errors.join(' | ')}`);
  await ctx.close();
  console.log('  PASS Flow 6');
}

export async function runFlow7TeacherHomework(browser, baseUrl) {
  console.log('Flow 7: Teacher Homework in Local Preview: sign in, add a student, every tab…');
  const { ctx, page, errors } = await newPage(browser);
  await page.goto(`${baseUrl}/?demo=1`, { waitUntil: 'domcontentloaded' });
  await dismissModals(page);

  const root = await openTeacherHomework(page);

  // Students live on the Students tab: move one down (the order sticks), then add one to the roster.
  await root.locator('.hwt-subtab[data-subtab="students"]').click();
  const stuNames = () => root.locator('.hwt-stu-tbl tbody tr:not(.hwt-test-row) td:first-child b, .hwt-stu-tbl tbody tr:not(.hwt-test-row) td:first-child div[style*="600"]').allInnerTexts();
  const order0 = await stuNames();
  // Drag the first student below the second by their ⋮⋮ handle (the same events a real drag sends).
  await page.evaluate(() => {
    const rows = [...document.querySelectorAll('#hw-teacher-root tr[data-stu-id]')];
    const dt = new DataTransfer();
    const fire = (el, type, y) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt, clientY: y }));
    const target = rows[1].getBoundingClientRect();
    fire(rows[0].querySelector('.hwt-drag'), 'dragstart', 0);
    fire(rows[1], 'dragover', target.bottom - 2);
    fire(rows[1], 'drop', target.bottom - 2);
    fire(rows[0].querySelector('.hwt-drag'), 'dragend', 0);
  });
  await page.waitForTimeout(500);
  const order1 = await stuNames();
  assert.equal(order1[1], order0[0], 'Moving a student down should swap them with the next one');
  assert.equal(await root.locator('[data-hwt-change="sort-students"]').inputValue(), 'custom', 'A hand-made order should show as "my own order"');
  await root.locator('[data-hwt-change="sort-students"]').selectOption('last');
  await page.waitForTimeout(500);
  const byLast = (await stuNames()).map(n => n.trim().split(/\s+/).pop().toLowerCase());
  assert.deepEqual(byLast, [...byLast].sort(), 'Last name A–Z should put the roster in last-name order');
  const rows = () => root.locator('[data-hwt="stu-delete"]').count();
  const before = await rows();
  assert.ok(before >= 1, 'Sample class should start with students');
  await root.locator('[data-hwt-input="stu-name"]').fill('Avery Testpupil');
  await root.locator('[data-hwt="add-single-student"]').click();
  await page.waitForFunction(n => document.querySelectorAll('#hw-teacher-root [data-hwt="stu-delete"]').length > n, before, { timeout: 5000 });
  assert.match(await root.innerText(), /Avery Testpupil/, 'New student name missing from the roster');

  // Every sub-tab shows something and throws nothing.
  const tabs = await root.locator('.hwt-subtab').evaluateAll(els => els.map(e => e.dataset.subtab));
  assert.ok(tabs.length >= 3, `Expected Homework sub-tabs, got ${tabs.join(', ')}`);
  for (const t of tabs) {
    const errBefore = errors.length;
    await root.locator(`.hwt-subtab[data-subtab="${t}"]`).click();
    await page.waitForTimeout(400);
    assert.equal(await root.locator(`.hwt-subtab.on[data-subtab="${t}"]`).count(), 1, `Homework "${t}" tab did not become active`);
    // Measure only what's below the sub-tab bar (the header above it is always there).
    const info = await root.evaluate(el => {
      const nav = el.querySelector('nav.hwt-subtabs');
      let h = 0, len = 0;
      for (let n = nav?.nextElementSibling; n; n = n.nextElementSibling) {
        h += n.getBoundingClientRect().height;
        len += n.innerText.trim().length;
      }
      return { h: Math.round(h), len };
    });
    assert.ok(info.h > 100 && info.len > 40, `Homework "${t}" tab looks empty: ${JSON.stringify(info)}`);
    assert.deepEqual(errors.slice(errBefore), [], `Errors on Homework "${t}" tab`);
  }

  // Pages that live inside a tab: Assignment list under Assignments, Leaderboard under Activity, and the Class setup page.
  for (const [tab, view] of [['assignments', 'allclasses'], ['activity', 'board']]) {
    await root.locator(`.hwt-subtab[data-subtab="${tab}"]`).click();
    await root.locator(`.hwt-view[data-subtab="${view}"]`).click();
    await page.waitForTimeout(300);
    assert.equal(await root.locator(`.hwt-subtab.on[data-subtab="${tab}"]`).count(), 1, `"${view}" should keep the ${tab} tab lit`);
    assert.equal(await root.locator(`.hwt-view.on[data-subtab="${view}"]`).count(), 1, `"${view}" view did not become active`);
  }
  // All classes: closed rows that open to that class's assignments; a row jumps to it. The grid has a Back button.
  await root.locator('.hwt-subtab[data-subtab="assignments"]').click();
  await root.locator('.hwt-view[data-subtab="allclasses"]').click();
  const heads = root.locator('.hwt-allc-head');
  assert.ok((await heads.count()) >= 1, 'All classes should list the classes');
  assert.equal(await root.locator('.hwt-allc-body').count(), 0, 'Classes should start closed');
  for (let i = 0, n = await heads.count(); i < n; i++) await heads.nth(i).click();
  await root.locator('.hwt-allc-body .hwt-arow').first().waitFor({ timeout: 5000 });
  await root.locator('.hwt-allc-body .hwt-arow').first().click();
  await root.locator('.hwt-adetail').waitFor({ timeout: 5000 });
  await root.locator('[data-hwt="review-asgn"]').first().click();
  await root.locator('[data-hwt="gb-back"]').click();
  await root.locator('.hwt-view.on[data-subtab="assignments"]').waitFor({ timeout: 5000 });
  await root.locator('.hwt-subtab[data-subtab="setup"]').click();
  await root.locator('.hwt-ready').waitFor({ timeout: 5000 });
  assert.equal(await root.locator('.hwt-subtab.on[data-subtab="setup"]').count(), 1, 'Class settings should be a lit tab');

  // The preview roster is saved on this device: still there after a reload.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await dismissModals(page);
  await openTeacherHomework(page);
  await root.locator('.hwt-subtab[data-subtab="students"]').click({ timeout: 5000 });
  await page.waitForTimeout(400);
  assert.match(await root.innerText(), /Avery Testpupil/, 'Added student lost after reload');

  assert.deepEqual(errors, [], `Unexpected browser errors in Flow 7: ${errors.join(' | ')}`);
  await ctx.close();
  console.log('  PASS Flow 7');
}

export async function runFlow8StandalonePages(browser, baseUrl) {
  console.log('Flow 8: Stand-alone pages load with content and no errors…');
  const pages = ['rhythm-rush.html', 'gate-singer.html', 'worksheet-builder.html', 'privacy.html', 'privacy-sdpc.html', 'it-whitelisting.html'];
  const problems = [];
  for (const file of pages) {
    const { ctx, page, errors } = await newPage(browser);
    await page.goto(`${baseUrl}/${file}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(500);
    const info = await page.evaluate(() => ({
      h: document.body.scrollHeight,
      text: document.body.innerText.trim().length,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    }));
    if (info.h < 300 || info.text < 20) problems.push(`${file}: looks empty ${JSON.stringify(info)}`);
    if (info.overflow) problems.push(`${file}: scrolls sideways`);
    if (errors.length) problems.push(`${file}: ${errors.join(' | ')}`);
    await ctx.close();
  }
  assert.deepEqual(problems, [], `Stand-alone page problems:\n  ${problems.join('\n  ')}`);
  console.log('  PASS Flow 8');
}
