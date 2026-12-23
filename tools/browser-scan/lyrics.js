// Gets a page's words (from the PDF's own text, or by reading the picture) and puts them on the notes that
// lyric-place.js picks. All coordinates are in pixels of the same image sent to the music reader.
import { attachLyrics, collectRows, findStaffs, median, pageStaffs, VerseNumbers } from './lyric-place.js';

const WORD = /[’']?[\p{L}\p{M}]+(?:[’'][\p{L}\p{M}]+)*[.,!?;:]?/gu;

// One piece of printed text as words and verse numbers. A hyphen after a word, attached or standing alone, means
// the word carries on.
function addText({ words, marks }, text, left, right, top, bottom, confidence) {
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
      text: match[0], raw: match[0], x: at(match.index + match[0].length / 2), y, height: bottom - top,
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

async function recognizeBands(worker, image, staffs, signal) {
  const { width, height } = image;
  const slope = median(staffs.map(staff => staff.slope));
  const page = levelled(image, slope);
  const found = emptyText();
  // A word's place on the page as it was scanned.
  const add = (text, x0, x1, y0, y1, confidence) => {
    const drop = slope * ((x0 + x1) / 2 - width / 2);
    const shift = -slope * ((y0 + y1) / 2 - height / 2);
    addText(found, text, x0 + shift, x1 + shift, y0 + drop, y1 + drop, confidence);
  };
  for (const { left, top, right, bottom, staffHeight } of wordBands(staffs, width, height)) {
    signal.throwIfAborted();
    const { data } = await worker.recognize(page, {
      rectangle: { left, top, width: right - left, height: bottom - top }
    }, { blocks: true, text: false });
    for (const block of data.blocks || []) {
      for (const paragraph of block.paragraphs) {
        for (const line of paragraph.lines) {
          for (const { text, confidence, bbox: { x0, x1, y0, y1 } } of line.words) {
            const tall = y1 - y0;
            if (/^\s*[-‐–—_]+\s*$/.test(text) || (confidence >= 55 && tall >= staffHeight * 0.13 && tall < staffHeight * 0.75)) {
              add(text, x0, x1, y0, y1, confidence);
            }
          }
        }
      }
    }
  }
  signal.throwIfAborted();
  markHyphens(found);
  page.width = page.height = 0;
  return { words: splitGlued(found.words), marks: found.marks };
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

export async function readPageLyrics(xml, { layout, image, width, height, pdfWords, getWorker, signal }) {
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
  let added = pdfWords.length ? place(pdfText(pdfWords)) : 0;
  let incomplete = false;
  // A PDF may have selectable headings but rasterized music and lyrics.
  if (!added && staffs.length) {
    try {
      const worker = await getWorker();
      added = place(await recognizeBands(worker, bitmap, staffs, signal));
    } catch {
      signal.throwIfAborted();
      incomplete = true;
    }
  }
  bitmap.close();
  return { added, incomplete, xml: added ? new XMLSerializer().serializeToString(doc) : xml };
}

export async function createLyricWorker(assets) {
  const { default: tesseract } = await import(/* @vite-ignore */ new URL('ocr/tesseract.esm.min.js', assets).href);
  const worker = await tesseract.createWorker('eng', 1, {
    workerPath: new URL('ocr/worker.min.js', assets).href,
    corePath: new URL('ocr/', assets).href,
    langPath: new URL('ocr/', assets).href,
    workerBlobURL: false
  });
  // 11 is "sparse text": syllables are scattered under their notes, not set in paragraphs.
  await worker.setParameters({ tessedit_pageseg_mode: '11', user_defined_dpi: '300' });
  return worker;
}
