'use strict';
/* Rehearsal Online Homework — Student Practice & Assessment Runners.
   Sight Reading runner, Score Practice runner, and Audio-Only recorder runner.
   Loaded right before web/hw-student.js by hw.html and embed-hw-student.html. */

// ---------- Sight Reading Runner (Student View + Full Teacher Setup View)
function hwStopStudyTimer() {
  if (HW_STATE.srStudyTimer) { clearInterval(HW_STATE.srStudyTimer); HW_STATE.srStudyTimer = null; }
  HW_STATE.srStudying = false;
  hwSyncSpaceSuppression();
}

function hwRhythmInput(cfg) {
  const sr = cfg.srState || cfg;
  return cfg.rhythmInput || sr.rhythmInput || (sr.rhythm?.pattern ? 'mic' : 'tap');
}

function hwSightEffectiveKind(st) {
  if (st.mode === 'build') return st.build?.kind === 'rhythm' ? 'rhythm' : 'solfege';
  if (st.mode === 'solfege' && st.solRhythm) return 'rhythm';
  return st.mode === 'rhythm' ? 'rhythm' : 'solfege';
}

function hwSightViewState(st) {
  const o = st[st.mode] || {};
  const showCounts = o.showCounts != null ? !!o.showCounts : !!st.showCounts;
  if (st.mode === 'build' && typeof srBuildView === 'function') {
    const bv = srBuildView(st);
    bv.showCounts = showCounts;
    bv.show = !!st.show;
    return bv;
  }
  if (st.mode === 'solfege' && st.solRhythm && st.ex?.solfege) {
    return {
      mode: 'rhythm', show: !!st.show, showCounts, playhead: st.playhead ?? 'beat', startM: st.startM || 0,
      rhythm: st.solfege, ex: { rhythm: { rhythm: (st.ex.solfege.parts?.[0] || st.ex.solfege).rhythm } },
    };
  }
  return { ...st, showCounts, playhead: st.playhead ?? 'beat' };
}

function hwStartSightGradingDirect(host, st, actionBtn, inputMode) {
  if (inputMode === 'mic' && hwNeedMicSyncGate()) {
    hwOpenSyncModal(true, () => hwStartSightGradingDirect(host, st, actionBtn, inputMode));
    return;
  }
  if (typeof grStart !== 'function') return toast('Grading engine not loaded.');
  const tl = host?.__timeline;
  if (!tl || !tl.length) return toast('Notation is still loading — try again.');
  grStart(host, hwSightViewState(st), tl, actionBtn, inputMode);
}

function hwCurriculumReminderHTML(curUnit, adapted, st) {
  if (!curUnit || !adapted) return '';
  const bits = [];
  if (adapted.kind === 'band' && typeof CURRICULUM?.renderFingeringChartHTML === 'function') {
    const chartHTML = CURRICULUM.renderFingeringChartHTML(adapted, st?.ex?.solfege?.pitches, esc, { labels: false });
    if (chartHTML) {
      bits.push(`<div>
        <div class="cur-rem-top">
          <div class="cur-rem-lbl">${esc(adapted.partLabel)} &middot; ${esc(CURRICULUM.prettyKey(adapted.writtenKey, adapted.scale || 'major'))} <span style="font-weight:500;color:var(--muted,#5a6578)">&mdash; click any note to hear it</span></div>
          <div class="cur-rem-tools">
            <label><input type="checkbox" id="hw-cur-fing-labels"> Show key labels</label>
            <button type="button" class="cur-rem-link" id="hw-cur-open-scales">Open full fingering chart &rarr;</button>
          </div>
        </div>
        <div id="hw-cur-fing-wrap">${chartHTML}</div>
      </div>`);
    }
  } else if (adapted.kind === 'perc') {
    const levels = typeof PERC_LESSONS?.tempoLevels === 'function' ? PERC_LESSONS.tempoLevels(adapted.percId) : [];
    const lines = [];
    if (adapted.sticking) lines.push(`<strong>Sticking:</strong> <span class="cur-rud-stick">${esc(adapted.sticking)}</span> (R = right, L = left, lowercase = grace note)`);
    if (levels.length) lines.push(`<strong>Tempo goals:</strong> ${levels.map(l => `${esc(l.label)} ${Number(l.bpm)} BPM`).join(' · ')}`);
    lines.push('<strong>Mic tip:</strong> Place your practice pad or snare 1–2 feet from your device mic so strokes register cleanly.');
    bits.push(`<div class="cur-rem-list">${lines.map(l => `<div>${l}</div>`).join('')}</div>`);
  } else if (adapted.kind === 'choir') {
    bits.push(`<div class="cur-rem-list"><div><strong>Voice placement:</strong> ${esc(adapted.badge)}</div></div>`);
  }
  const lesson = adapted.lessonKey && typeof WS !== 'undefined' ? WS.LESSONS?.[adapted.lessonKey] : null;
  if (lesson?.text) {
    const firstPara = String(lesson.text).split(/\n\s*\n/)[0].trim();
    if (firstPara) {
      bits.push(`<div class="cur-rem-lesson"><strong>${esc(lesson.title)}:</strong> ${esc(firstPara)}</div>`);
    }
  }
  if (!bits.length) return '';
  const sumLabel = adapted.kind === 'band' ? 'Fingering chart &amp; reminder' : 'How to play &amp; quick reminder';
  const openAttr = adapted.kind === 'band' && curUnit.skill === 'scale' ? 'open' : '';
  return `<details class="cur-reminder" ${openAttr}><summary>${sumLabel}</summary><div class="cur-reminder-body">${bits.join('')}</div></details>`;
}

