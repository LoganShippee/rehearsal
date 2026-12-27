// The marks the note reader doesn't know or misses: hairpins, found as two thin lines that meet, and dynamics and
// words such as "cresc." from the page's printed text. Anything unclear is left out rather than guessed.
import { staffY } from './lyric-place.js';

// ==== Hairpins

// Thin strokes that run nearly level through one band of the page, each fitted as y = at + slope * x.
function thinStrokes(pixels, dark, space, left, right, topAt, bottomAt) {
  const { data, width } = pixels;
  const thick = Math.max(3, 0.3 * space), most = 1 + 0.03 * space;
  const done = [];
  let open = [];
  const finish = stroke => {
    const { xs, ys } = stroke, n = xs.length;
    if (xs[n - 1] - xs[0] < 1.6 * space || n < 0.8 * (xs[n - 1] - xs[0])) return;
    const mx = xs.reduce((a, b) => a + b) / n, my = ys.reduce((a, b) => a + b) / n;
    let sxy = 0, sxx = 0;
    xs.forEach((x, i) => { sxy += (x - mx) * (ys[i] - my); sxx += (x - mx) ** 2; });
    const slope = sxy / sxx, at = my - slope * mx;
    const off = Math.sqrt(xs.reduce((sum, x, i) => sum + (ys[i] - at - slope * x) ** 2, 0) / n);
    if (Math.abs(slope) < 0.45 && off < 0.05 * space + 0.4) done.push({ x0: xs[0], x1: xs[n - 1], slope, at });
  };
  for (let x = left; x < right; x++) {
    const runs = [];
    let start = -1;
    for (let y = topAt(x), end = bottomAt(x); y <= end; y++) {
      const ink = y < end && data[4 * (y * width + x)] < dark;
      if (ink && start < 0) start = y;
      if (!ink && start >= 0) {
        if (y - start <= thick) runs.push((start + y - 1) / 2);
        start = -1;
      }
    }
    const next = [];
    for (const stroke of open) {
      const last = stroke.ys.at(-1), gap = x - stroke.xs.at(-1);
      let best = -1;
      runs.forEach((y, i) => {
        if (Math.abs(y - last) <= most + 0.3 * (gap - 1) && (best < 0 || Math.abs(y - last) < Math.abs(runs[best] - last))) best = i;
      });
      if (best >= 0) {
        stroke.xs.push(x);
        stroke.ys.push(runs[best]);
        stroke.used = best;
        next.push(stroke);
      } else if (gap <= 0.25 * space) next.push(stroke);
      else finish(stroke);
    }
    const taken = new Set(next.filter(stroke => stroke.xs.at(-1) === x).map(stroke => stroke.used));
    runs.forEach((y, i) => { if (!taken.has(i)) next.push({ xs: [x], ys: [y] }); });
    open = next;
  }
  open.forEach(finish);
  return done;
}

function hairpinOf(a, b, space, skew) {
  const left = Math.min(a.x0, b.x0), right = Math.max(a.x1, b.x1), middle = (left + right) / 2;
  const y = (line, x) => line.at + line.slope * x;
  const [upper, lower] = y(a, middle) < y(b, middle) ? [a, b] : [b, a];
  if (Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) < 0.75 * (right - left)) return null;
  const gapLeft = y(lower, left) - y(upper, left), gapRight = y(lower, right) - y(upper, right);
  const wide = Math.max(gapLeft, gapRight), narrow = Math.min(gapLeft, gapRight), grows = gapRight > gapLeft;
  if (wide < 0.45 * space || wide > 2.6 * space || narrow > 0.4 * wide || narrow < -0.25 * wide) return null;
  // An accent has the same shape, but is about as wide as a notehead.
  if (right - left < 2.8 * space || wide > 0.4 * (right - left)) return null;
  // Both lines lean away from the middle alike, and stop together at the open end.
  if (Math.abs(upper.slope + lower.slope - 2 * skew) > 0.4 * Math.abs(upper.slope - lower.slope)) return null;
  if (Math.abs(grows ? a.x1 - b.x1 : a.x0 - b.x0) > 0.5 * space) return null;
  // At the closed end the two lines run together before they meet: carry on to where they would.
  const tip = Math.min(0.35 * (right - left), Math.max(0, narrow / ((wide - narrow) / (right - left))));
  return { type: grows ? 'crescendo' : 'diminuendo', x0: grows ? left - tip : left, x1: grows ? right : right + tip, y: (y(a, middle) + y(b, middle)) / 2 };
}

