// Reads a score on this computer. web/scan-local-client.js runs it and answers the scanning screen, as
// tools/omr-service/server.py does for the Mac app; the events are the ones homr_vision.py sends that server.
import { createReader, MODELS } from '@claudiamatosa/homr-web';
import { createLyricWorker, pdfLyricWords, readPageLyrics } from './lyrics.js';
import { pageFacts, pdfTextFacts } from './page-facts.js';

export { joinPages, placeWords } from './score.js';

const chunkSize = 16 * 1024 * 1024;

const toBlob = (canvas, type, quality) => new Promise((resolve, reject) =>
  canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('This browser could not open the page.')), type, quality));

async function pdfPageImage(pdf, number, signal) {
  const page = await pdf.getPage(number);
  signal.throwIfAborted();
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: 3300 / Math.max(base.width, base.height) });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const render = page.render({ canvasContext: canvas.getContext('2d'), viewport });
  const cancel = () => render.cancel();
  signal.addEventListener('abort', cancel, { once: true });
  try {
    await render.promise;
    signal.throwIfAborted();
    const image = await toBlob(canvas, 'image/png');
    const text = await page.getTextContent().catch(() => ({ items: [] }));
    const pdfWords = await pdfLyricWords(page, viewport).catch(() => []);
    return {
      image, width: canvas.width, height: canvas.height, pdfWords,
      text: text.items.map(item => item.str || '').join(' '), lines: printedLines(text.items, viewport)
    };
  } finally {
    signal.removeEventListener('abort', cancel);
    canvas.width = canvas.height = 0;
    page.cleanup();
  }
}

// A PDF's words by printed line, each with its box, so the page joiner can see names like "C Instrument".
function printedLines(items, viewport) {
  const lines = [];
  for (const item of items) {
    if (!item.str?.trim() || !item.transform || !item.width) continue;
    const [left, baseline] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
    const height = Math.hypot(item.transform[2], item.transform[3]) * viewport.scale;
    const width = item.width * viewport.scale;
    const tokens = [...item.str.matchAll(/\S+/g)].map(match => ({
      text: match[0].replace(/[-‐]$/, ''), hyphen: /[-‐]$/.test(match[0]),
      box: [left + width * match.index / item.str.length, baseline - height, width * match[0].length / item.str.length, height]
    }));
    let line = lines.find(l => Math.abs(l.baseline - baseline) < 0.3 * height);
    if (!line) lines.push(line = { baseline, tokens: [] });
    line.tokens.push(...tokens);
  }
  return lines.map(({ tokens }) => {
    tokens.sort((a, b) => a.box[0] - b.box[0]);
    return { text: tokens.map(token => token.text).join(' '), tokens };
  });
}

// The music reader works on a smaller copy of a very large page, and gives positions on that copy.
function fitToReader(input, result) {
  const [width, height] = result.warnings.find(warning => warning.kind === 'scaled-down')?.to || [input.width, input.height];
  const sx = width / input.width, sy = height / input.height;
  return {
    ...input, width, height, resized: sx !== 1,
    pdfWords: input.pdfWords.map(word => ({ ...word, x: word.x * sx, y: word.y * sy, height: word.height * sy })),
    lines: input.lines.map(line => ({
      ...line, tokens: line.tokens.map(token => ({
        ...token, box: [token.box[0] * sx, token.box[1] * sy, token.box[2] * sx, token.box[3] * sy]
      }))
    }))
  };
}

async function wordImage({ image, width, height, resized }) {
  if (!resized) return image;
  const bitmap = await createImageBitmap(image, { resizeWidth: width, resizeHeight: height });
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d').drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas;
}

const staffText = boxes => boxes.map(({ x, y, w, h, grand }) =>
  [grand ? 1 : 0, x + w / 2, y + h / 2, w, h].join(' ')).join('\n');

/**
 * Reads music, on the graphics chip where there is one. It can start before a scan does; the scan then puts its own
 * callbacks in `listeners` to follow along.
 */
