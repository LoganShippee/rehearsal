'use strict';
/* Scan & Fix: questions about riskier automatic repairs made while scanning a score.
   Each kind is asked once per song; answering "no" flags the first bar of each place. */

const SF_REPAIR_ASKS = {
  key: {
    kinds: ['key_signature', 'key_signature_stabilize'],
    answerKey: 'repair_key',
    group: 'adjacent',
    skipHint: sfRepairHasKeyHint,
    flag: 'We changed the key signature here. Check it against your score.',
    one: (model, p) => {
      const kw = sfRepairKeyWords(model?.parts?.[p.partIndex]?.measures?.[p.start]?.key?.fifths);
      return `${sfRepairWhere(model, p)}: we changed the key${kw && ` to ${kw}`}. OK?`;
    },
    many: (model, list) =>
      `We changed the key in ${list.length} places, from bar ${sfRepairBarNumber(model, list[0].start)}. OK?`
  },
  meter: {
    kinds: ['time_signature', 'time_signature_propagate', 'time_signature_infer'],
    answerKey: 'repair_meter',
    group: 'adjacent',
    skipHint: sfRepairHasMeterHint,
    flag: 'We changed the time signature here. Check it against your score.',
    one: (model, p) => {
      const tw = sfRepairTimeWords(model, p);
      return `${sfRepairWhere(model, p)}: we changed the time signature${tw && ` to ${tw}`}. OK?`;
    },
    many: (model, list) =>
      `We changed the time signature in ${list.length} places, from bar ${sfRepairBarNumber(model, list[0].start)}. OK?`
  },
  clef: {
    kinds: ['bass_octave_clef'],
    answerKey: 'repair_clef',
    group: 'adjacentPart',
    flag: 'We read this low-octave bass clef as a normal one. Check it against your score.',
    one: (model, p) =>
      `${sfRepairWhere(model, p)}: we took the 8 off the bass clef. OK?`,
    many: (model, list) =>
      `We took the 8 off bass clefs in ${list.length} places, from bar ${sfRepairBarNumber(model, list[0].start)}. OK?`
  },
  tuplet: {
    kinds: ['tuplet'],
    answerKey: 'repair_tuplet',
    group: 'bar',
    flag: 'We changed a triplet or duplet here so the bar adds up. Check the rhythm.',
    one: (model, p) =>
      `${sfRepairWhere(model, p)}: we changed a triplet or duplet. OK?`,
    many: (model, list) =>
      `We changed triplets or duplets in ${list.length} bars, from bar ${sfRepairBarNumber(model, list[0].start)}. OK?`
  }
};

const SF_REPAIR_KIND_MAP = Object.create(null);
for (const ask of Object.keys(SF_REPAIR_ASKS)) {
  for (const raw of SF_REPAIR_ASKS[ask].kinds) SF_REPAIR_KIND_MAP[raw] = ask;
}

const SF_REPAIR_DETAILS = {
  key_signature: { fallback: 'Key signature changed', format: sfRepairKeyDetail },
  key_signature_stabilize: { fallback: 'Key signature changed', format: sfRepairKeyDetail },
  time_signature: {
    fallback: 'Time signature changed',
    format: d => {
      const m = d.match(/(\d+\/\d+)\s*->\s*(\d+\/\d+)/);
      return m ? `Time signature changed from ${m[1]} to ${m[2]}` : '';
    }
  },
  time_signature_propagate: {
    fallback: 'Time signature changed',
    format: d => {
      const m = d.match(/(\d+\/\d+)\s+from\s+(\S.*)/i);
      return m ? `Time signature set to ${m[1]}, to match ${m[2].trim()}` : '';
    }
  },
  time_signature_infer: {
    fallback: 'Time signature changed',
    format: d => {
      const kept = d.match(/^Kept single meter\s+(\d+\/\d+)/i);
      if (kept) return `Time signature kept at ${kept[1]}`;
      const m = d.match(/(\d+\/\d+)/);
      return m ? `Time signature set to ${m[1]}` : '';
    }
  },
  bass_octave_clef: { fallback: 'Low-octave bass clef read as a normal bass clef' },
  tuplet: { fallback: 'Triplets or duplets changed so the bar adds up' },
  stray_layer_rest: { fallback: 'Stray rest removed' },
  measure_rest: { fallback: 'Whole-bar rest set to fill the bar' }
};

function sfRepairHasKeyHint(hints) {
  if (!hints || hints.keyFifths == null) return false;
  const raw = hints.keyFifths;
  if (typeof raw === 'string' && !/^\s*[+-]?\d+\s*$/.test(raw)) return false;
  if (typeof raw !== 'number' && typeof raw !== 'string') return false;
  const n = Number(raw);
  return Number.isInteger(n) && n >= -7 && n <= 7;
}

