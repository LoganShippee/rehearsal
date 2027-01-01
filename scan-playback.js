'use strict';
/* Rehearsal Scan & Fix — Playback Score Bridge (matches web/score.js spParse / spPerformance).
   Loaded right before web/scan-model.js in SCAN_FIX_FILES. */

function sfDetectModesFallback(M, E) {
  let i = 0;
  while (i < M.length) {
    let j = i;
    while (j + 1 < M.length && M[j + 1].fifths === M[i].fifths) j++;
    const fileMode = M[i].modeGiven ? M[i].mode : null;
    let mode = fileMode;
    if (!mode) {
      const maj = (((M[i].fifths || 0) * 7) % 12 + 12) % 12;
      const min = (maj + 9) % 12;
      const lt = (min + 11) % 12;
      const ev = E.filter(e => e.m >= i && e.m <= j);
      const w = new Array(12).fill(0);
      let tot = 0;
      for (const e of ev) { w[((e.midi % 12) + 12) % 12] += e.dur; tot += e.dur; }
      const lowAt = q => {
        const at = ev.filter(e => Math.abs(e.q - q) < 1e-6);
        return at.length ? ((Math.min(...at.map(e => e.midi)) % 12) + 12) % 12 : -1;
      };
      const q0 = ev.length ? Math.min(...ev.map(e => e.q)) : 0;
      const q1 = ev.length ? Math.max(...ev.map(e => e.q)) : 0;
      let score = 0;
      if (tot && w[lt] / tot > 0.015) score += 2;
      if (w[min] > w[maj]) score += 1; else score -= 1;
      const f = lowAt(q0), l = lowAt(q1);
      if (f === min) score += 1; if (f === maj) score -= 1;
      if (l === min) score += 1.5; if (l === maj) score -= 1.5;
      mode = score >= 2 ? 'minor' : 'major';
    }
    for (let k = i; k <= j; k++) M[k].mode = mode;
    i = j + 1;
  }
}

function _sfOrdinal(n) {
  const v = Math.round(Number(n) || 0);
  if (v === 1) return '1st';
  if (v === 2) return '2nd';
  if (v === 3) return '3rd';
  return v + 'th';
}

function sfParsePlaybackDirection(text) {
  const s = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
  if (!s) return null;

  const out = {};
  const ord = (tok) => {
    const k = String(tok || '').toLowerCase();
    const map = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6 };
    if (map[k]) return map[k];
    const m = k.match(/^(\d{1,2})(?:st|nd|rd|th)$/);
    const n = m ? Number(m[1]) : 0;
    return n >= 1 && n <= 12 ? n : 0;
  };

  // Repeat counts: "repeat 4 times", "play 4 times", "sing 4 times", "4 times", "repeat 4x", "(4x)", "4x", "4×"
  const repM = s.match(/(?:^|[^\w])(?:(?:repeat|play|sing)\s+)?(\d{1,2})\s*(?:x|×|times)(?=$|[^\w])/i);
  if (repM) {
    const n = Number(repM[1]);
    if (n >= 2 && n <= 12) out.repeatTimes = n;
  }

  // Per-pass voice rules (specific ordinal/list rules checked BEFORE reset phrases)
  const oPat = '(?:1st|first|2nd|second|3rd|third|4th|fourth|5th|fifth|6th|sixth|\\d{1,2}(?:st|nd|rd|th))';
  let m;
  if (/\btacet\s+(?:1st|first)\s*(?:&|and|,)\s*(?:2nd|second)(?:\s+times?)?(?=$|[^\w])/i.test(s)) {
    out.fromPass = 3;
  } else if (/\btacet\s+(?:1st|first)(?:\s+time)?(?=$|[^\w])/i.test(s)) {
    out.fromPass = 2;
  } else if ((m = s.match(new RegExp(`(?:^|[^\\w])(?:from\\s+)?(${oPat})\\s+time\\s*(?:\\+|on\\b|onwards?\\b)`, 'i'))) && ord(m[1]) >= 2) {
    out.fromPass = ord(m[1]);
  } else if ((m = s.match(new RegExp(`\\bfrom\\s+(${oPat})(?:\\s+time)?\\b`, 'i'))) && ord(m[1]) >= 2) {
    out.fromPass = ord(m[1]);
  } else if ((m = s.match(new RegExp(`\\b(${oPat})\\s+time\\s*[:,-]?\\s*all(?:\\s+voices)?\\b`, 'i'))) && ord(m[1]) >= 2) {
    out.fromPass = ord(m[1]);
  } else if ((m = s.match(new RegExp(`\\ball(?:\\s+voices)?\\s+(?:on\\s+(?:the\\s+)?)?(${oPat})(?:\\s+time)?\\b`, 'i'))) && ord(m[1]) >= 2) {
    out.fromPass = ord(m[1]);
  } else if ((m = s.match(/(?:^|[^\w])(?:(?:play|sing)\s+)?(?:on\s+(?:pass(?:es)?\s+)?|pass(?:es)?\s+)(\d{1,2}(?:\s*(?:,|&|and)\s*\d{1,2})+)(?=$|[^\w])/i))) {
    const nums = Array.from(new Set(m[1].split(/\s*(?:,|&|and)\s*/i).map(Number).filter(n => n >= 1 && n <= 12))).sort((a, b) => a - b);
    if (nums.length) out.passes = nums;
  } else if (/\b(?:time|times|pass|passes|play|sing)\b/i.test(s) && (m = s.match(new RegExp(`\\b(${oPat}(?:\\s*(?:,|&|and)\\s*${oPat})+)\\b`, 'i')))) {
    const nums = Array.from(new Set(m[1].split(/\s*(?:,|&|and)\s*/i).map(ord).filter(n => n >= 1 && n <= 12))).sort((a, b) => a - b);
    if (nums.length >= 2) out.passes = nums;
  } else if ((m = s.match(new RegExp(`\\b(${oPat})\\s+time\\s+only\\b`, 'i'))) && ord(m[1]) >= 1) {
    out.passes = [ord(m[1])];
  } else if (/\bon\s+(?:the\s+)?repeat\b/i.test(s)) {
    out.passes = [2];
  } else if (/\b(?:all\s+voices|both\s+times|every\s+time|all\s+times|tutti)\b/i.test(s)) {
    out.resetPasses = true;
  }

  return Object.keys(out).length ? out : null;
}

