'use strict';
/* Rehearsal Scan & Fix — reads scores on this computer instead of on the scan server.
   Answers the same calls as scan-client.js with the same job details as tools/omr-service/server.py, so the
   scanning screen and the editor are one and the same on both. The reader itself is scan-runtime/reader.js
   (built by tools/browser-scan/build-runtime.sh). */

(function () {
  const STORE = 'rehearsal-scan-jobs-v1';   // finished scans, so a reload can bring the last ones back
  const KEEP = 4;
  const LIVE_DOTS = 360, LIVE_BARS = 200;   // as the scan server
  const PUBLIC = ['jobId', 'status', 'progress', 'stage', 'stageDetail', 'currentPage', 'totalPages', 'livePreview',
    'uploadHash', 'filename', 'mimeType', 'instrument', 'title', 'scanMode', 'hints', 'selectedPages', 'error',
    'warning', 'skippedPages', 'partialPages', 'detectedSpokenCues', 'lineQuestions', 'lineCheck', 'pdfTextMeta',
    'rawMusicxml', 'correctedMusicxml'];

  const jobs = new Map();
  let queue = Promise.resolve();
  let runtime;

  // The Mac app doesn't carry the reader (220 MB); it loads the website's. The scan itself still stays on this Mac.
  const assets = () => new URL('scan-runtime/', IS_NATIVE
    ? window.SCAN_READER_SITE || (window.REHEARSAL_RUNTIME?.scanReaderLocal ? document.baseURI : 'https://app.rehearsalmusic.com/')
    : document.baseURI);
  // After a release an old reader.js can be kept for hours, and the files it needs are gone. In a browser sw.js sees to that.
  const loadReader = () => runtime ||= import(new URL(IS_NATIVE ? `reader.js?t=${Date.now()}` : 'reader.js', assets()).href).catch(error => {
    runtime = null;
    throw error;
  });

  const answer = job => ({
    ok: true, cacheHit: false, verified: !!job.correctedMusicxml, multiRun: 'off', alternateRuns: [],
    ...Object.fromEntries(PUBLIC.map(key => [key, job[key] ?? null])),
    partialPages: job.partialPages.slice()
  });
  const refuse = (error, errorCode) => ({ ok: false, error, errorCode });

  // ---------- live updates, as the scan server keeps them
  function showProgress(job, { pct, stage, detail, page, totalPages, ...live }) {
    job.progress = Math.max(job.progress, Math.min(94, pct));
    Object.assign(job, { stage, stageDetail: detail, currentPage: page, totalPages });
    if (!job.livePreview || job.livePreview.page !== page) {
      job.livePreview = { page, staffBoxes: [], staffIndex: 0, staffDone: 0, staffTotal: 0, noteDots: [], barlines: [] };
    }
    const shown = job.livePreview;
    if (live.staffBoxes) shown.staffBoxes = live.staffBoxes;
    if (live.staffIndex != null) shown.staffIndex = live.staffIndex;
    if (live.staffDone != null) shown.staffDone = Math.max(shown.staffDone, live.staffDone);
    if (live.staffTotal != null) shown.staffTotal = Math.max(shown.staffTotal, live.staffTotal);
    if (live.staffNotes) shown.noteDots = shown.noteDots.concat(live.staffNotes).slice(0, LIVE_DOTS);
    if (live.staffBars) shown.barlines = shown.barlines.concat(live.staffBars).slice(0, LIVE_BARS);
  }

  function useJoined(job, joined) {
    job.joined = joined;
    job.rawMusicxml = joined.xml;
    job.lineQuestions = joined.lineInfo.lineQuestions || [];
    const check = joined.lineInfo.lineCheck;
    // Name pages by their number in the teacher's file.
    job.lineCheck = check
      ? { ...check, pages: check.pages.map(p => ({ ...p, page: job.selectedPages[p.page - 1] || p.page })) } : null;
  }

  async function openPdf(blob) {
    if (!window.pdfjsLib) throw new Error('PDF files can’t be opened here.');
    window.pdfjsLib.GlobalWorkerOptions.workerSrc ||= 'vendor/pdf.worker.min.js';
    return window.pdfjsLib.getDocument({ data: await blob.arrayBuffer(), isEvalSupported: false }).promise;
  }

  async function run(job) {
    const { signal } = job.abort;
    if (signal.aborted) return;
    Object.assign(job, { status: 'processing', stage: 'preparing', stageDetail: 'Loading the music reader…', progress: 5 });
    let pdf;
    try {
      const { readScan, joinPages, picturePdf } = await loadReader();
      if (job.mimeType === 'application/pdf') pdf = await openPdf(job.original);
      const numbers = job.selectedPages.length ? job.selectedPages
        : Array.from({ length: pdf ? pdf.numPages : 1 }, (_, i) => i + 1);
      job.totalPages = numbers.length;
      const { pages, images, pdfText } = await readScan(job.original, {
        assets: assets(), signal, pdf, pages: numbers,
        onEvent({ progress, page }) {
          if (progress) showProgress(job, progress);
          if (page) {
            job.pages.push(page);
            job.partialPages.push(page.facts);
          }
        }
      });
      if (!pages.length) throw new Error('No notes were found. Try a clearer score.');
      showProgress(job, {
        pct: 90, stage: 'merging', detail: `Combining parts across ${pages.length} pages…`, page: numbers.length, totalPages: numbers.length
      });
      useJoined(job, joinPages(pages, job.hints));
      job.pdfTextMeta = pdfText;
      job.detectedSpokenCues = pdfText?.spokenCues || [];
      const read = new Set(pages.map(p => p.page));
      job.skippedPages = numbers.flatMap((number, i) => read.has(i + 1) ? [] : [number]);
      if (job.skippedPages.length) {
        const one = job.skippedPages.length === 1;
        job.warning = `Skipped page${one ? '' : 's'} ${job.skippedPages.join(', ')} (no readable staves found).`;
      }
      if (pdf && job.selectedPages.length) job.original = await picturePdf(images);
      signal.throwIfAborted();
      Object.assign(job, { status: 'completed', stage: 'completed', stageDetail: 'Scan complete.', progress: 100, livePreview: null });
      keep(job);
    } catch (error) {
      job.livePreview = null;
      if (signal.aborted) job.status = 'cancelled';
      else Object.assign(job, { status: 'failed', error: error?.message || 'Could not read the score.' });
    } finally {
      pdf?.destroy();
    }
  }

  // ---------- finished scans on this device
  const address = (jobId, name) => new URL(`scan-jobs/${jobId}/${name}`, document.baseURI).href;

  // hw-teacher-api.js deletes these when a teacher signs out, and on a shared computer they are never kept.
  async function keep(job) {
    if (window.HW_TEACHER_API?.isEphemeral()) return;
    try {
      const store = await caches.open(STORE);
      const { abort, original, pages, urls, ...rest } = job;
      const saved = { ...rest, pages: pages.map(({ image, ...page }) => page), savedAt: Date.now() };
      await store.put(address(job.jobId, 'original'), new Response(original));
      for (const page of pages) await store.put(address(job.jobId, `page-${page.page}`), new Response(page.image));
      await store.put(address(job.jobId, 'job'), new Response(JSON.stringify(saved)));
      const others = [];
      for (const { url } of await store.keys()) {
        if (url.endsWith('/job')) others.push({ url, at: (await (await store.match(url)).json()).savedAt });
      }
      const old = others.sort((a, b) => b.at - a.at).slice(KEEP).map(({ url }) => url.slice(0, -'job'.length));
      for (const { url } of await store.keys()) if (old.some(folder => url.startsWith(folder))) await store.delete(url);
    } catch { /* The scan still works; it just won't survive a reload. */ }
  }

  async function findJob(jobId) {
    if (jobs.has(jobId)) return jobs.get(jobId);
    try {
      const store = await caches.open(STORE);
      const saved = await store.match(address(jobId, 'job'));
      if (!saved) return null;
      const job = { ...await saved.json(), abort: new AbortController(), urls: new Map() };
      job.original = await (await store.match(address(jobId, 'original'))).blob();
      for (const page of job.pages) page.image = await (await store.match(address(jobId, `page-${page.page}`))).blob();
      jobs.set(jobId, job);
      return job;
    } catch { return null; }
  }

  function blobUrl(job, name, blob) {
    if (!blob) return '';
    if (!job.urls.has(name)) job.urls.set(name, URL.createObjectURL(blob));
    return job.urls.get(name);
  }

  // Only the latest scans stay in memory; each holds a picture of every page.
  function forgetOld() {
    const done = [...jobs.values()].filter(job => !['queued', 'processing'].includes(job.status));
    for (const job of done.slice(0, -KEEP)) {
      for (const url of job.urls.values()) URL.revokeObjectURL(url);
      jobs.delete(job.jobId);
    }
  }

  // ---------- the calls the screen makes
  const shared = window.SCAN_CLIENT;

  async function getJob(jobId) {
    const job = await findJob(jobId);
    return job ? answer(job) : refuse('Scan job not found.', 'JOB_NOT_FOUND');
  }

  window.SCAN_LOCAL_CLIENT = Object.assign({}, shared, {
    isMemberSignInRequired: () => false,
    checkHealth: async () => ({ ok: true, engine: 'homr', engineAvailable: true, ocrAvailable: true, authMode: 'optional' }),

    async createJob(file, opts = {}) {
      const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
      if (!isPdf && !/\.(png|jpe?g|webp)$/i.test(file.name || '') && !/^image\/(png|jpeg|webp)$/.test(file.type)) {
        return refuse('Choose a PDF, PNG, JPEG or WebP file.', 'UNSUPPORTED_TYPE');
      }
      forgetOld();
      const job = {
        jobId: 'local-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
        status: 'queued', stage: 'queued', stageDetail: 'Waiting for the last scan to finish…', progress: 0,
        original: file, filename: file.name || '', mimeType: isPdf ? 'application/pdf' : file.type,
        uploadHash: await shared.hashBytes(file), title: opts.title || '', instrument: opts.instrument || 'auto',
        scanMode: opts.scanMode || 'full', hints: sfNormalizeScanHints(opts.hints), selectedPages: opts.pages || [],
        pages: [], partialPages: [], skippedPages: [], abort: new AbortController(), urls: new Map()
      };
      jobs.set(job.jobId, job);
      queue = queue.then(() => run(job));
      return answer(job);
    },

    getJob,
    // An older computer can need minutes for each page.
    pollJob: (jobId, opts = {}) => shared.pollJob(jobId, { ...opts, getJob, timeoutMs: 3 * 60 * 60 * 1000 }),

    async cancelJob(jobId) {
      const job = jobs.get(jobId);
      if (job && ['queued', 'processing'].includes(job.status)) {
        job.status = 'cancelled';
        job.abort.abort();
      }
      return { ok: true };
    },

    async confirmJob(jobId, { correctedXml, title, instrument }) {
      const job = await findJob(jobId);
      if (!job) return refuse('Scan job not found.', 'JOB_NOT_FOUND');
      Object.assign(job, { correctedMusicxml: correctedXml, title, instrument });
      keep(job);
      return answer(job);
    },

    async relines(jobId, changes) {
      const job = await findJob(jobId);
      if (!job) return refuse('The saved pages for this scan are gone. Please scan the music again.', 'PAGES_GONE');
      try {
        const { joinPages } = await loadReader();
        const hints = sfNormalizeScanHints({ ...job.hints, ...changes });
        useJoined(job, joinPages(job.pages, hints));
        job.hints = hints;
        keep(job);
        return answer(job);
      } catch { return refuse('We couldn’t re-sort the lines. Your scan has not changed.', 'RELINE_FAILED'); }
    },

    async matchLyrics(jobId, musicxml, sourceBars, signal, sourceParts) {
      const job = await findJob(jobId);
      if (!job) return refuse('Start a fresh scan to match lyrics.', 'LYRICS_OCR_UNAVAILABLE');
      try {
        const { placeWords } = await loadReader();
        return { ok: true, ...placeWords(musicxml, job.pages, job.joined, { sourceBars, sourceParts }) };
      } catch (error) { return refuse(error.message, 'LYRIC_MATCH_FAILED'); }
    },

    verifyMeasures: async () => refuse('Could not verify measures with AI.', 'AI_VERIFY_FAILED'),

    originalUrl(jobId) {
      const job = jobs.get(jobId);
      return job ? blobUrl(job, 'original', job.original) : '';
    },
    async fetchOriginal(jobId) {
      const job = await findJob(jobId);
      return job ? new Response(job.original) : new Response(null, { status: 404 });
    },
    partialPageImageUrl(jobId, number) {
      const job = jobs.get(jobId);
      return job ? blobUrl(job, `page-${number}`, job.pages.find(p => p.page === Number(number))?.image) : '';
    },
    async fetchPartialPageXml(jobId, number) {
      const page = (await findJob(jobId))?.pages.find(p => p.page === Number(number));
      return page ? { ok: true, xml: page.xml } : { ok: false, status: 404 };
    }
  });
})();
