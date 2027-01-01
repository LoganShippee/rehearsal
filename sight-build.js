'use strict';
/* Sight-reading Build mode (compose custom examples by clicking rhythm blocks & syllables)
   and shared draggable toolbar layout (used by Sight Reading and Score Practice).
   Loaded right before web/sight.js. */

// ---------- ✏ Build: make your own example by clicking rhythm blocks, syllables and patterns
const SR_PATTERNS = [[0, 1, 2], [2, 1, 0], [0, 2, 4], [4, 2, 0], [0, -1, 0], [4, 5, 4], [2, 3, 4], [4, 3, 2], [0, 1, 2, 3, 4], [4, 3, 2, 1, 0], [0, 4, 7], [7, 4, 0], [4, 3, 2, 1], [0, 1, 0, -1, 0]];
const SR_BUILD_DEG = [-3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
function srBuildDefaults() {
  return { kind: 'solfege', ts: '4/4', key: 'C', scale: 'major', clef: 'treble', tempo: 80, countIn: 1, countPitch: 'do', metronome: true, measureNums: true, sound: 'clap', items: [], pitches: [], sel: null, hist: [] };
}
const SR_BUILD_SIMPLE = Object.assign({}, SR_SIMPLE, {
  wr: { label: 'Whole rest', len: 4, ev: [['w', 4, 1]] },
  hdr: { label: 'Dotted half rest', len: 3, ev: [['hd', 3, 1]] },
  qd: { label: 'Dotted quarter', len: 1.5, ev: [['qd', 1.5]] },
  qdr: { label: 'Dotted quarter rest', len: 1.5, ev: [['qd', 1.5, 1]] },
  e8d: { label: 'Dotted eighth', len: .75, ev: [['8d', .75]] },
  e8dr: { label: 'Dotted eighth rest', len: .75, ev: [['8d', .75, 1]] },
  e8: { label: 'Eighth', len: .5, ev: [['8', .5]] },
  e8r: { label: 'Eighth rest', len: .5, ev: [['8', .5, 1]] },
  s16: { label: 'Sixteenth', len: .25, ev: [['16', .25]] },
  s16r: { label: 'Sixteenth rest', len: .25, ev: [['16', .25, 1]] },
});
const SR_BUILD_COMPOUND = Object.assign({}, SR_COMPOUND, {
  dhr: { label: 'Dotted half rest', len: 2, ev: [['hd', 3, 1]] },
  cq: { label: 'Quarter', len: 2 / 3, ev: [['q', 1]] },
  cqr: { label: 'Quarter rest', len: 2 / 3, ev: [['q', 1, 1]] },
  c8: { label: 'Eighth', len: 1 / 3, ev: [['8', .5]] },
  c8r: { label: 'Eighth rest', len: 1 / 3, ev: [['8', .5, 1]] },
  c16: { label: 'Sixteenth', len: 1 / 6, ev: [['16', .25]] },
  c16r: { label: 'Sixteenth rest', len: 1 / 6, ev: [['16', .25, 1]] },
});
const SR_BUILD_PAIRS = {
  simple: [['w', 'wr'], ['hd', 'hdr'], ['h', 'hr'], ['qd', 'qdr'], ['q', 'qr'], ['e8d', 'e8dr'], ['e8', 'e8r'], ['s16', 's16r']],
  compound: [['dh', 'dhr'], ['dq', 'dqr'], ['cq', 'cqr'], ['c8', 'c8r'], ['c16', 'c16r']],
};
const SR_BUILD_COMBOS = {
  simple: ['ee', 'ssss', 'ess', 'sse', 'des', 'qde', 'syn', 'trip', 'er'],
  compound: ['eee', 'qe', 'eq', 'desse', 'ssse', 'six'],
};
function srBuildRhythm(b) {
  const t = srBuildTable(b), compound = SR_METERS[b.ts][1] === 'compound';
  return b.lastRhythm && t[b.lastRhythm] ? b.lastRhythm : (compound ? 'dq' : 'q');
}
const srBuildTable = b => SR_METERS[b.ts][1] === 'compound' ? SR_BUILD_COMPOUND : SR_BUILD_SIMPLE;
const srCid = id => String(id).replace(/~$/, '');
const srTied = id => /~$/.test(String(id));
const srBuildCells = b => {
  const t = srBuildTable(b);
  return Object.keys(t);
};
function srBuildMeasures(b) {
  const table = srBuildTable(b), beats = SR_METERS[b.ts][0], out = []; let cur = [], pos = 0;
  b.items.forEach((raw, ii) => {
    const id = srCid(raw), c = table[id]; if (!c) return;
    if (pos + c.len > beats + 1e-6 && cur.length) { out.push(cur); cur = []; pos = 0; }
    cur.push({ id, ev: c.ev, tup: c.tup, item: ii, tie: srTied(raw) }); pos += c.len;
    if (pos >= beats - 1e-6) { out.push(cur); cur = []; pos = 0; }
  });
  if (cur.length) out.push(cur);
  return out;
}
function srBuildEvents(b) {
  const table = srBuildTable(b), out = []; let p = 0;
  b.items.forEach((id, item) => (table[srCid(id)]?.ev || []).forEach(e => out.push({ item, rest: !!e[2], p: e[2] ? null : p++ })));
  return out;
}
function srBuildFits(b, items) {
  const table = srBuildTable(b), beats = SR_METERS[b.ts][0]; let pos = 0;
  for (const raw of items) {
    const c = table[srCid(raw)]; if (!c) continue;
    if (pos + c.len > beats + 1e-6) return false;
    pos += c.len; if (pos >= beats - 1e-6) pos = 0;
  }
  return true;
}
function srBuildLeft(b) {
  const table = srBuildTable(b), beats = SR_METERS[b.ts][0]; let pos = 0;
  for (const raw of b.items) { const c = table[srCid(raw)]; if (!c) continue; pos += c.len; if (pos >= beats - 1e-6) pos = 0; }
  return { left: beats - pos, beats, measure: srBuildMeasures(b).length + (pos === 0 ? 1 : 0) };
}
function srBuildSingle(b, len, rest) {
  const table = srBuildTable(b);
  return Object.keys(table).find(id => table[id].ev.length === 1 && !!table[id].ev[0][2] === !!rest && Math.abs(table[id].len - len) < 1e-6) || null;
}
function srBuildRests(b, len) {
  const table = srBuildTable(b), out = []; let left = len;
  const rests = Object.keys(table).filter(id => table[id].ev.length === 1 && table[id].ev[0][2]).sort((x, y) => table[y].len - table[x].len);
  for (const id of rests) while (left >= table[id].len - 1e-6) { out.push(id); left -= table[id].len; }
  return left < 1e-6 ? out : null;
}
function srBuildView(st) {
  const b = (st.build ||= srBuildDefaults());
  const nNotes = srBuildEvents(b).filter(e => !e.rest).length;
  while (b.pitches.length < nNotes) b.pitches.push(b.pitches.length ? b.pitches[b.pitches.length - 1] : 0);
  if (b.pitches.length > nNotes) b.pitches.length = nNotes;
  const ex = { rhythm: srBuildMeasures(b), pitches: b.pitches };
  return { mode: b.kind, show: st.show, showCounts: st.showCounts, playhead: st.playhead, startM: st.startM || 0, [b.kind]: b, ex: { [b.kind]: ex } };
}
function srBuildPush(b) { b.hist.push(JSON.stringify({ items: b.items, pitches: b.pitches, sel: b.sel })); if (b.hist.length > 80) b.hist.shift(); }
function srBuildInsert(b, ids, degs) {
  ids = ids.slice();
  const table = srBuildTable(b), evs = srBuildEvents(b);
  if (!b.pick && ids.length === 1) {
    const c = table[ids[0]], lf = srBuildLeft(b);
    if (c.ev.length === 1 && c.len > lf.left + 1e-9 && lf.left > 0) {
      const x = srBuildSingle(b, lf.left, !!c.ev[0][2]), z = srBuildSingle(b, c.len - lf.left, !!c.ev[0][2]);
      if (x && z) { ids = c.ev[0][2] ? [x, z] : [x + '~', z]; if (degs && degs.length === 1) degs = [degs[0], degs[0]]; }
    }
  }
  const after = b.pick && b.sel != null && evs[b.sel] ? evs[b.sel].item + 1 : b.items.length;
  const pBefore = evs.filter(e => e.item < after && !e.rest).length;
  let lastP = pBefore ? b.pitches[pBefore - 1] : 0, newP = [], di = 0;
  for (const id of ids) for (const e of table[srCid(id)].ev) if (!e[2]) { const d = degs && degs[di] != null ? degs[di] : lastP; di++; newP.push(d); lastP = d; }
  const trial = b.items.slice(); trial.splice(after, 0, ...ids);
  if (!srBuildFits(b, trial)) return false;
  b.items.splice(after, 0, ...ids);
  b.pitches.splice(pBefore, 0, ...newP);
  const firstNew = srBuildEvents(b).findIndex(e => e.item === after);
  let sel = null;
  if (firstNew >= 0) {
    const ev2 = srBuildEvents(b), news = []; ev2.forEach((e, i) => { if (e.item >= after && e.item < after + ids.length && !e.rest) news.push(i); });
    sel = degs ? (news[degs.length] ?? null) : (news[0] ?? firstNew);
  }
  b.sel = sel;
  b.pick = false;
  return true;
}
function srBuildPanelHTML(st, host = null) {
  const b = st.build, table = srBuildTable(b), sol = b.kind === 'solfege', lf = srBuildLeft(b);
  const meter = SR_METERS[b.ts][1];
  const tab = host?.__buildTab === 'groups' ? 'groups' : 'notes';
  const restMode = !!host?.__buildRest && tab === 'notes';
  const collapsed = !!host?.__buildCollapsed;
  const clearOpen = !!host?.__buildClearOpen && !!b.items.length;
  const showHelp = !!host?.__buildHelp;
  const unit = meter === 'compound' ? 'dotted-q' : 'beats';
  const leftTxt = lf.left >= lf.beats - 1e-6 ? `M${lf.measure} · empty` : `M${lf.measure} · ${+(lf.left).toFixed(2)} / ${lf.beats} ${unit} left`;
  if (collapsed) {
    return `<div class="sr-build is-dock is-collapsed">
      <div class="sb-bar">
        <span class="sb-lbl">Build</span>
        <span class="sb-left">${leftTxt}</span>
        <span class="sr-sp"></span>
        ${b.hist.length ? `<button type="button" data-sr="bundo" title="Undo">${IC('ico:undo')} Undo</button>` : ''}
        <button type="button" class="sb-tog-dock" data-sr="bcollapse" title="Show build tools">Show builder</button>
      </div>
    </div>`;
  }
  const btn = id => {
    const c = table[id]; if (!c) return '';
    const fitsNow = c.len <= lf.left + 1e-6, splits = c.ev.length === 1 && srBuildSingle(b, lf.left, !!c.ev[0][2]) && srBuildSingle(b, c.len - lf.left, !!c.ev[0][2]);
    const ok = (b.pick && b.sel != null) || fitsNow || splits;
    const tip = c.label + (ok ? (!fitsNow && !(b.pick && b.sel != null) ? ' — will be tied over the bar line' : '') : ' — too long for what is left of this measure');
    return `<button type="button" data-sr="badd" class="sb-note ${c.ev.every(e => e[2]) ? 'is-rest' : ''} ${srBuildRhythm(b) === id ? 'current' : ''}" data-id="${id}" title="${esc(tip)}" ${ok ? '' : 'disabled'}>${srCellIcon(id, table) || esc(c.label)}</button>`;
  };
  const sylBtn = d => {
    const s = SR_SYL[b.scale][((d % 7) + 7) % 7];
    const full = d < 0 ? 'low ' + s : d > 6 ? 'high ' + s : s;
    const cls = [d === 0 || d === 7 ? 'do' : '', d < 0 ? 'sb-syl-low' : d > 6 ? 'sb-syl-high' : ''].filter(Boolean).join(' ');
    return `<button type="button" data-sr="bsyl" data-d="${d}" class="${cls}" title="${esc(full)}">${esc(s)}</button>`;
  };
  const lowDegs = SR_BUILD_DEG.filter(d => d < 0);
  const midDegs = SR_BUILD_DEG.filter(d => d >= 0 && d <= 6);
  const highDegs = SR_BUILD_DEG.filter(d => d > 6);
  const cellsHTML = tab === 'groups'
    ? SR_BUILD_COMBOS[meter].filter(id => table[id]).map(btn).join('')
    : SR_BUILD_PAIRS[meter].map(pair => btn(restMode ? pair[1] : pair[0])).join('');
  const hintTxt = b.items.length
    ? (sol ? 'Click a note to select · syllable or ↑ ↓ changes pitch · ← → move · R toggles rests · Delete removes · click empty measure to play from there' : 'Click a note to select · new blocks insert after it · R toggles rests · Delete removes')
    : 'Click a note or rest to start (R toggles rests).';
  return `<div class="sr-build is-dock">
    <div class="sb-bar">
      <div class="sb-seg" role="tablist" aria-label="Rhythm palette">
        <button type="button" role="tab" aria-selected="${tab === 'notes'}" data-sr="btab" data-v="notes" class="${tab === 'notes' ? 'on' : ''}">Notes</button>
        <button type="button" role="tab" aria-selected="${tab === 'groups'}" data-sr="btab" data-v="groups" class="${tab === 'groups' ? 'on' : ''}">Groups</button>
      </div>
      <button type="button" data-sr="brest" class="sb-rest-tog ${restMode ? 'on' : ''}" aria-pressed="${restMode}" title="Switch notes to rests (R)">Rest</button>
      <span class="sb-left">${leftTxt}</span>
      <span class="sr-sp"></span>
      <div class="sb-acts">
        <button type="button" data-sr="bundo" ${b.hist.length ? '' : 'disabled'} title="Undo">${IC('ico:undo')} Undo</button>
        <button type="button" data-sr="btie" ${b.sel != null ? '' : 'disabled'} title="Tie the selected note to the next note (or remove its tie)">${IC('ico:tie')} Tie</button>
        <button type="button" data-sr="bdel" ${b.sel != null ? '' : 'disabled'} title="Delete the selected note's block (Delete key)">${IC('ico:erase')} Delete</button>
        <span class="sb-clear-wrap">
          <button type="button" data-sr="bclear-menu" class="${clearOpen ? 'on' : ''}" ${b.items.length ? '' : 'disabled'} title="Clear measure or all" aria-expanded="${clearOpen}">Clear ▾</button>
          ${clearOpen ? `<div class="sb-clear-pop"><button type="button" data-sr="bclearm">Clear measure</button><button type="button" data-sr="bclear" class="is-danger">Clear all</button></div>` : ''}
        </span>
        <button type="button" data-sr="bhelp" class="sb-icon-btn ${showHelp ? 'on' : ''}" aria-pressed="${showHelp}" title="Tips &amp; keyboard shortcuts">?</button>
        <button type="button" data-sr="bcollapse" class="sb-tog-dock" title="Hide build tools">Hide</button>
      </div>
    </div>
    <div class="sb-row sb-cells ${restMode ? 'is-rest-mode' : ''}">${cellsHTML}</div>
    ${sol ? `<div class="sb-row sb-syl"><span class="sb-oct">Low</span>${lowDegs.map(sylBtn).join('')}<span class="sb-oct-div" aria-hidden="true"></span>${midDegs.map(sylBtn).join('')}<span class="sb-oct-div" aria-hidden="true"></span><span class="sb-oct">High</span>${highDegs.map(sylBtn).join('')}</div>` : ''}
    ${showHelp ? `<div class="sb-hint">${hintTxt}</div>` : ''}
  </div>`;
}
function srBuildSettingsHTML(st, host = null) {
  const b = st.build, opt = (v, cur, label = v) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${label}</option>`;
  const meters = Object.keys(SR_METERS);
  const accOpen = k => !!(host?.__accOpen && host.__accOpen[k]);
  return `<div class="sr-drawer-hd"><span>Settings</span><button type="button" class="sr-drawer-x" data-sr="settings" title="Close settings" aria-label="Close settings">${IC('ico:close')}</button></div>
    <div class="sr-scards is-two">
    <div class="sr-scard">
      <div class="sr-scard-hd">Music &amp; Counting</div>
      <div class="sr-scard-bd">
        <label>Time <select data-k="ts">${meters.map(v => opt(v, b.ts)).join('')}</select></label>
        <label>Key <select data-k="key">${SR_KEYS.map(k => opt(k, b.key, k.replace('b', '♭'))).join('')}</select></label>
        <label>Mode <select data-k="scale">${opt('major', b.scale, 'Major')}${opt('minor', b.scale, 'Minor (do-based)')}</select></label>
        <label>Clef <select data-k="clef">${opt('treble', b.clef, 'Treble')}${opt('alto', b.clef, 'Alto')}${opt('bass', b.clef, 'Bass')}</select></label>
        <label title="Syllables used for rhythm counting across Sight Reading, Score Practice, and Warm-ups">Rhythm counts <select data-k="rhythmSystem">${RHYTHM_SYSTEMS.map(([v, l]) => opt(v, rhythmSys(), l)).join('')}</select></label>
        <label class="srchk" title="Show measure numbers above the staff"><input type="checkbox" data-k="measureNums" ${b.measureNums ? 'checked' : ''}> Measure #</label>
      </div>
    </div>
    <details class="sr-scard sr-acc" data-acc="audio" ${accOpen('audio') ? 'open' : ''}>
      <summary class="sr-acc-sum"><span>Playback &amp; Audio</span><small>${(b.countIn ?? 1) === 0 ? 'No count-in' : (b.countIn ?? 1) + ' bar'}</small></summary>
      <div class="sr-scard-bd">
        <label title="Sound for notes with pitch">Sound <select data-k="instrument">${SR_INSTRUMENTS.map(([v, l]) => opt(v, b.instrument || 'soft', l)).join('')}</select></label>
        <label title="Full: each note lasts its whole value. Detached: notes are shorter, with a little space between them.">Note length <select data-k="artic">${opt('full', b.artic || 'full', 'Full')}${opt('detached', b.artic || 'full', 'Detached')}</select></label>
        <label title="Sound when viewing Rhythm only">Rhythm sound <select data-k="sound">${opt('clap', b.sound || 'clap', 'Clap')}${opt('drum', b.sound, 'Drum')}${opt('woodblock', b.sound, 'Woodblock')}${opt('none', b.sound, 'Playhead only (no sound)')}</select></label>
        <label>Count-in <select data-k="countIn">${[[0, 'None'], [1, '1 bar'], [2, '2 bars']].map(([v, l]) => opt(v, b.countIn ?? 1, l)).join('')}</select></label>
        <label>Count-in pitch <select data-k="countPitch">${[['none', 'Clicks only'], ['do', 'do'], ['start', 'Starting note'], ['chord', 'do–mi–sol']].map(([v, l]) => opt(v, b.countPitch ?? 'do', l)).join('')}</select></label>
        ${metVolSlider()}
      </div>
    </details>
    <details class="sr-scard sr-acc" data-acc="grading" ${accOpen('grading') ? 'open' : ''}>
      <summary class="sr-acc-sum"><span>Grading &amp; Sync</span><small>${avDelayMs()} ms</small></summary>
      <div class="sr-scard-bd">
        <label title="Treble clef only (bass and alto clefs already match their written register)">Voice / octave for grading <select data-k="gradeVoice">${GR_VOICES.map(([v, l]) => opt(v, b.gradeVoice ?? 'written', l)).join('')}</select></label>
        ${typeof grStrictnessSlider === 'function' ? grStrictnessSlider(b.tempo) : ''}
        <div class="sr-sync" title="If the playhead is ahead of or behind the sound on this device, slide this, or press Calibrate and tap along with 8 clicks.">Playhead sync <span><input type="range" min="-200" max="600" step="10" value="${avDelayMs()}" data-action-input="av-delay"><b class="av-v">${avDelayMs()} ms</b><button type="button" data-action="av-cal">Calibrate…</button></span></div>
      </div>
    </details>
  </div>`;
}

// ---------- movable button bar, shared by sight reading and score practice ----------
const MB_GAP = 6;
const MB_PAD_X = 8;
const MB_PAD_Y = 5;
const mbSet = () => (typeof S !== 'undefined' && S.settings) || null;
function mbarOrder(cfg) {
  const saved = mbSet()?.[cfg.key] || [];
  const order = saved.filter(id => cfg.defaults.includes(id));
  for (const id of cfg.defaults) if (!order.includes(id)) order.splice(Math.min(order.length, cfg.defaults.indexOf(id)), 0, id);
  return order;
}
const mbarPos = cfg => mbSet()?.[cfg.key + 'Pos'] || null;
const mbarRowH = bar => {
  let h = 0;
  bar.querySelectorAll(':scope > [data-bar]').forEach(el => { if (el.dataset.bar !== 'gap' && !el.hidden) h = Math.max(h, el.offsetHeight); });
  return (h || 32) + MB_GAP;
};
function mbarDesiredX(p, w, W) {
  const maxX = Math.max(0, W - w);
  if (!p) return maxX;
  if (p.v === 2) {
    const raw = p.a === 'r' ? (W - w - (p.ox || 0)) : (p.ox || 0);
    return Math.max(0, Math.min(maxX, raw));
  }
  return Math.max(0, Math.min(maxX, (p.x ?? 0) * W));
}
function mbarSolve(items, W, pin = null) {
  const clampX = (x, w) => Math.max(0, Math.min(Math.max(0, W - w), x));
  const work = items.map(it => ({
    id: it.id, w: it.w, saved: it.saved !== false,
    x: pin && it.id === pin.id ? clampX(pin.x, it.w) : clampX(it.x, it.w),
    r: pin && it.id === pin.id ? Math.max(0, Math.min(4, pin.r)) : Math.max(0, Math.min(4, it.r || 0)),
  }));

  const byRow = new Map();
  for (const it of work) { (byRow.get(it.r) || byRow.set(it.r, []).get(it.r)).push(it); }

  const out = new Map();
  let maxRow = 0;

  for (let r = 0; r <= 6; r++) {
    const row = byRow.get(r);
    if (!row || !row.length) continue;
    maxRow = Math.max(maxRow, r);
    const overflow = [];
    const pinItem = pin ? row.find(it => it.id === pin.id) : null;

    if (pinItem) {
      const others = row.filter(it => it !== pinItem).sort((a, b) => a.x - b.x);
      const pinC = pinItem.x + pinItem.w / 2;
      const atLeftWall = pinItem.x <= 6;
      const atRightWall = pinItem.x + pinItem.w >= W - 6;
      const lefts = [], rights = [];
      for (const it of others) {
        const c = it.x + it.w / 2;
        if (atLeftWall) rights.push(it);
        else if (atRightWall) lefts.push(it);
        else if (c < pinC) lefts.push(it);
        else rights.push(it);
      }

      let edgeR = pinItem.x + pinItem.w + MB_GAP;
      for (let i = 0; i < rights.length; i++) {
        if (rights[i].x < edgeR) {
          rights[i].x = edgeR;
          edgeR = rights[i].x + rights[i].w + MB_GAP;
        } else break;
      }
      const keptRights = [];
      for (const it of rights) {
        if (it.x + it.w <= W + 0.5) keptRights.push(it);
        else overflow.push(it);
      }

      let edgeL = pinItem.x - MB_GAP;
      for (let i = lefts.length - 1; i >= 0; i--) {
        if (lefts[i].x + lefts[i].w > edgeL) {
          lefts[i].x = edgeL - lefts[i].w;
          edgeL = lefts[i].x - MB_GAP;
        } else break;
      }
      const keptLefts = [];
      for (const it of lefts) {
        if (it.x >= -0.5) keptLefts.push(it);
        else overflow.push(it);
      }

      for (const it of [...keptLefts, pinItem, ...keptRights]) {
        it.x = clampX(it.x, it.w);
        out.set(it.id, { x: it.x, r, w: it.w });
      }
    } else {
      row.sort((a, b) => a.x - b.x);
      for (let i = 1; i < row.length; i++) {
        const minX = row[i - 1].x + row[i - 1].w + MB_GAP;
        if (row[i].x < minX) row[i].x = minX;
      }
      if (row.length && row[row.length - 1].x + row[row.length - 1].w > W + 0.5) {
        let rightBound = W;
        for (let i = row.length - 1; i >= 0; i--) {
          const maxAllowed = rightBound - row[i].w;
          if (row[i].x > maxAllowed) row[i].x = maxAllowed;
          rightBound = row[i].x - MB_GAP;
        }
      }
      if (row.length && row[0].x < -0.5) {
        let cur = 0;
        for (const it of row) {
          if (cur === 0 || cur + it.w <= W + 0.5) {
            it.x = clampX(cur, it.w);
            cur = it.x + it.w + MB_GAP;
            out.set(it.id, { x: it.x, r, w: it.w });
          } else {
            overflow.push(it);
          }
        }
      } else {
        for (const it of row) {
          it.x = clampX(it.x, it.w);
          out.set(it.id, { x: it.x, r, w: it.w });
        }
      }
    }

    if (overflow.length) {
      const next = byRow.get(r + 1) || byRow.set(r + 1, []).get(r + 1);
      for (const it of overflow) {
        it.r = r + 1;
        it.x = clampX(it.x, it.w);
        next.push(it);
      }
    }
  }
  return { map: out, maxRow };
}

function mbarLayout(bar, cfg) {
  const pos = mbarPos(cfg); if (!bar) return;
  bar.classList.toggle('sr-free', !!pos);
  if (!pos) { bar.style.height = ''; return; }
  const W = Math.max(120, bar.clientWidth - MB_PAD_X * 2), RH = mbarRowH(bar);
  const items = [...bar.querySelectorAll(':scope > [data-bar]')].filter(el => el.dataset.bar !== 'gap' && !el.hidden);
  items.forEach(el => { el.style.left = '0px'; });
  const spec = items.map(el => {
    const id = el.dataset.bar, p = pos[id], w = el.offsetWidth;
    return { el, id, w, saved: !!p, x: mbarDesiredX(p, w, W), r: p ? (p.r || 0) : 0 };
  });
  const { map, maxRow } = mbarSolve(spec, W, null);
  for (const it of spec) {
    const res = map.get(it.id); if (!res) continue;
    it.el.style.left = MB_PAD_X + res.x + 'px';
    it.el.style.top = MB_PAD_Y + res.r * RH + 'px';
  }
  bar.style.height = MB_PAD_Y * 2 + (maxRow + 1) * RH - MB_GAP + 'px';
}
function mbarHTML(cfg, items) {
  const free = !!mbarPos(cfg);
  return mbarOrder(cfg).map(id => {
    if (id === 'gap') return free ? '' : '<span class="sr-sp" data-bar="gap"></span>';
    const html = items[id] ? items[id]() : ''; if (!html) return '';
    const brk = !free && cfg.breaks?.includes(id) ? '<span class="sr-brk" aria-hidden="true"></span>' : '';
    return `${brk}<span class="sr-bi" data-bar="${id}"${cfg.ctl ? ` data-ctl="${id}"` : ''}${cfg.groups?.includes(id) ? ' data-grp' : ''}>${html}</span>`;
  }).join('');
}
function mbarDrag(host, cfg, barSel, rerender) {
  let d = null;
  const bar = () => host.querySelector(barSel);

  const snapTarget = (rawX, rawY, w, W, RH, snap) => {
    const row = Math.max(0, Math.min(3, Math.round((rawY - MB_PAD_Y) / RH)));
    let x = Math.max(0, Math.min(Math.max(0, W - w), rawX));
    if (x < 12) x = 0;
    else if (x + w > W - 12) x = Math.max(0, W - w);
    else {
      let snapped = false;
      for (const it of snap) {
        if (it.id === d.id || it.r !== row) continue;
        const L = it.x, R = it.x + it.w;
        if (Math.abs(x - (R + MB_GAP)) < 14) { x = R + MB_GAP; snapped = true; break; }
        if (Math.abs(x + w - (L - MB_GAP)) < 14) { x = L - MB_GAP - w; snapped = true; break; }
      }
      if (!snapped) x = Math.round(x / 8) * 8;
    }
    return { x: Math.max(0, Math.min(Math.max(0, W - w), x)), r: row };
  };

  const applyPreview = (curX, curY) => {
    const { b, W, RH, snap, id, w, h, ghost } = d;
    const tgt = snapTarget(curX, curY, w, W, RH, snap);
    const solved = mbarSolve(snap, W, { id, x: tgt.x, r: tgt.r });
    d.lastSolved = solved;
    const pinRes = solved.map.get(id);
    if (pinRes && ghost) {
      ghost.style.left = MB_PAD_X + pinRes.x + 'px';
      ghost.style.top = MB_PAD_Y + pinRes.r * RH + 'px';
      ghost.style.width = w + 'px';
      ghost.style.height = h + 'px';
    }
    for (const it of snap) {
      if (it.id === id) continue;
      const res = solved.map.get(it.id); if (!res) continue;
      it.el.style.left = MB_PAD_X + res.x + 'px';
      it.el.style.top = MB_PAD_Y + res.r * RH + 'px';
      const moved = Math.abs(res.x - it.x) > 2 || res.r !== it.r;
      it.el.classList.toggle('mb-moved', moved);
    }
    const showRows = Math.max(solved.maxRow + 1, Math.min(4, tgt.r + 1));
    b.style.height = MB_PAD_Y * 2 + showRows * RH - MB_GAP + 'px';
  };

  const cleanup = () => {
    if (!d) return;
    d.ghost?.remove();
    d.b?.classList.remove('show-grid', 'mb-dragging');
    d.b?.querySelectorAll('.mb-moved, .dragging').forEach(el => el.classList.remove('mb-moved', 'dragging'));
    d = null;
  };

  const down = e => {
    const it = e.target.closest?.(`${barSel} > [data-bar]`);
    if (!it || it.dataset.bar === 'gap' || e.button !== 0 || e.target.closest('input, select')) return;
    d = { it, id: it.dataset.bar, x0: e.clientX, y0: e.clientY, moved: false };
  };

  const move = e => {
    if (!d) return;
    const dx = e.clientX - d.x0, dy = e.clientY - d.y0;
    if (!d.moved && Math.hypot(dx, dy) < 8) return;
    if (!d.moved) {
      const b = bar(); if (!b) { d = null; return; }
      const br = b.getBoundingClientRect(), RH = mbarRowH(b), W = Math.max(120, b.clientWidth - MB_PAD_X * 2);
      const els = [...b.querySelectorAll(':scope > [data-bar]')].filter(el => el.dataset.bar !== 'gap' && !el.hidden);
      const snap = els.map(el => {
        const er = el.getBoundingClientRect();
        const x = Math.max(0, er.left - br.left - MB_PAD_X);
        const r = Math.max(0, Math.min(3, Math.round((er.top - br.top - MB_PAD_Y) / RH)));
        return { el, id: el.dataset.bar, x, r, w: er.width, h: er.height, saved: true };
      });
      const self = snap.find(s => s.id === d.id);
      if (!self) { d = null; return; }
      b.classList.add('sr-free', 'show-grid');
      for (const s of snap) {
        s.el.style.left = MB_PAD_X + s.x + 'px';
        s.el.style.top = MB_PAD_Y + s.r * RH + 'px';
      }
      b.style.setProperty('--mb-rh', RH + 'px');
      b.style.height = br.height + 'px';
      void b.offsetWidth;
      b.classList.add('mb-dragging');
      d.it.classList.add('dragging');
      const ghost = document.createElement('div');
      ghost.className = 'mb-ghost';
      b.appendChild(ghost);
      Object.assign(d, { moved: true, b, br, RH, W, snap, startX: self.x, startY: MB_PAD_Y + self.r * RH, w: self.w, h: self.h, ghost });
    }
    const curX = Math.max(-24, Math.min(d.W - d.w + 24, d.startX + dx));
    const curY = Math.max(0, Math.min(d.RH * 3 + MB_PAD_Y + 16, d.startY + dy));
    d.it.style.left = MB_PAD_X + curX + 'px';
    d.it.style.top = curY + 'px';
    applyPreview(curX, curY);
  };

  const up = () => {
    const g = d;
    if (!g) return;
    if (!g.moved) { d = null; return; }
    host.__noClick = true; setTimeout(() => host.__noClick = false, 60);
    const { W, snap, lastSolved } = g;
    const prevPos = mbarPos(cfg) || {};
    cleanup();
    if (lastSolved) {
      const pos = { ...prevPos };
      for (const s of snap) {
        const res = lastSolved.map.get(s.id); if (!res) continue;
        const centerFrac = (res.x + s.w / 2) / Math.max(1, W);
        const anchor = (res.x + s.w >= W - 18 || centerFrac >= 0.62) ? 'r' : 'l';
        const ox = anchor === 'r' ? Math.max(0, Math.round(W - (res.x + s.w))) : Math.max(0, Math.round(res.x));
        pos[s.id] = { v: 2, a: anchor, ox, r: res.r };
      }
      const set = mbSet(); if (set) { set[cfg.key + 'Last'] = g.id; set[cfg.key + 'Pos'] = pos; save(); }
    }
    rerender();
  };

  const key = e => {
    if (e.key === 'Escape' && d && d.moved) {
      e.preventDefault();
      cleanup();
      rerender();
    }
  };

  const refs = host.__mbRefs ||= {};
  if (!refs.hooked) {
    refs.hooked = true;
    window.addEventListener('pointermove', e => refs.move?.(e));
    window.addEventListener('pointerup', e => refs.up?.(e));
    window.addEventListener('keydown', e => refs.key?.(e));
  }
  refs.move = move; refs.up = up; refs.key = key;
  return { down };
}
const mbarReset = cfg => { const set = mbSet(); if (set) { delete set[cfg.key]; delete set[cfg.key + 'Pos']; delete set[cfg.key + 'Last']; save(); } };
