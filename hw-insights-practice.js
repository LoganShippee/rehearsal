// Homework Insights: "Practice this measure". Builds a separate, unpublished practice draft
// from an assignment and opens it in the assignment drawer. The source assignment, its file and
// its grades are never changed; nothing is saved until the teacher presses Create Assignment.
(function () {
  'use strict';
  const copy = value => JSON.parse(JSON.stringify(value));

  // One measure of a sight-reading exercise (bar is 1-based, as Insights shows it).
  // Pitches are stored one per sounding note, so skip the notes of the measures before it.
  function sliceLine(line, index) {
    const rhythm = Array.isArray(line?.rhythm) ? line.rhythm : [];
    if (!rhythm[index]) return null;
    let skip = 0;
    for (let m = 0; m < index; m++) for (const cell of rhythm[m] || []) for (const e of cell.ev || []) if (!e[2]) skip++;
    // a tie out of the last note has nothing to land on now
    const measure = copy(rhythm[index]);
    if (measure.length) measure[measure.length - 1].tie = false;
    let count = 0;
    for (const cell of measure) for (const e of cell.ev || []) if (!e[2]) count++;
    const out = { ...copy(line), rhythm: [measure] };
    if (Array.isArray(line.pitches)) {
      out.pitches = line.pitches.slice(skip, skip + count);
      if (out.pitches.length < count) return null;
    }
    return out;
  }

  function sightExcerpt(srState, bar) {
    const sr = copy(srState || {});
    const index = Math.round(Number(bar)) - 1;
    if (!(index >= 0)) return null;
    // Built-by-hand exercises become a plain exercise of the same kind, with the builder's settings.
    if (sr.mode === 'build' && sr.build && typeof srBuildView === 'function') {
      const view = srBuildView(sr);
      const b = sr.build, kind = b.kind === 'rhythm' ? 'rhythm' : 'solfege';
      const keep = ['ts', 'key', 'scale', 'clef', 'tempo', 'metronome', 'measureNums', 'countIn', 'countPitch', 'sound'];
      sr[kind] = { ...(sr[kind] || {}) };
      keep.forEach(k => { if (b[k] !== undefined) sr[kind][k] = b[k]; });
      sr.mode = kind;
      sr.ex = { [kind]: view.ex[kind] };
    }
    const mode = sr.mode === 'rhythm' ? 'rhythm' : 'solfege';
    let ex = sr.ex?.[mode];
    if (Array.isArray(ex)) ex = { rhythm: ex };
    if (!ex) return null;
    const main = sliceLine(ex, index);
    if (!main) return null;
    if (Array.isArray(ex.parts)) {
      main.parts = ex.parts.map(part => sliceLine(part, index));
      if (main.parts.some(part => !part)) return null;
    }
    delete main.canon;
    sr.mode = mode;
    sr.ex = { [mode]: main };
    sr[mode] = { ...(sr[mode] || {}), measures: 1 };
    sr.startM = 0;
    return sr;
  }

  // A plain copy of the assignment shaped like a new, unpublished draft.
  function draft(assignment, bar, part) {
    const out = copy(assignment);
    delete out.id;
    out.mode = 'practice';
    out.maxAttempts = null;
    out.instructions = `Practice measure ${bar} from the original assignment.`;
    const label = part ? ` (${part})` : '';
    out.title = `${assignment.title || 'Practice'} · Measure ${bar}${label}`.slice(0, 200);
    out.published = false;
    out.dueAt = null;
    out.config ||= {};
    if (out.type === 'sight') {
      const sr = sightExcerpt(out.config.srState, bar);
      if (!sr) return { error: 'Could not find that measure in this exercise.' };
      out.config.srState = sr;
      delete out.config.curriculumUnit;   // a lesson rebuilds the full exercise, which would undo the excerpt
    } else if (out.type !== 'score') {
      return { error: 'Practice drafts work for sight-reading and score assignments.' };
    }
    return { assignment: out };
  }

  // Build the draft and open it. Score drafts need their own copy of the music file to upload.
  async function open(assignment, bar, part, api, notify = () => {}) {
    const drawer = window.HW_TEACHER_DRAWER;
    if (!assignment || bar == null || !drawer?.openPractice) return;
    const made = draft(assignment, bar, part);
    if (made.error) return notify(made.error);
    let scoreFile = null;
    if (made.assignment.type === 'score') {
      let result;
      try { result = await api.downloadAssignmentScore(assignment.id); } catch { result = null; }
      if (!result?.ok || !result.blob) return notify(result?.error || 'Could not load the score for practice. Check your connection and try again.');
      try {
        const score = spParse(await window.HWT_INSIGHTS.scoreXml(result.blob));
        const sp = made.assignment.config.spState ||= {};
        sp.measureNums = score.measures.map((m, i) => String(Number(m.num) || i + 1));
        if (sp.measureNums.filter(n => n === String(bar)).length !== 1) {
          return notify('Could not identify a unique measure in this score. Check the measure numbers.');
        }
        sp.measuresCount = score.measures.length;
        sp.partNames = score.lines.map((line, index) => ({ index, name: line.name, acc: !!line.acc }));
      } catch { return notify('Could not read this score. Check the original music file.'); }
      const filename = assignment.scoreFilename || 'Score.musicxml';
      scoreFile = { blob: result.blob, filename, size: result.blob.size, source: 'insights' };
    }
    drawer.openPractice(made.assignment, bar, part, { scoreFile });
  }

  window.HWT_INSIGHTS.practice = { open, draft, sightExcerpt };
})();
