'use strict';

// Tuplet auto-repair, manual tuplet conversion, and phantom overflow <forward> cleanup
// extracted from web/scan-model.js. Loaded before web/scan-model.js via SCAN_FIX_FILES.

// ---------- Tuplet Auto-Repair (measure-fill driven) ----------
// Scanners routinely swap duplet/triplet/plain groupings (a printed duplet
// becomes a "triplet", a bare run of eighths is really duplet pairs). For each
// voice whose bar does not add up, try relabelling each equal-note run as
// plain, duplet pairs, or triplet triples, and accept a relabelling only when
// the voice then fills the bar exactly. Nothing is guessed from one bar alone:
// the time signature is the proof. Changes are logged in model.autoRepairs.

function sfTupletPlainQ(entry) {
  const base = SF_TYPE_TO_Q[entry.type];
  if (!base) return null;
  let q = base;
  for (let d = 0; d < (entry.dots || 0); d++) q *= 1.5;
  return q;
}

function sfSetEntryTupletNotation(entry, kind) {
  let xml = (entry.extraXml || '').replace(/<tuplet\b[^>]*\/>|<tuplet\b[^>]*>[\s\S]*?<\/tuplet>/g, '');
  xml = xml.replace(/<notations>\s*<\/notations>/g, '');
  if (kind === 'start' || kind === 'stop') {
    const tag = kind === 'start'
      ? '<tuplet number="1" type="start" show-number="actual"/>'
      : '<tuplet number="1" type="stop"/>';
    if (/<\/notations>/.test(xml)) xml = xml.replace(/<\/notations>/, `${tag}</notations>`);
    else xml += `<notations>${tag}</notations>`;
  }
  entry.extraXml = xml;
}

function sfExtractBeam1Spans(anchors) {
  const spans = [];
  let open = null;
  anchors.forEach((x, idx) => {
    const xml = String(x.anchor.extraXml || '');
    for (const m of xml.matchAll(/<beam\b[^>]*\bnumber="1"[^>]*>\s*(begin|continue|end)\s*<\/beam>/gi)) {
      const val = m[1].toLowerCase();
      if (val === 'begin') open = idx;
      else if (val === 'end' && open != null) {
        spans.push([open, idx]);
        open = null;
      }
    }
  });
  return spans;
}

function sfFindMarkedTupletSpan(anchors, targetIdx) {
  const stack = [];
  let match = null;
  anchors.forEach((x, idx) => {
    const xml = String(x.anchor.extraXml || '');
    for (const m of xml.matchAll(/<tuplet\b[^>]*\btype="(start|stop)"[^>]*\/?>/gi)) {
      if (m[1].toLowerCase() === 'start') {
        stack.push(idx);
      } else if (m[1].toLowerCase() === 'stop' && stack.length) {
        const s = stack.pop();
        if (s <= targetIdx && targetIdx <= idx) {
          if (!match || (idx - s) < (match[1] - match[0])) match = [s, idx];
        }
      }
    }
  });
  return match;
}

function sfCollectStreamAnchors(measure, filterStaff, filterVoice) {
  const groups = {};
  for (const e of measure.entries || []) {
    if (e.isGrace) continue;
    if (e.kind !== 'note' && e.kind !== 'rest') continue;
    const st = e.staff || 1;
    const v = e.voice || '1';
    if (filterStaff != null && st !== filterStaff) continue;
    if (filterVoice != null && v !== filterVoice) continue;
    const key = `${st}:${v}`;
    const g = groups[key] || (groups[key] = []);
    if (e.isChord) {
      if (g.length) g[g.length - 1].chords.push(e);
    } else {
      g.push({ anchor: e, chords: [] });
    }
  }
  return groups;
}

// The scanner often keeps marking triplets after the real one ends (four notes marked, not
// three). Counting in threes from the start of the run, each three may stay a triplet or be
// plain, and the one or two left over are plain. tms: the run's time modifications.
function sfTripletTrims(tms) {
  const n = tms.length;
  if (n === 3 || n > 12 || !tms.every(t => t && t.actualNotes === 3 && t.normalNotes === 2)) return [];
  if (n < 3) return [{ groups: [], assign: tms.map(() => null) }];
  const threes = Math.floor(n / 3);
  const out = [];
  for (let keep = 1; keep < 1 << threes; keep++) {
    const groups = [];
    for (let t = 0; t < threes; t++) if ((keep >> t) & 1) groups.push([t * 3, t * 3 + 2]);
    out.push({ groups, assign: tms.map((_, i) => groups.some(g => i >= g[0] && i <= g[1]) ? { actualNotes: 3, normalNotes: 2 } : null) });
  }
  return out;
}

