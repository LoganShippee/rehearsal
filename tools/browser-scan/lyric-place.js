// Which notes a page's words belong to, and which verse each line of them is. The rules are the Mac scanner's
// (collect_lyric_rows, match_lyric_row_with_confidence and add_lyrics in tools/omr-service/homr_vision.py, and
// verse_rows.py); only the way of finding the staffs differs. All coordinates are pixels of the page image.

export function median(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

// Printed between the staves as standalone markings and never sung (keep "I", "dim", "Piano" etc. out of this
// single-word filter so real lyrics like "I" or "dim light" are never dropped).
const MARKINGS = new Set(['P', 'PP', 'PPP', 'FF', 'FFF', 'J', 'mf', 'mt', 'mp', 'fp', 'sfz',
  'cresc', 'decresc', 'S', 'T', 'B', 'ALTO', 'TENOR', 'BASS', 'SOPRANO', 'ISBN', 'ISMN', 'UPC']);
const ABOVE_MARKINGS = new Set(['a', 'tempo', 'rit', 'rall', 'accel', 'dim', 'poco', 'molto', 'espr', 'legato',
  'staccato', 'dolce', 'sempre', 'sim', 'ad', 'lib', 'unison', 'solo', 'divisi', 'tutti', 'opt', 'optional',
  'f', 'ff', 'fff', 'p', 'pp', 'ppp', 'mp', 'mf', 'fp', 'sfz', 'ped', 'pedal']);
// Whole-line-only label words (only dropped when EVERY word in the row is one of these).
const LINE_MARKINGS = new Set([
  ...ABOVE_MARKINGS, 'cresc', 'decresc', 'treble', 'voice', 'voices', 'piano', 'soprano', 'alto', 'tenor', 'bass',
  'sa', 'sab', 'satb', 'ssa', 'ssaa', 'ttbb', 'i', 'ii', 'iii', 'iv', 'isbn', 'ismn', 'upc', 'fischer', 'ascap', 'bmi'
]);
const NON_LYRIC_LINE = /^(?:(?:treble|voice)\s+[iv12]+|all\s+voices(?:\s+in\s+unison)?|unison\s*\(?optional\s+solo\)?|a\s+tempo|ad\s+lib|sempre\s+sim)$|\b(?:isbn|ismn|upc|fischer)\b/i;
const RIGHTS_NOTICE = /[©℗]\W*\d{4}|\bcopyright\b\W*\d{4}|\ball rights reserved\b|\bunauthori[sz]ed (?:copying|reproduction|duplication|use)\b|\bimportant notice\b|\b(?:reprinted|used) by permission\b|\blicen[cs]ed (?:to|for)\b/i;
const USUAL_REACH = 3.6; // staff heights below a staff that can still hold its words
const STEPS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const DIATONIC = { C: 0, D: 1, E: 2, F: 3, G: 4, A: 5, B: 6 };
const CLEF_PITCH = { G: [32, 2], F: [24, 4], C: [28, 3] }; // the clef's own note (as a staff step from C0), and its usual line
const FILLED = new Set(['quarter', 'eighth', '16th', '32nd', '64th', '128th']);

// ==== The staffs on the page

// Where the five-line staffs are printed: each one's middle (at the middle of the page), height and tilt. Looked
// for in narrow upright slices, so a crooked scan still shows level lines in each one. (The music reader's own line
// bounds are boxes, which a tilted staff stretches.)
export function findStaffs({ data, width, height }) {
  const slices = 20;
  // Keep slices narrow enough that steeply sloped/curved book-scan staff lines (up to ~0.16 slope) still stay dark
  // across the slice, while remaining wider than vertical stems.
  const sliceWidth = Math.max(12, Math.floor(width / 120));
  const thickest = Math.max(6, width / 250);
  const sliceStep = (width * 0.84) / slices;
  const scan = darkLimit => {
    const found = [];
    for (let slice = 0; slice < slices; slice++) {
      const left = Math.round(width * (0.08 + 0.84 * (slice + 0.5) / slices) - sliceWidth / 2);
      const lines = [];
      let from = -1;
      for (let y = 0; y <= height; y++) {
        let dark = 0;
        if (y < height) {
          for (let x = left; x < left + sliceWidth; x++) dark += data[(y * width + x) * 4 + 1] < darkLimit ? 1 : 0;
        }
        if (dark >= sliceWidth * 0.75) {
          if (from < 0) from = y;
        } else if (from >= 0) {
          if (y - from <= thickest) lines.push((from + y - 1) / 2);
          from = -1;
        }
      }
      for (let i = 0; i + 4 < lines.length; i++) {
        const gaps = [1, 2, 3, 4].map(k => lines[i + k] - lines[i + k - 1]);
        const usual = median(gaps);
        if (usual < width / 300 || usual > width / 60 || gaps.some(gap => Math.abs(gap - usual) > Math.max(2, usual * 0.2))) continue;
        found.push({ x: left + sliceWidth / 2, y: lines[i + 2], height: lines[i + 4] - lines[i] });
        i += 4;
      }
    }
    const groups = [];
    for (const piece of found.sort((a, b) => a.x - b.x || a.y - b.y)) {
      let bestGroup = null, bestErr = Infinity;
      for (const g of groups) {
        const last = g.at(-1);
        const dx = piece.x - last.x;
        if (dx <= 0) continue;
        const gapSlices = Math.max(0, Math.round(dx / sliceStep) - 1);
        // Use a smoothed trend from the last 3 points (never a single noisy 2-point jump from a ledger line).
        let expectedY = last.y;
        if (g.length >= 3) {
          const anchor = g.at(-3);
          const localSlope = Math.max(-0.16, Math.min(0.16, (last.y - anchor.y) / Math.max(1, last.x - anchor.x)));
          expectedY = last.y + localSlope * dx;
        }
        const tol = piece.height * Math.min(0.75, 0.28 + 0.14 * gapSlices);
        const err = Math.abs(piece.y - expectedY);
        if (err < tol && err < bestErr) { bestErr = err; bestGroup = g; }
      }
      if (bestGroup) bestGroup.push(piece);
      else groups.push([piece]);
    }
    // Strip isolated 1-slice ledger-line jumps (a ledger line shifts the 5-line center by 0.25 staff height).
    for (const g of groups) {
      if (g.length < 4) continue;
      for (let i = g.length - 1; i >= 0; i--) {
        const h = g[i].height;
        if (i === 0) {
          if (Math.abs(g[0].y - g[1].y) > h * 0.18 && Math.abs(g[1].y - g[2].y) < h * 0.12) g.splice(0, 1);
        } else if (i === g.length - 1) {
          if (Math.abs(g[i].y - g[i - 1].y) > h * 0.18 && Math.abs(g[i - 1].y - g[i - 2].y) < h * 0.12) g.splice(i, 1);
        } else {
          const t = (g[i].x - g[i - 1].x) / Math.max(1, g[i + 1].x - g[i - 1].x);
          const interp = g[i - 1].y + t * (g[i + 1].y - g[i - 1].y);
          if (Math.abs(g[i].y - interp) > h * 0.18) g.splice(i, 1);
        }
      }
    }
    // Rejoin any horizontally disjoint pieces of the same staff that a single occluded slice split apart.
    groups.sort((a, b) => a[0].x - b[0].x);
    for (let i = 0; i < groups.length; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        const aLast = groups[i].at(-1), bFirst = groups[j][0];
        if (bFirst.x <= aLast.x) continue;
        const h = (aLast.height + bFirst.height) / 2;
        const gapSlices = Math.max(0, Math.round((bFirst.x - aLast.x) / sliceStep) - 1);
        if (gapSlices <= 3 && Math.abs(bFirst.y - aLast.y) < h * (0.28 + 0.1 * gapSlices)) {
          groups[i].push(...groups[j]);
          groups.splice(j, 1);
          j--;
        }
      }
    }
    return groups.filter(group => group.length >= 5).map(group => {
      const slopes = [];
      for (let i = 0; i < group.length; i++) {
        for (let j = i + 1; j < group.length; j++) {
          if (group[j].x - group[i].x > width * 0.2) slopes.push((group[j].y - group[i].y) / (group[j].x - group[i].x));
        }
      }
      const slope = slopes.length ? Math.max(-0.035, Math.min(0.035, median(slopes))) : 0;
      const points = group.map(p => ({ x: p.x, y: p.y }));
      return {
        y: median(group.map(p => p.y - slope * (p.x - width / 2))), x: width / 2,
        height: median(group.map(p => p.height)), slope, points
      };
    }).sort((a, b) => a.y - b.y);
  };
  let staffs = scan(170);
  // Faint/light scans have gray staff lines (luminance ~190-220) that miss the strict 170 threshold.
  if (staffs.length < 2) {
    for (const limit of [215, 228]) {
      const faint = scan(limit);
      if (faint.length > staffs.length) { staffs = faint; if (staffs.length >= 2) break; }
    }
  }
  return staffs;
}

// ==== The notes on each staff

function printedPosition(note) {
  const comment = [...note.childNodes].find(node => node.nodeType === 8 && /imgpos:/.test(node.data));
  const match = comment?.data.match(/imgpos:\s*(-?\d+),\s*(-?\d+)/);
  return match && [Number(match[1]), Number(match[2])];
}

