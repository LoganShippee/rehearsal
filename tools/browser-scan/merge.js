import { planLines, instrumentLayout, barSlots, sortedLineInfo, writeFullAttributes,
  attributesByBar, checkPlacement } from './merge-lines.js';

export const children = (el, tag) => Array.from(el?.children ?? []).filter(child => !tag || child.tagName === tag);
export const child = (el, tag) => children(el, tag)[0];
export const value = (el, tag) => child(el, tag)?.textContent ?? '';
const digits = text => /^\d+$/.test(text);
const copy = el => el.cloneNode(true);
export const slotsOf = (layout, grand) => layout.flatMap((g, i) => g === grand ? [i] : []);
export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export const maxBy = (items, score) => items.reduce((best, item) =>
  best === undefined || score(item) > score(best) ? item : best, undefined);
export function add(parent, tag, text, attrs = {}) {
  const node = parent.ownerDocument.createElement(tag);
  for (const [key, val] of Object.entries(attrs)) node.setAttribute(key, val);
  if (text != null) node.textContent = text;
  parent.append(node);
  return node;
}

function scanHints(raw) {
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw); } catch { raw = null; }
  }
  const mode = (key, allowed) => {
    const val = String(raw?.[key] || 'auto').trim().toLowerCase();
    return allowed.includes(val) ? val : 'auto';
  };
  const count = raw?.voiceCount;
  const number = typeof count === 'number' || typeof count === 'boolean' ? Math.trunc(count) :
    /^[+-]?\d+$/.test(String(count).trim()) ? Number(count) : NaN;
  return {
    setup: mode('setup', ['choir-piano', 'choir-acappella', 'single-part', 'piano-solo']),
    voiceCount: number >= 1 && number <= 8 ? number : null,
    keyMode: mode('keyMode', ['single', 'changes']),
    meterMode: mode('meterMode', ['single', 'changes']),
    otherLines: mode('otherLines', ['none', 'instrument', 'percussion', 'both'])
  };
}

const treble = ['1', 'G', '2', ''];
const bass = ['2', 'F', '4', ''];

function readPage(xml) {
  const root = new DOMParser().parseFromString(xml, 'application/xml').documentElement;
  if (root.localName === 'parsererror' || root.getElementsByTagName('parsererror').length) {
    throw new Error('Could not read scanned page MusicXML.');
  }
  const parts = children(root, 'part').map((el, index) => {
    const measures = children(el, 'measure');
    const attrs = measures.flatMap(m => children(m, 'attributes'));
    const twoOrMore = text => digits(text.trim()) && Number(text) >= 2;
    const grand = attrs.some(a => twoOrMore(value(a, 'staves'))) ||
      measures.some(m => children(m, 'note').some(n => twoOrMore(value(n, 'staff'))));
    const first = attrs.find(a => child(a, 'clef'));
    const clefs = first ? children(first, 'clef').map(c => [
      c.getAttribute('number') || '1', (value(c, 'sign') || 'G').trim().toUpperCase(),
      value(c, 'line').trim(), value(c, 'clef-octave-change').trim()
    ]) : [treble];
    return { index, grand, clefs, primary: clefs[0][1], measures };
  });
  return { root, parts };
}

export const braceMissed = parts => parts.length >= 2 && parts.slice(-2).every(
  (part, i) => !part.grand && part.primary === ['G', 'F'][i]);
export const hasNotes = part => part.measures.some(m => children(m, 'note').some(
  n => child(n, 'pitch') || child(n, 'unpitched')));

function dropQuiet(parts, keep) {
  const quiet = parts.filter(p => !hasNotes(p)).reverse().slice(0, Math.max(0, parts.length - keep));
  return parts.filter(p => !quiet.includes(p));
}

function sungSingles(parts, piano) {
  let singles = parts.filter(p => !p.grand);
  if (piano && singles.length === parts.length && braceMissed(parts)) singles = singles.slice(0, -2);
  return singles.filter(hasNotes);
}