// Gaps often name no voice. One belongs to the note before it, or the note after it when it
// opens a voice.
function sfGapNeighbor(entries, i) {
  for (const step of [-1, 1]) {
    for (let j = i + step; entries[j] && entries[j].kind !== 'backup'; j += step) {
      if (entries[j].kind === 'note' || entries[j].kind === 'rest') return entries[j];
    }
  }
  return null;
}

// The scanner lines a second voice's entrance up with a note in the first voice. When a tuplet
// repair moves that note, the entrance goes with it. group: the repaired voice, whose onsets
// are still the old ones.
function sfMoveOpeningGaps(m, group, expectedQ) {
  const moved = [];
  let now = 0;
  for (const { anchor } of group.anchors) {
    if (Math.abs(anchor.onsetQ - now) > 0.001) moved.push({ was: anchor.onsetQ, now });
    now += anchor.durationQ || 0;
  }
  m.entries.forEach((gap, i) => {
    if (gap.kind !== 'forward' || gap.voice || !m.entries[i - 1] || m.entries[i - 1].kind !== 'backup' || m.entries[i - 1].targetDivs) return;
    const next = sfGapNeighbor(m.entries, i);
    if (!next || (next.staff || 1) !== group.staff || (next.voice || '1') === group.voice) return;
    const gapQ = gap.durationDivs / m.divisions;
    const hit = moved.find(x => Math.abs(x.was - gapQ) < 0.001);
    let restQ = 0;
    for (let j = i + 1; m.entries[j] && m.entries[j].kind !== 'backup'; j++) {
      const e = m.entries[j];
      if (!e.isChord && !e.isGrace && e.durationDivs > 0) restQ += e.durationDivs / m.divisions;
    }
    if (!hit || Math.abs(gapQ + restQ - expectedQ) < 0.001 || hit.now + restQ > expectedQ + 0.001) return;
    const divs = hit.now * m.divisions;
    if (Math.abs(divs - Math.round(divs)) < 1e-6) gap.durationDivs = Math.round(divs);
  });
}

// The gaps the scanner left after notes of one voice.
function sfVoiceGaps(measure, staff, voice) {
  const gaps = [];
  let mine = false;
  for (const e of measure.entries || []) {
    if (e.kind === 'backup') mine = false;
    else if (e.kind === 'forward') { if (mine && e.durationDivs > 0) gaps.push(e); }
    else if ((e.kind === 'note' || e.kind === 'rest') && !e.isGrace) mine = (e.staff || 1) === staff && (e.voice || '1') === voice;
  }
  return gaps;
}

