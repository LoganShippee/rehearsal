import { add, alignSingles, braceMissed, child, children, hintedLayout, masterLayout,
  maxBy, roundEven, same, slotClefs, value } from './merge.js';

const instruments = new Map(Object.entries({
  instrument: ['wind.flutes.flute', 74], flute: ['wind.flutes.flute', 74],
  piccolo: ['wind.flutes.flute.piccolo', 73], fife: ['wind.flutes.flute', 73],
  recorder: ['wind.flutes.recorder', 75], whistle: ['wind.flutes.whistle.tin', 79],
  oboe: ['wind.reed.oboe', 69], clarinet: ['wind.reed.clarinet', 72],
  bassoon: ['wind.reed.bassoon', 71], saxophone: ['wind.reed.saxophone', 66],
  trumpet: ['brass.trumpet', 57], horn: ['brass.french-horn', 61],
  trombone: ['brass.trombone', 58], tuba: ['brass.tuba', 59],
  violin: ['strings.violin', 41], fiddle: ['strings.violin', 41],
  viola: ['strings.viola', 42], cello: ['strings.cello', 43],
  violoncello: ['strings.cello', 43], contrabass: ['strings.contrabass', 44],
  guitar: ['pluck.guitar', 25], ukulele: ['pluck.ukulele', 25], harp: ['pluck.harp', 47],
  glockenspiel: ['pitched-percussion.glockenspiel', 10],
  xylophone: ['pitched-percussion.xylophone', 14], marimba: ['pitched-percussion.marimba', 13],
  metallophone: ['pitched-percussion.metallophone', 12], vibraphone: ['pitched-percussion.vibraphone', 12],
  handbells: ['pitched-percussion.hand-bell', 15], chimes: ['pitched-percussion.tubular-bells', 15]
}));
const wordsSet = words => new Set(words.split(/\s+/));
const percussionNames = wordsSet('percussion drum drums tambourine triangle congas conga bongos djembe shaker maracas claves woodblock cymbal cymbals cowbell guiro cajon');
const shortNames = new Map(Object.entries({
  inst: 'instrument', instr: 'instrument', fl: 'flute', ob: 'oboe', cl: 'clarinet',
  vln: 'violin', vla: 'viola', vc: 'cello', tpt: 'trumpet', hn: 'horn', gtr: 'guitar',
  glock: 'glockenspiel', sax: 'saxophone', perc: 'percussion', rec: 'recorder'
}));
const labelExtras = wordsSet('a b c f g bb eb b♭ e♭ solo opt optional or and in hand body bass snare alto tenor soprano sopranino descant treble tin i ii iii 1 2 3');
const voiceNames = wordsSet('voices unison unis choir chorus soprano sopranos alto altos tenor tenors baritone baritones descant solo');
const voiceExtras = wordsSet('all in voice part and only treble bass basses i ii iii 1 2 3');
const notSung = wordsSet('p pp ppp mp mf f ff fff fp sfz cresc dim decresc rit rall accel tempo poco molto espr legato staccato dolce simile ped');
const cleanWord = text => (text || '').replace(/[^\p{L}\p{N}_♭♯]/gu, '');
const fold = text => text.toLowerCase().replaceAll('ß', 'ss').replaceAll('ς', 'σ');
const title = word => word[0].toUpperCase() + word.slice(1).toLowerCase();
const drum = ['drum.group.set', 1];
const middle = token => token.box[1] + token.box[3] / 2;
const median = values => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
const flatten = plan => plan.flatMap(page => page ?? []);
const linesOf = systems => systems?.flatMap(s => s.lines) ?? [];
const increment = (map, key, count = 1) => map.set(key, (map.get(key) ?? 0) + count);