// Student view: the title is already in the bar above, so the card opens with the teacher's own instructions
// (one short line) instead of repeating the title and listing settings.
function hwStudentInstr(asgn) {
  const txt = String(asgn?.instructions || '').trim();
  return txt ? `<p class="hw-instr">${esc(txt)}</p>` : '<div></div>';
}

function hwSightRunnerHTML({ st, isPitch, useMic, trueMode, tempoNow, pitchInfo, metaDesc, strictDesc, lockedByLimit, excerptLocked, exhaustedMsg, stuInstrObj }) {
  const curBarHTML = HW_STATE.curriculumUnit && HW_STATE.curriculumAdapted && !HW_STATE.teacherOpen && !excerptLocked ? (() => {
    const isChoir = HW_STATE.curriculumUnit.kind === 'choir';
    const list = typeof CURRICULUM !== 'undefined' ? (isChoir ? CURRICULUM.choirParts : CURRICULUM.bandParts) : [];
    return `
      <div class="cur-student-bar">
        <span>Adapted for <strong>${esc(HW_STATE.curriculumAdapted.badge)}</strong></span>
        ${list.length ? `<label>My ${isChoir ? 'voice part' : 'instrument'}
          <select id="hw-cur-part">
            ${list.map(it => `<option value="${esc(it.id)}" ${HW_STATE.curriculumPart === it.id ? 'selected' : ''}>${esc(it.label)}</option>`).join('')}
          </select>
        </label>` : ''}
      </div>`;
  })() : '';

  return `
    <div class="hw-card">
      <div class="hw-card-head">
        ${HW_STATE.teacherOpen ? `<div>
          <h2>Configure Sight-Reading Assignment (All Rehearsal Options)</h2>
          <div class="hw-submeta">${esc(metaDesc)}${strictDesc ? ` · ${esc(strictDesc)}` : ''}</div>
        </div>` : hwStudentInstr(stuInstrObj)}
        ${!HW_STATE.teacherOpen ? `<div class="hw-controls">
          <span class="hw-zoom-pill" title="Adjust sheet music size">
            <button type="button" id="hw-sr-zout">−</button>
            <button type="button" id="hw-sr-zreset">${Math.round((st.zoom || 1) * 100)}%</button>
            <button type="button" id="hw-sr-zin">+</button>
          </span>
        </div>` : ''}
      </div>

      ${!HW_STATE.teacherOpen ? (trueMode ? `
        <div class="hw-study-bar" id="hw-study-bar" hidden>
          <div class="hw-study-left">
            <span class="hw-study-timer" id="hw-study-timer">${esc(hwFmtTime(HW_STATE.srStudySec))}</span>
            <span id="hw-study-msg"><strong>Study quietly.</strong> ${useMic ? 'Recording starts at 0:00 and turns in by itself.' : 'At 0:00, tap the rhythm with Space. It turns in by itself.'}</span>
          </div>
          <div class="hw-study-pitches" id="hw-study-pitches">
            ${isPitch ? `
              <button type="button" class="hw-btn pitch" id="hw-pitch-start" title="${esc(pitchInfo.startSyl)} · ${esc(pitchInfo.startName)}">Starting pitch</button>
              <button type="button" class="hw-btn pitch" id="hw-pitch-chord">Chord</button>
              <button type="button" class="hw-btn pitch" id="hw-pitch-scale">Scale</button>
            ` : `
              <button type="button" class="hw-btn pitch" id="hw-tempo-pulse" title="${Number(tempoNow)} beats per minute">Metronome</button>
            `}
            <button type="button" class="hw-btn danger" id="hw-study-now">${useMic ? 'Start recording now' : 'Start tapping now'}</button>
          </div>
        </div>
      ` : `
        <div class="hw-student-bar">
          <div class="hw-student-actions">
            <button type="button" class="hw-btn" id="hw-sr-hear">Play example</button>
            ${isPitch ? `
              <button type="button" class="hw-btn pitch" id="hw-pitch-start" title="${esc(pitchInfo.startSyl)} · ${esc(pitchInfo.startName)}">Starting pitch</button>
              <button type="button" class="hw-btn pitch" id="hw-pitch-chord">Chord</button>
              <button type="button" class="hw-btn pitch" id="hw-pitch-scale">Scale</button>
            ` : `
              <button type="button" class="hw-btn pitch" id="hw-tempo-pulse" title="${Number(tempoNow)} beats per minute">Metronome</button>
            `}
          </div>
          <div class="hw-student-actions">
            ${lockedByLimit
              ? `<span class="hw-pill score">${esc(exhaustedMsg)}</span>`
              : `<button type="button" class="hw-btn primary hw-btn-go" id="hw-sr-record">${useMic ? 'Record' : 'Start tapping'}</button>`}
          </div>
        </div>
      `) : ''}

      <div id="hw-latest-banner"></div>
      ${curBarHTML}

      <div class="hw-stage" id="hw-sr-stage">
        <div class="sr-host" id="hw-sr-host"></div>
        ${trueMode && !lockedByLimit ? `
          <div class="hw-study-cover" id="hw-study-cover">
            <h3>Sight-read</h3>
            <p>
              Study for <strong>${Number(HW_STATE.srStudySec)} seconds</strong>. ${useMic ? 'Recording starts automatically.' : 'Then tap the rhythm on screen or press Space.'}
              ${HW_STATE.previewMode ? '' : 'Rehearsal sends your take to your teacher when you finish.'}
              ${HW_STATE.previewMode ? '<br><span class="small muted">Preview only — not saved to Gradebook.</span>' : ''}
            </p>
            <button type="button" class="hw-btn primary" id="hw-study-begin" style="padding:11px 20px;font-size:15px">
              Show music and start study time
            </button>
          </div>
        ` : (trueMode && lockedByLimit ? `
          <div class="hw-submit-banner" style="position:relative;z-index:26">
            <span><strong>Completed:</strong> ${esc(exhaustedMsg)}</span>
          </div>
        ` : '')}
      </div>

      ${HW_STATE.curriculumUnit && HW_STATE.curriculumAdapted && !HW_STATE.teacherOpen && !excerptLocked
        ? hwCurriculumReminderHTML(HW_STATE.curriculumUnit, HW_STATE.curriculumAdapted, st) : ''}
    </div>`;
}