function sfAutoFixTuplets(model) {
  if (!model || !Array.isArray(model.parts)) return 0;
  model.autoRepairs = model.autoRepairs || [];
  let totalFixed = 0;

  for (let pi = 0; pi < model.parts.length; pi++) {
    const part = model.parts[pi];
    const measures = part.measures || [];
    for (let mi = 0; mi < measures.length; mi++) {
      const m = measures[mi];
      if (!m || mi === 0 || m.implicit || String(m.number) === '0') continue;
      const beats = (m.time && m.time.beats) || 4;
      const bt = (m.time && m.time.beatType) || 4;
      const expectedQ = beats * 4 / bt;

      // Group anchors (non-chord notes/rests) per (staff, voice), keeping
      // each anchor's chord notes attached.
      const voiceGroups = {};
      const gapQ = {};
      for (const [i, e] of (m.entries || []).entries()) {
        if (e.isGrace) continue;
        if (e.kind === 'forward' && e.durationDivs > 0) {
          const near = e.voice ? e : sfGapNeighbor(m.entries, i) || e;
          const key = `${near.staff || 1}:${near.voice || '1'}`;
          gapQ[key] = (gapQ[key] || 0) + e.durationDivs / (m.divisions || 1);
        }
        if (e.kind !== 'note' && e.kind !== 'rest') continue;
        const st = e.staff || 1;
        const v = e.voice || '1';
        const key = `${st}:${v}`;
        const g = voiceGroups[key] || (voiceGroups[key] = { staff: st, voice: v, anchors: [] });
        if (e.isChord) {
          if (g.anchors.length) g.anchors[g.anchors.length - 1].chords.push(e);
        } else {
          g.anchors.push({ anchor: e, chords: [], plainQ: sfTupletPlainQ(e) });
        }
      }

      let measureFixed = 0;
      const convertedAnchors = new Set();
      for (const gk of Object.keys(voiceGroups)) {
        const g = voiceGroups[gk];
        const anchors = g.anchors;
        if (!anchors.length) continue;
        if (anchors.length === 1 && (anchors[0].anchor.measureRest ||
            (anchors[0].anchor.kind === 'rest' && anchors[0].anchor.type === 'whole'))) continue;
        const sumQ = anchors.reduce((acc, x) => acc + (x.anchor.durationQ || 0), 0);
        if (Math.abs(sumQ - expectedQ) < 0.001) continue;
        // Short because of a gap, not a misread tuplet, unless the gap is just the time an
        // extra "triplet" note lost. A gap of whole triplet notes means notes the scanner
        // missed. Only a sliver, not a whole number of them, shows that plain notes were
        // marked as triplets. Then only trimming is tried, and the gaps go.
        const isTriplet = x => { const t = x.anchor.timeModification; return !!t && t.actualNotes === 3 && t.normalNotes === 2; };
        const firstTriplet = anchors.find(isTriplet);
        const from = anchors.indexOf(firstTriplet);
        const span = sfFindMarkedTupletSpan(anchors, from);
        const longRun = !!span && span[0] === from && span[1] === from + 2 && anchors.slice(from, from + 4).filter(isTriplet).length === 4;
        const gaps = longRun ? sfVoiceGaps(m, g.staff, g.voice) : [];
        const sliver = gaps.some(e => {
          const k = e.durationDivs / firstTriplet.anchor.durationDivs;
          return Math.abs(k - Math.round(k)) > 0.01;
        });
        // One lone "triplet" note can't be a triplet, so a gap of just the time it lost is its own.
        const lone = anchors.filter((x, i) => isTriplet(x) && x.plainQ != null &&
          !(anchors[i - 1] && isTriplet(anchors[i - 1])) && !(anchors[i + 1] && isTriplet(anchors[i + 1])));
        const loneLostQ = lone.reduce((q, x) => q + x.plainQ - (x.anchor.durationQ || 0), 0);
        const loneGap = lone.length > 0 && Math.abs(loneLostQ - gapQ[gk]) < 0.001;
        if (!sliver && !loneGap && gapQ[gk] && Math.abs(sumQ + gapQ[gk] - expectedQ) < 0.001) continue;

        // Segments: consecutive anchors sharing one time-modification and
        // one written value (type+dots). Each segment may be relabelled as
        // plain, duplet pairs, or triplet triples as a whole.
        const tmKey = e => {
          const tm = e.timeModification;
          return tm ? `${tm.actualNotes}/${tm.normalNotes}` : '-';
        };
        const segments = [];
        for (const x of anchors) {
          const key = `${tmKey(x.anchor)}|${x.anchor.type || ''}|${x.anchor.dots || 0}`;
          const last = segments[segments.length - 1];
          if (last && last.key === key) last.items.push(x);
          else segments.push({ key, items: [x] });
        }
        const DUPLET = { actualNotes: 2, normalNotes: 3 };
        const TRIPLET = { actualNotes: 3, normalNotes: 2 };
        // A duplet squeezes two notes into the time of three, so it belongs in 6/8, 9/8 and 12/8.
        // In 4/4 a short bar means a note was misread or missed: leave it to be flagged.
        const dupletFits = bt === 8 && beats % 3 === 0;
        for (const seg of segments) {
          const n = seg.items.length;
          const cur = seg.items.map(x => x.anchor.timeModification ? { ...x.anchor.timeModification } : null);
          const opts = [];
          const seen = new Set();
          const addOpt = (assign, groups) => {
            const sig = assign.map(t => t ? `${t.actualNotes}/${t.normalNotes}` : '-').join(',');
            if (seen.has(sig)) return;
            seen.add(sig);
            opts.push({ assign, groups });
          };
          addOpt(cur, []);
          if (sliver) {
            if (seg.items.every(x => isTriplet(x) && x.plainQ != null)) {
              for (const o of sfTripletTrims(cur)) if (o.assign[0] || n < 3) addOpt(o.assign, o.groups);
              if (n === 3 && seg.items[0] !== firstTriplet) addOpt(cur.map(() => null), []);
            }
          } else if (seg.items.every(x => x.plainQ != null)) {
            addOpt(seg.items.map(() => null), []);
            if (dupletFits && n % 2 === 0) {
              const groups = [];
              for (let i = 0; i < n; i += 2) groups.push([i, i + 1]);
              addOpt(seg.items.map(() => ({ ...DUPLET })), groups);
            }
            if (n % 3 === 0) {
              const groups = [];
              for (let i = 0; i < n; i += 3) groups.push([i, i + 2]);
              addOpt(seg.items.map(() => ({ ...TRIPLET })), groups);
            }
            // Time missing in whole triplet notes may be notes the scanner lost, so that bar
            // is left short and flagged.
            const lost = (expectedQ - sumQ) / (seg.items[0].plainQ * 2 / 3);
            if (Math.abs(lost - Math.round(lost)) > 0.01) for (const o of sfTripletTrims(cur)) addOpt(o.assign, o.groups);
            // Mixed tilings (plain segments only): cover the segment with
            // plain singles, duplet pairs and triplet triples in any
            // combination (a printed bar often mixes plain pairs with one
            // duplet pair in a single run). Already-marked tuplet runs are
            // relabelled whole-segment only, never partially.
            if (n <= 8 && cur.every(t => t === null)) {
              const rec = (pos, assign, groups) => {
                if (pos === n) { addOpt(assign.slice(), groups.slice()); return; }
                rec(pos + 1, [...assign, null], groups);
                if (dupletFits && pos + 1 < n) rec(pos + 2, [...assign, { ...DUPLET }, { ...DUPLET }], [...groups, [pos, pos + 1]]);
                if (pos + 2 < n) rec(pos + 3, [...assign, { ...TRIPLET }, { ...TRIPLET }, { ...TRIPLET }], [...groups, [pos, pos + 2]]);
              };
              rec(0, [], []);
            }
          }
          seg.options = opts;
          seg.current = cur;
        }

        let combos = 1;
        for (const seg of segments) combos *= seg.options.length;
        if (combos > 4096) continue;

        // Search for a relabelling that fills the bar exactly, preferring
        // the fewest changed segments, then the fewest changed notes, then
        // groups that start on a beat, then groups matching a printed beam
        // group (the scanner kept the beams even when it lost the "2").
        const beatQ = (bt === 8 && beats % 3 === 0) ? 1.5 : 4 / bt;
        const segStart = [];
        segments.reduce((acc, seg) => { segStart.push(acc); return acc + seg.items.length; }, 0);
        const beamGroups = [];
        {
          const openBeam = {};
          anchors.forEach((x, gi) => {
            for (const t of String(x.anchor.extraXml || '').matchAll(/<beam number="(\d+)">(begin|continue|end)<\/beam>/g)) {
              if (t[2] === 'begin') openBeam[t[1]] = gi;
              else if (t[2] === 'end' && openBeam[t[1]] != null) {
                beamGroups.push([openBeam[t[1]], gi]);
                delete openBeam[t[1]];
              }
            }
          });
        }
        const sigDiffers = (tm, cur) => (tm && cur)
          ? (tm.actualNotes !== cur.actualNotes || tm.normalNotes !== cur.normalNotes)
          : tm !== cur;
        let best = null;
        const choice = new Array(segments.length).fill(0);
        const search = idx => {
          if (idx === segments.length) {
            let total = 0;
            let changedSegs = 0;
            let changedNotes = 0;
            let offBeat = 0;
            let beamHit = 0;
            let invalid = false;
            let onset = 0;
            const onsets = [];
            segments.forEach((seg, si) => {
              const opt = seg.options[choice[si]];
              if (choice[si] !== 0) changedSegs++;
              seg.items.forEach((x, ai) => {
                onsets.push(onset);
                const tm = opt.assign[ai];
                if (sigDiffers(tm, seg.current[ai])) changedNotes++;
                const dq = x.plainQ != null
                  ? x.plainQ * (tm ? tm.normalNotes / tm.actualNotes : 1)
                  : (x.anchor.durationQ || 0);
                total += dq;
                onset += dq;
              });
              for (const gr of opt.groups || []) {
                let groupChanged = false;
                for (let ai = gr[0]; ai <= gr[1]; ai++) {
                  if (sigDiffers(opt.assign[ai], seg.current[ai])) groupChanged = true;
                }
                if (!groupChanged) continue;
                const gOnset = onsets[segStart[si] + gr[0]];
                if (Math.abs(gOnset / beatQ - Math.round(gOnset / beatQ)) > 0.001) offBeat++;
                const beamMatched = beamGroups.some(bg => bg[0] === segStart[si] + gr[0] && bg[1] === segStart[si] + gr[1]);
                if (beamMatched) beamHit++;
                // A brand-new tuplet group in a plain run needs printed
                // evidence: it must match a beam group exactly. Without
                // this, any short bar (e.g. a missing note) could be
                // "explained" by inventing a duplet somewhere.
                if (!beamMatched && seg.current.every(t => t === null)) invalid = true;
              }
            });
            if (!changedSegs || invalid || Math.abs(total - expectedQ) >= 0.001) return;
            // Taking the triplet off one run and leaving or putting one on a later run adds up
            // too, but the scanner's mistakes come after the real triplet, not before it.
            const first = segments.findIndex(seg => seg.items.length >= 3 && seg.current.every(t => t && t.actualNotes === 3));
            if (beatQ !== 1.5 && first >= 0 && !segments[first].options[choice[first]].assign[0] &&
              segments.some((seg, si) => si !== first && seg.options[choice[si]].assign.some(Boolean))) return;
            const beamsOffBeat = beatQ === 1.5
              ? beamGroups.filter(bg => Math.abs(onsets[bg[0]] / beatQ - Math.round(onsets[bg[0]] / beatQ)) > 0.001).length : 0;
            const rank = [beamsOffBeat, changedSegs, changedNotes, offBeat, -beamHit];
            const better = !best || rank.some((v, i) => v !== best.rank[i] && rank.slice(0, i).every((u, j) => u === best.rank[j]) && v < best.rank[i]);
            if (better) best = { rank, choice: choice.slice(), changedSegs };
            return;
          }
          for (let oi = 0; oi < segments[idx].options.length; oi++) {
            choice[idx] = oi;
            search(idx + 1);
          }
        };
        search(0);
        if (!best) continue;

        // Resolve target durations, scaling the measure's divisions once if
        // any new duration would not be a whole number of divisions.
        const targets = [];
        segments.forEach((seg, si) => {
          if (best.choice[si] === 0) return;
          const opt = seg.options[best.choice[si]];
          seg.items.forEach((x, ai) => {
            const tm = opt.assign[ai];
            const newQ = x.plainQ != null ? x.plainQ * (tm ? tm.normalNotes / tm.actualNotes : 1) : x.anchor.durationQ || 0;
            targets.push({ x, tm, newQ, groups: opt.groups, ai });
          });
        });
        let factor = 0;
        for (const f of [1, 2, 3, 4, 6, 12]) {
          if (targets.every(t => Math.abs(t.newQ * f * (m.divisions || 1) - Math.round(t.newQ * f * (m.divisions || 1))) < 1e-9)) {
            factor = f;
            break;
          }
        }
        if (!factor) continue;
        if (factor > 1) {
          m.divisions = (m.divisions || 1) * factor;
          for (const e of m.entries || []) {
            if (typeof e.durationDivs === 'number' && isFinite(e.durationDivs)) e.durationDivs *= factor;
            if (e.kind === 'backup' && typeof e.targetDivs === 'number' && isFinite(e.targetDivs)) {
              e.targetDivs = Math.round(e.targetDivs * factor);
            }
          }
        }
        const div = m.divisions || 1;
        for (const t of targets) {
          const groupOf = t.groups.find(gr => t.ai >= gr[0] && t.ai <= gr[1]);
          const notation = t.tm && groupOf ? (t.ai === groupOf[0] ? 'start' : (t.ai === groupOf[1] ? 'stop' : null)) : null;
          const all = [t.x.anchor, ...t.x.chords];
          all.forEach((e, ei) => {
            e.durationDivs = Math.round(t.newQ * div);
            e.durationQ = e.durationDivs / div;
            e.timeModification = t.tm ? { ...t.tm, normalType: (e.timeModification && e.timeModification.normalType) || null } : null;
            sfSetEntryTupletNotation(e, ei === 0 ? notation : null);
          });
          convertedAnchors.add(t.x.anchor);
        }
        if (sliver) m.entries = m.entries.filter(e => !gaps.includes(e));
        sfMoveOpeningGaps(m, g, expectedQ);
        measureFixed += best.changedSegs;
        totalFixed += best.changedSegs;
      }

      if (measureFixed > 0) {
        sfRecalcMeasureOnsets(m);
        sfSyncMeasureBackups(m);
        model.autoRepairs.push({
          kind: 'tuplet',
          measureNumber: m.number || String(mi + 1),
          partName: part.name || ('Part ' + (pi + 1)),
          detail: `Fixed ${measureFixed} tuplet group${measureFixed > 1 ? 's' : ''} so the bar adds up`
        });
      }
    }
  }

  model.autoFixedTuplets = totalFixed;
  return totalFixed;
}

