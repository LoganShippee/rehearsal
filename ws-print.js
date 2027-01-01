'use strict';
/* Worksheets on paper. WS.print.paper(box, { title, instructions, sheet }) shows the print options (one or two
   versions, answer key, name line) above a preview of the pages, and Print… opens the print window,
   where "Save as PDF" makes a PDF.
   WS.print.copyImage(question) puts one question (words, staff and choices) on the clipboard as a picture,
   for pasting into Google Docs, Slides or Word. It answers with a message to show the teacher.
   WS.print.mark() is the "Made with rehearsalmusic.com" line at the end of Rehearsal's own printouts
   (Resources pages, starter worksheets with o.mark, Band Scales' print window); MARK_H is the room it takes. */
var WS = globalThis.WS || (globalThis.WS = {});

WS.print = (() => {
  const LETTER = i => String.fromCharCode(65 + i);
  // Choices are labelled "(A)", bold: answers are often note letters, so a plain "A." reads as part of the
  // answer ("B. B D# F#"). The parentheses keep the label apart from the answer text.
  const choiceLabel = i => `<b>(${LETTER(i)})</b>`;

  // Version B of a sheet shuffles choices on the teacher's own MCQ blocks, even when mixed with question sets.
  function version(sheet, v) {
    const qs = WS.expand(sheet, 'print-' + v);
    if (v === 'A') return qs;
    const genIds = new Set((sheet.blocks || []).filter(b => b.type === 'gen').map(b => b.id));
    return qs.map(q => {
      if (q.type !== 'choice' || genIds.has(String(q.id).split('.')[0])) return q;
      const order = WS.rng('B:' + q.id).shuffle(q.options.map((_, i) => i));
      return Object.assign({}, q, { options: order.map(i => q.options[i]), answer: order.indexOf(q.answer) });
    });
  }

  // ---------- the teacher's layout: { cols, space, size, fit, order: [question number from 0, or a text box's
  // key 't1'], width: { n: 'wide'|'half' }, brk: [n], fs: { n: size step }, texts: { t1: 'words' }, restart: [n],
  // cont: [n] (keep counting after a Learn it box) }. Only how the paper looks lives here: a lesson's words and
  // pictures belong to the lesson part, so changing them on the paper changes them online too (o.onContent).
  // Question numbers are positions in the sheet, so one layout fits both versions and survives a new set.
  // Anything that no longer fits (a question removed) is dropped, and new questions go at the end.
  // Text boxes (directions, a section heading) are the teacher's own words placed among the questions.
  const isText = k => typeof k === 'string' && /^t\d+$/.test(k);
  const keyOf = s => isText(s) ? s : Number(s);   // a data-k attribute back to an order entry
  function layoutFor(L, n) {
    L = L || {};
    const texts = {}; Object.keys(L.texts || {}).filter(isText).slice(0, 30).forEach(k => { texts[k] = String(L.texts[k]).slice(0, 1000); });
    const ok = k => (Number.isInteger(k) && k >= 0 && k < n) || (isText(k) && texts[k] !== undefined);
    const order = [...new Set((L.order || []).filter(ok))];
    for (let k = 0; k < n; k++) if (!order.includes(k)) order.push(k);
    const width = {}; Object.keys(L.width || {}).forEach(k => { if (ok(keyOf(k))) width[k] = L.width[k]; });
    // 'l3' = the size of the lesson box that opens question 3, set apart from the question's own size.
    const fs = {}; Object.keys(L.fs || {}).forEach(k => { if ((ok(keyOf(k)) || (/^l(?:t)?\d+$/.test(k) && (k.startsWith('lt') || ok(Number(k.slice(1)))))) && STEP[L.fs[k]]) fs[k] = L.fs[k]; });
    return { cols: [1, 2, 3].includes(L.cols) ? L.cols : 2, space: SPACE[L.space] !== undefined ? L.space : 'some',
      size: SIZE[L.size] ? L.size : 'normal', fit: FIT[L.fit] ? L.fit : 'half', order, width, brk: (L.brk || []).filter(ok), fs, texts,
      restart: [...new Set((L.restart || []).filter(k => Number.isInteger(k) && ok(k)))],
      cont: [...new Set((L.cont || []).filter(k => Number.isInteger(k) && ok(k)))],
      ab: !!L.ab, key: L.key !== false, nameLine: L.nameLine !== false, mc: L.mc !== false };
  }
  // Older drafts kept a lesson's reworded text and removed pictures in the print layout (layout.lx), so those
  // showed on paper only. This turns them into changes to the lesson parts themselves: [{ id, text }] and
  // [{ id, drop: [picture #] }]. (A picture number there counted every picture in the box, across its lessons.)
  function oldLessonEdits(sheet, layout) {
    const lx = layout && layout.lx; if (!lx || typeof lx !== 'object') return [];
    const first = WS.expand(sheet, 'print-A'), tail = trailingLessons(sheet), out = [];
    Object.keys(lx).forEach(k => {
      const m = /^l(t?)(\d+)$/.exec(k), e = lx[k] || {};
      const lead = !m ? null : m[1] ? (tail[m[2]] ? [tail[m[2]]] : null) : first[m[2]] && first[m[2]].lead;
      if (!lead || !lead[0]) return;
      if (typeof e.text === 'string' && e.text.trim()) out.push({ id: lead[0].id, text: e.text.slice(0, 1500) });
      let base = 0;
      lead.forEach(l => {
        const n = (l.examples || []).length, drop = (Array.isArray(e.hide) ? e.hide : []).filter(i => Number.isInteger(i) && i >= base && i < base + n).map(i => i - base);
        if (drop.length) out.push({ id: l.id, drop });
        base += n;
      });
    });
    return out;
  }
  // Each question's printed number. Numbering starts again at 1 on any question the teacher marked
  // (a new section such as "Part B"), and the answer key uses the same numbers.
  function numbering(L, qs) {
    const num = {}; let n = 0;
    // A new Learn it box starts a new section, so the numbers start again at 1 unless the teacher chose to keep counting.
    const starts = k => L.restart.includes(k) || (qs[k].lead && !L.cont.includes(k));
    L.order.forEach(k => { if (!isText(k) && qs[k]) num[k] = starts(k) ? (n = 1) : ++n; });
    return num;
  }
  const SPACE = { none: 'Little', some: 'Some', lots: 'Lots' };
  // How wide questions are unless one is set on its own: picked by length, all in a column, or all across.
  // A new sheet puts all in columns (two of them), which fits the most on a page; a saved choice is kept.
  const FIT = { auto: 'Automatic', half: 'All in columns', wide: 'All full width' };
  // Text size for the whole sheet, and one question's size next to it (as a step, so it follows the sheet's size).
  const SIZE = { small: ['Small', '10pt'], normal: ['Normal', '12pt'], large: ['Large', '14pt'], huge: ['Extra large', '17pt'] };
  const STEP = { '-2': '75%', '-1': '87%', 1: '115%', 2: '135%', 3: '160%' };
  // Short questions (a few notes, short answers) sit side by side unless the teacher says otherwise. What counts
  // as short follows how much fits across one column at the sheet's text size: the limits below are for two
  // columns at 12pt, and every other size and column count scales them (3 columns at Extra large is about half).
  const across = L => (720 - 24 * (L.cols - 1)) / L.cols / (parseFloat(SIZE[L.size][1]) * 4 / 3) / 21.75;
  const autoWide = (q, L) => {
    const c = across(L);
    return (q.notation && (q.notation.notes || []).length > Math.max(1, Math.round(3 * c))) || String(q.prompt).length > 60 * c || (q.options || []).join('').length > 24 * c;
  };
  const isWide = (q, k, L) => L.cols === 1 || (L.width[k] ? L.width[k] === 'wide' : L.fit === 'auto' ? autoWide(q, L) : L.fit === 'wide');

  // The buttons a question or text box shows when pointed at: the quick ones in a row, the rest in a ⋯ menu
  // so the row stays short. at = its place among everything on the sheet.
  function toolsHTML(k, at, count, L, wide, lead) {
    const step = Number(L.fs[k] || 0), b = (l, label, on = true, aria = '') => `<button type="button" data-l="${l}" ${on ? '' : 'disabled'}${aria ? ` aria-label="${aria}" title="${aria}"` : ''}>${label}</button>`;
    const more = (L.cols > 1 ? b('width', wide ? 'Make half width' : 'Make full width') : '') +
      (at ? b('brk', L.brk.includes(k) ? 'No new page here' : 'Start a new page here') : '') +
      (at && !isText(k) ? b('restart', (lead ? !L.cont.includes(k) : L.restart.includes(k)) ? 'Keep counting from before' : 'Restart numbers at 1 here') : '') +
      (isText(k) ? b('del-text', 'Remove this text') : b('add-text', 'Add text above'));
    // Edit opens the question's part in the editor: its words belong to the worksheet, not to this paper.
    return '<span class="wsp-tools">' + (isText(k) ? '' : b('edit-q', 'Edit', true, 'Change this question (on paper and online)')) + b('up', '↑', at > 0, 'Move earlier') + b('down', '↓', at < count - 1, 'Move later') +
      b('smaller', 'A−', !!STEP[step - 1] || step === 1, 'Smaller text') + b('bigger', 'A+', !!STEP[step + 1] || step === -1, 'Bigger text') +
      b('more', '⋯', true, 'More choices') + `<span class="wsp-more" hidden>${more}</span></span>`;
  }
  const sizeStyle = (L, k) => L.fs[k] ? ` style="font-size: ${STEP[L.fs[k]]}"` : '';
  // Lessons that sit after the last question (or on a lesson-only handout) still print cleanly on paper.
  const trailingLessons = sheet => (WS.trailingLessons ? WS.trailingLessons(sheet) : []);
  const lessonToolsHTML = (lk, L) => {
    const lstep = Number(L.fs[lk] || 0);
    return `<span class="wsp-tools">${[['smaller', 'A−', 'Smaller lesson text', !!STEP[lstep - 1] || lstep === 1], ['bigger', 'A+', 'Bigger lesson text', !!STEP[lstep + 1] || lstep === -1], ['edit', 'Edit text', 'Change the words in this lesson (on paper and online)', true]]
      .map(([l, t, a, on]) => `<button type="button" data-ll="${l}" ${on ? '' : 'disabled'} aria-label="${a}" title="${a}">${t}</button>`).join('')}</span>`;
  };
  const lessonBoxHTML = (lead, key, lk, L, edit) => `<li class="wsp-lesson" data-lk-box="${lk}"${sizeStyle(L, lk)}>${edit ? lessonToolsHTML(lk, L) : ''}${WS.lessonHTML(lead, key, 'ws-lesson', true)}</li>`;
  // In the editing view each lesson in a box learns which lesson part it is (and its words, for Edit text), and
  // each of its pictures gets an X. Both change the lesson part itself (o.onContent), so online matches paper.
  function lessonTools(area, sets, tail) {
    area.querySelectorAll('.wsp-lesson').forEach(li => {
      const lk = li.dataset.lkBox, lead = lk.startsWith('lt') ? [tail[Number(lk.slice(2))]] : (sets[0][Number(lk.slice(1))] || {}).lead || [];
      li.querySelectorAll(':scope > .ws-lesson').forEach((box, i) => {
        const l = lead[i]; if (!l || !l.id) return;
        box.dataset.bid = l.id; box.dataset.raw = l.text || '';
        box.querySelectorAll('.ws-lesson-exs > figure').forEach((fig, xi) => fig.insertAdjacentHTML('afterbegin',
          `<button type="button" class="wsp-xdel" data-bid="${WS.esc(l.id)}" data-xi="${xi}" aria-label="Remove this picture (on paper and online)" title="Remove this picture (on paper and online)">✕</button>`));
      });
    });
  }
  // num = the question's printed number (text boxes don't take one).
  function questionHTML(q, num, k, v, L, edit, at, count) {
    let ans;
    // Long choices (a run of note names, a full phrase) get a line each, so none wraps into the one beside it.
    const longest = q.type === 'choice' ? Math.max(...q.options.map(t => String(WS.show(t)).length)) : 0;
    if (q.type === 'choice' && L.mc) ans = `<div class="wsp-choices${longest > 14 ? ' stack' : ''}">` + q.options.map((t, i) => `<span>${choiceLabel(i)}&nbsp;${WS.esc(WS.show(t))}</span>`).join('') + '</div>';
    else ans = '<div class="wsp-line">Answer: <span></span></div>';
    const wide = isWide(q, k, L);
    // A lesson prints full width above the question it opens (it moves with that question).
    // (Not a .wsp-q: the layout tools and drag-and-drop only handle questions and text boxes.)
    // Its text size is its own (A− / A+ when pointed at), apart from the question's and the sheet's.
    const lesson = q.lead ? lessonBoxHTML(q.lead, v + '-' + k, 'l' + k, L, edit) : '';
    return lesson + `<li class="wsp-q${wide ? ' wide' : ''}" data-k="${k}" data-qid="${WS.esc(q.id)}"${sizeStyle(L, k)}${edit ? ' draggable="true"' : ''}>${edit ? toolsHTML(k, at, count, L, wide, !!q.lead) : ''}<div class="wsp-prompt"><b>${num}.</b> ${WS.esc(WS.show(q.prompt))}</div>${q.symbols ? WS.symsHTML(q.symbols, 'ws-syms wsp-syms') : ''}${q.notation ? `<div class="wsp-staff" data-v="${v}" data-k="${k}"></div>` : ''}${ans}</li>`;
  }
  // A text box runs the full width unless the teacher puts it in a column (or puts everything in columns).
  // On the preview it's typed into right on the page.
  function textHTML(k, L, edit, at, count) {
    const wide = L.cols === 1 || (L.width[k] ? L.width[k] === 'wide' : L.fit !== 'half');
    return `<li class="wsp-q wsp-text${wide ? ' wide' : ''}" data-k="${k}"${sizeStyle(L, k)}${edit ? ' draggable="true"' : ''}>${edit ? toolsHTML(k, at, count, L, wide) : ''}<div class="wsp-tb"${edit ? ` contenteditable="plaintext-only" data-tb="${k}" data-ph="Type here: directions, a heading, a word bank…"` : ''}>${WS.esc(L.texts[k])}</div></li>`;
  }

  // One version's pages: the questions in the teacher's order, starting a new page wherever they asked.
  function sheetHTML(o, qs, label, v, L) {
    // An empty text box isn't printed, but a "new page" mark it carries still starts the page at what follows.
    const items = [], brk = new Set();
    let carry = false;
    L.order.forEach(k => {
      const shown = isText(k) ? o.edit || L.texts[k].trim() : qs[k];
      if (!shown) { carry = carry || L.brk.includes(k); return; }
      if (carry || L.brk.includes(k)) brk.add(k);
      carry = false; items.push(k);
    });
    const pages = [[]];
    const num = numbering(L, qs);
    items.forEach((k, at) => { if (at && brk.has(k)) pages.push([]); pages[pages.length - 1].push([k, at, isText(k) ? 0 : num[k]]); });
    const tail = trailingLessons(o.sheet);
    const tailHTML = tail.map((tl, ti) => lessonBoxHTML([tl], v + '-t' + ti, 'lt' + ti, L, o.edit)).join('');
    const one = ([k, at, n]) => isText(k) ? textHTML(k, L, o.edit, at, items.length) : questionHTML(qs[k], n, k, v, L, o.edit, at, items.length);
    const list = (pageItems, isLast) => `<ol class="wsp-qs wsp-space-${L.space}${o.grid ? ' wsp-grid' : ''}" style="grid-template-columns: repeat(${L.cols}, minmax(0, 1fr)); font-size: ${SIZE[L.size][1]}">${pageItems.map(one).join('')}${isLast ? tailHTML : ''}</ol>`;
    const head = `<h1>${WS.esc(o.title)}${label ? ` <small>Version ${label}</small>` : ''}</h1>
        ${o.nameLine ? '<div class="wsp-name">Name <span></span> Date <span></span></div>' : ''}
        ${o.instructions ? `<p class="wsp-instr">${WS.esc(o.instructions)}</p>` : ''}`;
    // Rehearsal's own sheets (o.mark) carry the logo top right; the website's copies (o.site) also say where to change them.
    const header = o.mark ? `<header class="wsp-head wsp-head-brand"><div>${head}</div>${brand(o.site)}</header>` : `<header class="wsp-head">${head}</header>`;
    return pages.map((pageItems, p) => `<section class="wsp-page">${p ? '' : header}${list(pageItems, p === pages.length - 1)}</section>`).join('');
  }
  // The key is numbered like the sheet; where numbering starts again, a gap marks the new section.
  // Two columns, filled top to bottom (a grid with half the answers to a column: the Mac app's print window
  // prints CSS columns as one long column, which ran onto a second page).
  function keyHTML(o, qs, label, L) {
    const num = numbering(L, qs);
    const ks = L.order.filter(k => !isText(k) && qs[k]);
    return `<section class="wsp-page wsp-key"><h1>${WS.esc(o.title)}: answer key${label ? ` <small>Version ${label}</small>` : ''}</h1>
    <ol style="grid-template-rows: repeat(${Math.max(1, Math.ceil(ks.length / 2))}, auto)">${ks.map((k, i) => `<li value="${num[k]}"${i && num[k] === 1 ? ' class="wsp-restart"' : ''}>${L.mc && qs[k].type === 'choice' ? `${choiceLabel(qs[k].answer)} ${WS.esc(WS.show(qs[k].options[qs[k].answer]))}` : WS.esc(WS.show(qs[k].type === 'choice' ? qs[k].options[qs[k].answer] : qs[k].answer))}</li>`).join('')}</ol></section>`;
  }

  // The printed pages, built into `area` (the print area, or the paper preview).
  function build(area, o) {
    const versions = o.ab && o.sheet.blocks.some(b => b.type !== 'lesson') ? ['A', 'B'] : ['A'], sets = versions.map(v => version(o.sheet, v));
    const L = layoutFor(o.layout, sets[0].length);
    lay(area, o, versions, sets, L);
    // Rehearsal's own sheets (o.mark) are two pages of lesson and questions, then the key: a question that runs
    // onto a third page is left out, from every version so their keys still match. (Checked again after: once the
    // second page is the last, it keeps room for the mark, which can push one more row over.)
    for (let i = 0, over; o.mark && i < 3 && (over = pastPage(area, MARK_PAGES)).length; i++) {
      sets.forEach(qs => over.forEach(k => { qs[k] = null; }));
      lay(area, o, versions, sets, L);
    }
    // Once, at the foot of the last page of questions (the answer key, a page for the teacher, goes without it).
    const last = o.mark && [...area.querySelectorAll('.wsp-page:not(.wsp-key)')].pop();
    if (last) { last.insertAdjacentHTML('beforeend', mark()); toFoot(last.lastElementChild); }
  }
  // Moves the mark down to the foot of the page, just inside the half-inch margin: the Mac app's print window
  // fits 900px (see PAGE_H), and FOOT keeps a few pixels spare so the mark can never spill onto a page of its own.
  const FOOT = 892;
  function toFoot(m) {
    const page = m.parentElement, top = page.getBoundingClientRect().top + parseFloat(getComputedStyle(page).paddingTop || 0);
    const left = FOOT - (m.getBoundingClientRect().bottom - top);
    if (left > 0) m.style.marginTop = parseFloat(getComputedStyle(m).marginTop) + left + 'px';
  }
  // The questions on a version's pages after the first `max` (each version's sheet starts with its header).
  function pastPage(area, max) {
    const ks = new Set(); let p = 0;
    area.querySelectorAll('.wsp-page:not(.wsp-key)').forEach(page => {
      p = page.querySelector('.wsp-head') ? 0 : p + 1;
      if (p >= max) page.querySelectorAll('.wsp-q:not(.wsp-text)').forEach(li => ks.add(keyOf(li.dataset.k)));
    });
    return [...ks];
  }
  // Draws the sheets and the key, then splits them into pages.
  function lay(area, o, versions, sets, L) {
    const tail = trailingLessons(o.sheet);
    area.innerHTML = sets.map((qs, v) => sheetHTML(o, qs, o.ab && sets[0].length ? versions[v] : '', v, L)).join('') +
      (o.key && sets[0].length ? sets.map((qs, v) => keyHTML(o, qs, o.ab ? versions[v] : '', L)).join('') : '');
    // Staves are drawn after the page is in place, as wide as their column. Then each is trimmed to what's
    // drawn, so every staff prints at the same size.
    area.querySelectorAll('.wsp-staff').forEach(el => {
      WS.draw(el, sets[el.dataset.v][el.dataset.k].notation, { width: el.closest('.wide') ? 620 : L.cols === 2 ? 400 : 300 });
      trim(el.querySelector('svg'));
    });
    WS.drawLessons(area, key => {
      const [v, k] = key.split('-');
      if (k && k.startsWith('t')) { const tl = tail[Number(k.slice(1))]; return tl ? [tl] : null; }
      return sets[v] && sets[v][k] && sets[v][k].lead;
    }, 620);
    if (o.edit && o.onContent) lessonTools(area, sets, tail);
    else area.querySelectorAll('[data-l="edit-q"], [data-ll="edit"]').forEach(b => b.remove());   // nowhere to make the change
    // A lesson's staves print the same size as the questions', and a diagram's labels the same size as the lesson's words.
    area.querySelectorAll('.wsp-lesson svg').forEach(s => trim(s, s.closest('.ws-diagram') ? diagramScale(s) : STAFF_SCALE));
    markRoom = o.mark ? MARK_H : 0;
    fitLessons(area);
    if (o.grid) levelStaves(area);
    paginate(area);
    if (o.grid) spread(area);
  }
  // A grid page that ends short of the bottom (less than a row left) spreads its rows evenly down the page,
  // up to SPREAD_MAX more between rows, so pages end level and students get a little more room.
  const SPREAD_MAX = 28;
  function spread(area) {
    area.querySelectorAll('.wsp-page:not(.wsp-key)').forEach(page => {
      const ol = page.querySelector('.wsp-grid'), lis = ol ? [...ol.children] : [];
      const rows = new Set(lis.map(li => Math.round(li.getBoundingClientRect().top))).size;
      if (rows < 2) return;
      const top = page.getBoundingClientRect().top + parseFloat(getComputedStyle(page).paddingTop || 0);
      const next = page.nextElementSibling, ends = !next || next.matches('.wsp-key') || !!next.querySelector('.wsp-head');
      const left = PAGE_H - (ends ? markRoom : 0) - (Math.max(...lis.map(li => li.getBoundingClientRect().bottom)) - top);
      if (left > 0) ol.style.rowGap = parseFloat(getComputedStyle(ol).rowGap) + Math.min(SPREAD_MAX, left / (rows - 1)) + 'px';
    });
  }
  // Starters set out in a grid (o.grid): the staves side by side in a row get the same height (from the row's
  // highest note to its lowest), so their staff lines sit level. Only the row, not the whole part: a high and a
  // low ledger note elsewhere on the sheet would make every staff tall and cost a row a page.
  // (Each row is as tall as its tallest question, with the answers at its foot: ws-print.css.)
  function levelStaves(area) {
    const lis = [...area.querySelectorAll('.wsp-grid > .wsp-q:not(.wsp-text)')];
    const group = lis.map(li => li.dataset.qid.split('.')[0] + '|' + Math.round(li.getBoundingClientRect().top));
    const svgs = lis.map(li => li.querySelector('.wsp-staff svg[viewBox]')), span = {};   // trimmed ones only
    svgs.forEach((s, i) => {
      if (!s) return;
      const v = s.viewBox.baseVal, e = span[group[i]] ||= [Infinity, -Infinity];
      e[0] = Math.min(e[0], v.y); e[1] = Math.max(e[1], v.y + v.height);
    });
    svgs.forEach((s, i) => {
      if (!s) return;
      const v = s.viewBox.baseVal, [top, bottom] = span[group[i]];
      s.setAttribute('viewBox', `${v.x} ${top} ${v.width} ${bottom - top}`);
    });
  }
  // The pages are split here rather than by the print window, so the preview shows exactly what prints:
  // whatever runs past the bottom of a sheet moves onto a new one right after it.
  // How tall each page is filled. The Mac app's print window fits 900 CSS pixels on a letter page with half-inch
  // margins (not the 960 that 10 inches would be; see the page size note in ws-print.css), so pages stop at 880.
  const PAGE_H = 880;
  // The mark (o.mark) goes once, under the last question; the last page is filled that much less so it fits.
  const MARK_H = 34, MARK_PAGES = 2;
  const mark = () => '<div class="wsp-mark"><img src="icon-192.png" alt="">Made with <b>rehearsalmusic.com</b></div>';
  // The website's PDFs (site) say what the app adds: change the questions, or give students the sheet to do online.
  const brand = site => `<div class="wsp-brand${site ? '' : ' wsp-brand-app'}"><img src="icon-192.png" alt="">${site
    ? 'Edit and assign online<span>at <b>rehearsalmusic.com</b></span>' : '<b>Rehearsal</b>'}</div>`;
  let markRoom = 0;
  // Each lesson fits on one page: if one is a little taller, its diagrams shrink together just enough (never
  // below MIN_FIT of their size). Only a much longer lesson (a teacher's own) still goes on to the next page.
  const MIN_FIT = 0.7;
  function fitLessons(area) {
    const page = area.querySelector('.wsp-page'); if (!page) return;
    const top = page.getBoundingClientRect().top + parseFloat(getComputedStyle(page).paddingTop || 0);
    area.querySelectorAll('.wsp-lesson > .ws-lesson').forEach((les, i) => {
      // The first lesson starts under the sheet's title; a later one may start a page, under "Learn it (continued)".
      const r = les.getBoundingClientRect(), room = PAGE_H - (i ? 40 : r.top - top) - 16;   // 16: the box's border and padding below
      const pics = [...les.querySelectorAll('.ws-diagram svg')], ph = pics.reduce((t, s) => t + s.getBoundingClientRect().height, 0);
      const over = r.height - room;
      if (over <= 0 || !ph) return;
      const f = Math.max(MIN_FIT, (ph - over) / ph);
      pics.forEach(s => { s.style.width = parseFloat(s.style.width) * f + 'em'; });
    });
  }
  function paginate(area) {
    area.querySelectorAll('.wsp-page:not(.wsp-key)').forEach(page => { let p = page; while (p) p = overflow(p); });
  }
  // A lesson only moves to the next page whole if that leaves less than this much of the page empty;
  // otherwise it is split, and the rest goes on at the top of the next page.
  const SPLIT_ROOM = 220;
  function overflow(page) {
    const ol = page.querySelector('.wsp-qs'), lis = ol ? [...ol.children] : [];
    const top = page.getBoundingClientRect().top + parseFloat(getComputedStyle(page).paddingTop || 0);
    const past = h => lis.findIndex(li => li.getBoundingClientRect().bottom - top > h);
    // The rest of the sheet fits on this page: it's the last, so it also leaves room for the mark.
    let pageH = PAGE_H, cut = past(pageH);
    if (cut < 0 && markRoom) cut = past(pageH -= markRoom);
    if (cut < 0) return null;   // fits
    const room = li => pageH - (li.getBoundingClientRect().top - top), isLesson = li => li.classList.contains('wsp-lesson');
    let more = null;   // the part of a split lesson that goes on the next page
    // Only a lesson too long for the page is split. One that fits stays whole, even if its first question then
    // starts the next page: moving its last picture over would leave its words alone above a blank half page.
    if (isLesson(lis[cut]) && (cut === 0 || room(lis[cut]) >= SPLIT_ROOM)) more = splitLesson(lis[cut], room(lis[cut]), cut === 0);
    if (more) { lis[cut].after(more); lis.splice(cut + 1, 0, more); cut++; }
    else {
      if (cut < 1) return null;   // one question taller than a sheet, which can't be helped
      const hitLesson = isLesson(lis[cut]);
      while (cut > 1 && isLesson(lis[cut - 1]) && !hitLesson) cut--;   // lessons before a question move to the next page with it
    }
    const next = document.createElement('section'), rest = ol.cloneNode(false);
    next.className = 'wsp-page'; next.appendChild(rest);
    lis.slice(cut).forEach(li => rest.appendChild(li));
    page.after(next);
    return next;
  }
  // Splits a lesson box between its lessons or its pictures (never inside its words), keeping what fits in
  // `room` and returning a new box with the rest, or null if there's nowhere good to split. force: split even
  // if the first part doesn't fit (a lesson at the top of a page, taller than the page).
  let splits = 0;
  function splitLesson(li, room, force) {
    const top = li.getBoundingClientRect().top, cuts = [];
    li.querySelectorAll(':scope > .ws-lesson').forEach((les, i) => {
      if (i) cuts.push({ les });
      // A lesson's first picture can start the next page only if its words stay behind (so no box is left empty).
      les.querySelectorAll('.ws-lesson-exs > figure').forEach((fig, j) => { if (j || les.querySelector(':scope > p, :scope > ul')) cuts.push({ les, fig }); });
    });
    // Where each split point ends: a whole later lesson counts only its words, so if they fit but its pictures
    // don't, the split falls between its pictures instead of moving all of it.
    const y = c => {
      if (c.fig) return c.fig.getBoundingClientRect();
      const words = [...c.les.querySelectorAll(':scope > :not(.ws-lesson-exs)')].map(x => x.getBoundingClientRect().bottom);
      return { top: c.les.getBoundingClientRect().top, bottom: Math.max(...words) };
    };
    const at = cuts.findIndex(c => y(c).bottom - top > room);
    if (at < 0 || (!force && y(cuts[at]).top - top > room)) return null;
    const { les: from, fig } = cuts[at];
    const more = li.cloneNode(false);
    more.removeAttribute('data-lk-box'); more.classList.remove('picked');
    more.dataset.lkPart = li.dataset.lkBox || li.dataset.lkPart;
    // Every continuation can edit the whole box. The split number keeps version A's parts apart
    // from version B's, which have the same lesson key.
    if (!li.dataset.splitOf) li.dataset.splitOf = String(++splits);
    more.dataset.splitOf = li.dataset.splitOf;
    const tools = li.querySelector(':scope > .wsp-tools');
    if (tools) more.appendChild(tools.cloneNode(true));
    let moving = false;
    li.querySelectorAll(':scope > .ws-lesson').forEach(les => {
      if (les === from && !fig) moving = true;
      if (moving) { more.appendChild(les); return; }
      if (les !== from) return;
      // This lesson splits at a picture: that picture and the ones after it go on in a "continued" box.
      const figs = [...les.querySelectorAll('.ws-lesson-exs > figure')], exs = les.querySelector('.ws-lesson-exs').cloneNode(false), cont = les.cloneNode(false);
      delete cont.dataset.bid; delete cont.dataset.raw;
      cont.innerHTML = '<div class="ws-lesson-tag">Learn it (continued)</div>';
      figs.slice(figs.indexOf(fig)).forEach(f => exs.appendChild(f));
      cont.appendChild(exs); more.appendChild(cont);
      moving = true;
    });
    return more;
  }
  // VexFlow leaves room above and below the staff for ledger lines; on paper that's just a gap.
  const STAFF_SCALE = 0.75;
  // scale: a number, or a function of the picture's trimmed width.
  function trim(svg, scale = STAFF_SCALE) {
    let b;
    try { b = svg && svg.getBBox(); } catch (e) { return; }   // not on screen: leave it as drawn
    if (!b || !b.width) return;
    const pad = 4, w = b.width + 2 * pad, h = b.height + 2 * pad;
    svg.setAttribute('viewBox', `${b.x - pad} ${b.y - pad} ${w} ${h}`);
    svg.removeAttribute('width'); svg.removeAttribute('height');
    // In em (12pt text is 16px), so a staff grows and shrinks with its question's text size.
    svg.style.width = (w * (typeof scale === 'function' ? scale(w) : scale) / 16) + 'em'; svg.style.height = 'auto';
  }
  // A diagram is sized so its most-used label size prints at 1em (the lesson's own text size), unless that
  // would be wider than the lesson box; then it fills the box's width.
  function diagramScale(svg) {
    const n = {};
    svg.querySelectorAll('text').forEach(t => { const s = t.getAttribute('font-size'); if (s) n[s] = (n[s] || 0) + 1; });
    const label = Number(Object.keys(n).sort((a, b) => n[b] - n[a])[0]) || 16;
    const box = svg.closest('.ws-lesson-exs'), em = parseFloat(getComputedStyle(svg.parentElement).fontSize) || 16;
    const room = box ? box.clientWidth / em * 16 : 640;   // the box's width, in the same 16-per-em units as w
    return w => Math.min(16 / label, room / w);
  }

  function printNow(o) { printWith(area => build(area, o)); }
  // Prints whatever fill(area) puts in the print area, on the same letter pages with half-inch margins.
  // Band Scales' stand strip prints through this too.
  function printWith(fill) {
    if (document.body.classList.contains('ws-printing')) return;   // already printing: a second click would clear the first job
    let area = document.getElementById('ws-print');
    if (!area) { area = document.createElement('div'); area.id = 'ws-print'; area.className = 'wsp-doc'; document.body.appendChild(area); }
    fill(area);
    // The main app's print area may still hold an earlier printout (notes, code slips), and its print rule
    // shows it no matter what, so empty it so it can't end up in front of the worksheet.
    const old = document.getElementById('print-area'); if (old) old.innerHTML = '';
    // Half-inch margins to match the pages split above. Only while printing, so the app's other printouts keep theirs.
    const margins = document.createElement('style'); margins.textContent = '@page { size: letter; margin: 0.5in; }';
    document.head.appendChild(margins);
    document.body.classList.add('ws-printing');
    // Put the page back after printing. The Mac and Windows apps' print windows may not send "afterprint",
    // so the teacher's next click on the page does it too (the print window blocks clicks while it's open).
    const done = () => {
      document.body.classList.remove('ws-printing'); area.innerHTML = ''; margins.remove();
      window.removeEventListener('afterprint', done); document.removeEventListener('pointerdown', done, true);
    };
    window.addEventListener('afterprint', done);
    setTimeout(() => document.addEventListener('pointerdown', done, true), 500);
    if (!(typeof native === 'function' && native('print'))) window.print();
  }

  // Whether a mouse button or finger is down (see the text boxes' focusout below).
  let pressed = false;
  if (typeof document !== 'undefined') {
    document.addEventListener('pointerdown', () => { pressed = true; }, true);
    document.addEventListener('pointerup', () => { pressed = false; }, true);
    document.addEventListener('pointercancel', () => { pressed = false; }, true);   // a drag ends the press this way
  }

  // The "Paper" side of the Preview window: print options on top, then the pages as they'll print. The teacher
  // can drag questions (or use each one's buttons) to rearrange them; o.onLayout(layout) keeps the result.
  // Changing anything redraws the pages; Print… prints what's shown.
  function paper(box, o) {
    const first = WS.expand(o.sheet, 'print-A'), hasGen = o.sheet.blocks.some(b => b.type === 'gen'), n = first.length;
    const leadKeys = new Set(first.map((q, i) => q.lead ? i : -1).filter(i => i >= 0));   // the questions a Learn it box opens
    let L = layoutFor(o.layout, n);
    box.innerHTML = `<div class="wsp-opts">
      <label class="wb-f"${n === 0 ? ' hidden' : ''}>Versions <select data-p="ab"><option value="" ${!L.ab ? 'selected' : ''}>One version</option><option value="1" ${L.ab ? 'selected' : ''}>A and B (${hasGen ? 'different questions' : 'choices in a different order'})</option></select></label>
      <label class="wb-f">Columns <select data-p="cols">${[1, 2, 3].map(c => `<option ${c === L.cols ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
      <label class="wb-f">Question width <select data-p="fit">${Object.keys(FIT).map(s => `<option value="${s}" ${s === L.fit ? 'selected' : ''}>${FIT[s]}</option>`).join('')}</select></label>
      <label class="wb-f">Space to work <select data-p="space">${Object.keys(SPACE).map(s => `<option value="${s}" ${s === L.space ? 'selected' : ''}>${SPACE[s]}</option>`).join('')}</select></label>
      <label class="wb-f">Text size <select data-p="size">${Object.keys(SIZE).map(s => `<option value="${s}" ${s === L.size ? 'selected' : ''}>${SIZE[s][0]}</option>`).join('')}</select></label>
      <label class="wb-f"${n === 0 ? ' hidden' : ''}><input type="checkbox" data-p="key" ${L.key ? 'checked' : ''}> Answer key page</label>
      <label class="wb-f"><input type="checkbox" data-p="name" ${L.nameLine ? 'checked' : ''}> Name and date lines</label>
      <label class="wb-f"><input type="checkbox" data-p="mc" ${L.mc ? 'checked' : ''}> Show multiple-choice options</label>
      <button type="button" class="ws-btn" data-p="add-text">+ Add text</button>
      <button type="button" class="ws-btn primary" data-p="print">Print…</button></div>
      <p class="wb-hint">Drag a question to move it, or point at it for more choices. <button type="button" class="wb-link" data-p="reset">Undo all layout changes</button> · To make a PDF, choose “Save as PDF” in the print window.</p>
      <div class="wsp-paper wsp-doc"></div>`;
    const pick = k => box.querySelector(`[data-p="${k}"]`), paperEl = box.querySelector('.wsp-paper');
    // Shift-click picks questions, text boxes and lesson boxes; a size button on any picked one resizes them all.
    const picked = new Set();
    const resize = (k, dir) => (picked.has(String(k)) ? [...picked] : [k]).forEach(x => {
      const s = Number(L.fs[x] || 0) + dir; if (s && !STEP[s]) return;
      if (s) L.fs[x] = s; else delete L.fs[x];
    });
    const now = edit => Object.assign({}, o, { ab: !!pick('ab').value, key: pick('key').checked, nameLine: pick('name').checked, layout: L, edit });
    let typed = false;   // a text box changed since the pages were last split
    let flash = null;    // the item that was just moved: it lights up once on the redrawn pages so it can be found
    const show = () => {
      typed = false; const y = box.closest('.wb-overlay')?.scrollTop; build(paperEl, now(true)); if (y !== undefined) box.closest('.wb-overlay').scrollTop = y;
      picked.forEach(key => paperEl.querySelector(`[data-k="${key}"], [data-lk-box="${key}"]`)?.classList.add('picked'));
      if (flash !== null) { const li = paperEl.querySelector(`.wsp-q[data-k="${flash}"]`); flash = null; li?.classList.add('moved'); li?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
    };
    const keep = () => { if (o.onLayout) o.onLayout(L); show(); };
    // A question that started a page hands that "new page" mark to the one after it, so the page stays put.
    const lift = k => {
      const i = L.order.indexOf(k), next = L.order[i + 1];
      if (L.brk.includes(k)) L.brk = L.brk.filter(x => x !== k).concat(next !== undefined && !L.brk.includes(next) ? [next] : []);
      L.order.splice(i, 1);
    };
    const move = (k, to) => { lift(k); L.order.splice(Math.max(0, Math.min(L.order.length, to)), 0, k); flash = k; keep(); };
    // Dropped just before or just after another item.
    const moveBy = (k, other, after) => { if (k === other) return; lift(k); L.order.splice(L.order.indexOf(other) + (after ? 1 : 0), 0, k); flash = k; keep(); };
    // Dropped on a page's empty space: goes after that page's last question.
    const toPageEnd = (k, page) => {
      const qsOn = page.querySelectorAll('.wsp-q'), lastK = qsOn.length ? keyOf(qsOn[qsOn.length - 1].dataset.k) : null;
      if (lastK === null || lastK === k) return;
      lift(k); L.order.splice(L.order.indexOf(lastK) + 1, 0, k); flash = k; keep();
    };
    // A new text box goes at `at` in the order (the end if not given) and is ready to type into.
    // Above a question that starts a page, the box takes over the "new page" mark so both stay on that page.
    const addText = at => {
      if (Object.keys(L.texts).length >= 30) return;   // the most a layout keeps (layoutFor)
      const k = 't' + (Math.max(0, ...Object.keys(L.texts).map(t => Number(t.slice(1)))) + 1);
      L.texts[k] = '';
      if (at === undefined) L.order.push(k);
      else { const below = L.order[at]; L.order.splice(at, 0, k); if (L.brk.includes(below)) L.brk = L.brk.filter(x => x !== below).concat(k); }
      keep();
      paperEl.querySelector(`[data-tb="${k}"]`)?.focus();
    };
    box.onchange = e => {
      const p = e.target.dataset.p;
      if (p === 'cols') { L.cols = Number(e.target.value); keep(); }
      else if (p === 'space' || p === 'size') { L[p] = e.target.value; keep(); }
      else if (p === 'fit') { L.fit = e.target.value; L.width = {}; keep(); }   // one choice for every question
      else if (p === 'ab') { L.ab = !!e.target.value; keep(); }
      else if (p === 'key') { L.key = e.target.checked; keep(); }
      else if (p === 'name') { L.nameLine = e.target.checked; keep(); }
      else if (p === 'mc') { L.mc = e.target.checked; keep(); }   // off: choice questions print an answer line instead
      else if (p) show();
    };
    // Edit text opens the lesson text fields together, with a single save for the box.
    // A box split across pages is edited as one, in page order.
    const editLessons = li => {
      const parts = li.dataset.splitOf ? [...paperEl.querySelectorAll(`.wsp-lesson[data-split-of="${li.dataset.splitOf}"]`)] : [li];
      const tas = () => parts.flatMap(p => [...p.querySelectorAll('.wsp-lt')]);
      if (tas().length) { tas()[0].focus(); return; }
      parts.forEach(p => p.querySelectorAll(':scope > .ws-lesson[data-bid]').forEach(les => {
        les.querySelectorAll(':scope > p, :scope > ul').forEach(x => x.remove());
        (les.querySelector(':scope > h3') || les.querySelector('.ws-lesson-tag')).insertAdjacentHTML('afterend', `<textarea class="wsp-lt" rows="6" maxlength="1500" aria-label="Lesson text">${WS.esc(les.dataset.raw || '')}</textarea>`);
      }));
      const fields = tas(), last = fields[fields.length - 1];
      if (!last) return;
      last.insertAdjacentHTML('afterend', '<div><button type="button" class="ws-btn" data-lt-save>Save lesson text</button> <button type="button" class="ws-btn" data-lt-cancel>Cancel</button></div>');
      last.nextElementSibling.querySelector('[data-lt-save]').onclick = () => {
        const changes = fields.map(ta => ({ id: ta.closest('.ws-lesson').dataset.bid, text: ta.value.trim(), was: ta.closest('.ws-lesson').dataset.raw || '' }))
          .filter(c => c.text !== c.was.trim()).map(({ id, text }) => ({ id, text }));
        if (changes.length) o.onContent(changes); else show();
      };
      last.nextElementSibling.querySelector('[data-lt-cancel]').onclick = show;
      fields[0].focus();
    };
    box.onclick = e => {
      if (e.shiftKey) {   // pick or un-pick (the page keeps its place; only the outline changes)
        const t = e.target.closest('.wsp-q, .wsp-lesson');
        if (t && !e.target.closest('button, textarea, [contenteditable]')) {
          const key = t.dataset.k ?? t.dataset.lkBox ?? t.dataset.lkPart;
          picked.has(key) ? picked.delete(key) : picked.add(key); t.classList.toggle('picked', picked.has(key)); e.preventDefault(); return;
        }
      }
      if (e.target.closest('[data-p="print"]')) { printNow(now(false)); return; }
      if (e.target.closest('[data-p="add-text"]')) { addText(); return; }
      // Undo keeps the teacher's text boxes (their own words), moved to the top.
      if (e.target.closest('[data-p="reset"]')) { L = layoutFor({ texts: L.texts, order: Object.keys(L.texts) }, n); ['cols', 'space', 'size', 'fit'].forEach(x => { pick(x).value = L[x]; }); pick('ab').value = L.ab ? '1' : ''; pick('key').checked = L.key; pick('name').checked = L.nameLine; pick('mc').checked = L.mc; keep(); return; }
      const xd = e.target.closest('.wsp-xdel');
      if (xd) { o.onContent([{ id: xd.dataset.bid, drop: [Number(xd.dataset.xi)] }]); return; }   // take one picture out of its lesson
      const lb = e.target.closest('[data-ll]');
      if (lb && lb.dataset.ll === 'edit') { editLessons(lb.closest('.wsp-lesson')); return; }
      if (lb) {   // a lesson box's own text size
        const lesson = lb.closest('.wsp-lesson');
        const lk = lesson.dataset.lkBox || lesson.dataset.lkPart;
        resize(lk, lb.dataset.ll === 'bigger' ? 1 : -1);
        keep();
        setTimeout(() => { const li = paperEl.querySelector(`[data-lk-box="${lk}"]`); if (li) { li.classList.add('tools-on'); li.addEventListener('mouseleave', () => li.classList.remove('tools-on'), { once: true }); } });
        return;
      }
      const b = e.target.closest('[data-l]'); if (!b) return;
      if (b.dataset.l === 'more') {   // open or close this one's menu; nothing is redrawn
        const m = b.nextElementSibling, open = m.hidden;
        paperEl.querySelectorAll('.wsp-more').forEach(x => { x.hidden = true; });
        m.hidden = !open;
        if (open) b.closest('.wsp-q').addEventListener('mouseleave', () => { m.hidden = true; }, { once: true });   // closes when the pointer moves on
        return;
      }
      if (b.dataset.l === 'edit-q') { o.onEditPart(String(b.closest('.wsp-q').dataset.qid).split('.')[0]); return; }   // a set's questions are "<part id>.<n>"
      const k = keyOf(b.closest('.wsp-q').dataset.k), pos = L.order.indexOf(k), what = b.dataset.l;
      if (what === 'add-text') { addText(pos); return; }
      if (what === 'del-text') { lift(k); delete L.texts[k]; delete L.fs[k]; keep(); return; }
      // The pages are redrawn after each click, so the same question's buttons are put back for the next click.
      setTimeout(() => {
        const li = paperEl.querySelector(`.wsp-q[data-k="${k}"]`); if (!li) return;
        li.classList.add('tools-on'); li.addEventListener('mouseleave', () => li.classList.remove('tools-on'), { once: true });
      });
      if (what === 'up' || what === 'down') move(k, pos + (what === 'up' ? -1 : 1));
      else if (what === 'width') { L.width[k] = b.closest('.wsp-q').classList.contains('wide') ? 'half' : 'wide'; keep(); }
      else if (what === 'smaller' || what === 'bigger') {
        resize(k, what === 'bigger' ? 1 : -1);
        keep();
      }
      else if (what === 'brk') { L.brk = L.brk.includes(k) ? L.brk.filter(x => x !== k) : L.brk.concat(k); keep(); }
      else if (what === 'restart') {
        // After a Learn it box the numbers restart on their own, so this choice is "keep counting" instead.
        const key = leadKeys.has(k) ? 'cont' : 'restart';
        L[key] = L[key].includes(k) ? L[key].filter(x => x !== k) : L[key].concat(k); flash = k; keep();
      }
    };
    // Drag and drop: a blue line shows where the item will land, before or after the one under the pointer
    // (above/below for a full-width item, left/right for one in a column), or at the end of a page when
    // dropped on the page's empty space (so a short page can be filled up).
    let dragK = null;
    const DROPS = ['drop', 'drop-top', 'drop-bottom', 'drop-left', 'drop-right'];
    const clearMarks = () => paperEl.querySelectorAll(DROPS.map(c => '.' + c).join(', ')).forEach(x => x.classList.remove(...DROPS));
    const target = e => e.target.closest('.wsp-q') || e.target.closest('.wsp-page:not(.wsp-key)');
    // Where on the item the pointer is: which side it would land on.
    const side = (li, e) => {
      const r = li.getBoundingClientRect();
      if (!li.classList.contains('wide') && L.cols > 1) return e.clientX > r.left + r.width / 2 ? 'right' : 'left';
      return e.clientY > r.top + r.height / 2 ? 'bottom' : 'top';
    };
    paperEl.ondragstart = e => { const li = e.target.closest?.('.wsp-q'); if (!li) return; dragK = keyOf(li.dataset.k); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(dragK)); li.classList.add('dragging'); };
    paperEl.ondragover = e => {
      const t = target(e); if (dragK === null || !t) return;
      e.preventDefault();
      const mark = t.classList.contains('wsp-page') ? 'drop' : keyOf(t.dataset.k) === dragK ? '' : 'drop-' + side(t, e);
      if (mark && t.classList.contains(mark)) return;
      clearMarks(); if (mark) t.classList.add(mark);
    };
    paperEl.ondragleave = e => { if (!paperEl.contains(e.relatedTarget)) clearMarks(); };
    paperEl.ondragend = () => { dragK = null; clearMarks(); paperEl.querySelectorAll('.dragging').forEach(x => x.classList.remove('dragging')); };
    paperEl.ondrop = e => {
      const t = target(e); if (dragK === null || !t) return;
      e.preventDefault();
      const k = dragK; dragK = null; clearMarks();
      if (t.classList.contains('wsp-page')) { toPageEnd(k, t); return; }
      const s = side(t, e);
      moveBy(k, keyOf(t.dataset.k), s === 'bottom' || s === 'right');
    };
    // Typing in a text box: kept as it's typed, and the pages are re-split when the teacher clicks away
    // (re-splitting mid-word would move the cursor). Selecting words in a box mustn't start a drag.
    paperEl.oninput = e => { const tb = e.target.closest('[data-tb]'); if (!tb) return; typed = true; L.texts[tb.dataset.tb] = tb.innerText.replace(/\n$/, '').slice(0, 1000); if (o.onLayout) o.onLayout(L); };
    // If the teacher clicked a button to leave the box, wait for that click to finish (it may redraw anyway).
    paperEl.addEventListener('focusout', e => {
      if (!e.target.closest('[data-tb]') || !typed) return;
      const later = () => setTimeout(() => { if (typed && !document.activeElement?.closest?.('[data-tb]')) show(); });
      if (pressed) document.addEventListener('pointerup', later, { once: true, capture: true }); else later();
    });
    paperEl.onpointerdown = e => { const li = e.target.closest('.wsp-text'); if (li) li.draggable = !e.target.closest('[data-tb]'); };
    show();
  }

  // ---------- one question as a picture
  const svgImage = svg => new Promise((ok, no) => {
    if (!svg.getAttribute('xmlns')) svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const img = new Image();
    img.onload = () => ok(img); img.onerror = no;
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg));
  });
  function wrap(ctx, text, w) {
    const lines = []; let line = '';
    String(text).split(/\s+/).forEach(word => { const t = line ? line + ' ' + word : word; if (ctx.measureText(t).width > w && line) { lines.push(line); line = word; } else line = t; });
    if (line) lines.push(line);
    return lines;
  }
  async function picture(q) {
    const W = 680, pad = 24, scale = 2, font = '20px "Rehearsal Symbols", -apple-system, "Segoe UI", Helvetica, Arial, sans-serif';
    const symFont = '60px "Rehearsal Symbols", serif', syms = q.symbols ? WS.symParts(q.symbols) : null;
    // A canvas only draws with a font that's already loaded, so wait for the symbol font first.
    if (document.fonts && (syms || /[-]/.test((q.prompt || '') + (q.options || []).join('')))) await document.fonts.load(symFont, '').catch(() => {});
    let staff = null;
    if (q.notation) {
      const box = document.createElement('div'); box.style.cssText = 'position:fixed;left:-10000px;top:0';
      document.body.appendChild(box);
      try { WS.draw(box, q.notation, { width: W - 2 * pad }); staff = await svgImage(box.querySelector('svg')); } finally { box.remove(); }
    }
    const probe = document.createElement('canvas').getContext('2d'); probe.font = font;
    const maxLineW = W - 2 * pad;
    const lines = wrap(probe, WS.show(q.prompt || ''), maxLineW);
    const choiceLines = [];
    if (q.options && q.options.length) {
      let row = '';
      q.options.forEach((t, i) => {
        const item = '(' + LETTER(i) + ') ' + WS.show(t), joined = row ? row + '     ' + item : item;   // "(A)", not "A.": answers are often note letters (see choiceLabel)
        if (probe.measureText(joined).width <= maxLineW) { row = joined; return; }
        if (row) choiceLines.push(row);
        const wrapped = wrap(probe, item, maxLineW);
        choiceLines.push(...wrapped.slice(0, -1));
        row = wrapped[wrapped.length - 1] || '';
      });
      if (row) choiceLines.push(row);
    }
    const sw = staff ? Math.min(maxLineW, staff.width) : 0, sh = staff ? staff.height * sw / staff.width : 0;
    const H = pad + lines.length * 28 + (syms ? 80 : 0) + (staff ? sh + 12 : 0) + (choiceLines.length ? 8 + choiceLines.length * 28 : 0) + pad;
    const c = document.createElement('canvas'); c.width = W * scale; c.height = H * scale;
    const ctx = c.getContext('2d'); ctx.scale(scale, scale);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H); ctx.fillStyle = '#111'; ctx.font = font; ctx.textBaseline = 'top';
    let y = pad;
    lines.forEach(l => { ctx.fillText(l, pad, y); y += 28; });
    if (syms) {   // one at a time, so a time signature (no width of its own) gets its room
      ctx.font = symFont; ctx.textBaseline = 'alphabetic';
      let x = pad;
      syms.forEach(s => { ctx.fillText(s, x, y + 56); x += Math.max(ctx.measureText(s).width, WS.symWidth(s) * 60) + 15; });
      ctx.font = font; ctx.textBaseline = 'top'; y += 80;
    }
    if (staff) { ctx.drawImage(staff, pad, y + 4, sw, sh); y += sh + 12; }
    if (choiceLines.length) { y += 6; choiceLines.forEach(l => { ctx.fillText(l, pad, y); y += 28; }); }
    return new Promise(ok => c.toBlob(ok, 'image/png'));
  }
  function copyImage(q) {
    const blob = picture(q);
    if (navigator.clipboard && window.ClipboardItem) {
      // The clipboard item is made right away (Safari needs that), and the picture fills it when it's drawn.
      return navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
        .then(() => 'Copied. Paste it into your document (⌘V or Ctrl+V).', () => save(blob));
    }
    return save(blob);
  }
  const save = blob => blob.then(b => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'question.png'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    return 'Saved the picture as question.png.';
  });

  return { paper, copyImage, printWith, trim, oldLessonEdits, mark, MARK_H };
})();