function musicReader(assets) {
  const stopped = new AbortController();
  const listeners = {};
  let cache;
  // The first scan downloads about 175 MB, minutes on a slow connection, so its progress is counted in bytes.
  const all = MODELS.reduce((sum, model) => sum + model.bytes, 0);
  let have = 0, fromNetwork = false, shownMb = -1;
  const showLoaded = () => {
    const mb = Math.floor(have / 1e6);
    if (mb === shownMb && have < all) return;
    shownMb = mb;
    listeners.onModels?.({ have, all, fromNetwork });
  };
  async function readChunk(response) {
    const parts = [];
    for (const stream = response.body.getReader(); ;) {
      const { done, value } = await stream.read();
      if (done) break;
      parts.push(value);
      have += value.length;
      showLoaded();
    }
    return new Blob(parts).arrayBuffer();
  }
  const loadModel = async model => {
    try { cache ||= await caches.open('rehearsal-browser-scan-models-v1'); } catch { /* Optional storage. */ }
    const bytes = new Uint8Array(model.bytes);
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      stopped.signal.throwIfAborted();
      const url = new URL(`models/${model.sha256}.${offset / chunkSize}`, assets);
      const cached = await cache?.match(url);
      const response = cached || await fetch(url, { signal: stopped.signal });
      if (!response.ok) throw new Error('Could not download the music reader. Check your connection and try again.');
      if (!cached) fromNetwork = true;
      const chunk = await readChunk(cached ? response : response.clone());
      if (chunk.byteLength !== Math.min(chunkSize, bytes.length - offset)) {
        await cache?.delete(url);
        throw new Error('A reader file was incomplete. Try the scan again.');
      }
      bytes.set(new Uint8Array(chunk), offset);
      if (!cached) {
        try { await cache?.put(url, response); } catch { /* Continue without caching. */ }
      }
    }
    return bytes.buffer;
  };
  // The graphics chip reads a page several times faster, but some computers have one that fails partway.
  // Then start again without it, once, rather than lose the scan.
  let usesGraphics = Boolean(navigator.gpu);
  let reader, starting;
  const start = () => starting ||= (async () => {
    have = 0;
    shownMb = -1;
    const made = await createReader({
      assets: new URL('pdfjs/', assets), providers: usesGraphics ? 'auto' : 'wasm', loadModel,
      onLive: event => listeners.onLive?.(event)
    });
    if (stopped.signal.aborted) {
      made.close();
      stopped.signal.throwIfAborted();
    }
    return reader = made;
  })().catch(error => {
    starting = null;   // the next try starts afresh
    throw error;
  });
  return {
    listeners,
    start,
    async read(image, signal) {
      try {
        if (!reader) {
          if (starting) listeners.onModels?.({ have, all, fromNetwork });
          await start();
          listeners.onReady?.();
        }
        return await reader.read(image, { signal });
      } catch (error) {
        if (signal.aborted || stopped.signal.aborted || error.kind === 'no-music' || !usesGraphics) throw error;
        usesGraphics = false;
        reader?.close();
        reader = starting = null;
        return this.read(image, signal);
      }
    },
    close() {
      stopped.abort();
      reader?.close();
    }
  };
}

// One music reader, shared by scans in a row. It takes about 1.5 GB, so it goes away when nobody uses it for a while,
// and right after each scan unless the browser says the computer has plenty of memory (iPads and Safari don't say).
const idleTime = 3 * 60 * 1000;
const roomy = (navigator.deviceMemory || 0) >= 8;
let music, busy = false, idle;

function dropMusic() {
  clearTimeout(idle);
  music?.close();
  music = null;
}
function restMusic() {
  clearTimeout(idle);
  idle = setTimeout(dropMusic, idleTime);
}