const flags = (count, grand) => Array(count).fill(grand);
export function hintedLayout(pages, { setup, voiceCount }) {
  if (setup === 'piano-solo') return [true];
  if (setup === 'single-part') return [false];
  if (voiceCount && setup === 'choir-piano') return [...flags(voiceCount, false), true];
  if (voiceCount && setup === 'choir-acappella') return flags(voiceCount, false);
  let grands = Math.max(0, ...pages.map(({ parts }) => parts.filter(p => p.grand).length));
  if (setup === 'choir-acappella') grands = 0;
  if (setup === 'choir-piano') grands = 1;
  if (!grands) return flags(Math.max(1, ...pages.map(({ parts }) => parts.filter(p => !p.grand).length)), false);
  let above = 0, below = 0;
  for (const { parts } of pages) {
    const first = parts.findIndex(p => p.grand);
    if (first >= 0) {
      above = Math.max(above, first);
      below = Math.max(below, parts.length - 1 - parts.map(p => p.grand).lastIndexOf(true));
    } else if (braceMissed(parts)) {
      above = Math.max(above, parts.length - 2);
    }
  }
  return [...flags(above, false), ...flags(grands, true), ...flags(setup === 'choir-piano' ? 0 : below, false)];
}

export function masterLayout(pages, hints) {
  const layout = hintedLayout(pages, hints);
  const piano = layout.includes(true);
  const singles = Math.max(0, ...pages.map(({ parts }) => sungSingles(parts, piano).length));
  const grands = Math.max(0, ...pages.map(({ parts }) => parts.filter(p => p.grand && hasNotes(p)).length));
  const newSingles = Math.max(0, singles - slotsOf(layout, false).length);
  const newGrands = Math.max(0, grands - slotsOf(layout, true).length);
  let at = piano ? layout.indexOf(true) : layout.length;
  if (hints.setup === 'piano-solo') {
    const sides = new Set(pages.flatMap(({ parts }) => parts.filter(p => p.grand).flatMap(g =>
      parts.filter(p => !p.grand && hasNotes(p)).map(p => p.index > g.index))));
    if (sides.size === 1 && sides.has(true)) at = layout.length;
  }
  layout.splice(at, 0, ...flags(newSingles, false));
  layout.splice(layout.includes(true) ? layout.lastIndexOf(true) + 1 : layout.length, 0, ...flags(newGrands, true));
  return layout;
}

export function alignSingles(parts, slots, clefs) {
  if (parts.length >= slots.length) {
    return new Map(dropQuiet(parts, slots.length).slice(0, slots.length).map((p, i) => [p.index, slots[i]]));
  }
  const map = new Map();
  const free = new Set(slots);
  const match = (part, fallback) => {
    const slot = [...free].find(s => clefs[s] === part.primary) ?? (fallback ? free.values().next().value : undefined);
    if (slot !== undefined) {
      map.set(part.index, slot);
      free.delete(slot);
    }
  };
  // Claim bass and other less common clefs before filling the treble slots.
  for (const part of parts) if (part.primary !== 'G') match(part, false);
  for (const part of parts) if (!map.has(part.index)) match(part, true);
  return map;
}

export function slotClefs(pages, layout) {
  const votes = layout.map(() => new Map());
  const full = pages.filter(({ parts }) => same(parts.map(p => p.grand), layout));
  for (const { parts } of full.length ? full : pages) {
    for (const grand of [false, true]) {
      const slots = slotsOf(layout, grand);
      parts.filter(p => p.grand === grand).slice(0, slots.length).forEach((p, i) => {
        const counts = votes[slots[i]];
        const key = JSON.stringify(p.clefs);
        counts.set(key, (counts.get(key) ?? 0) + 1);
      });
    }
  }
  return votes.map((counts, i) => counts.size ? JSON.parse(maxBy([...counts.keys()], k => counts.get(k))) :
    layout[i] ? [treble, bass] : [treble]);
}

function makeClef(parent, number, sign, line, octave) {
  const clef = add(parent, 'clef', null, number ? { number } : {});
  add(clef, 'sign', sign || 'G');
  add(clef, 'line', line || ({ F: '4', C: '3' }[sign?.toUpperCase()] ?? '2'));
  if (octave) add(clef, 'clef-octave-change', octave);
}

function divisions(measure, fallback) {
  return children(measure, 'attributes').map(a => value(a, 'divisions').trim())
    .map(t => digits(t) ? Number(t) : 0).find(n => n > 0) ?? fallback;
}