function sfBuildPassRules(measures, partPassCues) {
  const nM = measures.length;
  const spans = [];
  let start = 0;
  for (let i = 0; i < nM; i++) {
    const m = measures[i];
    if (m.repFwd) start = i;
    if (m.repBack >= 2) {
      spans.push([start, i]);
      start = i + 1;
    } else if (m.ending && !(measures[i + 1] && measures[i + 1].ending) && spans.length && spans[spans.length - 1][1] >= start - 1) {
      start = i + 1;
    }
  }
  return (partPassCues || []).map((cues) => {
    const eff = new Array(nM).fill(null);
    if (!cues) return eff;
    for (const [s, e] of spans) {
      let active = null;
      for (let mi = s; mi <= e; mi++) {
        const cue = cues[mi];
        if (cue) {
          if (cue.resetPasses) active = null;
          else if (cue.passes) active = { passes: cue.passes.slice() };
          else if (cue.fromPass) active = { fromPass: cue.fromPass };
        }
        eff[mi] = active;
      }
    }
    return eff;
  });
}

function _sfPassAllowed(passRules, part, w, pass) {
  const rule = passRules && passRules[part] && passRules[part][w];
  if (!rule) return true;
  if (Array.isArray(rule.passes)) return rule.passes.includes(pass);
  if (rule.fromPass) return pass >= rule.fromPass;
  return true;
}

function sfUnrollPasses(M) {
  const out = [];
  let i = 0, start = 0, pass = 1, guard = 0;
  const done = new Set();
  while (i < M.length && guard++ < 20000) {
    const m = M[i];
    if (m.repFwd && i !== start) { start = i; pass = 1; }
    const plays = !m.ending || m.ending.includes(pass);
    if (plays) out.push({ w: i, pass });
    if (m.repBack >= 2 && !done.has(i)) {
      if (pass < m.repBack) { pass++; i = start; continue; }
      done.add(i);
      start = i + 1;
      if (!M[i + 1]?.ending) pass = 1;
    } else if (m.ending && !M[i + 1]?.ending) {
      start = i + 1;
      pass = 1;
    }
    i++;
  }
  return out;
}

function sfUnrollFallback(M) {
  return sfUnrollPasses(M).map(x => x.w);
}

