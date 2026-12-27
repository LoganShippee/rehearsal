// PP-OCRv5 mobile (DBNet detection + Latin SVTR/LCNet recognition) running on onnxruntime-web.
// Covers 30+ Latin-script languages, diacritics, apostrophes, and hyphens offline in the browser.
import * as ort from 'onnxruntime-web';

const DET_MEAN = [0.485, 0.456, 0.406];
const DET_STD = [0.229, 0.224, 0.225];
const CACHE_NAME = 'rehearsal-browser-scan-models-v1';
const OCR_VERSION = 'ppocrv5-1';

const yieldFrame = () => new Promise(resolve => setTimeout(resolve, 0));

async function fetchCached(url, asJson, signal) {
  let cache;
  try { cache = await caches.open(CACHE_NAME); } catch { /* Optional storage. */ }
  const cached = await cache?.match(url);
  if (cached) return asJson ? cached.json() : cached.arrayBuffer();
  const response = await fetch(url, signal ? { signal } : undefined);
  if (!response.ok || /text\/html/i.test(response.headers.get('content-type') || '')) {
    throw new Error(`Could not load OCR asset (${response.status}): ${url}`);
  }
  if (cache) {
    try { await cache.put(url, response.clone()); } catch { /* Quota full or private mode. */ }
  }
  return asJson ? response.json() : response.arrayBuffer();
}

// Connected-components DBNet box extractor on probability map [H, W].
function extractBoxes(prob, mapW, mapH, origW, origH, thresh = 0.32, boxThresh = 0.48) {
  const visited = new Uint8Array(mapW * mapH);
  const queue = new Int32Array(mapW * mapH);
  const boxes = [];
  for (let y = 0; y < mapH; y++) {
    for (let x = 0; x < mapW; x++) {
      const start = y * mapW + x;
      if (visited[start] || prob[start] < thresh) continue;
      let head = 0, tail = 0;
      queue[tail++] = start;
      visited[start] = 1;
      let minX = x, maxX = x, minY = y, maxY = y, sum = 0, count = 0;
      while (head < tail) {
        const idx = queue[head++];
        const cy = (idx / mapW) | 0;
        const cx = idx - cy * mapW;
        sum += prob[idx];
        count++;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;
        if (cx > 0 && !visited[idx - 1] && prob[idx - 1] >= thresh) { visited[idx - 1] = 1; queue[tail++] = idx - 1; }
        if (cx + 1 < mapW && !visited[idx + 1] && prob[idx + 1] >= thresh) { visited[idx + 1] = 1; queue[tail++] = idx + 1; }
        if (cy > 0 && !visited[idx - mapW] && prob[idx - mapW] >= thresh) { visited[idx - mapW] = 1; queue[tail++] = idx - mapW; }
        if (cy + 1 < mapH && !visited[idx + mapW] && prob[idx + mapW] >= thresh) { visited[idx + mapW] = 1; queue[tail++] = idx + mapW; }
      }
      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      if (bw < 3 || bh < 3 || sum / count < boxThresh) continue;
      // DBNet unclip: keep vertical padding tight so slurs/stems above a lyric line aren't swallowed.
      const padX = Math.min(bh * 0.55, (bw * bh * 1.4) / (2 * (bw + bh)));
      const padY = Math.min(bh * 0.36, (bw * bh * 1.1) / (2 * (bw + bh)));
      const sx = origW / mapW;
      const sy = origH / mapH;
      boxes.push({
        x0: Math.max(0, (minX - padX) * sx),
        y0: Math.max(0, (minY - padY) * sy),
        x1: Math.min(origW, (maxX + 1 + padX) * sx),
        y1: Math.min(origH, (maxY + 1 + padY) * sy),
        score: sum / count
      });
    }
  }
  return boxes.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
}

