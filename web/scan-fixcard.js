'use strict';
/* Scan & Fix "Fix card": the bar-fixing panel shown for each problem while a scan runs.
   Plain helpers that read and edit one bar of a page model (from scan-model.js), plus the card's HTML.
   scan-ui.js owns the state and wires the clicks; nothing here touches the DOM.
     SfFix.voices(model, mi)            each voice in the bar with its beat total
     SfFix.suggestions(model, mi)       up to 3 one-click fixes for a bar that doesn't add up
     SfFix.edit(model, id, action, v)   change one note or rest (length, dot, rest/note, delete)
     SfFix.snapshotOp(model, mi)        the edited bar as a saved fix ("replace_measure")
     SfFix.applySnapshot(model, gi, op) puts that bar into the full score at bar gi
     SfFix.cardHtml(model, mi, selId)   the card's voices, suggestions and edit buttons */
var SfFix = globalThis.SfFix || (globalThis.SfFix = {});

(() => {
  const LENGTHS = [
    { type: 'whole', q: 4, name: 'whole' },
    { type: 'half', q: 2, name: 'half' },
    { type: 'quarter', q: 1, name: 'quarter' },
    { type: 'eighth', q: 0.5, name: 'eighth' },
    { type: '16th', q: 0.25, name: '16th' }
  ];
  const EPS = 0.01;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // A single written length (with at most one dot) for q quarter notes, or null.
  function lengthFor(q) {
    for (const L of LENGTHS) {
      if (Math.abs(L.q - q) < 1e-6) return { type: L.type, dots: 0, name: L.name };
      if (Math.abs(L.q * 1.5 - q) < 1e-6) return { type: L.type, dots: 1, name: 'dotted ' + L.name };
    }
    return null;
  }

  // Beats in the bar's own beat unit, written the way teachers say it: 2, 1½, ¾.
  function fmtBeats(q, beatType) {
    const b = q * (beatType || 4) / 4;
    const whole = Math.floor(b + 1e-6), frac = b - whole;
    const FR = [[0.25, '¼'], [0.5, '½'], [0.75, '¾']];
    const f = FR.find(([v]) => Math.abs(v - frac) < 0.02);
    if (frac < 0.02) return String(whole);
    if (f) return (whole ? whole : '') + f[1];
    return String(Math.round(b * 100) / 100);
  }
  const beatWord = (q, bt) => { const s = fmtBeats(q, bt); return s + (s === '1' ? ' beat' : ' beats'); };

  function partLabel(part, pi, staff, voice, multiStaff, multiVoice, multiPart) {
    let label = multiPart || multiStaff ? (part.name || 'Part ' + (pi + 1)) : 'This part';
    if (multiStaff) {
      const sl = typeof sfStaffDisplayLabel === 'function' ? sfStaffDisplayLabel(part, staff) : 'staff ' + staff;
      if (sl) label += ' (' + sl + ')';
    }
    if (multiVoice) label += ' · voice ' + voice;
    return label;
  }

  SfFix.voices = function (model, mi) {
    const ts = typeof sfGetEffectiveTimeSig === 'function' ? sfGetEffectiveTimeSig(model, mi) : { beats: 4, beatType: 4 };
    const expectedQ = ts.beats * 4 / ts.beatType;
    const parts = (model && model.parts) || [];
    const out = [];
    parts.forEach((part, pi) => {
      const m = part && part.measures && part.measures[mi];
      if (!m) return;
      const byKey = new Map();
      for (const s of sfSplitMeasureStreams(m.entries)) {
        for (const e of s.entries) {
          if ((e.kind !== 'note' && e.kind !== 'rest') || e.isGrace || e.isChord) continue;
          const staff = e.staff || s.staff || 1, voice = String(e.voice || s.voice || '1');
          const key = staff + ':' + voice;
          if (!byKey.has(key)) byKey.set(key, { partIndex: pi, staff, voice, items: [], sumQ: 0 });
          const v = byKey.get(key);
          v.items.push(e);
          v.sumQ += Number(e.durationQ) || 0;
        }
      }
      const list = [...byKey.values()];
      const staves = new Set(list.map(v => v.staff));
      for (const v of list) {
        const sameStaff = list.filter(o => o.staff === v.staff).length;
        const one = v.items.length === 1 ? v.items[0] : null;
        const wholeRest = !!(one && one.isRest && (one.measureRest || (one.type === 'whole' && !one.dots)));
        out.push(Object.assign(v, {
          label: partLabel(part, pi, v.staff, v.voice, staves.size > 1 || (part.staves || 1) > 1, sameStaff > 1, parts.length > 1),
          expectedQ,
          beatType: ts.beatType,
          diffQ: wholeRest ? 0 : v.sumQ - expectedQ,
          ok: wholeRest || Math.abs(v.sumQ - expectedQ) <= EPS
        }));
      }
    });
    return out;
  };

  // The written part of a voice's last item: a chord counts as its first note.
  const lastItem = v => v.items[v.items.length - 1];
  const kindWord = e => (e.isRest ? 'rest' : 'note');

  function appendRests(model, mi, v, q) {
    const part = model.parts[v.partIndex], measure = part.measures[mi];
    const divs = q * (measure.divisions || 1);
    if (Math.abs(divs - Math.round(divs)) > 1e-6) return false;
    const last = lastItem(v);
    let at = measure.entries.indexOf(last);
    if (at < 0) return false;
    while (measure.entries[at + 1] && measure.entries[at + 1].isChord) at++;
    const rests = sfDecomposeRestDivs(Math.round(divs), measure.divisions || 1);
    rests.forEach((r, k) => {
      const e = sfMakeEntry({
        kind: 'rest', partIndex: v.partIndex, measureIndex: mi, staff: v.staff, voice: v.voice,
        durationDivs: r.durationDivs, durationQ: r.durationQ, type: r.type, dots: r.dots
      });
      e.id = sfNextEntryId(v.partIndex, mi, measure);
      measure.entries.splice(at + 1 + k, 0, e);
    });
    sfRecalcMeasureOnsets(measure);
    return true;
  }

  function wholeBarRest(model, mi, v) {
    const measure = model.parts[v.partIndex].measures[mi];
    const [first, ...rest] = v.items;
    for (const e of rest) {
      const r = sfDeleteOrMakeRest(model, e.id, 'delete');
      if (!r.ok) return false;
    }
    const L = lengthFor(v.expectedQ);
    if (!L) return false;
    const res = sfEditDuration(model, first.id, L.type, L.dots > 0);
    if (res.ok) { res.entry.measureRest = true; sfRecalcMeasureOnsets(measure); }
    return res.ok;
  }

  SfFix.suggestions = function (model, mi) {
    const voices = SfFix.voices(model, mi);
    const bad = voices.filter(v => !v.ok);
    if (!bad.length) return [];
    // Fix the voice that is furthest off first; most bars have only one.
    const v = bad.slice().sort((a, b) => Math.abs(b.diffQ) - Math.abs(a.diffQ))[0];
    const vi = voices.indexOf(v);
    const last = lastItem(v);
    const out = [];
    const who = bad.length > 1 || voices.length > 1 ? v.label + ': ' : '';
    if (v.diffQ < 0) {
      const missing = -v.diffQ;
      const longer = !last.timeModification && lengthFor((Number(last.durationQ) || 0) + missing);
      if (longer) out.push({ id: `longer-${vi}`, label: `${who}Make the last ${kindWord(last)} a ${longer.name}`, run: m => sfEditDuration(m, last.id, longer.type, longer.dots > 0).ok });
      const single = lengthFor(missing);
      out.push({ id: `rest-${vi}`, label: `${who}Add ${single ? 'a ' + single.name + ' rest' : 'rests for the missing ' + beatWord(missing, v.beatType)} at the end`, run: m => appendRests(m, mi, SfFix.voices(m, mi)[vi], missing) });
      if (v.items.every(e => e.isRest) && lengthFor(v.expectedQ)) {
        out.push({ id: `wrest-${vi}`, label: `${who}Make it one whole-bar rest`, run: m => wholeBarRest(m, mi, SfFix.voices(m, mi)[vi]) });
      }
    } else {
      const extra = v.diffQ;
      const lastQ = Number(last.durationQ) || 0;
      if (last.isRest && Math.abs(lastQ - extra) < 1e-6) {
        out.push({ id: `delrest-${vi}`, label: `${who}Delete the last rest`, run: m => sfDeleteOrMakeRest(m, last.id, 'delete').ok });
      }
      const shorter = !last.timeModification && lastQ - extra > 1e-6 && lengthFor(lastQ - extra);
      if (shorter) out.push({ id: `shorter-${vi}`, label: `${who}Make the last ${kindWord(last)} a ${shorter.name}`, run: m => sfEditDuration(m, last.id, shorter.type, shorter.dots > 0).ok });
    }
    // Every voice off by the same amount usually means the meter changed (or a pickup bar).
    const sameSum = bad.length === voices.length && voices.every(o => Math.abs(o.sumQ - v.sumQ) < EPS);
    const n = v.sumQ * v.beatType / 4;
    if (sameSum && n >= 1 && n <= 12 && Math.abs(n - Math.round(n)) < 1e-6) {
      out.push({ id: `meter-${vi}`, label: `Change this bar to ${Math.round(n)}/${v.beatType}`, meter: `${Math.round(n)}/${v.beatType}` });
    }
    return out.slice(0, 3);
  };

  // One note or rest edit. Returns true when the bar changed.
  SfFix.edit = function (model, id, action, value) {
    const found = sfFindEntry(model, id);
    if (!found) return false;
    const e = found.entry;
    if (action === 'len') {
      const L = LENGTHS.find(x => x.type === value);
      return !!L && sfEditDuration(model, id, L.type, false).changed;
    }
    if (action === 'dot') return sfToggleDot(model, id).changed;
    if (action === 'rest') return e.isRest ? sfRestToNote(model, id).changed : sfDeleteOrMakeRest(model, id, 'rest').changed;
    if (action === 'delete') return sfDeleteOrMakeRest(model, id, 'delete').changed;
    return false;
  };

  // The whole edited bar, every part, so note edits made on the page copy replay onto the full score.
  SfFix.snapshotOp = function (model, mi) {
    return {
      op: 'replace_measure',
      localMeasureIndex: mi,
      parts: (model.parts || []).map(p => {
        const m = p.measures && p.measures[mi];
        return m ? { divisions: m.divisions, entries: JSON.parse(JSON.stringify(m.entries)) } : null;
      })
    };
  };

  SfFix.applySnapshot = function (model, gi, op) {
    const parts = (model && model.parts) || [];
    if (!op || !Array.isArray(op.parts) || op.parts.length !== parts.length) return false;
    let changed = false;
    parts.forEach((p, pi) => {
      const src = op.parts[pi], m = p.measures && p.measures[gi];
      if (!src || !m) return;
      m.divisions = src.divisions;
      // Fresh ids in the full score's numbering so they can't clash with other bars.
      m.entries = src.entries.map((e, k) => Object.assign(JSON.parse(JSON.stringify(e)), {
        id: e.id ? `p${pi}_m${gi}_e${k}` : e.id, partIndex: pi, measureIndex: gi
      }));
      sfRecalcMeasureOnsets(m);
      changed = true;
    });
    return changed;
  };

  // ---------- Card HTML
  const PITCH_ALTER = { '-2': '𝄫', '-1': '♭', '1': '♯', '2': '𝄪' };
  const itemName = e => (e.isRest ? 'rest' : (e.step || '?') + (PITCH_ALTER[String(e.alter || 0)] || ''));

  // A small drawn note or rest for a length (Bravura shapes from notation-glyphs.js when it has loaded).
  function lenIcon(type, dots, isRest) {
    if (!globalThis.WS || typeof WS.glyph !== 'function') {
      const L = LENGTHS.find(x => x.type === type);
      return esc((L ? L.name : type) + (dots ? '.' : ''));
    }
    const sp = 5, x = 4;
    let body;
    if (isRest) {
      const name = { whole: 'restWhole', half: 'restHalf', quarter: 'restQuarter', eighth: 'rest8th', '16th': 'rest16th' }[type] || 'restQuarter';
      body = WS.glyph(name, x, type === 'whole' ? 14 : 19, sp);
    } else {
      const head = type === 'whole' ? 'noteheadWhole' : type === 'half' ? 'noteheadHalf' : 'noteheadBlack';
      const y = 26, hw = WS.GLYPH_W[head] * sp;
      body = WS.glyph(head, x, y, sp);
      if (type !== 'whole') {
        body += `<line x1="${x + hw - 0.6}" y1="${y - 0.5}" x2="${x + hw - 0.6}" y2="${y - 17}" stroke="currentColor" stroke-width="1.1"/>`;
        if (type === 'eighth' || type === '16th') body += WS.glyph(type === 'eighth' ? 'flag8thUp' : 'flag16thUp', x + hw - 1.2, y - 17, sp);
      }
    }
    if (dots) body += `<circle cx="${x + 12}" cy="${isRest ? 17 : 25}" r="1.3" fill="currentColor"/>`;
    return `<svg class="sf-fx-ico" viewBox="0 0 20 32" width="15" height="24" aria-hidden="true">${body}</svg>`;
  }

  SfFix.cardHtml = function (model, mi, selId) {
    if (globalThis.loadOnce && !(globalThis.WS && WS.glyph)) loadOnce('notation-glyphs.js').catch(() => {});
    const voices = SfFix.voices(model, mi);
    const bad = voices.filter(v => !v.ok);
    const sugg = SfFix.suggestions(model, mi);
    const sel = selId ? sfFindEntry(model, selId) : null;
    const selE = sel && (sel.entry.kind === 'note' || sel.entry.kind === 'rest') ? sel.entry : null;

    const voiceRow = v => `<div class="sf-fx-voice">
        <div class="sf-fx-vhead"><span class="sf-fx-vname">${esc(v.label)}</span>
          <span class="sf-fx-beats ${v.ok ? 'ok' : ''}">${v.ok ? '' : fmtBeats(v.sumQ, v.beatType) + ' of '}${fmtBeats(v.expectedQ, v.beatType)} beats${v.ok ? ' ✓' : ''}</span></div>
        <div class="sf-fx-chips">${v.items.map(e => {
          const t = e.type || 'quarter';
          return `<button type="button" class="sf-fx-chip ${selE && selE.id === e.id ? 'on' : ''} ${e.isRest ? 'rest' : ''}" data-sf-fx-sel="${esc(e.id)}" title="Select this ${kindWord(e)}">${lenIcon(t, e.dots, e.isRest)}<span>${esc(itemName(e))}</span></button>`;
        }).join('')}</div></div>`;

    const others = voices.filter(v => v.ok);
    const status = bad.length
      ? `<p class="sf-fx-status">${bad.length === 1
        ? `${esc(bad[0].label === 'This part' ? 'This bar' : bad[0].label)} adds up to ${fmtBeats(bad[0].sumQ, bad[0].beatType)} beats. It needs ${fmtBeats(bad[0].expectedQ, bad[0].beatType)}.`
        : `${bad.length} parts in this bar don't add up.`}</p>`
      : (voices.length ? `<p class="sf-fx-status ok">Every part in this bar adds up.</p>` : '');

    const L = selE ? LENGTHS.find(x => x.type === selE.type) : null;
    const dis = selE ? '' : 'disabled';
    const editRow = `<div class="sf-fx-edit" role="group" aria-label="Change the selected note or rest">
        ${LENGTHS.map(x => `<button type="button" class="sf-btn sf-fx-len ${L && L.type === x.type && !selE.dots ? 'on' : ''}" data-sf-fx-act="len" data-sf-fx-val="${x.type}" title="${x.name[0].toUpperCase() + x.name.slice(1)}" aria-label="${x.name}" ${dis}>${lenIcon(x.type, 0, !!(selE && selE.isRest))}</button>`).join('')}
        <button type="button" class="sf-btn ${selE && selE.dots ? 'on' : ''}" data-sf-fx-act="dot" title="Add or remove a dot" ${dis}>Dot</button>
        <button type="button" class="sf-btn" data-sf-fx-act="rest" ${dis}>${selE && selE.isRest ? 'Make note' : 'Make rest'}</button>
        <button type="button" class="sf-btn" data-sf-fx-act="delete" ${dis}>Delete</button>
      </div>`;

    return `${status}
      ${sugg.length ? `<div class="sf-fx-sugg">${sugg.map((s, i) => `<button type="button" class="sf-btn ${i === 0 ? 'best' : ''}" data-sf-fx-sugg="${esc(s.id)}">${esc(s.label)}</button>`).join('')}</div>` : ''}
      <div class="sf-fx-notes">
        <div class="sf-fx-hint">${selE ? `Selected: ${esc(itemName(selE))}. Pick a new length, or make it a ${selE.isRest ? 'note' : 'rest'}.` : (sugg.length ? 'Or click a note or rest to change it yourself.' : 'Click a note or rest to change it.')}</div>
        ${bad.map(voiceRow).join('')}
        ${others.length ? (bad.length
          ? `<details class="sf-fx-others"><summary>Other parts (${others.length})</summary>${others.map(voiceRow).join('')}</details>`
          : others.map(voiceRow).join('')) : ''}
        ${editRow}
      </div>`;
  };
})();