// Ensure every contiguous tuplet run lacking <tuplet> tags emits explicit
// start/stop markup with show-number="actual" so OSMD draws every "2"/"3".
function sfEnsureTupletNotations(model) {
  if (!model || !Array.isArray(model.parts)) return 0;
  let fixedGroups = 0;

  for (const part of model.parts) {
    for (const m of part.measures || []) {
      if (!m || !Array.isArray(m.entries)) continue;
      const streams = sfCollectStreamAnchors(m, null, null);
      for (const gk of Object.keys(streams)) {
        const anchors = streams[gk];
        let i = 0;
        while (i < anchors.length) {
          const tm = anchors[i].anchor.timeModification;
          if (!tm || !(tm.actualNotes > 0) || !(tm.normalNotes > 0) || tm.actualNotes === tm.normalNotes) {
            i++;
            continue;
          }
          let j = i + 1;
          while (j < anchors.length) {
            const tm2 = anchors[j].anchor.timeModification;
            if (!tm2 || tm2.actualNotes !== tm.actualNotes || tm2.normalNotes !== tm.normalNotes) break;
            j++;
          }
          const run = anchors.slice(i, j);
          i = j;

          if (run.some(x => /<tuplet\b/i.test(String(x.anchor.extraXml || '')))) continue;

          const actual = tm.actualNotes;
          let groups = [];
          if (run.length >= actual && run.length % actual === 0) {
            for (let k = 0; k < run.length; k += actual) {
              groups.push([k, k + actual - 1]);
            }
          } else {
            const beams = sfExtractBeam1Spans(run);
            let pos = 0;
            const cleanCover = beams.length > 0 && beams.every(([s, e]) => {
              if (s !== pos || e - s + 1 < 2) return false;
              pos = e + 1;
              return true;
            }) && pos === run.length;
            if (cleanCover) groups = beams;
            else if (run.length >= 2) groups = [[0, run.length - 1]];
          }
          if (!groups.length) continue;

          const starts = new Set(groups.map(g => g[0]));
          const stops = new Set(groups.map(g => g[1]));
          for (let k = 0; k < run.length; k++) {
            const kind = starts.has(k) ? 'start' : (stops.has(k) ? 'stop' : null);
            sfSetEntryTupletNotation(run[k].anchor, kind);
            for (const c of run[k].chords) sfSetEntryTupletNotation(c, null);
          }
          fixedGroups += groups.length;
        }
      }
    }
  }
  return fixedGroups;
}

