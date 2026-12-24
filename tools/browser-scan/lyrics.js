// Gets a page's words (from the PDF's own text, or by reading the picture) and puts them on the notes that
// lyric-place.js picks. All coordinates are in pixels of the same image sent to the music reader.
import { attachLyrics, collectRows, findStaffs, median, pageStaffs, VerseNumbers } from './lyric-place.js';

const WORD = /[’']?[\p{L}\p{M}]+(?:[’'][\p{L}\p{M}]+)*[.,!?;:]?/gu;

// One piece of printed text as words and verse numbers. A hyphen after a word, attached or standing alone, means
// the word carries on.
function addText({ words, marks }, text, left, right, top, bottom, confidence, height = bottom - top) {
  const at = index => left + (right - left) * index / text.length;
  const y = (top + bottom) / 2;
  const number = text.match(/^\s*(\d{1,2})[.)]/);
  if (number) marks.push({ x: at(number[0].length / 2), y, number: Number(number[1]) });
  if (/^\s*[-‐–—_]+\s*$/.test(text)) {
    words.hyphens.push({ x: (left + right) / 2, y });
    return;
  }
  for (const match of text.matchAll(WORD)) {
    words.push({
      text: match[0], raw: match[0], x: at(match.index + match[0].length / 2), y, height,
      width: at(match.index + match[0].length) - at(match.index), confidence,
      hyphen: /^\s*[-‐]/.test(text.slice(match.index + match[0].length))
    });
  }
}

const emptyText = () => ({ words: Object.assign([], { hyphens: [] }), marks: [] });

function markHyphens({ words }) {
  for (const hyphen of words.hyphens) {
    let before = null;
    for (const word of words) {
      if (word.x < hyphen.x && Math.abs(word.y - hyphen.y) < word.height * 0.6 && (!before || word.x > before.x)) before = word;
    }
    if (before) before.hyphen = true;
  }
}

export async function pdfLyricWords(page, viewport) {
  const { items } = await page.getTextContent();
  return items.flatMap(item => {
    if (!item.str?.trim() || !item.transform || !item.width) return [];
    const [left, baseline] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
    const height = Math.hypot(item.transform[2], item.transform[3]) * viewport.scale;
    return [{ text: item.str, x: left, y: baseline - height / 2, width: item.width * viewport.scale, height }];
  });
}

// The PDF's text arrives as whole pieces (reader.js may have rescaled them to the image).
function pdfText(items) {
  const found = emptyText();
  for (const { text, x, y, width, height } of items) {
    addText(found, text, x, x + width, y - height / 2, y + height / 2, 100);
  }
  markHyphens(found);
  return { words: splitGlued(found.words), marks: found.marks };
}

// Where words can be printed, on the levelled page: the space under each singers' staff, and over the first staff
// of two voices. Only as wide as the notes, so brackets and margins aren't read.
function wordBands(staffs, width, height) {
  const bands = [];
  const xs = staffs.flatMap(staff => [...staff.notes, ...staff.lower].map(note => note.x));
  const first = Math.min(...xs);
  const last = Math.max(...xs);
  for (const [i, staff] of staffs.entries()) {
    const next = staffs[i + 1];
    const add = (top, bottom) => {
      top = Math.max(0, Math.floor(top));
      bottom = Math.min(height, Math.ceil(bottom));
      const left = Math.max(0, Math.floor(first - staff.height * 1.6));
      const right = Math.min(width, Math.ceil(last + staff.height * 1.8));
      if (bottom - top >= staff.height * 0.32 && right > left) {
        bands.push({ top, bottom, left, right, staffHeight: staff.height });
      }
    };
    if (i === 0 && staff.lower.length) add(staff.y - staff.height * 2.6, staff.y - staff.height * 0.62);
    if (!staff.sung) continue;
    add(staff.y + staff.height * 0.62, Math.min(
      next ? next.y - next.height * 0.65 : height, staff.y + staff.height * (next ? 6 : 3.6)));
  }
  return bands;
}

// A crooked page turned level, so a line of words stays inside its band. slope is how far a staff drops per pixel.
function levelled(bitmap, slope) {
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate(-Math.atan(slope));
  context.drawImage(bitmap, -canvas.width / 2, -canvas.height / 2);
  return canvas;
}