/** Start loading the music reader while the teacher is still choosing pages. */
export function warmReader({ assets }) {
  if (busy) return;
  music ||= musicReader(assets);
  music.start().catch(() => {});   // the scan tries again and says what went wrong
  restMusic();
}

/** Let go of a reader that was started early but isn't needed. A running scan keeps its own. */
export function coolReader() {
  if (!busy) dropMusic();
}

/** Reads words while the next page's notes are read. A page whose words can't be read keeps its notes. */
function wordReader({ assets, signal }) {
  let worker, starting;
  const stop = () => { worker?.terminate().catch(() => {}); };
  const aborted = new Promise((_, reject) => signal.addEventListener('abort', () => { stop(); reject(signal.reason); }, { once: true }));
  aborted.catch(() => {});
  const getWorker = () => starting ||= createLyricWorker(assets).then(created => {
    worker = created;
    if (signal.aborted) stop();
    signal.throwIfAborted();
    return worker;
  });
  let last = Promise.resolve();
  return {
    read(page, input, layout) {
      const job = last.then(async () => {
        signal.throwIfAborted();
        const image = await wordImage(input);
        const lyrics = await Promise.race([
          readPageLyrics(page.xml, { ...input, image, layout, getWorker, signal }), aborted
        ]);
        page.lyricXml = lyrics.added ? lyrics.xml : null;
        page.words.ocr.lines.push(...lyrics.lines || []);
        page.wordsMissing = lyrics.incomplete;
      }).catch(() => { page.wordsMissing = true; });
      last = job;
      return job;
    },
    stop
  };
}

/**
 * pages are the page numbers to read. onEvent gets {progress} and {page} events; page numbers in them count the pages
 * being read, from 1. Resolves to the pages with music on them, and
 * the pictures of all of them.
 */
export async function readScan(file, { assets, signal, pdf, pages, onEvent }) {
  const total = pages.length;
  let current = 1;
  const percent = share => 12 + Math.round((current - 1 + share) / total * 76);
  const progress = (pct, detail, more) => onEvent({
    progress: { pct, stage: 'running_omr', detail, page: current, totalPages: total, ...more }
  });
  const onLive = event => {
    const of = `${current} of ${total}`;
    if (event.kind === 'staffs') {
      const staffBoxes = event.staffBoxes.map(({ x, y, w, h }) => ({ x, y, w, h }));
      progress(percent(0.06), `Found ${staffBoxes.length} staves${total > 1 ? ` on page ${current}` : ''}…`,
        { staffBoxes, staffIndex: 0, staffTotal: staffBoxes.length });
      return;
    }
    const { kind, ...live } = event;
    const n = live.staffIndex ?? live.staffDone;
    progress(percent((kind === 'staff' ? n - 0.5 : n) / live.staffTotal),
      total > 1 ? `Reading page ${of} (staff ${n} of ${live.staffTotal})…` : `Reading staff ${n} of ${live.staffTotal}…`, live);
  };
  clearTimeout(idle);
  busy = true;
  music ||= musicReader(assets);
  const stop = () => dropMusic();   // stops a download too
  signal.addEventListener('abort', stop, { once: true });
  const doneReading = keepIt => {
    if (!busy) return;
    busy = false;
    signal.removeEventListener('abort', stop);
    if (music) music.listeners.onLive = music.listeners.onReady = music.listeners.onModels = null;
    if (keepIt) restMusic(); else dropMusic();
  };
  Object.assign(music.listeners, {
    onLive,
    onReady: () => progress(percent(0.02), 'Finding staves…'),
    onModels({ have, all, fromNetwork }) {
      const mb = bytes => Math.round(bytes / 1e6);
      const detail = have >= all ? 'Starting the music reader…'
        : fromNetwork ? `Downloading the music reader, first time only (${mb(have)} of ${mb(all)} MB)…` : 'Loading the music reader…';
      onEvent({ progress: { pct: 5 + Math.round(6 * have / all), stage: 'preparing', detail, page: 1, totalPages: total } });
    }
  });
  const words = wordReader({ assets, signal });
  const found = [], images = [], wordJobs = [], texts = [];
  try {
    for (const [i, number] of pages.entries()) {
      signal.throwIfAborted();
      current = i + 1;
      progress(percent(0.02), total > 1 ? `Opening page ${current} of ${total}…` : 'Finding staves…');
      let input;
      if (pdf) input = await pdfPageImage(pdf, number, signal);
      else {
        const { width, height } = await createImageBitmap(file);
        input = { image: file, width, height, pdfWords: [], text: '', lines: [] };
      }
      texts.push(input.text);
      images.push(input.image);
      let result;
      try {
        result = await music.read(input.image, signal);
      } catch (error) {
        if (error.kind !== 'no-music') throw error;
      }
      if (result?.musicXml) {
        const image = input.image;
        input = fitToReader(input, result);
        const [layout] = result.layout;
        const page = {
          page: current, xml: result.musicXml, image,
          words: {
            page: current, staffs: staffText(layout.staffBoxes),
            ocr: { width: input.width, height: input.height, lines: input.lines }
          }
        };
        page.facts = { page: current, totalPages: total, ...pageFacts(page.xml, { ...input, staffBoxes: layout.staffBoxes }) };
        if (page.facts.noteCount) {
          found.push(page);
          wordJobs.push(words.read(page, input, layout));
          onEvent({ page });
        }
      }
      progress(percent(0.98), total > 1 ? `Finished page ${current} of ${total}` : 'Finished reading page');
    }
    doneReading(roomy);   // the words don't need its memory
    let ready = 0;
    for (const job of wordJobs) job.then(() => { ready++; });
    for (const [done, job] of wordJobs.entries()) {
      await Promise.resolve();
      if (done >= ready) {
        progress(90 + Math.floor(3 * done / wordJobs.length),
          `Notes are done. Reading the words: ${done} of ${wordJobs.length} pages read…`, { stage: 'merging' });
      }
      await job;
    }
    signal.throwIfAborted();
    return { pages: found, images, pdfText: pdfTextFacts(texts.join('\n')) };
  } finally {
    doneReading(false);   // only when the scan failed or was stopped
    words.stop();
  }
}

