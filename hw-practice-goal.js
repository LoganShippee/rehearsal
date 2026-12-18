// Practice time goal (student page): minutes practiced toward the teacher's goal, the teacher's
// practice track (a recording or a score) and Record so students can hear themselves. Nothing is
// graded or turned in; the page only saves minutes. Time counts only while this page is showing and
// the student did something in the last 2 minutes (Play, Record, a click or a key), so a tab left
// open doesn't count. The server also caps each save to the real time since the last one.
// Also plays recording practice tracks from the free "Practice tracks" list.
(function () {
  'use strict';
  const IDLE_MS = 2 * 60 * 1000;     // no Play, Record, click or key for this long: paused
  const SAVE_EVERY_MS = 30 * 1000;
  const MAX_CHUNK_SEC = 180;         // the most the server takes in one save
  const trackUrls = new Map();       // trackId -> blob URL, so reopening a track doesn't download it again
  let G = null;                      // the open goal; null when none

  const goalOf = a => {
    const pg = a?.config?.practiceGoal || a?.practiceGoal;
    return pg && Number(pg.goalMinutes) > 0 ? pg : null;
  };
  const mins = sec => Math.floor(Math.max(0, sec) / 60);

  // For the assignment list: minutes so far, or null when this isn't a practice goal.
  function listInfo(a) {
    const pg = goalOf(a);
    if (!pg) return null;
    const s = a.latestSubmission || a.bestSubmission;
    const goalSec = Math.round(Number(pg.goalMinutes) * 60);
    const practicedSec = Number(s?.practicedSec || 0);
    return { practicedSec, goalSec, met: practicedSec >= goalSec, label: `${mins(practicedSec)} of ${Math.round(goalSec / 60)} min` };
  }

  async function trackUrl(trackId) {
    if (trackUrls.has(trackId)) return trackUrls.get(trackId);
    const dl = await HW_API.downloadPracticeTrackBlob(trackId);
    if (!dl?.ok || !dl.blob) return null;
    const url = URL.createObjectURL(dl.blob);
    trackUrls.set(trackId, url);
    return url;
  }

  async function findTrack(trackId) {
    let t = (HW_STATE.practiceTracks || []).find(x => x.id === trackId);
    if (!t) {
      try {
        const pr = await HW_API.listPracticeTracks?.();
        if (pr?.ok && Array.isArray(pr.tracks)) { HW_STATE.practiceTracks = pr.tracks; t = pr.tracks.find(x => x.id === trackId); }
      } catch { }
    }
    return t || null;
  }

  function playerHTML(title, url) {
    return `<div class="hw-goal-track">
      <b>${esc(title || 'Practice track')}</b>
      ${url
        ? `<audio class="hw-goal-audio" controls preload="metadata" src="${esc(url)}"></audio>`
        : `<div class="muted small">Couldn’t load this recording. Check your connection and open the assignment again.</div>`}
    </div>`;
  }

  // Shared runner setup: an assignment or free-practice page with no takes and the "Not graded" pill.
  function enterRunner(title) {
    const takesCard = $('#hw-takes-card'); if (takesCard) takesCard.hidden = true;
    hwSetView('runner');
    hwRenderRunnerHeaderBar();
    const titleEl = $('#hw-back-title'); if (titleEl) titleEl.textContent = title;
    hwMarkPracticePill();
    hwSyncRunnerViewClass();
  }

  // ---------- Free practice: a recording from "Practice tracks"
  async function openFreeAudioTrack(t) {
    hwCleanupMediaAndMic();
    const url = await trackUrl(t.id);
    if (!url) { toast('Could not open this track. Check your connection and try again.'); return; }
    HW_STATE.freePractice = true;
    HW_STATE.activeAssignment = null;
    HW_STATE.curriculumUnit = null;
    HW_STATE.curriculumAdapted = null;
    HW_STATE.practiceTrackId = t.id;
    HW_STATE.latestTakeId = null;
    HW_STATE.tab = 'audio';
    enterRunner(t.title || 'Practice track');
    const body = $('#hw-runner-body');
    if (body) body.innerHTML = `<div class="hw-card"><div class="hw-audio-body">${playerHTML(t.title, url)}</div></div>`;
    hwActivityStart('practice_track', t.title || '');
  }

  // ---------- Practice time goal
  async function mount(a) {
    stop();
    const pg = goalOf(a);
    HW_STATE.freePractice = false;
    HW_STATE.activeAssignment = a;
    HW_STATE.activeSubmissions = [];
    HW_STATE.activeAttemptStart = null;
    HW_STATE.curriculumUnit = null;
    HW_STATE.curriculumAdapted = null;
    HW_STATE.practiceTrackId = null;
    HW_STATE.latestTakeId = null;
    HW_STATE.scoreLoadError = '';
    HW_STATE.tab = 'audio';
    enterRunner(a.title);

    const goalSec = Math.round(Number(pg.goalMinutes) * 60);
    const startSec = Number((a.latestSubmission || a.bestSubmission)?.practicedSec || 0);
    const g = G = {
      a, goalSec, savedSec: startSec, pendingSec: 0,
      preview: !!HW_STATE.previewMode,
      lastActiveAt: Date.now(), lastTick: performance.now(), lastSaveAt: Date.now(),
      saving: false, rec: null, recUrl: '', hasTrack: !!pg.trackId, timer: 0,
    };

    // The progress card sits above the runner body, so the score player can redraw the body freely.
    const body = $('#hw-runner-body');
    const strip = document.createElement('section');
    strip.className = 'hw-card hw-goal';
    strip.id = 'hw-goal-strip';
    body.before(strip);
    paintStrip();
    body.innerHTML = '';

    if (pg.trackId) {
      const t = await findTrack(pg.trackId);
      if (G !== g) return;
      const kind = t?.kind || pg.trackKind || 'score';
      if (kind === 'audio') {
        const url = await trackUrl(pg.trackId);
        if (G !== g) return;
        body.innerHTML = `<div class="hw-card"><div class="hw-audio-body">${playerHTML(t?.title, url)}</div></div>`;
      } else {
        await mountScoreTrack(pg.trackId, t, g);
        if (G !== g) return;   // they left while the score was loading
      }
    }

    document.addEventListener('pointerdown', markActive, true);
    document.addEventListener('keydown', markActive, true);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onLeave);
    g.timer = setInterval(tick, 1000);
    hwActivityStart('assignment', a.title || '');
  }

  // A score track opens in the normal score player, without Submit (practiceTrackId hides it).
  async function mountScoreTrack(trackId, t, g) {
    if (!(await hwNeedNotation()) || G !== g) return;
    const key = 'track:' + trackId;
    let fid = HW_STATE.scoreFileIds.get(key);
    if (!fid) {
      const dl = await HW_API.downloadPracticeTrackBlob(trackId);
      if (G !== g) return;
      if (!dl?.ok || !dl.blob) {
        $('#hw-runner-body').innerHTML = `<div class="hw-card"><div class="hw-audio-body muted small">Couldn’t load the practice track. Check your connection and open the assignment again.</div></div>`;
        return;
      }
      fid = hwRegisterFile(dl.blob, dl.filename || t?.scoreFilename || 'Practice track.musicxml');
      HW_STATE.scoreFileIds.set(key, fid);
    }
    HW_STATE.practiceTrackId = trackId;
    HW_STATE.tab = 'score';
    HW_STATE.spFileId = fid;
    HW_STATE.spGradeMode = 'mic';
    HW_STATE.spState = { fileId: fid, name: t?.title || 'Practice track', gradeMode: 'mic', gradePlayhead: 'measure', layout: 'v', focus: null };
    hwMountScoreRunner();
  }

  function busy() {
    if (G?.rec) return true;
    if ([...document.querySelectorAll('.hw-goal-audio, #hw-goal-take')].some(el => !el.paused)) return true;
    return typeof SP_PLAY !== 'undefined' && !!SP_PLAY.ctl;
  }
  function markActive() { if (G) G.lastActiveAt = Date.now(); }
  function onVisibility() { if (document.visibilityState === 'hidden') save(); }
  function onLeave() { save(); }

  function tick() {
    if (!G) return;
    const now = performance.now();
    const dt = Math.min(5, (now - G.lastTick) / 1000);   // a throttled timer never adds a big jump
    G.lastTick = now;
    if (busy()) G.lastActiveAt = Date.now();
    const counting = document.visibilityState === 'visible' && Date.now() - G.lastActiveAt < IDLE_MS;
    if (counting) G.pendingSec += dt;
    if (G.pendingSec >= 1 && Date.now() - G.lastSaveAt >= SAVE_EVERY_MS) save();
    paintProgress(counting);
  }

  async function save(g = G) {
    if (!g || g.preview || g.blocked) return;
    if (g.saving) { g.saveAgain = true; return; }   // leaving mid-save: send the rest right after
    const send = Math.min(MAX_CHUNK_SEC, Math.floor(g.pendingSec));
    if (send < 1) return;
    g.saving = true;
    g.lastSaveAt = Date.now();
    try {
      const r = await HW_API.logPracticeGoalProgress(g.a.id, send);
      if (r?.ok) {
        g.pendingSec = Math.max(0, g.pendingSec - send);
        if (Number.isFinite(Number(r.practicedSec))) g.savedSec = Number(r.practicedSec);
      } else if (r?.status === 409 || r?.status === 404 || r?.status === 403) {
        g.blocked = true;   // the server won't take minutes for this one: stop retrying every 30 s
      }
      // Not saved (offline, server busy): the time stays pending and goes with the next save.
    } catch { } finally {
      g.saving = false;
      if (g.saveAgain) { g.saveAgain = false; save(g); }
    }
  }

  function paintStrip() {
    const strip = $('#hw-goal-strip');
    if (!strip || !G) return;
    const recSupported = typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
    strip.innerHTML = `
      <div class="hw-goal-body">
        ${G.a.instructions ? `<div class="hw-audio-prompt">${esc(G.a.instructions)}</div>` : ''}
        <div class="hw-goal-head">
          <b id="hw-goal-min"></b>
          <span class="muted small" id="hw-goal-status"></span>
        </div>
        <div class="hw-goal-bar" role="progressbar" aria-label="Practice minutes" aria-valuemin="0" aria-valuemax="100"><div class="hw-goal-fill" id="hw-goal-fill"></div></div>
        ${recSupported ? `<div class="hw-goal-rec">
          <button type="button" class="hw-btn" id="hw-goal-rec-btn"></button>
          <span class="muted small" id="hw-goal-rec-note"></span>
          <audio id="hw-goal-take" controls hidden></audio>
        </div>` : ''}
      </div>`;
    const btn = $('#hw-goal-rec-btn');
    if (btn) btn.onclick = toggleRecord;
    paintRec();
    paintProgress(true);
  }

  function paintProgress(counting) {
    if (!G) return;
    const total = G.savedSec + G.pendingSec;
    const pct = Math.min(100, Math.round((total / G.goalSec) * 100));
    const met = total >= G.goalSec;
    const minEl = $('#hw-goal-min'), stEl = $('#hw-goal-status'), fill = $('#hw-goal-fill');
    const goalMin = Math.round(G.goalSec / 60);
    if (minEl) minEl.textContent = `${mins(total)} of ${goalMin} minute${goalMin === 1 ? '' : 's'}`;
    if (fill) { fill.style.width = pct + '%'; fill.classList.toggle('met', met); fill.parentElement.setAttribute('aria-valuenow', String(pct)); }
    if (!stEl) return;
    let msg;
    if (!counting) msg = G.hasTrack ? 'Paused — press Play or Record to keep counting' : 'Paused — press Record to keep counting';
    else if (G.preview) msg = 'Preview: minutes are not saved';
    else if (G.blocked) msg = 'Minutes can’t be saved on this assignment. Ask your teacher.';
    else if (met) msg = 'Goal met. Extra practice still counts.';
    else msg = 'Counting your practice time';
    if (stEl.textContent !== msg) stEl.textContent = msg;
    stEl.classList.toggle('hw-goal-paused', !counting);
  }

  // Record is just for listening back: the take stays on this page and is never turned in.
  function paintRec() {
    const btn = $('#hw-goal-rec-btn'), note = $('#hw-goal-rec-note'), take = $('#hw-goal-take');
    if (!btn || !G) return;
    btn.textContent = G.rec ? 'Stop' : 'Record';
    btn.classList.toggle('danger', !!G.rec);
    if (note) note.textContent = G.rec ? 'Recording…' : (G.recUrl ? 'Listen back. This recording isn’t turned in.' : 'Record yourself to listen back. Nothing is turned in.');
    if (take) {
      take.hidden = !G.recUrl || !!G.rec;
      if (G.recUrl && take.getAttribute('src') !== G.recUrl) take.src = G.recUrl;
    }
  }

  async function toggleRecord() {
    const g = G;
    if (!g) return;
    if (g.rec) { try { g.rec.mr.stop(); } catch { } return; }
    if (g.recStarting) return;   // a quick second click while the mic is still opening
    g.recStarting = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true }).finally(() => { g.recStarting = false; });
      if (G !== g) { stream.getTracks().forEach(t => t.stop()); return; }
      const mime = typeof hwPickAudioMime === 'function' ? hwPickAudioMime() : '';
      const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks = [];
      mr.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
      mr.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
        if (g.recUrl) URL.revokeObjectURL(g.recUrl);
        g.recUrl = chunks.length ? URL.createObjectURL(new Blob(chunks, { type: mr.mimeType || 'audio/webm' })) : '';
        g.rec = null;
        if (G === g) paintRec();
      };
      mr.start();
      g.rec = { mr, stream };
      g.lastActiveAt = Date.now();
      paintRec();
    } catch {
      toast('Could not use the microphone.');
    }
  }

  // Leaving the goal (back, another assignment, closing): save what's left and let go of everything.
  function stop() {
    const g = G;
    if (!g) return;
    save(g);
    G = null;
    if (!HW_STATE.freePractice) HW_STATE.practiceTrackId = null;   // or the next assignment's score player would hide Submit
    clearInterval(g.timer);
    document.removeEventListener('pointerdown', markActive, true);
    document.removeEventListener('keydown', markActive, true);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pagehide', onLeave);
    if (g.rec) { try { g.rec.mr.onstop = null; g.rec.mr.stop(); } catch { } g.rec.stream.getTracks().forEach(t => t.stop()); }
    if (g.recUrl) URL.revokeObjectURL(g.recUrl);
    $('#hw-goal-strip')?.remove();
  }

  window.HW_PGOAL = { isGoal: a => !!goalOf(a), listInfo, mount, stop, openFreeAudioTrack };
})();
