(function () {
  'use strict';
  const partOf = take => take.resultsJson.partName?.trim() || take.studentPart?.trim() || '';
  async function identifyMusic(assignment, api) {
    let state = assignment.config?.srState;
    if (assignment.type === 'sight') {
      if (state?.mode === 'build' && typeof srBuildView === 'function') state = srBuildView(JSON.parse(JSON.stringify(state)));
      const exercise = state?.ex?.[state.mode];
      const settings = state?.[state.mode];
      return exercise ? JSON.stringify([state.mode, settings?.ts, settings?.key, settings?.scale, exercise]) : '';
    }
    try {
      const result = await api.downloadAssignmentScore(assignment.id);
      if (!result.ok || !result.blob?.size) return '';
      const digest = await crypto.subtle.digest('SHA-256', await result.blob.arrayBuffer());
      return new Uint8Array(digest).join('.');
    } catch { return ''; }
  }

  function latest(analysis) {
    const takes = new Map();
    for (const stats of analysis.groups.get('')?.values() || []) {
      for (const { take } of stats.students) takes.set(take.studentId, take);
    }
    return takes;
  }

  function accuracy(take) {
    const notes = take.resultsJson.notes;
    return 100 * notes.filter(n => n.status === 'ok').length / notes.length;
  }

  // Match graded attacks to the generator's rhythm cells. Skip ambiguous voice
  // lines and legacy results whose note numbering doesn't match the exercise.
  function rhythmLabels(assignment) {
    const sr = assignment.config?.srState;
    const ex = sr?.ex?.[sr.mode];
    const rhythm = Array.isArray(ex) ? ex : ex?.rhythm;
    const meter = sr?.[sr.mode]?.ts;
    if (!rhythm || ex.parts?.length || typeof SR_METERS === 'undefined' || !SR_METERS[meter]) return [];
    const cells = srCellsFor(meter);
    let tied = false;
    return rhythm.map(measure => {
      const attacks = [];
      for (const cell of measure) {
        for (const event of cell.ev || []) {
          if (!event[2] && !tied) attacks.push(cells[cell.id]?.label);
          tied = false;
        }
        tied = !!cell.tie;
      }
      return attacks;
    });
  }

  function patternErrors(take, labels) {
    const errors = new Set();
    const seen = new Set();
    for (const note of take.resultsJson.notes) {
      const label = labels[note.bar - 1]?.[note.idx - 1];
      if (!label) continue;
      seen.add(label);
      if (note.status === 'timing' || note.status === 'missed') errors.add(label);
    }
    return { errors, seen };
  }

  function compare(beforeAssignment, beforeAnalysis, afterAssignment, afterAnalysis) {
    const sameMusic = !!beforeAssignment.scoreDigest && beforeAssignment.scoreDigest === afterAssignment.scoreDigest;
    const old = latest(beforeAnalysis), current = latest(afterAnalysis);
    const rows = [], students = [], bars = [], rhythms = [];
    const groups = new Map([['', []]]);
    for (const [id, after] of current) {
      const before = old.get(id);
      if (!before) continue;
      const part = partOf(after);
      const pair = { before, after };
      groups.get('').push(pair);
      if (part && part === partOf(before)) {
        if (!groups.has(part)) groups.set(part, []);
        groups.get(part).push(pair);
      }
      students.push({ name: after.studentName || 'Student', part,
        before: Math.round(accuracy(before)), after: Math.round(accuracy(after)) });
    }

    for (const [part, pairs] of groups) {
      if (pairs.length < 3) continue;
      const mean = side => Math.round(pairs.reduce((sum, pair) => sum + accuracy(pair[side]), 0) / pairs.length);
      rows.push({ part, before: mean('before'), after: mean('after'), count: pairs.length });
      if (!sameMusic) continue;
      for (const [bar, stats] of afterAnalysis.groups.get(part)) {
        const previous = beforeAnalysis.groups.get(part)?.get(bar);
        if (!previous) continue;
        const flags = group => new Map(group.students.map(s => [s.take.studentId, !!s.kinds.size]));
        const a = flags(previous), b = flags(stats);
        const ids = pairs.map(p => p.after.studentId).filter(id => a.has(id) && b.has(id));
        if (ids.length < 3) continue;
        const rate = flags => 100 * ids.filter(id => flags.get(id)).length / ids.length;
        const before = rate(a), after = rate(b);
        if (before >= 20 && after >= 20) bars.push({ bar, part, before: Math.round(before), after: Math.round(after) });
      }
    }

    const pairs = groups.get('');
    if (pairs.length >= 3) {
      const left = rhythmLabels(beforeAssignment), right = rhythmLabels(afterAssignment);
      const patterns = pairs.map(p => [patternErrors(p.before, left), patternErrors(p.after, right)]);
      for (const label of new Set(left.flat().filter(Boolean))) {
        const matched = patterns.filter(([a, b]) => a.seen.has(label) && b.seen.has(label));
        if (matched.length < 3) continue;
        const rate = i => 100 * matched.filter(pair => pair[i].errors.has(label)).length / matched.length;
        if (rate(0) >= 20 && rate(1) >= 20) rhythms.push({ label, before: Math.round(rate(0)), after: Math.round(rate(1)) });
      }
      for (const [label, sign] of [['Early notes', -1], ['Late notes', 1]]) {
        const rate = side => 100 * pairs.filter(pair => pair[side].resultsJson.notes.some(note =>
          note.status === 'timing' && Math.sign(note.errMs) === sign)).length / pairs.length;
        const before = rate('before'), after = rate('after');
        if (before >= 20 && after >= 20) rhythms.push({ label, before: Math.round(before), after: Math.round(after) });
      }
    }
    return { rows, students, bars, rhythms, sameMusic };
  }
  Object.assign(window.HWT_INSIGHTS, { compare, identifyMusic });
})();