/** A PDF of only the pages that were read, so the editor counts pages as the scan does. */
export async function picturePdf(images) {
  const encoder = new TextEncoder();
  const chunks = [], starts = [];
  let size = 0;
  const write = data => {
    const bytes = typeof data === 'string' ? encoder.encode(data) : data;
    chunks.push(bytes);
    size += bytes.length;
  };
  const object = (id, ...body) => {
    starts[id] = size;
    write(`${id} 0 obj\n`);
    body.forEach(write);
    write('\nendobj\n');
  };
  write('%PDF-1.4\n');
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, `<< /Type /Pages /Count ${images.length} /Kids [${images.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`);
  for (const [i, image] of images.entries()) {
    const bitmap = await createImageBitmap(image);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    const jpeg = new Uint8Array(await (await toBlob(canvas, 'image/jpeg', 0.92)).arrayBuffer());
    const { width, height } = canvas;
    const scale = 792 / Math.max(width, height);
    const w = (width * scale).toFixed(2), h = (height * scale).toFixed(2);
    const id = 3 + i * 3, draw = `q ${w} 0 0 ${h} 0 0 cm /Page Do Q`;
    object(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Contents ${id + 1} 0 R /Resources << /XObject << /Page ${id + 2} 0 R >> >> >>`);
    object(id + 1, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
    object(id + 2, `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`, jpeg, '\nendstream');
    canvas.width = canvas.height = 0;
  }
  const xref = size;
  write(`xref\n0 ${starts.length}\n0000000000 65535 f \n`);
  for (const start of starts.slice(1)) write(`${String(start).padStart(10, '0')} 00000 n \n`);
  write(`trailer\n<< /Size ${starts.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(chunks, { type: 'application/pdf' });
}