function scale(measure, factor) {
  if (factor === 1) return;
  for (const el of children(measure)) {
    const node = el.tagName === 'attributes' ? child(el, 'divisions') :
      ['note', 'backup', 'forward'].includes(el.tagName) ? child(el, 'duration') : null;
    if (node && digits(node.textContent.trim())) node.textContent = Number(node.textContent) * factor;
  }
}

function commonDivisions(a, b) {
  let x = a, y = b;
  while (y) [x, y] = [y, x % y];
  return a / x * b;
}

function primaryDuration(measure) {
  const voice = n => (value(n, 'voice') || '1').trim();
  const voices = children(measure, 'note').filter(n => !child(n, 'chord')).map(voice);
  const target = voices.includes('1') ? '1' : voices[0] ?? '1';
  let position = 0, max = 0, last = 0;
  for (const el of children(measure)) {
    const raw = value(el, 'duration').trim();
    const duration = digits(raw) ? Number(raw) : 0;
    if (el.tagName === 'note' && !child(el, 'chord') && voice(el) === target) {
      last = duration;
      position += duration;
    } else if (el.tagName === 'forward') position += duration;
    else if (el.tagName === 'backup') position = Math.max(0, position - duration);
    max = Math.max(max, position);
  }
  return Math.max(max, last);
}

function joinAttributes(measure, upper, lower, bar, common) {
  const sources = [child(upper, 'attributes'), child(lower, 'attributes')];
  if (bar && !sources.some(Boolean)) return;
  const out = add(measure, 'attributes');
  for (const tag of ['divisions', 'key', 'time']) {
    const el = sources.map(src => child(src, tag)).find(Boolean);
    if (el && tag === 'divisions') add(out, tag, el.textContent);
    else if (el) out.append(copy(el));
    else if (!bar && tag === 'divisions') add(out, tag, common);
  }
  if (!bar) {
    add(out, 'staves', 2);
    sources.forEach((src, i) => {
      const clef = child(src, 'clef');
      if (clef) {
        const moved = copy(clef);
        moved.setAttribute('number', i + 1);
        out.append(moved);
      } else makeClef(out, ...(i ? bass : treble));
    });
  }
}

function setChild(parent, tag, text) {
  const el = child(parent, tag) ?? add(parent, tag);
  el.textContent = text;
}

function stripScanComments(root) {
  // Position comments guide line sorting but are absent from the Mac output.
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_COMMENT | NodeFilter.SHOW_PROCESSING_INSTRUCTION);
  const discard = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) discard.push(node);
  for (const node of discard) node.remove();
}

function joinGrand(doc, upper, lower) {
  let topDiv = 1, bottomDiv = 1;
  const count = Math.max(upper.measures.length, lower.measures.length);
  const measures = Array.from({ length: count }, (_, bar) => {
    const top = upper.measures[bar]?.cloneNode(true);
    const bottom = lower.measures[bar]?.cloneNode(true);
    topDiv = divisions(top, topDiv);
    bottomDiv = divisions(bottom, bottomDiv);
    const common = commonDivisions(topDiv, bottomDiv);
    scale(top, common / topDiv);
    scale(bottom, common / bottomDiv);
    const out = doc.createElement('measure');
    out.setAttribute('number', (top ?? bottom).getAttribute('number') || bar + 1);
    joinAttributes(out, top, bottom, bar, common);
    const rewind = primaryDuration(top);
    for (const el of children(top)) {
      if (el.tagName === 'attributes') continue;
      if (el.tagName === 'note') setChild(el, 'staff', '1');
      out.append(el);
    }
    if (bottom && rewind) add(add(out, 'backup'), 'duration', rewind);
    for (const el of children(bottom)) {
      if (['attributes', 'barline'].includes(el.tagName)) continue;
      if (el.tagName === 'note') {
        const voice = (value(el, 'voice') || '1').trim();
        setChild(el, 'voice', digits(voice) ? Number(voice) + 4 : 5);
        setChild(el, 'staff', '2');
      }
      out.append(el);
    }
    return out;
  });
  return { ...upper, measures, grand: true, primary: 'G', clefs: [treble, bass] };
}

