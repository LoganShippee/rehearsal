'use strict';
/* Printable Sight-Reading Worksheets & Teacher Answer Keys.
   Loaded right before web/sight.js. */

function srRenderPrintSVG(viewState) {
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;left:-9999px;top:0;width:720px;background:#fff;padding:0;margin:0;visibility:hidden;';
  box.__zoom = 0.85;
  document.body.appendChild(box);
  try {
    srDraw(box, viewState);
    const svgs = [...box.querySelectorAll('svg')].map(svg => {
      const w = parseFloat(svg.getAttribute('width')) || 700;
      const h = parseFloat(svg.getAttribute('height')) || 120;
      if (!svg.getAttribute('viewBox')) svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
      svg.removeAttribute('width'); svg.removeAttribute('height');
      svg.style.width = '100%'; svg.style.height = 'auto'; svg.style.display = 'block';
      return svg.outerHTML;
    });
    return svgs.join('');
  } finally {
    box.remove();
  }
}

function srOpenWorksheet(st, curView) {
  document.getElementById('sr-ws-modal')?.remove();
  const isBuild = st.mode === 'build';
  const kind = curView.mode;
  const cls = typeof currentClass === 'function' ? currentClass() : null;
  const defTitle = `${cls?.name ? cls.name + ' — ' : ''}${kind === 'rhythm' ? 'Rhythm' : 'Solfege'} Sight Reading`;
  const o = curView[kind] || st[kind];
  const metaParts = [o?.ts || '4/4'];
  if (kind === 'solfege' && o) metaParts.push(`${(o.key || 'C').replace('b', '♭')} ${o.scale || 'major'}`);
  const metaLine = metaParts.join(' · ');

  const genOne = () => {
    const nextV = JSON.parse(JSON.stringify(curView));
    if (kind === 'rhythm') {
      const ro = nextV.rhythm;
      nextV.ex = { rhythm: { rhythm: srGenRhythm(ro.ts, ro.measures, ro.cells, ro.ties) } };
    } else {
      nextV.ex = { solfege: srGenParts(nextV.solfege) };
    }
    return nextV;
  };

  let count = isBuild ? 1 : 4;
  const firstView = JSON.parse(JSON.stringify(curView));
  firstView.__fromScreen = true;
  let views = [firstView];
  const syncCount = n => {
    count = n;
    while (views.length < count) views.push(genOne());
    if (views.length > count) views = views.slice(0, count);
  };
  syncCount(count);

  const modal = document.createElement('div');
  modal.id = 'sr-ws-modal'; modal.className = 'av-cal sr-ws-modal';
  const countOpts = isBuild ? '' : `<option value="2" ${count === 2 ? 'selected' : ''}>2 exercises</option><option value="3" ${count === 3 ? 'selected' : ''}>3 exercises</option><option value="4" ${count === 4 ? 'selected' : ''}>4 exercises</option><option value="6" ${count === 6 ? 'selected' : ''}>6 exercises</option>`;
  const rhyOpts = RHYTHM_SYSTEMS.map(([v, l]) => `<option value="${esc(v)}" ${rhythmSys() === v ? 'selected' : ''}>${esc(l)}</option>`).join('');
  const modalHtml = `<div class="av-card sr-ws-card sr-ws-wide">
    <div class="sr-ws-top">
      <h3>${IC('ico:print')} Sight-Reading Worksheet</h3>
      <span class="grow"></span>
      ${isBuild ? '' : `<button class="btn small" data-ws="swapall" title="Generate a fresh set of exercises">${IC('ico:reload')} Swap all</button>`}
      <button class="btn small" data-ws="cancel">Cancel</button>
      <button class="btn small primary" data-ws="go">${IC('ico:print')} Print / Save PDF</button>
    </div>
    <div class="sr-ws-opts">
      <label class="fld" style="flex:1 1 200px"><span>Worksheet title</span><input id="ws-title" value="${esc(defTitle)}"></label>
      <label class="fld"><span>Exercises</span><select id="ws-count">
        <option value="1" ${count === 1 ? 'selected' : ''}>This example (1)</option>
        ${countOpts}
      </select></label>
      <label class="fld"><span>Rhythm counts</span><select id="ws-rhy">${rhyOpts}</select></label>
    </div>
    <div class="sr-ws-checks">
      <label class="chk"><input type="checkbox" id="ws-hdr" checked> Name / Date / Class header</label>
      <label class="chk"><input type="checkbox" id="ws-blanks" checked> Blank answer lines under notes</label>
      <label class="chk"><input type="checkbox" id="ws-blanks-rest" ${kind === 'rhythm' ? 'checked' : ''}> Blank lines under rests</label>
      <label class="chk"><input type="checkbox" id="ws-stu-ans"> Show ${kind === 'rhythm' ? 'counts' : 'solfege'} on student sheet</label>
      <label class="chk"><input type="checkbox" id="ws-key" checked> Add Page 2: Teacher Answer Key</label>
    </div>
    <div class="sr-ws-prev" id="ws-prev"></div>
  </div>`;
  modal.innerHTML = modalHtml;
  document.body.appendChild(modal);

  const renderSet = (withAns, interactive = false, withBlanks = false, withBlankRests = false) => {
    let wsMaxNotes = 4, wsMaxM = 4;
    for (const v of views) {
      const ex = v.ex?.[kind]; if (!ex) continue;
      const ps = kind === 'solfege' && ex.parts && ex.parts.length > 1 ? ex.parts : [{ rhythm: ex.rhythm || [] }];
      for (const p of ps) {
        wsMaxM = Math.max(wsMaxM, (p.rhythm || []).length);
        for (const m of (p.rhythm || [])) wsMaxNotes = Math.max(wsMaxNotes, (m || []).reduce((n, c) => n + c.ev.length, 0));
      }
    }
    const wsPer = wsMaxM <= 4 ? wsMaxM : (wsMaxM <= 6 ? Math.ceil(wsMaxM / 2) : 4);
    const wsRestW = Math.max(185, Math.min(310, wsMaxNotes * 34 + 28));
    return views.map((v, i) => {
      const copy = JSON.parse(JSON.stringify(v));
      copy.show = kind === 'solfege' ? withAns : false;
      copy.showCounts = kind === 'rhythm' ? withAns : (withAns && !!st.showCounts);
      copy.answerBlanks = !withAns && !!withBlanks;
      copy.answerBlanksRests = !!withBlankRests;
      copy.__printOpts = { per: wsPer, restW: wsRestW };
      const svg = srRenderPrintSVG(copy);
      if (!interactive) {
        return `<div class="blk sr-ws-ex">${views.length > 1 ? `<div class="sr-ws-num">${i + 1}.</div>` : ''}<div class="sr-ws-svg">${svg}</div></div>`;
      }
      return `<div class="sr-ws-item" data-wsi="${i}">
        <div class="sr-ws-ih">
          <b>Exercise ${i + 1}${v.__fromScreen ? ' <span class="muted small">(from screen)</span>' : ''}</b>
          <span class="grow"></span>
          ${!isBuild ? `<button class="btn small" data-ws="swap" data-i="${i}" title="Replace with a newly generated exercise">${IC('ico:reload')} Swap</button>` : ''}
          ${views.length > 1 ? `<button class="btn small" data-ws="up" data-i="${i}" ${i === 0 ? 'disabled' : ''} title="Move up">${IC('ico:up')}</button><button class="btn small" data-ws="down" data-i="${i}" ${i === views.length - 1 ? 'disabled' : ''} title="Move down">${IC('ico:down')}</button>` : ''}
        </div>
        <div class="sr-ws-paper">${svg}</div>
      </div>`;
    }).join('');
  };

  const drawPreview = () => {
    const prev = modal.querySelector('#ws-prev');
    const stuAns = modal.querySelector('#ws-stu-ans').checked;
    const blanks = modal.querySelector('#ws-blanks').checked;
    const blankRests = modal.querySelector('#ws-blanks-rest');
    blankRests.disabled = !blanks || stuAns;
    prev.innerHTML = renderSet(stuAns, true, blanks, blankRests.checked);
  };
  drawPreview();

  const close = () => { document.removeEventListener('keydown', onKey, true); modal.remove(); };
  const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  modal.addEventListener('change', e => {
    if (e.target.id === 'ws-count') { syncCount(Number(e.target.value) || 1); drawPreview(); }
    else if (e.target.id === 'ws-stu-ans' || e.target.id === 'ws-blanks' || e.target.id === 'ws-blanks-rest') drawPreview();
    else if (e.target.id === 'ws-rhy') {
      if (typeof S !== 'undefined') { (S.settings ||= {}).rhythmSystem = e.target.value; save(); }
      if (typeof refreshRhythmCounts === 'function') refreshRhythmCounts();
      drawPreview();
    }
  });
  modal.addEventListener('click', e => {
    if (e.target === modal || e.target.closest('[data-ws="cancel"]')) { close(); return; }
    const b = e.target.closest('[data-ws]'); if (!b) return;
    const act = b.dataset.ws, idx = +b.dataset.i;
    if (act === 'swap') { views[idx] = genOne(); drawPreview(); return; }
    if (act === 'swapall') { views = views.map(() => genOne()); drawPreview(); return; }
    if (act === 'up' && idx > 0) { [views[idx - 1], views[idx]] = [views[idx], views[idx - 1]]; drawPreview(); return; }
    if (act === 'down' && idx < views.length - 1) { [views[idx + 1], views[idx]] = [views[idx], views[idx + 1]]; drawPreview(); return; }
    if (act !== 'go') return;
    const title = modal.querySelector('#ws-title').value.trim() || defTitle;
    const showHdr = modal.querySelector('#ws-hdr').checked;
    const stuAns = modal.querySelector('#ws-stu-ans').checked;
    const blanks = modal.querySelector('#ws-blanks').checked;
    const blankRests = modal.querySelector('#ws-blanks-rest').checked;
    const addKey = modal.querySelector('#ws-key').checked;
    let html = `<div class="meta">${esc(metaLine)}</div>`;
    if (showHdr) html += `<div class="sr-ws-hdr"><span>Name: ___________________________</span><span>Date: _______________</span><span>Class: _______________</span></div>`;
    html += renderSet(stuAns, false, blanks, blankRests);
    if (addKey) {
      html += `<div class="sr-ws-key"><h1>${esc(title)} — Answer Key</h1><div class="meta">${esc(metaLine)}</div>${renderSet(true, false, false, false)}</div>`;
    }
    close();
    if (typeof printHTML === 'function') printHTML(title, html);
  });
}