const child = (el, name) => [...el.children].find(c => c.localName === name);
const childText = (el, name) => child(el, name)?.textContent || '';

// The scanner's x for one note can be off by a note's width, but notes on the same beat are printed in one upright
// line, so three or more outvote a bad reading.
function beatPositions(parts) {
  const beats = new Map();
  for (const part of parts) {
    let divisions = 1;
    for (const [bar, measure] of [...part.children].entries()) {
      let now = 0;
      for (const item of measure.children) {
        if (item.localName === 'attributes') {
          divisions = Number(item.querySelector('divisions')?.textContent) || divisions;
          continue;
        }
        if (!['note', 'backup', 'forward'].includes(item.localName) || child(item, 'chord')) continue;
        const length = Number(childText(item, 'duration') || 0) / divisions;
        if (item.localName === 'backup') {
          now -= length;
          continue;
        }
        const position = item.localName === 'note' && child(item, 'pitch') && !child(item, 'grace') && printedPosition(item);
        if (position) {
          const key = `${bar} ${now.toFixed(3)}`;
          if (!beats.has(key)) beats.set(key, []);
          beats.get(key).push([position[0], item]);
        }
        now += length;
      }
    }
  }
  const shared = new Map();
  for (const notes of beats.values()) {
    if (notes.length < 3) continue;
    const x = median(notes.map(([at]) => at));
    for (const [, note] of notes) shared.set(note, x);
  }
  return shared;
}

// Each note's beat in its bar, whether its head is filled in, and how many staff steps it sits above the middle line.
function noteSteps(parts) {
  const info = new Map();
  for (const part of parts) {
    let divisions = 1;
    const middles = new Map(); // staff number -> the middle line's step from C0, or null for an unknown clef
    for (const measure of part.children) {
      let now = 0, onset = 0;
      for (const item of measure.children) {
        if (item.localName === 'attributes') {
          divisions = Number(childText(item, 'divisions')) || divisions;
          for (const clef of item.querySelectorAll('clef')) {
            const known = CLEF_PITCH[childText(clef, 'sign')];
            const line = Number(childText(clef, 'line')) || known?.[1];
            middles.set(clef.getAttribute('number') || '1',
              known ? known[0] + 2 * (3 - line) + 7 * Number(childText(clef, 'clef-octave-change') || 0) : null);
          }
          continue;
        }
        const length = Number(childText(item, 'duration') || 0) / divisions;
        if (item.localName === 'backup') now -= length;
        else if (item.localName === 'forward') now += length;
        if (item.localName !== 'note') continue;
        const chord = child(item, 'chord');
        if (!chord) onset = now;
        const pitch = child(item, 'pitch');
        const middle = middles.has(childText(item, 'staff') || '1') ? middles.get(childText(item, 'staff') || '1') : 34;
        if (pitch && middle !== null && !child(item, 'grace') && !child(item, 'cue')) {
          const type = childText(item, 'type');
          info.set(item, {
            step: Number(childText(pitch, 'octave')) * 7 + DIATONIC[childText(pitch, 'step')] - middle,
            onset: onset.toFixed(3), filled: type ? FILLED.has(type) : length < 2
          });
        }
        if (!chord && !child(item, 'grace')) now += length;
      }
    }
  }
  return info;
}

// Where filled noteheads are printed on one staff step between two xs: the middles of solid runs a head wide.
// Stems, hollow heads, staff lines and beams are too thin or too long to count.
export function headsAt({ data, width, height }, staff, step, from, to) {
  const space = staff.height / 4;
  const half = Math.max(2, Math.round(space * 0.3));
  const need = Math.ceil((2 * half + 1) * 0.8);
  const heads = [];
  const left = Math.max(0, Math.floor(from)), right = Math.min(width - 1, Math.ceil(to));
  let start = -1;
  for (let x = left; x <= right + 1; x++) {
    let solid = false;
    if (x <= right) {
      const y = Math.round(staffY(staff, x) - step * space / 2);
      if (y - half >= 0 && y + half < height) {
        let dark = 0;
        for (let row = y - half; row <= y + half; row++) if (data[(row * width + x) * 4 + 1] < 150) dark++;
        solid = dark >= need;
      }
    }
    if (solid && start < 0) start = x;
    else if (!solid && start >= 0) {
      if (x - start >= 0.75 * space && x - start <= 2.2 * space) heads.push((start + x - 1) / 2);
      start = -1;
    }
  }
  return heads;
}

// The music reader's x for a note is often a note or more to the left of its printed head (so its word went to the
// next note), but its pitch is right. In each bar, when a staff step holds exactly as many filled heads as the bar has
// filled notes on that step, the notes take those heads' xs in order. heads: bar -> [{ note, x, step, onset, filled, voice }].
export function snapToHeads(bars, heads, staff, pixels) {
  const space = staff.height / 4;
  const keys = [...heads.keys()].sort((a, b) => a - b);
  const extent = bar => {
    const xs = heads.get(bar).map(h => h.x);
    return [Math.min(...xs), Math.max(...xs)];
  };
  for (const [i, bar] of keys.entries()) {
    const [first, last] = extent(bar);
    const before = i > 0 && keys[i - 1] === bar - 1 ? extent(keys[i - 1])[1] : null;
    const after = keys[i + 1] === bar + 1 ? extent(keys[i + 1])[0] : null;
    const from = before === null ? first - staff.height : Math.max(first - 1.2 * staff.height, before + 0.3 * space);
    const to = after === null ? last + 1.5 * staff.height : Math.min(last + 2 * staff.height, after - 0.3 * space);
    if (to - from < space) continue;
    const steps = new Map();
    for (const head of heads.get(bar)) {
      if (!head.filled) continue;
      if (!steps.has(head.step)) steps.set(head.step, new Map());
      const onsets = steps.get(head.step);
      if (!onsets.has(head.onset)) onsets.set(head.onset, []);
      onsets.get(head.onset).push(head);
    }
    const snapped = new Map();
    for (const [step, onsets] of steps) {
      const found = headsAt(pixels, staff, step, from, to);
      const wanted = [...onsets.values()].sort((a, b) => Number(a[0].onset) - Number(b[0].onset));
      if (found.length !== wanted.length) continue;
      wanted.forEach((same, k) => { for (const head of same) snapped.set(head.note, found[k]); });
    }
    // Notes sharing an onset in a bar (e.g. a hollow half note above a filled quarter note) print in one column.
    const onsetXs = new Map();
    for (const head of heads.get(bar)) {
      if (!snapped.has(head.note)) continue;
      if (!onsetXs.has(head.onset)) onsetXs.set(head.onset, []);
      onsetXs.get(head.onset).push(snapped.get(head.note));
    }
    for (const head of heads.get(bar)) {
      if (!snapped.has(head.note) && onsetXs.has(head.onset)) snapped.set(head.note, median(onsetXs.get(head.onset)));
    }
    // Each voice's notes still have to stand left to right in time.
    const voices = new Map();
    for (const head of heads.get(bar)) {
      if (!snapped.has(head.note)) continue;
      if (!voices.has(head.voice)) voices.set(head.voice, []);
      voices.get(head.voice).push(head);
    }
    const ordered = [...voices.values()].every(list => list
      .sort((a, b) => Number(a.onset) - Number(b.onset))
      .every((head, k) => !k || list[k - 1].onset === head.onset || snapped.get(head.note) > snapped.get(list[k - 1].note) + 0.3 * space));
    if (!ordered) continue;
    for (const item of bars.get(bar) || []) if (snapped.has(item.note)) item.x = snapped.get(item.note);
  }
}

// Notes in one voice follow each other in time, so their x must rise too. Move only the strays, to between their
// neighbors.
function straighten(notes) {
  const voices = new Map();
  for (const [i, note] of notes.entries()) {
    if (!voices.has(note.voice)) voices.set(note.voice, []);
    voices.get(note.voice).push(i);
  }
  for (const indexes of voices.values()) {
    const xs = indexes.map(i => notes[i].x);
    const runs = [];
    for (const [j, x] of xs.entries()) {
      let longest = [];
      for (let i = 0; i < j; i++) if (xs[i] < x && runs[i].length > longest.length) longest = runs[i];
      runs.push([...longest, j]);
    }
    const keep = runs.reduce((a, b) => b.length > a.length ? b : a);
    const steps = keep.slice(1).map((b, i) => xs[b] - xs[keep[i]]);
    const step = (steps.length ? Math.min(...steps) : 40) / 2;
    for (const [j, i] of indexes.entries()) {
      if (keep.includes(j)) continue;
      const before = keep.findLast(k => k < j);
      const after = keep.find(k => k > j);
      notes[i].x = before === undefined ? xs[after] - (after - j) * step
        : after === undefined ? xs[before] + (j - before) * step
          : xs[before] + (xs[after] - xs[before]) * (j - before) / (after - before);
    }
  }
}

function midi(note) {
  const pitch = child(note, 'pitch');
  return (Number(childText(pitch, 'octave')) + 1) * 12 + STEPS[childText(pitch, 'step')] +
    Math.trunc(Number(childText(pitch, 'alter') || 0));
}

const tiedStop = note => [...note.querySelectorAll('tie, notations > tied')].some(t => t.getAttribute('type') === 'stop');