function sfPerformanceFallback(sc) {
  const M = sc.measures;
  const order = sfUnrollPasses(M);
  const passRules = sc.passRules || [];
  const byM = M.map(() => []);
  for (const e of sc.events) (byM[e.m] || (byM[e.m] = [])).push(e);
  const byMSpoken = M.map(() => []);
  for (const se of sc.spokenEvents || []) (byMSpoken[se.m] || (byMSpoken[se.m] = [])).push(se);
  const perf = [], pevents = [], pspokenEvents = [], pbeats = [], ptempos = [];
  let q = 0;
  order.forEach(({ w, pass }, k) => {
    const m = M[w];
    const off = q - m.start;
    perf.push({ w, start: q, len: m.len, pass });
    for (const e of byM[w] || []) {
      if (!_sfPassAllowed(passRules, e.part, w, pass)) continue;
      pevents.push(Object.assign({}, e, { q: e.q + off, pm: k }));
    }
    for (const se of byMSpoken[w] || []) {
      if (!_sfPassAllowed(passRules, se.part, w, pass)) continue;
      pspokenEvents.push(Object.assign({}, se, { q: se.q + off, pm: k }));
    }
    for (const b of sc.beats) {
      if (b.q >= m.start - 1e-9 && b.q < m.start + m.len - 1e-9) pbeats.push(Object.assign({}, b, { q: b.q + off }));
    }
    for (const t of sc.tempos) {
      if (t.q >= m.start - 1e-9 && t.q < m.start + m.len - 1e-9) ptempos.push(Object.assign({}, t, { q: t.q + off }));
    }
    q += m.len;
  });
  if (!ptempos.length || ptempos[0].q > 0) ptempos.unshift({ q: 0, bpm: (sc.tempos[0] && sc.tempos[0].bpm) || 100 });
  Object.assign(sc, {
    perf,
    pevents,
    pspokenEvents,
    pbeats,
    ptempos,
    ptotal: q,
    hasRepeats: order.length !== M.length || order.some(({ w }, k) => w !== k)
  });
}