// Manually convert a note group to duplet (2:3), triplet (3:2), or plain ('none').
function sfSetTupletGroup(model, entryId, kind, availableIds) {
  const found = sfFindEntry(model, entryId);
  if (!found) return { ok: false, changed: false };
  const { measure, entry } = found;
  if (entry.isGrace || (entry.kind !== 'note' && entry.kind !== 'rest') || entry.measureRest) {
    return { ok: false, changed: false };
  }

  const targetTm = kind === 'duplet'
    ? { actualNotes: 2, normalNotes: 3 }
    : kind === 'triplet'
      ? { actualNotes: 3, normalNotes: 2 }
      : kind === 'none'
        ? null
        : undefined;
  if (targetTm === undefined) return { ok: false, changed: false };

  const st = entry.staff || 1;
  const v = entry.voice || '1';
  const streamMap = sfCollectStreamAnchors(measure, st, v);
  const anchors = streamMap[`${st}:${v}`] || [];
  const targetIdx = anchors.findIndex(x => x.anchor === entry || x.chords.includes(entry));
  if (targetIdx < 0) return { ok: false, changed: false };

  const targetAnchor = anchors[targetIdx].anchor;
  const curTm = targetAnchor.timeModification;
  const isSameTm = !!(curTm && targetTm && curTm.actualNotes === targetTm.actualNotes && curTm.normalNotes === targetTm.normalNotes);
  const effectiveTm = (kind === 'none' || isSameTm) ? null : targetTm;

  let gStart = -1;
  let gEnd = -1;

  if (!effectiveTm) {
    if (!curTm) return { ok: false, changed: false };
    const marked = sfFindMarkedTupletSpan(anchors, targetIdx);
    if (marked) {
      gStart = marked[0];
      gEnd = marked[1];
    } else {
      gStart = targetIdx;
      gEnd = targetIdx;
      while (gStart > 0) {
        const tm = anchors[gStart - 1].anchor.timeModification;
        if (!tm || tm.actualNotes !== curTm.actualNotes || tm.normalNotes !== curTm.normalNotes) break;
        gStart--;
      }
      while (gEnd < anchors.length - 1) {
        const tm = anchors[gEnd + 1].anchor.timeModification;
        if (!tm || tm.actualNotes !== curTm.actualNotes || tm.normalNotes !== curTm.normalNotes) break;
        gEnd++;
      }
    }
  } else {
    const N = effectiveTm.actualNotes;
    const sameVal = (a, b) => !!(a.type && a.type === b.type && (a.dots || 0) === (b.dots || 0));

    // 1. Matching <beam number="1"> span of exact length N with shared value
    const beams = sfExtractBeam1Spans(anchors);
    const beamHit = beams.find(([s, e]) => s <= targetIdx && targetIdx <= e && (e - s + 1) === N &&
      anchors.slice(s, e + 1).every(x => sameVal(x.anchor, targetAnchor)));
    if (beamHit) {
      gStart = beamHit[0];
      gEnd = beamHit[1];
    } else {
      // 2. Existing marked tuplet span of exact length N (e.g. bogus 2-note triplet -> duplet)
      const marked = sfFindMarkedTupletSpan(anchors, targetIdx);
      if (marked && (marked[1] - marked[0] + 1) === N) {
        gStart = marked[0];
        gEnd = marked[1];
      } else {
        // 3. Contiguous window of N anchors sharing type + dots around targetIdx
        const minS = Math.max(0, targetIdx - N + 1);
        const maxS = Math.min(targetIdx, anchors.length - N);
        for (let s = maxS; s >= minS; s--) {
          const slice = anchors.slice(s, s + N);
          if (slice.length === N && slice.every(x => sameVal(x.anchor, targetAnchor))) {
            gStart = s;
            gEnd = s + N - 1;
            break;
          }
        }
      }
    }
    if (gStart < 0 || gEnd < 0) return { ok: false, changed: false, reason: 'need_group' };
  }

  const groupIds = anchors.slice(gStart, gEnd + 1).flatMap(({ anchor, chords }) =>
    [anchor.id, ...chords.map(e => e.id)]);
  if (availableIds && groupIds.some(id => !availableIds.has(id))) {
    return { ok: false, changed: false, reason: 'need_group' };
  }
  const newQs = [];
  for (let idx = gStart; idx <= gEnd; idx++) {
    const plainQ = sfTupletPlainQ(anchors[idx].anchor);
    if (plainQ == null) return { ok: false, changed: false };
    newQs.push(plainQ * (effectiveTm ? effectiveTm.normalNotes / effectiveTm.actualNotes : 1));
  }

  const curDiv = measure.divisions || 1;
  let factor = 0;
  for (const f of [1, 2, 3, 4, 6, 12]) {
    if (newQs.every(q => Math.abs(q * f * curDiv - Math.round(q * f * curDiv)) < 1e-9)) {
      factor = f;
      break;
    }
  }
  if (!factor) return { ok: false, changed: false };

  if (factor > 1) {
    measure.divisions = curDiv * factor;
    for (const e of measure.entries || []) {
      if (typeof e.durationDivs === 'number' && isFinite(e.durationDivs)) e.durationDivs *= factor;
      if (e.kind === 'backup' && typeof e.targetDivs === 'number' && isFinite(e.targetDivs)) {
        e.targetDivs = Math.round(e.targetDivs * factor);
      }
    }
  }

  const div = measure.divisions || 1;
  for (let idx = gStart; idx <= gEnd; idx++) {
    const newQ = newQs[idx - gStart];
    const grp = anchors[idx];
    const all = [grp.anchor, ...grp.chords];
    all.forEach((e, ei) => {
      e.durationDivs = Math.round(newQ * div);
      e.durationQ = e.durationDivs / div;
      e.timeModification = effectiveTm
        ? { actualNotes: effectiveTm.actualNotes, normalNotes: effectiveTm.normalNotes, normalType: null }
        : null;
      sfSetEntryTupletNotation(e, ei === 0 && effectiveTm ? (idx === gStart ? 'start' : (idx === gEnd ? 'stop' : null)) : null);
    });
  }

  sfRecalcMeasureOnsets(measure);
  sfSyncMeasureBackups(measure);
  sfStripOverflowForwards(model, { partIndex: found.partIndex, measureIndex: found.measureIndex });
  return { ok: true, changed: true, kind: effectiveTm ? kind : 'none', count: gEnd - gStart + 1, entry, groupIds };
}

