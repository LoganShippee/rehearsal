// Which notes a page's words belong to, and which verse each line of them is. The rules are the Mac scanner's
// (collect_lyric_rows, match_lyric_row_with_confidence and add_lyrics in tools/omr-service/homr_vision.py, and
// verse_rows.py); only the way of finding the staffs differs. All coordinates are pixels of the page image.

export function median(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

// Printed between the staves but never sung (numbers and © are already gone from these words).
const MARKINGS = new Set(['P', 'J', 'mf', 'mt', 'mp', 'cresc', 'S', 'T', 'B', 'ALTO', 'TENOR', 'BASS', 'SOPRANO']);
const ABOVE_MARKINGS = new Set(['a', 'tempo', 'rit', 'rall', 'accel', 'dim', 'poco', 'molto', 'espr', 'legato',
  'staccato', 'dolce', 'f', 'ff', 'fff', 'pp', 'ppp', 'fp', 'sfz']);
const RIGHTS_NOTICE = /[©℗]\W*\d{4}|\bcopyright\b\W*\d{4}|\ball rights reserved\b|\bunauthori[sz]ed (?:copying|reproduction|duplication|use)\b|\bimportant notice\b|\b(?:reprinted|used) by permission\b|\blicen[cs]ed (?:to|for)\b/i;
const USUAL_REACH = 3.6; // staff heights below a staff that can still hold its words
const STEPS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

// ==== The staffs on the page

// Where the five-line staffs are printed: each one's middle (at the middle of the page), height and tilt. Looked
// for in narrow upright slices, so a crooked scan still shows level lines in each one. (The music reader's own line
// bounds are boxes, which a tilted staff stretches.)
export function findStaffs({ data, width, height }) {
  const slices = 16;
  const sliceWidth = Math.floor(width / 48);
  const thickest = Math.max(6, width / 250);
  const found = [];
  for (let slice = 0; slice < slices; slice++) {
    const left = Math.round(width * (0.08 + 0.84 * (slice + 0.5) / slices) - sliceWidth / 2);
    const lines = [];
    let from = -1;
    for (let y = 0; y <= height; y++) {
      let dark = 0;
      if (y < height) {
        for (let x = left; x < left + sliceWidth; x++) dark += data[(y * width + x) * 4 + 1] < 170 ? 1 : 0;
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
    const group = groups.find(g => Math.abs(g.at(-1).y - piece.y) < piece.height * 0.3);
    if (group) group.push(piece);
    else groups.push([piece]);
  }
  return groups.filter(group => group.length >= 5).map(group => {
    const slopes = [];
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        if (group[j].x - group[i].x > width * 0.2) slopes.push((group[j].y - group[i].y) / (group[j].x - group[i].x));
      }
    }
    const slope = slopes.length ? Math.max(-0.035, Math.min(0.035, median(slopes))) : 0;
    return {
      y: median(group.map(p => p.y - slope * (p.x - width / 2))), x: width / 2,
      height: median(group.map(p => p.height)), slope
    };
  }).sort((a, b) => a.y - b.y);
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

// Every printed staff of the page, top to bottom, with the notes that can take words.
export function pageStaffs(doc, lines, found, width, height) {
  const parts = [...doc.documentElement.children].filter(el => el.localName === 'part');
  const piano = pianoPart(parts);
  const beatX = beatPositions(parts);
  const staffs = [];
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
          if (!groups.has(key)) groups.set(key, { sung: part !== piano, ys: [], bars: new Map() });
          const group = groups.get(key);
          group.ys.push(position[1]);
          if (child(note, 'chord')) continue;
          if (!group.bars.has(bar)) group.bars.set(bar, []);
          group.bars.get(bar).push({
            note, x: beatX.get(note) ?? position[0], voice: childText(note, 'voice') || '1'
          });
        }
      }
    }
    const taken = new Set();
    for (const group of [...groups.values()].sort((a, b) => median(a.ys) - median(b.ys))) {
      const center = median(group.ys);
      let printed = null;
      for (const staff of found) {
        if (taken.has(staff) || Math.abs(staff.y - center) > usual * 1.5) continue;
        if (!printed || Math.abs(staff.y - center) < Math.abs(printed.y - center)) printed = staff;
      }
      if (printed) taken.add(printed);
      const staff = {
        ...(printed || { y: center, x: width / 2, height: usual, slope: 0 }),
        sung: group.sung, notes: [], lower: [], hits: [], aboveHits: [], marks: []
      };
      if (group.sung) for (const notes of group.bars.values()) placeBar(staff, notes);
      staffs.push(staff);
    }
  }
  return staffs.sort((a, b) => a.y - b.y);
}

// ==== Which staff each word goes with

const staffY = (staff, x) => staff.y + staff.slope * (x - staff.x);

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