const attributeTags = ['divisions', 'key', 'time', 'staves', 'clef'];
function attributeValues(attrs, tag) {
  if (tag === 'clef') {
    const clefs = children(attrs, tag);
    if (!clefs.length) return undefined;
    const map = Object.fromEntries(clefs.map(c => [c.getAttribute('number') || '1',
      ['sign', 'line', 'clef-octave-change'].map(field => value(c, field).trim())]));
    return Object.keys(map).sort().map(key => [key, map[key]]);
  }
  const el = child(attrs, tag);
  if (!el) return undefined;
  if (tag === 'key' || tag === 'time') return children(el).map(c => [c.tagName, c.textContent.trim()]);
  return el.textContent.trim();
}

function stripAttributes(measure, state) {
  for (const attrs of children(measure, 'attributes')) {
    for (const tag of attributeTags) {
      if (!same(attributeValues(attrs, tag), state[tag])) continue;
      for (const el of tag === 'clef' ? children(attrs, tag) : children(attrs, tag).slice(0, 1)) el.remove();
    }
    if (!attrs.children.length && !attrs.attributes.length) attrs.remove();
  }
}

function updateAttributes(measure, state) {
  for (const attrs of children(measure, 'attributes')) {
    for (const tag of attributeTags) {
      const current = attributeValues(attrs, tag);
      if (current) state[tag] = current;
    }
  }
}

function templatesFor(measures) {
  let div = '1', key, time;
  return measures.map(measure => {
    for (const attrs of children(measure, 'attributes')) {
      div = value(attrs, 'divisions').trim() || div;
      key = child(attrs, 'key') ?? key;
      time = child(attrs, 'time') ?? time;
    }
    return [div, key, time];
  });
}

// Python rounds exact halves to the nearest even integer.
export function roundEven(n) {
  const low = Math.floor(n);
  return n - low === 0.5 ? low + low % 2 : Math.round(n);
}

function restMeasure(doc, number, grand, clefs, [div, key, time]) {
  const measure = doc.createElement('measure');
  measure.setAttribute('number', number);
  if (number === 1 || key || time) {
    const attrs = add(measure, 'attributes');
    if (number === 1) add(attrs, 'divisions', div);
    for (const el of [key, time]) if (el) attrs.append(copy(el));
    if (number === 1) {
      if (grand) add(attrs, 'staves', 2);
      for (const [num, ...info] of clefs) makeClef(attrs, grand ? num : '', ...info);
    }
  }
  const positive = (text, fallback) => digits(text) && Number(text) > 0 ? Number(text) : fallback;
  const beats = positive(value(time, 'beats').trim(), 4);
  const beatType = positive(value(time, 'beat-type').trim(), 4);
  const duration = Math.max(1, roundEven(positive(div, 1) * beats * (4 / beatType)));
  for (let staff = 1; staff <= (grand ? 2 : 1); staff++) {
    if (staff === 2) add(add(measure, 'backup'), 'duration', duration);
    const note = add(measure, 'note');
    add(note, 'rest', null, { measure: 'yes' });
    add(note, 'duration', duration);
    add(note, 'voice', staff === 1 ? 1 : 5);
    if (grand) add(note, 'staff', staff);
  }
  return measure;
}

function partList(root, layout, instruments) {
  const list = add(root, 'part-list');
  const grandCount = slotsOf(layout, true).length;
  const voiceCount = layout.length - grandCount - instruments.size;
  let grandNumber = 0, voiceNumber = 0;
  layout.forEach((grand, slot) => {
    const pid = `P${slot + 1}`, iid = `${pid}-I1`;
    const instrument = instruments.get(slot);
    let name, sound, program;
    if (instrument) ({ name, sound, program } = instrument);
    else if (grand) [name, sound, program] = [grandCount === 1 ? 'Piano' : `Piano ${++grandNumber}`, 'keyboard.piano', 1];
    else [name, sound, program] = [voiceCount === 1 ? 'Voice' : `Voice ${++voiceNumber}`, 'voice', 54];
    const part = add(list, 'score-part', null, { id: pid });
    add(part, 'part-name', name);
    const score = add(part, 'score-instrument', null, { id: iid });
    add(score, 'instrument-name', name);
    add(score, 'instrument-sound', sound);
    const midi = add(part, 'midi-instrument', null, { id: iid });
    add(midi, 'midi-channel', instrument?.percussion ? 10 : slot + 1);
    add(midi, 'midi-program', program);
    add(midi, 'volume', 100);
    add(midi, 'pan', 0);
  });
}