function hwMountSightRunner() {
  hwStopStudyTimer();
  hwSyncRunnerViewClass();
  const body = $('#hw-runner-body');
  if (!HW_STATE.srState) {
    HW_STATE.srState = srDefaults();
    HW_STATE.srState.mode = 'solfege';
  }
  const st = HW_STATE.srState;
  st.settingsOpen = HW_STATE.teacherOpen;

  const effKind = hwSightEffectiveKind(st);
  const isPitch = effKind === 'solfege';
  const useMic = isPitch || HW_STATE.srRhythmInput === 'mic';
  const autoInput = useMic ? 'mic' : 'tap';
  const trueMode = HW_STATE.srTrueMode && !HW_STATE.teacherOpen;
  const o = st.mode === 'build' ? (st.build || st.solfege) : (st[st.mode] || st.solfege);
  const tempoNow = o.tempo || 80;
  const strictSpec = typeof grStrictnessSpec === 'function' ? grStrictnessSpec(null, tempoNow) : null;
  const pitchInfo = isPitch ? hwSightPitchInfo(st) : null;
  const metaDesc = isPitch
    ? `${(o.key || 'C').replace('b', '♭')} ${o.scale || 'major'} · ${o.clef === 'bass' ? 'Bass' : 'Treble'} clef · ${o.ts || '4/4'} · ${tempoNow} BPM · Microphone (Pitch + Rhythm)`
    : `Rhythm only · ${o.ts || '4/4'} · ${tempoNow} BPM · ${useMic ? 'Microphone (Percussion / Audio)' : 'Spacebar / Touch Tap'}`;
  const strictDesc = strictSpec
    ? `Rhythm: ${strictSpec.rhythmLabel} (±${strictSpec.rhythmMs} ms)${isPitch ? ` · Pitch: ${strictSpec.pitchLabel} (±${strictSpec.pitchCents}¢)` : ''}`
    : '';

  const asgn = HW_STATE.activeAssignment;
  const canSub = hwCanSubmitActive();
  const lockedByLimit = !canSub && !HW_STATE.teacherOpen && !HW_STATE.previewMode;
  const excerptLocked = HW_STATE.previewMode
    ? (trueMode && !HW_STATE.previewRevealed)
    : (!!asgn?.excerptLocked && !HW_STATE.activeAttemptStart && trueMode);
  const exhaustedMsg = HW_STATE.session?.class?.acceptingSubmissions === false
    ? 'This class isn\'t taking homework right now.'
    : 'You have used all your tries for this assignment.';

  const stuInstrObj = !HW_STATE.teacherOpen && HW_STATE.curriculumAdapted?.instructions
    ? { instructions: HW_STATE.curriculumAdapted.instructions }
    : asgn;

  body.innerHTML = hwSightRunnerHTML({
    st, isPitch, useMic, trueMode, tempoNow, pitchInfo, metaDesc, strictDesc,
    lockedByLimit, excerptLocked, exhaustedMsg, stuInstrObj,
  });

  const curPartSel = $('#hw-cur-part');
  if (curPartSel) {
    curPartSel.onchange = () => {
      const val = curPartSel.value;
      const storeKey = HW_STATE.curriculumUnit?.kind === 'choir' ? 'rehearsal-choir-part' : 'rehearsal-band-inst';
      try { localStorage.setItem(storeKey, val); } catch { }
      hwApplyCurriculumPart(val);
      hwMountSightRunner();
    };
  }

  const host = $('#hw-sr-host');
  HW_STATE.srHost = host;
  window.__spaceTarget = 'sr';
  hwSyncSpaceSuppression();

  // True Sight-Read security: when excerptLocked is true, keep the real notation empty behind the cover!
  if (!excerptLocked || HW_STATE.teacherOpen) {
    mountSight(host, st, () => {
      if (HW_STATE.teacherOpen) hwRenderTeacherOptions();
    });
  } else {
    host.innerHTML = `<div class="hw-empty" style="padding-top:160px">The music appears when study time starts.</div>`;
  }
  hwRenderLatestBanner();

  if (HW_STATE.teacherOpen) return;

  const updateZoomLabel = () => {
    const zEl = $('#hw-sr-zreset');
    if (zEl) zEl.textContent = `${Math.round((st.zoom || 1) * 100)}%`;
  };
  $('#hw-sr-zout').onclick = () => { host.__zoomBy?.(0.9); updateZoomLabel(); };
  $('#hw-sr-zin').onclick = () => { host.__zoomBy?.(1.1); updateZoomLabel(); };
  $('#hw-sr-zreset').onclick = () => { host.__zoomReset?.(); updateZoomLabel(); };

  if ($('#hw-pitch-start')) $('#hw-pitch-start').onclick = () => hwPlayStartingPitch(st);
  if ($('#hw-pitch-chord')) $('#hw-pitch-chord').onclick = () => hwPlayTonicChord(st);
  if ($('#hw-pitch-scale')) $('#hw-pitch-scale').onclick = () => hwPlayScale(st);
  if ($('#hw-tempo-pulse')) $('#hw-tempo-pulse').onclick = () => hwPlayTempoPulse(tempoNow);

  const fingWrap = $('#hw-cur-fing-wrap');
  const adapted = HW_STATE.curriculumAdapted;   // must be declared here: an undeclared name threw and left Record unwired
  if (fingWrap) {
    const bindFingClicks = () => {
      fingWrap.querySelectorAll('.cur-fing-card[data-cur-fing-midi]').forEach(btn => {
        btn.onclick = () => {
          const midi = Number(btn.dataset.curFingMidi);
          const instId = btn.dataset.curFingInst || '';
          fingWrap.querySelectorAll('.cur-fing-card.playing').forEach(b => b.classList.remove('playing'));
          btn.classList.add('playing');
          setTimeout(() => btn.classList.remove('playing'), 650);
          if (window.BAND_AUDIO?.playNote) window.BAND_AUDIO.playNote(midi, { dur: 0.72, inst: instId, gain: 0.8, mono: true });
          else if (typeof toolPlayNote === 'function') toolPlayNote(midi, 0.72, 0.75, 'piano');
        };
      });
    };
    bindFingClicks();
    const lblChk = $('#hw-cur-fing-labels');
    if (lblChk && adapted) {
      lblChk.onchange = () => {
        fingWrap.innerHTML = CURRICULUM.renderFingeringChartHTML(adapted, st?.ex?.solfege?.pitches, esc, { labels: !!lblChk.checked });
        bindFingClicks();
      };
    }
    const openScalesBtn = $('#hw-cur-open-scales');
    if (openScalesBtn && adapted) {
      openScalesBtn.onclick = () => hwOpenBandScales({ inst: adapted.partId, key: adapted.concertKey || 'Bb', mode: adapted.scale || 'major' });
    }
  }

  if ($('#hw-sr-hear')) $('#hw-sr-hear').onclick = () => host.querySelector('[data-sr="play"]')?.click();
  if ($('#hw-sr-record')) {
    const recBtn = $('#hw-sr-record');
    recBtn.onclick = () => hwStartSightGradingDirect(host, st, recBtn, autoInput);
  }

  const beginBtn = $('#hw-study-begin');
  if (beginBtn) {
    const beginLabel = beginBtn.textContent.trim();
    beginBtn.onclick = async () => {
      if (useMic && hwNeedMicSyncGate()) {
        hwOpenSyncModal(true, () => beginBtn.click());
        return;
      }
      beginBtn.disabled = true;
      beginBtn.textContent = useMic ? 'Checking your mic…' : 'Loading…';
      try {
        await ac().resume();
        if (useMic && typeof grMic === 'function') {
          const mic = await grMic();
          await grMicReady(mic, null);
        }
      } catch (err) {
        beginBtn.disabled = false;
        beginBtn.textContent = beginLabel;
        toast(`Microphone required for grading: ${err?.message || 'permission denied'}`);
        return;
      }

      let studyLeft = HW_STATE.srStudySec;
      if (HW_STATE.previewMode) {
        HW_STATE.previewRevealed = true;
      } else if (asgn && HW_STATE.session) {
        const startRes = await HW_API.startAttempt(asgn.id);
        if (!startRes.ok) {
          beginBtn.disabled = false;
          beginBtn.textContent = beginLabel;
          toast(startRes.error || 'Could not start assignment right now.');
          return;
        }
        HW_STATE.activeAttemptStart = startRes.attemptStart;
        if (asgn) asgn.excerptLocked = false;
        const unlockedSr = startRes.config?.srState || startRes.config;
        if (unlockedSr) {
          if (unlockedSr.ex && Object.keys(unlockedSr.ex).length) st.ex = hwFixSrEx(JSON.parse(JSON.stringify(unlockedSr.ex)));
          if (unlockedSr.build?.notes) st.build = JSON.parse(JSON.stringify(unlockedSr.build));
        }
        if (startRes.resumed && startRes.attemptStart?.startedAt) {
          const elapsedSec = Math.floor((Date.now() - startRes.attemptStart.startedAt) / 1000);
          studyLeft = Math.max(1, (startRes.attemptStart.studySeconds || HW_STATE.srStudySec) - elapsedSec);
        } else if (startRes.attemptStart?.studySeconds) {
          studyLeft = startRes.attemptStart.studySeconds;
        }
      }

      if (st.mode !== 'build' && !st.ex?.[st.mode]) {
        st.ex[st.mode] = st.mode === 'rhythm'
          ? { rhythm: srGenRhythm(o.ts, o.measures, o.cells, o.ties) }
          : srGenParts(o);
      }
      mountSight(host, st, () => { });

      if (isPitch) {
        const freshInfo = hwSightPitchInfo(st);
        const pBtn = $('#hw-pitch-start');
        if (pBtn) pBtn.title = `${freshInfo.startSyl} · ${freshInfo.startName}`;
        hwPlayTonicChord(st);
      }

      $('#hw-study-cover')?.remove();
      const barEl = $('#hw-study-bar'), timerEl = $('#hw-study-timer'), msgEl = $('#hw-study-msg'), nowBtn = $('#hw-study-now');
      if (barEl) barEl.hidden = false;

      HW_STATE.srStudyLeft = studyLeft;
      HW_STATE.srStudying = true;
      hwSyncSpaceSuppression();
      if (timerEl) timerEl.textContent = hwFmtTime(HW_STATE.srStudyLeft);

      const triggerAutoGrade = () => {
        if (!HW_STATE.srStudying) return;
        hwStopStudyTimer();
        hwSyncSpaceSuppression();
        if (barEl) barEl.classList.add('live');
        if (timerEl) timerEl.textContent = 'LIVE';
        if (msgEl) {
          msgEl.innerHTML = useMic
            ? `<strong>Recording.</strong> ${esc(isPitch && !o.band ? 'Sing' : 'Play')} after the count-in.`
            : '<strong>Tap now.</strong> Press <strong>Space</strong> (or tap the screen) after the count-in.';
        }
        const pWrap = $('#hw-study-pitches');
        if (pWrap) {
          pWrap.innerHTML = `<button type="button" class="hw-btn danger" id="hw-study-stop">Finish and turn in</button>`;
          $('#hw-study-stop').onclick = () => { if (typeof grStop === 'function') grStop(true); };
        }
        hwStartSightGradingDirect(host, st, $('#hw-study-stop'), autoInput);
      };

      if (nowBtn) nowBtn.onclick = triggerAutoGrade;
      HW_STATE.srStudyTimer = setInterval(() => {
        HW_STATE.srStudyLeft -= 1;
        if (timerEl) timerEl.textContent = hwFmtTime(HW_STATE.srStudyLeft);
        if (HW_STATE.srStudyLeft <= 0) triggerAutoGrade();
      }, 1000);
    };
  }
}

