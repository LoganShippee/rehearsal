'use strict';

function spSectionPanel(ctl) {
  const { root, st } = ctl;
  const panel = root.querySelector('.sp-sections');
  let view = '';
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
    const history = (match || []).slice().sort((x, y) => y.createdAt - x.createdAt);
    const recording = SP_VREC.on && SP_VREC.ctl === ctl;
    const chips = [];
    let next = 0;
    function gap(end) {
      if (end >= next) chips.push(`<button class="ss-gap" data-section="pick" data-a="${next}" data-b="${end}">+ ${esc(rangeLabel(next, end))}</button>`);
    }
    for (const takes of clips) {
      const rec = takes[takes.length - 1];
      gap(rec.startMeasure - 1);
      next = Math.max(next, rec.endMeasure + 1);
      const takeNum = takes.filter(t => t.createdAt <= rec.createdAt).length;
      chips.push(`<button class="ss-clip" aria-pressed="${takes === match}" data-section="pick" data-a="${rec.startMeasure}" data-b="${rec.endMeasure}">${esc(rangeLabel(rec.startMeasure, rec.endMeasure))}<canvas width="96" height="22" aria-hidden="true"></canvas>Take ${takeNum}</button>`);
    }
    gap(ctl.sc.measures.length - 1);
    const historyHTML = () => history.map((rec, i) => `<div class="ss-row ss-take">Take ${history.length - i} · ${rec.durationSec.toFixed(1)} s
        ${rec === match[match.length - 1] ? '<b>Selected</b>' : `<button data-section="use" data-index="${ctl.vocalRecs[line()].takes.indexOf(rec)}">Use this take</button>`}</div>`).join('');
    const optionsHTML = () => ctl.sc.lines.map((part, i) => `<option value="${i}" ${i === line() ? 'selected' : ''}>${esc(part.name || 'Part ' + (i + 1))}</option>`).join('');
    const clipsHTML = () => chips.join('');
    panel.innerHTML = `<div class="ss-row"><strong>Vocal sections</strong>
      <select aria-label="Voice part">${optionsHTML()}</select>
      <span role="status">${esc(saved)}</span></div>
      <div class="ss-row ss-track">${clipsHTML()}</div>
      <div class="ss-row"><strong>${esc(rangeLabel(a, b))}</strong>
      <button data-section="listen">${ctl.playing && !recording ? 'Stop' : 'Listen'}</button>
      <button class="ss-record" data-section="record">${recording ? 'Stop recording' : match ? 'Redo section' : 'Record section'}</button>
      <span>Drag across measures to select a section.</span></div>
      ${historyHTML()}`;
    panel.querySelectorAll('canvas').forEach((wave, i) => {
      const samples = clips[i].at(-1).audioBuffer.getChannelData(0);
      const ctx = wave.getContext('2d');
      ctx.fillStyle = '#268575';
      for (let x = 0; x < wave.width; x += 3) {
        const from = Math.floor(samples.length * x / wave.width);
        const until = Math.floor(samples.length * (x + 3) / wave.width);
        let peak = 0;
        for (let j = from; j < until; j += Math.max(1, Math.floor((until - from) / 80))) peak = Math.max(peak, Math.abs(samples[j]));
        const height = Math.max(1, Math.min(22, peak * 38));
        ctx.fillRect(x, (22 - height) / 2, 2, height);
      }
    });
    if (busy) panel.querySelectorAll('button, select').forEach(el => { el.disabled = !recording || el.dataset.section !== 'record'; });
  };
  panel.onchange = event => {
    event.stopPropagation();
    st.recLine = Number(event.target.value);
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
    if (action === 'pick') choose(Number(button.dataset.a), Number(button.dataset.b));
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