// Tightly set words are often read as one ("verraindrops"). Take one apart when its pieces were each read on
// their own more often than the whole was.
function splitGlued(words) {
  const plain = text => text.toLowerCase().replace(/[.,!?;:]+$/, '');
  const counts = new Map();
  for (const word of words) counts.set(plain(word.text), (counts.get(plain(word.text)) || 0) + 1);
  const pieces = (text, whole, left) => {
    if ((counts.get(plain(text)) || 0) > whole && plain(text).length >= 3 && left < 3) return [text];
    if (left < 2) return null;
    for (let cut = text.length - 3; cut >= 3; cut--) {
      const head = text.slice(0, cut);
      if ((counts.get(plain(head)) || 0) <= whole || /[.,!?;:]$/.test(head)) continue;
      const rest = pieces(text.slice(cut), whole, left - 1);
      if (rest) return [head, ...rest];
    }
    return null;
  };
  return words.flatMap(word => {
    const parts = plain(word.text).length >= 6 && pieces(word.text, counts.get(plain(word.text)), 3);
    if (!parts || parts.length < 2) return [word];
    let from = word.x - word.width / 2;
    return parts.map((text, i) => {
      const width = word.width * text.length / word.text.length;
      from += width;
      return {
        ...word, text, raw: text, x: from - width / 2, width, confidence: 0, // a guess: the editor should show it
        hyphen: i === parts.length - 1 && word.hyphen
      };
    });
  });
}

// Where a line's name ("C Instrument") can be printed, on the levelled page: left of its staff, or over the staff's
// start. The words there tell the page joiner which lines nobody sings.
function nameBands(staffBoxes, width, height, slope) {
  const staffs = staffBoxes.map(({ x, y, w, h, grand }) => ({
    left: x * width, right: (x + w) * width, height: h * height, grand,
    y: (y + h / 2) * height - slope * ((x + w / 2) * width - width / 2)
  })).sort((a, b) => a.y - b.y);
  return staffs.flatMap((staff, i) => {
    if (staff.grand) return [];
    const { left, height: tall } = staff, before = staffs[i - 1];
    const top = staff.y - tall / 2;
    return [
      { left: 0, right: left, top: staff.y - tall, bottom: staff.y + tall },
      {
        left: left - tall, right: left + 0.4 * (staff.right - left), bottom: top,
        top: Math.max(before ? before.y + before.height / 2 : 0, top - 2.5 * tall)
      }
    ].map(band => ({
      left: Math.max(0, Math.floor(band.left)), right: Math.min(width, Math.ceil(band.right)),
      top: Math.max(0, Math.floor(band.top)), bottom: Math.min(height, Math.ceil(band.bottom)), staffHeight: tall
    })).filter(band => band.right - band.left > tall && band.bottom - band.top > tall / 3);
  });
}

/** Reads parts of the page. Gives the words to sing, and all the printed lines of text for the page joiner. */
async function recognizeBands(worker, image, staffs, staffBoxes, signal) {
  const { width, height } = image;
  const slope = staffs.length ? median(staffs.map(staff => staff.slope)) : 0;
  const page = levelled(image, slope);
  const read = async ({ left, top, right, bottom, staffHeight }) => {
    signal.throwIfAborted();
    const { data } = await worker.recognize(page, {
      rectangle: { left, top, width: right - left, height: bottom - top }
    }, { blocks: true, text: false });
    return (data.blocks || []).flatMap(block => block.paragraphs).flatMap(paragraph => paragraph.lines).map(line =>
      line.words.flatMap(({ text, confidence, bbox: { x0, x1, y0, y1 } }) => {
        const tall = y1 - y0;
        // The line printed after a held syllable ("vo__") makes the reader less sure of the word itself.
        const sure = /\p{L}{2}.*_$/u.test(text) ? 40 : 55;
        if (!/^\s*[-‐–—_]+\s*$/.test(text) &&
          !(confidence >= sure && tall >= staffHeight * 0.13 && tall < staffHeight * 0.75)) return [];
        // The word's place on the page as it was scanned.
        const drop = slope * ((x0 + x1) / 2 - width / 2);
        const shift = -slope * ((y0 + y1) / 2 - height / 2);
        return [{ text, confidence, x0: x0 + shift, x1: x1 + shift, y0: y0 + drop, y1: y1 + drop }];
      }));
  };
  const names = [], sung = [];
  for (const band of nameBands(staffBoxes, width, height, slope)) {
    // A name starts with a capital or a number; anything before that is a stray mark or part of the music.
    for (const line of await read(band)) names.push(line.slice(Math.max(0, line.findIndex(({ text }) => /^[\p{Lu}\p{Nd}]/u.test(text)))));
  }
  for (const band of wordBands(staffs, width, height)) sung.push(...await read(band));
  signal.throwIfAborted();
  page.width = page.height = 0;
  const found = emptyText();
  for (const { text, x0, x1, y0, y1, confidence } of sung.flat()) {
    // A word with no tall or hanging letters ("can") measures short, but is not small print.
    addText(found, text, x0, x1, y0, y1, confidence, (y1 - y0) / (/^[acemnorsuvwxz]+[.,!?;:]?$/.test(text) ? 0.68 : 1));
  }
  markHyphens(found);
  return { words: splitGlued(found.words), marks: found.marks, lines: printedLines(names, sung) };
}