function labelFor(words, margin = false) {
  const cleaned = words.map(cleanWord).filter(Boolean);
  if (!cleaned.length || cleaned.length > 6 || !/^[\p{Lu}\p{Nd}]/u.test(cleaned[0])) return null;
  const low = cleaned.map(fold);
  let full = low.map(w => margin || ['inst', 'instr'].includes(w) ? shortNames.get(w) ?? w : w);
  if (/double bass|string bass/.test(full.join(' '))) {
    full = full.map(w => w === 'bass' ? 'contrabass' : ['double', 'string'].includes(w) ? 'solo' : w);
  }
  const names = full.filter(w => instruments.has(w) || percussionNames.has(w));
  if (names.length && full.every(w => names.includes(w) || labelExtras.has(w))) {
    const percussion = names.every(w => percussionNames.has(w));
    const [sound, program] = percussion ? drum : instruments.get(names.find(w => instruments.has(w)));
    const shown = cleaned.map((word, i) => {
      if (low[i] !== full[i] && !['contrabass', 'solo'].includes(full[i])) word = full[i];
      return word.length <= 2 || ['or', 'and'].includes(low[i]) ? word : title(word);
    });
    return { role: 'instrument', name: shown.join(' '), percussion, sound, program };
  }
  if (low.some(w => voiceNames.has(w)) && low.every(w => voiceNames.has(w) || voiceExtras.has(w))) {
    if (same(low, ['voices']) && !margin) return null;
    return { role: 'voice', everyone: low[0] === 'all' || low[0].startsWith('unis') };
  }
  return null;
}

