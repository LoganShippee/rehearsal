import { createReader } from '@claudiamatosa/homr-web';
import { createLyricWorker, pdfLyricWords, readPageLyrics } from './lyrics.js';

const chunkSize = 16 * 1024 * 1024;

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
    const image = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!image) throw new Error(`Could not open page ${number}.`);
    const pdfWords = await pdfLyricWords(page, viewport).catch(() => []);
    return { image, width: canvas.width, height: canvas.height, pdfWords };
  } finally {
    signal.removeEventListener('abort', cancel);
    canvas.width = canvas.height = 0;
    page.cleanup();
  }
}

export async function readPages(file, { assets, signal, pdf, pages, onProgress, onPage }) {
  let cache;
  try { cache = await caches.open('rehearsal-browser-scan-models-v1'); } catch { /* Optional storage. */ }
  const startReader = providers => createReader({
    assets: new URL('pdfjs/', assets),
    providers,
    onProgress({ step, done, total }) {
      if (step === 'models') onProgress(`Loading the music reader (${done} of ${total})…`);
    },
    async loadModel(model) {
      const bytes = new Uint8Array(model.bytes);
      for (let offset = 0; offset < bytes.length; offset += chunkSize) {
        signal.throwIfAborted();
        const url = new URL(`models/${model.sha256}.${offset / chunkSize}`, assets);
        const cached = await cache?.match(url);
        const response = cached || await fetch(url, { signal });
        if (!response.ok) throw new Error('Could not download the music reader. Check your connection and try again.');
        const chunk = await (cached ? response : response.clone()).arrayBuffer();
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
    }
  });
  // The graphics chip reads a page several times faster, but some computers have one that fails partway.
  // Then start again without it, once, rather than lose the scan.
  let usesGraphics = Boolean(navigator.gpu);
  let reader;
  const readMusic = async image => {
    try {
      reader ||= await startReader(usesGraphics ? 'auto' : 'wasm');
      return await reader.read(image, { signal });
    } catch (error) {
      if (signal.aborted || error.kind === 'no-music' || !usesGraphics) throw error;
      usesGraphics = false;
      reader?.close();
      reader = null;
      return readMusic(image);
    }
  };
  const skipped = [];
  const lyricProblems = [];
  let lyricCount = 0;
  let worker;
  let workerPromise;
  const stopWorker = () => { worker?.terminate().catch(() => {}); };
  let abortLyrics;
  const lyricAbort = new Promise((_, reject) => { abortLyrics = () => reject(signal.reason); });
  signal.addEventListener('abort', stopWorker, { once: true });
  const getWorker = () => workerPromise ||= createLyricWorker(assets).then(created => {
    worker = created;
    if (signal.aborted) {
      stopWorker();
      signal.throwIfAborted();
    }
    return worker;
  });

  try {
    for (const [i, page] of pages.entries()) {
      signal.throwIfAborted();
      onProgress(`Reading ${pdf ? `page ${page} (${i + 1} of ${pages.length})` : 'the photo'}…`);
      const input = pdf ? await pdfPageImage(pdf, page, signal) : { image: file, pdfWords: [] };
      let result;
      try {
        result = await readMusic(input.image);
      } catch (error) {
        if (error.kind !== 'no-music') throw error;
      }
      if (!result?.musicXml) {
        skipped.push(page);
        continue;
      }
      let xml = result.musicXml;
      try {
        onProgress(`Reading lyrics on ${pdf ? `page ${page}` : 'the photo'}…`);
        if (!pdf) {
          const bitmap = await createImageBitmap(file);
          input.width = bitmap.width;
          input.height = bitmap.height;
          bitmap.close();
        }
        const resized = result.warnings.find(warning => warning.kind === 'scaled-down');
        if (resized) {
          const [width, height] = resized.to;
          input.pdfWords = input.pdfWords.map(word => ({
            ...word, x: word.x * width / input.width,
            y: word.y * height / input.height, height: word.height * height / input.height
          }));
          input.width = width;
          input.height = height;
          input.resized = true;
        }
        // OCR a resized copy when the music reader reduced the source dimensions.
        if (input.resized) {
          const bitmap = await createImageBitmap(input.image, { resizeWidth: input.width, resizeHeight: input.height });
          const canvas = document.createElement('canvas');
          canvas.width = input.width;
          canvas.height = input.height;
          canvas.getContext('2d').drawImage(bitmap, 0, 0);
          bitmap.close();
          input.image = canvas;
        }
        signal.throwIfAborted();
        signal.addEventListener('abort', abortLyrics, { once: true });
        let lyrics;
        try {
          lyrics = await Promise.race([
            readPageLyrics(xml, { ...input, layout: result.layout[0], getWorker, signal }), lyricAbort
          ]);
        } finally {
          signal.removeEventListener('abort', abortLyrics);
        }
        xml = lyrics.xml;
        lyricCount += lyrics.added;
        if (lyrics.incomplete) lyricProblems.push(page);
      } catch {
        signal.throwIfAborted();
        lyricProblems.push(page);
      }
      if (!onPage(page, xml)) skipped.push(page);
    }
    return { skipped, lyricCount, lyricProblems };
  } finally {
    signal.removeEventListener('abort', stopWorker);
    stopWorker();
    reader?.close();
  }
}
