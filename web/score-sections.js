'use strict';

function spSectionPanel(ctl) {
  const { root, st } = ctl;
  const panel = root.querySelector('.sp-sections');
  let view = '', zoom = 0, left = 0, follow = true, expanded = '';
  let followingMeasure = null, followFrame = 0;
  ctl.showRecordingInput = () => spShowRecordingInput(ctl);
  ctl.followRecordingBeat = beat => {
    const measure = ctl.sc.perf.find(m => m.start <= beat && beat < m.start + m.len)?.w;
    if (measure === undefined || measure === followingMeasure) return;
    followingMeasure = measure;
    if (view === 'sections' && follow && zoom && (measure < left || measure >= left + zoom)) ctl.drawSections();
  };
  function followPlayback() {
    followFrame = 0;
    if (!ctl.playing || view !== 'sections' || !panel.isConnected) {
      followingMeasure = null;
      return;
    }
    const beat = spTimelineBeat(ctl.marks, ac().currentTime - spAvDelay());
    if (beat != null) ctl.followRecordingBeat(beat);
    followFrame = requestAnimationFrame(followPlayback);
  }
  const line = () => ctl.sc.lines[st.recLine] ? Number(st.recLine) : spGradeLine(ctl);
  const groups = () => {
    const ranges = new Map();
    for (const rec of ctl.vocalRecs[line()]?.takes || []) {
      const key = rec.startBeat + ':' + rec.endBeat;
      if (!ranges.has(key)) ranges.set(key, []);
      ranges.get(key).push(rec);
    }
    return [...ranges.values()].sort((a, b) => a[0].startBeat - b[0].startBeat);
  };
  const rangeLabel = (a, b) => {
    const number = i => ctl.sc.measures[i]?.num ?? i + 1;
    return a === b ? 'm. ' + number(a) : 'mm. ' + number(a) + '–' + number(b);
  };
  const range = () => st.loop.on || st.loop.a !== st.loop.b
    ? [Math.min(st.loop.a, st.loop.b), Math.max(st.loop.a, st.loop.b)]
    : [ctl.startAt || 0, ctl.sc.measures.length - 1];
  function choose(a, b) {
    if (ctl.playing) spStop();
    Object.assign(st.loop, { on: true, a, b });
    ctl.startAt = a;
    ctl.selNote = null;
    ctl.drawSel();
    ctl.updateBar();
    ctl.onChange();
  }
  ctl.toggleSections = name => {
    view = view === name ? '' : name;
    ctl.drawSections();
  };
  ctl.drawSections = () => {
    panel.hidden = !view || !ctl.sc;
    for (const name of ['sections', 'project']) {
      const button = root.querySelector('[data-sp="' + name + '"]');
      button?.classList.toggle('on', view === name);
      button?.setAttribute('aria-expanded', String(view === name));
    }
    if (panel.hidden) return;
    if (view === 'sections' && ctl.playing && !followFrame) followFrame = requestAnimationFrame(followPlayback);
    if (!ctl.playing) followingMeasure = null;
    const busy = SP_VREC.on || SP_VREC.starting;
    const state = Object.values(ctl.vocalRecs);
    const saved = ctl.vocalLoadError ? 'Could not load recordings' : ctl.loadingVocals ? 'Loading…'
      : state.some(g => g.unsaved) ? 'Save failed — export a project copy'
      : state.some(g => g.saving) ? 'Saving…' : state.length ? 'Saved on this device' : '';
    if (view === 'project') {
      panel.innerHTML = `<div class="ss-row"><strong>${esc(st.name || 'Score project')}</strong>
        <button data-section="save">Save project…</button><button data-section="open">Open project…</button>
        <span>Includes the score and all vocal takes. Opens as a new copy.</span></div>`;
      return;
    }
    const [a, b] = range(), clips = groups(), R = spGradeRange(ctl);
    const match = clips.find(takes => takes[0].startBeat === R.a && takes[0].endBeat === R.b);
    const recording = SP_VREC.on && SP_VREC.ctl === ctl;
    const count = ctl.sc.measures.length;
    const width = Math.min(zoom || count, count);
    const anchor = followingMeasure ?? a;
    if (follow && width < count && (anchor < left || anchor >= left + width)) left = Math.floor(anchor / width) * width;
    left = Math.max(0, Math.min(left, count - width));
    const right = left + width;
    const selected = clips.find(takes => takes.at(-1).startBeat + ':' + takes.at(-1).endBeat === expanded);
    const lanes = [];
    const positions = clips.map(takes => {
      const rec = takes.at(-1);
      const { start, end } = spTakeSpan(ctl.sc, rec);
      return { takes, rec, start, end };
    }).sort((x, y) => x.start - y.start);
    const percent = (n, total = width) => (100 * n / total).toFixed(4) + '%';
    const clipsHTML = () => positions.filter(p => p.end > left && p.start < right).map(({ takes, rec, start, end }) => {
      const clipStart = Math.max(start, left), clipEnd = Math.min(end, right);
      let lane = lanes.findIndex(edge => edge + width * .045 <= clipStart);
      if (lane < 0) lane = lanes.length;
      lanes[lane] = Math.max(clipEnd, clipStart + width * .045);
      const label = rangeLabel(Math.floor(start), Math.ceil(end) - 1);
      const key = rec.startBeat + ':' + rec.endBeat;
      const index = ctl.vocalRecs[line()].takes.indexOf(rec);
      return `<div class="ss-clip-box" style="left:min(${percent(clipStart - left)}, calc(100% - 28px));width:${percent(clipEnd - clipStart)};top:${lane * 28}px">
        <button class="ss-clip" aria-pressed="${takes === match}" aria-expanded="${key === expanded}" title="${esc(label)}" data-section="pick" data-key="${key}" data-a="${rec.startMeasure}" data-b="${rec.endMeasure}">${esc(label)}${takes.length > 1 ? ' · ' + takes.length + ' ▾' : ''}</button>
        ${takes.length === 1 ? deleteHTML(index, label) : ''}</div>`;
    }).join('');
    const deleteHTML = (index, label) => `<button class="ss-delete" data-section="delete" data-index="${index}" title="Delete take (${esc(label)})" aria-label="Delete take (${esc(label)})">×</button>`;
    const optionsHTML = () => ctl.sc.lines.map((part, i) => `<option value="${i}" ${i === line() ? 'selected' : ''}>${esc(part.name || 'Part ' + (i + 1))}</option>`).join('');
    const overviewHTML = () => positions.map(p => `<i style="left:${percent(p.start, count)};width:${percent(p.end - p.start, count)}"></i>`).join('');
    const ticksHTML = () => {
      const step = Math.max(1, Math.ceil(width / 8));
      return Array.from({ length: Math.ceil(width / step) }, (_, i) => {
        const m = left + i * step;
        return `<button style="left:${percent(m - left)}" data-section="pick" data-a="${m}" data-b="${m}" title="Select ${esc(rangeLabel(m, m))}">${esc(String(ctl.sc.measures[m].num ?? m + 1))}</button>`;
      }).join('');
    };
    const historyHTML = () => {
      if (!selected || selected.length < 2) return '';
      return selected.slice().sort((x, y) => x.createdAt - y.createdAt).map((rec, i) => {
        const index = ctl.vocalRecs[line()].takes.indexOf(rec);
        const { start, end } = spTakeSpan(ctl.sc, rec);
        const label = rangeLabel(Math.floor(start), Math.ceil(end) - 1);
        return `<div class="ss-take">Take ${i + 1} · ${esc(label)} · ${rec.durationSec.toFixed(1)} s
          ${rec === selected.at(-1) ? '<b>Selected</b>' : `<button data-section="use" data-index="${index}">Use this take</button>`}
          ${deleteHTML(index, label)}</div>`;
      }).join('');
    };
    const laneMarkup = clipsHTML();
    const lanesHTML = () => laneMarkup;
    panel.innerHTML = `<div class="ss-row"><select aria-label="Voice part">${optionsHTML()}</select>
      <strong>${esc(rangeLabel(a, b))}</strong>
      <button data-section="listen">${ctl.playing && !recording ? 'Stop' : 'Listen'}</button>
      <button class="ss-record" data-section="record">${recording ? 'Stop recording' : match ? 'Redo section' : 'Record section'}</button>
      <span role="status">${esc(saved)}</span></div>
      <div class="ss-row"><button data-section="prev" aria-label="Previous measures" ${left === 0 ? 'disabled' : ''}>‹</button>
        <select data-section="zoom" aria-label="Timeline zoom">
          <option value="0" ${!zoom ? 'selected' : ''}>All ${esc(String(count))} measures</option>
          <option value="8" ${zoom === 8 ? 'selected' : ''}>8 measures</option>
          <option value="16" ${zoom === 16 ? 'selected' : ''}>16 measures</option>
          <option value="32" ${zoom === 32 ? 'selected' : ''}>32 measures</option>
        </select>
        <button data-section="next" aria-label="Next measures" ${right === count ? 'disabled' : ''}>›</button>
        <button data-section="follow" aria-pressed="${esc(String(follow))}">Follow</button>
        <div class="ss-overview"><div aria-hidden="true">${overviewHTML()}<b style="left:${esc(String(percent(left, count)))};width:${esc(String(percent(width, count)))}"></b></div>
          <input type="range" min="1" max="${esc(String(count))}" value="${esc(String(a + 1))}" aria-label="Jump to measure"></div></div>
      <div class="ss-ruler">${ticksHTML()}</div>
      <div class="ss-track"><div class="ss-lanes" style="height:${esc(String(lanes.length * 28))}px">${lanesHTML()}</div></div>
      <div class="ss-history">${historyHTML()}</div>`;
    if (busy) panel.querySelectorAll('button, select, input').forEach(el => { el.disabled = !recording || el.dataset.section !== 'record'; });
  };
  panel.onchange = event => {
    event.stopPropagation();
    const value = Number(event.target.value);
    if (event.target.matches('input')) {
      if (!zoom && ctl.sc.measures.length > 32) zoom = 16;
      left = Math.max(0, value - 1 - Math.floor(zoom / 2));
      follow = false;
      choose(value - 1, value - 1);
      return;
    }
    if (event.target.dataset.section === 'zoom') {
      zoom = value;
      left = zoom ? Math.floor(range()[0] / zoom) * zoom : 0;
    } else {
      st.recLine = value;
      expanded = '';
    }
    ctl.drawSections();
    ctl.onChange();
  };
  panel.onclick = event => {
    const button = event.target.closest('[data-section]');
    if (!button) return;
    event.stopPropagation();
    const action = button.dataset.section;
    if (SP_VREC.on || SP_VREC.starting) {
      if (action === 'record' && SP_VREC.ctl === ctl) spStopVocalRec(true);
      else toast('Finish recording first.');
      return;
    }
    if (action === 'pick') {
      expanded = button.dataset.key === expanded ? '' : button.dataset.key || '';
      choose(Number(button.dataset.a), Number(button.dataset.b));
    }
    if (action === 'prev' || action === 'next') {
      follow = false;
      left += (action === 'prev' ? -1 : 1) * zoom;
      ctl.drawSections();
    }
    if (action === 'follow') {
      follow = !follow;
      ctl.drawSections();
    }
    if (action === 'delete') {
      const i = line(), takes = ctl.vocalRecs[i].takes.slice();
      const index = Number(button.dataset.index), rec = takes[index];
      if (!rec || !window.confirm('Delete this vocal take?')) return;
      if (ctl.playing) spStop();
      takes.splice(index, 1);
      spSetTakes(ctl, i, takes, rec.createdAt);
      ctl.refreshVoicesUI();
      ctl.updateBar();
    }
    if (action === 'save') spSaveProject(ctl);
    if (action === 'open') spOpenProject(ctl);
    if (action === 'record') {
      st.recLine = line();
      ctl.openRecMenu(button);
    }
    if (action === 'listen') {
      if (ctl.playing) spStop();
      else spPlay(ctl, { range: spGradeRange(ctl), noLoop: true });
    }
    if (action === 'use') {
      if (ctl.playing) spStop();
      const i = line(), takes = ctl.vocalRecs[i].takes.slice();
      const [chosen] = takes.splice(Number(button.dataset.index), 1);
      (st.parts[i] ||= {}).source = 'sung';
      spSetTakes(ctl, i, [...takes, chosen]);
      ctl.onChange();
      ctl.refreshVoicesUI();
      ctl.updateBar();
    }
  };
}