// ---------- Phantom Overflow <forward> Cleanup ----------
// HOMR's MusicXML writer occasionally inserts voiceless <forward> gaps between
// notes of a single voice stream whose note durations already fill the bar
// (for example, right inside 6/8 duplet pairs), stretching a 3.0q bar to 4.5q
// and destroying hemiola playback. Legitimate polyphonic offset <forward>s
// (e.g., voice 2 resting half a bar before entering) leave noteQ < expectedQ
// and are strictly preserved.
function sfStripOverflowForwards(model, scope) {
  if (!model || !Array.isArray(model.parts)) return 0;
  let removed = 0;
  // scope {partIndex, measureIndex} limits cleanup to one edited bar so a
  // manual tuplet edit never rewrites forwards in unrelated measures.
  const onlyPart = scope && typeof scope.partIndex === 'number' ? scope.partIndex : -1;
  const onlyMeasure = scope && typeof scope.measureIndex === 'number' ? scope.measureIndex : -1;

  for (let pi = 0; pi < model.parts.length; pi++) {
    if (onlyPart >= 0 && pi !== onlyPart) continue;
    const part = model.parts[pi];
    for (let mi = 0; mi < (part.measures || []).length; mi++) {
      if (onlyMeasure >= 0 && mi !== onlyMeasure) continue;
      const m = part.measures[mi];
      if (!m || !Array.isArray(m.entries) || !m.entries.some(e => e.kind === 'forward')) continue;
      const beats = (m.time && m.time.beats) || 4;
      const bt = (m.time && m.time.beatType) || 4;
      const expectedQ = (beats * 4) / bt;

      // Partition measure entries into contiguous backup-delimited streams.
      const streams = [[]];
      for (const e of m.entries) {
        if (e.kind === 'backup') {
          streams.push([]);
        } else {
          streams[streams.length - 1].push(e);
        }
      }

      const toDrop = new Set();
      for (const s of streams) {
        const fws = s.filter(e => e.kind === 'forward');
        if (!fws.length) continue;
        const notes = s.filter(e => (e.kind === 'note' || e.kind === 'rest') && !e.isChord && !e.isGrace);
        if (!notes.length) continue;
        const noteQ = notes.reduce((acc, e) => acc + (e.durationQ || 0), 0);
        const fwQ = fws.reduce((acc, e) => acc + (e.durationQ || 0), 0);
        if (noteQ >= expectedQ - 0.01 && noteQ + fwQ > expectedQ + 0.01) {
          // Explicit staff and voice identify an intentional gap in an edited score.
          for (const fw of fws) if (!fw.voice || !fw.staff) toDrop.add(fw);
          continue;
        }
        // Also catch a voiceless <forward> dropped strictly inside an open beam
        // group, but only when removing this one forward brings the stream
        // strictly closer to expectedQ (otherwise the gap may be covering a
        // different error, e.g. a missing note, and must stay visible).
        if (noteQ + fwQ > expectedQ + 0.01) {
          // Cumulative: each drop is judged against the total after earlier
          // drops in this stream, so two forwards cannot both be dropped
          // when removing only one lands on the bar total.
          let runningTotal = noteQ + fwQ;
          for (let i = 0; i < s.length; i++) {
            const e = s[i];
            if (e.kind !== 'forward' || e.voice) continue;
            let prevNote = null;
            let nextNote = null;
            for (let j = i - 1; j >= 0; j--) {
              if ((s[j].kind === 'note' || s[j].kind === 'rest') && !s[j].isChord && !s[j].isGrace) { prevNote = s[j]; break; }
            }
            for (let j = i + 1; j < s.length; j++) {
              if ((s[j].kind === 'note' || s[j].kind === 'rest') && !s[j].isChord && !s[j].isGrace) { nextNote = s[j]; break; }
            }
            const prevOpen = prevNote && /<beam number="\d+">(?:begin|continue)<\/beam>/.test(String(prevNote.extraXml || ''));
            const nextCont = nextNote && /<beam number="\d+">(?:continue|end)<\/beam>/.test(String(nextNote.extraXml || ''));
            const fwDur = e.durationQ || 0;
            const closerWithout = Math.abs(runningTotal - fwDur - expectedQ) < Math.abs(runningTotal - expectedQ) - 1e-9;
            if (prevOpen && nextCont && closerWithout) {
              toDrop.add(e);
              runningTotal -= fwDur;
            }
          }
        }
      }

      if (toDrop.size > 0) {
        m.entries = m.entries.filter(e => !toDrop.has(e));
        removed += toDrop.size;
        sfRecalcMeasureOnsets(m);
        sfSyncMeasureBackups(m);
      }
    }
  }

  return removed;
}

if (typeof window !== 'undefined') {
  window.sfAutoFixTuplets = sfAutoFixTuplets;
  window.sfEnsureTupletNotations = sfEnsureTupletNotations;
  window.sfSetTupletGroup = sfSetTupletGroup;
  window.sfStripOverflowForwards = sfStripOverflowForwards;
}