// The notes a slur or tie starts on, whose syllable may be held, each with the staff's notes that start while it lasts
// (either voice's: one can move under the other's held note). Only a hint: a slur can also join notes that each have a
// syllable (always so when the verses differ), so the later notes stay open to words. A slur that never ends, or that
// crosses a rest, says nothing.
export function leadingNotes(doc) {
  const leads = new Map();
  const curves = (note, name) => new Set([...note.querySelectorAll(name)].map(el => el.getAttribute('type')));
  for (const part of [...doc.documentElement.children].filter(el => el.localName === 'part')) {
    const slurs = new Map(), ties = new Map(); // staff and voice -> the beat an unfinished one started on
    const beats = [], spans = [];
    let divisions = 1;
    for (const [bar, measure] of [...part.children].entries()) {
      let now = 0, beat = null; // chord notes carry their marks for the whole chord
      for (const item of measure.children) {
        if (item.localName === 'attributes') divisions = Number(childText(item, 'divisions')) || divisions;
        const length = Number(childText(item, 'duration') || 0) / divisions;
        if (item.localName === 'backup') now -= length;
        else if (item.localName === 'forward') now += length;
        if (item.localName !== 'note' || child(item, 'grace') || child(item, 'cue')) continue;
        const staff = childText(item, 'staff') || '1', key = `${staff} ${childText(item, 'voice') || '1'}`;
        const isPitched = child(item, 'pitch');
        if (!child(item, 'chord')) {
          beat = isPitched ? { note: item, staff, at: 1000 * bar + now } : null;
          if (beat) beats.push(beat);
          now += length;
        }
        if (!isPitched) slurs.delete(key), ties.delete(key);
        if (!beat) continue;
        for (const [open, name] of [[slurs, 'notations > slur'], [ties, 'tie, notations > tied']]) {
          const types = curves(item, name);
          if (types.has('stop') && open.has(key) && open.get(key) !== beat) {
            spans.push([open.get(key), beat.at]);
            open.delete(key);
          }
          if (types.has('start')) open.set(key, beat);
        }
      }
    }
    for (const [first, until] of spans) {
      const held = leads.get(first.note) || new Set();
      for (const { note, staff, at } of beats) if (staff === first.staff && at > first.at && at <= until) held.add(note);
      leads.set(first.note, held);
    }
  }
  return leads;
}

// Put one bar's notes of one staff on it: the higher voice's as upper notes, the other's as lower ones.
function placeBar(staff, notes) {
  const pitch = voice => median(notes.filter(n => n.voice === voice).map(n => midi(n.note)));
  const [upper, lower] = [...new Set(notes.map(n => n.voice))]
    .sort((a, b) => pitch(b) - pitch(a) || (b === '1') - (a === '1'));
  straighten(notes);
  for (const note of notes) {
    // A tied-over note is still holding the last word, so it never takes a new one.
    if (tiedStop(note.note)) continue;
    if (note.voice === upper) staff.notes.push(note);
    else if (note.voice === lower) staff.lower.push(note);
  }
}

// The last part, when it is a piano under singers' lines: nothing under it is sung. Two staves alone can be a
// choir's paired staves, so the left hand must also play chords in at least 3 bars.
function pianoPart(parts) {
  const last = parts.at(-1);
  if (parts.length < 2 || parts.slice(0, -1).every(part => part.querySelector('staves'))) return null;
  const chordBars = [...last.children].filter(measure =>
    [...measure.querySelectorAll(':scope > note')].some(note =>
      note.querySelector('chord') && note.querySelector('staff')?.textContent === '2'));
  return chordBars.length >= 3 ? last : null;
}

// Every printed staff of the page, top to bottom, with the notes that can take words. pixels (the page's ImageData)
// lets notes move onto their printed heads.
export function pageStaffs(doc, lines, found, width, height, pixels = null) {
  const parts = [...doc.documentElement.children].filter(el => el.localName === 'part');
  const piano = pianoPart(parts);
  const beatX = beatPositions(parts);
  const steps = pixels ? noteSteps(parts) : new Map();
  const staffs = [];
  const taken = new Set();
  for (const [index, line] of lines.entries()) {
    const usual = (line.bottom - line.top) * height;
    if (usual < 8) continue;
    const groups = new Map();
    for (const part of parts) {
      for (const [bar, measure] of [...part.children].slice(line.measure, lines[index + 1]?.measure).entries()) {
        for (const note of measure.querySelectorAll(':scope > note')) {
          if (!child(note, 'pitch') || child(note, 'grace') || child(note, 'cue')) continue;
          const position = printedPosition(note);
          if (!position) continue;
          const key = `${part.id} ${childText(note, 'staff') || '1'}`;
          if (!groups.has(key)) groups.set(key, { sung: part !== piano, ys: [], bars: new Map(), heads: new Map() });
          const group = groups.get(key);
          group.ys.push(position[1]);
          if (steps.has(note)) {
            if (!group.heads.has(bar)) group.heads.set(bar, []);
            group.heads.get(bar).push({ note, x: position[0], voice: childText(note, 'voice') || '1', ...steps.get(note) });
          }
          if (child(note, 'chord')) continue;
          if (!group.bars.has(bar)) group.bars.set(bar, []);
          const aligned = beatX.get(note);
          const x = aligned !== undefined && Math.abs(aligned - position[0]) <= usual * 0.85 ? aligned : position[0];
          group.bars.get(bar).push({
            note, x, imgY: position[1], voice: childText(note, 'voice') || '1'
          });
        }
      }
    }
    for (const [key, group] of [...groups.entries()].sort((a, b) => median(a[1].ys) - median(b[1].ys))) {
      const center = median(group.ys);
      let printed = null;
      for (const staff of found) {
        const reach = Math.min(usual * 1.5, Math.max(staff.height * 2.6, 80));
        if (taken.has(staff) || Math.abs(staff.y - center) > reach) continue;
        if (!printed || Math.abs(staff.y - center) < Math.abs(printed.y - center)) printed = staff;
      }
      if (printed) taken.add(printed);
      if (printed && pixels && group.sung) snapToHeads(group.bars, group.heads, printed, pixels);
      const staff = {
        ...(printed || { y: center, x: width / 2, height: usual, slope: 0 }),
        sung: group.sung, notes: [], lower: [], hits: [], aboveHits: [], marks: [], pixels,
        _key: key, _bars: group.bars
      };
      staffs.push(staff);
    }
  }
  // If OMR's bar count drifted across a system break in one part, move any note whose visual imgY clearly sits
  // on another system's staff of the same part back to that visual staff before straightening and placing.
  for (const staff of staffs) {
    if (!staff.sung) continue;
    for (const [bar, notes] of staff._bars.entries()) {
      const keep = [];
      for (const item of notes) {
        if (Math.abs(item.imgY - staffY(staff, item.x)) <= 2.5 * staff.height) {
          keep.push(item);
          continue;
        }
        let target = null, bestDy = Infinity;
        for (const other of staffs) {
          if (other === staff || !other.sung || other._key !== staff._key) continue;
          const dy = Math.abs(item.imgY - staffY(other, item.x));
          if (dy <= 2.2 * other.height && dy < bestDy) { bestDy = dy; target = other; }
        }
        if (target) {
          const spillKey = `spill:${bar}`;
          if (!target._bars.has(spillKey)) target._bars.set(spillKey, []);
          target._bars.get(spillKey).push(item);
        } else {
          keep.push(item);
        }
      }
      staff._bars.set(bar, keep);
    }
  }
  for (const staff of staffs) {
    if (staff.sung) {
      for (const notes of staff._bars.values()) if (notes.length) placeBar(staff, notes);
    }
    staff.key = staff._key; // "part staff", for marks.js, with every note printed on the staff
    staff.all = [...staff._bars.values()].flat().sort((a, b) => a.x - b.x);
    delete staff._key;
    delete staff._bars;
  }
  return staffs.sort((a, b) => a.y - b.y);
}

// ==== Which staff each word goes with

export function staffY(staff, x) {
  const pts = staff.points;
  if (pts && pts.length >= 2) {
    if (x <= pts[0].x) {
      const k = Math.min(2, pts.length - 1);
      const s = Math.max(-0.16, Math.min(0.16, (pts[k].y - pts[0].y) / Math.max(1, pts[k].x - pts[0].x)));
      return pts[0].y + s * (x - pts[0].x);
    }
    const last = pts.length - 1;
    if (x >= pts[last].x) {
      const k = Math.max(0, last - 2);
      const s = Math.max(-0.16, Math.min(0.16, (pts[last].y - pts[k].y) / Math.max(1, pts[last].x - pts[k].x)));
      return pts[last].y + s * (x - pts[last].x);
    }
    for (let i = 0; i < last; i++) {
      if (x >= pts[i].x && x <= pts[i + 1].x) {
        const t = (x - pts[i].x) / Math.max(1, pts[i + 1].x - pts[i].x);
        return pts[i].y + t * (pts[i + 1].y - pts[i].y);
      }
    }
  }
  return staff.y + staff.slope * (x - staff.x);
}

