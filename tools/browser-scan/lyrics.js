// All coordinates are in pixels of the same image sent to the music reader.
function median(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

// Printed between the staves but never sung (as MARKINGS and RIGHTS_NOTICE in homr_vision.py; numbers and © are
// already gone from these words).
const MARKINGS = new Set(['P', 'J', 'mf', 'mt', 'mp', 'cresc', 'S', 'T', 'B', 'ALTO', 'TENOR', 'BASS', 'SOPRANO']);
const RIGHTS_NOTICE = /\bcopyright\b|\ball rights reserved\b|\bunauthori[sz]ed (?:copying|reproduction|duplication|use)\b|\bimportant notice\b|\b(?:reprinted|used) by permission\b|\blicen[cs]ed (?:to|for)\b/i;

// The last part, when it is a piano under singers' lines: nothing under it is sung. Two staves alone can be a
// choir's paired staves, so the left hand must also play chords in at least 3 bars. (As accompaniment_parts in
// homr_vision.py.)
function pianoPart(parts) {
  const last = parts.at(-1);
  if (parts.length < 2 || parts.slice(0, -1).every(part => part.querySelector('staves'))) return null;
  const chordBars = [...last.children].filter(measure =>
    [...measure.querySelectorAll(':scope > note')].some(note =>
      note.querySelector('chord') && note.querySelector('staff')?.textContent === '2'));
  return chordBars.length >= 3 ? last : null;
}

function lyricBands(doc, lines, width, height) {
  const bands = [];
  const parts = [...doc.documentElement.children].filter(el => el.localName === 'part');
  const piano = pianoPart(parts);
  for (const [index, line] of lines.entries()) {
    const staffHeight = (line.bottom - line.top) * height;
    if (staffHeight < 8) continue;
    const nextLine = lines[index + 1];
    const groups = [];
    for (const part of parts) {
      const byStaff = new Map();
      for (const measure of [...part.children].slice(line.measure, nextLine?.measure)) {
        for (const note of measure.querySelectorAll(':scope > note')) {
          if (!note.querySelector('pitch') || note.querySelector('grace, cue')) continue;
          const position = [...note.childNodes].find(node => node.nodeType === 8 && /imgpos:/.test(node.data));
          const match = position?.data.match(/imgpos:\s*(\d+),\s*(\d+)/);
          if (!match) continue;
          const staff = note.querySelector('staff')?.textContent || '1';
          if (!byStaff.has(staff)) byStaff.set(staff, []);
          byStaff.get(staff).push({
            note, x: Number(match[1]), y: Number(match[2]),
            voice: note.querySelector('voice')?.textContent || '1',
            chord: !!note.querySelector('chord')
          });
        }
      }
      for (const notes of byStaff.values()) {
        const voice = notes.find(note => !note.chord)?.voice;
        const anchors = notes.filter(note => !note.chord && note.voice === voice).sort((a, b) => a.x - b.x);
        if (anchors.length) groups.push({ anchors, center: median(notes.map(note => note.y)), sung: part !== piano });
      }
    }
    groups.sort((a, b) => a.center - b.center);
    for (const [staffIndex, group] of groups.entries()) {
      const { anchors, center, sung } = group;
      if (!sung) continue;
      const next = groups[staffIndex + 1];
      const staffBottom = staffIndex === 0 ? line.bottom * height : center + staffHeight * 0.52;
      const top = Math.max(0, Math.floor(staffBottom + staffHeight * 0.12));
      const bottom = Math.min(height, Math.ceil(Math.min(
        next ? next.center - staffHeight * 0.65 : (nextLine?.top ?? 1) * height - staffHeight * 0.3,
        staffBottom + staffHeight * 2.65
      )));
      const left = Math.max(0, Math.floor(anchors[0].x - staffHeight * 1.6));
      const right = Math.min(width, Math.ceil(anchors.at(-1).x + staffHeight * 1.8));
      if (bottom - top >= staffHeight * 0.32 && right > left) {
        bands.push({ top, bottom, left, right, anchors, staffHeight });
      }
    }
  }
  return bands;
}

function splitWords(text, left, right, top, bottom, confidence) {
  return [...text.matchAll(/[’']?[\p{L}\p{M}]+(?:[’'][\p{L}\p{M}]+)*[.,!?;:]?(?:[-‐])?/gu)].map(match => ({
    text: match[0].replace(/‐$/, '-'),
    x: left + (right - left) * (match.index + match[0].length / 2) / text.length,
    y: (top + bottom) / 2,
    height: bottom - top,
    confidence
  }));
}