export async function createPpocrWorker(assets, wasmUrl, signal) {
  if (wasmUrl) ort.env.wasm.wasmPaths = typeof wasmUrl === 'string' && wasmUrl.endsWith('/') ? wasmUrl : { wasm: wasmUrl };
  ort.env.wasm.numThreads = 1;
  const assetUrl = file => new URL(`ocr/${file}?v=${OCR_VERSION}`, assets).href;
  const [dict, detBytes, recBytes] = await Promise.all([
    fetchCached(assetUrl('ppocrv5-latin-dict.json'), true, signal),
    fetchCached(assetUrl('ppocrv5-det.onnx'), false, signal),
    fetchCached(assetUrl('ppocrv5-latin-rec.onnx'), false, signal)
  ]);
  signal?.throwIfAborted();
  const [detRes, recRes] = await Promise.allSettled([
    ort.InferenceSession.create(new Uint8Array(detBytes), { executionProviders: ['wasm'] }),
    ort.InferenceSession.create(new Uint8Array(recBytes), { executionProviders: ['wasm'] })
  ]);
  const releaseFulfilled = () => Promise.allSettled([
    detRes.status === 'fulfilled' ? detRes.value.release() : Promise.resolve(),
    recRes.status === 'fulfilled' ? recRes.value.release() : Promise.resolve()
  ]);
  if (detRes.status === 'rejected' || recRes.status === 'rejected') {
    await releaseFulfilled();
    throw (detRes.status === 'rejected' ? detRes.reason : recRes.reason);
  }
  const detSession = detRes.value;
  const recSession = recRes.value;
  if (signal?.aborted) {
    await releaseFulfilled();
    signal.throwIfAborted();
  }
  const detIn = detSession.inputNames[0];
  const detOut = detSession.outputNames[0];
  const recIn = recSession.inputNames[0];
  const recOut = recSession.outputNames[0];
  let closed = false;
  let inFlight = Promise.resolve();

  const serialize = fn => {
    const run = inFlight.then(() => (closed ? null : fn()));
    inFlight = run.catch(() => {});
    return run;
  };

  async function detectBand(canvas, left, top, width, height) {
    if (closed) return [];
    const maxSide = 2240;
    const scale = Math.min(1, maxSide / Math.max(width, height));
    const rw = Math.max(32, Math.round(width * scale / 32) * 32);
    const rh = Math.max(32, Math.round(height * scale / 32) * 32);
    const tmp = document.createElement('canvas');
    let tensor = null, out = null;
    try {
      tmp.width = rw;
      tmp.height = rh;
      const ctx = tmp.getContext('2d', { willReadFrequently: true });
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, rw, rh);
      ctx.drawImage(canvas, left, top, width, height, 0, 0, rw, rh);
      const img = ctx.getImageData(0, 0, rw, rh).data;
      const size = rw * rh;
      const input = new Float32Array(3 * size);
      for (let i = 0; i < size; i++) {
        const r = img[i * 4] / 255;
        const g = img[i * 4 + 1] / 255;
        const b = img[i * 4 + 2] / 255;
        input[i] = (b - DET_MEAN[2]) / DET_STD[2];
        input[size + i] = (g - DET_MEAN[1]) / DET_STD[1];
        input[2 * size + i] = (r - DET_MEAN[0]) / DET_STD[0];
      }
      tensor = new ort.Tensor('float32', input, [1, 3, rh, rw]);
      out = await serialize(() => detSession.run({ [detIn]: tensor }));
      if (!out) return [];
      const boxes = extractBoxes(out[detOut].data, rw, rh, width, height);
      return boxes.map(b => ({
        x0: left + b.x0, y0: top + b.y0, x1: left + b.x1, y1: top + b.y1, score: b.score
      }));
    } finally {
      tensor?.dispose();
      out?.[detOut]?.dispose();
      tmp.width = tmp.height = 0;
    }
  }

  async function recognizeCrop(canvas, box) {
    if (closed) return { text: '', confidence: 0, chars: [], seqLen: 0, box };
    const bw = Math.max(1, box.x1 - box.x0);
    const bh = Math.max(1, box.y1 - box.y0);
    const targetH = 48;
    const targetW = Math.max(32, Math.min(1600, Math.ceil(bw * (targetH / bh))));
    const tmp = document.createElement('canvas');
    let tensor = null, out = null;
    try {
      tmp.width = targetW;
      tmp.height = targetH;
      const ctx = tmp.getContext('2d', { willReadFrequently: true });
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.drawImage(canvas, box.x0, box.y0, bw, bh, 0, 0, targetW, targetH);
      const img = ctx.getImageData(0, 0, targetW, targetH).data;
      const size = targetW * targetH;
      const input = new Float32Array(3 * size);
      for (let i = 0; i < size; i++) {
        const r = img[i * 4] / 255;
        const g = img[i * 4 + 1] / 255;
        const b = img[i * 4 + 2] / 255;
        input[i] = (b - 0.5) / 0.5;
        input[size + i] = (g - 0.5) / 0.5;
        input[2 * size + i] = (r - 0.5) / 0.5;
      }
      tensor = new ort.Tensor('float32', input, [1, 3, targetH, targetW]);
      out = await serialize(() => recSession.run({ [recIn]: tensor }));
      if (!out) return { text: '', confidence: 0, chars: [], seqLen: 0, box };
      const logits = out[recOut].data;
      const [, seqLen, numClasses] = out[recOut].dims;
      let prev = 0;
      const chars = [];
      for (let t = 0; t < seqLen; t++) {
        const base = t * numClasses;
        let bestIdx = 0, bestVal = logits[base];
        for (let c = 1; c < numClasses; c++) {
          const v = logits[base + c];
          if (v > bestVal) { bestVal = v; bestIdx = c; }
        }
        if (bestIdx !== 0 && bestIdx !== prev) {
          const ch = dict[bestIdx] ?? '';
          if (ch) chars.push({ ch, t, conf: bestVal });
        }
        prev = bestIdx;
      }
      // Insert a space where CTC timesteps show a clear horizontal gap between syllables under adjacent notes.
      if (chars.length >= 3) {
        const steps = [];
        for (let i = 1; i < chars.length; i++) {
          if (chars[i - 1].ch !== ' ' && chars[i].ch !== ' ') steps.push(chars[i].t - chars[i - 1].t);
        }
        if (steps.length) {
          steps.sort((a, b) => a - b);
          const medStep = steps[steps.length >> 1];
          const gapThresh = Math.max(4, medStep * 2.3);
          const spaced = [chars[0]];
          for (let i = 1; i < chars.length; i++) {
            const prevC = chars[i - 1], curC = chars[i];
            if (prevC.ch !== ' ' && curC.ch !== ' ' && curC.t - prevC.t >= gapThresh) {
              spaced.push({ ch: ' ', t: (prevC.t + curC.t) / 2, conf: 1 });
            }
            spaced.push(curC);
          }
          chars.length = 0;
          chars.push(...spaced);
        }
      }
      const text = chars.map(c => c.ch).join('');
      const nonSpace = chars.filter(c => c.ch !== ' ');
      const confidence = nonSpace.length ? (nonSpace.reduce((s, c) => s + c.conf, 0) / nonSpace.length) * 100 : 0;
      return { text, confidence, chars, seqLen, box };
    } finally {
      tensor?.dispose();
      out?.[recOut]?.dispose();
      tmp.width = tmp.height = 0;
    }
  }

  return {
    async recognizeBand(canvas, { left, top, right, bottom }, bandSignal) {
      bandSignal?.throwIfAborted();
      const boxes = await detectBand(canvas, left, top, right - left, bottom - top);
      const results = [];
      for (const box of boxes) {
        bandSignal?.throwIfAborted();
        await yieldFrame();
        const rec = await recognizeCrop(canvas, box);
        if (rec.text.trim()) results.push(rec);
      }
      return results;
    },
    recognizeCrop,
    async terminate() {
      if (closed) return;
      closed = true;
      await inFlight;
      await Promise.allSettled([detSession.release(), recSession.release()]);
    }
  };
}