// ---------- Score Practice Runner (Student View + Full Teacher Setup View)
function hwScoreRunnerHTML({ modeLabel, strictDesc, canSub, isPracticeTrack, studentInstr, showGuideHp }) {
  return `
    <div class="hw-card">
      ${HW_STATE.teacherOpen ? `<div class="hw-card-head">
        <div>
          <h2>Configure Score Practice Assignment (All Rehearsal Options)</h2>
          <div class="hw-submeta">${esc(modeLabel)}${esc(strictDesc)}</div>
        </div>
      </div>` : (HW_STATE.activeAssignment?.instructions?.trim() ? `<div class="hw-card-head">${studentInstr}</div>` : '')}

      ${!HW_STATE.teacherOpen ? `<div class="hw-student-bar">
        <div class="hw-student-actions">
          <label class="hw-part-lbl">My part
            <select id="hw-sp-part" class="hw-part-select"></select>
          </label>
          <button type="button" class="hw-btn pitch" id="hw-sp-pitch">Starting pitch</button>
          <button type="button" class="hw-btn ${isPracticeTrack ? 'primary' : ''}" id="hw-sp-play">Play</button>
        </div>
        <div class="hw-student-actions">
          <button type="button" class="hw-btn" id="hw-sp-more" aria-expanded="false">More tools</button>
          ${isPracticeTrack ? '' : (canSub
            ? `<button type="button" class="hw-btn primary hw-btn-go" id="hw-sp-grade">${HW_STATE.spGradeMode === 'tap' ? 'Start tapping' : 'Record'}</button>`
            : `<span class="hw-pill score">All tries used</span>`)}
        </div>
      </div>
      ${showGuideHp ? `<div class="hw-sp-more-bar">
        <label class="hw-guide-hp"><input type="checkbox" id="hw-sp-hp"> <span>Headphones on (piano guide)</span></label>
      </div>` : ''}` : ''}

      <div id="hw-latest-banner"></div>

      <div class="hw-stage hw-stage-score">
        <div class="score-host" id="hw-sp-host"></div>
      </div>
    </div>`;
}