// words are {text, x (middle), y (middle), width, height, hyphen, confidence}; marks are printed verse numbers.
export function collectRows(words, marks, staffs, width, height) {
  if (!staffs.length) return;
  const scale = width / 2500;
  for (const word of sungWords(words, staffs)) {
    const { text, x, y } = word;
    if (word.height < 0.004 * height || word.height > 0.025 * height) continue;
    if (MARKINGS.has(text.replace(/[.,:;]$/, '')) || x <= 0.1 * width || x >= 0.966 * width) continue;
    if (word.width <= 11 * scale && !/^[aeiouy]\W*$/i.test(text)) continue;
    const hit = staff => ({
      at: Math.abs(y - staffY(staff, x)), x, text, hyphen: word.hyphen, height: word.height,
      tolerance: Math.min(82 * scale, word.width * 0.32 + 38 * scale), uncertain: word.confidence < 85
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
  const heights = staffs.flatMap(staff => [...staff.hits, ...staff.aboveHits].map(hit => hit.height));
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

// A printed line with its chord names taken out; nothing is left of a line that is mostly chord names. The same
// rule is without_chords in tools/omr-service/verse_rows.py.
export function withoutChords(row) {
  const texts = row.map(hit => hit.text.replace(/[^\p{L}\p{N}♯♭#]+$/u, ''));
  if (2 * texts.filter(text => CHORD_NAME.test(text)).length > row.length) return [];
  return row.filter((_, i) => !SURE_CHORD.test(texts[i]));
}

// Sort words into printed lines, outward from the staff.
function groupRows(hits, { height: staffHeight, textHeight }, scale) {
  let rows = [];
  for (const hit of hits.slice().sort((a, b) => a.at - b.at)) {
    const row = rows.at(-1);
    if (row && hit.at - rowAt(row) < Math.max(20 * scale, staffHeight * 0.24)) row.push(hit);
    else rows.push([hit]);
  }
  // Not words: a line of stray single letters (beams and stems misread), or one in small print.
  rows = rows.map(withoutChords).filter(row => row.length > 1 && row.some(hit => /\p{L}{2}/u.test(hit.text)) &&
    median(row.map(hit => hit.height)) >= textHeight * 0.85);
  // Past the usual reach, only keep lines that carry straight on from the verse above.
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
function fillGaps(words, notes, matches) {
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
      Math.abs(words[looseWords[w]].x - notes[looseNotes[n]].x) / reach(looseWords[w])).map(([w, n]) => [looseWords[w], looseNotes[n]]));
  }
  filled.push(matches.at(-1));
  return filled;
}

// One-to-one pairs in reading order, as many and as close as can be. distance(word, note) is under 1 when they can pair.
function bestPairs(words, notes, distance) {
  const score = Array.from({ length: words + 1 }, () => new Float64Array(notes + 1));
  const choice = Array.from({ length: words + 1 }, () => new Uint8Array(notes + 1));
  for (let i = 1; i <= words; i++) {
    for (let j = 1; j <= notes; j++) {
      let best = score[i - 1][j];
      let take = 1;
      if (score[i][j - 1] > best) [best, take] = [score[i][j - 1], 2];
      const away = distance(i - 1, j - 1);
      if (away < 1 && score[i - 1][j - 1] + 1 - away * away > best) [best, take] = [score[i - 1][j - 1] + 1 - away * away, 3];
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

function matchRow(row, staffNotes) {
  const words = row.slice().sort((a, b) => a.x - b.x);
  const left = Math.min(...words.map(w => w.x - w.tolerance));
  const right = Math.max(...words.map(w => w.x + w.tolerance));
  const notes = staffNotes.filter(n => n.x >= left && n.x <= right).sort((a, b) => a.x - b.x);
  const sure = bestPairs(words.length, notes.length, (w, n) => Math.abs(words[w].x - notes[n].x) / words[w].tolerance);
  return fillGaps(words, notes, sure).map(([w, n]) => ({
    note: notes[n].note, x: notes[n].x, text: words[w].text, hyphen: words[w].hyphen,
    uncertain: words[w].uncertain || !sure.some(pair => pair[0] === w && pair[1] === n)
  }));
}

function matchLines(hits, notes, staff, scale) {
  const lines = groupRows(hits, staff, scale)
    .map(row => ({ row, matches: matchRow(row, notes) }))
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
// voice whose notes stand under them more closely.
function linesAbove(staff, scale) {
  const fit = lines => lines.reduce((sum, { row, matches }) => sum + matches.reduce((total, match) => {
    const away = Math.min(...row.map(hit => Math.abs(hit.x - match.x) / hit.tolerance));
    return total + 1 - Math.min(1, away) ** 2;
  }, 0), 0);
  const upper = matchLines(staff.aboveHits, staff.notes, staff, scale);
  const lower = matchLines(staff.aboveHits, staff.lower, staff, scale);
  return fit(lower) > fit(upper) + 0.5
    ? { lines: lower, voice: staff.lower, other: staff.notes }
    : { lines: upper, voice: staff.notes, other: staff.lower };
}

export function attachLyrics(doc, staffs, width, verseNumbers) {
  const scale = width / 2500;
  let added = 0;
  for (const staff of staffs) {
    const { notes: upper, lower } = staff;
    if (!lower.length) {
      added += writeVerses(doc, matchLines(staff.hits, upper, staff, scale), staff, verseNumbers, { marks: staff.marks });
      continue;
    }
    // A voice with its own words above the staff leaves the words below to the other.
    const { lines, voice, other } = linesAbove(staff, scale);
    const own = ownWordsStretch(voice, other, new Set(lines.flatMap(line => line.matches.map(m => m.note))));
    const above = own ? lines : [];
    added += writeVerses(doc, above, staff, verseNumbers, { placement: 'above' });
    // Both voices share the words below, except where one has its own. Two noteheads side by side are still one
    // beat, and one syllable.
    const shared = voice.filter(n => !(own && n.x >= own[0] && n.x <= own[1]));
    const [first, second] = voice === upper ? [shared, other] : [other, shared];
    const singers = [...first, ...second.filter(n => first.every(o => Math.abs(n.x - o.x) > 0.35 * staff.height))];
    added += writeVerses(doc, matchLines(staff.hits, singers, staff, scale), staff, verseNumbers, {
      marks: staff.marks, lowerNotes: new Set(lower.map(n => n.note)), placement: above.length ? 'below' : undefined
    });
  }
  return added;
}
