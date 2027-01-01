'use strict';
/* Rehearsal score practice: MusicXML (.mxl / .musicxml) & MuseScore (.mscz / .mscx)
   file reading, XML parsing into timed notes, repeat unrolling, mode detection,
   and pickup count-in planning. Loaded right before web/score.js. */

const spIsScoreName = n => /\.(mxl|musicxml|xml|mscz|mscx)$/i.test(n || '');

// ---------- reading the file
function spUnzip(buf) {
  const dv = new DataView(buf); let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('not a zip file');
  const n = dv.getUint16(eocd + 10, true); let p = dv.getUint32(eocd + 16, true); const out = {};
  for (let k = 0; k < n; k++) {
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lho = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(buf, p + 46, nl)); p += 46 + nl + el + cl;
    const lnl = dv.getUint16(lho + 26, true), lel = dv.getUint16(lho + 28, true);
    out[name] = { method, data: new Uint8Array(buf, lho + 30 + lnl + lel, csize) };
  }
  return out;
}
async function spInflate(e) {
  if (e.method === 0) return e.data;
  const s = new Blob([e.data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
async function spMxlToXml(buf) {
  const z = spUnzip(buf), dec = async n => new TextDecoder().decode(await spInflate(z[n]));
  let root = null;
  if (z['META-INF/container.xml']) {
    const c = new DOMParser().parseFromString(await dec('META-INF/container.xml'), 'application/xml');
    root = c.querySelector('rootfile')?.getAttribute('full-path');
  }
  root ||= Object.keys(z).find(n => /\.(xml|musicxml)$/i.test(n) && !n.startsWith('META-INF'));
  if (!root || !z[root]) throw new Error('no music found in this .mxl file');
  return dec(root);
}
// Returns MusicXML text for a stored file; MuseScore files are converted once and the result is kept.
// every score file kept in Rehearsal (converted copies of MuseScore files are hidden)
function spLibrary() {
  const all = Object.entries(S.files || {}).filter(([, f]) => spIsScoreName(f.name) && !f.derived && !f.hiddenScore);
  const base = n => n.replace(/\.(mxl|musicxml|xml|mscz|mscx)$/i, '').trim().toLowerCase();
  const ms = new Set(all.filter(([, f]) => /\.(mscz|mscx)$/i.test(f.name)).map(([, f]) => base(f.name)));
  return all.filter(([, f]) => !(/\.(musicxml|xml)$/i.test(f.name) && ms.has(base(f.name))))
    .map(([id, f]) => ({ id, name: f.name.replace(/\.(mxl|musicxml|xml|mscz|mscx)$/i, '').trim(), added: f.added || 0 }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
const SP_XML = {};             // parsed files kept in memory, so switching back is instant
async function spGetXml(st, status) {
  if (SP_XML[st.fileId]) return SP_XML[st.fileId];
  const xml = await spGetXml0(st, status); SP_XML[st.fileId] = xml; return xml;
}
async function spGetXml0(st, status) {
  const tryId = async id => {
    const url = fileDirectURL(id); if (!url) return null;
    const r = await fetch(url); if (!r.ok) return null; return r.arrayBuffer();
  };
  if (st.xmlId && S.files[st.xmlId]) { const b = await tryId(st.xmlId); if (b) return new TextDecoder().decode(b); }
  const name = (S.files[st.fileId]?.name || st.name || '').toLowerCase();
  if (/\.(mscz|mscx)$/.test(name)) {
    if (!HAS_SERVER) throw new Error('MuseScore (.mscz) files need the Rehearsal desktop app — in a browser, export MusicXML (.mxl) from MuseScore via File → Export.');
    status('Converting with MuseScore… (about 20 seconds, only the first time)');
    const r = await fetch(`/api/convert?id=${st.fileId}&ext=${name.endsWith('.mscx') ? 'mscx' : 'mscz'}`, { headers: { 'X-Token': TOKEN } });
    if (!r.ok) throw new Error((await r.text()) || 'MuseScore could not convert this file');
    const xml = await r.text();
    try {
      const f = new File([xml], name.replace(/\.(mscz|mscx)$/, '.musicxml'), { type: 'application/xml' });
      st.xmlId = await storeFile(f); if (S.files[st.xmlId]) S.files[st.xmlId].derived = true; save();
    } catch { }
    return xml;
  }
  const buf = await tryId(st.fileId); if (!buf) throw new Error('this file is missing');
  const head = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
  // Practice-track downloads are often MIDI files named .mxl; say so instead of "not valid MusicXML".
  if (String.fromCharCode(...head) === 'MThd') throw new Error('This is a MIDI file, not sheet music. Open it in MuseScore, choose File → Export → MusicXML (.mxl), and add that file here.');
  if (head[0] === 0x50 && head[1] === 0x4b) return spMxlToXml(buf);   // "PK" = zipped .mxl
  return new TextDecoder().decode(buf);
}

// ---------- MusicXML -> timed notes (quarter-note units)
const SP_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
// How long a pickup is when some lines only rest in it: a scan can give those lines a full-bar rest, and
// playback would wait it out after the pickup. Only lines with notes count. 0: not a pickup, or no notes.
function spOpeningBarLen(partEls, nominal) {
  let longest = 0;
  for (const part of partEls) {
    let div = 1, pos = 0; const ends = {}, noted = new Set();
    const bar = [...part.children].find(m => m.tagName === 'measure');
    for (const el of bar?.children || []) {
      if (el.tagName === 'attributes') div = Number(el.querySelector('divisions')?.textContent) || div;
      if (!['note', 'backup', 'forward'].includes(el.tagName) || el.querySelector('grace') || el.querySelector(':scope > chord')) continue;
      const len = (Number(el.querySelector(':scope > duration')?.textContent) || 0) / div;
      if (el.tagName === 'backup') { pos -= len; continue; }
      pos += len;
      const voice = el.querySelector(':scope > voice')?.textContent.trim() || '1';
      ends[voice] = Math.max(ends[voice] || 0, pos);
      if (el.tagName === 'note' && !el.querySelector(':scope > rest')) noted.add(voice);
    }
    for (const voice of noted) longest = Math.max(longest, ends[voice]);
  }
  return longest < nominal - 1e-3 ? longest : 0;
}

function spParse(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('this file is not valid MusicXML');
  if (doc.documentElement.tagName === 'score-timewise') throw new Error('timewise MusicXML is not supported — re-export from MuseScore');
  const info = [...doc.querySelectorAll('part-list > score-part')].map(sp => ({ id: sp.getAttribute('id'), name: (sp.querySelector('part-name')?.textContent || '').trim() }));
  const partEls = [...doc.documentElement.children].filter(e => e.tagName === 'part');
  const parts = partEls.map((p, i) => ({ id: p.getAttribute('id'), name: info.find(x => x.id === p.getAttribute('id'))?.name || `Part ${i + 1}` }));
  const measures = [], events = [], spokenEvents = [], tempos = [];
  const num = (el, sel) => Number(el.querySelector(sel)?.textContent);
  const staves = [], partPassCues = [], measureRepeatTimes = {};
  partEls.forEach((part, pi) => {
    let div = 1, q = 0, trans = 0, beats = 4, bt = 4, fifths = 0, mode = 'major', modeGiven = false, ending = null; const open = {}, openSpoken = {}; staves[pi] = 1;
    [...part.children].filter(m => m.tagName === 'measure').forEach((m, mi) => {
      const mStart = pi === 0 || !measures[mi] ? q : measures[mi].start;
      let pos = 0, maxPos = 0, lastStart = 0; const rp = { fwd: false, back: 0, ending: null };
      for (const el of m.children) {
        const t = el.tagName;
        if (t === 'attributes') {
          if (el.querySelector('divisions')) div = num(el, 'divisions') || div;
          if (el.querySelector('staves')) staves[pi] = Math.max(staves[pi], num(el, 'staves') || 1);
          const tr = el.querySelector('transpose'); if (tr) trans = (num(tr, 'chromatic') || 0) + 12 * (num(tr, 'octave-change') || 0);
          const ky = el.querySelector('key'); if (ky && ky.querySelector('fifths')) { fifths = num(ky, 'fifths') || 0; const md = ky.querySelector('mode')?.textContent.trim(); mode = md || 'major'; modeGiven = !!md && /major|minor/i.test(md); }
          const ti = el.querySelector('time'); if (ti && ti.querySelector('beats')) { beats = parseInt(ti.querySelector('beats').textContent) || 4; bt = num(ti, 'beat-type') || 4; }
        } else if (t === 'direction' || t === 'sound') {
          const s = t === 'sound' ? el : el.querySelector('sound');
          const bpm = Number(s?.getAttribute('tempo'));
          if (bpm > 0 && pi === 0) tempos.push({ q: mStart + pos, bpm });
          if (t === 'direction') {
            const txt = [...el.querySelectorAll('words')].map(w => w.textContent || '').join(' ').trim();
            const cue = txt ? spParsePlaybackCue(txt) : null;
            if (cue) {
              if (pi === 0 && cue.repeatTimes >= 2) measureRepeatTimes[mi] = cue.repeatTimes;
              if (cue.passes || cue.fromPass || cue.resetPasses) {
                (partPassCues[pi] ||= [])[mi] = cue.resetPasses ? { resetPasses: true }
                  : (cue.passes ? { passes: cue.passes.slice() } : { fromPass: cue.fromPass });
              }
            }
          }
        } else if (t === 'barline' && pi === 0) {
          const r = el.querySelector('repeat'), en = el.querySelector('ending');
          if (r && r.getAttribute('direction') === 'forward') rp.fwd = true;
          if (r && r.getAttribute('direction') === 'backward') rp.back = parseInt(r.getAttribute('times')) || 2;
          if (en) {
            const nums = (en.getAttribute('number') || '1').split(/[,\s]+/).map(Number).filter(n => n > 0);
            if (en.getAttribute('type') === 'start') ending = nums;
            rp.ending = ending || nums;
            if (/stop|discontinue/.test(en.getAttribute('type') || '')) rp.endClose = true;
          }
        } else if (t === 'backup') pos -= num(el, 'duration') / div || 0;
        else if (t === 'forward') { pos += num(el, 'duration') / div || 0; maxPos = Math.max(maxPos, pos); }
        else if (t === 'note') {
          if (el.querySelector('grace')) continue;
          const chord = !!el.querySelector(':scope > chord'), d = (num(el, ':scope > duration') || 0) / div;
          const start = chord ? lastStart : pos;
          if (!chord) { lastStart = pos; pos += d; }
          maxPos = Math.max(maxPos, pos);
          const isRest = !!el.querySelector(':scope > rest');
          const unpitched = !!el.querySelector(':scope > unpitched');
          const nhText = (el.querySelector(':scope > notehead')?.textContent || '').trim().toLowerCase();
          const isSpoken = !isRest && !el.querySelector(':scope > cue') && (unpitched || nhText === 'x' || nhText === 'cross' || nhText === 'circle-x');
          if (isSpoken) {
            const voice = (el.querySelector(':scope > voice')?.textContent || '1').trim();
            const staff = num(el, ':scope > staff') || 1;
            const ties = [...el.querySelectorAll(':scope > tie')].map(x => x.getAttribute('type'));
            const at = mStart + start, sk = `${voice}:${staff}`, prevSp = openSpoken[sk];
            if (ties.includes('stop') && prevSp && Math.abs(prevSp.q + prevSp.dur - at) < 1e-3) {
              prevSp.dur += d;
              if (!ties.includes('start')) delete openSpoken[sk];
              continue;
            }
            if (chord && spokenEvents.some(se => se.part === pi && se.voice === voice && se.staff === staff && Math.abs(se.q - at) < 1e-3)) continue;
            const se = { part: pi, voice, staff, q: at, dur: d, m: mi };
            spokenEvents.push(se);
            if (ties.includes('start')) openSpoken[sk] = se; else delete openSpoken[sk];
            continue;
          }
          const p = el.querySelector(':scope > pitch');
          if (!p || el.querySelector(':scope > cue')) continue;
          const midi = (num(p, 'octave') + 1) * 12 + SP_PC[p.querySelector('step').textContent.trim()] + (num(p, 'alter') || 0) + trans;
          const ties = [...el.querySelectorAll(':scope > tie')].map(x => x.getAttribute('type'));
          const at = mStart + start, prev = open[midi];
          if (ties.includes('stop') && prev && Math.abs(prev.q + prev.dur - at) < 1e-3) {
            prev.dur += d; if (!ties.includes('start')) delete open[midi]; continue;
          }
          const ev = { part: pi, voice: (el.querySelector(':scope > voice')?.textContent || '1').trim(), midi: Math.round(midi), q: at, dur: d, m: mi };
          events.push(ev);
          if (ties.includes('start')) open[midi] = ev; else delete open[midi];
        }
      }
      if (pi === 0) {
        const nominal = beats * 4 / bt;
        const maxQ = (mi === 0 && spOpeningBarLen(partEls, nominal)) || (maxPos > 1e-6 ? maxPos : nominal);
        const pickup = m.getAttribute('implicit') === 'yes' || (mi === 0 && maxPos > 1e-6 && maxQ < nominal - 1e-3);
        measures[mi] = { start: mStart, len: maxQ, nominal, pickup, num: m.getAttribute('number') || String(mi + 1), beats, bt, fifths, mode, modeGiven,
          repFwd: rp.fwd, repBack: rp.back, ending: rp.ending || ending };
        if (rp.endClose) ending = null;
      }
      q = mStart + (measures[mi]?.len ?? maxPos);
    });
  });
  events.sort((a, b) => a.q - b.q);
  spokenEvents.sort((a, b) => a.q - b.q);
  // Lines you can focus on / give pitches for. Accompaniment (piano etc.) stays one line; a vocal part
  // written with two voices on one staff (e.g. "Soprano/Alto") is split into its two voices.
  const ACC = /piano|pno|keyboard|keys|organ|accomp|harp|guitar|synth|celest/i;
  const lines = [];
  parts.forEach((p, pi) => {
    // accompaniment = a grand staff (piano) or a clearly instrumental name; single-staff parts are voices even
    // when MuseScore calls them "Piano 1" (common when a choir score was set up with piano sounds)
    const acc = staves[pi] > 1 || /accomp|organ|guitar|harp|synth|celest|bass guitar|drum/i.test(p.name);
    const evs = events.filter(e => e.part === pi);
    const spks = spokenEvents.filter(e => e.part === pi);
    const allEvs = evs.concat(spks);
    const counts = {}; allEvs.forEach(e => counts[e.voice] = (counts[e.voice] || 0) + 1);
    const vs = Object.keys(counts).filter(v => counts[v] > allEvs.length * 0.1).sort();
    if (!acc && vs.length >= 2) {
      const names = p.name.split(/\s*(?:\/|&|,|\band\b)\s*/i).filter(Boolean);
      vs.forEach((v, k) => lines.push({ part: pi, voice: v, acc: false, name: names.length === vs.length ? names[k] : `${p.name} ${k === 0 ? 'upper' : k === vs.length - 1 ? 'lower' : k + 1}` }));
      allEvs.forEach(e => { const k = vs.indexOf(e.voice); e.line = lines.length - vs.length + (k < 0 ? 0 : k); });
    } else { lines.push({ part: pi, voice: null, acc, name: p.name }); allEvs.forEach(e => e.line = lines.length - 1); }
  });
  parts.forEach((p, pi) => p.acc = lines.some(l => l.part === pi && l.acc));
  if (!tempos.length || tempos[0].q > 0) tempos.unshift({ q: 0, bpm: tempos[0]?.bpm || 100 });
  // beats (for count-in / metronome): compound meters click the dotted beat; pickup bars stay on the beat grid without accenting
  const beatList = [];
  for (const m of measures) {
    const compound = m.bt === 8 && m.beats % 3 === 0 && m.beats > 3;
    const bu = compound ? 1.5 : 4 / m.bt;
    const nb = compound ? m.beats / 3 : m.beats;
    if (m.pickup) {
      const nominal = m.nominal ?? (m.beats * 4 / m.bt);
      const missingQ = Math.max(0, nominal - m.len);
      const rem = missingQ % bu;
      const firstOff = rem < 1e-6 ? 0 : (bu - rem);
      const firstBeatNum = Math.floor((missingQ + firstOff) / bu + 1e-6) + 1;
      for (let k = 0, x = m.start + firstOff; x < m.start + m.len - 1e-6; k++, x += bu) {
        beatList.push({ q: x, accent: false, beatNum: ((firstBeatNum - 1 + k) % nb) + 1 });
      }
    } else {
      for (let k = 0, x = m.start; x < m.start + m.len - 1e-6; k++, x += bu) {
        beatList.push({ q: x, accent: k === 0, beatNum: (k % nb) + 1 });
      }
    }
  }
  const total = measures.length ? measures[measures.length - 1].start + measures[measures.length - 1].len : 0;
  spDetectModes(measures, events);
  for (let mi = 0; mi < measures.length; mi++) {
    if (measures[mi].repBack >= 2 && measureRepeatTimes[mi] >= 2) measures[mi].repBack = measureRepeatTimes[mi];
  }
  const sc = { parts, lines, measures, events, spokenEvents, tempos, beats: beatList, total, passRules: spBuildPassRules(measures, partPassCues) };
  spPerformance(sc);
  return sc;
}
// The file usually says only the key signature, not major or minor. For each stretch of music in one
// key signature, decide from the notes: a raised leading tone of the relative minor (F♯ in G minor),
// and starting / ending on the minor tonic in the bass mean minor. (A <mode> in the file always wins.)
function spDetectModes(M, E) {
  let i = 0;
  while (i < M.length) {
    let j = i; while (j + 1 < M.length && M[j + 1].fifths === M[i].fifths) j++;
    const fileMode = M[i].modeGiven ? M[i].mode : null;
    let mode = fileMode;
    if (!mode) {
      const maj = (((M[i].fifths || 0) * 7) % 12 + 12) % 12, min = (maj + 9) % 12, lt = (min + 11) % 12;
      const ev = E.filter(e => e.m >= i && e.m <= j);
      const w = new Array(12).fill(0); let tot = 0;
      for (const e of ev) { w[e.midi % 12] += e.dur; tot += e.dur; }
      const lowAt = q => { const at = ev.filter(e => Math.abs(e.q - q) < 1e-6); return at.length ? Math.min(...at.map(e => e.midi)) % 12 : -1; };
      const q0 = ev.length ? Math.min(...ev.map(e => e.q)) : 0, q1 = ev.length ? Math.max(...ev.map(e => e.q)) : 0;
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
function spParsePlaybackCue(text) {
  if (typeof window !== 'undefined' && typeof window.sfParsePlaybackDirection === 'function') {
    return window.sfParsePlaybackDirection(text);
  }
  const s = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
  if (!s) return null;
  const out = {};
  const ord = (tok) => {
    const k = tok.toLowerCase();
    const map = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6 };
    if (map[k]) return map[k];
    const m = k.match(/^(\d{1,2})(?:st|nd|rd|th)$/);
    const n = m ? Number(m[1]) : 0;
    return n >= 1 && n <= 12 ? n : 0;
  };
  const repM = s.match(/(?:^|[^\w])(?:(?:repeat|play|sing)\s+)?(\d{1,2})\s*(?:x|×|times)(?=$|[^\w])/i);
  if (repM) {
    const n = Number(repM[1]);
    if (n >= 2 && n <= 12) out.repeatTimes = n;
  }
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
    const nums = [...new Set(m[1].split(/\s*(?:,|&|and)\s*/i).map(Number).filter(n => n >= 1 && n <= 12))].sort((a, b) => a - b);
    if (nums.length) out.passes = nums;
  } else if (/\b(?:time|times|pass|passes|play|sing)\b/i.test(s) && (m = s.match(new RegExp(`\\b(${oPat}(?:\\s*(?:,|&|and)\\s*${oPat})+)\\b`, 'i')))) {
    const nums = [...new Set(m[1].split(/\s*(?:,|&|and)\s*/i).map(ord).filter(n => n >= 1 && n <= 12))].sort((a, b) => a - b);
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
function spBuildPassRules(measures, partPassCues) {
  const nM = measures.length, spans = [];
  let start = 0;
  for (let i = 0; i < nM; i++) {
    const m = measures[i];
    if (m.repFwd) start = i;
    if (m.repBack >= 2) { spans.push([start, i]); start = i + 1; }
    else if (m.ending && !(measures[i + 1]?.ending) && spans.length && spans[spans.length - 1][1] >= start - 1) start = i + 1;
  }
  return (partPassCues || []).map(cues => {
    const eff = new Array(nM).fill(null);
    if (!cues) return eff;
    for (const [s, e] of spans) {
      let active = null;
      for (let mi = s; mi <= e; mi++) {
        const cue = cues[mi];
        if (cue) active = cue.resetPasses ? null : (cue.passes ? { passes: cue.passes.slice() } : { fromPass: cue.fromPass });
        eff[mi] = active;
      }
    }
    return eff;
  });
}
// Written measures -> the order they're played: back to the start at a repeat sign (:||, or the
// last forward repeat ||:), skipping endings that aren't for this time through (1st / 2nd endings).
function spUnrollPasses(M) {
  const out = []; let i = 0, start = 0, pass = 1, guard = 0; const done = new Set();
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
function spUnroll(M) { return spUnrollPasses(M).map(x => x.w); }
function spPerformance(sc, order = spUnrollPasses(sc.measures)) {
  const M = sc.measures, passRules = sc.passRules || [];
  const byM = M.map(() => []); for (const e of sc.events) (byM[e.m] ||= []).push(e);
  const byMSpoken = M.map(() => []); for (const se of sc.spokenEvents || []) (byMSpoken[se.m] ||= []).push(se);
  const perf = [], pevents = [], pspokenEvents = [], pbeats = [], ptempos = []; let q = 0;
  order.forEach(({ w, pass, verse }, k) => {
    const m = M[w], off = q - m.start;
    perf.push({ w, start: q, len: m.len, pass, verse });
    for (const e of byM[w] || []) {
      const rule = passRules[e.part]?.[w];
      if (rule && (rule.passes ? !rule.passes.includes(pass) : (rule.fromPass ? pass < rule.fromPass : false))) continue;
      pevents.push({ ...e, q: e.q + off, pm: k });
    }
    for (const se of byMSpoken[w] || []) {
      const rule = passRules[se.part]?.[w];
      if (rule && (rule.passes ? !rule.passes.includes(pass) : (rule.fromPass ? pass < rule.fromPass : false))) continue;
      pspokenEvents.push({ ...se, q: se.q + off, pm: k });
    }
    for (const b of sc.beats) if (b.q >= m.start - 1e-9 && b.q < m.start + m.len - 1e-9) pbeats.push({ ...b, q: b.q + off });
    for (const t of sc.tempos) if (t.q >= m.start - 1e-9 && t.q < m.start + m.len - 1e-9) ptempos.push({ ...t, q: t.q + off });
    q += m.len;
  });
  if (!ptempos.length || ptempos[0].q > 0) ptempos.unshift({ q: 0, bpm: sc.tempos[0]?.bpm || 100 });
  Object.assign(sc, { perf, pevents, pspokenEvents, pbeats, ptempos, ptotal: q, hasRepeats: order.length !== M.length || order.some(({ w }, k) => w !== k) });
}
// Count-in click schedule for normal and pickup (anacrusis) starting measures.
// 1-bar count-in plays shortened lead-in clicks when >= 2 silent beats exist, or auto-prepends 1 full bar first;
// 2-bar count-in always plays 1 full bar + the silent lead-in beats into the pickup note.
function spPickupCountInPlan(m0, bars, atPickupStart) {
  const beats = Number(m0?.beats) || 4, bt = Number(m0?.bt) || 4;
  const compound = bt === 8 && beats % 3 === 0 && beats > 3;
  const bu = compound ? 1.5 : 4 / bt;
  const nb = compound ? beats / 3 : beats;
  const nominal = Number(m0?.nominal) || (beats * 4 / bt);
  const bCount = Math.max(0, Number(bars) || 0);
  if (!bCount) return { clicks: [], totalQ: 0, nb, bu, pickup: false };
  if (!atPickupStart || !m0?.pickup) {
    const clicks = [];
    for (let k = 0; k < bCount * nb; k++) {
      const beatNum = (k % nb) + 1;
      clicks.push({ q: k * bu, beatNum, accent: beatNum === 1 });
    }
    return { clicks, totalQ: bCount * nb * bu, nb, bu, pickup: false };
  }
  const missingQ = Math.max(0, nominal - (Number(m0.len) || 0));
  const wholeSilent = Math.floor(missingQ / bu + 1e-6);
  const fracQ = missingQ - wholeSilent * bu;
  const extraFullBars = (bCount >= 2 || wholeSilent < 2) ? 1 : 0;
  const leadClicks = fracQ > 1e-6 ? wholeSilent + 1 : wholeSilent;
  const clicks = [];
  for (let k = 0; k < extraFullBars * nb; k++) {
    const beatNum = (k % nb) + 1;
    clicks.push({ q: k * bu, beatNum, accent: beatNum === 1 });
  }
  const baseQ = extraFullBars * nb * bu;
  for (let k = 0; k < leadClicks; k++) {
    const beatNum = (k % nb) + 1;
    clicks.push({ q: baseQ + k * bu, beatNum, accent: beatNum === 1 });
  }
  return { clicks, totalQ: baseQ + missingQ, nb, bu, pickup: true };
}
const spBpmAt = (sc, q) => { const T = sc.ptempos || sc.tempos; let b = T[0].bpm; for (const t of T) { if (t.q <= q + 1e-9) b = t.bpm; else break; } return b; };
const spKey = q => Math.round(q * 10080);
