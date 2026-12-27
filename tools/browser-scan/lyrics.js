// Gets a page's words (from the PDF's own text, or by reading the picture with PP-OCRv5) and puts them on the notes
// that lyric-place.js picks. All coordinates are in pixels of the same image sent to the music reader.
import { attachLyrics, collectRows, findStaffs, median, pageStaffs, staffY, VerseNumbers } from './lyric-place.js';
import { addMarks } from './marks.js';
import { createPpocrWorker } from './ppocr.js';

const WORD = /[’']?[\p{L}\p{M}]+(?:[’'][\p{L}\p{M}]+)*[’']?[.,!?;:]?/gu;

// One piece of printed text as words and verse numbers. A hyphen after a word, attached or standing alone, means
// the word carries on. charSpan(start, end) returns [x0, x1] in page pixels for text.slice(start, end).
function addText({ words, marks }, text, left, right, top, bottom, confidence, height = bottom - top, charSpan = null, localY = null, wordMeta = null) {
  const span = charSpan || ((start, end) => [
    left + (right - left) * start / Math.max(1, text.length),
    left + (right - left) * end / Math.max(1, text.length)
  ]);
  const defaultY = (top + bottom) / 2;
  const number = text.match(/^\s*(\d{1,2})[.)]/);
  if (number) {
    const [nx0, nx1] = span(0, number[0].length);
    marks.push({ x: (nx0 + nx1) / 2, y: defaultY, number: Number(number[1]) });
  }
  if (/^\s*[-‐‑–—−_]+\s*$/.test(text)) {
    words.hyphens.push({ x: (left + right) / 2, y: defaultY });
    return;
  }
  // Only boost x-height when the entire OCR box has no ascenders/descenders (a multi-word line box already
  // includes tall letters from neighboring words, so boosting per-word would falsely inflate short words like "on").
  const wholeShort = /^[acemnorsuvwxz\s.,!?;:\-‐‑–—−_]+$/.test(text);
  for (const match of text.matchAll(WORD)) {
    const start = match.index;
    const end = match.index + match[0].length;
    const [x0, x1] = span(start, end);
    const w = Math.max(8, x1 - x0);
    const raw = match[0];
    const measured = localY ? localY(x0, x1) : null;
    const y = measured ? measured.y : defaultY;
    const baseH = measured ? measured.h : height;
    const shortWord = (measured || wholeShort) && /^[acemnorsuvwxz]+[.,!?;:]?$/.test(raw);
    const h = baseH / (shortWord ? 0.68 : 1);
    const clean = raw.replace(/[.,!?;:]+$/, '');
    const meta = wordMeta && (clean.length >= 5 || (clean.length >= 4 && /[’']/.test(clean)))
      ? wordMeta(start, end, x0, x1)
      : null;
    words.push({
      text: raw, raw, x: (x0 + x1) / 2, y, height: h, width: w, confidence,
      hyphen: /^\s*[-‐‑–—−]/.test(text.slice(end)),
      charXs: meta?.charXs, inkGaps: meta?.inkGaps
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

// Recover thin hyphens that OCR skipped by checking the pixel gap between adjacent syllables on the same row.
function detectPixelHyphens(canvas, words, slope) {
  if (words.length < 2) return;
  const { width, height } = canvas;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const toLevel = (px, py) => ({
    x: px + slope * (py - height / 2),
    y: py - slope * (px - width / 2)
  });
  const leveled = words.map(w => ({ w, pos: toLevel(w.x, w.y) })).sort((a, b) => a.pos.y - b.pos.y || a.pos.x - b.pos.x);
  const rows = [];
  for (const item of leveled) {
    const row = rows.find(r => Math.abs(r[0].pos.y - item.pos.y) < Math.max(8, item.w.height * 0.5));
    if (row) row.push(item);
    else rows.push([item]);
  }
  for (const row of rows) {
    row.sort((a, b) => a.pos.x - b.pos.x);
    for (let i = 0; i + 1 < row.length; i++) {
      const a = row[i].w, b = row[i + 1].w;
      if (a.hyphen || /[.,!?;:]$/.test(a.text)) continue;
      const aRight = toLevel(a.x + a.width / 2, a.y);
      const bLeft = toLevel(b.x - b.width / 2, b.y);
      const gapX0 = Math.max(0, Math.floor(aRight.x + 1));
      const gapX1 = Math.min(width, Math.ceil(bLeft.x - 1));
      const gapW = gapX1 - gapX0;
      const wordH = Math.max(10, Math.min(a.height, b.height));
      if (gapW < 5 || gapW > wordH * 22) continue;
      const cy = Math.round((aRight.y + bLeft.y) / 2);
      const y0 = Math.max(0, Math.floor(cy - wordH * 0.48));
      const y1 = Math.min(height, Math.ceil(cy + wordH * 0.48));
      const bandH = y1 - y0;
      if (bandH < 7) continue;
      const data = ctx.getImageData(gapX0, y0, gapW, bandH).data;
      // Find isolated thin horizontal dash stroke(s) in the central vertical zone; check clearance only
      // directly above/below each dash so ascenders/descenders from stacked verses elsewhere in the gap don't veto it.
      const midTop = Math.floor(bandH * 0.22);
      const midBot = Math.ceil(bandH * 0.80);
      const colMid = new Uint8Array(gapW);
      for (let x = 0; x < gapW; x++) {
        for (let y = midTop; y < midBot; y++) {
          if (data[(y * gapW + x) * 4 + 1] < 180) { colMid[x] = 1; break; }
        }
      }
      let hasDash = false, hasTall = false;
      for (let x = 0; x < gapW; x++) {
        if (!colMid[x]) continue;
        const rx0 = x;
        while (x + 1 < gapW && colMid[x + 1]) x++;
        const rx1 = x;
        const runW = rx1 - rx0 + 1;
        // Measure the full vertical extent of ink over this run's columns (plus 1px side border).
        let dyMin = bandH, dyMax = -1;
        for (let cx = rx0; cx <= rx1; cx++) {
          for (let y = 0; y < bandH; y++) {
            if (data[(y * gapW + cx) * 4 + 1] < 180) {
              if (y < dyMin) dyMin = y;
              if (y > dyMax) dyMax = y;
            }
          }
        }
        const dashH = dyMax - dyMin + 1;
        const clearAbove = dyMin >= 2;
        const clearBelow = dyMax <= bandH - 3;
        if (clearAbove && clearBelow &&
          runW >= Math.max(4, wordH * 0.13) && runW <= wordH * 1.4 &&
          dashH >= 1 && dashH <= Math.max(5, wordH * 0.24) &&
          runW >= dashH * 1.3) {
          hasDash = true;
        } else if (dashH > wordH * 0.35 && runW >= Math.max(4, wordH * 0.15) && rx0 > 2 && rx1 < gapW - 3) {
          // Tall letter-like ink in the interior of the gap (likely an unread word, not a hyphen).
          hasTall = true;
        }
      }
      if (hasDash && !hasTall) a.hyphen = true;
    }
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
function wordBands(staffs, width, height, slope = 0) {
  const bands = [];
  const xs = staffs.flatMap(staff => [...staff.notes, ...staff.lower].map(note => note.x));
  if (!xs.length) return bands;
  const first = Math.min(...xs);
  const last = Math.max(...xs);
  let prevBottom = 0;
  for (const [i, staff] of staffs.entries()) {
    const next = staffs[i + 1];
    const add = (top, bottom) => {
      top = Math.max(0, Math.floor(top));
      bottom = Math.min(height, Math.ceil(bottom));
      const left = Math.max(0, Math.floor(first - staff.height * 1.6));
      const right = Math.min(width, Math.ceil(last + staff.height * 1.8));
      if (bottom - top >= staff.height * 0.32 && right > left) {
        let dev = null;
        if (staff.points?.length >= 2) {
          const refY = staff.y - slope * (staff.x - width / 2);
          const offsetAt = lx => staffY(staff, lx) - slope * (lx - width / 2) - refY;
          let maxDev = 0;
          for (let s = 0; s <= 12; s++) {
            const lx = left + (right - left) * (s / 12);
            const d = Math.abs(offsetAt(lx));
            if (d > maxDev) maxDev = d;
          }
          if (maxDev > staff.height * 0.25) dev = offsetAt;
        }
        bands.push({ top, bottom, left, right, staffHeight: staff.height, staff, dev });
        if (bottom > prevBottom) prevBottom = bottom;
      }
    };
    if (staff.lower.length) {
      const aboveTop = Math.max(prevBottom, staff.y - staff.height * 2.6);
      const aboveBot = staff.y - staff.height * 0.62;
      if (aboveBot - aboveTop >= staff.height * 0.32) add(aboveTop, aboveBot);
    }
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

// Note-guided second look: if a single-verse sung staff has notes with no detected lyric nearby, check for ink
// directly under those notes at the staff's lyric-row y and run the recognizer directly on that tight crop.
async function rescueBlankNotes(worker, page, staffs, found, slope, signal) {
  const { width, height } = page;
  const ctx = page.getContext('2d', { willReadFrequently: true });
  const levelX = (px, py) => px + slope * (py - height / 2);
  const levelY = (px, py) => py - slope * (px - width / 2);
  for (const staff of staffs) {
    if (!staff.sung || !staff.notes.length) continue;
    const near = found.words.filter(w => {
      const dy = w.y - staffY(staff, w.x);
      return dy > 0.55 * staff.height && dy < 3.4 * staff.height;
    });
    if (near.length < 3) continue;
    const nearOffsets = near.map(w => w.y - staffY(staff, w.x));
    // Skip multi-verse staffs where averaging y would crop the blank gap between verse rows.
    if (Math.max(...nearOffsets) - Math.min(...nearOffsets) > staff.height * 0.9) continue;
    const rowDy = median(nearOffsets);
    const rowH = Math.max(18, Math.min(staff.height * 0.9, median(near.map(w => w.height)) * 1.45));
    for (const note of staff.notes) {
      if (near.some(w => Math.abs(w.x - note.x) < Math.max(staff.height * 0.75, w.width * 0.6))) continue;
      signal.throwIfAborted();
      const noteRowY = staffY(staff, note.x) + rowDy;
      const lx = levelX(note.x, noteRowY);
      const rowY = levelY(note.x, noteRowY);
      // Clamp strictly between neighboring word boxes (in levelled coordinates) so we never re-read half a word.
      const leftNeighbor = near.filter(w => levelX(w.x, w.y) < lx).sort((a, b) => levelX(b.x, b.y) - levelX(a.x, a.y))[0];
      const rightNeighbor = near.filter(w => levelX(w.x, w.y) > lx).sort((a, b) => levelX(a.x, a.y) - levelX(b.x, b.y))[0];
      const minX = leftNeighbor ? levelX(leftNeighbor.x + leftNeighbor.width / 2, leftNeighbor.y) + 4 : 0;
      const maxX = rightNeighbor ? levelX(rightNeighbor.x - rightNeighbor.width / 2, rightNeighbor.y) - 4 : width;
      const x0 = Math.max(Math.ceil(minX), Math.floor(lx - staff.height * 0.85));
      const x1 = Math.min(Math.floor(maxX), Math.ceil(lx + staff.height * 0.95));
      const y0 = Math.max(0, Math.floor(rowY - rowH * 0.65));
      const y1 = Math.min(height, Math.ceil(rowY + rowH * 0.65));
      if (x1 - x0 < 14 || y1 - y0 < 10) continue;
      const data = ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data;
      let dark = 0;
      for (let i = 1; i < data.length; i += 4) if (data[i] < 160) dark++;
      const fill = dark / ((x1 - x0) * (y1 - y0));
      if (fill < 0.03 || fill > 0.42) continue;
      const rec = await worker.recognizeCrop(page, { x0, y0, x1, y1 });
      if (!rec.text.trim() || rec.confidence < 82 || /[a-z][A-Z]/.test(rec.text)) continue;
      const drop = slope * ((x0 + x1) / 2 - width / 2);
      const shift = -slope * ((y0 + y1) / 2 - height / 2);
      const left = x0 + shift, right = x1 + shift, top = y0 + drop, bottom = y1 + drop;
      const charSpan = rec.chars.length && rec.seqLen
        ? (start, end) => [
          left + (right - left) * (rec.chars[Math.min(start, rec.chars.length - 1)].t / rec.seqLen),
          left + (right - left) * ((rec.chars[Math.min(Math.max(start, end - 1), rec.chars.length - 1)].t + 1) / rec.seqLen)
        ]
        : null;
      const before = found.words.length;
      addText(found, rec.text, left, right, top, bottom, rec.confidence, Math.min(rowH, bottom - top), charSpan);
      if (found.words.length > before) near.push(...found.words.slice(before));
    }
  }
}

// For a tall multi-word box (e.g. a curved book scan where the axis-aligned bbox is taller than the letters),
// measure the local vertical ink band for a single word's [wx0, wx1] slice so each word gets its true y and height.
function localInkMetrics(page, slope, box, staffHeight) {
  const { width, height } = page;
  const ctx = page.getContext('2d', { willReadFrequently: true });
  const boxTop = Math.max(0, Math.floor(box.y0));
  const boxBot = Math.min(height, Math.ceil(box.y1));
  const boxH = boxBot - boxTop;
  if (boxH <= 4) return null;
  return (wx0, wx1) => {
    const midY = (box.y0 + box.y1) / 2;
    const shift = slope * (midY - height / 2);
    const lx0 = Math.max(0, Math.floor(wx0 + shift));
    const lx1 = Math.min(width, Math.ceil(wx1 + shift));
    const w = lx1 - lx0;
    if (w < 4) return null;
    const data = ctx.getImageData(lx0, boxTop, w, boxH).data;
    // Find the densest contiguous vertical run of dark rows (ignores a thin slur/stem at the top edge).
    const rowDark = new Uint16Array(boxH);
    for (let y = 0; y < boxH; y++) {
      let dark = 0;
      for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 1] < 165) dark++;
      rowDark[y] = dark;
    }
    let bestStart = -1, bestEnd = -1, bestMass = 0;
    let curStart = -1, curMass = 0;
    for (let y = 0; y <= boxH; y++) {
      if (y < boxH && rowDark[y] >= Math.max(1, w * 0.04)) {
        if (curStart < 0) curStart = y;
        curMass += rowDark[y];
      } else if (curStart >= 0) {
        if (curMass > bestMass) { bestMass = curMass; bestStart = curStart; bestEnd = y; }
        curStart = -1; curMass = 0;
      }
    }
    if (bestStart < 0 || bestEnd - bestStart < 5) return null;
    const ly = boxTop + (bestStart + bestEnd) / 2;
    const drop = slope * ((wx0 + wx1) / 2 - width / 2);
    return { y: ly + drop, h: Math.min(staffHeight * 0.72, bestEnd - bestStart + 2) };
  };
}

// Measure per-gap visual blank-column widths between adjacent CTC character centers on the source canvas,
// so note-guided glued-word splitting can distinguish true inter-word spaces from wide letters (e.g. melismas).
function measureInkGaps(canvas, srcBox, srcCharXs) {
  if (!canvas || !srcCharXs || srcCharXs.length < 2) return undefined;
  const { width, height } = canvas;
  const x0 = Math.max(0, Math.floor(srcBox.x0));
  const x1 = Math.min(width, Math.ceil(srcBox.x1));
  const y0 = Math.max(0, Math.floor(srcBox.y0));
  const y1 = Math.min(height, Math.ceil(srcBox.y1));
  const w = x1 - x0, h = y1 - y0;
  if (w < 8 || h < 6) return undefined;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const data = ctx.getImageData(x0, y0, w, h).data;
  const yTop = Math.floor(h * 0.14), yBot = Math.ceil(h * 0.86);
  let minLum = 255, maxLum = 0;
  for (let y = yTop; y < yBot; y++) {
    for (let x = 0; x < w; x++) {
      const lum = data[(y * w + x) * 4 + 1];
      if (lum < minLum) minLum = lum;
      if (lum > maxLum) maxLum = lum;
    }
  }
  const thresh = Math.min(200, minLum + (maxLum - minLum) * 0.55);
  const colInk = new Uint8Array(w);
  for (let x = 0; x < w; x++) {
    for (let y = yTop; y < yBot; y++) {
      if (data[(y * w + x) * 4 + 1] < thresh) { colInk[x] = 1; break; }
    }
  }
  const gaps = [];
  for (let k = 1; k < srcCharXs.length; k++) {
    const a = Math.max(0, Math.floor(srcCharXs[k - 1] - x0));
    const b = Math.min(w - 1, Math.ceil(srcCharXs[k] - x0));
    let run = 0, best = 0;
    for (let x = a; x <= b; x++) {
      if (!colInk[x]) { run++; if (run > best) best = run; }
      else run = 0;
    }
    gaps.push(best);
  }
  return gaps;
}

// Flatten a curved-page band into a straight horizontal strip using the staff's local y curve so OCR reads
// bowed book scans without vertical clipping or slanted-box distortion.
function flattenCurvedBand(page, band) {
  const stripW = band.right - band.left;
  const stripH = band.bottom - band.top;
  const strip = document.createElement('canvas');
  strip.width = stripW;
  strip.height = stripH;
  const ctx = strip.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, stripW, stripH);
  const step = 8;
  for (let sx = 0; sx < stripW; sx += step) {
    const sw = Math.min(step, stripW - sx);
    const dy = Math.round(band.dev(band.left + sx + sw / 2));
    const srcY = band.top + dy;
    const clampTop = Math.max(0, srcY);
    const clampBot = Math.min(page.height, srcY + stripH);
    const sh = clampBot - clampTop;
    if (sh > 0) ctx.drawImage(page, band.left + sx, clampTop, sw, sh, sx, clampTop - srcY, sw, sh);
  }
  return strip;
}

/** Reads parts of the page. Gives the words to sing, and all the printed lines of text for the page joiner. */
async function recognizeBands(worker, image, staffs, staffBoxes, signal) {
  const { width, height } = image;
  const slope = staffs.length ? median(staffs.map(staff => staff.slope)) : 0;
  const page = levelled(image, slope);
  const tempCanvases = [];
  try {
    const read = async band => {
      signal.throwIfAborted();
      let src = page, rect = band, ox = 0, oy = 0;
      if (band.dev) {
        src = flattenCurvedBand(page, band);
        tempCanvases.push(src);
        rect = { left: 0, top: 0, right: src.width, bottom: src.height };
        ox = band.left;
        oy = band.top;
      }
      const recs = await worker.recognizeBand(src, rect, signal);
      return recs.flatMap(({ text, confidence, chars, seqLen, box }) => {
        const tall = box.y1 - box.y0;
        const wide = box.x1 - box.x0;
        const sure = /\p{L}{2}.*_$/u.test(text) ? 40 : 50;
        // Wide multi-word boxes on curved/tilted book scans can have taller axis-aligned bboxes;
        // we trim each word's true vertical bounds with localInkMetrics below.
        const maxTall = wide > band.staffHeight * 3 ? band.staffHeight * 1.7 : band.staffHeight * 1.1;
        if (!/^\s*[-‐–—_]+\s*$/.test(text) &&
          !(confidence >= sure && tall >= band.staffHeight * 0.13 && tall < maxTall)) return [];
        const lx0 = ox + box.x0, lx1 = ox + box.x1;
        const dyMid = band.dev ? band.dev((lx0 + lx1) / 2) : 0;
        const ly0 = oy + box.y0 + dyMid, ly1 = oy + box.y1 + dyMid;
        const drop = slope * ((lx0 + lx1) / 2 - width / 2);
        const shift = -slope * ((ly0 + ly1) / 2 - height / 2);
        return [{
          text, confidence, chars, seqLen, box, src, ox, oy, dev: band.dev, staffHeight: band.staffHeight,
          x0: lx0 + shift, x1: lx1 + shift, y0: ly0 + drop, y1: ly1 + drop
        }];
      });
    };
    const names = [], sung = [];
    for (const band of nameBands(staffBoxes, width, height, slope)) {
      for (const item of await read(band)) {
        const tokens = item.text.split(/\s+/).filter(Boolean);
        const start = Math.max(0, tokens.findIndex(t => /^[\p{Lu}\p{Nd}]/u.test(t)));
        if (start < tokens.length) names.push([{ ...item, text: tokens.slice(start).join(' ') }]);
      }
    }
    for (const band of wordBands(staffs, width, height, slope)) {
      const items = await read(band);
      if (items.length) sung.push(...items.map(it => [it]));
    }
    signal.throwIfAborted();
    const found = emptyText();
    for (const { text, x0, x1, y0, y1, confidence, chars, seqLen, box, src, ox, oy, dev, staffHeight } of sung.flat()) {
      const hasChars = chars?.length === text.length && seqLen > 0;
      const charSpan = hasChars
        ? (start, end) => [
          x0 + (x1 - x0) * (chars[Math.min(start, chars.length - 1)].t / seqLen),
          x0 + (x1 - x0) * ((chars[Math.min(Math.max(start, end - 1), chars.length - 1)].t + 1) / seqLen)
        ]
        : null;
      const wordMeta = hasChars
        ? (start, end) => {
          const slice = chars.slice(start, end);
          const charXs = slice.map(c => x0 + (x1 - x0) * ((c.t + 0.5) / seqLen));
          const srcCharXs = slice.map(c => box.x0 + (box.x1 - box.x0) * ((c.t + 0.5) / seqLen));
          const srcBox = {
            x0: box.x0 + (box.x1 - box.x0) * (slice[0].t / seqLen),
            x1: box.x0 + (box.x1 - box.x0) * ((slice.at(-1).t + 1) / seqLen),
            y0: box.y0, y1: box.y1
          };
          return { charXs, inkGaps: measureInkGaps(src, srcBox, srcCharXs) };
        }
        : null;
      let localY = null;
      if (dev) {
        // Map each word's y back along the curved staff rather than using the box midpoint's offset.
        const midY = (box.y0 + box.y1) / 2;
        const h = box.y1 - box.y0;
        localY = (wx0, wx1) => {
          const wcx = (wx0 + wx1) / 2;
          const ly = oy + midY + dev(wcx);
          return { y: ly + slope * (wcx - width / 2), h };
        };
      } else if (box && (y1 - y0) > staffHeight * 0.62 && (x1 - x0) > staffHeight * 2) {
        localY = localInkMetrics(page, slope, box, staffHeight);
      }
      addText(found, text, x0, x1, y0, y1, confidence, y1 - y0, charSpan, localY, wordMeta);
    }
    await rescueBlankNotes(worker, page, staffs, found, slope, signal);
    markHyphens(found);
    detectPixelHyphens(page, found.words, slope);
    return { words: splitGlued(found.words), marks: found.marks, lines: printedLines(names, sung) };
  } finally {
    for (const c of tempCanvases) c.width = c.height = 0;
    page.width = page.height = 0;
  }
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
  try {
    const pixels = pagePixels(bitmap);
    const staffs = pageStaffs(doc, lines, findStaffs(pixels), width, height, pixels);
    const place = ({ words, marks }, fromOcr = false) => {
      for (const staff of staffs) staff.hits = [], staff.aboveHits = [], staff.marks = [];
      collectRows(words, marks, staffs, width, height);
      return attachLyrics(doc, staffs, width, verses, { fromOcr });
    };
    // Garbled hidden text on a scan is only a fallback for when the picture itself can't be read.
    const usePdfWords = () => pdfWords.length ? place(pdfText(pdfWords), false) : 0;
    let added = isGarbled ? 0 : usePdfWords();
    let incomplete = false, printed = [], usedOcr = false;
    // Where none of the PDF's words fit the notes, its text may be single letters, and a lone p or f means nothing.
    const read = isGarbled ? [] : pdfText(pdfWords).words.filter(word => added || !/^[pf]$/i.test(word.text));
    // A PDF may have selectable headings but rasterized music and lyrics.
    if (!added && (staffs.length || layout.staffBoxes.length)) {
      try {
        const worker = await getWorker();
        const text = await recognizeBands(worker, bitmap, staffs, layout.staffBoxes, signal);
        printed = text.lines;
        read.push(...text.words);
        added = place(text, true);
        usedOcr = added > 0;
      } catch {
        signal.throwIfAborted();
        incomplete = true;
      }
    }
    if (!added && isGarbled) added = usePdfWords();
    let marked = null;
    try {
      marked = addMarks(xml, doc, staffs, pixels, read);
    } catch (error) {
      console.warn('Hairpins and dynamics were left out of a page:', error); // The notes and words are still good.
    }
    return { added, usedOcr, incomplete, lines: printed, marked, xml: added ? new XMLSerializer().serializeToString(doc) : xml };
  } finally {
    bitmap.close();
  }
}

export async function createLyricWorker(assets, wasmUrl, signal) {
  return createPpocrWorker(assets, wasmUrl, signal);
}