function hwMountScoreRunner() {
  hwStopStudyTimer();
  hwSyncRunnerViewClass();
  const body = $('#hw-runner-body');
  if (HW_STATE.scoreLoadError && !HW_STATE.teacherOpen && HW_STATE.activeAssignment) {
    body.innerHTML = `
      <div class="hw-card">
        <div class="hw-card-head">
          <div>
            <h2>${esc(HW_STATE.activeAssignment.title || 'Score Practice')}</h2>
            <div class="hw-submeta">Score Download Issue</div>
          </div>
        </div>
        <div id="hw-latest-banner"></div>
        <div class="hw-audio-body">
          <div class="hw-auth-err" role="alert">${esc(HW_STATE.scoreLoadError)}</div>
          <div class="row">
            <button type="button" class="hw-btn primary" id="hw-sp-retry-dl">Retry Download</button>
          </div>
        </div>
      </div>`;
    const rbtn = $('#hw-sp-retry-dl');
    if (rbtn) {
      rbtn.onclick = () => HW_STATE.previewMode
        ? hwOpenPreview(HW_STATE.previewToken)
        : hwOpenAssignment(HW_STATE.activeAssignment.id);
    }
    hwRenderLatestBanner();
    return;
  }
  if (!HW_STATE.spFileId && (HW_API.isDemoMode() || HW_STATE.teacherOpen)) {
    const sampleBlob = new Blob([HW_SAMPLE_MUSICXML], { type: 'application/xml' });
    HW_STATE.spFileId = hwRegisterFile(sampleBlob, 'Sample Vocal Check-In.musicxml');
  }
  if (!HW_STATE.spState) {
    HW_STATE.spState = {
      fileId: HW_STATE.spFileId,
      name: S.files[HW_STATE.spFileId]?.name || 'Sample Vocal Check-In',
      gradeMode: HW_STATE.spGradeMode,
    };
  }
  HW_STATE.spState.gradeMode = HW_STATE.spGradeMode;
  if (!HW_STATE.teacherOpen && HW_STATE.spState.voicesOpen === undefined) HW_STATE.spState.voicesOpen = true;   // every part's on/off, volume, Solo in view
  const tempoNow = HW_STATE.spState.tempo || 84;
  const strictSpec = typeof grStrictnessSpec === 'function' ? grStrictnessSpec(null, tempoNow) : null;
  const modeLabel = HW_STATE.spGradeMode === 'tap'
    ? 'Spacebar / Tap (Rhythm Only)'
    : HW_STATE.spGradeMode === 'rhythm'
      ? 'Microphone (Rhythm Only)'
      : 'Microphone (Pitch + Rhythm)';
  const strictDesc = strictSpec
    ? ` · Rhythm: ${strictSpec.rhythmLabel} (±${strictSpec.rhythmMs} ms)${HW_STATE.spGradeMode === 'mic' ? ` · Pitch: ${strictSpec.pitchLabel} (±${strictSpec.pitchCents}¢)` : ''}`
    : '';
  const canSub = HW_STATE.freePractice || hwCanSubmitActive();   // free practice has no tries to run out

  const isPracticeTrack = !!HW_STATE.practiceTrackId;
  const studentInstr = hwStudentInstr(HW_STATE.activeAssignment);
  const showGuideHp = !isPracticeTrack && HW_STATE.spState.guidePiano && HW_STATE.spGradeMode === 'mic';
  body.innerHTML = hwScoreRunnerHTML({ modeLabel, strictDesc, canSub, isPracticeTrack, studentInstr, showGuideHp });

  const host = $('#hw-sp-host');
  HW_STATE.spHost = host;
  window.__spaceTarget = 'sp';
  const ctl = mountScore(host, HW_STATE.spState, () => { }, 'hw-sp-' + HW_STATE.spState.fileId);
  HW_STATE.spCtl = ctl;
  hwRenderLatestBanner();

  if (HW_STATE.teacherOpen) return;

  const populateParts = () => {
    const sel = $('#hw-sp-part');
    if (!sel || !ctl?.sc?.lines?.length) return false;
    const focusVal = HW_STATE.spState.focus;
    const curVal = focusVal == null ? 'all' : String(focusVal);
    sel.innerHTML = `<option value="all"${curVal === 'all' ? ' selected' : ''}>All parts</option>`
      + ctl.sc.lines.map((l, i) => `<option value="${i}"${curVal === String(i) ? ' selected' : ''}>${esc(l.name || `Part ${i + 1}`)}</option>`).join('');
    sel.onchange = () => {
      HW_STATE.spState.focus = sel.value === 'all' ? null : Number(sel.value);
      ctl.updateBar?.();
      ctl.paint?.();
    };
    return true;
  };
  let tries = 0;
  const partPoll = setInterval(() => { if (populateParts() || ++tries > 40) clearInterval(partPoll); }, 150);

  $('#hw-sp-pitch').onclick = async () => {
    if (!ctl?.sc) return;
    const c = ac(); await c.resume();
    const selVal = $('#hw-sp-part')?.value;
    const R = typeof spGradeRange === 'function' ? spGradeRange(ctl) : { a: 0, b: 999 };
    if (selVal === 'all') {
      const vocalLines = ctl.sc.lines.map((l, i) => (l && !l.acc ? i : -1)).filter(i => i >= 0);
      const targets = vocalLines.length ? vocalLines : ctl.sc.lines.map((_, i) => i);
      const t0 = c.currentTime + 0.04;
      let played = 0;
      targets.forEach(li => {
        const first = ctl.sc.events?.find(e => e.line === li && e.q >= R.a - 1e-6 && e.midi != null);
        if (first) { hwPlayMidi(c, t0, first.midi, 1.25, 0.72); played++; }
      });
      if (!played) toast('No starting pitch found for this score.');
      return;
    }
    const li = selVal != null ? Number(selVal) : (typeof spGradeLine === 'function' ? spGradeLine(ctl) : 0);
    const first = ctl.sc.events?.find(e => e.line === li && e.q >= R.a - 1e-6 && e.midi != null);
    if (first) hwPlayMidi(c, c.currentTime + 0.04, first.midi, 1.2, 0.95);
    else toast('No starting pitch found for this part.');
  };
  const hp = $('#hw-sp-hp');
  if (hp) {
    // Always starts unticked: on a shared school device the last student's answer must not carry over.
    hp.checked = false;
    HW_STATE.spState.gradeGuide = false;
    hp.onchange = () => { HW_STATE.spState.gradeGuide = hp.checked; };
  }
  const playBtn = $('#hw-sp-play');
  if (playBtn) {
    playBtn.onclick = () => host.querySelector('[data-sp="play"]')?.click();
    const engPlay = host.querySelector('[data-sp="play"]');
    if (engPlay && typeof MutationObserver === 'function') {
      const syncPlay = () => {
        const stop = /\bStop\b/i.test(engPlay.textContent || '');
        playBtn.textContent = stop ? 'Stop' : 'Play';
        playBtn.classList.toggle('on', stop);
      };
      syncPlay();
      new MutationObserver(syncPlay).observe(engPlay, { childList: true, characterData: true, subtree: true });
    }
  }
  const moreBtn = $('#hw-sp-more');
  if (moreBtn) {
    moreBtn.onclick = () => {
      const on = body.classList.toggle('hw-more-tools');
      moreBtn.classList.toggle('on', on);
      moreBtn.setAttribute('aria-expanded', String(on));
    };
  }
  const gBtn = $('#hw-sp-grade');
  if (gBtn) {
    gBtn.onclick = () => {
      if (HW_STATE.spGradeMode !== 'tap' && hwNeedMicSyncGate()) {
        hwOpenSyncModal(true, () => spGradeStart(ctl, gBtn, HW_STATE.spGradeMode));
        return;
      }
      spGradeStart(ctl, gBtn, HW_STATE.spGradeMode);
    };
  }
}