// Map the recorded performance back to the printed measure ruler, including repeats.
function spTakeSpan(sc, rec) {
  const stop = spRecordedEnd(sc, rec);
  let start = Infinity, end = -Infinity;
  for (const m of sc.perf) {
    const a = Math.max(rec.startBeat, m.start), b = Math.min(stop, m.start + m.len);
    if (b - a <= 1e-6) continue;
    start = Math.min(start, m.w + (a - m.start) / m.len);
    end = Math.max(end, m.w + (b - m.start) / m.len);
  }
  return Number.isFinite(start) ? { start, end } : { start: rec.startMeasure, end: rec.startMeasure + 1 };
}

function spTimelineBeat(marks, now) {
  let i = (marks?.length || 0) - 1;
  if (i < 0) return null;
  while (i > 0 && marks[i].t > now) i--;
  const a = marks[i], b = marks[i + 1];
  if (!a || now < a.t) return null;
  if (a.hold || !b || b.jump) return a.q;
  return a.q + (b.q - a.q) * Math.min(1, (now - a.t) / (b.t - a.t || 1));
}

function spShowRecordingInput(ctl) {
  const overlay = ctl.root.querySelector('.sp-ov');
  const meter = document.createElement('div');
  meter.className = 'ss-input';
  meter.innerHTML = '<strong>Mic</strong><meter min="0" max="1" aria-label="Microphone level"></meter><span>Count-in</span>';
  const level = meter.querySelector('meter'), status = meter.querySelector('span');
  ctl.root.querySelector('.sp-sections').before(meter);
  const trace = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  trace.setAttribute('class', 'ss-pitch-trace');
  trace.setAttribute('aria-hidden', 'true');
  overlay.append(trace);
  const { sp: processor, lineIdx: line } = SP_VREC;
  const { sc } = ctl, part = sc.lines[line];
  const notes = sc.pevents.filter(ev => ev.line === line && ev.q < SP_VREC.R.b && ev.q + ev.dur > SP_VREC.R.a);
  const points = [];
  let last = null, system, graph, noteIndex = 0;
  const timer = setInterval(() => {
    const rec = SP_VREC;
    if (!rec.on || rec.sp !== processor || !meter.isConnected) {
      clearInterval(timer);
      trace.remove();
      meter.remove();
      return;
    }
    const samples = rec.chunks.at(-1);
    if (!samples || last === samples) return;
    last = samples;
    const now = rec.c.currentTime;
    const { f, rms } = muDetectPitch(samples, rec.c.sampleRate, GR_MIN_RMS, GR_PITCH_OPTS);
    const clipping = samples.some(v => Math.abs(v) >= .98);
    level.value = Math.max(0, Math.min(1, (20 * Math.log10(rms) + 60) / 60));
    meter.classList.toggle('clipping', clipping);
    meter.classList.toggle('singing', f > 0 && !clipping);
    const label = clipping ? 'Clipping' : !rec.T0 || now < rec.T0 ? 'Count-in'
      : rms < GR_MIN_RMS ? 'Quiet' : f > 0 ? 'Singing' : 'Mic active';
    if (status.textContent !== label) status.textContent = label;
    const beat = rec.T0 && now >= rec.T0 ? spTimelineBeat(ctl.marks, now - spAvDelay()) : null;
    if (beat == null) return;
    ctl.followRecordingBeat?.(beat);
    while (noteIndex + 1 < notes.length && notes[noteIndex + 1].q <= beat) noteIndex++;
    const note = notes[noteIndex];
    if (!note || beat < note.q || beat >= note.q + note.dur || f <= 0) {
      graph = null;
      return;
    }
    const music = ctl.root.querySelector('.sp-osmd svg, .sp-osmd canvas');
    const osmd = ctl.osmd;
    const instrument = osmd?.Sheet?.Instruments?.[part.part];
    const bar = osmd?.GraphicSheet?.MeasureList?.[note.m]?.find(gm => gm?.ParentStaff?.ParentInstrument === instrument);
    const entries = bar?.staffEntries;
    if (!music || !entries?.length) return;
    const q = note.q - sc.perf[note.pm].start;
    const entry = entries.find(e => Math.abs((e.relInMeasureTimestamp?.RealValue ?? 0) * 4 - q) < .01);
    const voice = entry?.graphicalVoiceEntries.find(e => String(e.parentVoiceEntry?.ParentVoice?.VoiceId ?? '1') === note.voice);
    const head = voice?.notes.find(n => n.sourceNote?.Pitch?.getHalfTone?.() + 12 === note.midi) || voice?.notes[0];
    const pos = head?.PositionAndShape?.AbsolutePosition;
    if (!pos) return;
    const bounds = music.getBoundingClientRect(), origin = overlay.getBoundingClientRect();
    const unit = (osmd.zoom || 1) * 10;
    const row = bar.ParentMusicSystem;
    if (system !== row) {
      trace.replaceChildren();
      points.length = 0;
      graph = null;
      system = row;
    }
    if (!graph) {
      graph = document.createElementNS(trace.namespaceURI, 'polyline');
      trace.append(graph);
      points.length = 0;
      while (trace.childElementCount > 12) trace.firstElementChild.remove();
    }
    const next = entries[entries.indexOf(entry) + 1];
    const nextX = next?.PositionAndShape?.AbsolutePosition?.x;
    const fraction = Math.min(1, (beat - note.q) / note.dur);
    const x = bounds.left - origin.left + (pos.x + .6 + fraction * Math.max(.5, (nextX ?? pos.x + 2) - pos.x)) * unit;
    let delta = 69 + 12 * Math.log2(f / 440) - note.midi;
    delta -= 12 * Math.round(delta / 12);
    const y = bounds.top - origin.top + (pos.y - delta * 7 / 24) * unit;
    if (points.length && x < points.at(-1)[0]) points.length = 0;
    points.push([x, y], [x + .5, y]);
    if (points.length > 160) points.splice(0, 2);
    graph.setAttribute('points', points.map(p => p.join(',')).join(' '));
  }, 80);
}