function sfRepairHasMeterHint(hints) {
  if (!hints) return false;
  if (hints.meterMode === 'single') return true;
  return typeof hints.timeSig === 'string' && /^\s*[1-9]\d*\/[1-9]\d*\s*$/.test(hints.timeSig);
}

// Resolve a repair record without guessing when a bar number is missing or unknown.
function sfRepairFindBar(parts, rec) {
  let partIndex = 0;
  if (rec.partName && rec.partName !== 'All parts') {
    const found = parts.findIndex(p => p && p.name === rec.partName);
    if (found >= 0) partIndex = found;
  }
  const measures = parts[partIndex]?.measures;
  if (!Array.isArray(measures) || !measures.length) return null;
  if (typeof rec.measureIndex === 'number' && Number.isInteger(rec.measureIndex) &&
      rec.measureIndex >= 0 && rec.measureIndex < measures.length) {
    return { partIndex, measureIndex: rec.measureIndex };
  }
  if (rec.measureNumber == null || rec.measureNumber === '') return null;
  const target = String(rec.measureNumber);
  const mi = measures.findIndex(m => m && m.number != null && m.number !== '' && String(m.number) === target);
  return mi >= 0 ? { partIndex, measureIndex: mi } : null;
}

const SF_REPAIR_GROUPERS = {
  adjacent(hits) {
    const byBar = new Map();
    for (const h of hits) {
      const prev = byBar.get(h.measureIndex);
      if (prev === undefined || h.partIndex < prev) byBar.set(h.measureIndex, h.partIndex);
    }
    const out = [];
    for (const bar of Array.from(byBar.keys()).sort((a, b) => a - b)) {
      const last = out[out.length - 1];
      if (last && bar === last.end + 1) last.end = bar;
      else out.push({ partIndex: byBar.get(bar), start: bar, end: bar });
    }
    return out;
  },
  adjacentPart(hits) {
    const byPart = new Map();
    for (const h of hits) {
      if (!byPart.has(h.partIndex)) byPart.set(h.partIndex, new Set());
      byPart.get(h.partIndex).add(h.measureIndex);
    }
    const out = [];
    for (const [partIndex, barSet] of byPart.entries()) {
      let run = null;
      for (const bar of Array.from(barSet).sort((a, b) => a - b)) {
        if (run && bar === run.end + 1) run.end = bar;
        else {
          run = { partIndex, start: bar, end: bar };
          out.push(run);
        }
      }
    }
    return out.sort((a, b) => a.start - b.start || a.partIndex - b.partIndex);
  },
  bar(hits) {
    const byBar = new Map();
    for (const h of hits) {
      const prev = byBar.get(h.measureIndex);
      if (prev === undefined || h.partIndex < prev) byBar.set(h.measureIndex, h.partIndex);
    }
    return Array.from(byBar.keys())
      .sort((a, b) => a - b)
      .map(bar => ({ partIndex: byBar.get(bar), start: bar, end: bar }));
  }
};

function sfRepairPlaces(model, hints) {
  const out = { key: [], meter: [], clef: [], tuplet: [] };
  const repairs = model?.autoRepairs;
  const parts = model?.parts;
  if (!Array.isArray(repairs) || !repairs.length || !Array.isArray(parts) || !parts.length) return out;
  const hits = { key: [], meter: [], clef: [], tuplet: [] };
  for (const rec of repairs) {
    if (!rec || typeof rec !== 'object') continue;
    const ask = SF_REPAIR_KIND_MAP[rec.kind];
    if (!ask) continue;
    const spec = SF_REPAIR_ASKS[ask];
    if (spec.skipHint && spec.skipHint(hints)) continue;
    const bar = sfRepairFindBar(parts, rec);
    if (bar) hits[ask].push(bar);
  }
  for (const ask of Object.keys(SF_REPAIR_ASKS)) {
    out[ask] = SF_REPAIR_GROUPERS[SF_REPAIR_ASKS[ask].group](hits[ask]);
  }
  return out;
}

function sfRepairBarNumber(model, index) {
  const m = model?.parts?.[0]?.measures?.[index];
  return m && m.number != null && m.number !== '' ? String(m.number) : String(index + 1);
}

// The bar comes first, so it still shows when a narrow window shortens the question.
function sfRepairWhere(model, place) {
  const a = sfRepairBarNumber(model, place.start);
  return place.start === place.end ? `Bar ${a}` : `Bars ${a}\u2013${sfRepairBarNumber(model, place.end)}`;
}