// ---------- Audio-Only Recorder Runner
function hwCleanupAudioOnly() {
  const a = HW_STATE.aud;
  if (a.raf) { cancelAnimationFrame(a.raf); a.raf = 0; }
  if (a.timer) { clearInterval(a.timer); a.timer = null; }
  try { a.pcmNode?.disconnect(); a.srcNode?.disconnect(); } catch { }
  if (a.stream) { a.stream.getTracks().forEach(t => t.stop()); a.stream = null; }
  a.pcmNode = null; a.srcNode = null; a.analyser = null; a.mr = null; a.recording = false;
}

function hwAudioRunnerHTML(a, canSub) {
  const btnCls = a.recording ? 'danger' : 'primary';
  const btnDis = canSub || a.recording ? '' : 'disabled';
  const btnTxt = a.recording ? 'Stop and save' : (canSub ? 'Start recording' : 'No tries left');
  return `
    <div class="hw-card">
      <div class="hw-audio-body">
        <div class="hw-audio-prompt">${esc(a.prompt)}</div>
        <div class="hw-wave-box">
          <canvas id="hw-aud-canvas" width="900" height="130"></canvas>
          <div class="hw-rec-time" id="hw-aud-time">0:00</div>
        </div>
        <div class="hw-level-wrap">
          <span>Mic level</span>
          <div class="hw-level-bar"><div class="hw-level-fill" id="hw-aud-lvl"></div></div>
        </div>
        <div class="row">
          <button class="hw-btn ${btnCls}" id="hw-aud-rec" ${btnDis}>${btnTxt}</button>
          <span class="muted small" id="hw-aud-status">Ready.</span>
        </div>
      </div>
      <div id="hw-latest-banner"></div>
    </div>`;
}