// How far under a staff its words can go: with many verses, nearly to the next staff.
function reachBelow(staff, staffs) {
  const below = staffs.filter(other => other.y > staff.y + 0.5 * staff.height).map(other => other.y);
  if (!below.length) return USUAL_REACH * staff.height;
  const room = Math.min(...below) - staff.y - 0.9 * staff.height;
  return Math.max(USUAL_REACH * staff.height, Math.min(room, 8 * staff.height));
}

// The words with small print taken out: everything from a copyright notice under the music down.
function sungWords(words, staffs) {
  const lines = [];
  for (const word of words.slice().sort((a, b) => a.y - b.y)) {
    const line = lines.at(-1);
    if (line && word.y - line[0].y < word.height * 0.5) line.push(word);
    else lines.push([word]);
  }
  const last = staffs.at(-1);
  const footer = last.y + 0.5 * last.height;
  const kept = [];
  for (const line of lines) {
    const text = line.slice().sort((a, b) => a.x - b.x).map(word => word.raw ?? word.text).join(' ');
    if (line[0].y > footer && (RIGHTS_NOTICE.test(text) || /\bcopyright\b/i.test(text))) break;
    if (!RIGHTS_NOTICE.test(text)) kept.push(...line);
  }
  return kept;
}

// Where the line printed after a held word ("earth____") ends, or null. It starts beside the word, near the foot of its
// letters, and is thin; a staff line would already be there under the word. A line that starts past nextLeft, where the
// next word does, is that word's.
export function extenderEnd({ data, width, height }, word, nextLeft = Infinity) {
  const size = word.height;
  const right = word.x + word.width / 2;
  const from = Math.max(0, Math.round(right - 0.4 * size)), latest = Math.min(right + 1.2 * size, nextLeft);
  const isDark = (x, y) => data[(y * width + x) * 4 + 1] < 185;
  const thick = Math.max(2, Math.round(0.2 * size));
  let end = null;
  for (let y = Math.round(word.y); y <= Math.min(height - thick - 2, word.y + 0.8 * size); y++) {
    for (let x = from; x <= Math.min(latest, width - 1); x++) {
      if (!isDark(x, y)) continue;
      // Follow it, up or down a pixel at a time, since a scan is never quite level.
      const start = x;
      let row = y, last = x, clear = 0, strayed = 0;
      for (; x < width && x - last <= 3; x++) {
        const next = [row, row - 1, row + 1].find(at => isDark(x, at));
        if (next === undefined) continue;
        row = next;
        last = x;
        strayed = Math.max(strayed, Math.abs(row - y));
        if (!isDark(x, row - thick) && !isDark(x, row + thick)) clear++;
      }
      const length = last - start;
      const isLevel = strayed <= 2 + 0.04 * length; // a slur bends more
      if (start > from && length >= 1.4 * size && clear >= 0.85 * length && isLevel) end = Math.max(end ?? 0, last);
      x = Math.max(start, last);
    }
  }
  // Printed close to the next word, it can seem to run on through its letters.
  return end === null ? null : Math.min(end, nextLeft);
}