// The areas overlap, so a word read twice is kept once, in the line that may hold a name.
function printedLines(names, sung) {
  const kept = [];
  return [...names, ...sung].flatMap(words => {
    const fresh = words.filter(({ text, x0, x1, y0, y1 }) => {
      const x = (x0 + x1) / 2, y = (y0 + y1) / 2;
      return /[\p{L}\p{N}]/u.test(text) && !kept.some(k => k.x0 < x && x < k.x1 && k.y0 < y && y < k.y1);
    });
    kept.push(...fresh);
    if (!fresh.length) return [];
    const tokens = fresh.map(({ text, x0, x1, y0, y1 }) => ({
      text: text.replace(/[-‐]$/, ''), hyphen: /[-‐]$/.test(text), box: [x0, y0, x1 - x0, y1 - y0]
    }));
    return [{ text: tokens.map(token => token.text).join(' '), tokens }];
  });
}

function pagePixels(bitmap) {
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.fillStyle = '#fff';
  context.fillRect(0, 0, bitmap.width, bitmap.height);
  context.drawImage(bitmap, 0, 0);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

// Verses carry over from page to page of one scan; each scan brings its own getWorker.
const scans = new WeakMap();

export async function readPageLyrics(xml, { layout, image, width, height, pdfWords, isGarbled, getWorker, signal }) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const lines = layout?.lines || [];
  if (!lines.length) return { added: 0, incomplete: false, xml };
  if (!scans.has(getWorker)) scans.set(getWorker, new VerseNumbers());
  const verses = scans.get(getWorker);
  const bitmap = await createImageBitmap(image);
  const staffs = pageStaffs(doc, lines, findStaffs(pagePixels(bitmap)), width, height);
  const place = ({ words, marks }) => {
    for (const staff of staffs) staff.hits = [], staff.aboveHits = [], staff.marks = [];
    collectRows(words, marks, staffs, width, height);
    return attachLyrics(doc, staffs, width, verses);
  };
  // Garbled hidden text on a scan is only a fallback for when the picture itself can't be read.
  const usePdfWords = () => pdfWords.length ? place(pdfText(pdfWords)) : 0;
  let added = isGarbled ? 0 : usePdfWords();
  let incomplete = false, printed = [];
  // A PDF may have selectable headings but rasterized music and lyrics.
  if (!added && (staffs.length || layout.staffBoxes.length)) {
    try {
      const worker = await getWorker();
      const text = await recognizeBands(worker, bitmap, staffs, layout.staffBoxes, signal);
      printed = text.lines;
      added = place(text);
    } catch {
      signal.throwIfAborted();
      incomplete = true;
    }
  }
  if (!added && isGarbled) added = usePdfWords();
  bitmap.close();
  return { added, incomplete, lines: printed, xml: added ? new XMLSerializer().serializeToString(doc) : xml };
}

export async function createLyricWorker(assets) {
  const { default: tesseract } = await import(/* @vite-ignore */ new URL('ocr/tesseract.esm.min.js', assets).href);
  const worker = await tesseract.createWorker('eng', 1, {
    workerPath: new URL('ocr/worker.min.js', assets).href,
    corePath: new URL('ocr/', assets).href,
    langPath: new URL('ocr/', assets).href,
    // The Mac app loads the reader from the website, and a page can only start a worker of its own address.
    workerBlobURL: new URL(assets).origin !== location.origin
  });
  // 11 is "sparse text": syllables are scattered under their notes, not set in paragraphs.
  await worker.setParameters({ tessedit_pageseg_mode: '11', user_defined_dpi: '300' });
  return worker;
}
