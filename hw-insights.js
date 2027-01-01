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
    for (const note of notes) for (const kind of noteKinds(note)) found.add(kind);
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
          findings.push({ part, bar, total, count, ratio: count / total, kind });
        }
      }
    }
    findings.sort((left, right) => right.ratio - left.ratio || right.count - left.count || left.bar - right.bar);
    const { patterns, going } = summarize(latest.values());
    return { submitted: submitted.size, used: latest.size, review, findings, strengths, groups, patterns, going };
  }

  // The Summary looks for what a teacher can fix with the whole group: a habit across the piece
  // (rushing, wrong notes everywhere), or the same note that many students missed the same way.
  // One student's slip in a measure isn't a pattern, so it stays in Breakdown only.
  const enough = (count, total) => count >= 3 && count / total >= 0.3;

  function noteKinds(note) {
    const kinds = [];
    if (note.status === 'missed') kinds.push('missed');
    if (note.status === 'timing') kinds.push('timing');
    if (note.status === 'pitch' || note.pitch === 'wrong' || note.pitch === 'octave') kinds.push('pitch');
    else if (note.status === 'wrong') kinds.push('other');
    return kinds;
  }

  // Which way most students went wrong on a note, when at least 3 in 4 agree.
  function direction(kind, notes) {
    const most = test => notes.filter(test).length >= 0.75 * notes.length;
    if (kind === 'timing') return most(n => n.errMs < 0) ? 'early' : most(n => n.errMs > 0) ? 'late' : '';
    if (kind !== 'pitch') return '';
    if (most(n => n.pitch === 'octave')) return 'octave';
    const half = sign => n => n.pitch === 'wrong' && Math.sign(n.cents) === sign && Math.abs(n.cents) >= 60 && Math.abs(n.cents) <= 150;
    return most(half(-1)) ? 'low' : most(half(1)) ? 'high' : '';
  }

  // Odds that `count` or more of `total` students slip on the same note by chance, when each
  // slips on any one note with probability `p`.
  function chance(count, total, p) {
    p = Math.min(Math.max(p, 1e-6), 0.999);
    let term = Math.pow(1 - p, total), sum = 0;
    for (let k = 0; k <= total; k++) {
      if (k >= count) sum += term;
      term *= (total - k) / (k + 1) * p / (1 - p);
    }
    return sum;
  }

  function scan(part, takes, sections, base) {
    const total = takes.length, spots = new Map(), habits = { rush: new Set(), drag: new Set(), pitch: new Set() };
    const places = new Set();   // every note of the piece
    let accurate = 0;
    for (const take of takes) {
      const notes = take.resultsJson.notes, id = take.studentId;
      let early = 0, late = 0, wrong = 0, ok = 0;
      const wrongBars = new Set();
      notes.forEach((note, index) => {
        const kinds = noteKinds(note), place = `${note.bar}:${note.idx ?? index}`;
        places.add(place);
        if (!kinds.length) ok++;
        if (note.status === 'timing' && note.errMs) note.errMs < 0 ? early++ : late++;
        if (kinds.includes('pitch')) { wrong++; wrongBars.add(note.bar); }
        for (const kind of kinds) {
          const key = `${place}:${kind}`;
          if (!spots.has(key)) spots.set(key, { bar: note.bar, first: index === 0, kind, notes: [], students: new Set() });
          spots.get(key).notes.push(note);
          spots.get(key).students.add(id);
        }
      });
      accurate += ok / notes.length;
      const lots = count => count >= 3 && count >= 0.25 * notes.length;
      if (lots(early) && early >= 3 * late) habits.rush.add(id);
      if (lots(late) && late >= 3 * early) habits.drag.add(id);
      if (lots(wrong) && wrongBars.size >= 2) habits.pitch.add(id);
    }
    const found = [];
    for (const [kind, students] of Object.entries(habits)) {
      if (enough(students.size, total)) found.push({ part, total, kind, students, habit: true });
    }
    // A spot has to be too crowded to be chance: with this kind of mistake as common as it is on
    // the class's other notes, that many students on one note should almost never happen by luck,
    // even counting every note and section looked at. Sections are measured against the class, so
    // three players in a section of three need a rarer mistake than in a class of 14.
    // A habit already reported doesn't get repeated note by note.
    const counts = new Map();
    for (const spot of spots.values()) counts.set(spot.kind, (counts.get(spot.kind) || 0) + spot.students.size);
    const odds = base || { counts, slots: places.size * total, tests: places.size * counts.size };
    const tests = base ? odds.tests * sections : odds.tests;
    const unlikely = spot => {
      const size = spot.students.size, rate = ((odds.counts.get(spot.kind) || 0) - size) / Math.max(1, odds.slots - total);
      return chance(size, total, rate) < 0.02 / tests;
    };
    const habitFor = spot => spot.kind === 'timing' ? [...habits.rush, ...habits.drag] :
      spot.kind === 'pitch' && !spot.way ? [...habits.pitch] : [];
    const explained = spot => {
      const habit = new Set(habitFor(spot));
      return [...spot.students].filter(id => habit.has(id)).length >= spot.students.size / 2;
    };
    const strong = [...spots.values()].filter(spot =>
      enough(spot.students.size, total) && unlikely(spot))
      .map(spot => ({ ...spot, way: direction(spot.kind, spot.notes) }))
      .filter(spot => !explained(spot))
      .sort((left, right) => left.bar - right.bar);
    // Neighbouring measures with the same kind of mistake read as one passage.
    for (const spot of strong) {
      const same = found.find(item => !item.habit && item.kind === spot.kind && item.way === spot.way &&
        spot.bar - item.to <= 1);
      if (same) {
        same.to = spot.bar;
        same.first = same.first && spot.first;
        for (const id of spot.students) same.students.add(id);
      } else {
        found.push({ part, total, kind: spot.kind, way: spot.way, from: spot.bar, to: spot.bar,
          first: spot.first, students: new Set(spot.students) });
      }
    }
    for (const item of found) item.ratio = item.students.size / total;
    return { found, odds, accuracy: accurate / Math.max(1, total) };
  }

  function summarize(takes) {
    const byPart = new Map([['', []]]);
    for (const take of takes) {
      byPart.get('').push(take);
      const part = take.resultsJson.partName?.trim() || take.studentPart?.trim() || '';
      if (!part) continue;
      if (!byPart.has(part)) byPart.set(part, []);
      byPart.get(part).push(take);
    }
    const all = byPart.get('').length, going = [];
    const lists = [...byPart].filter(([part, list]) => list.length >= 3 && !(part && list.length === all));
    let patterns = [], base;
    for (const [part, list] of lists) {   // the whole class comes first and sets the odds
      const { found, odds, accuracy } = scan(part, list, lists.length - 1, base);
      base ||= odds;
      patterns.push(...found);
      if (accuracy >= 0.9) going.push({ part, total: list.length, percent: Math.round(accuracy * 100) });
    }
    const overlaps = (left, right) => left.kind === right.kind && left.habit === right.habit &&
      (left.habit || (left.from <= right.to && right.from <= left.to));
    // Say it once: name the section when one section accounts for a class pattern, otherwise
    // keep the class pattern and drop sections that aren't clearly worse than the class.
    patterns = patterns.filter(item => {
      const twins = patterns.filter(other => other !== item && overlaps(item, other));
      if (!item.part) return !twins.some(section => [...item.students].every(id => section.students.has(id)));
      const whole = twins.find(other => !other.part);
      return !whole || [...whole.students].every(id => item.students.has(id)) || item.ratio >= whole.ratio + 0.2;
    });
    // Most students first: rehearsal time spent on 6 of 14 helps more than on 3 of 3.
    patterns.sort((left, right) => right.students.size - left.students.size || right.ratio - left.ratio ||
      (left.from ?? 0) - (right.from ?? 0));
    return { patterns, going };
  }

  const isVocal = part => /\b(soprano|alto|tenor|bass|voice|choir)\b/i.test(part) &&
    !/sax|clarinet|trombone|guitar|drum|double|electric/i.test(part);

  function describe(item) {
    const vocal = isVocal(item.part);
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

  // What a pattern says, and what to try in rehearsal.
  function explain(item) {
    const vocal = isVocal(item.part), did = vocal ? 'sang' : 'played';
    if (item.habit) return {
      rush: ['rushed through much of the piece', 'Practice it with a metronome at a slower tempo, then speed up.'],
      drag: ['fell behind the beat through much of the piece', 'Practice it with a metronome and keep up with the click.'],
      pitch: ['had wrong notes spread across the piece, not in one spot', vocal
        ? 'Review the scale on solfege, then sing the piece slowly.'
        : 'Check fingerings and the key signature, then play the piece slowly.'],
    }[item.kind];
    if (item.way === 'low' || item.way === 'high') {
      return [`${did} the same note a half step ${item.way}`, 'Point out the key signature or accidental here, then repeat it slowly.'];
    }
    if (item.way === 'octave') return [`${did} in the wrong octave`, 'Show where the notes sit on the staff, then repeat the passage.'];
    if (item.kind === 'timing' && item.way && !item.first) {
      return [`came in ${item.way} on the same note`, describe({ kind: 'timing' })[1]];
    }
    return describe({ part: item.part, kind: item.kind === 'timing' && item.way ? item.way : item.kind });
  }

  function report(data, escape) {
    const { submitted, used, patterns, going, review } = data;
    const section = part => escape(part || 'Whole class');
    const row = item => {
      const [what, tip] = explain(item);
      const where = item.habit ? `${section(item.part)} · Whole piece` :
        `<button type="button" class="hwi-link" data-part="${escape(item.part)}" data-bar="${item.from}">${section(item.part)} · ` +
        `${item.from === item.to ? 'Measure ' + item.from : `Measures ${item.from}–${item.to}`}</button>`;
      return `<li>${where}<div>${item.students.size} of ${item.total} ${what}.</div><div class="muted">${tip}</div></li>`;
    };
    const top = patterns.slice(0, 3), others = patterns.slice(3);
    const message = !submitted ? 'No students have turned this in yet.' :
      used < 3 ? 'Group suggestions need at least three usable submissions.' :
      'No mistake was shared by enough students to call it a pattern. Breakdown shows every measure.';
    return `<h4>Rehearsal priorities</h4>
      <div class="small muted">${submitted} submitted · ${used} included · Latest reliable try per student</div>
      ${top.length ? `<ol>${top.map(row).join('')}</ol>` : `<p>${message}</p>`}
      ${others.length ? `<details><summary>More patterns (${others.length})</summary><ul>${others.map(row).join('')}</ul></details>` : ''}
      ${going.length ? `<details><summary>What’s going well (${going.length})</summary>
        <ul>${going.map(item => `<li>${section(item.part)} · ${item.percent}% of notes accurate (${item.total} students)</li>`).join('')}</ul></details>` : ''}
      ${review.size ? `<details><summary>Needs review</summary>
        <p>Excluded tries (grades unchanged):</p>
        ${Array.from(review, ([reason, count]) => `<div>${reason}: ${count}</div>`).join('')}</details>` : ''}`;
  }

  window.HWT_INSIGHTS = { analyze, describe, report };
})();