function hwMountAudioRunner() {
  hwStopStudyTimer();
  hwSyncRunnerViewClass();
  const body = $('#hw-runner-body'), a = HW_STATE.aud;
  const canSub = hwCanSubmitActive();

  body.innerHTML = hwAudioRunnerHTML(a, canSub);

  hwRenderLatestBanner();
  const recBtn = $('#hw-aud-rec');
  if (recBtn) recBtn.onclick = () => { if (a.recording) hwStopAudioOnly(); else hwStartAudioOnly(); };
}

async function hwStartAudioOnly() {
  if (hwNeedMicSyncGate()) {
    hwOpenSyncModal(true, () => hwStartAudioOnly());
    return;
  }
  const a = HW_STATE.aud;
  const btn = $('#hw-aud-rec'), statusEl = $('#hw-aud-status'), timeEl = $('#hw-aud-time'), lvlEl = $('#hw-aud-lvl'), canvas = $('#hw-aud-canvas');
  if (a.recording) return;
  try {
    const c = ac(); await c.resume();
    if (statusEl) statusEl.textContent = 'Requesting microphone…';
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    a.stream = stream; a.recording = true; a.chunks = []; a.pcmChunks = []; a.pcmSr = c.sampleRate || 44100;
    if (btn) { btn.textContent = 'Stop and save'; btn.classList.remove('primary'); btn.classList.add('danger'); }

    if (a.countIn) {
      const beatSec = 60 / a.bpm;
      if (statusEl) statusEl.textContent = `Count-in (${a.bpm} BPM)…`;
      for (let b = 0; b < 4; b++) tone(b === 0 ? 1100 : 780, b * beatSec, 0.06, 'triangle', 0.25 * metVol());
      await new Promise(r => setTimeout(r, Math.round(4 * beatSec * 1000)));
      if (!a.recording) return;
    }

    const src = c.createMediaStreamSource(stream);
    const analyser = c.createAnalyser(); analyser.fftSize = 1024;
    src.connect(analyser); a.srcNode = src; a.analyser = analyser;

    const mime = hwPickAudioMime();
    if (mime) {
      try {
        const mr = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 48000 });
        mr.ondataavailable = e => { if (e.data && e.data.size > 0) a.chunks.push(e.data); };
        // No timeslice: avoids periodic main-thread Blob flushes that cause audio stutter while recording.
        mr.start(); a.mr = mr;
      } catch { a.mr = null; }
    }
    if (!a.mr && typeof c.createScriptProcessor === 'function') {
      const sp = c.createScriptProcessor(4096, 1, 1);
      const silent = c.createGain(); silent.gain.value = 0;
      sp.onaudioprocess = ev => { if (a.recording) a.pcmChunks.push(new Float32Array(ev.inputBuffer.getChannelData(0))); };
      src.connect(sp); sp.connect(silent).connect(c.destination); a.pcmNode = sp;
    }

    a.startedAt = performance.now();
    if (statusEl) statusEl.textContent = 'Recording…';
    let lastSecStr = '';
    a.timer = setInterval(() => {
      if (!a.recording) return;
      const nextStr = hwFmtTime((performance.now() - a.startedAt) / 1000);
      if (timeEl && nextStr !== lastSecStr) {
        lastSecStr = nextStr;
        timeEl.innerHTML = `<span class="hw-rec-dot"></span>${esc(nextStr)}`;
      }
    }, 250);

    const buf = new Uint8Array(analyser.fftSize), ctx2d = canvas ? canvas.getContext('2d') : null;
    let lastDrawAt = 0;
    const drawWave = (ts) => {
      if (!a.recording || !a.analyser) return;
      a.raf = requestAnimationFrame(drawWave);
      if (ts && ts - lastDrawAt < 50) return; // ~20fps keeps Chromebook audio thread smooth
      lastDrawAt = ts || performance.now();
      a.analyser.getByteTimeDomainData(buf);
      let sumSq = 0;
      for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; sumSq += v * v; }
      if (lvlEl) lvlEl.style.width = `${clamp(Math.round(Math.sqrt(sumSq / buf.length) * 320), 0, 100)}%`;
      if (ctx2d && canvas) {
        const W = canvas.width, H = canvas.height;
        ctx2d.fillStyle = '#0f172a'; ctx2d.fillRect(0, 0, W, H);
        ctx2d.strokeStyle = '#38bdf8'; ctx2d.lineWidth = 2.5; ctx2d.beginPath();
        const step = W / buf.length;
        for (let i = 0; i < buf.length; i += 2) { const y = (buf[i] / 255) * H; if (i === 0) ctx2d.moveTo(0, y); else ctx2d.lineTo(i * step, y); }
        ctx2d.stroke();
      }
    };
    drawWave(0);
  } catch (err) {
    hwCleanupAudioOnly();
    if (btn) { btn.textContent = 'Start recording'; btn.classList.remove('danger'); btn.classList.add('primary'); }
    if (statusEl) statusEl.textContent = `Microphone error: ${err?.message || err}`;
    toast('Could not access microphone.');
  }
}