function sfRepairKeyWords(fifths) {
  if (typeof fifths !== 'number' || !Number.isInteger(fifths)) return '';
  if (fifths === 0) return 'no sharps or flats';
  if (fifths > 0) return fifths === 1 ? '1 sharp' : `${fifths} sharps`;
  return fifths === -1 ? '1 flat' : `${-fifths} flats`;
}

function sfRepairTimeWords(model, place) {
  const t = model?.parts?.[place.partIndex]?.measures?.[place.start]?.time;
  if (!t || !Number.isInteger(t.beats) || t.beats <= 0 || !Number.isInteger(t.beatType) || t.beatType <= 0) {
    return '';
  }
  return `${t.beats}/${t.beatType}`;
}

function sfRepairAskText(model, kind, places) {
  const spec = Object.prototype.hasOwnProperty.call(SF_REPAIR_ASKS, kind) ? SF_REPAIR_ASKS[kind] : null;
  if (!spec || !Array.isArray(places) || !places.length) return '';
  return places.length === 1 ? spec.one(model, places[0]) : spec.many(model, places);
}

function sfRepairNextAsk(places, answers) {
  if (!places) return undefined;
  return Object.keys(SF_REPAIR_ASKS).find(kind =>
    places[kind]?.length && !answers?.[SF_REPAIR_ASKS[kind].answerKey]
  );
}

function sfRepairFindings(model, hints, answers) {
  const kinds = Object.keys(SF_REPAIR_ASKS).filter(k => answers?.[SF_REPAIR_ASKS[k].answerKey] === 'no');
  if (!kinds.length) return [];
  const places = sfRepairPlaces(model, hints);
  return kinds.flatMap(kind => places[kind].map(p => ({
    rule: SF_REPAIR_ASKS[kind].answerKey,
    severity: 'medium',
    weight: 0.3,
    partIndex: p.partIndex,
    measureIndex: p.start,
    message: SF_REPAIR_ASKS[kind].flag
  })));
}

function sfRepairKeyDetail(detail) {
  const m = detail.match(/(-?\d+)\s*->\s*(-?\d+)/);
  if (!m) return '';
  const from = sfRepairKeyWords(Number(m[1]));
  const to = sfRepairKeyWords(Number(m[2]));
  return from && to ? `Key signature changed from ${from} to ${to}` : '';
}

function sfRepairDetail(repair) {
  if (!repair || typeof repair !== 'object') return 'Automatic fix';
  const entry = Object.prototype.hasOwnProperty.call(SF_REPAIR_DETAILS, repair.kind)
    ? SF_REPAIR_DETAILS[repair.kind] : null;
  if (!entry) return 'Automatic fix';
  const detail = typeof repair.detail === 'string' ? repair.detail : '';
  return (entry.format && entry.format(detail)) || entry.fallback;
}

// Render into the editor's question row only when no other question is showing.
function sfRepairRenderAsk(slot, opts) {
  if (!slot || slot.childElementCount !== 0 || !opts) return;
  const places = sfRepairPlaces(opts.model, opts.hints);
  const kind = sfRepairNextAsk(places, opts.answers);
  if (!kind) return;
  const list = places[kind];
  const text = sfRepairAskText(opts.model, kind, list);
  const esc = sfDefaultEsc(text);
  slot.hidden = false;
  slot.setAttribute('role', 'group');
  slot.setAttribute('aria-label', 'Question about this scan');
  slot.innerHTML = `<span class="sf-line-ask-text" title="${esc}">${esc}</span>
    <button type="button" class="sf-ebtn" data-sf-repair-answer="yes">Yes</button>
    <button type="button" class="sf-ebtn" data-sf-repair-answer="no">Flag it</button>
    <button type="button" class="sf-ebtn" data-sf-repair-show>Show me</button>`;
  const key = SF_REPAIR_ASKS[kind].answerKey;
  slot.querySelectorAll('[data-sf-repair-answer]').forEach(b => {
    b.onclick = () => opts.onAnswer(key, b.dataset.sfRepairAnswer);
  });
  const show = slot.querySelector('[data-sf-repair-show]');
  if (show) {
    show.onclick = () => {
      const cur = typeof opts.shown === 'function' ? opts.shown() : -1;
      opts.onShow((list.find(p => p.start > cur) || list[0]).start);
    };
  }
}

if (typeof window !== 'undefined') {
  Object.assign(window, {
    SF_REPAIR_ASKS,
    sfRepairPlaces,
    sfRepairAskText,
    sfRepairNextAsk,
    sfRepairFindings,
    sfRepairDetail,
    sfRepairRenderAsk
  });
}