// Every hairpin on the page: {type, x0, x1, y}, from between and around the staffs (from findStaffs).
export function findHairpins(pixels, staffs) {
  const { data, width, height } = pixels;
  const paper = [];
  for (let i = 0; i < data.length; i += 4 * 997) paper.push(data[i]);
  const dark = 0.72 * paper.sort((a, b) => a - b)[paper.length >> 1];
  const found = [];
  const sorted = staffs.slice().sort((a, b) => a.y - b.y);
  const inside = y => Math.max(0, Math.min(height - 1, Math.round(y)));
  for (let i = -1; i < sorted.length; i++) {
    const above = sorted[i], below = sorted[i + 1], near = above || below;
    if (!near) continue;
    const space = near.height / 4;
    const topAt = x => inside(above ? staffY(above, x) + 2.3 * space : staffY(below, x) - 9 * space);
    const bottomAt = x => inside(below ? staffY(below, x) - 2.3 * space : staffY(above, x) + 12 * space);
    const strokes = thinStrokes(pixels, dark, space, Math.round(0.03 * width), Math.round(0.98 * width), topAt, bottomAt);
    const pairs = [];
    strokes.forEach((a, j) => strokes.slice(j + 1).forEach(b => {
      const pin = hairpinOf(a, b, space, near.slope || 0);
      if (pin) pairs.push(pin);
    }));
    // A stroke traced twice gives the same hairpin twice.
    for (const pin of pairs.sort((a, b) => (b.x1 - b.x0) - (a.x1 - a.x0))) {
      if (!found.some(old => old.x0 < pin.x1 && pin.x0 < old.x1 && Math.abs(old.y - pin.y) < space)) found.push(pin);
    }
  }
  return found;
}

// ==== Dynamics and words

const DYNAMIC = /^(?:p{1,4}|f{1,4}|m[pf]|sf|sfz|sffz|sfp|fp|fz)$/;
const SAYS = /^(?:cresc|crescendo|decresc|decrescendo|dim|diminuendo|rit|ritard|ritardando|rall|rallentando|accel|accelerando|tempo)$/;
const WITH = /^(?:a|al|poco|un|molto|sempre|e|piu|più|mosso|meno|subito)$/;
// Sung too: "the lights grow dim", "in rapid tempo", "Spi-rit".
const ALSO_SUNG = /^(?:dim|tempo|rit)$/;

const plain = word => (word.raw ?? word.text).replace(/[.,:;]+$/, '');

// The page's words that are markings: {type: 'dynamics' or 'words', text, x, left, y}.
export function markWords(words, staffHeight) {
  const found = [], used = new Set();
  const beside = word => words.filter(other => other !== word && Math.abs(other.y - word.y) < 0.6 * word.height);
  const gapTo = (word, other) => Math.abs(word.x - other.x) - (word.width + other.width) / 2;
  // Part of a longer word, a page number ("p. 2") or somebody's initial ("Philip P. Bliss").
  const isMark = word => DYNAMIC.test(plain(word)) || SAYS.test(plain(word).toLowerCase());
  const ended = word => /[.]$/.test(word.raw ?? word.text);
  const isLetter = word => word.hyphen || (ended(word) && /^(?:p+|f)$/i.test(plain(word))) || beside(word).some(other => {
    const gap = gapTo(word, other);
    if (Math.abs(gap) < 0.12 * word.height && other.text !== word.text && !isMark(other)) return true;
    if (gap > word.height || !/^P+$/i.test(plain(word))) return false;
    return other.x > word.x ? /^\d/.test(other.text) : plain(word) === 'P' && /^(?:\p{Lu}|arr)/u.test(other.text);
  });
  for (const word of words) {
    // A bold slanted p is often read as a capital.
    const text = /^P+$/.test(plain(word)) ? plain(word).toLowerCase() : plain(word), left = word.x - word.width / 2;
    // The PDF's own text and the picture of the page can both have it.
    if (found.some(mark => Math.abs(mark.y - word.y) < 0.5 * staffHeight && Math.abs(mark.x - word.x) < 0.5 * staffHeight)) continue;
    if (DYNAMIC.test(text)) {
      if (!isLetter(word) && word.confidence >= (text.length > 1 ? 70 : 85)) found.push({ type: 'dynamics', text, x: word.x, left, y: word.y });
      continue;
    }
    // "cresc. - - -" has a dash after it too.
    if (used.has(word) || (word.hyphen && !ended(word)) || !SAYS.test(text.toLowerCase()) || word.confidence < 70) continue;
    const phrase = [word];
    for (let grew = true; grew;) {
      grew = false;
      for (const other of beside(word)) {
        if (phrase.includes(other) || !(WITH.test(plain(other).toLowerCase()) || SAYS.test(plain(other).toLowerCase()))) continue;
        if (!phrase.some(near => gapTo(near, other) < 0.8 * word.height)) continue;
        phrase.push(other);
        grew = true;
      }
    }
    phrase.sort((a, b) => a.x - b.x);
    const said = phrase.map(part => (part.raw ?? part.text).replace(/[,:;]+$/, '')).join(' ');
    // In a line of sung words it may be one of them; with its full stop, only close beside them.
    if (ALSO_SUNG.test(text.toLowerCase()) && !/^a tempo$/i.test(said) &&
      beside(word).some(other => !phrase.includes(other) && !DYNAMIC.test(plain(other)) &&
        Math.abs(other.x - word.x) < (ended(word) ? 1.5 : 6) * staffHeight)) continue;
    phrase.forEach(part => used.add(part));
    found.push({ type: 'words', text: said, x: word.x, left: phrase[0].x - phrase[0].width / 2, y: word.y });
  }
  return found;
}