function outputRoot(first, layout, instruments, sorted) {
  const root = first.ownerDocument.implementation.createDocument(null, 'score-partwise').documentElement;
  root.setAttribute('version', first.getAttribute('version') || '4.0');
  for (const tag of ['work', 'identification', 'defaults']) {
    const el = child(first, tag);
    if (el) root.append(copy(el));
  }
  if (sorted) {
    let id = child(root, 'identification');
    if (!id) {
      id = root.ownerDocument.createElement('identification');
      root.insertBefore(id, root.children[child(root, 'work') ? 1 : 0] ?? null);
    }
    const fields = child(id, 'miscellaneous') ?? add(id, 'miscellaneous');
    add(fields, 'miscellaneous-field', '[]', { name: 'rehearsal-lines' });
  }
  partList(root, layout, instruments);
  return root;
}

function mapPage(raw, doc, hinted, grandSlots, voiceSlots, primary) {
  const brace = hinted.includes(true) && !raw.some(p => p.grand) && braceMissed(raw);
  const parts = brace ? [...raw.slice(0, -2), joinGrand(doc, raw.at(-2), raw.at(-1))] : raw;
  const grands = dropQuiet(parts.filter(p => p.grand), grandSlots.length);
  const slots = grandSlots.length > slotsOf(hinted, true).length && grands.length ?
    grandSlots.slice(-grands.length) : grandSlots;
  const byIndex = new Map(parts.map(p => [p.index, p]));
  const pageMap = new Map();
  const bySlot = new Map();
  for (const [i, p] of grands.slice(0, slots.length).entries()) {
    pageMap.set(p.index, slots[i]);
    bySlot.set(slots[i], p);
    if (brace) pageMap.set(raw.at(-1).index, slots[i]);
  }
  const singles = alignSingles(parts.filter(p => !p.grand), voiceSlots, primary);
  for (const [index, slot] of singles) {
    pageMap.set(index, slot);
    bySlot.set(slot, byIndex.get(index));
  }
  return { parts, pageMap, byIndex, bySlot };
}

function appendPage({ out, grand, clefs, state, slot, index, offset }, page, templates, bars, full, sorted) {
  let source = page.bySlot.get(slot);
  const doc = out.ownerDocument;
  for (const [bar, template] of templates.entries()) {
    let newLine = false;
    if (bars?.length) {
      const last = bar ? source : undefined;
      const found = [...bars[bar]].find(([i, s]) => s === slot && page.byIndex.has(i));
      source = found ? page.byIndex.get(found[0]) : undefined;
      newLine = source !== last;
    }
    const number = offset + bar + 1;
    const boundary = index > 0 && bar === 0;
    let measure;
    if (source?.measures[bar]) {
      measure = copy(source.measures[bar]);
      measure.setAttribute('number', number);
      if (newLine) writeFullAttributes(measure, full.get(source.index)[bar]);
      if (boundary || (newLine && number > 1)) stripAttributes(measure, state);
    } else {
      measure = restMeasure(doc, number, grand, clefs, template);
      // The Mac plain merge gives later rests the reference duration without writing new divisions.
      if (sorted && number > 1) {
        const div = doc.createElement('divisions');
        div.textContent = template[0];
        writeFullAttributes(measure, [div]);
      }
      if (boundary || (sorted && number > 1)) stripAttributes(measure, state);
    }
    out.append(measure);
    updateAttributes(measure, state);
  }
}