function sfModelToPlaybackScore(model) {
  const parts = (model.parts || []).map((p, i) => ({
    id: p.id || ('P' + (i + 1)),
    name: p.name || ('Part ' + (i + 1))
  }));
  const staves = (model.parts || []).map(p => p.staves || 1);
  const measures = [];
  const events = [];
  const spokenEvents = [];
  const tempos = [];
  const measureRepeatTimes = {};
  const partPassCues = parts.map(() => []);

  const measureMaxAll = [];
  for (const p of model.parts || []) {
    (p.measures || []).forEach((m, mi) => {
      let mx = measureMaxAll[mi] || 0;
      for (const e of m.entries || []) {
        if (e.isGrace) continue;
        if (e.kind !== 'note' && e.kind !== 'rest' && e.kind !== 'forward') continue;
        const endQ = (e.onsetQ || 0) + (e.durationQ || 0);
        if (endQ > mx) mx = endQ;
      }
      measureMaxAll[mi] = mx;
    });
  }

  (model.parts || []).forEach((part, pi) => {
    let q = 0;
    let ending = null;
    const open = {};
    const openSpoken = {};

    (part.measures || []).forEach((m, mi) => {
      const mStart = (pi === 0 || !measures[mi]) ? q : measures[mi].start;
      let maxPos = 0;

      if (pi === 0 && m.tempos && m.tempos.length) {
        for (const t of m.tempos) {
          if (t.bpm > 0) tempos.push({ q: mStart + t.onsetQ, bpm: t.bpm });
        }
      }

      for (const e of m.entries || []) {
        if (e.kind === 'other' && e.tag === 'direction') {
          const cue = sfParsePlaybackDirection(sfGetDirectionText(e));
          if (cue) {
            if (pi === 0 && cue.repeatTimes >= 2) measureRepeatTimes[mi] = cue.repeatTimes;
            if (cue.passes || cue.fromPass || cue.resetPasses) {
              partPassCues[pi][mi] = cue.resetPasses
                ? { resetPasses: true }
                : (cue.passes ? { passes: cue.passes.slice() } : { fromPass: cue.fromPass });
            }
          }
          continue;
        }
        if (e.kind === 'forward') {
          maxPos = Math.max(maxPos, e.onsetQ + e.durationQ);
          continue;
        }
        if (e.kind !== 'note' && e.kind !== 'rest') continue;
        if (e.isGrace) continue;
        const endQ = e.onsetQ + e.durationQ;
        if (endQ > maxPos) maxPos = endQ;

        if (e.isRest || e.isCue) continue;
        if (e.spoken) {
          const voice = e.voice || '1';
          const staff = e.staff || 1;
          const at = mStart + e.onsetQ;
          const ties = e.ties || [];
          const sk = `${voice}:${staff}`;
          const prevSp = openSpoken[sk];
          if (ties.includes('stop') && prevSp && Math.abs(prevSp.q + prevSp.dur - at) < 1e-3) {
            prevSp.dur += e.durationQ;
            if (!ties.includes('start')) delete openSpoken[sk];
            continue;
          }
          if (e.isChord && spokenEvents.some(se => se.part === pi && se.voice === voice && se.staff === staff && Math.abs(se.q - at) < 1e-3)) {
            continue;
          }
          const se = {
            part: pi,
            voice,
            staff,
            q: at,
            dur: e.durationQ,
            m: mi,
            noteId: e.id
          };
          spokenEvents.push(se);
          if (ties.includes('start')) openSpoken[sk] = se;
          else delete openSpoken[sk];
          continue;
        }
        if (e.soundingMidi === null || e.soundingMidi === undefined) continue;
        const midi = Math.round(e.soundingMidi);
        const at = mStart + e.onsetQ;
        const ties = e.ties || [];
        const prev = open[midi];
        if (ties.includes('stop') && prev && Math.abs(prev.q + prev.dur - at) < 1e-3) {
          prev.dur += e.durationQ;
          if (!ties.includes('start')) delete open[midi];
          continue;
        }
        const ev = {
          part: pi,
          voice: e.voice || '1',
          midi,
          q: at,
          dur: e.durationQ,
          m: mi,
          noteId: e.id
        };
        events.push(ev);
        if (ties.includes('start')) open[midi] = ev;
        else delete open[midi];
      }

      if (pi === 0) {
        const beats = (m.time && m.time.beats) || 4;
        const bt = (m.time && m.time.beatType) || 4;
        const nominal = beats * 4 / bt;
        // A scan may recognize a volta or repeat on only one of the staves.
        const roadmaps = model.parts.map(p => p.measures?.[mi]?.repeats).filter(Boolean);
        const bracket = roadmaps.find(rp => rp.ending?.length);
        const rp = {
          fwd: roadmaps.some(r => r.fwd),
          back: Math.max(0, ...roadmaps.map(r => r.back || 0)),
          ending: bracket?.ending,
          endClose: roadmaps.some(r => r.endClose)
        };
        if (m._endingExplicit && !rp.ending) ending = null;
        if (rp.ending) ending = rp.ending;
        let repBack = rp.back || 0;
        if (repBack >= 2 && measureRepeatTimes[mi] >= 2) repBack = measureRepeatTimes[mi];
        const p0Max = maxPos;
        const allMax = measureMaxAll[mi] || 0;
        const effLen = Math.max(p0Max, Math.min(allMax, nominal));
        measures[mi] = {
          start: mStart,
          len: effLen > 1e-6 ? effLen : nominal,
          num: m.number || String(mi + 1),
          beats,
          bt,
          fifths: (m.key && m.key.fifths) || 0,
          mode: (m.key && m.key.mode) || 'major',
          modeGiven: !!(m.key && m.key.modeGiven),
          repFwd: !!rp.fwd,
          repBack,
          ending: rp.ending || ending
        };
        if (rp.endClose) ending = null;
      }
      q = mStart + (measures[mi] ? measures[mi].len : maxPos);
    });
  });

  events.sort((a, b) => a.q - b.q);
  spokenEvents.sort((a, b) => a.q - b.q);

  const lines = [];
  parts.forEach((p, pi) => {
    const acc = staves[pi] > 1 || /accomp|organ|guitar|harp|synth|celest|bass guitar|drum/i.test(p.name);
    const evs = events.filter(e => e.part === pi);
    const spks = spokenEvents.filter(e => e.part === pi);
    const allEvs = evs.concat(spks);
    const counts = {};
    allEvs.forEach(e => { counts[e.voice] = (counts[e.voice] || 0) + 1; });
    const vs = Object.keys(counts).filter(v => counts[v] > allEvs.length * 0.1).sort();
    if (!acc && vs.length >= 2) {
      const names = p.name.split(/\s*(?:\/|&|,|\band\b)\s*/i).filter(Boolean);
      vs.forEach((v, k) => lines.push({
        part: pi,
        voice: v,
        acc: false,
        name: names.length === vs.length ? names[k] : `${p.name} ${k === 0 ? 'upper' : k === vs.length - 1 ? 'lower' : k + 1}`
      }));
      allEvs.forEach(e => {
        const k = vs.indexOf(e.voice);
        e.line = lines.length - vs.length + (k < 0 ? 0 : k);
      });
    } else {
      lines.push({ part: pi, voice: null, acc, name: p.name });
      allEvs.forEach(e => { e.line = lines.length - 1; });
    }
  });
  parts.forEach((p, pi) => { p.acc = lines.some(l => l.part === pi && l.acc); });

  if (!tempos.length || tempos[0].q > 0) {
    tempos.unshift({ q: 0, bpm: (tempos[0] && tempos[0].bpm) || 100 });
  }

  const beatList = [];
  for (const m of measures) {
    const compound = m.bt === 8 && m.beats % 3 === 0 && m.beats > 3;
    const bu = compound ? 1.5 : 4 / m.bt;
    for (let k = 0, x = m.start; x < m.start + m.len - 1e-6; k++, x += bu) {
      beatList.push({ q: x, accent: k === 0 });
    }
  }
  const total = measures.length ? measures[measures.length - 1].start + measures[measures.length - 1].len : 0;

  if (typeof spDetectModes === 'function') spDetectModes(measures, events);
  else sfDetectModesFallback(measures, events);

  const passRules = sfBuildPassRules(measures, partPassCues);
  const sc = { parts, lines, measures, events, spokenEvents, tempos, beats: beatList, total, passRules };
  if (typeof spPerformance === 'function') spPerformance(sc);
  else sfPerformanceFallback(sc);

  return sc;
}