function hwStopAudioOnly() {
  const a = HW_STATE.aud;
  if (!a.recording) return;
  const elapsed = a.startedAt ? (performance.now() - a.startedAt) / 1000 : 0;
  const mr = a.mr, pcmChunks = a.pcmChunks.slice(), pcmSr = a.pcmSr;
  const saveBlob = async blob => {
    hwCleanupAudioOnly();
    const take = hwBuildSubmissionSummary('audio', 'Audio Check-In', null, blob, elapsed, 0, {
      prompt: a.prompt, countIn: a.countIn, bpm: a.bpm, syncMs: avDelayMs(),
    }, false);
    if (hwTakeIsEmpty(take)) { await hwRefreshTakes(); hwMountAudioRunner(); toast('That recording was too short to save.'); return; }
    await hwIdbPut(take);
    await hwPruneTakes(take);
    HW_STATE.latestTakeId = take.id;
    await hwRefreshTakes();
    hwMountAudioRunner();
    $('#hw-takes-card').open = false;
    $('#hw-latest-banner')?.scrollIntoView({ block: 'nearest' });
  };
  if (mr && mr.state !== 'inactive') {
    mr.addEventListener('stop', () => {
      const blob = a.chunks.length ? new Blob(a.chunks, { type: mr.mimeType || 'audio/webm' }) : hwDownsampleTo16kWav(pcmChunks, pcmSr);
      saveBlob(blob);
    }, { once: true });
    try { mr.stop(); } catch { saveBlob(hwDownsampleTo16kWav(pcmChunks, pcmSr)); }
  } else {
    saveBlob(hwDownsampleTo16kWav(pcmChunks, pcmSr));
  }
}