function rowsFor(words, rows) {
  if (rows) return rows.map((row, index) => ({ index, ...row }));
  const { width = 0, height = 0 } = words?.ocr ?? {};
  const out = [];
  for (const line of (words?.staffs ?? '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const [kind, x, y, w, h] = line.trim().split(/\s+/).slice(0, 5).map(Number);
    if ([kind, x, y, w, h].some(n => !Number.isFinite(n))) continue;
    out.push({
      index: out.length, grand: kind === 1, x0: (x - w / 2) * width, x1: (x + w / 2) * width,
      y: y * height, top: (y - h / 2) * height, bottom: (y + h / 2) * height, height: h * height
    });
  }
  return out;
}

function findLabels(lines, rows) {
  const unit = Math.min(...rows.map(r => r.height));
  const found = [], margins = new Map();
  for (const line of lines) {
    const tokens = (line.tokens ?? []).filter(t => t.text).sort((a, b) => a.box[0] - b.box[0]);
    for (const row of rows) {
      for (const token of tokens) {
        const [x, , w] = token.box;
        if (x + w <= row.x0 + 0.01 * (row.x1 - row.x0) && Math.abs(middle(token) - row.y) <= 0.7 * row.height) {
          if (!margins.has(row.index)) margins.set(row.index, []);
          margins.get(row.index).push(token);
        }
      }
    }
    if (!tokens.length) continue;
    const run = [tokens[0]];
    for (const token of tokens.slice(1)) {
      const [x, , w, h] = run.at(-1).box;
      if (token.box[0] - (x + w) > Math.max(h, 0.3 * unit)) break;
      run.push(token);
    }
    if (tokens.length - run.length > (run.length === 1 ? 0 : 2)) continue;
    const label = labelFor(run.map(t => t.text));
    if (!label) continue;
    const y = median(run.map(middle));
    const below = maxBy(rows.filter(r => r.top > y), r => -r.top);
    if (!below || below.top - y > 2.2 * unit) continue;
    if (rows.some(r => r.top < y && y - r.bottom <= below.top - y)) continue;
    if (run[0].box[0] > below.x0 + 0.18 * (below.x1 - below.x0)) continue;
    found.push([below.index, label, run]);
  }
  for (const [index, tokens] of margins) {
    const band = t => roundEven(t.box[1] / Math.max(1, t.box[3]));
    tokens.sort((a, b) => band(a) - band(b) || a.box[0] - b.box[0]);
    const label = labelFor(tokens.map(t => t.text), true);
    if (label) found.push([index, label, tokens]);
  }
  return found;
}

function printedPoints(measure) {
  const walker = measure.ownerDocument.createTreeWalker(measure, NodeFilter.SHOW_COMMENT);
  const points = [];
  for (let comment = walker.nextNode(); comment; comment = walker.nextNode()) {
    const match = /imgpos:\s*(-?\d+),\s*(-?\d+)/.exec(comment.data);
    if (match) points.push([Number(match[1]), Number(match[2])]);
  }
  return points;
}

const pitchedAttack = note => child(note, 'pitch') && !child(note, 'chord');
function pageSystems(parts, singles, rows, count) {
  const attributes = parts.map(p => attributesByBar(p.measures));
  const points = parts.map(p => p.measures.map(printedPoints));
  const starts = [0];
  let lastX;
  // When the next bar goes back to the left, a new printed system starts.
  for (let bar = 0; bar < count; bar++) {
    const xs = points.flatMap(p => (p[bar] ?? []).map(([x]) => x));
    if (!xs.length) continue;
    const x = Math.min(...xs);
    if (lastX !== undefined && x <= lastX) starts.push(bar);
    lastX = x;
  }
  const singleRows = rows.filter(r => !r.grand);
  const staffs = singleRows.length ? singleRows : rows;
  return starts.map((start, system) => {
    const end = starts[system + 1] ?? count;
    const printed = points.flatMap((p, i) => p.slice(start, end).some(bar => bar.length) ? [i] : []);
    const lines = [];
    for (const index of singles) {
      const ys = points[index].slice(start, end).flatMap(bar => bar.map(([, y]) => y));
      const notes = parts[index].measures.slice(start, end).flatMap(m => children(m, 'note')).filter(n =>
        pitchedAttack(n) && !children(n, 'tie').some(t => t.getAttribute('type') === 'stop')).length;
      if (!ys.length && !notes) continue;
      let row;
      if (ys.length && staffs.length) {
        const y = median(ys);
        const gap = r => Math.abs(y - r.y);
        const edge = r => Math.max(0, gap(r) - r.height / 2);
        row = staffs.slice().sort((a, b) => edge(a) - edge(b) || gap(a) - gap(b))[0];
      }
      const clef = attributes[index][start]?.find(el => el.tagName === 'clef');
      lines.push({ part: index, row, notes, index: printed.filter(i => i < index).length, clef: clef ? value(clef, 'sign') : 'G' });
    }
    return { start, end, lines };
  });
}

function sungWordCount(row, rows, lines, labelTokens) {
  const floor = Math.min(row.bottom + 1.3 * row.height, ...rows.filter(r => r.top > row.y).map(r => r.top));
  let count = 0;
  for (const token of lines.flatMap(line => line.tokens ?? [])) {
    if (labelTokens.has(token)) continue;
    const word = fold(cleanWord(token.text));
    if (!/^\p{L}+$/u.test(word) || notSung.has(word) || (word.length === 1 && !'aioueyoé'.includes(word))) continue;
    const x = token.box[0] + token.box[2] / 2;
    const y = middle(token);
    if (row.bottom < y && y < floor && row.x0 <= x && x <= row.x1) count++;
  }
  return count;
}

function studyPage(parts, words, providedRows, expectsPiano) {
  const rows = rowsFor(words, providedRows);
  if (!rows.length || (!providedRows && !words?.ocr?.width)) return null;
  let singles = parts.filter(p => !p.grand).map(p => p.index);
  if (expectsPiano && singles.length === parts.length && braceMissed(parts)) singles = singles.slice(0, -2);
  const text = words?.ocr?.lines ?? [];
  const labels = findLabels(text, rows);
  const tokens = new Set(labels.flatMap(([, , run]) => run));
  const systems = pageSystems(parts, singles, rows, Math.max(0, ...parts.map(p => p.measures.length)));
  for (const line of linesOf(systems)) {
    line.label = labels.find(([index]) => index === line.row?.index)?.[1];
    const count = line.row ? sungWordCount(line.row, rows, text, tokens) : 0;
    // A short aside under many notes is weak evidence that the line is sung.
    line.sung = count >= 5 || (0 < 0.3 * line.notes && 0.3 * line.notes <= count);
    line.wordy = count / Math.max(1, line.notes);
  }
  return systems;
}

export function planLines(pages, words, rows, hints) {
  const wanted = hints.otherLines;
  if (wanted === 'none' || ['single-part', 'piano-solo'].includes(hints.setup) || !words) return null;
  const expectsPiano = hintedLayout(pages, hints).includes(true);
  const plan = pages.map(({ parts }, i) => studyPage(parts, words[i], rows?.[i], expectsPiano));
  const systems = flatten(plan), lines = linesOf(systems);
  if (systems.some(s => s.lines.length > 8)) return null;
  const known = namedInstruments(systems);
  if (!known.size) {
    if (wanted === 'auto' || !lines.some(l => l.sung)) return null;
    const part = unnamedInstrument(wanted, known);
    known.set(part.key, part);
  }
  for (const system of systems) markUncounted(system.lines, hints);
  assignRoles(plan, known, wanted);
  if (!lines.some(l => l.role === 'instrument')) return null;
  for (const line of lines) line.partInfo = known.get(line.instrument);
  return plan;
}

function unnamedInstrument(wanted, known) {
  const kind = wanted === 'percussion' ? 'percussion' : 'instrument';
  const [sound, program] = kind === 'percussion' ? drum : instruments.get('instrument');
  let key = kind, number = 1;
  while (known.has(key)) key = `${kind} ${++number}`;
  return { name: title(key), key, sound, program, percussion: kind === 'percussion', clefs: new Set(), sides: new Set(['above']) };
}

function markUncounted(lines, hints) {
  const asked = hints.voiceCount;
  const playing = lines.filter(l => l.notes);
  const extra = playing.length - asked;
  if (!asked || extra <= 0 || !['instrument', 'percussion', 'both'].includes(hints.otherLines)) return;
  const ranked = playing.slice().sort((a, b) => a.wordy - b.wordy);
  if (ranked[extra - 1].wordy < 0.5 * ranked[extra].wordy) {
    for (const line of playing) line.counted = 'voice';
    for (const line of ranked.slice(0, extra)) line.counted = 'instrument';
  }
}

const named = line => line.label?.role === 'instrument' && !line.sung;
function namedInstruments(systems) {
  const specific = new Set(linesOf(systems).filter(named).map(l => fold(l.label.name)));
  for (const generic of ['instrument', 'percussion']) specific.delete(generic);
  const known = new Map();
  for (const { lines } of systems) {
    const used = new Set();
    const firstVoice = lines.findIndex(l => !named(l));
    for (const [position, line] of lines.entries()) {
      if (!named(line)) continue;
      const label = line.label;
      let key = fold(label.name);
      if (!specific.has(key) && specific.size) {
        key = [...known].find(([k, p]) => !used.has(k) && p.percussion === label.percussion &&
          p.clefs.has(line.clef))?.[0] ?? key;
      }
      const base = key;
      let number = 1;
      while (used.has(key)) key = `${base} ${++number}`;
      used.add(key);
      if (!known.has(key)) {
        const name = label.name + (number > 1 ? ` ${number}` : '');
        known.set(key, { ...label, name, key, clefs: new Set(), sides: new Set() });
      }
      const part = known.get(key);
      line.namedKey = key;
      part.clefs.add(line.clef);
      if (firstVoice !== -1) part.sides.add(position < firstVoice ? 'above' : 'below');
    }
  }
  for (const part of known.values()) if (!part.sides.size) part.sides.add('above');
  return known;
}

const usedBy = lines => new Set(lines.map(l => l.instrument).filter(Boolean));
const fitsClef = (known, used, clef) => [...known.keys()].filter(k =>
  !used.has(k) && (!known.get(k).clefs.size || known.get(k).clefs.has(clef)));
function assignCounted(lines, before, known, wanted) {
  const used = usedBy(lines);
  for (const [position, line] of lines.entries()) {
    if (line.counted === 'voice') Object.assign(line, { role: 'voice', instrument: null, sure: true });
    else if (line.counted === 'instrument' && !line.instrument) {
      let fits = fitsClef(known, used, line.clef);
      if (before.length === lines.length && fits.includes(before[position].instrument)) fits = [before[position].instrument];
      if (!fits.length) {
        const part = unnamedInstrument(wanted, known);
        known.set(part.key, part);
        fits = [part.key];
      }
      Object.assign(line, { role: 'instrument', instrument: fits[0], sure: true });
      used.add(fits[0]);
    }
  }
}

const placeOf = (lines, position) => lines.length === 1 ? 'alone' : position === 0 ? 'top' : 'lower';
function resolveRoles(lines, before, known, wanted, most, choir, seen) {
  for (const line of lines) {
    Object.assign(line, { role: null, instrument: null, sure: true });
    if (named(line)) Object.assign(line, { role: 'instrument', instrument: line.namedKey });
    else if (line.sung || line.label?.role === 'voice') {
      line.role = 'voice';
      line.sure = line.label?.role !== 'instrument';
    }
  }
  assignCounted(lines, before, known, wanted);
  const used = usedBy(lines);
  const sameShape = before.length === lines.length && before.every((old, i) =>
    old.clef === lines[i].clef && [null, old.role].includes(lines[i].role) &&
    [null, old.instrument].includes(lines[i].instrument));
  const certain = lines.map(l => l.role === 'voice' || !l.notes);
  const singing = lines.filter(l => l.role === 'voice').length;
  const everyone = lines.some(l => l.label?.everyone);
  for (const [position, line] of lines.entries()) {
    if (line.role) continue;
    line.role = 'voice';
    if (sameShape) {
      // Without a new label, the same printed shape usually means the same players.
      const old = before[position];
      const alone = lines.length === 1 && old.role === 'voice' && [...known.values()].some(p => p.clefs.has(line.clef));
      Object.assign(line, { role: old.role, instrument: old.instrument, sure: !line.notes || (old.sure && !alone) });
      continue;
    }
    const fits = fitsClef(known, used, line.clef);
    if (!line.notes || !fits.length || (used.size >= most && !everyone)) continue;
    const place = placeOf(lines, position);
    const hasAbove = certain.slice(0, position).some(Boolean);
    const hasBelow = certain.slice(position + 1).some(Boolean);
    const fitsPlace = fits.filter(k => (!hasAbove && hasBelow && known.get(k).sides.has('above')) ||
      (hasAbove && !hasBelow && known.get(k).sides.has('below')));
    if (everyone || (line.notes >= 4 && (
      (fitsPlace.length && 0 < choir && choir <= singing) ||
      (!seen.has(JSON.stringify([line.clef, place])) && (fitsPlace.length || (place === 'alone' && !seen.size)))
    ))) {
      const key = (fitsPlace.length ? fitsPlace : fits)[0];
      Object.assign(line, { role: 'instrument', instrument: key, sure: everyone });
      used.add(key);
    } else {
      line.sure = !(fitsPlace.length || place === 'alone' || !certain.some(Boolean));
    }
  }
}

function assignRoles(plan, known, wanted) {
  const most = Math.max(1, ...flatten(plan).map(s => s.lines.filter(named).length));
  const seen = new Set();
  let before = [], choir = 0;
  for (const page of plan) {
    if (!page) {
      before = [];
      continue;
    }
    for (const { lines } of page) {
      resolveRoles(lines, before, known, wanted, most, choir, seen);
      const voices = lines.filter(l => l.role === 'voice');
      for (const [position, line] of voices.entries()) {
        if (line.notes) seen.add(JSON.stringify([line.clef, placeOf(voices, position)]));
      }
      choir = Math.max(choir, voices.filter(l => l.notes).length);
      if (lines.length) before = lines;
    }
  }
}

function orderInstruments(plan) {
  const order = [], parts = new Map(), above = new Map();
  for (const { lines } of flatten(plan)) {
    const keys = lines.filter(l => l.role === 'instrument').map(l => l.instrument);
    for (const [i, key] of keys.entries()) {
      for (const other of keys.slice(i + 1)) increment(above, JSON.stringify([key, other]));
    }
    for (const line of lines) {
      if (line.instrument && !parts.has(line.instrument)) parts.set(line.instrument, line.partInfo);
    }
  }
  const vote = (first, second) => above.get(JSON.stringify([first, second])) ?? 0;
  for (const key of parts.keys()) {
    const at = order.findIndex(other => vote(key, other) > vote(other, key));
    order.splice(at === -1 ? order.length : at, 0, key);
  }
  return new Map(order.map(key => [key, parts.get(key)]));
}

const inSystem = (part, system) => ({ ...part, measures: part.measures.slice(system.start, system.end) });
const hasInstruments = systems => linesOf(systems).some(l => l.role === 'instrument');
export function instrumentLayout(plan, pages, hints) {
  const parts = orderInstruments(plan);
  const sung = [], instrumentClefs = new Map();
  for (const [index, systems] of plan.entries()) {
    const page = pages[index];
    if (!hasInstruments(systems)) {
      sung.push(page);
      continue;
    }
    const studied = new Set(linesOf(systems).map(l => l.part));
    for (const system of systems) {
      const voices = new Set(system.lines.filter(l => l.role === 'voice').map(l => l.part));
      sung.push({ ...page, parts: page.parts.filter(p => voices.has(p.index) || !studied.has(p.index)).map(p => inSystem(p, system)) });
      for (const line of system.lines) {
        if (line.role === 'instrument' && !instrumentClefs.has(line.instrument)) {
          instrumentClefs.set(line.instrument, page.parts[line.part].clefs);
        }
      }
    }
  }
  let base = masterLayout(sung, hints);
  if (!hints.voiceCount && sung.every(p => p.parts.every(p => p.grand))) base = base.filter(Boolean);
  const clefs = slotClefs(sung, base).values();
  const placed = placeInstruments(plan, pages, parts, base);
  return [
    placed.map(([grand]) => grand),
    placed.map(([, key]) => key ? instrumentClefs.get(key) : clefs.next().value),
    new Map(placed.flatMap(([, key], slot) => key ? [[slot, parts.get(key)]] : []))
  ];
}

function placeInstruments(plan, pages, parts, base) {
  const votes = new Map([...parts.keys()].map(k => [k, new Map()]));
  for (const [index, systems] of plan.entries()) {
    const lastGrand = pages[index].parts.filter(p => p.grand).at(-1)?.index;
    for (const { lines } of systems ?? []) {
      const firstVoice = lines.find(l => l.role === 'voice')?.part;
      for (const line of lines) {
        if (line.role !== 'instrument') continue;
        if (lastGrand !== undefined && line.part > lastGrand) increment(votes.get(line.instrument), 'bottom');
        else if (firstVoice !== undefined) increment(votes.get(line.instrument), line.part < firstVoice ? 'top' : 'middle');
      }
    }
  }
  const places = [...votes].map(([key, counts]) => [key, maxBy([...counts.keys()], k => counts.get(k)) ?? 'top']);
  const at = base.includes(true) ? base.indexOf(true) : base.length;
  const located = where => places.filter(([, place]) => place === where).map(([key]) => [false, key]);
  return [...located('top'), ...base.slice(0, at).map(g => [g, null]), ...located('middle'),
    ...base.slice(at).map(g => [g, null]), ...located('bottom')];
}

export function barSlots(systems, { byIndex, pageMap }, voiceSlots, clefs, instruments) {
  if (!hasInstruments(systems)) return null;
  const slotOf = new Map([...instruments].map(([slot, part]) => [part.key, slot]));
  const grands = [...pageMap].filter(([i]) => !byIndex.has(i) || byIndex.get(i).grand);
  const bars = [];
  for (const system of systems) {
    const voices = system.lines.filter(l => l.role === 'voice').map(l => inSystem(byIndex.get(l.part), system));
    const slots = new Map([...grands, ...alignSingles(voices, voiceSlots, clefs)]);
    for (const line of system.lines) if (line.role === 'instrument') slots.set(line.part, slotOf.get(line.instrument));
    for (let bar = system.start; bar < system.end; bar++) bars.push(slots);
  }
  return bars;
}

export function attributesByBar(measures) {
  const tags = ['divisions', 'key', 'time', 'staves'];
  const now = new Map(), clefs = new Map();
  return measures.map(measure => {
    for (const attrs of children(measure, 'attributes')) {
      for (const tag of tags) {
        const el = child(attrs, tag);
        if (el) now.set(tag, el);
      }
      for (const clef of children(attrs, 'clef')) clefs.set(clef.getAttribute('number') || '1', clef);
    }
    return [...tags.filter(tag => now.has(tag)).map(tag => now.get(tag)), ...clefs.values()];
  });
}

export function writeFullAttributes(measure, inForce) {
  let first = children(measure).find(el => ['attributes', 'note'].includes(el.tagName));
  if (first?.tagName !== 'attributes') {
    first = add(measure, 'attributes');
    measure.prepend(first);
  }
  const id = el => el.tagName === 'clef' ? 'clef:' + (el.getAttribute('number') || '1') : el.tagName;
  const own = new Set(children(first).map(id));
  for (const el of inForce) if (!own.has(id(el))) first.append(el.cloneNode(true));
  const order = ['divisions', 'key', 'time', 'staves', 'part-symbol', 'instruments', 'clef'];
  const rank = el => order.includes(el.tagName) ? order.indexOf(el.tagName) : order.length;
  for (const el of children(first).sort((a, b) => rank(a) - rank(b))) first.append(el);
}

export function checkPlacement({ parts, pageMap }, bars, count) {
  for (const part of parts) {
    for (const [bar, measure] of part.measures.entries()) {
      if (!children(measure, 'note').some(n => child(n, 'pitch'))) continue;
      const slots = bars?.length ? bars[bar] : pageMap;
      const slot = slots.get(part.index);
      if (slot === undefined || slot < 0 || slot >= count || parts.some(p => p !== part && slots.get(p.index) === slot)) {
        throw new Error(`Line ${part.index + 1} has no part of its own in bar ${bar + 1}.`);
      }
    }
  }
}

function lineQuestions(plan, pageMaps, bars, words, counts, voiceSlots, parts) {
  const questions = [];
  let offset = 0;
  for (const [index, systems] of plan.entries()) {
    for (const system of systems ?? []) {
      const slots = bars[index]?.length ? bars[index][system.start] : pageMaps[index];
      const used = new Set(slots.values()), offered = new Set();
      for (const line of system.lines) {
        const slot = slots.get(line.part);
        if (line.sure || slot === undefined) continue;
        const label = fold(line.label?.name ?? '');
        const choices = line.role === 'instrument' ? voiceSlots.slice() : [...parts.keys()].sort((a, b) => {
          const x = parts.get(a), y = parts.get(b);
          return (x.key !== label) - (y.key !== label) || y.clefs.has(line.clef) - x.clefs.has(line.clef) || a - b;
        });
        choices.sort((a, b) => offered.has(a) - offered.has(b) || used.has(a) - used.has(b));
        if (!choices.length) continue;
        const other = choices[0];
        offered.add(other);
        const question = {
          startBar: offset + system.start, endBar: offset + system.end - 1,
          page: words[index].page || index + 1, staffIndex: line.row?.index ?? 0, lineIndex: line.index,
          partIndex: slot, otherPartIndex: other, guess: line.role,
          kind: (parts.get(slot) ?? parts.get(other)).percussion ? 'percussion' : 'instrument'
        };
        const adjacent = questions.find(q => q.endBar === question.startBar - 1 &&
          ['lineIndex', 'partIndex', 'otherPartIndex', 'guess'].every(k => q[k] === question[k]));
        if (adjacent) adjacent.endBar = question.endBar;
        else questions.push(question);
      }
    }
    offset += counts[index];
  }
  return questions;
}

function pianoSlots(plan, pages, maps, words, suppliedRows) {
  const notes = new Map(), sung = new Map();
  for (const [i, page] of plan.entries()) {
    if (page === null) continue;
    const rows = rowsFor(words[i], suppliedRows?.[i]);
    const unit = Math.min(...rows.map(row => row.height));
    const grands = pages[i].parts.filter(p => p.grand);
    if (grands.length !== 1) continue;
    const slot = maps[i].get(grands[0].index);
    increment(notes, slot, grands[0].measures.flatMap(m => [...m.getElementsByTagName('note')]).filter(n =>
      pitchedAttack(n) && value(n, 'staff') !== '2').length);
    for (const row of rows) {
      if (!row.grand) continue;
      const space = { ...row, y: row.top, bottom: row.top, height: (row.height + unit) / 1.3 };
      increment(sung, slot, sungWordCount(space, rows.filter(r => r !== row), words[i]?.ocr?.lines ?? [], new Set()));
    }
  }
  return [...notes.keys()].filter(slot => slot !== undefined && notes.get(slot) >= 8 &&
    (sung.get(slot) ?? 0) < 0.1 * notes.get(slot)).sort((a, b) => a - b);
}

export function sortedLineInfo(plan, pages, pageMaps, bars, words, rows, counts, voiceSlots, parts) {
  return {
    barMaps: bars.map(page => page?.map(map => Object.fromEntries(map)) ?? null),
    instrumentParts: [...parts.keys()].sort((a, b) => a - b),
    pianoParts: pianoSlots(plan, pages, pageMaps, words, rows),
    lineQuestions: lineQuestions(plan, pageMaps, bars, words, counts, voiceSlots, parts)
  };
}