// ==== Which note each mark goes with

// The staff a mark is printed beside. Between a piano's two staffs it is for both, so it goes with the upper one.
function staffBeside(x, y, staffs) {
  let best = null, least = Infinity;
  for (const staff of staffs) {
    const away = Math.abs(y - staffY(staff, x)) - staff.height / 2;
    if (away < least) [best, least] = [staff, away];
  }
  // Letters on the staff itself are notes or clefs in a PDF's music font.
  if (!best || least > 3 * best.height || least < 0.1 * best.height) return null;
  const [part, number] = best.key.split(' ');
  if (number === '2' && y < staffY(best, x)) {
    const upper = staffs.filter(staff => staff.key === `${part} 1` && staff.y < best.y).at(-1);
    if (upper && best.y - upper.y < 6 * best.height) return upper;
  }
  return best;
}

// What to add to the score: {at: note, after: note or null, type, text, staff, below}. staffs come from pageStaffs.
export function placeMarks(hairpins, texts, staffs) {
  const placed = [];
  const sorted = staffs.filter(staff => staff.all?.length);
  for (const mark of [...texts, ...hairpins.map(pin => ({ ...pin, left: pin.x0, x: (pin.x0 + pin.x1) / 2 }))]) {
    const staff = staffBeside(mark.x, mark.y, sorted);
    if (!staff) continue;
    const space = staff.height / 4, notes = staff.all;
    const common = { staff: staff.key.split(' ')[1], below: mark.y > staffY(staff, mark.x), type: mark.type, text: mark.text, x: mark.x };
    if (mark.x1 !== undefined) {
      // Both ends in one voice, the one whose notes fit best, so the end is never written before the start.
      const spans = [...new Set(notes.map(note => note.voice))].flatMap(voice => {
        const own = notes.filter(note => note.voice === voice);
        const at = own.reduce((a, b) => Math.abs(b.x - mark.x0) < Math.abs(a.x - mark.x0) ? b : a);
        const after = own.filter(note => note.x <= mark.x1 + space).at(-1);
        if (!after || after.x < at.x || Math.abs(at.x - mark.x0) > 2 * staff.height) return [];
        return [{ at, after, off: Math.abs(at.x - mark.x0) + Math.max(0, mark.x1 - after.x) }];
      }).sort((a, b) => a.off - b.off);
      const first = notes.map(note => note.voice).sort()[0];
      if (spans.length) placed.push({ ...common, line: staff, second: spans[0].at.voice !== first, at: spans[0].at.note, after: spans[0].after.note, atX: spans[0].at.x, endX: spans[0].after.x });
      continue;
    }
    const from = mark.type === 'dynamics' ? mark.x : mark.left;
    const at = notes.find(note => note.x >= from - 1.2 * space);
    if (at && at.x - from < 3 * staff.height) placed.push({ ...common, at: at.note, atX: at.x, key: staff.key, near: 1.5 * staff.height, notes });
  }
  return pairHairpins(placed);
}

