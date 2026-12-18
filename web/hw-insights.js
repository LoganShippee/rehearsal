(function () {
  'use strict';

  const warnings = {
    low_rms_high_score: 'Very quiet recording',
    duration_too_short: 'Recording cut short',
    missing_audio: 'Missing audio',
    unexpected_input_mode: 'Unexpected input method',
    true_sight_read_too_fast: 'Incomplete sight reading',
  };

  function reviewReason(take) {
    const result = take.resultsJson;
    if (!Array.isArray(result?.notes) || !result.notes.length ||
        result.notes.some(note => !Number.isInteger(note?.bar) || !['ok', 'pitch', 'missed', 'timing', 'wrong'].includes(note.status))) {
      return 'No usable measure details';
    }
    for (const flag of take.integrityFlags || []) {
      if (Object.hasOwn(warnings, flag)) return warnings[flag];
    }
    if (result.inputMode !== 'tap' && (result.heard === 0 ||
        (Number.isFinite(result.rmsPeak) && result.rmsPeak < 0.008))) return 'Little or no sound detected';
    return '';
  }

  function issues(notes) {
    const found = new Set();
    for (const note of notes) {
      if (note.status === 'missed') found.add('missed');
      if (note.status === 'timing') found.add('timing');
      if (note.status === 'pitch' || note.pitch === 'wrong' || note.pitch === 'octave') found.add('pitch');
      else if (note.status === 'wrong') found.add('other');
    }
    return found;
  }

  function analyze(submissions) {
    const latest = new Map(), submitted = new Set(), review = new Map();
    for (const take of submissions) {
      if (take.studentIsTest || !take.studentId) continue;
      submitted.add(take.studentId);
      const reason = reviewReason(take);
      if (reason) {
        review.set(reason, (review.get(reason) || 0) + 1);
        continue;
      }
      const prev = latest.get(take.studentId);
      if (!prev || take.submittedAt > prev.submittedAt ||
          (take.submittedAt === prev.submittedAt && take.attemptNum > prev.attemptNum)) latest.set(take.studentId, take);
    }

    const groups = new Map();
    for (const take of latest.values()) {
      const part = take.resultsJson.partName?.trim() || take.studentPart?.trim() || '';
      const bars = new Map();
      for (const note of take.resultsJson.notes) {
        if (!bars.has(note.bar)) bars.set(note.bar, []);
        bars.get(note.bar).push(note);
      }
      for (const group of part ? ['', part] : ['']) {
        if (!groups.has(group)) groups.set(group, new Map());
        const measures = groups.get(group);
        for (const [bar, notes] of bars) {
          if (!measures.has(bar)) measures.set(bar, { total: 0, affected: 0, counts: new Map(), students: [] });
          const stats = measures.get(bar);
          stats.total++;
          const kinds = issues(notes);
          stats.students.push({ take, notes, kinds });
          if (kinds.size) stats.affected++;
          for (const kind of kinds) {
            stats.counts.set(kind, (stats.counts.get(kind) || 0) + 1);
          }
          const first = take.resultsJson.notes[0];
          if (notes[0] === first && first.status === 'timing' && first.errMs) {
            const direction = first.errMs > 0 ? 'late' : 'early';
            stats[direction] = (stats[direction] || 0) + 1;
          }
        }
      }
    }

    const findings = [], strengths = [];
    for (const [part, bars] of groups) {
      for (const [bar, stats] of bars) {
        const { total, counts } = stats;
        if (total < 3 || (part && total === groups.get('').get(bar).total)) continue;
        if (!counts.size) strengths.push({ part, bar, total });
        for (let [kind, count] of counts) {
          if (kind === 'timing' && stats.late === count) kind = 'late';
          if (kind === 'timing' && stats.early === count) kind = 'early';
          const ratio = count / total;
          const level = ratio >= 0.6 ? 'High priority' : ratio >= 0.4 ? 'Rehearsal focus' :
            ratio >= 0.2 ? 'Worth watching' : 'Individual difficulty';
          findings.push({ part, bar, total, count, ratio, kind, level });
        }
      }
    }
    findings.sort((left, right) => right.ratio - left.ratio || right.count - left.count || left.bar - right.bar);
    return { submitted: submitted.size, used: latest.size, review, findings, strengths, groups };
  }

  function describe(item) {
    const vocal = /\b(soprano|alto|tenor|bass|voice|choir)\b/i.test(item.part) &&
      !/sax|clarinet|trombone|guitar|drum|double|electric/i.test(item.part);
    switch (item.kind) {
      case 'pitch': return ['had a pitch mismatch', vocal
        ? 'Sing the passage slowly on solfege, then add the words.'
        : 'Play a reference pitch, then repeat the passage slowly against it.'];
      case 'early': return ['started early', 'Count the lead-in aloud before the first note.'];
      case 'late': return ['started late', 'Give a clear count-in and repeat the first entrance.'];
      case 'timing': return ['were early or late', 'Tap the rhythm slowly with a steady beat, then perform it.'];
      case 'missed': return ['had at least one undetected note', 'Listen back, then count through the measure and repeat it slowly.'];
      default: return ['had a note marked incorrect', 'Listen to the measure, then repeat it slowly.'];
    }
  }

  function report(data, escape) {
    const { submitted, used, findings, strengths, review } = data;
    const location = item => `${escape(item.part || 'Whole class')} · Measure ${item.bar}`;
    const row = item => {
      const [what, tip] = describe(item);
      return `<li><button type="button" class="hwi-link" data-part="${escape(item.part)}" data-bar="${item.bar}">${location(item)}</button> · ${item.level}
        <div>${item.count} of ${item.total} ${what}.</div>
        ${item.ratio >= 0.2 ? `<div class="muted">${tip}</div>` : ''}</li>`;
    };
    const priorities = [], others = [];
    for (const item of findings) {
      if (item.ratio >= 0.2 && priorities.length < 3 && !priorities.some(top => top.bar === item.bar)) {
        priorities.push(item);
      } else {
        others.push(item);
      }
    }
    const message = !submitted ? 'No students have turned this in yet.' :
      used < 3 ? 'Group suggestions need at least three usable submissions.' :
      !strengths.length && !findings.length ? 'No measure has three comparable results yet.' :
      'No shared trouble spots reached the 20% threshold.';
    return `<h4>Rehearsal priorities</h4>
      <div class="small muted">${submitted} submitted · ${used} included · Latest reliable try per student</div>
      ${priorities.length ? `<ol>${priorities.map(row).join('')}</ol>` : `<p>${message}</p>`}
      ${others.length ? `<details><summary>More findings (${others.length})</summary><ul>${others.map(row).join('')}</ul></details>` : ''}
      ${strengths.length ? `<details><summary>What’s going well (${strengths.length})</summary>
        <ul>${strengths.map(item => `<li>${location(item)} · All ${item.total} accurate</li>`).join('')}</ul></details>` : ''}
      ${review.size ? `<details><summary>Needs review</summary>
        <p>Excluded tries (grades unchanged):</p>
        ${Array.from(review, ([reason, count]) => `<div>${reason}: ${count}</div>`).join('')}</details>` : ''}`;
  }

  window.HWT_INSIGHTS = { analyze, describe, report };
})();