export async function pdfLyricWords(page, viewport) {
  const { items } = await page.getTextContent();
  return items.flatMap(item => {
    if (!item.str?.trim() || !item.transform || !item.width) return [];
    const [left, baseline] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
    const height = Math.hypot(item.transform[2], item.transform[3]) * viewport.scale;
    return splitWords(item.str, left, left + item.width * viewport.scale, baseline - height, baseline, 100);
  });
}

async function recognizeBand(worker, image, band) {
  const { left, top, right, bottom } = band;
  const { data } = await worker.recognize(image, {
    rectangle: { left, top, width: right - left, height: bottom - top }
  }, { blocks: true, text: false });
  return (data.blocks || []).flatMap(block =>
    block.paragraphs.flatMap(paragraph => paragraph.lines.flatMap(line =>
      line.words.flatMap(word => {
        const { x0, x1, y0, y1 } = word.bbox;
        return splitWords(word.text, x0, x1, y0, y1, word.confidence);
      })
    ))
  ).filter(word => word.confidence >= 55);
}

function attachRows(doc, band, words) {
  const rows = [];
  for (const word of words.sort((a, b) => a.y - b.y)) {
    const row = rows.at(-1);
    if (row && word.y - row[0].y < band.staffHeight * 0.29) row.push(word);
    else rows.push([word]);
  }
  let added = 0;
  let verse = 0;
  for (const row of rows) {
    const matches = new Map();
    row.sort((a, b) => a.x - b.x);
    // Everything from a copyright notice down is small print.
    if (RIGHTS_NOTICE.test(row.map(word => word.text).join(' '))) break;
    for (const word of row) {
      if (MARKINGS.has(word.text.replace(/[.,:;]$/, ''))) continue;
      let best = null;
      let distance = band.staffHeight * 0.8;
      for (const anchor of band.anchors) {
        const dx = Math.abs(word.x - anchor.x);
        if (dx < distance) {
          best = anchor;
          distance = dx;
        }
      }
      if (!best) continue;
      const previous = matches.get(best);
      if (!previous || distance < previous.distance) matches.set(best, { word, distance });
    }
    // A stray tempo marking, page number, or isolated OCR fragment is not a lyric line.
    if (matches.size < Math.min(3, band.anchors.length)) continue;
    verse++;
    let continuing = false;
    let previousIndex = -2;
    for (const [index, anchor] of band.anchors.entries()) {
      const match = matches.get(anchor);
      if (!match || anchor.note.querySelector(`lyric[number="${verse}"]`)) continue;
      const { word, distance } = match;
      const hyphen = word.text.endsWith('-');
      const follows = continuing && previousIndex === index - 1;
      const lyric = doc.createElement('lyric');
      lyric.setAttribute('number', String(verse));
      if (word.confidence < 85 || distance > band.staffHeight * 0.45) lyric.setAttribute('data-uncertain', '1');
      const syllabic = doc.createElement('syllabic');
      syllabic.textContent = follows ? (hyphen ? 'middle' : 'end') : (hyphen ? 'begin' : 'single');
      const text = doc.createElement('text');
      text.textContent = hyphen ? word.text.slice(0, -1) : word.text;
      lyric.append(syllabic, text);
      anchor.note.append(lyric);
      continuing = hyphen;
      previousIndex = index;
      added++;
    }
  }
  return added;
}

export async function readPageLyrics(xml, { layout, image, width, height, pdfWords, getWorker, signal }) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const bands = lyricBands(doc, layout?.lines || [], width, height);
  let added = 0;
  let incomplete = false;
  for (const band of bands) {
    const inside = pdfWords.filter(word =>
      word.x >= band.left && word.x <= band.right && word.y >= band.top && word.y <= band.bottom);
    added += attachRows(doc, band, inside);
  }
  // A PDF may have selectable headings but rasterized music and lyrics.
  if (!added && bands.length) {
    try {
      const worker = await getWorker();
      for (const band of bands) {
        signal.throwIfAborted();
        const words = await recognizeBand(worker, image, band);
        signal.throwIfAborted();
        added += attachRows(doc, band, words.filter(word =>
          word.height >= band.staffHeight * 0.13 && word.height < band.staffHeight * 0.75));
      }
    } catch {
      signal.throwIfAborted();
      incomplete = true;
    }
  }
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
  await worker.setParameters({ tessedit_pageseg_mode: '6', user_defined_dpi: '300' });
  return worker;
}
