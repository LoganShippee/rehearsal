(function () {
  'use strict';

  async function scoreXml(blob) {
    const buffer = await blob.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    return bytes[0] === 80 && bytes[1] === 75 ? spMxlToXml(buffer) : new TextDecoder().decode(buffer);
  }

  async function loadScore(assignment, api) {
    const cached = SP_XML['hwt-review-' + assignment.id];
    let xml = cached;
    if (!xml) {
      const result = await api.downloadAssignmentScore(assignment.id);
      if (!result?.ok || !result.blob) throw new Error('Score unavailable');
      xml = await scoreXml(result.blob);
    }
    await loadOnce('vendor/osmd.min.js');
    return { xml, score: spParse(xml) };
  }

  function sightMusic(sheet, assignment, line) {
    const state = JSON.parse(JSON.stringify(assignment.config.srState));
    let view = state;
    if (state.mode === 'build' && typeof srBuildView === 'function') {
      try { view = srBuildView(state); } catch { }
    }
    const exercise = view.ex[view.mode];
    if (Array.isArray(exercise)) view.ex[view.mode] = { rhythm: exercise };
    if (line >= 0 && exercise.parts?.[line]) {
      const chosen = exercise.parts[line];
      view.ex[view.mode] = { ...exercise, ...chosen, parts: undefined };
      view[view.mode].clef = chosen.clef || view[view.mode].clef;
    }
    if (view[view.mode]) view[view.mode].measureNums = true;
    const timeline = srDraw(sheet, view);
    const svg = sheet.querySelector('svg');
    if (!svg || !timeline?.geo?.measures) return [];
    const scale = svg.clientWidth / timeline.geo.W;
    return timeline.geo.measures.map((box, index) => ({
      bar: index + 1, left: svg.offsetLeft || (sheet.clientWidth - svg.clientWidth) / 2,
      x: box.x0 * scale, y: box.y0 * scale,
      width: (box.x1 - box.x0) * scale, height: (box.y1 - box.y0) * scale,
    }));
  }

  async function scoreMusic(sheet, source, line) {
    const display = new window.opensheetmusicdisplay.OpenSheetMusicDisplay(sheet, {
      autoResize: false, backend: 'svg', drawingParameters: 'compacttight',
      drawTitle: false, drawCredits: false, followCursor: false,
    });
    await display.load(source.xml);
    if (!sheet.isConnected) return [];
    if (line >= 0) display.Sheet.Instruments.forEach((instrument, index) => {
      instrument.Visible = source.score.lines[line].part === index;
    });
    display.zoom = 0.9;
    display.render();
    const unit = display.zoom * 10;
    const boxes = [];
    display.GraphicSheet.MeasureList.forEach((staffs, index) => {
      const positions = staffs.filter(staff => staff?.ParentStaff?.ParentInstrument?.Visible !== false)
        .map(staff => staff?.PositionAndShape).filter(Boolean);
      if (!positions.length) return;
      const top = Math.min(...positions.map(pos => pos.AbsolutePosition.y)) - 1.4;
      const bottom = Math.max(...positions.map(pos => pos.AbsolutePosition.y)) + 5.4;
      const pos = positions[0];
      boxes.push({
        bar: Number(source.score.measures[index]?.num) || index + 1,
        x: (pos.AbsolutePosition.x + pos.BorderLeft) * unit, y: top * unit,
        width: (pos.BorderRight - pos.BorderLeft) * unit, height: (bottom - top) * unit,
      });
    });
    return boxes;
  }

  function choices(label, options, selected, change) {
    const field = document.createElement('label');
    const picker = document.createElement('select');
    options.forEach((name, index) => picker.add(new Option(name, String(index))));
    picker.selectedIndex = selected;
    picker.onchange = () => change(picker.selectedIndex);
    field.append(label + ' ', picker);
    return field;
  }

  async function render(stage, source, assignment, part, bar, groups, select) {
    stage.innerHTML = `<div class="hwi-pickers"></div>
      <div class="hwi-paper"><div class="hwi-sheet"></div></div>
      <div class="hwi-key small">Select a measure · <span>20–59% flagged</span> <span>60% or more</span> · Shading requires 3 tries</div>`;
    const controls = stage.firstElementChild;
    const sheet = stage.querySelector('.hwi-sheet');
    const parts = [...groups.keys()];
    const voices = assignment.config?.srState?.ex?.solfege?.parts || [];
    const lines = source ? source.score.lines.map(item => item.name) : voices.map((voice, index) => 'Part ' + (index + 1));
    let line = lines.findIndex(name => part && name.toLowerCase() === part.toLowerCase());
    let selected = bar;
    const marks = [];
    const paint = () => {
      marks.forEach(mark => {
        const number = Number(mark.dataset.bar);
        const stats = groups.get(part)?.get(number);
        mark.dataset.part = part;
        mark.className = 'hwi-mark ' + window.HWT_INSIGHTS.shade(stats);
        mark.setAttribute('aria-pressed', String(selected === number));
        const title = 'Measure ' + number + (stats ? ': ' + stats.affected + ' of ' + stats.total + ' flagged' : ': no results');
        mark.title = title;
        mark.setAttribute('aria-label', title);
      });
    };
    let resultsPicker = null, showPicker = null;
    const lineFor = name => name ? lines.findIndex(lineName => lineName.toLowerCase() === name.toLowerCase()) : -1;
    if (parts.length > 1) {
      const field = choices('Results', parts.map(name => name || 'Whole class'), parts.indexOf(part), async index => {
        part = parts[index];
        const match = lineFor(part);
        const nextLine = match < 0 ? -1 : match;
        if (nextLine !== line) {
          line = nextLine;
          if (showPicker) showPicker.selectedIndex = line + 1;
          try { await drawLine(); }
          catch { sheet.textContent = 'Unable to draw this part. Choose Full score.'; }
        } else paint();
        select(part, selected);
      });
      resultsPicker = field.querySelector('select');
      controls.append(field);
    }
    async function drawLine() {
      const canvas = document.createElement('div');
      sheet.replaceChildren(canvas);
      marks.length = 0;
      const boxes = source ? await scoreMusic(canvas, source, line) : sightMusic(canvas, assignment, line);
      if (!canvas.isConnected) return;
      for (const box of boxes) {
        const mark = document.createElement('button');
        mark.type = 'button';
        mark.dataset.bar = box.bar;
        mark.onclick = () => { selected = box.bar; select(part, box.bar); };
        Object.assign(mark.style, {
          left: (box.left || 0) + box.x + 'px', top: box.y + 'px',
          width: box.width + 'px', height: box.height + 'px',
        });
        marks.push(mark);
        canvas.append(mark);
      }
      paint();
      const active = marks.find(mark => Number(mark.dataset.bar) === selected);
      if (active) {
        const paper = sheet.parentElement;
        paper.scrollTop = active.offsetTop - 24;
        paper.scrollLeft = active.offsetLeft - paper.clientWidth / 3;
      }
    }
    if (lines.length > 1) {
      const field = choices('Show', ['Full score', ...lines], line + 1, async index => {
        line = index - 1;
        const match = line >= 0 ? parts.findIndex(name => name && name.toLowerCase() === lines[line].toLowerCase()) : -1;
        if (match >= 0 && parts[match] !== part) {
          part = parts[match];
          if (resultsPicker) resultsPicker.selectedIndex = match;
        }
        try { await drawLine(); }
        catch { sheet.textContent = 'Unable to draw this part. Choose Full score.'; }
        select(part, selected);
      });
      showPicker = field.querySelector('select');
      controls.append(field);
    }
    await drawLine();
  }

  function music(assignment, api) {
    let loaded;
    async function draw(pane, part, bar, groups, select) {
      const stage = document.createElement('div');
      pane.replaceChildren(stage);
      stage.textContent = 'Drawing music…';
      try {
        const source = assignment.type === 'score' ? await (loaded ||= loadScore(assignment, api)) : null;
        if (!stage.isConnected) return;
        await render(stage, source, assignment, part, bar, groups, select);
      } catch {
        loaded = null;
        stage.textContent = 'Music unavailable. Try again online or use Breakdown to review measures.';
      }
    }
    return { draw };
  }

  Object.assign(window.HWT_INSIGHTS, { music, scoreXml });
})();