// words are {text, x (middle), y (middle), width, height, hyphen, confidence}; marks are printed verse numbers.
export function collectRows(words, marks, staffs, width, height) {
  if (!staffs.length) return;
  const scale = width / 2500;
  const sung = sungWords(words, staffs);
  const nextLeft = word => Math.min(...sung.filter(other => other.x > word.x && Math.abs(other.y - word.y) < 0.5 * word.height)
    .map(other => other.x - other.width / 2));
  for (const word of sung) {
    const { text, x, y } = word;
    if (word.height < 0.004 * height || word.height > 0.025 * height) continue;
    if (MARKINGS.has(text.replace(/[.,:;]$/, '')) || x <= 0.1 * width || x >= 0.966 * width) continue;
    // Keep short vowels (including accented É, À, Ó, etc.) AND short elided syllables (d', v', l', m', t', s', n').
    const plainSingle = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (word.width <= 11 * scale && !/^(?:[aeiouy]|[dvlmtns]['’]?)\W*$/i.test(plainSingle)) continue;
    const hit = staff => ({
      at: Math.abs(y - staffY(staff, x)), x, y, text, hyphen: word.hyphen, height: word.height, width: word.width,
      tolerance: Math.min(82 * scale, word.width * 0.32 + 38 * scale), uncertain: word.confidence < 85,
      charXs: word.charXs, inkGaps: word.inkGaps, extendTo: staff.pixels ? extenderEnd(staff.pixels, word, nextLeft(word)) : null
    });
    let staff = null;
    for (const other of staffs) {
      const delta = y - staffY(other, x);
      if (delta > 0.49 * other.height && (!staff || delta < y - staffY(staff, x))) staff = other;
    }
    if (staff && y - staffY(staff, x) <= reachBelow(staff, staffs) && (staff.notes.length || staff.lower.length) &&
      !staffs.some(other => other.y > staff.y && y - staffY(other, x) >= -0.5 * other.height)) {
      staff.hits.push(hit(staff));
      continue;
    }
    if (ABOVE_MARKINGS.has(text.toLowerCase().replace(/[.,:;]$/, ''))) continue;
    // Sopranos' own words, printed over a staff they share with the altos.
    let below = null;
    for (const other of staffs) {
      const delta = staffY(other, x) - y;
      if (other.lower.length && delta > 0.49 * other.height && (!below || delta < staffY(below, x) - y)) below = other;
    }
    if (!below || !below.notes.length || staffY(below, x) - y > 2.2 * below.height) continue;
    if (staffs.some(other => other.y < below.y && staffY(other, x) + 0.5 * other.height >= y)) continue;
    below.aboveHits.push(hit(below));
  }
  // How big the sung words are printed, to tell them from the credits under the music.
  // Only by words of two letters or more: some PDFs hold their notes as single letters of a larger music font.
  const hits = staffs.flatMap(staff => [...staff.hits, ...staff.aboveHits]), spelled = hits.filter(hit => /\p{L}{2}/u.test(hit.text));
  const heights = (spelled.length ? spelled : hits).map(hit => hit.height);
  for (const staff of staffs) staff.textHeight = heights.length ? median(heights) : 0;
  for (const mark of marks) {
    let staff = null;
    for (const other of staffs) {
      const delta = mark.y - staffY(other, mark.x);
      if (delta > 0.49 * other.height && (!staff || delta < mark.y - staffY(staff, mark.x))) staff = other;
    }
    if (staff) staff.marks.push({ at: mark.y - staffY(staff, mark.x), x: mark.x, number: mark.number });
  }
}

// ==== Lines of words, and which verse each one is

const rowAt = row => median(row.map(hit => hit.at));

function spacingOf(rows) {
  return Math.min(...rows.slice(1).map((row, i) => rowAt(row) - rowAt(rows[i])));
}

// Chord names over the piano ("Fsus", "Dm"). Alone, "E" and "Eb" can be syllables (E-wig-keit, Eb-en-e-zer).
const CHORD_NAME = /^[A-G][#b♯♭]?(?:m|maj|min|sus|dim|aug|add)?$/;
const SURE_CHORD = /^(?:[A-G][#b♯♭]?(?:maj|min|sus|dim|aug)|[BCDFG][#b♯♭]?m|[A-G][#b♯♭]m)$/;

// A printed line with its chord names or non-lyric labels taken out; nothing is left of a line that is mostly chord names
// or a tempo/part/publisher label ("a tempo", "Treble II", "PP sempre sim", "ISBN FISCHER UPC").
// The same chord rule is without_chords in tools/omr-service/verse_rows.py.
export function withoutChords(row) {
  const texts = row.map(hit => hit.text.replace(/[^\p{L}\p{N}♯♭#]+$/u, ''));
  if (NON_LYRIC_LINE.test(texts.join(' ').trim())) return [];
  if (texts.length && texts.every(text => LINE_MARKINGS.has(text.toLowerCase()))) return [];
  if (2 * texts.filter(text => CHORD_NAME.test(text)).length > row.length) return [];
  return row.filter((_, i) => !SURE_CHORD.test(texts[i]));
}

// Sort words into printed lines, outward from the staff. On curved book scans, a single lyric line can drift
// gently downward from left to right; merge non-overlapping left-to-right continuations before filtering short rows.
export function groupRows(hits, staff, scale) {
  return withinReach(printedRows(hits, staff, scale), staff.height);
}

function printedRows(hits, { height: staffHeight, textHeight }, scale) {
  let rows = [];
  for (const hit of hits.slice().sort((a, b) => a.at - b.at)) {
    const row = rows.at(-1);
    if (row && hit.at - rowAt(row) < Math.max(20 * scale, staffHeight * 0.24)) row.push(hit);
    else rows.push([hit]);
  }
  // Stitch non-overlapping horizontal continuations (curved book pages where left & right ends differ in y,
  // while stacked verses always overlap horizontally and stay separate).
  const span = row => {
    const byX = row.slice().sort((a, b) => a.x - b.x);
    return { left: byX[0], right: byX.at(-1) };
  };
  let merged = true;
  while (merged && rows.length > 1) {
    merged = false;
    for (let i = 0; i < rows.length && !merged; i++) {
      for (let j = i + 1; j < rows.length && !merged; j++) {
        const a = span(rows[i]), b = span(rows[j]);
        const [first, second] = a.left.x <= b.left.x ? [a, b] : [b, a];
        // Must NOT overlap horizontally, and must continue smoothly at the seam.
        if (first.right.x >= second.left.x - staffHeight * 0.2) continue;
        if (Math.abs(second.left.at - first.right.at) > staffHeight * 0.65) continue;
        rows[i].push(...rows[j]);
        rows.splice(j, 1);
        merged = true;
      }
    }
  }
  rows.sort((a, b) => rowAt(a) - rowAt(b));
  // Not words: a line of stray single letters (beams and stems misread), or one in small print.
  return rows.map(withoutChords).filter(row => row.length > 1 && row.some(hit => /\p{L}{2}/u.test(hit.text)) &&
    median(row.map(hit => hit.height)) >= textHeight * 0.72);
}

// Past the usual reach, only keep lines that carry straight on from the verse above.
function withinReach(rows, staffHeight) {
  for (let i = 1; i < rows.length; i++) {
    const usual = i > 1 ? spacingOf(rows.slice(0, i)) : 0.7 * staffHeight;
    if (rowAt(rows[i]) > USUAL_REACH * staffHeight && rowAt(rows[i]) - rowAt(rows[i - 1]) > 1.5 * usual) return rows.slice(0, i);
  }
  return rows;
}

function printedNumber(row, marks, staffHeight) {
  const left = Math.min(...row.map(hit => hit.x - hit.tolerance));
  const at = rowAt(row);
  const near = marks.filter(mark => Math.abs(mark.at - at) < 0.3 * staffHeight &&
    left - mark.x > -0.5 * staffHeight && left - mark.x < 2.5 * staffHeight);
  return near.sort((a, b) => Math.abs(a.at - at) - Math.abs(b.at - at))[0]?.number;
}

function fromPrinted(slots, printed) {
  const known = printed.flatMap((number, i) => number ? [i] : []);
  if (!known.length) return null;
  const numbers = slots.map(slot => {
    const nearest = known.reduce((a, b) => Math.abs(slots[b] - slot) < Math.abs(slots[a] - slot) ? b : a);
    return printed[nearest] + slot - slots[nearest];
  });
  // Misread numbers: count the lines instead.
  return numbers[0] < 1 || numbers.some((n, i) => i && n <= numbers[i - 1]) ? null : numbers;
}

// Remembers the verses printed so far, so later lines of music keep the same numbers.
export class VerseNumbers {
  verses = [];
  spacing = null; // between two verses, in staff heights
  aboveLean = 0; // over 0 when words printed above shared staffs have been the lower voice's (linesAbove)

  number(rows, marks, staffHeight) {
    if (!rows.length) return [];
    const ys = rows.map(row => rowAt(row) / staffHeight);
    const printed = rows.map(row => printedNumber(row, marks, staffHeight));
    const gaps = ys.slice(1).map((y, i) => y - ys[i]);
    let spacing = gaps.length ? Math.min(...gaps) : null;
    if (spacing && this.spacing && spacing > 1.5 * this.spacing) spacing = this.spacing;
    // A double gap means the line between was not read. It still counts.
    const slots = [0];
    for (const gap of gaps) slots.push(slots.at(-1) + Math.max(1, Math.round(gap / spacing)));
    let numbers = fromPrinted(slots, printed);
    if (!numbers && rows.length === 1) numbers = this.verses.length === 1 ? this.verses.slice() : [1];
    else if (!numbers) {
      if (slots.at(-1) < this.verses.length) numbers = slots.map(slot => this.verses[slot]);
      else if (rows.length <= this.verses.length) numbers = this.verses.slice(0, rows.length);
      else numbers = rows.map((_, i) => i + 1);
    }
    if (printed.some(Boolean) || numbers.length > this.verses.length) {
      this.verses = numbers.slice();
      this.spacing = spacing || this.spacing;
    }
    return numbers;
  }
}

// ==== Matching a line's words to notes

// Words between two sure matches go to the notes between them, when there is just about one note for each.
function fillGaps(words, notes, matches, fit) {
  if (matches.length < 2) return matches;
  const filled = [];
  for (let i = 0; i + 1 < matches.length; i++) {
    const [word, note] = matches[i];
    const [nextWord, nextNote] = matches[i + 1];
    filled.push(matches[i]);
    const between = (from, to) => Array.from({ length: Math.max(0, to - from - 1) }, (_, k) => from + 1 + k);
    const looseWords = between(word, nextWord);
    const looseNotes = between(note, nextNote);
    if (!looseWords.length || looseWords.length > 4 || looseNotes.length < looseWords.length || looseNotes.length > looseWords.length + 2) continue;
    const reach = w => words[w].tolerance * 2.2;
    if (looseWords.length === looseNotes.length) {
      if (looseWords.every((w, k) => Math.abs(words[w].x - notes[looseNotes[k]].x) <= reach(w))) {
        filled.push(...looseWords.map((w, k) => [w, looseNotes[k]]));
      }
    } else filled.push(...bestPairs(looseWords.length, looseNotes.length, (w, n) =>
      fit.distance(looseWords[w], looseNotes[n]) / 2.2, n => fit.cost(looseNotes[n])).map(([w, n]) => [looseWords[w], looseNotes[n]]));
  }
  filled.push(matches.at(-1));
  return filled;
}

// One-to-one pairs in reading order, as many and as close as can be. distance(word, note) is under 1 when they can pair.
// cost(note) makes a note less wanted, never forbidden: a word with nowhere else to go still gets it.
function bestPairs(words, notes, distance, cost = () => 0) {
  const score = Array.from({ length: words + 1 }, () => new Float64Array(notes + 1));
  const choice = Array.from({ length: words + 1 }, () => new Uint8Array(notes + 1));
  for (let i = 1; i <= words; i++) {
    for (let j = 1; j <= notes; j++) {
      let best = score[i - 1][j];
      let take = 1;
      if (score[i][j - 1] > best) [best, take] = [score[i][j - 1], 2];
      const away = distance(i - 1, j - 1);
      const gain = Math.max(0.01, 1 - away * away - cost(j - 1));
      if (away < 1 && score[i - 1][j - 1] + gain > best) [best, take] = [score[i - 1][j - 1] + gain, 3];
      score[i][j] = best;
      choice[i][j] = take;
    }
  }
  const pairs = [];
  for (let i = words, j = notes; i && j;) {
    const take = choice[i][j];
    if (take === 3) pairs.push([i - 1, j - 1]);
    if (take !== 2) i--;
    if (take !== 1) j--;
  }
  return pairs.reverse();
}

const VALID_SHORT_LEFT = /^(?:[aAiIoOyY]|[dvlmtns]['’])$/u;
const VALID_SHORT_RIGHT = /^[aAiIoOyY][.,!?;:]?$/u;
const plainWord = text => text.toLowerCase().replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');

// Check whether text can be partitioned into 1..maxParts words that each appear standalone on the same page.
function inVocab(text, vocab, maxParts) {
  if (!vocab || !vocab.size) return false;
  const clean = plainWord(text);
  if (clean.length >= 2 && vocab.has(clean)) return true;
  if (maxParts < 2 || clean.length < 4) return false;
  for (let i = 2; i <= clean.length - 2; i++) {
    if (vocab.has(clean.slice(0, i)) && inVocab(clean.slice(i), vocab, maxParts - 1)) return true;
  }
  return false;
}

// Recursively split a glued word box across spanNotes (2..3 notes) using internal CTC gaps, visual ink valleys,
// or same-page standalone vocabulary when every resulting piece lands cleanly under its assigned note.
function trySplitWord(word, spanNotes, vocab = null, depth = 0) {
  const clean = word.text.replace(/[.,!?;:]+$/, '');
  const minLen = /[’']/.test(clean) ? 4 : 5;
  if (depth >= 2 || spanNotes.length < 2 || clean.length < minLen || !word.charXs || word.charXs.length !== word.text.length) {
    return null;
  }
  const steps = [];
  for (let k = 1; k < clean.length; k++) steps.push(word.charXs[k] - word.charXs[k - 1]);
  if (!steps.length) return null;
  const medStep = median(steps);
  const hasInk = Array.isArray(word.inkGaps) && word.inkGaps.length === word.text.length - 1;
  const medInk = hasInk ? median(word.inkGaps.slice(0, clean.length - 1)) : null;
  const wLeft = word.x - (word.width || 0) / 2;
  const wRight = word.x + (word.width || 0) / 2;
  const wordH = word.height || 24;
  const halfChar = Math.max(2, medStep * 0.45);
  const scale = word.tolerance ? Math.max(0.5, word.tolerance / 55) : 1;

  let best = null;
  for (let k = 1; k < clean.length; k++) {
    if (/[’']/.test(word.text[k])) continue;
    const leftText = word.text.slice(0, k);
    const rightText = word.text.slice(k);
    const leftLetters = leftText.replace(/[^\p{L}]/gu, '');
    const rightLetters = rightText.replace(/[^\p{L}]/gu, '');
    if (leftLetters.length < 2 && !VALID_SHORT_LEFT.test(leftText)) continue;
    if (rightLetters.length < 2 && !VALID_SHORT_RIGHT.test(rightText)) continue;

    const splitX = (word.charXs[k - 1] + word.charXs[k]) / 2;
    const splitMargin = Math.max(20, wordH * 0.7);
    // Partition spanNotes around splitX.
    let p = 0;
    while (p < spanNotes.length && spanNotes[p].x < splitX) p++;
    if (p === 0 && spanNotes[0].x <= splitX + splitMargin) p = 1;
    else if (p === spanNotes.length && spanNotes.at(-1).x >= splitX - splitMargin) p = spanNotes.length - 1;
    if (p <= 0 || p >= spanNotes.length) continue;
    const leftNotes = spanNotes.slice(0, p);
    const rightNotes = spanNotes.slice(p);
    if (splitX < leftNotes.at(-1).x - splitMargin || splitX > rightNotes[0].x + splitMargin) continue;

    const step = word.charXs[k] - word.charXs[k - 1];
    const gapRatio = step / Math.max(1, medStep);
    const inkGap = hasInk ? word.inkGaps[k - 1] : null;
    const camel = /\p{Ll}/u.test(word.text[k - 1]) && /\p{Lu}/u.test(word.text[k]);
    const afterApos = /[’']/.test(word.text[k - 1]) && VALID_SHORT_LEFT.test(leftText);
    const vocabMatch = Boolean(
      vocab && leftLetters.length >= 2 && rightLetters.length >= 2 &&
      inVocab(leftText, vocab, leftNotes.length) && inVocab(rightText, vocab, rightNotes.length)
    );

    let gapStrength = 0;
    if (vocabMatch) {
      // Both sides appear as standalone words on this same page (zero-space collisions like "themoonhome", "Bringme").
      gapStrength = 2.4 + Math.min(1, gapRatio * 0.3);
    } else if (inkGap !== null) {
      const strongVisual = inkGap >= Math.max(5, wordH * 0.24, (medInk ?? 0) * 2.2) && gapRatio >= 1.30;
      const strongCtc = gapRatio >= 1.55 && inkGap >= Math.max(2, wordH * 0.08);
      if (strongVisual) gapStrength = gapRatio + inkGap / Math.max(4, wordH * 0.25);
      else if (strongCtc) gapStrength = gapRatio;
      else if (camel && inkGap >= 1) gapStrength = 1.6;
      else if (afterApos && inkGap >= Math.max(2, wordH * 0.08)) gapStrength = 1.5;
      else continue;
    } else {
      if (gapRatio >= 1.50) gapStrength = gapRatio;
      else if (camel) gapStrength = 1.6;
      else if (afterApos && gapRatio >= 1.15) gapStrength = 1.5;
      else continue;
    }

    const lX0 = wLeft;
    const lX1 = Math.max(lX0 + 8, Math.min(wRight, word.charXs[k - 1] + halfChar));
    const rX0 = Math.min(wRight - 8, Math.max(wLeft, word.charXs[k] - halfChar));
    const rX1 = wRight;
    const lW = lX1 - lX0, rW = rX1 - rX0;
    const leftPiece = {
      ...word, text: leftText, x: (lX0 + lX1) / 2, width: lW, hyphen: false, extendTo: null,
      tolerance: Math.min(word.tolerance, Math.max(32 * scale, lW * 0.35 + 34 * scale)),
      charXs: word.charXs.slice(0, k), inkGaps: hasInk ? word.inkGaps.slice(0, k - 1) : undefined
    };
    const rightPiece = {
      ...word, text: rightText, x: (rX0 + rX1) / 2, width: rW, hyphen: word.hyphen,
      tolerance: Math.min(word.tolerance, Math.max(32 * scale, rW * 0.35 + 34 * scale)),
      charXs: word.charXs.slice(k), inkGaps: hasInk ? word.inkGaps.slice(k) : undefined
    };

    let leftOut = null, rightOut = null, totalErr = 0;
    if (leftNotes.length === 1) {
      const err = Math.abs(leftPiece.x - leftNotes[0].x);
      if (err > leftPiece.tolerance) continue;
      leftOut = [leftPiece];
      totalErr += err;
    } else {
      leftOut = trySplitWord(leftPiece, leftNotes, vocab, depth + 1);
      if (!leftOut) continue;
      totalErr += leftOut.reduce((s, pw, idx) => s + Math.abs(pw.x - leftNotes[idx].x), 0);
    }
    if (rightNotes.length === 1) {
      const err = Math.abs(rightPiece.x - rightNotes[0].x);
      if (err > rightPiece.tolerance) continue;
      rightOut = [rightPiece];
      totalErr += err;
    } else {
      rightOut = trySplitWord(rightPiece, rightNotes, vocab, depth + 1);
      if (!rightOut) continue;
      totalErr += rightOut.reduce((s, pw, idx) => s + Math.abs(pw.x - rightNotes[idx].x), 0);
    }

    const score = gapStrength * 100 - totalErr * 0.25;
    if (!best || score > best.score) best = { score, pieces: [...leftOut, ...rightOut] };
  }
  return best ? best.pieces : null;
}

function splitGluedRow(words, notes, sure, vocab = null) {
  if (words.length === 0 || notes.length < 2) return null;
  const owner = new Map();
  for (const [wi, ni] of sure) owner.set(ni, wi);
  let changed = false;
  const expanded = [];
  for (let wi = 0; wi < words.length; wi++) {
    const w = words[wi];
    const clean = w.text.replace(/[.,!?;:]+$/, '');
    const minLen = /[’']/.test(clean) ? 4 : 5;
    if (clean.length < minLen || !w.charXs || w.charXs.length !== w.text.length || !w.width) {
      expanded.push(w);
      continue;
    }
    const wLeft = w.x - w.width / 2;
    const wRight = w.x + w.width / 2;
    const slack = Math.max(22, (w.height || 24) * 0.8);
    const prev = words[wi - 1], next = words[wi + 1];
    const spanNotes = [];
    for (let ni = 0; ni < notes.length; ni++) {
      const n = notes[ni];
      if (n.x < wLeft - slack || n.x > wRight + slack) continue;
      const claimedBy = owner.get(ni);
      if (claimedBy !== undefined && claimedBy !== wi) continue;
      if (prev && n.x < wLeft && Math.abs(n.x - prev.x) < Math.abs(n.x - wLeft)) continue;
      if (next && n.x > wRight && Math.abs(n.x - next.x) < Math.abs(n.x - wRight)) continue;
      spanNotes.push(n);
    }
    const pieces = spanNotes.length >= 2 && spanNotes.length <= 3 ? trySplitWord(w, spanNotes, vocab) : null;
    if (pieces) {
      expanded.push(...pieces);
      changed = true;
    } else {
      expanded.push(w);
    }
  }
  return changed ? expanded : null;
}

const CENTRED = 0.2; // how far, in tolerances, a word's middle can be from a note it is centred under

// How well each word of a line fits each note. A syllable held over slurred or tied notes, or over a run of close ones,
// is printed from the first note rightward, so its middle can stand nearer the second; there its left edge counts too.
// Otherwise a word stands under the note nearest its middle: a line or a wide hyphen gap after it says that it is held,
// not from where.
function rowFit(words, notes, leads) {
  const nearest = words.map(word => notes.reduce((best, note) =>
    !best || Math.abs(note.x - word.x) < Math.abs(best.x - word.x) ? note : best, null));
  const isHeld = note => notes.some(first => leads?.get(first.note)?.has(note.note));
  const underLine = note => words.some((word, i) => word.extendTo && (note !== nearest[i] || isHeld(note)) &&
    note.x > word.x && note.x <= word.extendTo + 0.3 * word.height);
  const costs = notes.map(note => underLine(note) ? 0.5 : 0);
  // The first note of a run, too close together for a syllable each, before the next word.
  const startsRun = (word, i, n) => {
    const second = notes[n + 1], third = notes[n + 2], next = words[i + 1], close = 1.5 * word.height;
    if (!third || second !== nearest[i] || Math.abs(second.x - word.x) <= CENTRED * word.tolerance) return false;
    if (second.x - notes[n].x > close || third.x - second.x > close) return false;
    const right = word.x + word.width / 2, gapEnd = next ? next.x - next.width / 2 : Infinity;
    return third.x < gapEnd && Boolean(word.extendTo || word.hyphen && next && gapEnd - right > 2.5 * word.height);
  };
  const startsAt = (w, n) => {
    const held = leads?.get(notes[n].note);
    return held && (notes[n] === nearest[w] || held.has(nearest[w].note)) || startsRun(words[w], w, n);
  };
  return {
    cost: n => costs[n],
    distance(w, n) {
      const word = words[w], note = notes[n];
      const middle = Math.abs(word.x - note.x);
      if (!word.width || word.x <= note.x || !startsAt(w, n)) return middle / word.tolerance;
      return Math.min(middle, Math.abs(word.x - word.width / 2 + 0.35 * word.height - note.x)) / word.tolerance;
    }
  };
}

// leads (from leadingNotes) are the notes whose syllable may be held over the next ones.
export function matchRow(row, staffNotes, vocab = null, leads = null) {
  let words = row.slice().sort((a, b) => a.x - b.x);
  const left = Math.min(...words.map(w => w.x - Math.max(w.tolerance, (w.width || 0) / 2)));
  const right = Math.max(...words.map(w => w.x + Math.max(w.tolerance, (w.width || 0) / 2)));
  const notes = staffNotes.filter(n => n.x >= left && n.x <= right).sort((a, b) => a.x - b.x);
  let fit = rowFit(words, notes, leads);
  let sure = bestPairs(words.length, notes.length, fit.distance, fit.cost);
  const split = splitGluedRow(words, notes, sure, vocab);
  if (split) {
    words = split;
    fit = rowFit(words, notes, leads);
    sure = bestPairs(words.length, notes.length, fit.distance, fit.cost);
  }
  return fillGaps(words, notes, sure, fit).map(([w, n]) => ({
    note: notes[n].note, x: notes[n].x, text: words[w].text, hyphen: words[w].hyphen,
    uncertain: words[w].uncertain || !sure.some(pair => pair[0] === w && pair[1] === n)
  }));
}

function matchLines(hits, notes, staff, scale, vocab, leads) {
  const lines = groupRows(hits, staff, scale)
    .map(row => ({ row, matches: matchRow(row, notes, vocab, leads) }))
    .filter(line => line.matches.length);
  while (lines.length && lines.at(-1).matches.length < 2) lines.pop();
  return lines;
}

// Small words for the other voice, sung while the line above rests or holds: not a new verse.
function isEcho(matches, above, lowerNotes) {
  const notes = matches.map(m => m.note);
  return !above.some(m => notes.includes(m.note)) && notes.filter(n => lowerNotes.has(n)).length >= 0.6 * notes.length;
}

// Where a line carries on alone after (or before) every verse stops: that part is the chorus.
function chorusStart(rows, index) {
  const others = rows.filter((xs, i) => i !== index && xs.length);
  if (!others.length || !rows[index].length) return null;
  const last = Math.max(...others.flat());
  const first = Math.min(...others.flat());
  if (rows[index].filter(x => x > last).length >= 3) return x => x > last;
  if (rows[index].filter(x => x < first).length >= 3) return x => x < first;
  return null;
}

function writeLine(doc, matches, verse, inChorus, placement) {
  let open = false;
  let added = 0;
  for (const { note, x, text, hyphen, uncertain } of matches) {
    const number = String(inChorus?.(x) ? 1 : verse);
    if ([...note.children].some(el => el.localName === 'lyric' && el.getAttribute('number') === number)) {
      open = hyphen;
      continue;
    }
    const lyric = doc.createElement('lyric');
    lyric.setAttribute('number', number);
    if (placement) lyric.setAttribute('placement', placement);
    if (uncertain) lyric.setAttribute('data-uncertain', '1');
    const syllabic = doc.createElement('syllabic');
    syllabic.textContent = hyphen ? (open ? 'middle' : 'begin') : (open ? 'end' : 'single');
    open = hyphen;
    const word = doc.createElement('text');
    word.textContent = text;
    lyric.append(syllabic, word);
    note.append(lyric);
    added++;
  }
  return added;
}

// Number the matched lines of words, then write them on their notes.
function writeVerses(doc, lines, staff, verseNumbers, { marks = [], lowerNotes = new Set(), placement }) {
  const verses = [];
  const echoes = [];
  for (const line of lines) {
    if (verses.length && isEcho(line.matches, verses.at(-1).matches, lowerNotes)) echoes.push([verses.length - 1, line.matches]);
    else verses.push(line);
  }
  const numbers = verseNumbers.number(verses.map(v => v.row), marks, staff.height);
  const xs = verses.map(v => v.matches.map(m => m.x));
  return verses.reduce((sum, v, i) => sum + writeLine(doc, v.matches, numbers[i], chorusStart(xs, i), placement), 0) +
    echoes.reduce((sum, [i, matches]) => sum + writeLine(doc, matches, numbers[i], null, placement), 0);
}

// The stretch where one voice sings words printed above the staff, or null. A title or verse from the Bible above a
// hymn is not sung: there the two voices share their notes, so few notes belong to the other voice alone.
function ownWordsStretch(voice, other, sung) {
  const xs = voice.filter(n => sung.has(n.note)).map(n => n.x);
  if (xs.length < Math.min(4, Math.max(2, 0.3 * voice.length))) return null;
  const left = Math.min(...xs);
  const right = Math.max(...xs);
  const inside = notes => notes.filter(n => n.x >= left && n.x <= right).length;
  return inside(other) >= 0.4 * inside(voice) ? [left, right] : null;
}

// The words over a staff are usually the upper voice's, but some engravers put the lower voice's there: take the
// voice whose notes stand under them more closely. Where the two fit about alike, go by
// the song's other staffs (songLean).
function linesAbove(staff, scale, vocab, leads, songLean = null) {
  const fit = lines => lines.reduce((sum, { row, matches }) => sum + matches.reduce((total, match) => {
    const away = Math.min(...row.map(hit => Math.abs(hit.x - match.x) / hit.tolerance));
    return total + 1 - Math.min(1, away) ** 2;
  }, 0), 0);
  const upper = matchLines(staff.aboveHits, staff.notes, staff, scale, vocab, leads);
  const lower = matchLines(staff.aboveHits, staff.lower, staff, scale, vocab, leads);
  const lean = fit(lower) - fit(upper);
  return (Math.abs(lean) > 1 ? lean : songLean ?? lean) > 0.5
    ? { lines: lower, voice: staff.lower, other: staff.notes, lean }
    : { lines: upper, voice: staff.notes, other: staff.lower, lean };
}

// The lines of words over a shared staff that one of its voices really sings, and that voice. A title there is printed
// larger, and a Bible verse or tempo doesn't stand over the notes.
// proved is whether some staff of the page certainly has such a line; then others may miss a few notes.
function ownLines(staff, scale, vocab, leads, { proved = false, songLean } = {}) {
  const none = { lines: [], voice: staff.notes, other: staff.lower, stretch: null, lean: 0 };
  if (!staff.lower.length || !staff.aboveHits.length) return none;
  const found = linesAbove(staff, scale, vocab, leads, songLean);
  const size = median(staff.hits.length ? staff.hits.map(hit => hit.height) : [staff.textHeight]);
  const lines = found.lines.filter(({ row }) => standsOver(row, found.voice, proved) && Math.abs(median(row.map(hit => hit.height)) / size - 1) < 0.35);
  const stretch = ownWordsStretch(found.voice, found.other, new Set(lines.flatMap(line => line.matches.map(m => m.note))));
  return stretch ? { ...found, lines, stretch } : none;
}

// Whether nearly every word of a line stands at a note of its own, unlike a Bible verse or tempo printed there.
function standsOver(row, notes, proved) {
  const used = new Set();
  for (const hit of row) {
    const away = note => Math.abs(note.x - hit.x);
    const near = notes.reduce((best, note) => !best || away(note) < away(best) ? note : best, null);
    if (near && away(near) < hit.tolerance) used.add(near);
  }
  return used.size >= (proved ? 0.7 * row.length : Math.min(0.85 * row.length, row.length - 1)); // a note may have been missed
}

// Between two staffs every line of words is first taken for the staff above it. Where each voice has its own words
// (sopranos over the staff, altos under it), the lowest lines there are the next staff's upper voice's: they stand
// apart from the verses and close over that staff, and are no more than the sopranos have. Without all of that they stay, as in
// a hymn, where a verse that couldn't be read leaves a gap too.
function giveLinesToStaffBelow(staffs, scale, vocab, leads, proved) {
  const own = Math.max(0, ...staffs.map(staff => ownLines(staff, scale, vocab, leads, { proved }).lines.length));
  if (!own) return;
  for (const [i, below] of staffs.entries()) {
    const staff = staffs[i - 1];
    if (!staff || !below.notes.length || !below.lower.length || below.aboveHits.length) continue;
    const all = printedRows(staff.hits, staff, scale);
    const split = count => {
      const rows = all.slice(0, -count), moved = all.slice(-count);
      if (!rows.length) return false;
      const verses = [rows, moved].filter(group => group.length > 1).map(spacingOf);
      return rowAt(moved[0]) - rowAt(rows.at(-1)) >= 1.4 * (verses.length ? Math.min(...verses) : 0.7 * staff.height);
    };
    // A refrain can have fewer lines than the verses elsewhere on the page.
    let count = own;
    while (count && !split(count)) count--;
    if (!count) continue;
    const moved = all.slice(-count);
    const kept = withinReach(all, staff.height).includes(moved.at(-1));
    const over = median(moved.at(-1).map(hit => staffY(below, hit.x) - hit.y));
    if (over > (kept ? 1.9 : 2.2) * below.height || over >= rowAt(moved.at(-1))) continue;
    if (!moved.every(row => standsOver(row, below.notes, proved) || standsOver(row, below.lower, proved))) continue;
    staff.hits = staff.hits.filter(hit => !moved.some(row => row.includes(hit)));
    below.aboveHits = moved.flat().filter(hit => !ABOVE_MARKINGS.has(hit.text.toLowerCase().replace(/[.,:;]$/, '')))
      .map(hit => ({ ...hit, at: Math.abs(hit.y - staffY(below, hit.x)) }));
  }
}

export function attachLyrics(doc, staffs, width, verseNumbers, { fromOcr = false } = {}) {
  const scale = width / 2500;
  // Same-page standalone word set for language-agnostic note-guided splitting of zero-space collisions.
  const vocab = new Set();
  for (const staff of staffs) {
    for (const hit of [...staff.hits, ...staff.aboveHits]) {
      const clean = plainWord(hit.text);
      if (clean.length >= 2) vocab.add(clean);
    }
  }
  const leads = leadingNotes(doc);
  const proved = staffs.some(staff => ownLines(staff, scale, vocab, leads).lines.length);
  giveLinesToStaffBelow(staffs, scale, vocab, leads, proved);
  for (const staff of staffs) verseNumbers.aboveLean += ownLines(staff, scale, vocab, leads, { proved }).lean;
  let added = 0;
  for (const staff of staffs) {
    const { notes: upper, lower } = staff;
    if (!lower.length) {
      added += writeVerses(doc, matchLines(staff.hits, upper, staff, scale, vocab, leads), staff, verseNumbers, { marks: staff.marks });
      continue;
    }
    // A voice with its own words above the staff leaves the words below to the other.
    const { lines: above, voice, other, stretch: own } = ownLines(staff, scale, vocab, leads, { proved, songLean: verseNumbers.aboveLean });
    // Over a staff the first verse is the line farthest from it.
    const far = Math.max(0, ...above.flatMap(line => line.row.map(hit => hit.at)));
    const downwards = above.map(line => ({ ...line, row: line.row.map(hit => ({ ...hit, at: far - hit.at })) })).reverse();
    added += writeVerses(doc, downwards, staff, verseNumbers, { placement: 'above' });
    // Both voices share the words below, except where one has its own. Two noteheads side by side are still one
    // beat, and one syllable.
    const shared = voice.filter(n => !(own && n.x >= own[0] && n.x <= own[1]));
    const [first, second] = voice === upper ? [shared, other] : [other, shared];
    const singers = [...first, ...second.filter(n => first.every(o => Math.abs(n.x - o.x) > 0.35 * staff.height))];
    added += writeVerses(doc, matchLines(staff.hits, singers, staff, scale, vocab, leads), staff, verseNumbers, {
      marks: staff.marks, lowerNotes: new Set(lower.map(n => n.note)), placement: above.length ? 'below' : undefined
    });
  }
  if (fromOcr && added) harmonizeRepeatedLyrics(doc);
  return added;
}

// ==== Intra-song repeated-phrase consensus (language-agnostic)

const normSyllable = text => text.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');

function editDistance(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const keep = prev[j];
      prev[j] = a[i - 1] === b[j - 1] ? diag : 1 + Math.min(diag, prev[j], prev[j - 1]);
      diag = keep;
    }
  }
  return prev[b.length];
}

// Extract sung phrases per (part, staff, voice, verse) so two-voice staves and grand-staff parts never interleave.
function extractPhrases(doc) {
  const parts = [...doc.documentElement.children].filter(el => el.localName === 'part');
  const phrases = [];
  for (const part of parts) {
    const verses = new Set();
    for (const lyr of part.querySelectorAll('note > lyric')) verses.add(lyr.getAttribute('number') || '1');
    for (const verse of verses) {
      const active = new Map(); // key: `${staff}:${voice}` -> current phrase slots
      const flushKey = key => {
        const current = active.get(key);
        if (current && current.length >= 4 && current.filter(s => s.text).length >= 3) {
          const placements = current.map(s => s.lyr?.getAttribute('placement')).filter(Boolean);
          const placement = placements.length
            ? placements.sort((a, b) => placements.filter(x => x === b).length - placements.filter(x => x === a).length)[0]
            : null;
          phrases.push({ verse, placement, slots: current });
        }
        active.delete(key);
      };
      for (const measure of [...part.children].filter(el => el.localName === 'measure')) {
        for (const item of [...measure.children]) {
          if (item.localName !== 'note' || child(item, 'chord') || child(item, 'grace') || child(item, 'cue')) continue;
          const key = `${childText(item, 'staff') || '1'}:${childText(item, 'voice') || '1'}`;
          if (!child(item, 'pitch')) { flushKey(key); continue; }
          if (tiedStop(item)) continue;
          const lyr = [...item.children].find(c => c.localName === 'lyric' && (c.getAttribute('number') || '1') === verse);
          const text = lyr ? childText(lyr, 'text').trim() : '';
          const syl = lyr ? childText(lyr, 'syllabic').trim() : '';
          const uncertain = Boolean(lyr && lyr.getAttribute('data-uncertain') === '1');
          if (!active.has(key)) active.set(key, []);
          active.get(key).push({ note: item, lyr, text, norm: normSyllable(text), hyphen: syl === 'begin' || syl === 'middle', uncertain });
        }
      }
      for (const key of [...active.keys()]) flushKey(key);
    }
  }
  return phrases;
}

function setSyllable(doc, slot, verse, text, hyphen, open, placement = null) {
  let lyr = slot.lyr;
  if (!lyr) {
    lyr = doc.createElement('lyric');
    lyr.setAttribute('number', verse);
    if (placement) lyr.setAttribute('placement', placement);
    const syl = doc.createElement('syllabic');
    const txt = doc.createElement('text');
    lyr.append(syl, txt);
    slot.note.append(lyr);
    slot.lyr = lyr;
  }
  const syl = child(lyr, 'syllabic') || lyr.insertBefore(doc.createElement('syllabic'), lyr.firstChild);
  const txt = child(lyr, 'text') || lyr.appendChild(doc.createElement('text'));
  txt.textContent = text;
  syl.textContent = hyphen ? (open ? 'middle' : 'begin') : (open ? 'end' : 'single');
  slot.text = text;
  slot.norm = normSyllable(text);
  slot.hyphen = hyphen;
}

// Vote across repeated phrases in the same score (across bars and voices) to fix 1-off OCR typos,
// restore dropped hyphens, and fill isolated blank-note holes.
export function harmonizeRepeatedLyrics(doc) {
  const phrases = extractPhrases(doc);
  if (phrases.length < 2) return 0;
  const clusters = [];
  for (const phrase of phrases) {
    let bestCluster = null, bestScore = 0;
    for (const cluster of clusters) {
      const ref = cluster[0];
      if (ref.slots.length !== phrase.slots.length) continue;
      let compared = 0, matched = 0;
      for (let i = 0; i < ref.slots.length; i++) {
        const a = ref.slots[i].norm, b = phrase.slots[i].norm;
        if (!a || !b) continue;
        compared++;
        if (a === b || (Math.max(a.length, b.length) >= 3 && editDistance(a, b) <= 1)) matched++;
      }
      const ratio = compared >= 3 ? matched / compared : 0;
      if (ratio >= 0.6 && ratio > bestScore) { bestScore = ratio; bestCluster = cluster; }
    }
    if (bestCluster) bestCluster.push(phrase);
    else clusters.push([phrase]);
  }
  let fixes = 0;
  for (const cluster of clusters) {
    if (cluster.length < 2) continue;
    const len = cluster[0].slots.length;
    const canonical = [];
    for (let i = 0; i < len; i++) {
      const counts = new Map();
      let hyphenVotes = 0, filled = 0;
      for (const p of cluster) {
        const s = p.slots[i];
        if (!s.norm) continue;
        filled++;
        if (s.hyphen) hyphenVotes++;
        const entry = counts.get(s.norm) || { count: 0, forms: new Map() };
        entry.count++;
        entry.forms.set(s.text, (entry.forms.get(s.text) || 0) + 1);
        counts.set(s.norm, entry);
      }
      let winner = null;
      for (const [norm, entry] of counts) {
        if (!winner || entry.count > winner.count) winner = { norm, ...entry };
      }
      const bestForm = winner && [...winner.forms.entries()].sort((a, b) => b[1] - a[1])[0][0];
      canonical.push({
        norm: winner?.norm || '',
        text: bestForm || '',
        count: winner?.count || 0,
        filled,
        hyphen: filled > 0 && hyphenVotes * 2 >= filled
      });
    }
    for (const p of cluster) {
      let open = false;
      for (let i = 0; i < len; i++) {
        const s = p.slots[i], c = canonical[i];
        let text = s.text, hyphen = s.hyphen, changed = false;
        // Fill isolated missing syllable when >=2 other occurrences agree with strong majority.
        if (!s.lyr && c.count >= 2 && c.count >= cluster.length * 0.6) {
          text = c.text;
          hyphen = c.hyphen;
          changed = true;
        } else if (s.uncertain && s.norm && c.norm && s.norm !== c.norm && c.count >= 2) {
          const dist = editDistance(s.norm, c.norm);
          if (c.count >= c.filled * 0.6 && (dist <= 1 || (c.norm.length >= 4 && dist <= 2))) {
            text = c.text;
            changed = true;
          }
        }
        if (s.uncertain && c.norm === normSyllable(text) && c.hyphen && !hyphen && c.count >= 2) {
          hyphen = true;
          changed = true;
        }
        if (changed) {
          setSyllable(doc, s, p.verse, text, hyphen, open, p.placement);
          fixes++;
        } else if (s.uncertain && open) {
          const syl = child(s.lyr, 'syllabic');
          if (syl) {
            if (!hyphen && syl.textContent === 'single') syl.textContent = 'end';
            else if (hyphen && syl.textContent === 'begin') syl.textContent = 'middle';
          }
        }
        open = text ? hyphen : false;
      }
    }
  }
  return fixes;
}