// Hairpins on one staff: one that ends on the note where the next begins stops before that note, and those that
// sound together get numbers of their own, as do a staff's two voices, which are written one after the other. Two on one long note can't be written apart, so they are left out.
function pairHairpins(marks) {
  const pins = marks.filter(mark => mark.after).sort((a, b) => a.atX - b.atX || a.endX - b.endX);
  const dropped = new Set();
  pins.forEach((pin, i) => {
    const earlier = pins.slice(0, i).filter(old => old.line === pin.line && !dropped.has(old));
    for (const old of earlier) {
      if (old.below !== pin.below) continue;
      if (old.at === pin.at) dropped.add(old).add(pin);
      else if (old.after === pin.at) Object.assign(old, { before: pin.at, endX: pin.atX - 1 });
    }
    const busy = new Set(earlier.filter(old => old.endX >= pin.atX).map(old => old.number));
    pin.number = (pin.staff === '2' ? 3 : 1) + (pin.second ? 1 : 0);
    if (busy.has(pin.number)) pin.number = pin.staff === '2' ? 6 : 5;
  });
  return marks.filter(mark => !dropped.has(mark));
}

const child = (el, name) => [...el.children].find(other => other.localName === name);
const chordEnd = note => {
  let last = note;
  while (last.nextElementSibling?.localName === 'note' && child(last.nextElementSibling, 'chord')) last = last.nextElementSibling;
  return last;
};

// A dynamic the note reader already has near this one, on the same staff.
function alreadyThere(mark) {
  return mark.notes.some(({ note, x }) => {
    if (Math.abs(x - mark.atX) > mark.near) return false;
    for (let el = note.previousElementSibling; el && el.localName !== 'note'; el = el.previousElementSibling) {
      if (el.localName === 'direction' && el.querySelector('dynamics') && (child(el, 'staff')?.textContent || '1') === mark.staff) return true;
    }
    return false;
  });
}

// Adds the page's marks to the notes as read and gives the new MusicXML, or null when there is nothing to add.
// doc is the document the staffs were made from; it is not changed.
export function addMarks(xml, doc, staffs, pixels, words) {
  const height = staffs[0]?.height;
  if (!height) return null;
  const marks = placeMarks(findHairpins(pixels, staffs), markWords(words, height), staffs)
    .filter(mark => mark.type !== 'dynamics' || !alreadyThere(mark));
  if (!marks.length) return null;
  const order = new Map([...doc.getElementsByTagName('note')].map((note, i) => [note, i]));
  const out = new DOMParser().parseFromString(xml, 'application/xml');
  const notes = [...out.getElementsByTagName('note')];
  const direction = (mark, name, attributes = {}, text = '') => {
    const el = out.createElement('direction'), type = out.createElement('direction-type'), inner = out.createElement(name);
    el.setAttribute('placement', mark.below ? 'below' : 'above');
    for (const [key, value] of Object.entries(attributes)) inner.setAttribute(key, value);
    if (name === 'dynamics') inner.append(out.createElement(text));
    else inner.textContent = text;
    type.append(inner);
    const staff = out.createElement('staff');
    staff.textContent = mark.staff;
    el.append(type, staff);
    return el;
  };
  const stops = [];
  for (const mark of marks) {
    const at = notes[order.get(mark.at)];
    if (mark.type === 'dynamics') at.before(direction(mark, 'dynamics', {}, mark.text));
    else if (mark.type === 'words') at.before(direction(mark, 'words', { 'font-style': 'italic' }, mark.text));
    else {
      at.before(direction(mark, 'wedge', { type: mark.type, number: mark.number }));
      const stop = direction(mark, 'wedge', { type: 'stop', number: mark.number });
      if (mark.before) stops.push([notes[order.get(mark.before)], stop]);
      else chordEnd(notes[order.get(mark.after)]).after(stop);
    }
  }
  // Before whatever starts on that note.
  for (const [note, stop] of stops) {
    let first = note;
    while (first.previousElementSibling?.localName === 'direction') first = first.previousElementSibling;
    first.before(stop);
  }
  return new XMLSerializer().serializeToString(out);
}