function merge(pages, hints, plan, words, rows) {
  const [layout, clefs, instruments] = plan ? instrumentLayout(plan, pages, hints) : (() => {
    const layout = masterLayout(pages, hints);
    return [layout, slotClefs(pages, layout), new Map()];
  })();
  const primary = clefs.map(c => c[0][1]);
  const hinted = hintedLayout(pages, hints);
  const grandSlots = slotsOf(layout, true);
  const voiceSlots = slotsOf(layout, false).filter(i => !instruments.has(i));
  const root = outputRoot(pages[0].root, layout, instruments, Boolean(plan));
  const outputs = layout.map((grand, slot) => ({
    out: add(root, 'part', null, { id: `P${slot + 1}` }), grand, slot, clefs: clefs[slot], state: {}
  }));
  const pageMaps = [], measureCounts = [], barMaps = [];
  let offset = 0;
  for (const [index, { parts: raw }] of pages.entries()) {
    const page = mapPage(raw, root.ownerDocument, hinted, grandSlots, voiceSlots, primary);
    const bars = barSlots(plan?.[index], page, voiceSlots, primary, instruments);
    barMaps.push(bars);
    // The page map describes the first use of a line that changes roles later.
    for (const slots of (bars ?? []).slice().reverse()) {
      for (const [i, s] of slots) page.pageMap.set(i, s);
    }
    pageMaps.push(page.pageMap);
    if (plan) checkPlacement(page, bars, layout.length);
    const ref = maxBy(page.parts, p => p.measures.length);
    const templates = templatesFor(ref?.measures ?? []);
    measureCounts.push(templates.length);
    const full = bars?.length ? new Map(page.parts.map(p => [p.index, attributesByBar(p.measures)])) : null;
    for (const out of outputs) appendPage({ ...out, index, offset }, page, templates, bars, full, Boolean(plan));
    offset += templates.length;
  }
  stripScanComments(root);
  return {
    xml: new XMLSerializer().serializeToString(root),
    partMaps: pageMaps.map(map => Object.fromEntries(map)),
    measureCounts,
    lineInfo: plan ? sortedLineInfo(plan, pages, pageMaps, barMaps, words, rows, measureCounts, voiceSlots, instruments) : {}
  };
}

function lineCheck(pages, hints, plan, numbers) {
  if (!hints.voiceCount) return null;
  const piano = hintedLayout(pages, hints).includes(true);
  const found = pages.map(({ parts }, index) => ({
    page: numbers[index],
    found: plan?.[index] ? Math.max(0, ...plan[index].map(system => system.lines.filter(line =>
      line.role === 'voice' && hasNotes({ measures: parts[line.part].measures.slice(system.start, system.end) })).length)) :
      sungSingles(parts, piano).length
  }));
  const most = Math.max(...found.map(p => p.found));
  const asked = hints.voiceCount;
  return most === asked ? null : { asked, found: most, pages: found.filter(p => p.found > asked || most < asked) };
}

/**
 * Join HOMR MusicXML strings in input order. Use null for a skipped page.
 * Options align with the original array, including skipped pages. pageWords entries
 * are {page, ocr: {width, height, lines: [{tokens: [{text, box: [x,y,w,h]}]}]}, staffs}.
 * staffRows entries can override staffs (normalized HOMR text) with pixel rows
 * {index, grand, x0, x1, y, top, bottom, height}. Maps use zero-based part indexes.
 */
export function mergePages(pageXmls, { hints, pageWords, staffRows, pageNums } = {}) {
  const norm = scanHints(hints);
  const present = pageXmls.flatMap((xml, i) => xml ? [i] : []);
  if (!present.length) return { xml: null, partMaps: [], measureCounts: [], lineInfo: {} };
  const pages = present.map(i => readPage(pageXmls[i]));
  const aligned = array => array?.length === pageXmls.length ? present.map(i => array[i]) : null;
  const words = aligned(pageWords)?.map(w => w ?? {});
  const rows = aligned(staffRows);
  const numbers = aligned(pageNums) ?? present.map(i => i + 1);
  let result, plan;
  try {
    plan = planLines(pages, words, rows, norm);
    if (plan) result = merge(pages, norm, plan, words, rows);
  } catch {
    // A failed line guess must cost only the labels, never the scanned notes.
  }
  if (!result) {
    plan = null;
    result = merge(pages, norm);
  }
  const check = lineCheck(pages, norm, plan, numbers);
  if (check) result.lineInfo.lineCheck = check;
  return result;
}
