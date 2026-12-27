'use strict';
/* Rehearsal score practice: open a MusicXML (.mxl / .musicxml) or MuseScore (.mscz / .mscx) file,
   see the real notation (OpenSheetMusicDisplay, bundled), and practise with a piano playback:
   loop a range of measures, pick which parts play (with volume), tempo slider, count-in, metronome,
   starting pitches and a gradual speed-up on each repeat. MuseScore files are converted once with the
   MuseScore installed on this Mac. */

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

// ---------- piano
const SP_PIANO = { buffers: {}, loading: null };
const SP_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const spNoteName = midi => { const m = Math.max(21, Math.min(108, midi)); return SP_NAMES[m % 12] + (Math.floor(m / 12) - 1); };
async function spPianoReady(midis) {
  await loadOnce('vendor/piano.js');
  const font = window.MIDI?.Soundfont?.acoustic_grand_piano; if (!font) throw new Error('piano sound missing');
  const c = ac();
  await Promise.all([...new Set(midis.map(spNoteName))].map(async n => {
    if (SP_PIANO.buffers[n] || !font[n]) return;
    const b = await (await fetch(font[n])).arrayBuffer();
    const buf = await new Promise((res, rej) => c.decodeAudioData(b, res, rej));
    const d = buf.getChannelData(0); let i = 0, peak = 0;
    for (let k = 0; k < Math.min(d.length, buf.sampleRate * 0.3); k++) peak = Math.max(peak, Math.abs(d[k]));
    while (i < d.length && Math.abs(d[i]) < peak * 0.05) i++;
    buf.lead = Math.max(0, i / buf.sampleRate - 0.003);           // mp3s start with a little silence
    const s0 = Math.max(0, Math.min(d.length, Math.floor((buf.lead + 0.35) * buf.sampleRate)));
    const s1 = Math.max(s0, Math.min(d.length, Math.floor((buf.lead + 0.75) * buf.sampleRate)));
    let sum = 0;
    for (let k = s0; k < s1; k++) sum += d[k] * d[k];
    const rms = s1 > s0 ? Math.sqrt(sum / (s1 - s0)) : 0.025;
    buf.sustainGain = Math.min(0.12, Math.max(0.008, rms));
    SP_PIANO.buffers[n] = buf;
  }));
}
function spPianoNote(dest, time, midi, dur, vel = 0.8) {
  if (!dest || !isFinite(time) || !isFinite(midi) || !isFinite(dur) || dur <= 0) return;
  const c = dest.context || ac(), buf = SP_PIANO.buffers[spNoteName(midi)]; if (!buf) return;
  const src = c.createBufferSource(), g = c.createGain();
  src.buffer = buf;
  const shift = midi - Math.max(21, Math.min(108, midi)); if (shift) src.playbackRate.value = Math.pow(2, shift / 12);
  g.gain.setValueAtTime(vel, time);
  g.gain.setTargetAtTime(0, time + Math.max(0.05, dur), 0.07);           // let go of the key
  src.connect(g).connect(dest); src.start(time, buf.lead || 0); src.stop(time + Math.max(0.05, dur) + 0.6);
  // FluidR3 mp3s are only ~3.1s and decay quickly; blend a warm sustain layer on long notes
  if (dur > 1.1) {
    const f = 440 * Math.pow(2, (midi - 69) / 12);
    if (isFinite(f) && f > 0) {
      const susLevel = vel * (buf.sustainGain || 0.025) * 1.35;
      const lp = c.createBiquadFilter(), sg = c.createGain();
      lp.type = 'lowpass'; lp.frequency.value = Math.min(4800, f * 3.2); lp.Q.value = 0.5;
      const fadeInStart = time + 0.45, fadeInEnd = Math.min(time + 1.35, time + dur);
      sg.gain.setValueAtTime(0.0001, time);
      sg.gain.setValueAtTime(0.0001, fadeInStart);
      sg.gain.linearRampToValueAtTime(susLevel, fadeInEnd);
      if (time + dur > fadeInEnd) sg.gain.setTargetAtTime(susLevel * 0.35, fadeInEnd, Math.max(2.2, dur * 0.85));
      sg.gain.setTargetAtTime(0, time + dur, 0.07);
      lp.connect(sg).connect(dest);
      const stopAt = time + dur + 0.6;
      for (const [mul, amp] of [[1, 0.75], [2, 0.20], [3, 0.05]]) {
        const os = c.createOscillator(), og = c.createGain();
        os.type = 'sine'; os.frequency.value = f * mul; og.gain.value = amp;
        os.connect(og).connect(lp); os.start(time + 0.44); os.stop(stopAt);
      }
    }
  }
}
function spClick(dest, time, accent) {
  if (!dest || !isFinite(time)) return;
  const v = metVol(); if (v < 0.002) return;                      // the metronome's own volume
  const c = dest.context || ac(), os = c.createOscillator(), g = c.createGain();
  os.type = 'sine'; os.frequency.value = accent ? 3200 : 2500;
  g.gain.setValueAtTime(0.0001, time); g.gain.exponentialRampToValueAtTime((accent ? 0.3 : 0.2) * v, time + 0.001); g.gain.exponentialRampToValueAtTime(0.0001, time + 0.03);
  os.connect(g).connect(dest.clk || dest); os.start(time); os.stop(time + 0.04);
}
function spSpokenClick(dest, time) {
  if (!dest || !isFinite(time)) return;
  const c = dest.context || ac();
  if (!c || time < c.currentTime - 0.05) return;
  const t = Math.max(c.currentTime, time);
  const os = c.createOscillator(), g = c.createGain();
  os.type = 'triangle';
  os.frequency.setValueAtTime(1150, t);
  os.frequency.exponentialRampToValueAtTime(520, t + 0.035);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.22, t + 0.003);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
  os.connect(g).connect(dest);
  os.start(t);
  os.stop(t + 0.055);
}

// ---------- hold a chord (for tuning)
const SP_HOLD = { out: null, oscs: [] };
function spHoldStop() {
  const c = ac(), h = SP_HOLD; if (!h.out) return;
  const g = h.out; try { g.gain.setTargetAtTime(0, c.currentTime, 0.08); } catch { }
  const os = h.oscs; setTimeout(() => { os.forEach(o => { try { o.stop(); } catch { } }); try { g.disconnect(); } catch { } }, 600);
  h.out = null; h.oscs = [];
}
// q: position in quarters; build: add the notes one at a time from the bottom
function spHoldChord(ctl, q, build) {
  const { sc, st } = ctl, c = ac(); c.resume && c.resume();
  spHoldStop();
  const sounding = sc.events.filter(e => e.q <= q + 1e-6 && q < e.q + e.dur - 1e-6 && !sc.lines[e.line]?.acc && st.parts[e.line]?.on !== false
    && (st.focus == null || true));
  const notes = [...new Set(sounding.map(e => e.midi))].sort((a, b) => a - b);
  if (!notes.length) { toast('No voices are singing at that spot.'); return; }
  const out = c.createGain(); out.gain.value = 0.0001; out.connect(musicOut(c));
  out.gain.setTargetAtTime(0.5 / Math.sqrt(notes.length), c.currentTime, 0.05);
  SP_HOLD.out = out;
  notes.forEach((m, k) => {
    const f = 440 * Math.pow(2, (m - 69) / 12), t = c.currentTime + (build ? k * 0.9 : 0);
    const g = c.createGain(); g.gain.value = 0.0001; g.gain.setTargetAtTime(1, t, 0.04); g.connect(out);
    for (const [type, mul, amp] of [['triangle', 1, 0.7], ['sine', 2, 0.18], ['sine', 3, 0.06]]) {
      const os = c.createOscillator(), og = c.createGain(); os.type = type; os.frequency.value = f * mul; og.gain.value = amp;
      os.connect(og).connect(g); os.start(t); SP_HOLD.oscs.push(os);
    }
  });
  const names = notes.map(spNoteName).join(' · ');
  toast(`Holding ${names} — click another spot, or Hold chord to stop.${build ? '' : ' (Shift-click to build it up from the bottom)'}`, 3500);
}

// ---------- Crisp inline SVG icons matching Rehearsal's icons.js stroke style
function spSvg(kind) {
  const paths = {
    mic: '<path d="M12 19v3"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><rect x="9" y="2" width="6" height="13" rx="3"/>',
    stop: '<rect width="14" height="14" x="5" y="5" rx="2" fill="currentColor"/>',
    trash: '<path d="M10 11v6"/><path d="M14 11v6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
    reload: '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>',
  };
  return `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[kind] || ''}</svg>`;
}

// ---------- Sung-Voice Audio Recording & IndexedDB Persistence (16-bit PCM WAV + Float32 AudioBuffer)
const SP_VOCAL_MEM = new Map(); // in-memory cache keyed by `${fileId}:${lineIdx}`
let SP_VOCAL_IDB = null;
function spVocalIdbOpen() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('IndexedDB unavailable'));
  return SP_VOCAL_IDB ||= new Promise((res, rej) => {
    try {
      const r = indexedDB.open('rehearsal-vocals', 1);
      r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('vocals')) r.result.createObjectStore('vocals'); };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    } catch (e) { rej(e); }
  });
}
async function spVocalIdbDo(mode, fn) {
  const db = await spVocalIdbOpen();
  return new Promise((res, rej) => {
    const tx = db.transaction('vocals', mode), req = fn(tx.objectStore('vocals'));
    tx.oncomplete = () => res(req && req.result);
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error);
  });
}
function spEncodeWav(samples, sr) {
  const n = samples.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true);
  let o = 44;
  for (let i = 0; i < n; i++, o += 2) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(o, s < 0 ? s * 32768 : s * 32767, true);
  }
  return buf;
}
function spDecodeWavToFloat32(wavBuf) {
  const v = new DataView(wavBuf);
  const sr = v.getUint32(24, true) || 48000;
  const dataBytes = Math.max(0, wavBuf.byteLength - 44);
  const n = dataBytes >> 1;
  const out = new Float32Array(n);
  let o = 44;
  for (let i = 0; i < n; i++, o += 2) out[i] = v.getInt16(o, true) / 32768;
  return { samples: out, sampleRate: sr };
}
function spToAudioBuffer(c, samples, sr) {
  const buf = c.createBuffer(1, Math.max(1, samples.length), sr);
  buf.getChannelData(0).set(samples);
  return buf;
}
// takeKey is only set while practicing a verse other than the usual one (score-verses.js), so each verse keeps its own recording.
const spVocalKey = (ctl, lineIdx) => `${ctl.st.fileId}:${lineIdx}${ctl.sc?.takeKey ? ':' + ctl.sc.takeKey : ''}`;
async function spSaveVocalRec(ctl, lineIdx, recObj) {
  const { fileId } = ctl.st;
  if (!fileId) return;
  const key = spVocalKey(ctl, lineIdx);
  const stored = {
    key,
    fileId,
    lineIdx,
    recordedBpm: recObj.recordedBpm,
    recordedTempoPct: recObj.recordedTempoPct,
    startBeat: recObj.startBeat,
    endBeat: recObj.endBeat,
    startMeasure: recObj.startMeasure,
    endMeasure: recObj.endMeasure,
    loopWasOn: !!recObj.loopWasOn,
    hadMetro: !!recObj.hadMetro,
    sampleRate: recObj.sampleRate,
    durationSec: recObj.durationSec,
    wavBuf: recObj.wavBuf,
    createdAt: recObj.createdAt || Date.now(),
  };
  SP_VOCAL_MEM.set(key, { ...stored, audioBuffer: recObj.audioBuffer });
  try { await spVocalIdbDo('readwrite', st => st.put(stored, key)); } catch { }
}
async function spDeleteVocalRec(ctl, lineIdx) {
  const { st } = ctl, key = spVocalKey(ctl, lineIdx);
  if (ctl.vocalRecs) delete ctl.vocalRecs[lineIdx];
  SP_VOCAL_MEM.delete(key);
  try { await spVocalIdbDo('readwrite', s => s.delete(key)); } catch { }
  if (st.parts[lineIdx]) st.parts[lineIdx].source = 'midi';
  ctl.onChange?.();
  ctl.refreshVoicesUI?.();
}
async function spLoadVocalRecs(ctl) {
  const { sc, st } = ctl;
  if (!sc || !st?.fileId) return;
  const recs = ctl.vocalRecs ||= {};   // choosing another verse starts a new set
  let anyLoaded = false;
  for (let i = 0; i < sc.lines.length && recs === ctl.vocalRecs; i++) {
    const key = spVocalKey(ctl, i);
    let rec = SP_VOCAL_MEM.get(key);
    if (!rec) {
      try { rec = await spVocalIdbDo('readonly', s => s.get(key)); } catch { rec = null; }
    }
    if (rec && rec.wavBuf) {
      if (!rec.audioBuffer) {
        try {
          const { samples, sampleRate } = spDecodeWavToFloat32(rec.wavBuf);
          rec.audioBuffer = spToAudioBuffer(ac(), samples, sampleRate);
        } catch { }
      }
      if (rec.audioBuffer) {
        recs[i] = rec;
        SP_VOCAL_MEM.set(key, rec);
        (st.parts[i] ||= {}).source ??= 'sung';
        anyLoaded = true;
      }
    }
  }
  if (anyLoaded) ctl.refreshVoicesUI?.();
}
function spIsLineSung(ctl, lineIdx) {
  const rec = ctl?.vocalRecs?.[lineIdx];
  if (!rec || !rec.audioBuffer) return false;
  return (ctl.st?.parts?.[lineIdx]?.source ?? 'sung') === 'sung';
}
function spStopVocalNodes(ctl) {
  if (!ctl?.vocalNodes?.length) return;
  for (const n of ctl.vocalNodes) {
    try { n.src.stop(); } catch { }
    try { n.src.disconnect(); n.vg.disconnect(); } catch { }
  }
  ctl.vocalNodes = [];
}

// ---------- Active Vocal Recording State
const SP_VREC = { on: false, starting: false, ctl: null, lineIdx: -1, c: null, src: null, sp: null, mute: null, chunks: [], marks: [], n: 0, T0: 0, endT: 0, R: null, recordedBpm: 100, hadMetro: false };

function spStopVocalRec(saveTake = true) {
  if (!SP_VREC.on) return;
  const { ctl, lineIdx, c, chunks, marks, n, T0, endT, R, recordedBpm, hadMetro } = SP_VREC;
  SP_VREC.on = false;
  try { SP_VREC.sp?.disconnect(); SP_VREC.src?.disconnect(); SP_VREC.mute?.disconnect(); } catch { }
  SP_VREC.sp = null; SP_VREC.src = null; SP_VREC.mute = null;
  if (typeof GR !== 'undefined' && GR.mic && typeof grMicClose === 'function') {
    clearTimeout(GR.mic.idle);
    GR.mic.idle = setTimeout(grMicClose, typeof GR_MIC_IDLE !== 'undefined' ? GR_MIC_IDLE : 120000);
  }
  if (SP_PLAY.ctl === ctl && ctl?.playing) {
    clearInterval(SP_PLAY.timer); SP_PLAY.timer = null; cancelAnimationFrame(SP_PLAY.raf);
    outKill(SP_PLAY.master);
    spStopVocalNodes(ctl);
    SP_PLAY.master = null; SP_PLAY.ctl = null;
    ctl.playing = false; ctl.hidePlayhead();
  }
  ctl?.hideCountOverlay?.();
  if (saveTake && ctl && c && n > 0 && R) {
    const sr = c.sampleRate;
    const raw = new Float32Array(n);
    let o = 0;
    for (const a of chunks) { raw.set(a, o); o += a.length; }
    // Map audio-clock time -> sample index using linear regression on (contextTime, sampleEnd)
    let sampleAt = t => (t - (marks[0]?.[1] || T0)) * sr;
    if (marks.length >= 2) {
      let sx = 0, sy = 0, sxx = 0, sxy = 0; const k = marks.length;
      for (const [sm, t] of marks) { sx += t; sy += sm; sxx += t * t; sxy += t * sm; }
      const denom = k * sxx - sx * sx;
      const slope = Math.abs(denom) > 1e-9 ? (k * sxy - sx * sy) / denom : sr;
      const icpt = (sy - slope * sx) / k;
      sampleAt = t => icpt + slope * t;
    }
    const latSec = Math.max(0, Math.min(0.35, spAvDelay()));
    const s0 = Math.max(0, Math.min(raw.length - 1, Math.round(sampleAt(T0 + latSec))));
    const actualEndT = Math.min(c.currentTime, endT || c.currentTime);
    const expectedSamples = Math.max(Math.round(sr * 0.25), Math.round(((R.b - R.a) * 60 / (recordedBpm || 100)) * sr));
    const s1 = Math.max(s0 + 1, Math.min(raw.length, s0 + expectedSamples, Math.round(sampleAt(actualEndT + latSec)) + Math.round(sr * 0.08)));
    const trimmed = raw.slice(s0, s1);
    if (trimmed.length >= Math.round(sr * 0.15)) {
      let peak = 0;
      for (let i = 0; i < trimmed.length; i++) { const v = Math.abs(trimmed[i]); if (v > peak) peak = v; }
      // Gentle gain normalization so quiet built-in laptop mics sit nicely next to MIDI piano while keeping part volume slider at 100%
      const normGain = (peak > 0.003 && peak < 0.3) ? Math.min(4.5, 0.42 / peak) : 1;
      const fadeIn = Math.min(Math.round(sr * 0.006), trimmed.length >> 2);
      const fadeOut = Math.min(Math.round(sr * 0.012), trimmed.length >> 2);
      for (let i = 0; i < trimmed.length; i++) {
        let g = normGain;
        if (i < fadeIn) g *= i / (fadeIn || 1);
        else if (i >= trimmed.length - fadeOut) g *= (trimmed.length - 1 - i) / (fadeOut || 1);
        trimmed[i] = Math.max(-1, Math.min(1, trimmed[i] * g));
      }
      const wavBuf = spEncodeWav(trimmed, sr);
      const audioBuffer = spToAudioBuffer(c, trimmed, sr);
      const st = ctl.st;
      const recObj = {
        fileId: st.fileId,
        lineIdx,
        recordedBpm,
        recordedTempoPct: Number(st.tempo) || 100,
        startBeat: R.a,
        endBeat: R.b,
        startMeasure: st.loop.on ? Math.min(st.loop.a, st.loop.b) : (ctl.startAt || 0),
        endMeasure: st.loop.on ? Math.max(st.loop.a, st.loop.b) : Math.max(0, (ctl.sc?.measures?.length || 1) - 1),
        loopWasOn: !!st.loop.on,
        hadMetro: !!hadMetro,
        sampleRate: sr,
        durationSec: trimmed.length / sr,
        wavBuf,
        audioBuffer,
        createdAt: Date.now(),
      };
      (ctl.vocalRecs ||= {})[lineIdx] = recObj;
      (st.parts[lineIdx] ||= {}).source = 'sung';
      spSaveVocalRec(ctl, lineIdx, recObj);
      ctl.onChange?.();
      const pName = ctl.sc?.lines[lineIdx]?.name || `Part ${lineIdx + 1}`;
      toast(`Recorded ${pName} — now playing your Sung voice instead of MIDI.`);
    } else {
      toast('Recording was too short — sing after the count-in.');
    }
  }
  SP_VREC.chunks = []; SP_VREC.marks = []; SP_VREC.n = 0; SP_VREC.ctl = null;
  ctl?.updateBar?.();
  ctl?.refreshVoicesUI?.();
}

async function spStartVocalRec(ctl, lineIdx) {
  if (SP_VREC.on && SP_VREC.ctl === ctl && SP_VREC.lineIdx === lineIdx) { spStopVocalRec(true); return; }
  if (SP_VREC.starting) return;
  if (SP_VREC.on) spStopVocalRec(false);
  if (typeof GR !== 'undefined' && GR.on && typeof grStop === 'function') grStop(false);
  if (typeof grStopListen === 'function') grStopListen();
  if (SP_PLAY.ctl) spStop();
  const { sc, st } = ctl;
  if (!sc || !sc.lines[lineIdx]) return;
  SP_VREC.starting = true;
  let stream = null;
  try {
    const c = ac();
    await Promise.race([c.resume().catch(() => {}), new Promise(r => setTimeout(r, 1500))]);
    await spPianoReady(sc.events.map(e => e.midi));
    if (typeof grMic === 'function') {
      const m = await grMic();
      stream = m.stream;
      if (typeof grMicReady === 'function') {
        const ok = await grMicReady(m, null);
        if (!ok) { SP_VREC.starting = false; return; }
      }
    } else {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    }
  } catch (e) {
    SP_VREC.starting = false;
    if (typeof grShowMicError === 'function') grShowMicError(ctl.host, e);
    else toast('Microphone not available: ' + (e.message || e));
    return;
  }
  SP_VREC.starting = false;
  const c = ac();
  if (typeof srKeepAwake === 'function') srKeepAwake(c);
  const src = c.createMediaStreamSource(stream);
  const sp = c.createScriptProcessor(4096, 1, 1);
  const mute = c.createGain(); mute.gain.value = 0;
  src.connect(sp); sp.connect(mute).connect(c.destination);
  const R = spRange(ctl);
  const recordedBpm = spBpmAt(sc, R.a) * ((Number(st.tempo) || 100) / 100);
  Object.assign(SP_VREC, {
    on: true, ctl, lineIdx, c, src, sp, mute,
    chunks: [], marks: [], n: 0, T0: 0, endT: 0, R, recordedBpm, hadMetro: !!(st.recHeadphones && st.recMetro),
  });
  sp.onaudioprocess = e => {
    if (!SP_VREC.on) return;
    const d = e.inputBuffer.getChannelData(0);
    SP_VREC.marks.push([SP_VREC.n + d.length, c.currentTime]);
    SP_VREC.chunks.push(new Float32Array(d));
    SP_VREC.n += d.length;
  };
  ctl.refreshVoicesUI?.();
  spPlay(ctl, {
    recordingLine: lineIdx,
    forceCountIn: Math.max(1, Number(st.countIn) || 1),
    noLoop: true,
  });
}

// ---------- the player
const SP_PLAY = { ctl: null, timer: null, raf: 0, master: null };
// the audio-clock time of the sound reaching your ears right now
function spAvDelay() { return (typeof avDelayMs === 'function' ? avDelayMs() : 0) / 1000; }
function spHeardTime(c) { return spHeardRaw(c) - spAvDelay(); }
function spHeardRaw(c) {
  if (typeof srHeard0 === 'function') return srHeard0(c);
  const lat = Math.max(0, Math.min(0.6, Number(c.outputLatency || c.baseLatency) || 0));
  return c.currentTime - lat;
}
let SP_ACTIVE = null;          // the score Space bar plays/stops
function spStop() {
  if (SP_VREC.on) {
    spStopVocalRec(true);
    spHoldStop();
    if (typeof grStopListen === 'function') grStopListen();
    return;
  }
  clearInterval(SP_PLAY.timer); SP_PLAY.timer = null; cancelAnimationFrame(SP_PLAY.raf); SP_PLAY.raf = 0;
  outKill(SP_PLAY.master);
  const ctl = SP_PLAY.ctl; SP_PLAY.master = null; SP_PLAY.ctl = null;
  if (ctl) {
    spStopVocalNodes(ctl);
    ctl._paintPlayhead = null;
    ctl.playing = false; ctl.hideCountOverlay?.(); ctl.updateBar(); ctl.hidePlayhead();
  }
  spHoldStop();
  if (typeof grStopListen === 'function') grStopListen();
}
function spDefaults(st) {
  st.tempo ??= 100; st.countIn ??= 1; st.metronome ??= true; st.pitches ??= 'none'; st.playhead ??= 'beat'; st.nums ??= true; st.colorParts ??= false;
  st.loop ||= { on: false, a: 0, b: 0 }; st.speed ||= { on: false, start: 70, step: 5 }; st.parts ||= {}; st.zoom ??= 0.8;
  st.recMode ??= false; st.recHeadphones ??= false;
  st.recGuide ??= true; st.recMetro ??= false; st.recSelfGuide ??= false; st.gradeGuide ??= false;
  return st;
}
function spRecHear(st, sc, recLi, i) {
  if (st.recHear && Object.prototype.hasOwnProperty.call(st.recHear, i)) return !!st.recHear[i];
  if (i === recLi) return !!st.recSelfGuide;
  return st.recGuide !== false && st.parts[i]?.on !== false;
}
function spRange(ctl) {
  const { sc, st } = ctl, M = sc.measures, P = sc.perf;
  if (st.loop.on && M.length) {
    const a = Math.max(0, Math.min(st.loop.a, st.loop.b, M.length - 1)), b = Math.min(M.length - 1, Math.max(st.loop.a, st.loop.b));
    // the shortest stretch of the performance from measure a to measure b — so a loop over
    // "m. 5–10" takes the 2nd ending if 10 is in it, and "m. 7–8" plays just the 1st ending
    let best = null;
    P.forEach((pa, ja) => {
      if (pa.w !== a) return;
      for (let jb = ja; jb < P.length; jb++) if (P[jb].w === b) { if (!best || jb - ja < best[1] - best[0]) best = [ja, jb]; break; }
    });
    if (best) return { a: P[best[0]].start, b: P[best[1]].start + P[best[1]].len, loop: true };
    return { a: M[a].start, b: M[b].start + M[b].len, loop: true, written: true };
  }
  const from = Math.max(0, Math.min(ctl.startAt || 0, M.length - 1)), j = P.findIndex(x => x.w === from);
  // a selected note (like MuseScore) starts every part right at that note, not at the top of its measure
  const n = ctl.selNote, into = j >= 0 && n && n.m === from ? Math.max(0, Math.min(n.q - M[from].start, P[j].len - 1e-6)) : 0;
  return { a: j >= 0 ? P[j].start + into : 0, b: sc.ptotal, loop: false };
}
// focus & solo can be several lines; stored as arrays (older saves have a single number for focus)
const spFoc = st => st.focus == null ? [] : Array.isArray(st.focus) ? st.focus : [st.focus];
const spSolo = st => st.solo == null ? [] : Array.isArray(st.solo) ? st.solo : [st.solo];
// Like MuseScore: a measure picked on one staff plays only that staff's part(s) (ctl.selLines, not saved);
// otherwise the mixer's Solo buttons decide.
const spSoloNow = ctl => ctl.selLines?.length ? ctl.selLines : spSolo(ctl.st);
// muted or non-soloed parts drop to 0; focused lines play out while other voices drop down
function spLineVol(ctl, i) {
  const st = ctl.st, L = ctl.sc.lines[i];
  if (st.parts[i]?.on === false) return 0;
  const S0 = spSoloNow(ctl).filter(s => ctl.sc.lines[s]);
  if (S0.length && !S0.includes(i)) return 0;
  const base = st.parts[i]?.vol ?? 1;
  const F = spFoc(st).filter(f => ctl.sc.lines[f]); if (!F.length) return base;
  return base * (F.includes(i) ? 1.3 : L?.acc ? 0.35 : 0.2);
}
function spFirstNotes(sc, li, R) {
  const E = sc.pevents || sc.events;
  const e = E.find(ev => ev.line === li && ev.q >= R.a - 1e-9 && ev.q < R.b); if (!e) return [];
  return E.filter(ev => ev.line === li && Math.abs(ev.q - e.q) < 1e-6).map(ev => ev.midi);
}
// give a starting pitch now: one line, or every vocal line together / one after another (low to high)
async function spGivePitch(ctl, which) {
  const { sc } = ctl, c = ac(); c.resume && c.resume();
  await spPianoReady(sc.events.map(e => e.midi));
  const R = spRange(ctl), out = c.createGain(); out.gain.value = 0.9; out.connect(musicOut(c));
  const t = c.currentTime + 0.05, vocal = sc.lines.map((L, i) => i).filter(i => !sc.lines[i].acc);
  if (which === 'together') vocal.forEach(i => spFirstNotes(sc, i, R).forEach(m => spPianoNote(out, t, m, 2.2, 0.6)));
  else if (which === 'order') {
    const order = vocal.map(i => ({ i, low: Math.min(...spFirstNotes(sc, i, R), 999) })).filter(x => x.low < 999).sort((a, b) => a.low - b.low);
    order.forEach((x, k) => spFirstNotes(sc, x.i, R).forEach(m => spPianoNote(out, t + k * 0.9, m, 0.85 + (order.length - k - 1) * 0.9 + 1.2, 0.6)));
  } else spFirstNotes(sc, +which, R).forEach(m => spPianoNote(out, t, m, 1.8, 0.7));
}
// Integrate seconds between two quarter-note positions across any score tempo changes
function spTimeBetweenQ(sc, qA, qB, fac = 1) {
  if (qB <= qA + 1e-9) return 0;
  const T = sc.ptempos || sc.tempos || [{ q: 0, bpm: 100 }];
  let cur = qA, sec = 0;
  for (let i = 0; i < T.length && cur < qB - 1e-9; i++) {
    const nextQ = i + 1 < T.length ? T[i + 1].q : Infinity;
    if (nextQ <= cur + 1e-9) continue;
    const segEnd = Math.min(qB, nextQ);
    if (segEnd > cur) {
      sec += (segEnd - cur) * (60 / (T[i].bpm * (fac || 1)));
      cur = segEnd;
    }
  }
  return sec;
}
function spPlay(ctl, playOpts = null) {
  if (typeof GR !== 'undefined' && GR.on && typeof grStop === 'function') grStop(false);
  if (typeof grStopListen === 'function') grStopListen();
  if (SP_VREC.on && playOpts?.recordingLine == null) spStopVocalRec(false);
  spHoldStop();
  if (SP_PLAY.ctl) {
    const prev = SP_PLAY.ctl;
    clearInterval(SP_PLAY.timer); SP_PLAY.timer = null; cancelAnimationFrame(SP_PLAY.raf); SP_PLAY.raf = 0;
    outKill(SP_PLAY.master);
    spStopVocalNodes(prev);
    prev._paintPlayhead = null;
    if (prev !== ctl) { prev.playing = false; prev.hideCountOverlay?.(); prev.hidePlayhead(); prev.updateBar(); }
    SP_PLAY.master = null; SP_PLAY.ctl = null;
  }
  const { sc, st } = ctl, c = (playOpts?.recordingLine == null && typeof acForPlayback === 'function') ? acForPlayback() : ac();
  c.resume && c.resume();
  if (typeof srKeepAwake === 'function') srKeepAwake(c);
  SP_ACTIVE = ctl;
  const master = playOut(c, 0.9);
  const recVolFor = i => (playOpts?.recordingLine != null)
    ? (st.recHeadphones && spRecHear(st, sc, playOpts.recordingLine, i) ? (st.parts[i]?.vol ?? 1) : 0)
    : spLineVol(ctl, i);
  const gains = sc.lines.map((_, i) => { const g = c.createGain(); g.gain.value = recVolFor(i); g.connect(master); return g; });
  Object.assign(SP_PLAY, { ctl, master });
  ctl.gains = gains; ctl.vocalNodes = []; ctl.playing = true; ctl.iter = 0; ctl.updateBar();
  let R = playOpts?.range ? { ...playOpts.range } : spRange(ctl), iter = 0;
  if (playOpts?.noLoop) R.loop = false;
  const factorAt = it => {
    const basePct = Number(playOpts?.tempoPct || st.tempo) || 100;
    // Speed-up only applies when Loop is actually active
    const ramp = (!playOpts?.tempoPct && !playOpts?.recordingLine && R.loop && st.speed.on)
      ? Math.min(1, ((Number(st.speed.start) || 70) + (Number(st.speed.step) || 5) * it) / 100)
      : 1;
    return (basePct / 100) * ramp;
  };
  const factor = () => factorAt(iter);
  const secPerQ = q => 60 / spBpmAt(sc, q) / factor();
  let countMeta = null;
  // count-in, and starting pitches (each part that's playing, from its first note in the range).
  // Returns how long it lasts; used at the start and (optionally) before every repeat of the loop.
  const countIn = (t0, first) => {
    if (playOpts?.noCountIn) return 0;
    const p0 = sc.perf.find(m => m.start <= R.a + 1e-9 && R.a < m.start + m.len), m0 = (p0 && sc.measures[p0.w]) || sc.measures[0];
    const qSec = secPerQ(R.a);
    let bars = playOpts?.forceCountIn != null ? Number(playOpts.forceCountIn) : (Number(st.countIn) || 0);
    if ((st.pitches !== 'none' || playOpts?.recordingLine != null) && !bars) bars = 1;
    if (!first && !bars) return 0;
    const atPickupStart = !!(m0?.pickup && Math.abs(R.a - (p0?.start ?? 0)) < 1e-6);
    const plan = spPickupCountInPlan(m0, bars, atPickupStart);
    const { nb, bu } = plan;
    const beatSec = bu * qSec;
    const countDur = plan.totalQ * qSec;
    for (const cl of plan.clicks) spClick(master, t0 + cl.q * qSec, cl.accent);
    if (playOpts?.recordingLine != null) {
      const recLi = playOpts.recordingLine;
      const firsts = spFirstNotes(sc, recLi, R);
      const cueDur = Math.max(0.2, countDur - 0.14);
      [...new Set(firsts)].forEach(mi => spPianoNote(master, t0, mi, cueDur, 0.58));
      countMeta = { t0, endT: t0 + countDur, nb, beatSec, qSec, clicks: plan.clicks, totalBeats: plan.clicks.length, lineName: sc.lines[recLi]?.name || 'Voice', firstNote: firsts[0] != null ? grName(firsts[0]) : null };
    } else if (st.pitches !== 'none') {
      const firsts = [];
      sc.lines.forEach((L, li) => {
        if (L.acc && st.pitches !== 'all') return;
        if (st.pitches === 'mine' && (st.parts[li]?.on === false || (spFoc(st).length && !spFoc(st).includes(li)))) return;
        firsts.push(...spFirstNotes(sc, li, R));
      });
      [...new Set(firsts)].forEach(mi => spPianoNote(master, t0, mi, Math.min(nb * beatSec * 0.95, Math.max(0.2, countDur - 0.1)), 0.55));
      if (bars > 0) countMeta = { t0, endT: t0 + countDur, nb, beatSec, qSec, clicks: plan.clicks, totalBeats: plan.clicks.length, lineName: null, firstNote: firsts.length === 1 ? grName(firsts[0]) : null };
    } else if (bars > 0) {
      countMeta = { t0, endT: t0 + countDur, nb, beatSec, qSec, clicks: plan.clicks, totalBeats: plan.clicks.length, lineName: null, firstNote: null };
    }
    return countDur;
  };
  const leadSec = playOpts?.leadSec ?? 0.15;
  const t0 = c.currentTime + leadSec;
  const countDur = countIn(t0, true);
  const pass0StartT = t0 + countDur;
  const walker = { q: R.a, t: pass0StartT };
  ctl.marks = [{ t: c.currentTime, q: R.a, hold: true }, { t: walker.t, q: R.a }];
  if (playOpts?.recordingLine != null && SP_VREC.on) {
    SP_VREC.T0 = pass0StartT;
    SP_VREC.endT = pass0StartT + spTimeBetweenQ(sc, R.a, R.b, factorAt(0));
    // Idea 1A: True Silent Recording by default — cleanly silence master right before recording starts
    // so zero piano / starting-pitch tail bleeds into the mic unless Headphones mode is explicitly enabled.
    if (!st.recHeadphones) {
      const muteAt = Math.max(c.currentTime + 0.01, pass0StartT - 0.05);
      master.gain.setValueAtTime(0.9, Math.max(c.currentTime, muteAt - 0.03));
      master.gain.linearRampToValueAtTime(0.0001, muteAt);
    }
  }
  // Schedule sung-voice AudioBufferSourceNodes for a pass over [passStartBeat, passEndBeat] starting at passStartTime
  const scheduleVocalPass = (passStartBeat, passEndBeat, passStartTime, passIter) => {
    if (playOpts?.ignoreVocalRecs) return;
    spStopVocalNodes(ctl);
    const curFac = factorAt(passIter);
    sc.lines.forEach((_, li) => {
      if (playOpts?.recordingLine === li) return;
      if (playOpts?.recordingLine != null && !(st.recHeadphones && spRecHear(st, sc, playOpts.recordingLine, li))) return;
      if (!spIsLineSung(ctl, li)) return;
      const rec = ctl.vocalRecs?.[li];
      if (!rec || !rec.audioBuffer) return;
      const segStartBeat = Math.max(passStartBeat, rec.startBeat ?? 0);
      const segEndBeat = Math.min(passEndBeat, rec.endBeat ?? sc.ptotal);
      if (segEndBeat <= segStartBeat + 1e-6) return;
      const currentBpm = spBpmAt(sc, segStartBeat) * curFac;
      const recBpm = rec.recordedBpm || 100;
      const playbackRate = Math.max(0.25, Math.min(4, currentBpm / recBpm));
      const delaySec = spTimeBetweenQ(sc, passStartBeat, segStartBeat, curFac);
      let whenSec = passStartTime + delaySec;
      let offsetSec = (segStartBeat - (rec.startBeat ?? 0)) * 60 / recBpm;
      let durBufSec = (segEndBeat - segStartBeat) * 60 / recBpm;
      if (whenSec < c.currentTime) {
        const lateWall = c.currentTime - whenSec;
        offsetSec += lateWall * playbackRate;
        durBufSec -= lateWall * playbackRate;
        whenSec = c.currentTime;
      }
      if (offsetSec < 0) {
        const earlyWall = -offsetSec / playbackRate;
        whenSec += earlyWall;
        durBufSec += offsetSec;
        offsetSec = 0;
      }
      if (durBufSec <= 0.01 || offsetSec >= rec.audioBuffer.duration - 0.01) return;
      durBufSec = Math.min(durBufSec, rec.audioBuffer.duration - offsetSec);
      const wallDur = durBufSec / playbackRate;
      const src = c.createBufferSource(), vg = c.createGain();
      src.buffer = rec.audioBuffer;
      src.playbackRate.setValueAtTime(playbackRate, whenSec);
      vg.gain.setValueAtTime(0.0001, whenSec);
      vg.gain.linearRampToValueAtTime(1, whenSec + Math.min(0.008, wallDur * 0.25));
      if (wallDur > 0.03) {
        vg.gain.setValueAtTime(1, whenSec + wallDur - 0.012);
        vg.gain.linearRampToValueAtTime(0.0001, whenSec + wallDur);
      }
      // Route directly through this voice part's existing GainNode (controlled by volume slider, mute, solo/focus)
      src.connect(vg).connect(ctl.gains[li]);
      src.start(whenSec, offsetSec, durBufSec);
      ctl.vocalNodes.push({ src, vg, li });
    });
  };
  scheduleVocalPass(R.a, R.b, pass0StartT, 0);
  const vocalSigOf = () => `${playOpts?.tempoPct || st.tempo}|${R.a}|${R.b}|${R.loop}|${sc.lines.map((_, i) => spIsLineSung(ctl, i) ? 1 : 0).join(',')}`;
  let lastVocalSig = vocalSigOf();
  // Estimate the current quarter-note beat at audio time `now` from ctl.marks
  const beatAtTime = nowT => {
    const M = ctl.marks;
    if (!M || !M.length) return R.a;
    let i = M.length - 1; while (i > 0 && M[i].t > nowT) i--;
    const a = M[i], b = M[i + 1];
    return a.hold || !b || b.jump ? a.q : a.q + (b.q - a.q) * Math.max(0, Math.min(1, (nowT - a.t) / ((b.t - a.t) || 1)));
  };
  // what happens at each position: notes, spoken cues, metronome beats, tempo changes
  const byQ = new Map(); const at = q => { const k = spKey(q); if (!byQ.has(k)) byQ.set(k, { q, evs: [], spks: [], beat: null }); return byQ.get(k); };
  for (const e of sc.pevents) {
    if (playOpts?.resumeNotes && e.q < R.a - 1e-9 && e.q + e.dur > R.a + 1e-9) {
      at(R.a).evs.push({ ...e, q: R.a, dur: e.q + e.dur - R.a });
    } else {
      at(e.q).evs.push(e);
    }
  }
  for (const se of sc.pspokenEvents || []) at(se.q).spks.push(se);
  for (const b of sc.pbeats) at(b.q).beat = b;
  for (const t of sc.ptempos) at(t.q);
  const stops = [...byQ.values()].sort((x, y) => x.q - y.q);
  const firstIdx = q => { let i = 0; while (i < stops.length && stops[i].q < q - 1e-9) i++; return i; };
  let si = firstIdx(R.a), ending = 0;
  const step = () => {
    const now = c.currentTime, horizon = now + 0.15;
    if (!playOpts?.range) {
      const nr = spRange(ctl);                                   // loop range / loop on-off can change while playing
      if (playOpts?.noLoop) nr.loop = false;
      if (nr.a !== R.a || nr.b !== R.b || nr.loop !== R.loop) {
        R = nr;
        if (walker.q < R.a - 1e-9 || walker.q >= R.b - 1e-9) { walker.q = R.a; ctl.marks.push({ t: walker.t, q: R.a, jump: true }); }
        si = firstIdx(walker.q);
      }
    }
    const curSig = vocalSigOf();
    if (curSig !== lastVocalSig) {
      lastVocalSig = curSig;
      const curQ = beatAtTime(now);
      if (curQ >= R.a - 1e-6 && curQ < R.b - 1e-6 && now >= pass0StartT - 1e-3) {
        scheduleVocalPass(curQ, R.b, now, iter);
      }
    }
    ctl.gains.forEach((g, i) => { const v = recVolFor(i); if (Math.abs(g.gain.value - v) > 1e-3) g.gain.setTargetAtTime(v, now, 0.03); });
    let guard = 0;
    while (walker.t < horizon && !ending && guard++ < 500) {
      const s = stops[si];
      if (s && s.q < R.b - 1e-9) {
        walker.t += (s.q - walker.q) * secPerQ(walker.q); walker.q = s.q; ctl.marks.push({ t: walker.t, q: s.q });
        const stale = walker.t < now - 0.12;   // skip stale missed notes after a resize/pause so they never crash together
        const sp = secPerQ(s.q);
        if (!stale) {
          for (const e of s.evs) {
            if (playOpts?.recordingLine != null) {
              if (!st.recHeadphones) continue;
              if (!spRecHear(st, sc, playOpts.recordingLine, e.line)) continue;
              if (e.line === playOpts.recordingLine) {
                const len = Math.min(e.q + e.dur, R.b) - e.q;
                spPianoNote(ctl.gains[e.line], Math.max(now, walker.t), e.midi, len * sp * 0.97, 0.72);
                continue;
              }
            } else {
              if (st.parts[e.line]?.on === false) continue;
              const soloSet = spSoloNow(ctl).filter(x => sc.lines[x]);
              if (soloSet.length && !soloSet.includes(e.line)) continue;
            }
            // Skip MIDI notes when this part is in Sung mode with a valid recording
            if (!playOpts?.ignoreVocalRecs && spIsLineSung(ctl, e.line)) continue;
            const len = Math.min(e.q + e.dur, R.b) - e.q;
            spPianoNote(ctl.gains[e.line], Math.max(now, walker.t), e.midi, len * sp * 0.97);
          }
          if (s.spks.length) {
            let bestDest = null, bestVol = -1;
            for (const se of s.spks) {
              const li = se.line;
              const hasLine = li != null && ctl.gains[li];
              if (playOpts?.recordingLine != null) {
                if (!st.recHeadphones) continue;
                if (hasLine && !spRecHear(st, sc, playOpts.recordingLine, li)) continue;
              } else if (hasLine) {
                if (st.parts[li]?.on === false) continue;
                const soloSet = spSoloNow(ctl).filter(x => sc.lines[x]);
                if (soloSet.length && !soloSet.includes(li)) continue;
              }
              if (hasLine && !playOpts?.ignoreVocalRecs && spIsLineSung(ctl, li)) continue;
              const v = hasLine ? recVolFor(li) : 1;
              if (v > 1e-4 && v > bestVol) { bestVol = v; bestDest = hasLine ? ctl.gains[li] : master; }
            }
            if (bestDest) spSpokenClick(bestDest, Math.max(now, walker.t));
          }
          const anySungHasMetro = !playOpts?.ignoreVocalRecs && sc.lines.some((_, li) => spIsLineSung(ctl, li) && spLineVol(ctl, li) > 0 && ctl.vocalRecs?.[li]?.hadMetro);
          const allowMetro = playOpts?.recordingLine != null
            ? !!(st.recHeadphones && st.recMetro)
            : (!playOpts?.noMetro && !anySungHasMetro && !!st.metronome);
          if (s.beat && allowMetro) spClick(master, Math.max(now, walker.t), s.beat.accent);
        }
        si++;
      } else {
        walker.t += (R.b - walker.q) * secPerQ(walker.q); walker.q = R.b; ctl.marks.push({ t: walker.t, q: R.b });
        if (R.loop && !playOpts?.noLoop) {
          iter++; walker.q = R.a; si = firstIdx(R.a); ctl.iter = iter;
          ctl.marks.push({ t: walker.t, q: R.a, jump: true, hold: true });
          if (st.countEvery) { walker.t += countIn(walker.t, false); ctl.marks.push({ t: walker.t, q: R.a }); }   // count in again
          scheduleVocalPass(R.a, R.b, walker.t, iter);
        }
        else ending = walker.t;
      }
    }
    if (ctl.marks.length > 400) ctl.marks = ctl.marks.filter(m => m.t > now - 2).concat([]);
    if (ending && now > ending + 0.3) spStop();
    // Keep playhead moving if Windows WebView2 throttles or drops rAF during window resize / fullscreen.
    if (SP_PLAY.ctl === ctl && performance.now() - lastFrameAt > 55) paintFrame(true);
  };
  let lastFrameAt = 0;
  const paintFrame = (rearmRaf = false) => {
    if (SP_PLAY.ctl !== ctl) return false;
    lastFrameAt = performance.now();
    try {
      const heard = spHeardTime(c);
      const inCount = !!(countMeta && heard < countMeta.endT);
      ctl.drawPlayhead(heard, inCount);
      if (countMeta) {
        if (inCount) {
          let bNum = 1;
          if (countMeta.clicks?.length) {
            let activeCl = countMeta.clicks[0];
            for (const cl of countMeta.clicks) if (heard >= countMeta.t0 + cl.q * countMeta.qSec - 1e-4) activeCl = cl;
            bNum = activeCl.beatNum;
          } else {
            const bi = Math.max(0, Math.floor((heard - countMeta.t0) / countMeta.beatSec + 1e-6));
            bNum = (bi % countMeta.nb) + 1;
          }
          const cue = playOpts?.recordingLine != null
            ? `Sing <b>${esc(countMeta.lineName)}</b>${countMeta.firstNote ? ` · start on <b>${countMeta.firstNote}</b>` : ''}`
            : countMeta.firstNote ? `start on <b>${countMeta.firstNote}</b>` : '';
          ctl.showCountOverlay?.(String(bNum), cue, bNum === 1);
        } else if (playOpts?.recordingLine != null) {
          const bi = Math.max(0, Math.floor((heard - countMeta.endT) / countMeta.beatSec + 1e-6));
          const bNum = (bi % countMeta.nb) + 1;
          ctl.showRecOverlay?.(`Recording <b>${esc(countMeta.lineName)}</b> · ${st.recHeadphones ? 'Headphones' : 'Silent (pure voice)'}`, bNum, bNum === 1);
        } else {
          ctl.hideCountOverlay?.();
        }
      }
    } catch { }
    if (rearmRaf && !SP_PLAY.raf && SP_PLAY.ctl === ctl) SP_PLAY.raf = requestAnimationFrame(frame);
    return true;
  };
  const frame = () => {
    SP_PLAY.raf = 0;
    if (paintFrame(false)) SP_PLAY.raf = requestAnimationFrame(frame);
  };
  ctl._paintPlayhead = () => paintFrame(true);
  step(); SP_PLAY.timer = setInterval(step, 25);
  if (!SP_PLAY.raf) SP_PLAY.raf = requestAnimationFrame(frame);
  if (!playOpts?.recordingLine && !playOpts?._retried && typeof watchPlaybackClock === 'function') {
    watchPlaybackClock(c, () => SP_PLAY.ctl === ctl && SP_PLAY.master === master, () => {
      if (SP_PLAY.ctl === ctl && SP_PLAY.master === master) spPlay(ctl, { ...(playOpts || {}), _retried: true });
    });
  }
  const q0 = 60 / spBpmAt(sc, R.a) / factorAt(0);
  return {
    when0: pass0StartT,
    q: q0,
    master,
    timeAt(pos) { return pass0StartT + pos * q0; },
  };
}

// ---------- Score Practice Looper Grading (Sight-Reading-equivalent grading on any voice part & measure range)
function spGradeLine(ctl) {
  const { sc, st } = ctl;
  if (!sc || !sc.lines.length) return 0;
  if (st.gradeLine != null && sc.lines[st.gradeLine]) return +st.gradeLine;
  const S0 = spSolo(st).filter(i => sc.lines[i]);
  if (S0.length) {
    const sVocal = S0.find(i => !sc.lines[i].acc);
    return sVocal != null ? sVocal : S0[0];
  }
  const F = spFoc(st).filter(i => sc.lines[i]);
  if (F.length) {
    const fVocal = F.find(i => !sc.lines[i].acc);
    return fVocal != null ? fVocal : F[0];
  }
  const firstVocal = sc.lines.findIndex(L => !L.acc);
  return firstVocal >= 0 ? firstVocal : 0;
}
function spGradeRange(ctl) {
  const { sc, st } = ctl;
  if (!sc) return { a: 0, b: 0, loop: false };
  if (st.loop.on && sc.measures.length) return spRange(ctl);
  // If the user dragged a multi-measure range without Loop on, grade that exact range;
  // otherwise start from the selected measure (ctl.startAt) through the end (and trim cleanly on early Stop).
  if (sc.measures.length && st.loop.a !== st.loop.b) {
    const a = Math.max(0, Math.min(st.loop.a, st.loop.b, sc.measures.length - 1));
    const b = Math.min(sc.measures.length - 1, Math.max(st.loop.a, st.loop.b));
    const P = sc.perf;
    let best = null;
    P.forEach((pa, ja) => {
      if (pa.w !== a) return;
      for (let jb = ja; jb < P.length; jb++) if (P[jb].w === b) { if (!best || jb - ja < best[1] - best[0]) best = [ja, jb]; break; }
    });
    if (best) return { a: P[best[0]].start, b: P[best[1]].start + P[best[1]].len, loop: false };
    return { a: sc.measures[a].start, b: sc.measures[b].start + sc.measures[b].len, loop: false, written: true };
  }
  return spRange(ctl);
}
function spExpectedNotes(ctl, lineIdx, R, shift = 0) {
  const { sc, st } = ctl;
  if (!sc) return [];
  const fac = (Number(st.tempo) || 100) / 100;
  const q0 = 60 / spBpmAt(sc, R.a) / fac;
  const raw = (sc.pevents || sc.events)
    .filter(e => e.line === lineIdx && e.q >= R.a - 1e-6 && e.q < R.b - 1e-6)
    .sort((a, b) => a.q - b.q || b.midi - a.midi);
  // Deduplicate simultaneous chord notes in the same voice line (keep highest note at each attack time)
  const dedup = [];
  for (const e of raw) {
    const prev = dedup[dedup.length - 1];
    if (prev && Math.abs(e.q - prev.q) < 1e-3) continue;
    dedup.push(e);
  }
  const exp = [];
  let lastPm = -1, idxInBar = 0;
  for (const e of dedup) {
    const pm = e.pm ?? e.m;
    idxInBar = pm === lastPm ? idxInBar + 1 : 1;
    lastPm = pm;
    const tSec = spTimeBetweenQ(sc, R.a, e.q, fac);
    const endQ = Math.min(e.q + e.dur, R.b);
    const durSec = Math.max(0.04, spTimeBetweenQ(sc, e.q, endQ, fac));
    const perfM = sc.perf?.[pm];
    const dq = perfM ? (e.q - perfM.start) : (e.q - (sc.measures[e.m]?.start || 0));
    const barNum = Number(sc.measures[e.m]?.num) || (e.m + 1);
    exp.push({
      t: tSec / q0,
      len: durSec / q0,
      midi: e.midi == null ? null : e.midi + shift,
      writtenMidi: e.midi,
      bar: barNum,
      idx: idxInBar,
      m: e.m,
      pm,
      dq,
      pq: e.q,
      dur: e.dur,
      line: lineIdx,
    });
  }
  return exp;
}
async function spGradeStart(ctl, btn, inputOverride = null) {
  if (typeof GR === 'undefined') return toast('Grading engine not loaded.');
  if (GR.on) { grStop(true); return; }
  if (GR.starting) { GR.cancelStart = true; return; }
  if (SP_VREC.on) spStopVocalRec(false);
  if (SP_PLAY.ctl) spStop();
  spHoldStop();
  const { sc, st, host } = ctl;
  if (!sc) return;
  const lineIdx = spGradeLine(ctl);
  const line = sc.lines[lineIdx];
  const R = spGradeRange(ctl);
  const shift = (typeof GR_VOICE_SHIFT !== 'undefined' ? GR_VOICE_SHIFT[st.gradeVoice || 'written'] : 0) || 0;
  const exp = spExpectedNotes(ctl, lineIdx, R, shift);
  if (!exp.length) return toast(`No notes found for ${line?.name || 'this part'} in the selected measure range.`);
  // 'mic' (sing: pitch + rhythm) or 'tap' (Space / touch: rhythm). Rhythm into the mic ('rhythm', from older
  // settings) is tapped now: clapping was too unreliable to grade.
  let mode = inputOverride || st.gradeMode || 'mic'; if (mode === 'rhythm') mode = 'tap';
  const tap = mode === 'tap';
  const gradePitch = mode === 'mic';
  GR.starting = true; GR.cancelStart = false;
  const idleBtnHTML = btn ? btn.innerHTML : null;
  let mic = null, c0 = null;
  try {
    c0 = ac();
    await grResume(c0);
    if (c0.state !== 'running') return toast('Sound is not running yet. Press Grade again.');
    if (!tap) {
      try { mic = await grMic(); } catch (e) {
        if (typeof grShowMicError === 'function') grShowMicError(host, e, () => spGradeStart(ctl, btn, 'tap'), () => spGradeStart(ctl, btn, mode));
        else toast('Microphone not available: ' + e.message);
        return;
      }
      const ok = await grMicReady(mic, btn);
      if (!ok) {
        if (btn && idleBtnHTML) { btn.innerHTML = idleBtnHTML; btn.classList.remove('on'); }
        return;
      }
      await grResume(mic.c);
    }
  } finally { GR.starting = false; GR.cancelStart = false; }
  await spPianoReady(sc.events.map(e => e.midi)).catch(() => {});
  const c = tap ? c0 : mic.c;
  document.getElementById('gr-card')?.remove();
  host.__grResult = null;
  ctl.drawGradeMarks?.();
  if (typeof srKeepAwake === 'function') srKeepAwake(c);
  GR.out = playOut(c, 1);

  const fac = (Number(st.tempo) || 100) / 100;
  const q0 = 60 / spBpmAt(sc, R.a) / fac;
  const p0 = sc.perf.find(m => m.start <= R.a + 1e-9 && R.a < m.start + m.len), m0 = (p0 && sc.measures[p0.w]) || sc.measures[0];
  const bars = Math.max(1, Number(st.countIn) || 1);
  const atPickupStart = !!(m0?.pickup && Math.abs(R.a - (p0?.start ?? 0)) < 1e-6);
  const plan = spPickupCountInPlan(m0, bars, atPickupStart);
  const { nb, bu } = plan;
  const beatSec = bu * q0, countBeats = plan.clicks.length;
  const t0 = c.currentTime + 0.3;
  for (const cl of plan.clicks) grClick(c, t0 + cl.q * q0, cl.accent);
  const firstMidi = exp[0].midi;
  const countDur = plan.totalQ * q0;
  if (!tap && firstMidi != null) {
    grTone(c, t0, grCueMidi(firstMidi), Math.max(0.2, countDur - 0.14));
  }
  const T0 = t0 + countDur;
  const last = exp[exp.length - 1];
  const end = T0 + (last.t + last.len) * q0 + 0.8;
  // Metronome clicks while performing. They're always scheduled, through their own volume, so the
  // Metronome button can turn them on or off in the middle of a take (it used to cancel the take,
  // leaving the mic open and the Grade button stuck).
  const metroG = c.createGain(); metroG.gain.value = st.metronome ? 0.45 : 0; metroG.connect(GR.out.clk);
  const gradeBeats = [];
  for (const b of sc.pbeats) {
    if (b.q >= R.a - 1e-6 && b.q < R.b - 1e-6) {
      const dt = spTimeBetweenQ(sc, R.a, b.q, fac);
      spClick(metroG, T0 + dt, b.accent);
      const pm = sc.perf.find(m => b.q >= m.start - 1e-9 && b.q < m.start + m.len - 1e-9);
      const mm = (pm && sc.measures[pm.w]) || m0;
      const mNb = (mm.bt === 8 && mm.beats % 3 === 0 && mm.beats > 3) ? mm.beats / 3 : mm.beats;
      gradeBeats.push({ t: T0 + dt, beatNum: b.beatNum || 1, nb: mNb });
    }
  }
  // Optional quiet guide of other parts during grading (OFF by default — opt-in for headphones)
  if (st.gradeGuide && !tap) {
    // Own volume, so the Metronome button and its level don't change the guide. Piano when the
    // samples are loaded, plain tones otherwise. Same clock as the grade window (T0).
    const guideG = c.createGain(); guideG.gain.value = 0.5; guideG.connect(GR.out);
    for (const e of sc.pevents) {
      if (e.line === lineIdx || st.parts[e.line]?.on === false) continue;
      if (e.q < R.a - 1e-6 || e.q >= R.b - 1e-6) continue;
      const dt = spTimeBetweenQ(sc, R.a, e.q, fac);
      const durSec = spTimeBetweenQ(sc, e.q, Math.min(e.q + e.dur, R.b), fac);
      const gv = st.parts[e.line]?.vol ?? 1, pn = SP_PIANO.buffers?.[spNoteName(e.midi)];
      if (pn) spPianoNote(guideG, T0 + dt, e.midi, Math.max(0.05, durSec * 0.9), 0.22 * gv);   // no samples: stay silent rather than play a louder plain tone
    }
  }
  // Build playhead marks on clock `c` so the score playhead glides smoothly across the measures while grading
  const marks = [{ t: c.currentTime, q: R.a, hold: true }, { t: T0, q: R.a }];
  const stopQs = [...new Set(sc.pevents.filter(e => e.q >= R.a - 1e-6 && e.q <= R.b + 1e-6).map(e => e.q).concat([R.b]))].sort((a, b) => a - b);
  for (const sq of stopQs) marks.push({ t: T0 + spTimeBetweenQ(sc, R.a, sq, fac), q: sq });
  ctl.marks = marks;

  // Persist attempt history per (score, line, range)
  const histKey = `${st.fileId}|${lineIdx}|${R.a.toFixed(2)}-${R.b.toFixed(2)}`;
  ctl.grHistByKey ||= {};
  const tl = exp.map(e => ({ t: e.t, len: e.len, midi: e.midi, rest: false }));
  tl.grHist = (ctl.grHistByKey[histKey] ||= []);

  const mStartNum = exp[0]?.bar ?? (sc.measures[st.loop.on ? Math.min(st.loop.a, st.loop.b) : (ctl.startAt || 0)]?.num || '1');
  const mEndNum = exp[exp.length - 1]?.bar ?? (sc.measures[st.loop.on ? Math.max(st.loop.a, st.loop.b) : sc.measures.length - 1]?.num || String(sc.measures.length));
  const rangeLabel = String(mStartNum) === String(mEndNum) ? `m. ${mStartNum}` : `m. ${mStartNum}–${mEndNum}`;
  const effBpm = Math.round(spBpmAt(sc, R.a) * fac);
  const meta = {
    mode: gradePitch ? 'solfege' : 'rhythm',
    partName: line?.name || 'Score',
    modeLabel: `${line?.name || 'Score'} (${rangeLabel})`,
    fileId: st.fileId,
    lineIdx,
    range: R,
    settings: { ts: `${m0.beats}/${m0.bt}`, tempo: st.tempo, effBpm, gradeVoice: st.gradeVoice || 'written', countIn: bars, metronome: !!st.metronome },
    beatSec, countBeats, t0, avDelay: avDelayMs(),
  };
  let lat = null;
  try {
    const outLat = Math.max(0, c.currentTime - spHeardRaw(c));
    lat = outLat + spAvDelay();
    if (!isFinite(lat)) lat = null;
  } catch { lat = null; }

  const rec = tap ? null : { sr: c.sampleRate, chunks: [], marks: [], n: 0 };
  const idleHTML = idleBtnHTML;              // the label from before "Mic starting…", so the button doesn't keep saying it
  let gradeRaf = 0;
  const onFinish = () => {
    cancelAnimationFrame(gradeRaf); gradeRaf = 0;
    ctl._paintPlayhead = null;
    ctl.hideCountOverlay?.();
    ctl.hidePlayhead?.();
    ctl.updateBar?.();
  };
  Object.assign(GR, {
    on: true,
    trimEarlyStop: true,
    input: tap ? 'tap' : 'mic',
    c,
    taps: tap ? [] : null,
    an: tap ? null : mic.an,
    rec,
    meta,
    buf: new Float32Array(2048),
    poll: 0,
    frames: [],
    host,
    exp,
    q: q0,
    T0,
    end,
    btn,
    idleHTML,
    onFinish,
    metroGain: metroG,
    lat,
    gradePitch,
    tl,
    retry: () => spGradeStart(ctl, btn, mode),
  });
  if (btn) {
    btn.innerHTML = IC('ico:stop') + (tap ? ' Stop (tapping)' : ' Stop & grade <i class="gr-lvl" aria-hidden="true"></i>');
    btn.classList.add('on');
  }
  if (tap && typeof grMountTapPad === 'function') grMountTapPad(host);
  if (document.activeElement?.tagName === 'BUTTON') document.activeElement.blur();

  const scoreEl = ctl.root?.querySelector('.sp-score');
  const startNoteLbl = firstMidi != null ? grName(firstMidi) : null;
  let lastAnimAt = 0;
  const paintGrade = (rearmRaf = false) => {
    if (!GR.on || GR.host !== host) return false;
    lastAnimAt = performance.now();
    try {
      const heard = spHeardTime(c);
      const inCount = heard < T0;
      ctl.drawPlayhead(heard, inCount);
      if (inCount) {
        let activeCl = plan.clicks[0] || { beatNum: 1 };
        for (const cl of plan.clicks) if (heard >= t0 + cl.q * q0 - 1e-4) activeCl = cl;
        const bNum = activeCl.beatNum;
        if (typeof grUpdateVisualMetro === 'function') grUpdateVisualMetro(scoreEl, nb, bNum, true);
        ctl.showCountOverlay?.(String(bNum), `Grade <b>${esc(line?.name || 'Part')}</b> (${rangeLabel})${!tap && startNoteLbl ? ` · start on <b>${startNoteLbl}</b>` : tap ? ' · tap on each note' : ''}`, bNum === 1);
      } else {
        ctl.hideCountOverlay?.();
        let activeGb = null;
        for (const gb of gradeBeats) if (heard >= gb.t - 1e-4) activeGb = gb;
        if (typeof grUpdateVisualMetro === 'function') grUpdateVisualMetro(scoreEl, activeGb?.nb || nb, activeGb ? activeGb.beatNum : 0, false);
      }
    } catch { }
    if (rearmRaf && !gradeRaf && GR.on && GR.host === host) gradeRaf = requestAnimationFrame(animFrame);
    return true;
  };
  const animFrame = () => {
    gradeRaf = 0;
    if (paintGrade(false)) gradeRaf = requestAnimationFrame(animFrame);
  };
  ctl._paintPlayhead = () => paintGrade(true);
  gradeRaf = requestAnimationFrame(animFrame);

  GR.timer = setInterval(() => {
    const now = c.currentTime;
    if (GR.on && GR.host === host && performance.now() - lastAnimAt > 55) paintGrade(true);
    if (tap) { if (now > GR.end) grStop(true); return; }
    const { an, buf } = GR; if (!an) return;
    if (now > GR.end) { grStop(true); return; }
    an.getFloatTimeDomainData(buf);
    const W = Math.min(buf.length, Math.round(c.sampleRate * 0.02));
    let s = 0; for (let i = buf.length - W; i < buf.length; i++) s += buf[i] * buf[i];
    const rms = Math.sqrt(s / W);
    const f = grPitchDue(now) ? muDetectPitch(buf, c.sampleRate, GR_MIN_RMS, GR_PITCH_OPTS).f : -1;   // see grPitchDue in grade.js
    if (++GR.poll % 6 === 0) {
      const dot = btn?.querySelector('.gr-lvl');
      if (dot) dot.classList.toggle('hot', rms >= GR_MIN_RMS);
    }
    GR.frames.push({ t: now, rms, f });
  }, 10);
}
function spListenGrade(ctl, tempo, opts) {
  const G = ctl.host?.__grResult;
  if (!ctl.sc || !G) return null;
  const R = G.range || spGradeRange(ctl);
  return spPlay(ctl, {
    range: R,
    tempoPct: tempo || ctl.st.tempo || 100,
    noCountIn: true,
    leadSec: 0.35,
    noMetro: !!opts?.noMetro,
    noLoop: true,
    ignoreVocalRecs: true,
  });
}

// ---------- UI
// The renderer closes a start repeat that has no end by drawing an end repeat on the last bar it was
// given. That sign isn't in the score, so it can't be played or deleted (and one page of a longer score
// often starts a repeat that ends on the next page). Call between load() and render().
function spDropInventedRepeat(osmd, xml) {
  const written = String(xml).split('</part>').some(part =>
    /<repeat\b[^>]*direction=["']backward["']/.test(part.split(/<measure[\s>]/).pop()));
  const last = osmd.Sheet?.SourceMeasures?.at(-1);
  if (written || !last) return;
  const END = window.opensheetmusicdisplay.RepetitionInstructionEnum.BackJumpLine;
  const marks = last.LastRepetitionInstructions;       // read-only list: edit it in place
  marks.splice(0, marks.length, ...marks.filter(r => r.type !== END));
}
function spApplyAll() { Object.values(SP_CACHE).forEach(c => c.root?.isConnected && c.applyCtl?.()); }
// Score practice bar: the same movable bar and standard order as sight reading
// (what's on the page → playing it → what's written on the music → tools)
const SP_BARCFG = { key: 'spBar', ctl: true, defaults: ['file', 'play', 'tempo', 'metronome', 'loop', 'range', 'spots', 'grade', 'voices', 'nums', 'solfege', 'counts', 'layout', 'gap', 'zoom', 'settings'], groups: ['play', 'nums', 'grade'], breaks: ['nums'] };
const SP_CACHE = {};
// A Library score's file was replaced: open players of it read it again.
function spScoreChanged(fileId) {
  delete SP_XML[fileId];
  for (const [k, c] of Object.entries(SP_CACHE)) {
    if (c.st.fileId !== fileId) continue;
    if (SP_PLAY.ctl === c) spStop();
    delete SP_CACHE[k];
  }
  mountSightHosts();
}
function mountScore(host, st, onChange0, key) {
  spDefaults(st);
  // every change is also remembered per score, so reopening or switching back restores it
  const onChange = () => { try { (S.scoreSettings ||= {})[st.fileId] = JSON.parse(JSON.stringify(st)); } catch { } onChange0 && onChange0(); };
  const ck = key || st.fileId;
  const cached = SP_CACHE[ck];
  if (cached && cached.st === st && cached.root) {             // re-attach the already-drawn score
    if (cached.host?.__grResult && !host.__grResult) host.__grResult = cached.host.__grResult;
    host.innerHTML = ''; host.appendChild(cached.root); cached.host = host;
    host.__grRedraw = () => cached.drawGradeMarks?.();
    host.__listen = (tempo, opts) => spListenGrade(cached, tempo, opts);
    host.__listenStop = () => spStop();
    cached.relayout(); cached.fillFiles?.(); return cached;
  }
  if (cached && SP_PLAY.ctl === cached) spStop();
  const root = document.createElement('div'); root.className = 'sp-root';
  const BAR = {
    file: () => `<span class="sp-grp" data-ctl="file"><select class="sp-file" data-spk="file" title="Switch score"></select><button data-sp="addscore" title="${HAS_SERVER ? 'Add a score file (MusicXML / MuseScore)' : 'Add a score file (MusicXML)'}" aria-label="Add a score file">${IC('ico:plus')}</button><button data-sp="remscore" title="Remove this score from the list" aria-label="Remove this score from the list" hidden>${IC('ico:trash')}</button></span>`,
    play: () => `<button data-sp="play" data-ctl="play" class="sp-primary">${IC('ico:play')} Play</button>`,
    tempo: () => `<span class="sp-step" data-ctl="tempo" title="Tempo (BPM &amp; percent of original score tempo)"><button data-sp="tempo-step" data-d="-5" title="Slower (-5%)" aria-label="Slower">${IC('ico:minus')}</button><output class="sp-bpm" data-sp="tempo-edit" title="Click to type a BPM"></output><button data-sp="tempo-step" data-d="5" title="Faster (+5%)" aria-label="Faster">${IC('ico:plus')}</button><button class="sp-treset" data-sp="tempo-reset" title="Reset to 100% original score tempo" aria-label="Reset tempo to 100%" hidden>${IC('ico:reload')}</button></span>`,
    metronome: () => `<button data-sp="metro" data-ctl="metronome" title="Metronome clicks while playing">Metronome</button>`,
    loop: () => `<button data-sp="loop" data-ctl="loop" title="Loop the selected measures (click or drag on the music to choose them)"><span class="sp-looplbl">Loop</span></button>`,
    range: () => `<span class="sp-range" data-ctl="range">m. <input type="number" min="1" data-spk="from" title="First measure"> – <input type="number" min="1" data-spk="to" title="Last measure"></span>`,
    verse: () => `<span class="sp-verse" data-ctl="verse"></span>`,   // filled in by score-verses.js when the song has verses
    spots: () => `<button data-sp="spots" data-ctl="spots" class="sp-drop-btn" title="Rehearsal list: saved spots to step through">Spots <span class="sp-caret" aria-hidden="true">▾</span></button>`,
    grade: () => `<span class="sp-grp sp-grade-ctl" data-ctl="grade"><button data-sp="grade" title="Grade your performance of the selected voice part over the active loop (or full score)"><span class="sp-grlbl">Grade</span></button><button data-sp="grade-menu" title="Choose which voice part to grade and grading mode" aria-label="Grading options">▾</button></span>`,
    voices: () => `<button data-sp="voices" data-ctl="voices" class="sp-drop-btn" title="Voice parts mixer: per-part volume, Focus, and Solo"><span class="sp-voicelbl">Voices</span> <span class="sp-caret" aria-hidden="true">▾</span></button>`,
    zoom: () => `<span class="sp-zoom" data-ctl="zoom"><button data-sp="zoom" data-d="-0.1" title="Smaller" aria-label="Zoom out">${IC('ico:minus')}</button><button type="button" class="tb-zpct" data-sp="zoom-reset" title="Reset zoom to 100%">100%</button><button data-sp="zoom" data-d="0.1" title="Bigger" aria-label="Zoom in">${IC('ico:plus')}</button></span>`,
    settings: () => `<button data-sp="settings" class="sp-drop-btn" title="Settings: count-in, display, vocal recording, speed-up, and which buttons show here">Settings <span class="sp-caret" aria-hidden="true">▾</span></button>`,
  };
  const spBarHTML = () => `<div class="sp-top">
      ${BAR.file()}<span class="tb-div" aria-hidden="true"></span>${BAR.play()}${BAR.loop()}${BAR.range()}${BAR.verse()}${BAR.tempo()}${BAR.metronome()}${BAR.spots()}
      <span class="sr-sp"></span>
      ${BAR.grade()}${typeof GR_RECENT !== 'undefined' && GR_RECENT.length ? `<button data-sp="grrecent" title="View recent grading attempts">Recent (${GR_RECENT.length})</button>` : ''}${typeof window.HW_TEACHER?.openAssignFromScore === 'function' ? `<button data-sp="assign" title="Assign this score as Online Homework">Assign</button>` : ''}${typeof SHOW_SCAN_FIX !== 'undefined' && SHOW_SCAN_FIX ? `<button data-sp="editscore" title="Fix notes, rhythms, lyrics or markings, starting at this measure">Edit</button>` : ''}${BAR.voices()}${BAR.settings()}
    </div>`;
  root.innerHTML = `${spBarHTML()}
    <div class="sp-custom" hidden></div>
    <div class="sp-tabs sp-custom" hidden></div>
    <div class="sp-spots" hidden></div>
    <div class="sp-voices" hidden></div>
    <div class="sp-choir" hidden></div>
    <div class="sp-hint"></div>
    <div class="sp-body-wrap">
      <div class="sp-main-col">
        <div class="sp-score-tools">${BAR.zoom()}${typeof window.toggleNotationFS === 'function' ? `<button type="button" class="sp-fs-btn" data-sp="fullscreen" title="Classroom Fullscreen Notation (F)" aria-label="Fullscreen notation">${IC('ico:fullscreen')}</button>` : ''}</div>
        <div class="sp-score"><div class="sp-osmd"></div><div class="sp-ov"><div class="sp-sel"></div><div class="sp-mhl" hidden></div><div class="sp-lbls"></div><div class="sp-grov"></div><div class="sp-ph" hidden></div></div></div>
      </div>
      <div class="sp-settings" hidden></div>
    </div>`;
  host.innerHTML = ''; host.appendChild(root);
  const $q = s => root.querySelector(s);
  const ctl = { st, host, root, sc: null, osmd: null, playing: false, marks: [], startAt: 0, iter: 0, pick: null, vocalRecs: {}, vocalNodes: [], onChange, __accOpen: { play: true, labels: true } };
  root.__spCtl = ctl;
  SP_CACHE[ck] = ctl;
  host.__grRedraw = () => ctl.drawGradeMarks?.();
  host.__listen = (tempo, opts) => spListenGrade(ctl, tempo, opts);
  host.__listenStop = () => spStop();
  const status = msg => { $q('.sp-hint').textContent = msg || ''; };
  const mNum = i => ctl.sc?.measures[i]?.num ?? String(i + 1);
  const mIdx = txt => { const M = ctl.sc?.measures || []; const i = M.findIndex(m => m.num === String(txt).trim()); return i >= 0 ? i : Math.max(0, Math.min(M.length - 1, (parseInt(txt) || 1) - 1)); };
  const SP_CTLS = [
    ['Top bar', [['file', 'Score list'], ['play', 'Play'], ['tempo', 'Tempo'], ['metronome', 'Metronome'], ['loop', 'Loop'], ['range', 'Measure range boxes'], ['verse', 'Verse'], ['spots', 'Spots'], ['grade', 'Grade'], ['voices', 'Voices']]],
    ['Display & Zoom', [['nums', 'Measure #'], ['solfege', 'Solfege'], ['counts', 'Counts'], ['layout', 'Down / Sideways'], ['playhead', 'Playhead'], ['colour', 'Colour parts'], ['show', 'Show (staves)'], ['zoom', 'Zoom − ＋']]],
    ['Settings', [['countin', 'Count-in'], ['countevery', 'Count in every repeat'], ['startpitch', 'Starting pitches'], ['solminor', 'Minor: do- / la-based'], ['speedup', 'Speed up each repeat'], ['mixer', 'Metronome volume'], ['sync', 'Sound / playhead sync'], ['help', 'Help text']]],
  ];
  const SP_DEFAULT_HIDDEN = ['help', 'range'];
  ctl.applyCtl = () => {
    const hid = new Set(S.settings.spHidden ?? SP_DEFAULT_HIDDEN);
    // Always reveal measure range inputs when Loop is ON so teachers can type or inspect the loop bounds
    if (st.loop?.on) hid.delete('range');
    root.querySelectorAll('[data-ctl]').forEach(el => { el.hidden = hid.has(el.dataset.ctl); });
    const ch = $q('.sp-choir');                                      // hide the choir row if everything in it is hidden
    if (ch && ctl.sc) ch.classList.toggle('sp-empty', ['pitches', 'colour', 'show'].every(k => hid.has(k)));
    const tools = $q('.sp-score-tools');
    if (tools) tools.hidden = hid.has('zoom') && !$q('[data-sp="fullscreen"]');
  };
  ctl.rebuildBar = () => {
    ctl.fillFiles?.(); ctl.updateBar?.(); ctl.applyCtl();
  };
  // Zoom the music around the pointer: pinch (trackpad, iPad) or ⌘ / Ctrl + scroll. Two-finger scroll moves around it.
  // While the fingers move, the drawn music is scaled; when they pause it is redrawn sharp at the new size.
  ctl.zoomBy = (f, cx, cy) => {
    const sc = $q('.sp-score'), layers = [$q('.sp-osmd'), $q('.sp-ov')]; if (!ctl.osmd || !sc) return;
    const z0 = ctl.zPending ?? st.zoom, z = Math.max(0.3, Math.min(2.5, z0 * f)); if (Math.abs(z - z0) < 1e-3) return;
    ctl.zPending = z;
    const r = sc.getBoundingClientRect();
    ctl.zAnchor ||= { px: cx - r.left, py: cy - r.top, sx: sc.scrollLeft, sy: sc.scrollTop, z0: st.zoom };
    const a = ctl.zAnchor;
    layers.forEach(el => { if (!el) return; el.style.transformOrigin = `${a.sx + a.px}px ${a.sy + a.py}px`; el.style.transform = `scale(${z / a.z0})`; });
    clearTimeout(ctl.zT);
    ctl.zT = setTimeout(() => {
      const A = ctl.zAnchor, zz = ctl.zPending; ctl.zAnchor = ctl.zPending = null;
      layers.forEach(el => { if (el) el.style.transform = ''; });
      st.zoom = +zz.toFixed(2); ctl.updateBar(); onChange(); ctl.osmd.zoom = st.zoom; ctl.lastW = 0; ctl.relayout();
      const k = st.zoom / A.z0;                                        // keep the spot under the fingers where it was
      sc.scrollLeft = (A.sx + A.px) * k - A.px; sc.scrollTop = (A.sy + A.py) * k - A.py;
    }, 220);
  };
  root.__zoomBy = ctl.zoomBy;                                          // the Mac app's trackpad pinch (app.js → __pinch)
  root.__zoomToggle = () => { st.zoom = Math.abs((st.zoom || 1) - 1) > 0.03 ? 1 : 1.3; ctl.updateBar(); onChange(); if (ctl.osmd) { ctl.osmd.zoom = st.zoom; ctl.lastW = 0; ctl.relayout(); } };
  { const sc = $q('.sp-score');
    sc.addEventListener('wheel', e => { if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault(); ctl.zoomBy(Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY); }, { passive: false });
    let gs = 1;                                                        // Safari / iPad pinch
    sc.addEventListener('gesturestart', e => { e.preventDefault(); gs = 1; });
    sc.addEventListener('gesturechange', e => { e.preventDefault(); ctl.zoomBy(e.scale / gs, e.clientX, e.clientY); gs = e.scale; });
    sc.addEventListener('gestureend', e => e.preventDefault()); }
  // which classes always have a Scores tab
  ctl.drawTabs = () => {
    const box = $q('.sp-tabs'); if (box.hidden) return;
    box.innerHTML = `<div class="sp-spots-head"><b>${IC('ico:layers')} Scores tab in these classes</b><span class="sp-sp"></span><button data-sp="tabs" class="sp-primary">Done</button></div>
      <div class="sp-cust-cols"><div>${S.classes.map(c => `<label class="srchk"><input type="checkbox" data-tabcls="${c.id}" ${c.resources.some(r => r.scoreTab) ? 'checked' : ''}> ${esc(c.name)}${c.subtitle ? ` <span class="sp-note">${esc(c.subtitle)}</span>` : ''}</label>`).join('')}</div></div>
      <div class="sp-note">Each ticked class gets a ${IC('ico:score')} Scores tab on its class screen. It opens to the last score used there; switch scores with the list at the top.</div>`;
  };
  ctl.drawCustom = () => {
    const box = $q('.sp-custom'); if (box.hidden) return;
    const hid = new Set(S.settings.spHidden ?? SP_DEFAULT_HIDDEN);
    box.innerHTML = `<div class="sp-spots-head"><b>${IC('ico:eye')} Buttons to show</b><span class="sp-sp"></span><button data-sp="custom-all">Show all</button><button data-sp="custom" class="sp-primary">Done</button></div>
      <div class="sp-cust-cols">${SP_CTLS.map(([h, items]) => `<div><div class="sp-lbl">${h}</div>${items.map(([k, l]) => `<label class="srchk"><input type="checkbox" data-ctlbox="${k}" ${hid.has(k) ? '' : 'checked'}> ${l}</label>`).join('')}</div>`).join('')}</div>
      <div class="sp-note">Applies to every score. Settings always stays.</div>`;
  };
  const short = n => n.length > 14 ? n.slice(0, 13) + '…' : n;
  // ----- score list: switch scores inside this widget; each score keeps its own loop, spots, focus, tempo
  ctl.fillFiles = () => {
    const sel = $q('.sp-file'), lib = spLibrary();
    if (st.fileId && !lib.some(x => x.id === st.fileId) && S.files[st.fileId]) lib.unshift({ id: st.fileId, name: (S.files[st.fileId].name || 'Score').replace(/\.(mxl|musicxml|xml|mscz|mscx)$/i, '') });
    sel.innerHTML = lib.map(x => `<option value="${x.id}" ${x.id === st.fileId ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
    const rem = $q('[data-sp="remscore"]');
    if (rem) rem.hidden = lib.length <= 1;
  };
  ctl.switchTo = id => {
    if (!id || id === st.fileId) return;
    if (typeof GR !== 'undefined' && GR.on && typeof grStop === 'function') grStop(false);
  if (typeof grStopListen === 'function') grStopListen();
    if (SP_VREC.on && SP_VREC.ctl === ctl) spStopVocalRec(false);
    if (SP_PLAY.ctl === ctl) spStop();
    spHoldStop();
    (S.scoreSettings ||= {})[st.fileId] = JSON.parse(JSON.stringify(st));
    const saved = S.scoreSettings[id];
    for (const k of Object.keys(st)) delete st[k];
    Object.assign(st, saved ? JSON.parse(JSON.stringify(saved)) : { fileId: id, name: S.files[id]?.name });
    S.settings.lastScore = id; onChange();
    delete SP_CACHE[ck];
    mountScore(ctl.host, st, onChange0, key);              // the player on screen now (it may have moved since it was first opened)
    if (typeof WIN !== 'undefined') WIN.sig = '';               // window title follows
  };
  ctl.addScore = async () => {
    const accept = HAS_SERVER ? '.mxl,.musicxml,.xml,.mscz,.mscx' : '.mxl,.musicxml,.xml';
    const fs = await pickFile(accept, true); if (!fs.length) return;
    let last = null, rejectedMscz = false;
    for (const f of fs) {
      if (!HAS_SERVER && /\.(mscz|mscx)$/i.test(f.name)) { rejectedMscz = true; continue; }
      if (!spIsScoreName(f.name)) continue;
      last = await storeFile(f);
    }
    if (rejectedMscz) toast('MuseScore (.mscz) files need the desktop app — export MusicXML (.mxl) from MuseScore to use in a browser.');
    save(); if (last) ctl.switchTo(last);
  };
  ctl.loadSample = async () => {
    const sampleName = 'Ode to Joy (Sample).musicxml';
    const existing = Object.entries(S.files || {}).find(([, f]) => f && !f.hiddenScore && f.name === sampleName);
    if (existing) { ctl.switchTo(existing[0]); return; }
    try {
      const r = await fetch('demo/ode-to-joy.musicxml');
      if (!r.ok) throw new Error('fetch failed');
      const txt = await r.text();
      const id = await storeFile(new File([txt], sampleName, { type: 'application/xml' }));
      save(); ctl.switchTo(id);
    } catch {
      toast('Could not load the sample score.');
    }
  };
  ctl.removeScore = () => {
    const lib = spLibrary(), cur = st.fileId, other = lib.find(x => x.id !== cur);
    if (!other || !confirm('Remove this score from the list? (Pinned tabs that use it keep working.)')) return;
    if (S.files[cur]) S.files[cur].hiddenScore = true;
    ctl.switchTo(other.id);
  };
  ctl.partMixerHTML = (compact = false) => {
    const sc = ctl.sc; if (!sc) return '';
    const focList = spFoc(st), soloList = spSolo(st);
    const showRec = !!st.recMode || (SP_VREC.on && SP_VREC.ctl === ctl);
    const hasVocal = sc.lines.some(L => !L.acc);
    return sc.lines.map((p, i) => {
      const rec = ctl.vocalRecs?.[i], hasRec = !!(rec && rec.audioBuffer);
      const srcMode = hasRec ? (st.parts[i]?.source ?? 'sung') : 'midi';
      const isRecThis = SP_VREC.on && SP_VREC.ctl === ctl && SP_VREC.lineIdx === i;
      const isFoc = focList.includes(i);
      const isSolo = soloList.includes(i);
      const on = st.parts[i]?.on !== false;
      const vol = st.parts[i]?.vol ?? 1;
      const recRangeLbl = hasRec
        ? `${rec.startMeasure === rec.endMeasure ? 'm.' + mNum(rec.startMeasure) : 'm.' + mNum(rec.startMeasure) + '–' + mNum(rec.endMeasure)} · ${Math.round(rec.recordedBpm)} BPM`
        : '';
      const curScoreBpm = sc ? spBpmAt(sc, sc.measures[Math.min(st.loop.a, st.loop.b)]?.start || 0) * ((Number(st.tempo) || 100) / 100) : 0;
      const tempoMismatch = hasRec && srcMode === 'sung' && (
        (st.speed?.on && st.loop?.on) ||
        (curScoreBpm > 0 && Math.abs(curScoreBpm - rec.recordedBpm) / Math.max(1, rec.recordedBpm) > 0.03)
      );
      const showBell = !p.acc || !hasVocal;
      return `<div class="sp-part ${srcMode === 'sung' ? 'is-sung' : ''} ${isRecThis ? 'is-rec' : ''}" data-partrow="${i}">
        <label class="sp-part-lbl" title="Mute / unmute ${esc(p.name)}">
          <input type="checkbox" data-sppart="${i}" ${on ? 'checked' : ''}>
          ${p.acc ? IC('ico:score') : `<i class="sp-dot" style="background:${ctl.lineColor(i)}"></i>`}
          <span>${esc(compact ? short(p.name) : p.name)}</span>
        </label>
        ${showBell ? `<button type="button" class="sp-pitch-btn" data-sp="pitch" data-w="${i}" title="Play ${esc(p.name)}'s starting pitch">${IC('ico:bell')}</button>` : ''}
        <input type="range" min="0.1" max="1.5" step="0.05" data-spvol="${i}" value="${vol}" title="Volume for ${esc(p.name)}. Double-click for 100%. (Mute with the checkbox.)"><span class="sp-vol-n" data-spvoln="${i}">${Math.round(vol * 100)}%</span>
        <button type="button" class="sp-vfoc-btn ${isFoc ? 'on' : ''}" data-sp="focus" data-i="${i}" title="Focus ${esc(p.name)}: plays louder while other parts stay soft">Focus</button>
        <button type="button" class="sp-vfoc-btn solo ${isSolo ? 'on' : ''}" data-sp="solo" data-i="${i}" title="Solo ${esc(p.name)}: mute all non-soloed parts">Solo</button>
        ${hasRec ? `<span class="sp-vsrc-seg" role="group" aria-label="Audio source for ${esc(p.name)}">
          <button type="button" data-sp="vsrc" data-line="${i}" data-src="sung" class="${srcMode === 'sung' ? 'on' : ''}" title="Play recorded Sung voice for ${esc(p.name)} (${esc(recRangeLbl)})">Sung</button>
          <button type="button" data-sp="vsrc" data-line="${i}" data-src="midi" class="${srcMode === 'midi' ? 'on' : ''}" title="Play MIDI piano notes for ${esc(p.name)}">MIDI</button>
        </span><button type="button" class="sp-vdel-btn" data-sp="vdel" data-line="${i}" title="Delete sung recording for ${esc(p.name)} (${esc(recRangeLbl)})" aria-label="Delete sung recording for ${esc(p.name)}">${spSvg('trash')}</button>` : ''}
        ${tempoMismatch ? `<span class="sp-vwarn" title="Sung recordings shift pitch when tempo changes">Recorded at ${Math.round(rec.recordedBpm)} BPM — pitch shifts <button type="button" data-sp="vsrc" data-line="${i}" data-src="midi">Use MIDI</button></span>` : ''}
      </div>`;
    }).join('');
  };
  ctl.drawVoices = () => {
    const box = $q('.sp-voices'), sc = ctl.sc;
    if (!box || !sc) return;
    box.hidden = !st.voicesOpen;
    if (box.hidden) return;
    const isAll = !spFoc(st).length && !spSoloNow(ctl).length;
    box.innerHTML = `<button type="button" class="sp-vfoc-btn ${isAll ? 'on' : ''}" data-sp="focus-all" title="Clear Focus and Solo so all active parts play at normal volume">All</button>
      <button type="button" class="sp-pitch-grp" data-sp="pitch" data-w="order" title="Play each section's starting pitch from lowest to highest">Low → high</button>
      <button type="button" class="sp-pitch-grp" data-sp="pitch" data-w="together" title="Play all sections' starting pitches together">Chord</button>
      <span class="sp-vbar-sep" aria-hidden="true"></span>
      <div class="sp-parts">${ctl.partMixerHTML(true)}</div>`;
    ctl.applyCtl?.();
  };
  const renderSettingsKeep = () => {
    const s = $q('.sp-settings');
    if (!s || s.hidden) return;
    const prevScroll = s.scrollTop;
    s.querySelectorAll('details[data-acc]').forEach(d => { ctl.__accOpen[d.dataset.acc] = d.open; });
    const act = document.activeElement;
    const actSel = act && s.contains(act) && act.dataset.spk ? `[data-spk="${act.dataset.spk}"]` : null;
    s.innerHTML = settingsHTML();
    s.querySelectorAll('details[data-acc]').forEach(d => {
      d.addEventListener('toggle', () => { ctl.__accOpen[d.dataset.acc] = d.open; });
    });
    ctl.applyCtl?.();
    s.scrollTop = prevScroll;
    if (actSel) s.querySelector(actSel)?.focus({ preventScroll: true });
  };
  ctl.refreshVoicesUI = () => {
    ctl.drawVoices();
    ctl.drawChoir();
    renderSettingsKeep();
    ctl.updateBar();
    ctl.paint();
  };
  ctl.showCountOverlay = (beatStr, cueHTML, isOne) => {
    const scEl = $q('.sp-score'); if (!scEl) return;
    let wrap = scEl.querySelector('.sp-count-wrap');
    if (!wrap) { wrap = document.createElement('div'); wrap.className = 'sp-count-wrap'; scEl.appendChild(wrap); }
    let cnt = wrap.querySelector('.sp-count');
    if (!cnt || cnt.classList.contains('rec-live')) {
      cnt?.remove();
      cnt = document.createElement('div');
      cnt.className = 'sp-count';
      wrap.appendChild(cnt);
    }
    if (cnt.dataset.n !== beatStr) {
      cnt.dataset.n = beatStr;
      cnt.innerHTML = `<div class="sp-count-n">${esc(beatStr)}</div>${cueHTML ? `<div class="sp-count-cue">${cueHTML}</div>` : ''}`;
      cnt.classList.toggle('one', !!isOne);
    }
  };
  ctl.showRecOverlay = (html, beatNum, isOne) => {
    const scEl = $q('.sp-score'); if (!scEl) return;
    let wrap = scEl.querySelector('.sp-count-wrap');
    if (!wrap) { wrap = document.createElement('div'); wrap.className = 'sp-count-wrap'; scEl.appendChild(wrap); }
    let cnt = wrap.querySelector('.sp-count');
    if (!cnt || !cnt.classList.contains('rec-live')) {
      cnt?.remove();
      cnt = document.createElement('div');
      cnt.className = 'sp-count rec-live';
      wrap.appendChild(cnt);
    }
    const want = `<i class="sp-rec-dot"></i><span class="sp-count-cue">${html}</span>${beatNum ? `<span class="sp-beat-pill ${isOne ? 'one' : ''}">${beatNum}</span>` : ''}`;
    if (cnt.innerHTML !== want) cnt.innerHTML = want;
  };
  ctl.hideCountOverlay = () => { $q('.sp-score .sp-count-wrap')?.remove(); };

  ctl.closeGradeMenu = () => {
    root.querySelectorAll('.sp-grmenu').forEach(x => x.remove());
    if (ctl.__grMenuAway) document.removeEventListener('pointerdown', ctl.__grMenuAway, true);
  };
  ctl.openRecMenu = btn => {
    ctl.closeGradeMenu();
    const sc = ctl.sc; if (!sc) return;
    const defaultLi = st.recLine != null && sc.lines[st.recLine] ? st.recLine : spGradeLine(ctl);
    st.recLine = defaultLi;
    st.recHear ||= {};
    const curName = sc.lines[defaultLi]?.name || 'Voice';
    const partChecks = sc.lines.map((L, i) => {
      const checked = spRecHear(st, sc, defaultLi, i);
      const isSelf = i === defaultLi;
      return `<label class="sp-grm-chk sp-rec-part ${isSelf ? 'is-self' : ''}"><input type="checkbox" data-spk="recHear" data-i="${i}" ${checked ? 'checked' : ''}><span>${esc(L.name)}${L.acc ? ' <small>(Accomp.)</small>' : ''}${isSelf ? ' <em class="sp-rec-tag">recording</em>' : ''}</span></label>`;
    }).join('');
    const placePop = (m, anchorEl) => {
      const rr = root.getBoundingClientRect();
      const minL = Math.max(8, rr.left + 8), maxR = Math.min(innerWidth - 8, rr.right - 8);
      const minT = Math.max(8, rr.top + 8), maxB = Math.min(innerHeight - 8, rr.bottom - 8);
      m.style.maxWidth = Math.max(220, maxR - minL) + 'px';
      m.style.maxHeight = Math.max(160, maxB - minT) + 'px';
      m.style.overflowY = 'auto';
      m.style.left = '0px';
      m.style.top = '0px';
      root.appendChild(m);
      const origin = m.getBoundingClientRect();
      const anchor = (anchorEl.closest('.sp-grade-ctl') || anchorEl).getBoundingClientRect();
      const vx = Math.max(minL, Math.min(anchor.left, maxR - origin.width));
      let vy = anchor.bottom + 6;
      if (vy + origin.height > maxB) {
        const above = anchor.top - origin.height - 6;
        vy = above >= minT ? above : Math.max(minT, maxB - origin.height);
      }
      m.style.left = Math.round(vx - origin.left) + 'px';
      m.style.top = Math.round(vy - origin.top) + 'px';
    };
    const m = document.createElement('div');
    m.className = 'sp-grmenu sp-recmenu';
    m.innerHTML = `
      <div class="sp-grm-sec">Voice / Part to record</div>
      <select data-spk="recLine">${sc.lines.map((L, i) => `<option value="${i}" ${i === defaultLi ? 'selected' : ''}>${esc(L.name)}${L.acc ? ' (Accomp.)' : ''}${ctl.vocalRecs?.[i]?.audioBuffer ? ' · Sung saved' : ''}</option>`).join('')}</select>
      <div class="sp-grm-sec sp-grm-sec-row"><span>Headphones — What you hear</span><span class="sp-rec-quick"><button type="button" data-sp="rec-hear-all">All</button><button type="button" data-sp="rec-hear-others">Others</button><button type="button" data-sp="rec-hear-none">None</button></span></div>
      <div class="sp-rec-parts">
        ${partChecks}
        <label class="sp-grm-chk sp-rec-part sp-rec-metro"><input type="checkbox" data-spk="recMetro" ${st.recMetro ? 'checked' : ''}><span>Click track (metronome)</span></label>
      </div>
      <div class="sp-grm-sec">Start Recording</div>
      <button type="button" class="sp-grm-btn ${!st.recHeadphones ? 'last' : ''}" data-sp="recgo" data-hp="0">${spSvg('mic')}<span><b>Silent Recording (No headphones)</b><small>Pure voice — starting pitch &amp; count-in play first, then all score audio mutes for ${esc(curName)}</small></span></button>
      <button type="button" class="sp-grm-btn ${st.recHeadphones ? 'last' : ''}" data-sp="recgo" data-hp="1">${IC('ico:audio')}<span><b>Headphones Recording (Hear selected)</b><small>Hear every checked part &amp; click above in headphones while recording ${esc(curName)}</small></span></button>
      ${typeof openAvCal === 'function' ? `<button type="button" class="sp-grm-btn" data-sp="sync-check">${IC('ico:sliders')}<span><b>Check recording sync…</b><small>Calibrate speaker/headphone delay (${avDelayMs()} ms)</small></span></button>` : ''}`;
    placePop(m, btn);
    ctl.__grMenuAway = ev => { if (!m.contains(ev.target) && !btn.contains(ev.target)) ctl.closeGradeMenu(); };
    document.addEventListener('pointerdown', ctl.__grMenuAway, true);
  };
  ctl.openGradeMenu = btn => {
    ctl.closeGradeMenu();
    const sc = ctl.sc; if (!sc) return;
    const curLi = spGradeLine(ctl);
    const curName = sc.lines[curLi]?.name || 'Selected part';
    const curMode = st.gradeMode || 'mic';
    const voices = typeof GR_VOICES !== 'undefined' ? GR_VOICES : [['written', 'Soprano / alto (as written)'], ['tenor', 'Tenor (1 octave lower)'], ['bass', 'Bass (1 octave lower)'], ['lowbass', 'Low bass (2 octaves lower)']];
    const m = document.createElement('div');
    m.className = 'sp-grmenu';
    m.innerHTML = `
      <div class="sp-grm-sec">Voice / Part to grade</div>
      <select data-spk="gradeLine"><option value="" ${st.gradeLine == null ? 'selected' : ''}>Auto (follows Solo / Focus → ${esc(curName)})</option>${sc.lines.map((L, i) => `<option value="${i}" ${st.gradeLine != null && +st.gradeLine === i ? 'selected' : ''}>${esc(L.name)}${L.acc ? ' (Accomp.)' : ''}</option>`).join('')}</select>
      <div class="sp-grm-sec">Voice / Octave shift</div>
      <select data-spk="gradeVoice">${voices.map(([v, l]) => `<option value="${v}" ${(st.gradeVoice || 'written') === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
      <label class="sp-grm-chk"><input type="checkbox" data-spk="gradeGuide" ${st.gradeGuide ? 'checked' : ''}> Quiet guide backing (use headphones)</label>
      <div class="sp-grm-sec">Start Grading</div>
      <button type="button" class="sp-grm-btn ${curMode === 'mic' ? 'last' : ''}" data-sp="gradego" data-v="mic">${IC('ico:mic')}<span><b>Microphone (Pitch &amp; Rhythm)</b><small>Sing ${esc(curName)} into the mic</small></span></button>
      <button type="button" class="sp-grm-btn ${curMode !== 'mic' ? 'last' : ''}" data-sp="gradego" data-v="tap">${IC('ico:keyboard')}<span><b>Tap rhythm (Space / Touch)</b><small>Tap each note on the Space bar or touch pad</small></span></button>`;
    const rr = root.getBoundingClientRect();
    const minL = Math.max(8, rr.left + 8), maxR = Math.min(innerWidth - 8, rr.right - 8);
    const minT = Math.max(8, rr.top + 8), maxB = Math.min(innerHeight - 8, rr.bottom - 8);
    m.style.maxWidth = Math.max(220, maxR - minL) + 'px';
    m.style.maxHeight = Math.max(160, maxB - minT) + 'px';
    m.style.overflowY = 'auto';
    m.style.left = '0px';
    m.style.top = '0px';
    root.appendChild(m);
    const origin = m.getBoundingClientRect();
    const anchor = (btn.closest('.sp-grade-ctl') || btn).getBoundingClientRect();
    const vx = Math.max(minL, Math.min(anchor.left, maxR - origin.width));
    let vy = anchor.bottom + 6;
    if (vy + origin.height > maxB) {
      const above = anchor.top - origin.height - 6;
      vy = above >= minT ? above : Math.max(minT, maxB - origin.height);
    }
    m.style.left = Math.round(vx - origin.left) + 'px';
    m.style.top = Math.round(vy - origin.top) + 'px';
    ctl.__grMenuAway = ev => { if (!m.contains(ev.target) && !btn.contains(ev.target)) ctl.closeGradeMenu(); };
    document.addEventListener('pointerdown', ctl.__grMenuAway, true);
  };

  ctl.drawGradeMarks = () => {
    const grov = $q('.sp-grov'), scEl = $q('.sp-score');
    if (grov) grov.innerHTML = '';
    scEl?.querySelectorAll('.gr-chips-wrap, .gr-chips').forEach(x => x.remove());
    const markCls = typeof GR_MARK_CLS !== 'undefined' ? GR_MARK_CLS : ['gr-n-ok', 'gr-n-timing', 'gr-n-missed', 'gr-n-pitch'];
    root.querySelectorAll(markCls.map(c => '.' + c).join(',')).forEach(x => x.classList.remove(...markCls));
    const curHost = ctl.host;
    const G = curHost?.__grResult;
    if (!G || !ctl.sc || !ctl.osmd) return;
    if (G.fileId && G.fileId !== st.fileId) {
      if (!(typeof GR !== 'undefined' && GR.on)) curHost.__grResult = null;
      return;
    }
    // Floating action chips pinned at top-right of the visible score viewport (works in both vertical and horizontal scroll)
    const chipsWrap = document.createElement('div');
    chipsWrap.className = 'gr-chips-wrap';
    const chips = document.createElement('div');
    chips.className = 'gr-chips gr-marks-chip-row';
    const rep = document.createElement('button');
    rep.className = 'gr-marks-chip'; rep.dataset.grchip = '1';
    rep.innerHTML = `${IC('ico:agenda')} Report`;
    rep.title = 'Reopen the grading report for this take';
    rep.onclick = e => { e.stopPropagation(); if (typeof grShowCard === 'function') grShowCard(G.res, !!G.gradePitch, G.hist || [], ctl.host); };
    chips.appendChild(rep);

    if (G.take && G.res?.diag?.heard > 0 && typeof grListen === 'function') {
      const lb = document.createElement('button');
      lb.className = 'gr-marks-chip gr-listen'; lb.dataset.grchip = '1';
      const playing = !!(typeof GR !== 'undefined' && GR.listenNodes?.length);
      lb.innerHTML = playing ? IC('ico:stop') + ' Stop' : IC('ico:play') + ' Listen back';
      if (playing) { lb.classList.add('on'); lb.dataset.idle = IC('ico:play') + ' Listen back'; }
      lb.onclick = e => { e.stopPropagation(); grListen(ctl.host, document.querySelector('#gr-card .gr-mix')?.value || G.mix || window.__grLastMix || 'both', lb); };
      chips.appendChild(lb);
    }

    const retryBtn = document.createElement('button');
    retryBtn.className = 'gr-marks-chip'; retryBtn.dataset.grchip = '1';
    retryBtn.innerHTML = `${IC('ico:mic')} Retry`;
    retryBtn.title = 'Record and grade another take';
    retryBtn.onclick = e => {
      e.stopPropagation();
      if (typeof grStopListen === 'function') grStopListen();
      spStop();
      document.getElementById('gr-card')?.remove();
      const fn = G.retry || (typeof GR !== 'undefined' && GR.retry);
      if (fn) fn(); else spGradeStart(ctl, $q('[data-sp="grade"]'));
    };
    chips.appendChild(retryBtn);

    const toggleBtn = document.createElement('button');
    toggleBtn.className = 'gr-marks-chip'; toggleBtn.dataset.grchip = '1';
    toggleBtn.innerHTML = G.hidden ? 'Show marks' : 'Hide marks';
    toggleBtn.onclick = e => {
      e.stopPropagation();
      G.hidden = !G.hidden;
      ctl.drawGradeMarks();
      const mk = document.querySelector('#gr-card .gr-marks');
      if (mk) mk.textContent = G.hidden ? 'Show marks' : 'Hide marks';
    };
    chips.appendChild(toggleBtn);

    const exitBtn = document.createElement('button');
    exitBtn.className = 'gr-marks-chip'; exitBtn.dataset.grchip = '1';
    exitBtn.innerHTML = `${IC('ico:close')} Exit Grade`;
    exitBtn.title = 'Clear grading marks from the score and close the report';
    exitBtn.onclick = e => {
      e.stopPropagation();
      if (typeof grStopListen === 'function') grStopListen();
      spStop();
      if (ctl.host) ctl.host.__grResult = null;
      document.getElementById('gr-card')?.remove();
      ctl.drawGradeMarks();
    };
    chips.appendChild(exitBtn);
    chipsWrap.appendChild(chips);
    scEl?.prepend(chipsWrap);

    if (G.hidden || !grov) return;
    const svg = $q('.sp-osmd svg'); if (!svg) return;
    const ov = $q('.sp-ov').getBoundingClientRect(), sr = svg.getBoundingClientRect();
    const bx = sr.left - ov.left, by = sr.top - ov.top, u = U();
    const insts = ctl.osmd.Sheet?.Instruments || [], ML = ctl.osmd.GraphicSheet?.MeasureList || [];
    const NS = 'http://www.w3.org/2000/svg';
    const osvg = document.createElementNS(NS, 'svg');
    osvg.setAttribute('width', Math.max(10, Math.ceil(sr.width + bx + 40)));
    osvg.setAttribute('height', Math.max(10, Math.ceil(sr.height + by + 40)));
    const mk = (tag, a) => { const el = document.createElementNS(NS, tag); for (const k in a) el.setAttribute(k, a[k]); osvg.appendChild(el); return el; };

    const res = G.res, exp = G.exp || [];
    const targetPart = ctl.sc.lines[G.lineIdx ?? spGradeLine(ctl)]?.part ?? 0;
    const drawnMeasures = new Set();
    const laneByMeasure = new Map();

    res.notes.forEach((n, i) => {
      const e = exp[i]; if (!e) return;
      const pitchBad = n.pitch && n.pitch !== 'ok';
      const cls = !n.match ? 'missed' : pitchBad ? 'pitch' : n.status === 'timing' ? 'timing' : 'ok';
      const staffs = ML[e.m] || [];
      let noteX = null, noteY = null, laneY = null;
      let bestDist = 0.16, bestMatch = null;
      for (const gm of staffs) {
        if (!gm || gm.ParentStaff?.ParentInstrument?.Visible === false) continue;
        const pi = insts.indexOf(gm.ParentStaff?.ParentInstrument);
        for (const se of gm.staffEntries || []) {
          const tq = (se.relInMeasureTimestamp?.RealValue ?? NaN) * 4;
          const dist = isFinite(tq) ? Math.abs(tq - e.dq) : 99;
          if (dist > bestDist) continue;
          for (const gve of se.graphicalVoiceEntries || []) {
            const vid = String(gve.parentVoiceEntry?.ParentVoice?.VoiceId ?? '1');
            let li = ctl.sc.lines.findIndex(L => L.part === pi && L.voice === vid);
            if (li < 0) li = ctl.sc.lines.findIndex(L => L.part === pi);
            if (li !== e.line && pi !== targetPart) continue;
            const gnotes = (gve.notes || []).filter(gn => gn.sourceNote && !gn.sourceNote.isRest?.());
            if (!gnotes.length) continue;
            if (dist < bestDist - 1e-4 || (bestMatch && li === e.line && bestMatch.li !== e.line)) {
              bestDist = dist;
              bestMatch = { gm, se, gnotes, li };
            }
          }
        }
      }
      if (bestMatch) {
        const { gm, se, gnotes } = bestMatch;
        for (const gn of gnotes) {
          const svgEl = gn.getSVGGElement?.();
          if (svgEl?.classList) svgEl.classList.add('gr-n-' + cls);
        }
        const gn0 = gnotes[gnotes.length - 1];
        const ax = gn0.PositionAndShape?.AbsolutePosition?.x ?? se.PositionAndShape?.AbsolutePosition?.x;
        const ay = gn0.PositionAndShape?.AbsolutePosition?.y ?? se.PositionAndShape?.AbsolutePosition?.y;
        const sy = gm.PositionAndShape?.AbsolutePosition?.y ?? gm.ParentStaffLine?.PositionAndShape?.AbsolutePosition?.y ?? ay;
        if (isFinite(ax)) noteX = bx + ax * u;
        if (isFinite(ay)) noteY = by + ay * u;
        if (isFinite(sy)) laneY = Math.max(22, by + (sy - 1.35) * u);
      }
      // Fallback to measure box interpolation if OSMD graphical entry wasn't matched directly
      const box = BOX[e.m];
      if (noteX == null && box) {
        const mLen = ctl.sc.measures[e.m]?.len || 4;
        noteX = box.x + 12 + (e.dq / mLen) * Math.max(10, box.w - 20);
      }
      if (laneY == null && box) laneY = Math.max(22, (box.sysTop ?? box.y) - 14);
      if (noteY == null && box) noteY = (box.sysTop ?? box.y) + 18;
      if (noteX == null || laneY == null) return;
      laneByMeasure.set(e.m, laneY);
      if (G.pick === i) mk('circle', { cx: noteX, cy: noteY, r: 15, class: 'gr-pick' });   // the note picked in the report card

      if (box && !drawnMeasures.has(e.m)) {
        drawnMeasures.add(e.m);
        mk('line', { x1: box.x + 6, x2: box.x + box.w - 6, y1: laneY, y2: laneY, class: 'gr-lane' });
      }
      mk('line', { x1: noteX, x2: noteX, y1: laneY - 5, y2: laneY + 5, class: 'gr-tick' });
      if (!n.match) {
        mk('circle', { cx: noteX, cy: noteY, r: 10, class: 'gr-ring' });
        return;
      }
      const tcls = n.status === 'timing' ? 'timing' : 'ok';
      const pxPerQ = box ? Math.max(18, Math.min(70, box.w / (ctl.sc.measures[e.m]?.len || 4))) : 32;
      const dx = Math.max(-28, Math.min(28, ((n.errMs || 0) / 1000 / (res.q || 0.5)) * pxPerQ));
      const hx = noteX + dx;
      if (Math.abs(dx) > 1.5) mk('line', { x1: noteX, x2: hx, y1: laneY, y2: laneY, class: 'gr-off ' + tcls });
      mk('circle', { cx: hx, cy: laneY, r: 4.5, class: 'gr-dot ' + tcls });
      const lbl = n.pitch === 'wrong' && n.sungAs ? n.sungAs.replace(/-?\d+$/, '') : n.pitch === 'octave' ? (n.octave > 0 ? 'oct ↑' : 'oct ↓') : n.pitch === 'none' ? '?' : n.joined ? 'joined' : '';
      if (lbl) {
        const tx = mk('text', { x: hx, y: laneY - 8, 'text-anchor': 'middle', class: 'gr-lbl' + (n.joined && !pitchBad ? ' soft' : '') });
        tx.textContent = lbl;
      }
    });
    // Extra sounds / taps that didn't match any written note (grey × on the lane, matching Sight Reading)
    const used = new Set((res.notes || []).map(n => n.match).filter(Boolean));
    if (exp.length && (res.det || []).length) {
      const tMin = exp[0].t - 0.5, tMax = exp[exp.length - 1].t + (exp[exp.length - 1].len || 1) + 0.5;
      for (const d of res.det) {
        if (used.has(d)) continue;
        const p = (d.t - res.T0 - res.offsetSec) / (res.q || 0.5);
        if (!(p >= tMin && p <= tMax)) continue;
        let near = exp[0];
        for (const e of exp) if (Math.abs(e.t - p) < Math.abs(near.t - p)) near = e;
        const box = BOX[near.m]; if (!box) continue;
        const mLen = ctl.sc.measures[near.m]?.len || 4;
        const pxPerQ = Math.max(18, Math.min(70, box.w / mLen));
        const baseQ = near.dq + (p - near.t);
        const ex = Math.max(box.x + 6, Math.min(box.x + box.w - 6, box.x + 12 + (baseQ / mLen) * Math.max(10, box.w - 20)));
        const ey = laneByMeasure.get(near.m) ?? Math.max(22, (box.sysTop ?? box.y) - 14);
        mk('path', { d: `M${ex - 4} ${ey - 4}L${ex + 4} ${ey + 4}M${ex + 4} ${ey - 4}L${ex - 4} ${ey + 4}`, class: 'gr-extra' });
      }
    }
    grov.appendChild(osvg);
  };

  ctl.drawChoir = () => {
    // Idea 3A: Pitch bells, Colour parts, and Show staves are consolidated directly into the single-row .sp-voices bar.
    const box = $q('.sp-choir'); if (box) box.hidden = true;
    ctl.drawVoices?.();
  };
  // hide staves for projecting (piano, other parts) — the remaining music draws bigger
  ctl.applyView = () => {
    const o = ctl.osmd, sc = ctl.sc; if (!o || !sc) return;
    const v = st.view || 'all', activeSel = spSolo(st).length ? spSolo(st) : spFoc(st);
    const fps = activeSel.map(f => sc.lines[f]?.part).filter(x => x != null);
    const want = sc.parts.map((p, i) => v === 'all' || (v === 'voices' && !p.acc) || (v === 'focus' && (fps.length ? fps.includes(i) : !p.acc)));
    if (!want.some(Boolean)) want.fill(true);
    let changed = false;
    (o.Sheet?.Instruments || []).forEach((ins, i) => { const w = want[i] ?? true; if (ins.Visible !== w) { ins.Visible = w; changed = true; } });
    if (changed) { ctl.lastW = 0; ctl.relayout(); }
  };
  ctl.drawSpots = () => {
    const box = $q('.sp-spots'); if (box.hidden) return;
    const list = st.spots || [];
    box.innerHTML = `<div class="sp-spots-head"><b>${IC('ico:agenda')} Rehearsal spots</b><span class="sp-sp"></span>
        <button data-sp="spot-step" data-d="-1" title="Previous spot">${IC('ico:chevleft')}</button><button data-sp="spot-step" data-d="1" title="Next spot">${IC('ico:chevright')}</button>
        <button data-sp="spot-add" class="sp-primary" title="Save the current loop, focus part and tempo as a spot">${IC('ico:plus')} Save current loop</button></div>
      ${list.length ? `<ol class="sp-spot-list">${list.map(x => `<li class="${x.id === ctl.curSpot ? 'cur' : ''} ${x.done ? 'done' : ''}">
          <button data-sp="spot-done" data-id="${x.id}" class="sp-tick" title="Mark as learned">${x.done ? '✓' : ''}</button>
          <button data-sp="spot-go" data-id="${x.id}" class="sp-spot-name" title="Load this spot">${esc(x.name)}</button>
          <button data-sp="spot-play" data-id="${x.id}" title="Load and play">${IC('ico:play')}</button>
          ${x.id === ctl.curSpot ? `<button data-sp="spot-save" data-id="${x.id}" title="Replace with the current loop, focus and tempo">${spSvg('reload')}</button>` : ''}
          <button data-sp="spot-del" data-id="${x.id}" title="Remove">${IC('ico:close')}</button></li>`).join('')}</ol>`
      : '<div class="sp-note">Set a loop (and a focus part / tempo if you like), then “Save current loop”. Step through the list during rehearsal with the previous and next buttons, and tick spots off as they’re learned.</div>'}`;
  };
  ctl.goSpot = (i, play) => {
    const x = (st.spots || [])[i]; if (!x) return;
    ctl.curSpot = x.id; ctl.setSelParts(null); ctl.selNote = null;   // a spot brings its own focus
    Object.assign(st.loop, { on: true, a: x.a, b: x.b }); st.focus = x.focus == null ? null : spFoc({ focus: x.focus }).slice(); st.tempo = x.tempo;
    onChange(); ctl.updateBar(); ctl.drawSel(); ctl.drawChoir(); ctl.drawVoices(); ctl.paint(); ctl.drawSpots();
    if ((st.view || 'all') === 'focus') ctl.applyView();
    const r = BOX[x.a], sc = $q('.sp-score'); if (r) { sc.scrollTop = Math.max(0, r.y - 20); sc.scrollLeft = Math.max(0, r.x - 40); }
    if (play) spPlay(ctl); else if (ctl.playing) spPlay(ctl);
  };
  ctl.updateBar = () => {
    $q('[data-sp="play"]').innerHTML = ctl.playing ? IC('ico:stop') + ' Stop' : IC('ico:play') + ' Play';
    $q('[data-sp="loop"]').classList.toggle('on', !!st.loop.on);
    const layBtn = $q('[data-sp="layout"]');
    if (layBtn) layBtn.innerHTML = st.layout === 'h' ? 'Sideways' : 'Down';

    $q('[data-sp="nums"]')?.classList.toggle('on', !!st.nums);
    root.querySelectorAll('[data-sp="lbl"]').forEach(b => b.classList.toggle('on', st.labels === b.dataset.v));
    if (ctl.sc) {
      const NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'], keys = [];
      ctl.sc.measures.forEach((m, i) => { const prev = ctl.sc.measures[i - 1]; if (!prev || prev.fifths !== m.fifths || prev.mode !== m.mode) {
        const maj = (((m.fifths || 0) * 7) % 12 + 12) % 12, minor = /minor/i.test(m.mode); keys.push(`m. ${m.num}: ${NAMES[minor ? (maj + 9) % 12 : maj]} ${minor ? 'minor' : 'major'}`); } });
      const sb = $q('[data-sp="lbl"][data-v="solfege"]'); if (sb) sb.title = 'Solfege (movable do; minor is do-based)\nKeys: ' + keys.join(' · ');
    }
    const gBtn = $q('[data-sp="grade"]');
    if (gBtn && !(typeof GR !== 'undefined' && GR.on && GR.host === ctl.host)) {
      const gli = ctl.sc ? spGradeLine(ctl) : 0;
      const gName = ctl.sc && ctl.sc.lines.length > 1 ? short(ctl.sc.lines[gli]?.name || '') : '';
      gBtn.innerHTML = `<span class="sp-grlbl">Grade${gName ? ': ' + esc(gName) : ''}</span>`;
      gBtn.classList.remove('on');
    }
    const vBtn = $q('[data-sp="voices"]');
    if (vBtn) {
      vBtn.classList.toggle('on', !!st.voicesOpen);
      const sungN = ctl.sc ? ctl.sc.lines.filter((_, i) => spIsLineSung(ctl, i)).length : 0;
      const vLbl = vBtn.querySelector('.sp-voicelbl');
      if (vLbl) vLbl.textContent = sungN > 0 ? `Voices (${sungN} Sung)` : 'Voices';
    }
    const f = $q('[data-spk="from"]'), t = $q('[data-spk="to"]');
    if (document.activeElement !== f) f.value = mNum(Math.min(st.loop.a, st.loop.b));
    if (document.activeElement !== t) t.value = mNum(Math.max(st.loop.a, st.loop.b));
    const origBpm = ctl.sc ? Math.round(spBpmAt(ctl.sc, ctl.sc.measures[Math.min(st.loop.a, st.loop.b)]?.start || 0)) : 0;
    const bpm = origBpm ? Math.round(origBpm * st.tempo / 100) : '';
    const speedArmed = !!(st.speed?.on && st.loop?.on);
    const rampNow = speedArmed ? `${Math.min(100, (+st.speed.start || 70) + (+st.speed.step || 5) * (ctl.playing ? (ctl.iter || 0) : 0))}%→100%` : '';
    const ramp = speedArmed ? ` · speed-up ${rampNow}` : '';
    const changed = st.tempo !== 100;
    const bpmEl = $q('.sp-bpm');
    if (bpmEl && !bpmEl.querySelector('input')) {
      bpmEl.innerHTML = bpm
        ? `<b>${bpm}</b><small>BPM</small><span class="sp-tpct${changed ? ' mod' : ''}">${st.tempo}%</span>${speedArmed ? `<span class="sp-tpct mod" title="Speed-up active while looping">${rampNow}</span>` : ''}`
        : `<b>${st.tempo}%</b>`;
      bpmEl.classList.toggle('is-mod', changed);
      bpmEl.title = bpm
        ? `${bpm} BPM (${st.tempo}% of ${origBpm} BPM original${ramp}) · Click to type a BPM`
        : `${st.tempo}% of original tempo${ramp}`;
    }
    const trBtn = $q('[data-sp="tempo-reset"].sp-treset');
    if (trBtn) {
      trBtn.hidden = !changed;
      trBtn.title = origBpm ? `Reset to 100% (${origBpm} BPM original)` : 'Reset to 100% original tempo';
    }
    const zEl = $q('.sp-zoom .tb-zpct');
    if (zEl) zEl.textContent = `${Math.round((st.zoom || 1) * 100)}%`;
    const phBtn = $q('[data-sp="playhead"]');
    if (phBtn) {
      const pm = st.playhead ?? 'beat';
      phBtn.classList.toggle('on', pm !== 'off');
      phBtn.innerHTML = `<b>${({ beat: 'Beat', notes: 'Note', off: 'Off' })[pm] || 'Off'}</b>`;
    }
    const anySungMetro = !!(ctl.sc && ctl.sc.lines.some((_, li) => spIsLineSung(ctl, li) && spLineVol(ctl, li) > 0 && ctl.vocalRecs?.[li]?.hadMetro));
    root.querySelectorAll('[data-sp="metro"]').forEach(mBtn => {
      mBtn.classList.toggle('on', !!st.metronome || anySungMetro);
      mBtn.innerHTML = `${anySungMetro ? 'Metronome (rec)' : 'Metronome'}`;
      mBtn.title = anySungMetro ? 'Click track is coming from your recorded sung voice' : 'Metronome clicks while playing';
    });
    const rBtn = $q('[data-sp="rec-menu"]');
    if (rBtn) {
      const isRecNow = SP_VREC.on && SP_VREC.ctl === ctl;
      rBtn.classList.toggle('rec-on', isRecNow);
      rBtn.innerHTML = isRecNow ? spSvg('stop') + ' Stop rec' : 'Record vocals ▾';
      rBtn.title = isRecNow ? 'Stop recording vocals' : 'Record your sung voice for any part (choose Silent or Headphones mode)';
    }
    const lblSum = $q('.sp-acc[data-acc="labels"] > .sp-acc-sum small');
    if (lblSum) lblSum.textContent = st.labels === 'solfege' ? 'Solfege' : st.labels === 'counts' ? 'Counts' : (st.nums ? 'Measure #' : 'Plain');
    const spBox = $q('.sp-spots'); $q('[data-sp="spots"]')?.classList.toggle('on', !!(spBox && !spBox.hidden));
    const open = !!st.settingsOpen; root.classList.toggle('sp-closed', !open); root.classList.toggle('has-settings', open); $q('[data-sp="settings"]').classList.toggle('on', open);
    const la = Math.min(st.loop.a, st.loop.b), lb = Math.max(st.loop.a, st.loop.b);
    $q('.sp-looplbl').textContent = st.loop.on ? (la === lb ? `Loop m. ${mNum(la)}` : `Loop m. ${mNum(la)}–${mNum(lb)}`) : 'Loop';
    ctl.applyCtl?.();
    if (!ctl.pick && ctl.sc) {
      const hintEl = $q('.sp-hint');
      if (hintEl) {
        if (!st.loop.on && la !== lb) {
          hintEl.textContent = `Selected m. ${mNum(la)}–${mNum(lb)}`;
        } else if (st.loop.on && la === lb) {
          hintEl.textContent = 'Drag across measures or type measure numbers above to expand your loop.';
        } else {
          hintEl.textContent = '';
        }
      }
      $q('.sp-score').title = 'Click a measure to select it · Shift-click or drag to select more · ' + (st.loop.on ? 'the selection loops' : 'Play starts at the selection; turn on Loop to repeat it');
    }
  };
  const settingsHTML = () => {
    const opt = (v, cur, l) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${l}</option>`;
    const acc = k => !!(ctl.__accOpen && ctl.__accOpen[k]);
    const isRecNow = SP_VREC.on && SP_VREC.ctl === ctl;
    const pm = st.playhead ?? 'beat';
    const lblSum = st.labels === 'solfege' ? 'Solfege' : st.labels === 'counts' ? 'Counts' : (st.nums ? 'Measure #' : 'Plain');
    return `<div class="sp-drawer-hd"><span>Settings</span><button type="button" class="sp-drawer-x" data-sp="settings" title="Close settings" aria-label="Close settings">${IC('ico:close')}</button></div>
    <details class="sp-acc" data-acc="play" ${acc('play') ? 'open' : ''}>
      <summary class="sp-acc-sum"><span>Playback &amp; Loop</span><small>${st.countIn ? st.countIn + ' bar' : 'No count-in'}</small></summary>
      <div class="sp-form">
        <label data-ctl="countin">Count-in <select data-spk="countIn">${opt(0, st.countIn, 'None')}${opt(1, st.countIn, '1 bar')}${opt(2, st.countIn, '2 bars')}</select></label>
        <label class="srchk" data-ctl="countevery"><input type="checkbox" data-spk="countEvery" ${st.countEvery ? 'checked' : ''}> Count in before every repeat</label>
        <label data-ctl="startpitch">Starting pitches <select data-spk="pitches">${opt('none', st.pitches, 'None')}${opt('mine', st.pitches, 'Parts that are playing')}${opt('all', st.pitches, 'All parts (chord)')}</select></label>
        <span class="sp-grp" data-ctl="speedup"><label class="srchk"><input type="checkbox" data-spk="speedOn" ${st.speed.on ? 'checked' : ''}> Speed up each repeat (requires Loop)</label>
        <label>start at <input type="number" min="30" max="100" step="5" data-spk="speedStart" value="${st.speed.start}">%</label>
        <label>+<input type="number" min="1" max="25" data-spk="speedStep" value="${st.speed.step}">% per loop</label></span>
        <label>Vocal recording <button type="button" class="sp-vrec-btn ${isRecNow ? 'rec-on' : ''}" data-sp="rec-menu" title="${isRecNow ? 'Stop recording vocals' : 'Record your sung voice for any part (choose Silent or Headphones mode)'}">${isRecNow ? spSvg('stop') + ' Stop rec' : 'Record vocals ▾'}</button></label>
      </div>
    </details>
    <details class="sp-acc" data-acc="labels" ${acc('labels') ? 'open' : ''}>
      <summary class="sp-acc-sum"><span>Display &amp; Labels</span><small>${lblSum}</small></summary>
      <div class="sp-form">
        <div class="sp-set-toggles"><button type="button" data-sp="nums" data-ctl="nums" class="${st.nums ? 'on' : ''}" title="Number every measure">Measure #</button><button type="button" data-sp="lbl" data-v="solfege" data-ctl="solfege" class="${st.labels === 'solfege' ? 'on' : ''}" title="Solfege syllables above the notes (movable do)">Solfege</button><button type="button" data-sp="lbl" data-v="counts" data-ctl="counts" class="${st.labels === 'counts' ? 'on' : ''}" title="Rhythm counting above the notes">Counts</button></div>
        <label data-ctl="layout">Layout <button type="button" data-sp="layout" title="Switch between scrolling down the page and one long line scrolling sideways">${st.layout === 'h' ? 'Sideways' : 'Down'}</button></label>
        <label data-ctl="playhead">Playhead <button type="button" data-sp="playhead" class="sp-phbtn ${pm !== 'off' ? 'on' : ''}" title="Playhead: glides on the beat, jumps from note to note, or is off. Click to switch."><b>${({ beat: 'Beat', notes: 'Note', off: 'Off' })[pm] || 'Off'}</b></button></label>
        <label data-ctl="show" title="Choose which staves are visible">Staves <select data-spk="view">${opt('all', st.view || 'all', 'All staves')}${opt('voices', st.view || 'all', 'Voices only')}${opt('focus', st.view || 'all', 'Focus only')}</select></label>
        <label class="srchk" data-ctl="colour" title="Color each voice part on the sheet music"><input type="checkbox" data-spk="colorParts" ${st.colorParts === true ? 'checked' : ''}> Colour parts</label>
        <label data-ctl="solminor" title="How minor keys are sung">Minor <select data-spk="solMinor">${opt('do', S.settings.solMinor || 'do', 'do-based (do = tonic)')}${opt('la', S.settings.solMinor || 'do', 'la-based (la = tonic)')}</select></label>
        <label data-ctl="rhysys" title="Syllables used when Counts is turned on">Counts <select data-spk="rhythmSystem">${(typeof RHYTHM_SYSTEMS !== 'undefined' ? RHYTHM_SYSTEMS : [['numbers', 'Numbers (1 e & a)']]).map(([v, l]) => opt(v, S.settings.rhythmSystem || 'numbers', l)).join('')}</select></label>
        <div class="sp-acc-acts"><button type="button" data-sp="custom">${IC('ico:eye')} Buttons to show…</button></div>
        <div class="sp-note" data-ctl="help">Speed-up starts at that percentage of the tempo slider and adds the step each time the loop repeats, until it reaches the full tempo. Repeat signs and 1st / 2nd endings are followed (D.C. / D.S. / Coda are not yet).</div>
      </div>
    </details>
    <details class="sp-acc" data-acc="grading" ${acc('grading') ? 'open' : ''}>
      <summary class="sp-acc-sum"><span>Grading &amp; Sync</span><small>${avDelayMs()} ms</small></summary>
      <div class="sp-form">
        <div data-ctl="mixer">${metVolSlider()}</div>
        <div data-ctl="strictness">${typeof grStrictnessSlider === 'function' ? grStrictnessSlider(st.tempo || 80) : ''}</div>
        <div class="sr-sync sp-sync" data-ctl="sync" title="If the playhead is ahead of or behind the sound on this device, slide this, or press Calibrate and tap along with 8 clicks.">Playhead sync <span><input type="range" min="-200" max="600" step="10" value="${avDelayMs()}" data-action-input="av-delay"><b class="av-v">${avDelayMs()} ms</b><button type="button" data-action="av-cal">Calibrate…</button></span></div>
      </div>
    </details>`;
  };
  // ----- geometry from the drawn score
  const U = () => 10 * (ctl.osmd?.zoom || 1);
  const boxes = () => {
    const ML = ctl.osmd?.GraphicSheet?.MeasureList || [], out = [];
    const svg = $q('.sp-osmd svg, .sp-osmd canvas'), ov = $q('.sp-ov').getBoundingClientRect();
    const sr = svg ? svg.getBoundingClientRect() : ov, base = { x: sr.left - ov.left, y: sr.top - ov.top };
    ML.forEach((staffs, i) => {
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (const gm of staffs || []) {
        const ps = gm?.PositionAndShape; if (!ps || gm.ParentStaff?.ParentInstrument?.Visible === false) continue;
        const ax = ps.AbsolutePosition.x, ay = ps.AbsolutePosition.y;
        const bl = ps.BorderLeft ?? 0, br = ps.BorderRight ?? ps.Size.width, bt = ps.BorderTop ?? 0, bb = ps.BorderBottom ?? ps.Size.height;
        x0 = Math.min(x0, ax + bl); x1 = Math.max(x1, ax + br); y0 = Math.min(y0, ay + Math.min(bt, -1)); y1 = Math.max(y1, ay + Math.max(bb, 5));
      }
      // where each beat-position in this measure is drawn (first notehead at that time, any staff)
      const kn = new Map();
      for (const gm of staffs || []) {
        if (!gm || gm.ParentStaff?.ParentInstrument?.Visible === false) continue;
        for (const se of gm.staffEntries || []) {
          const tq = (se.relInMeasureTimestamp?.RealValue ?? NaN) * 4, sx = se.PositionAndShape?.AbsolutePosition?.x;
          if (!isFinite(tq) || !isFinite(sx)) continue;
          const k = Math.round(tq * 1000); kn.set(k, Math.min(kn.get(k) ?? 1e9, sx));
        }
      }
      const knots = [...kn.entries()].map(([k, x]) => [k / 1000, base.x + x * U()]).sort((a, b) => a[0] - b[0]);
      // Top line of top visible staff through bottom line of bottom visible staff (gm.PositionAndShape.AbsolutePosition.y is the exact staff top line)
      let st0 = 1e9, sb0 = -1e9, topClear = 1e9;
      const staves = [], insts = ctl.osmd.Sheet?.Instruments || [];   // each staff's part and top/bottom line, for picking one staff
      for (const gm of staffs || []) {
        const ps = gm?.PositionAndShape;
        if (!ps || gm.ParentStaff?.ParentInstrument?.Visible === false) continue;
        const sy = ps.AbsolutePosition.y;
        staves.push({ pi: insts.indexOf(gm.ParentStaff?.ParentInstrument), top: base.y + sy * U(), bot: base.y + (sy + 4) * U() });
        st0 = Math.min(st0, sy);
        sb0 = Math.max(sb0, sy + 4);
        topClear = Math.min(topClear, sy + Math.min(ps.BorderTop ?? 0, -1.2));
      }
      out[i] = x1 > x0 ? {
        x: base.x + x0 * U(), y: base.y + y0 * U(), w: (x1 - x0) * U(), h: (y1 - y0) * U(), knots, staves,
        sysTop: base.y + st0 * U(), sysBot: base.y + sb0 * U(), pillTop: base.y + topClear * U(),
      } : null;
    });
    // System-wide clear bounds (above highest note/stem, below lowest note/stem/lyric) so the split playhead never overlaps notes
    const sysGroups = [];
    for (const r of out) {
      if (!r) continue;
      let g = sysGroups.find(s => Math.abs(s.sysTop - r.sysTop) < 4);
      if (!g) { g = { sysTop: r.sysTop, clearTop: Math.min(r.y, r.pillTop), clearBot: Math.max(r.y + r.h, r.sysBot + 14), items: [] }; sysGroups.push(g); }
      g.clearTop = Math.min(g.clearTop, r.y, r.pillTop);
      g.clearBot = Math.max(g.clearBot, r.y + r.h, r.sysBot + 14);
      g.items.push(r);
    }
    for (const g of sysGroups) for (const r of g.items) { r.clearTop = g.clearTop; r.clearBot = g.clearBot; }
    return out;
  };
  let BOX = [];
  ctl.drawSel = () => {
    const sel = $q('.sp-sel'); sel.innerHTML = '';
    const osmdEl = $q('.sp-osmd');
    osmdEl?.querySelectorAll('text[data-sp-hidemnum]').forEach(t => { t.style.opacity = ''; t.removeAttribute('data-sp-hidemnum'); });
    if (!BOX.length) return;
    sel.classList.toggle('off', !st.loop.on);
    const a = Math.min(st.loop.a, st.loop.b), b = Math.max(st.loop.a, st.loop.b);
    const labelTxt = a === b ? `m. ${mNum(a)}` : `m. ${mNum(a)}–${mNum(b)}`;
    // Draw clean highlight bands in BOTH Loop (accent/coral) and non-Loop (blue) modes,
    // with the measure pill sitting cleanly above the left edge of the first selected measure.
    const groups = [];
    for (let i = a; i <= b; i++) {
      const r = BOX[i]; if (!r) continue;
      // only the picked staves when a measure was picked on one staff, else the whole system
      const pk = ctl.selParts ? (r.staves || []).filter(s => ctl.selParts.has(s.pi)) : [];
      const top = pk.length ? Math.min(...pk.map(s => s.top)) : r.sysTop, bot = pk.length ? Math.max(...pk.map(s => s.bot)) : r.sysBot;
      const g = groups[groups.length - 1];
      if (g && Math.abs(g.sys - r.sysTop) < 2 && r.x >= g.right - 2) {
        g.right = r.x + r.w; g.last = i; g.pillTop = Math.min(g.pillTop, r.pillTop); g.top = Math.min(g.top, top); g.bot = Math.max(g.bot, bot);
      } else {
        groups.push({ left: r.x, right: r.x + r.w, sys: r.sysTop, top, bot, pillTop: r.pillTop, first: i, last: i });
      }
    }
    const pad = 12;
    groups.forEach((g, k) => {
      const d = document.createElement('i');
      d.className = (g.first === a ? 'start ' : '') + (g.last === b ? 'end' : '');
      const topY = g.top - pad, h = Math.max(24, (g.bot - g.top) + pad * 2);
      Object.assign(d.style, { left: g.left - 1 + 'px', top: topY + 'px', width: g.right - g.left + 2 + 'px', height: h + 'px' });
      if (k === 0) {
        const t = document.createElement('b');
        t.textContent = labelTxt;
        t.style.bottom = `calc(100% + ${ctl.selParts ? 4 : Math.max(4, Math.round(topY - g.pillTop))}px)`;   // a picked staff's band: right on it
        d.appendChild(t);
      }
      sel.appendChild(d);
    });
    ctl.drawNote();
    // Hide the score's printed measure number right where the selection starts (already shown by the pill)
    const g0 = groups[0], scoreEl = $q('.sp-score');
    if (g0 && osmdEl && scoreEl) {
      const startNum = String(mNum(a)), sr = scoreEl.getBoundingClientRect();
      for (const tx of osmdEl.querySelectorAll('text')) {
        if (tx.textContent.trim() !== startNum) continue;
        const br = tx.getBoundingClientRect();
        const cx = br.left + br.width / 2 - sr.left + scoreEl.scrollLeft;
        const cy = br.top + br.height / 2 - sr.top + scoreEl.scrollTop;
        if (Math.abs(cx - g0.left) < 28 && cy >= g0.top - 48 && cy <= g0.top + 14) {
          tx.style.opacity = '0'; tx.setAttribute('data-sp-hidemnum', '1');
        }
      }
    }
  };
  ctl.hidePlayhead = () => {
    const ph = $q('.sp-ph'); if (ph) { ph.hidden = true; ph.classList.remove('pulse'); }
    const mhl = $q('.sp-mhl'); if (mhl) { mhl.hidden = true; mhl.classList.remove('in-count'); }
    if (typeof grClearVisualMetro === 'function') grClearVisualMetro($q('.sp-score'));
    ctl.showVerse?.();
  };
  ctl.drawPlayhead = (now, inCount = false) => {
    const M = ctl.marks; if (!M.length || !ctl.sc) return;
    let i = M.length - 1; while (i > 0 && M[i].t > now) i--;
    const a = M[i], b = M[i + 1];
    const q = a.hold || !b || b.jump ? a.q : a.q + (b.q - a.q) * Math.max(0, Math.min(1, (now - a.t) / ((b.t - a.t) || 1)));
    const P = ctl.sc.perf, ms = ctl.sc.measures;
    let pi = P.findIndex(m => q >= m.start - 1e-9 && q < m.start + m.len - 1e-9); if (pi < 0) pi = P.length - 1;
    ctl.showVerse?.(P[pi].verse);
    const mi = ctl.playMi = P[pi].w, r = BOX[mi], ph = $q('.sp-ph'), mhl = $q('.sp-mhl');
    if (!r || !ph) { if (ph) ph.hidden = true; if (mhl) mhl.hidden = true; return; }
    // During grading, use the assignment's graded playhead setting ('measure' / 'beat' / 'off', defaulting to 'off' in standalone app);
    // during normal playback, follow the toolbar Playhead toggle.
    const gradingHere = typeof GR !== 'undefined' && GR.on && GR.host === ctl.host;
    const phMode = gradingHere ? (st.gradePlayhead ?? 'off') : (st.playhead ?? 'beat');
    if (phMode === 'off') { ph.hidden = true; if (mhl) mhl.hidden = true; return; }
    if (phMode === 'measure') {
      ph.hidden = true;
      if (mhl) {
        const clearTop = r.clearTop ?? Math.min(r.y, r.sysTop ?? r.y);
        const clearBot = r.clearBot ?? Math.max(r.y + r.h, (r.sysBot ?? (r.y + r.h)) + 14);
        const topY = Math.max(2, clearTop - 6);
        const h = Math.max(24, (clearBot + 6) - topY);
        mhl.hidden = false;
        mhl.classList.toggle('in-count', !!inCount);
        Object.assign(mhl.style, { transform: `translate(${r.x}px, ${topY}px)`, width: `${r.w}px`, height: `${h}px` });
        const sc = $q('.sp-score');
        if (sc) {
          if (topY < sc.scrollTop + 10 || topY + h > sc.scrollTop + sc.clientHeight - 10) sc.scrollTop = Math.max(0, topY - sc.clientHeight * 0.25);
          if (st.layout === 'h' && (r.x < sc.scrollLeft + 30 || r.x + r.w > sc.scrollLeft + sc.clientWidth - 30)) sc.scrollLeft = Math.max(0, r.x - sc.clientWidth * 0.25);
        }
      }
      if (ctl.lastIter !== ctl.iter) { ctl.lastIter = ctl.iter; ctl.updateBar(); }
      return;
    }
    if (mhl) mhl.hidden = true;
    const m = ms[mi], dq = q - P[pi].start;
    let x;
    const K = r.knots || [];
    if (K.length && phMode === 'notes') {
      // jump note-to-note, slightly left of each notehead so notes are never covered
      let j = 0; while (j < K.length - 1 && dq >= K[j + 1][0]) j++;
      x = K[j][1];
    } else if (K.length) {
      // Glide on a beat grid. Printed music isn't spaced by time (a half note gets barely more room than a
      // quarter), so gliding note to note sped up and slowed down. Beats that start a note are pinned to that
      // note; the beats in between are spaced evenly. The measure ends where the next measure's first beat is
      // drawn when it's on the same line, so the playhead carries on past the barline instead of jumping.
      const nb = BOX[P[pi + 1]?.w], sameRow = nb && nb.knots?.length && Math.abs((nb.sysTop ?? nb.y) - (r.sysTop ?? r.y)) < 4 && nb.x >= r.x + r.w - 4;
      const G = [];
      for (let bq = 0; bq < m.len - 1e-6; bq++) { const k = K.find(p => Math.abs(p[0] - bq) < 1e-3); G.push([bq, k ? k[1] : NaN]); }
      if (!G.length) G.push([0, NaN]);
      if (!isFinite(G[0][1])) G[0][1] = K[0][0] <= 1e-3 ? K[0][1] : Math.min(K[0][1], r.x + Math.min(14, r.w * 0.08));
      G.push([m.len, Math.max(G[0][1], sameRow ? nb.knots[0][1] : r.x + r.w - 4)]);
      for (let j = 1; j < G.length - 1; j++) if (!isFinite(G[j][1])) {
        let e = j + 1; while (!isFinite(G[e][1])) e++;
        G[j][1] = G[j - 1][1] + (G[e][1] - G[j - 1][1]) * (G[j][0] - G[j - 1][0]) / (G[e][0] - G[j - 1][0]);
      }
      for (let j = 1; j < G.length; j++) G[j][1] = Math.max(G[j][1], G[j - 1][1]);   // never backwards
      let j = 0; while (j < G.length - 2 && dq >= G[j + 1][0]) j++;
      const [qa, xa] = G[j], [qb, xb] = G[j + 1];
      x = xa + (xb - xa) * Math.max(0, Math.min(1, (dq - qa) / ((qb - qa) || 1)));
    } else { const f = Math.max(0, Math.min(1, dq / (m.len || 1))), pad = Math.min(14, r.w * 0.08); x = r.x + pad + f * (r.w - pad * 1.5); }
    x = Math.max(r.x + 2, x - 6);
    if (!ph.firstChild) ph.innerHTML = '<i class="seg top"></i><i class="seg bot"></i>';
    const segLen = 20, gap = 8;
    const clearTop = r.clearTop ?? Math.min(r.y, r.sysTop ?? r.y);
    const clearBot = r.clearBot ?? Math.max(r.y + r.h, (r.sysBot ?? (r.y + r.h)) + 14);
    const topEnd = Math.max(6, clearTop - gap);
    const y0 = Math.max(0, topEnd - segLen);
    const topSegH = Math.max(6, topEnd - y0);
    const botStart = (clearBot + gap) - y0;
    const totalH = botStart + segLen;
    ph.hidden = false;
    ph.classList.toggle('is-play', !st.loop.on);
    ph.classList.toggle('pulse', !!inCount);
    Object.assign(ph.style, { transform: `translate(${x}px, ${y0}px)`, height: totalH + 'px' });
    ph.children[0].style.height = topSegH + 'px';
    ph.children[1].style.top = botStart + 'px';
    ph.children[1].style.height = segLen + 'px';
    const sc = $q('.sp-score');                                     // keep the playhead in view
    if (y0 < sc.scrollTop + 10 || y0 + totalH > sc.scrollTop + sc.clientHeight - 10) sc.scrollTop = Math.max(0, y0 - sc.clientHeight * 0.25);
    // sideways only in the one-long-line layout: in "Down" a score a little wider than its box got pulled left and lost its clef
    if (st.layout === 'h' && (x < sc.scrollLeft + 30 || x > sc.scrollLeft + sc.clientWidth - 60)) sc.scrollLeft = Math.max(0, x - sc.clientWidth * 0.3);
    if (ctl.lastIter !== ctl.iter) { ctl.lastIter = ctl.iter; ctl.updateBar(); }
  };
  const SP_COLORS = ['#1f6fd1', '#1a9a5a', '#c2410c', '#8b3fc7', '#b8860b', '#0e7490', '#be185d', '#4d7c0f'];
  ctl.lineColor = i => SP_COLORS[i % SP_COLORS.length];
  // tag every drawn note with the line (part / voice) it belongs to
  ctl.tagNotes = () => {
    const o = ctl.osmd, sc = ctl.sc; if (!o || !sc) return;
    const insts = o.Sheet?.Instruments || [];
    for (const staffs of o.GraphicSheet?.MeasureList || []) for (const gm of staffs || []) {
      if (!gm) continue;
      const pi = insts.indexOf(gm.ParentStaff?.ParentInstrument);
      for (const se of gm.staffEntries || []) for (const gve of se.graphicalVoiceEntries || []) {
        const vid = String(gve.parentVoiceEntry?.ParentVoice?.VoiceId ?? '1');
        let li = sc.lines.findIndex(L => L.part === pi && L.voice === vid);
        if (li < 0) li = sc.lines.findIndex(L => L.part === pi);
        for (const n of gve.notes || []) { const g = n.getSVGGElement?.(); if (g && li >= 0) g.setAttribute('data-line', li); }
      }
    }
    ctl.tagVerses?.();
    ctl.paint();
  };
  // colour what you're hearing: playing parts in their colour (the focused one strongest), muted/non-soloed parts grey
  ctl.paint = () => {
    const sc = ctl.sc; if (!sc) return;
    const on = st.colorParts === true;                // black notes unless Colour is ticked
    $q('.sp-osmd').classList.toggle('sp-colored', on);
    const F = spFoc(st), S0 = spSoloNow(ctl);
    for (const g of root.querySelectorAll('.sp-osmd [data-line]')) {
      const i = +g.getAttribute('data-line'), L = sc.lines[i];
      if (!L) { g.style.removeProperty('--c'); g.style.opacity = ''; continue; }
      const muted = st.parts[i]?.on === false || (S0.length > 0 && !S0.includes(i));
      // black notes: parts you aren't hearing still fade
      if (!on) { g.style.removeProperty('--c'); g.style.opacity = muted ? '0.35' : ''; continue; }
      const dim = !muted && F.length && !F.includes(i);
      g.style.setProperty('--c', muted ? '#9aa0ad' : L.acc ? '#333a48' : ctl.lineColor(i));
      g.style.opacity = muted ? '0.35' : dim ? '0.55' : '';
    }
  };
  ctl.applySpacing = () => {
    const R = ctl.osmd?.EngravingRules; if (!R) return false;
    R.__base ||= { s: R.StaffDistance, b: R.BetweenStaffDistance, m: R.MinimumDistanceBetweenSystems, vm: R.VoiceSpacingMultiplierVexflow ?? 0.85, va: R.VoiceSpacingAddendVexflow ?? 3, ks: R.MinSkyBottomDistBetweenStaves ?? 1, ky: R.MinSkyBottomDistBetweenSystems ?? 1 };
    // wider note spacing while labels are shown, so syllables / counts don't crowd
    R.VoiceSpacingMultiplierVexflow = st.labels ? R.__base.vm * 1.45 : R.__base.vm;
    R.VoiceSpacingAddendVexflow = st.labels ? R.__base.va + 2.5 : R.__base.va;
    const multi = ctl.sc?.lines.some((L, i) => !L.acc && L.voice && ctl.sc.lines.some((M, j) => j !== i && M.part === L.part));
    const extra = st.labels ? (multi ? 5.6 : 3.8) : 0;
    // staves are spaced by what's actually on them (notes, lyrics): add the label room to that gap too
    R.MinSkyBottomDistBetweenStaves = R.__base.ks + extra; R.MinSkyBottomDistBetweenSystems = R.__base.ky + extra;
    const want = [R.__base.s + extra, R.__base.b + extra, R.__base.m + extra];
    const cur = [R.StaffDistance, R.BetweenStaffDistance, R.MinimumDistanceBetweenSystems];
    const spacingChanged = R.__lastLbl !== !!st.labels; R.__lastLbl = !!st.labels;
    if (want.every((v, i) => Math.abs(v - cur[i]) < 1e-6) && !spacingChanged) return false;
    [R.StaffDistance, R.BetweenStaffDistance, R.MinimumDistanceBetweenSystems] = want;
    return true;
  };
  ctl.applyNums = () => {
    const o = ctl.osmd; if (!o) return;
    try { o.setOptions({ drawMeasureNumbers: true, measureNumberInterval: st.nums ? 1 : 1000 }); } catch { }
    const R = o.EngravingRules; if (R) { R.RenderMeasureNumbersOnlyAtSystemStart = !st.nums; R.MeasureNumberLabelHeight = st.nums ? 1.6 : R.MeasureNumberLabelHeight; }
  };
  // solfege (movable do; minor is do-based like the sight-reading widget) and rhythm counts, above the notes
  const SOL_UP = ['do', 'di', 're', 'ri', 'mi', 'fa', 'fi', 'sol', 'si', 'la', 'li', 'ti'];
  const SOL_MIN = ['do', 'di', 're', 'me', 'mi', 'fa', 'fi', 'sol', 'le', 'la', 'te', 'ti'];
  const spSyl = (pc, m) => {
    const minor = /minor/i.test(m.mode || '') && S.settings.solMinor !== 'la', tonic = (((m.fifths || 0) * 7) % 12 + 12 + (minor ? 9 : 0)) % 12;
    return (minor ? SOL_MIN : SOL_UP)[(pc - tonic + 12) % 12];
  };
  const spCount = (dq, m, dur = 1) => {
    const compound = m.bt === 8 && m.beats % 3 === 0 && m.beats > 3, bu = compound ? 1.5 : 4 / m.bt;
    const sys = typeof rhythmSys === 'function' ? rhythmSys() : (S.settings?.rhythmSystem || 'numbers');
    if (typeof rhythmSyllable === 'function') {
      const p = compound ? dq : (bu === 1 ? dq : dq / bu);
      return rhythmSyllable(p, compound ? 'compound' : 'simple', false, dur, null, 0, sys);
    }
    const beat = Math.floor(dq / bu + 1e-6), f = dq / bu - beat, near = x => Math.abs(f - x) < 0.02;
    if (near(0)) return String(beat + 1);
    if (compound) return near(1 / 3) ? 'la' : near(2 / 3) ? 'li' : near(1 / 6) || near(0.5) || near(5 / 6) ? 'ta' : '·';
    return (bu === 1 || bu === 0.5) ? (near(0.5) ? '&' : near(0.25) ? 'e' : near(0.75) ? 'a' : near(1 / 3) ? 'trip' : near(2 / 3) ? 'let' : '·') : '·';
  };
  ctl.drawLabels = () => {
    const box = $q('.sp-lbls'); if (!box) return;   // this score's window is gone
    box.innerHTML = '';
    const o = ctl.osmd, sc = ctl.sc; if (!o || !sc || !st.labels) return;
    const insts = o.Sheet?.Instruments || [], activeSel = spSolo(st).length ? spSolo(st) : spFoc(st);
    const F = activeSel.filter(f => !sc.lines[f]?.acc);
    let want = F.length ? new Set(F) : new Set(sc.lines.map((L, i) => i).filter(i => !sc.lines[i].acc));
    if (!want.size) want = new Set(activeSel.length ? activeSel : sc.lines.map((L, i) => i));
    const svg = $q('.sp-osmd svg'); if (!svg) return;
    const ov = $q('.sp-ov').getBoundingClientRect(), sr = svg.getBoundingClientRect(), bx = sr.left - ov.left, by = sr.top - ov.top, u = U();
    const items = [], tops = new Map();
    (o.GraphicSheet?.MeasureList || []).forEach((staffs, mi) => {
      const m = sc.measures[mi]; if (!m) return;
      for (const gm of staffs || []) {
        if (!gm || gm.ParentStaff?.ParentInstrument?.Visible === false) continue;
        const pi = insts.indexOf(gm.ParentStaff?.ParentInstrument);
        const ps = gm.PositionAndShape, ay = ps.AbsolutePosition.y;
        // bottom of this staff on this line, including notes below it and the lyrics
        const sl = gm.ParentStaffLine?.PositionAndShape;
        const bot = sl ? sl.AbsolutePosition.y + Math.max(sl.BorderBottom ?? 4, 4) : ay + Math.max(ps.BorderBottom ?? 4, 4);
        const gkey = (gm.ParentStaff?.idInMusicSheet ?? pi) + '|' + Math.round(ay);
        tops.set(gkey, Math.max(tops.get(gkey) ?? -1e9, bot));
        for (const se of gm.staffEntries || []) {
          const dq = (se.relInMeasureTimestamp?.RealValue ?? 0) * 4;
          for (const gve of se.graphicalVoiceEntries || []) {
            const vid = String(gve.parentVoiceEntry?.ParentVoice?.VoiceId ?? '1');
            let li = sc.lines.findIndex(L => L.part === pi && L.voice === vid); if (li < 0) li = sc.lines.findIndex(L => L.part === pi);
            if (li < 0 || !want.has(li)) continue;
            const notes = (gve.notes || []).filter(n => n.sourceNote && !n.sourceNote.isRest?.() && n.sourceNote.Pitch);
            if (!notes.length) continue;
            // a chord: label its top note; tied continuations get no label
            const sn = notes[notes.length - 1].sourceNote;
            if (sn.NoteTie && sn.NoteTie.StartNote !== sn) continue;
            const pc = ((sn.Pitch.FundamentalNote ?? 0) + Math.round(sn.Pitch.AccidentalHalfTones ?? 0) + 120) % 12;
            const dur = (sn.Length?.RealValue ?? 0.25) * 4;
            const txt = st.labels === 'solfege' ? spSyl(pc, m) : spCount(dq, m, dur);
            const nx = notes[notes.length - 1].PositionAndShape?.AbsolutePosition?.x ?? se.PositionAndShape.AbsolutePosition.x;
            items.push({ gkey, li, x: nx, txt });
          }
        }
      }
    });
    // one tidy row per staff line (two voices on one staff get two rows)
    const rowOf = new Map();
    for (const it of items) {
      const r = rowOf.get(it.gkey) || []; if (!r.includes(it.li)) r.push(it.li); rowOf.set(it.gkey, r);
    }
    const frag = document.createDocumentFragment(), fs = Math.max(9, Math.min(18, 1.45 * u));
    items.sort((p, q) => p.gkey < q.gkey ? -1 : p.gkey > q.gkey ? 1 : p.li - q.li || p.x - q.x);
    const lastEnd = new Map();
    for (const it of items) {
      const rows = rowOf.get(it.gkey), row = rows.indexOf(it.li);
      const px = bx + it.x * u, half = it.txt.length * fs * 0.3 + 2, k = it.gkey + '|' + it.li;
      const prev = lastEnd.get(k) || { end: -1e9, drop: 0 };
      const drop = px - half < prev.end + 2 && !prev.drop ? 1 : 0;      // would touch the previous label: drop half a line
      lastEnd.set(k, { end: px + half, drop });
      const y = (tops.get(it.gkey) + 0.5 + row * 1.8 + drop * 1.15) * u + by;
      const d = document.createElement('span'); d.textContent = it.txt;
      d.style.cssText = `left:${px}px;top:${y}px;font-size:${fs}px;color:${st.colorParts === true ? ctl.lineColor(it.li) : '#1d2330'}`;
      frag.appendChild(d);
    }
    box.appendChild(frag);
  };
  // A short score only fills part of the line, so it sat against the left edge. In the "Down" layout, slide
  // the drawing over so the music is centered. Overlays measure from the drawing, so they follow along.
  // Up and down too: the measure label and the playhead's top mark sit above the music, and they were cut off
  // when the music started at the very top of the box, so there's always room for them.
  ctl.centerScore = () => {
    const page = $q('.sp-osmd > div:not(.sp-ov)'), svg = page?.querySelector('svg'), scEl = $q('.sp-score');
    if (!page) return;
    page.style.left = ''; page.style.width = ''; page.style.overflow = ''; page.style.marginTop = '';
    if (svg && scEl) {
      const H = scEl.clientHeight, h = svg.getBoundingClientRect().height;
      if (H && h) page.style.marginTop = Math.max(36, Math.round((H - h) / 2)) + 'px';
    }
    if (st.layout === 'h' || !svg) return;
    let bb; try { bb = svg.getBBox(); } catch { return; }
    const vbW = svg.viewBox?.baseVal?.width, W = svg.clientWidth || svg.getBoundingClientRect().width;
    if (!bb || !bb.width || !vbW || !W) return;
    const k = W / vbW, left = bb.x * k, right = (bb.x + bb.width) * k;
    const off = Math.round((W - right - left) / 2);   // equal space on both sides
    if (off < 8) return;
    Object.assign(page.style, { left: off + 'px', width: `calc(100% - ${off}px)`, overflow: 'hidden' });   // the clipped part is empty
  };
  ctl.relayout = () => {
    if (!ctl.osmd) return;
    const scEl = $q('.sp-score'); if (!scEl) return;
    const w = scEl.clientWidth;
    if (!w || w === ctl.lastW) { if (w) ctl.centerScore(); BOX = boxes(); ctl.drawSel(); ctl.drawLabels(); ctl.drawGradeMarks(); ctl._paintPlayhead?.(); return; }
    ctl.lastW = w;
    try { ctl.osmd.render(); } catch { }
    ctl.centerScore();
    ctl.lastW = scEl.clientWidth || w;   // capture post-render width (e.g. if a Windows scrollbar appeared/disappeared)
    BOX = boxes(); ctl.drawSel(); ctl.tagNotes(); ctl.drawLabels(); ctl.drawGradeMarks(); ctl._paintPlayhead?.();
  };
  // ----- events
  root.addEventListener('pointerdown', () => { SP_ACTIVE = ctl; window.__spaceTarget = 'sp'; ctl.keysOff = false; });
  root.addEventListener('click', e => {
    const b = e.target.closest('[data-sp]');
    if (b) {
      e.stopPropagation(); SP_ACTIVE = ctl;
      const k = b.dataset.sp;
      const metroLive = k === 'metro' && typeof GR !== 'undefined' && GR.on && GR.host === ctl.host && GR.metroGain;   // Metronome mid-take: just switch the clicks
      if (k !== 'grade' && k !== 'grade-menu' && k !== 'gradego' && !metroLive && typeof GR !== 'undefined' && (GR.on || GR.starting)) grStop(false);
      if (k === 'play') { if (ctl.playing) spStop(); else if (ctl.sc) spPlay(ctl); }
      if (k === 'tempo-step') { st.tempo = Math.max(30, Math.min(150, st.tempo + Number(b.dataset.d))); ctl.updateBar(); ctl.drawVoices(); onChange(); }
      if (k === 'tempo-reset') { if (st.tempo !== 100) { st.tempo = 100; ctl.updateBar(); ctl.drawVoices(); onChange(); } }
      if (k === 'tempo-edit') {
        const bpmEl = $q('.sp-bpm');
        const origBpm = ctl.sc ? Math.round(spBpmAt(ctl.sc, ctl.sc.measures[Math.min(st.loop.a, st.loop.b)]?.start || 0)) : 0;
        if (!bpmEl || !origBpm || bpmEl.querySelector('input')) return;
        const curBpm = Math.round(origBpm * st.tempo / 100);
        const inp = document.createElement('input');
        inp.type = 'number'; inp.min = Math.round(origBpm * 0.3); inp.max = Math.round(origBpm * 1.5); inp.value = String(curBpm);
        inp.className = 'sp-bpm-inp'; inp.title = `Type target BPM (original: ${origBpm} BPM)`;
        inp.onclick = ev => ev.stopPropagation();
        let closed = false;
        const done = commit => {
          if (closed) return;
          closed = true;
          if (commit) {
            const v = Number(inp.value);
            if (isFinite(v) && v > 0) { st.tempo = Math.max(30, Math.min(150, Math.round((v / origBpm) * 100))); onChange(); }
          }
          bpmEl.innerHTML = ''; ctl.updateBar(); ctl.drawVoices();
        };
        inp.onkeydown = ev => { ev.stopPropagation(); if (ev.key === 'Enter') { ev.preventDefault(); done(true); } if (ev.key === 'Escape') { ev.preventDefault(); done(false); } };
        inp.onblur = () => done(true);
        bpmEl.innerHTML = ''; bpmEl.appendChild(inp); inp.focus(); inp.select();
        return;
      }
      if (k === 'loop-sel') { st.loop.on = true; onChange(); ctl.updateBar(); ctl.drawSel(); return; }
      if (k === 'sync-check') { ctl.closeGradeMenu(); if (typeof openAvCal === 'function') openAvCal(); return; }
      if (k === 'metro') {
        st.metronome = !st.metronome; onChange(); ctl.updateBar();
        if (metroLive) try { GR.metroGain.gain.setTargetAtTime(st.metronome ? 0.45 : 0, GR.c.currentTime, 0.01); } catch { }
      }
      if (k === 'loop') { st.loop.on = !st.loop.on; ctl.pick = null; onChange(); ctl.updateBar(); ctl.drawSel(); ctl.drawVoices(); }
      if (k === 'zoom') { st.zoom = Math.max(0.3, Math.min(2.5, +(st.zoom + Number(b.dataset.d)).toFixed(2))); ctl.updateBar(); onChange(); if (ctl.osmd) { ctl.osmd.zoom = st.zoom; ctl.lastW = 0; ctl.relayout(); } }
      if (k === 'zoom-reset') { st.zoom = 1; ctl.updateBar(); onChange(); if (ctl.osmd) { ctl.osmd.zoom = st.zoom; ctl.lastW = 0; ctl.relayout(); } }
      if (k === 'focus-all') {
        st.focus = null; st.solo = null; ctl.setSelParts(null); ctl.drawSel();
        onChange(); ctl.refreshVoicesUI(); ctl.drawLabels(); if ((st.view || 'all') === 'focus') ctl.applyView();
      }
      if (k === 'focus') {
        if (b.dataset.i === '') st.focus = null;
        else { const F = new Set(spFoc(st)), i = +b.dataset.i; F.has(i) ? F.delete(i) : F.add(i); st.focus = F.size ? [...F].sort((x, y) => x - y) : null; }
        onChange(); ctl.refreshVoicesUI(); ctl.drawLabels(); if ((st.view || 'all') === 'focus') ctl.applyView();
      }
      if (k === 'solo') {
        const S0 = new Set(spSolo(st)), i = +b.dataset.i;
        S0.has(i) ? S0.delete(i) : S0.add(i);
        st.solo = S0.size ? [...S0].sort((x, y) => x - y) : null;
        ctl.setSelParts(null); ctl.drawSel();              // the mixer's Solo takes over from a staff pick
        onChange(); ctl.refreshVoicesUI(); ctl.drawLabels(); if ((st.view || 'all') === 'focus') ctl.applyView();
      }
      if (k === 'voices') { st.voicesOpen = !st.voicesOpen; onChange(); ctl.drawVoices(); ctl.updateBar(); return; }
      if (k === 'rec-menu') {
        if (SP_VREC.on && SP_VREC.ctl === ctl) { ctl.closeGradeMenu(); spStopVocalRec(true); return; }
        root.querySelector('.sp-recmenu') ? ctl.closeGradeMenu() : ctl.openRecMenu(b);
        return;
      }
      if (k === 'rec-hear-all' || k === 'rec-hear-others' || k === 'rec-hear-none') {
        const sc = ctl.sc; if (!sc) return;
        const recLi = st.recLine != null && sc.lines[st.recLine] ? st.recLine : spGradeLine(ctl);
        st.recHear ||= {};
        sc.lines.forEach((_, i) => {
          st.recHear[i] = k === 'rec-hear-all' ? true : k === 'rec-hear-others' ? i !== recLi : false;
        });
        st.recSelfGuide = !!st.recHear[recLi];
        st.recGuide = sc.lines.some((_, i) => i !== recLi && st.recHear[i]);
        root.querySelectorAll('.sp-recmenu [data-spk="recHear"]').forEach(chk => { chk.checked = !!st.recHear[+chk.dataset.i]; });
        onChange();
        return;
      }
      if (k === 'recgo') {
        const hp = b.dataset.hp === '1';
        st.recHeadphones = hp;
        st.recHear ||= {};
        root.querySelectorAll('.sp-recmenu [data-spk="recHear"]').forEach(chk => { st.recHear[+chk.dataset.i] = chk.checked; });
        const mChk = root.querySelector('.sp-recmenu [data-spk="recMetro"]');
        if (mChk) st.recMetro = mChk.checked;
        const li = st.recLine != null && ctl.sc?.lines[st.recLine] ? st.recLine : spGradeLine(ctl);
        st.recSelfGuide = !!st.recHear[li];
        st.recGuide = !!(ctl.sc?.lines || []).some((_, i) => i !== li && st.recHear[i]);
        onChange();
        ctl.closeGradeMenu();
        spStartVocalRec(ctl, li);
        return;
      }
      if (k === 'vrec') { spStartVocalRec(ctl, +b.dataset.line); return; }
      if (k === 'vsrc') {
        const li = +b.dataset.line, src = b.dataset.src;
        if (src === 'sung' && !ctl.vocalRecs?.[li]?.audioBuffer) { toast('Record your sung voice first (Rec).'); return; }
        (st.parts[li] ||= {}).source = src;
        onChange(); ctl.refreshVoicesUI();
        return;
      }
      if (k === 'vdel') { spDeleteVocalRec(ctl, +b.dataset.line); return; }
      if (k === 'grade') {
        ctl.closeGradeMenu();
        spGradeStart(ctl, $q('[data-sp="grade"]'), st.gradeMode || 'mic');
        return;
      }
      if (k === 'grade-menu') {
        if (typeof GR !== 'undefined' && (GR.on || GR.starting)) { ctl.closeGradeMenu(); grStop(true); return; }
        root.querySelector('.sp-grmenu') ? ctl.closeGradeMenu() : ctl.openGradeMenu(b);
        return;
      }
      if (k === 'gradego') {
        const v = b.dataset.v;
        st.gradeMode = v; onChange();
        ctl.closeGradeMenu();
        spGradeStart(ctl, $q('[data-sp="grade"]'), v);
        return;
      }
      if (k === 'grrecent') { if (typeof grShowRecent === 'function') grShowRecent(ctl.host); return; }
      if (k === 'playhead') { st.playhead = ({ beat: 'notes', notes: 'off', off: 'beat' })[st.playhead ?? 'beat']; onChange(); ctl.updateBar(); if (st.playhead === 'off') ctl.hidePlayhead(); return; }
      if (k === 'pitch') spGivePitch(ctl, b.dataset.w);
      if (k === 'layout') {
        st.layout = st.layout === 'h' ? 'v' : 'h'; onChange(); ctl.updateBar();
        if (ctl.osmd) { ctl.osmd.setOptions({ renderSingleHorizontalStaffline: st.layout === 'h' }); $q('.sp-score').scrollTo(0, 0); ctl.lastW = 0; ctl.relayout(); }
      }
      if (k === 'nums') { st.nums = !st.nums; onChange(); ctl.updateBar(); if (ctl.osmd) { ctl.applyNums(); ctl.lastW = 0; ctl.relayout(); } }
      if (k === 'lbl') { st.labels = st.labels === b.dataset.v ? null : b.dataset.v; onChange(); ctl.updateBar(); if (ctl.applySpacing()) { ctl.lastW = 0; ctl.relayout(); } else ctl.drawLabels(); }
      if (k === 'hold') { ctl.holdMode = !ctl.holdMode; if (!ctl.holdMode) spHoldStop(); ctl.updateBar(); }
      if (k === 'addscore') { ctl.addScore(); return; }
      if (k === 'sample') { ctl.loadSample(); return; }
      if (k === 'remscore') { ctl.removeScore(); return; }
      if (k === 'tabs') { const t = $q('.sp-tabs'); t.hidden = !t.hidden; ctl.drawTabs(); return; }
      if (k === 'custom') { const c = $q('.sp-custom'); c.hidden = !c.hidden; ctl.drawCustom(); }
      if (k === 'barreset') { mbarReset(SP_BARCFG); ctl.rebuildBar(); return; }
      if (k === 'custom-all') { S.settings.spHidden = []; save(); ctl.drawCustom(); spApplyAll(); }
      if (k === 'spots') { const sp = $q('.sp-spots'); sp.hidden = !sp.hidden; ctl.drawSpots(); ctl.updateBar(); }
      if (k === 'spot-add') {
        const a = Math.min(st.loop.a, st.loop.b), bb = Math.max(st.loop.a, st.loop.b), L = spFoc(st).map(f => ctl.sc?.lines[f]?.name).filter(Boolean).join(' + ') || null;
        const def = `m. ${mNum(a)}–${mNum(bb)}${L ? ' · ' + L : ''}${st.tempo !== 100 ? ' · ' + st.tempo + '%' : ''}`;
        const name = prompt('Name this spot:', def); if (name == null) return;
        (st.spots ||= []).push({ id: Math.random().toString(36).slice(2, 9), name: name.trim() || def, a, b: bb, focus: spFoc(st).length ? [...spFoc(st)] : null, tempo: st.tempo, done: false });
        onChange(); ctl.drawSpots();
      }
      if (k === 'spot-go') ctl.goSpot(st.spots.findIndex(x => x.id === b.dataset.id), false);
      if (k === 'spot-play') ctl.goSpot(st.spots.findIndex(x => x.id === b.dataset.id), true);
      if (k === 'spot-step') { const cur = st.spots.findIndex(x => x.id === ctl.curSpot); ctl.goSpot(Math.max(0, Math.min(st.spots.length - 1, cur + Number(b.dataset.d))), ctl.playing); }
      if (k === 'spot-done') { const x = st.spots.find(y => y.id === b.dataset.id); if (x) { x.done = !x.done; onChange(); ctl.drawSpots(); } }
      if (k === 'spot-del') { st.spots = st.spots.filter(y => y.id !== b.dataset.id); onChange(); ctl.drawSpots(); }
      if (k === 'spot-save') { const x = st.spots.find(y => y.id === b.dataset.id); if (x) { Object.assign(x, { a: Math.min(st.loop.a, st.loop.b), b: Math.max(st.loop.a, st.loop.b), focus: spFoc(st).length ? [...spFoc(st)] : null, tempo: st.tempo }); onChange(); ctl.drawSpots(); toast('Spot updated'); } }
      if (k === 'assign') { if (typeof window.HW_TEACHER?.openAssignFromScore === 'function') window.HW_TEACHER.openAssignFromScore(ctl); return; }
      if (k === 'editscore') {
        if (typeof SHOW_SCAN_FIX === 'undefined' || !SHOW_SCAN_FIX) return;
        if (st.fileId) {
          const title = (st.name || S.files[st.fileId]?.name || 'Score').replace(/\.(mxl|musicxml|xml|mscz|mscx)$/i, '');
          const measure = (ctl.playing ? ctl.playMi : null) ?? Math.min(st.loop.a, st.loop.b);
          window.exitNotationFS?.();
          window.RESOURCES?.openScan({ sourceFileId: st.fileId, title, measure, fromScore: VIEW === 'present' });
        } else {
          toast('Open a MusicXML score first to edit it.');
        }
        return;
      }
      if (k === 'fullscreen') { window.toggleNotationFS?.(root, 'sp', ctl); return; }
      if (k === 'settings') { const s = $q('.sp-settings'); s.hidden = !s.hidden; st.settingsOpen = !s.hidden; onChange(); if (!s.hidden) renderSettingsKeep(); else $q('.sp-custom').hidden = true; ctl.applyCtl(); ctl.updateBar(); }
      return;
    }
    // clicking the music: choose where to play from / the loop's first and last measure
    const sc = e.target.closest('.sp-score'); if (!sc || !BOX.length) return;
    e.stopPropagation(); SP_ACTIVE = ctl; ctl.keysOff = false;
    const r = $q('.sp-ov').getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    const i = BOX.findIndex(bx => bx && x >= bx.x && x <= bx.x + bx.w && y >= bx.y && y <= bx.y + bx.h); if (i < 0) return;
    if (ctl.holdMode) {
      // which moment in the measure was clicked: the last drawn note at or before the click
      const K = BOX[i].knots || []; let dq = 0; for (const [kq, kx] of K) if (kx <= x + 6) dq = kq;
      spHoldChord(ctl, ctl.sc.measures[i].start + dq, e.shiftKey || e.altKey);
      return;
    }
    if (ctl.dragged) { ctl.dragged = false; return; }              // a drag already chose the measures
    // Like MuseScore: a note head selects that note (you hear it, ← → step through its part, Play starts every part there);
    // an empty spot on a staff picks the measure on that staff only, and playback plays just that part.
    const hit = !e.shiftKey && ctl.headAt(i, x, y);
    if (hit) { ctl.setSelParts(null); if (hit.ev) ctl.selectNote(hit.ev); else ctl.selectTo(i); return; }
    ctl.pickStaff(i, y, e.shiftKey);
    ctl.selectTo(i, e.shiftKey);
  });
  // click = select one measure, Shift-click = extend to here, drag across measures = select them all
  ctl.selectTo = (i, extend, keepNote) => {
    if (!keepNote) ctl.selNote = null;
    if (extend && ctl.anchor != null) { st.loop.a = Math.min(ctl.anchor, i); st.loop.b = Math.max(ctl.anchor, i); }
    else { ctl.anchor = i; st.loop.a = st.loop.b = i; }
    ctl.startAt = Math.min(st.loop.a, st.loop.b); ctl.pick = null;
    onChange(); ctl.updateBar(); ctl.drawSel();
    if (ctl.playing) spPlay(ctl);
  };
  // Every drawn note head in measure mi: its centre (relative to .sp-ov, like BOX), line, time (quarters) and pitch.
  const eachHead = (mi, fn) => {
    const o = ctl.osmd, sc = ctl.sc, m = sc?.measures[mi], svg = $q('.sp-osmd svg'); if (!o || !m || !svg) return;
    const ov = $q('.sp-ov').getBoundingClientRect(), sr = svg.getBoundingClientRect(), bx = sr.left - ov.left, by = sr.top - ov.top, u = U();
    const insts = o.Sheet?.Instruments || [];
    for (const gm of o.GraphicSheet?.MeasureList?.[mi] || []) {
      if (!gm || gm.ParentStaff?.ParentInstrument?.Visible === false) continue;
      const pi = insts.indexOf(gm.ParentStaff?.ParentInstrument);
      for (const se of gm.staffEntries || []) for (const gve of se.graphicalVoiceEntries || []) for (const n of gve.notes || []) {
        const sn = n.sourceNote; if (!sn || sn.isRest?.() || !sn.Pitch) continue;
        const p = n.PositionAndShape?.AbsolutePosition; if (!p) continue;
        const vid = String(gve.parentVoiceEntry?.ParentVoice?.VoiceId ?? '1');
        let li = sc.lines.findIndex(L => L.part === pi && L.voice === vid); if (li < 0) li = sc.lines.findIndex(L => L.part === pi);
        // a note head is about one staff space wide and tall, drawn from its x to the right
        fn({ x: bx + (p.x + 0.6) * u, y: by + p.y * u, li, q: m.start + (se.relInMeasureTimestamp?.RealValue ?? 0) * 4, half: sn.Pitch.getHalfTone?.() });
      }
    }
  };
  // The note head right under x, y: { ev } with the parsed note (the same pitch playback uses), or { ev: null } for a head
  // that has no note of its own (the tied-over half of a tie); null if no head is there.
  ctl.headAt = (mi, x, y) => {
    const u = U(); let best = null;
    eachHead(mi, h => {
      const dx = x - h.x, dy = y - h.y;
      if (Math.abs(dx) > 0.9 * u || Math.abs(dy) > 0.7 * u) return;
      const d = dx * dx + dy * dy; if (!best || d < best.d) best = { ...h, d };
    });
    if (!best) return null;
    // in a chord, the note nearest the clicked head
    const at = ctl.sc.events.filter(ev => Math.abs(ev.q - best.q) < 1e-3 && (best.li < 0 || ev.line === best.li));
    const want = best.half != null ? best.half + 12 : null;
    return { ev: at.sort((a, b) => want == null ? 0 : Math.abs(a.midi - want) - Math.abs(b.midi - want))[0] || null };
  };
  // no piano note into the microphone while a grading take or a sung-part recording is listening
  ctl.quiet = () => (typeof GR !== 'undefined' && (GR.on || GR.starting || performance.now() < (GR.quietUntil || 0))) || (SP_VREC.on && SP_VREC.ctl === ctl);
  ctl.playEv = async ev => {
    if (ctl.quiet()) return;
    const c = ac(); c.resume && c.resume();
    await spPianoReady([ev.midi]).catch(() => {});
    spPianoNote(musicOut(c), c.currentTime + 0.01, ev.midi, 1.2, 0.75);
  };
  // Select one note, like MuseScore: hear it (unless the score is playing: then playback jumps to it), ring it, and
  // Play starts every part from there (spRange).
  ctl.selectNote = (ev, scroll) => {
    ctl.selNote = ev;
    ctl.selectTo(ev.m, false, true);                  // selects its measure; drawSel rings the note
    if (!ctl.playing) ctl.playEv(ev);
    if (scroll) ctl.noteIntoView();
  };
  // ← → : the next / previous note in the selected note's part (in a chord, the one closest in pitch)
  ctl.stepNote = dir => {
    const n = ctl.selNote, E = ctl.sc?.events; if (!n || !E) return;
    const next = E.filter(e => e.line === n.line && (dir > 0 ? e.q > n.q + 1e-6 : e.q < n.q - 1e-6)); if (!next.length) return;
    const q = dir > 0 ? Math.min(...next.map(e => e.q)) : Math.max(...next.map(e => e.q));
    const nextEv = next.filter(e => Math.abs(e.q - q) < 1e-6).sort((a, b) => Math.abs(a.midi - n.midi) - Math.abs(b.midi - n.midi))[0];
    if (!nextEv) return;
    ctl.selNote = nextEv;
    ctl.drawNote();
    if (!ctl.playing) ctl.playEv(nextEv);
    ctl.noteIntoView();
  };
  // the selected note's head turns blue (redone with the selection, so it follows zoom and re-layout)
  ctl.drawNote = () => {
    root.querySelectorAll('.sp-osmd .sp-note-on').forEach(el => el.classList.remove('sp-note-on'));
    const n = ctl.selNote, ov = $q('.sp-ov'); if (!n || !ov) return;
    let best = null;
    eachHead(n.m, h => { if (h.li === n.line && Math.abs(h.q - n.q) < 1e-3) { const d = h.half == null ? 0 : Math.abs(h.half + 12 - n.midi); if (!best || d < best.d) best = { ...h, d }; } });
    if (!best) return;
    // the drawn head nearest that spot
    const o = ov.getBoundingClientRect(); let pick = null, pd = 1.5 * U();
    for (const el of root.querySelectorAll('.sp-osmd .vf-notehead')) {
      const b = el.getBoundingClientRect(), d = Math.hypot(b.left + b.width / 2 - o.left - best.x, b.top + b.height / 2 - o.top - best.y);
      if (d < pd) { pd = d; pick = el; }
    }
    if (pick) pick.classList.add('sp-note-on');
  };
  // keep the selected note on screen while stepping with the arrow keys
  ctl.noteIntoView = () => {
    const r = root.querySelector('.sp-osmd .sp-note-on'), box = $q('.sp-score'); if (!r || !box) return;
    const a = r.getBoundingClientRect(), b = box.getBoundingClientRect(), m = 40;
    if (a.left < b.left + m) box.scrollLeft -= b.left + m - a.left; else if (a.right > b.right - m) box.scrollLeft += a.right - (b.right - m);
    if (a.top < b.top + m) box.scrollTop -= b.top + m - a.top; else if (a.bottom > b.bottom - m) box.scrollTop += a.bottom - (b.bottom - m);
  };
  // Which parts a staff pick plays (null = all). Kept on ctl only, so it's never saved and never changes the mixer's Solo.
  ctl.setSelParts = P => {
    const sc = ctl.sc, had = !!ctl.selParts;
    ctl.selParts = P && sc ? P : null;
    ctl.selLines = ctl.selParts ? sc.lines.map((L, k) => k).filter(k => ctl.selParts.has(sc.lines[k].part)) : null;
    if (!ctl.selParts) ctl.partAnchor = null;
    if (had || ctl.selParts) { ctl.paint(); ctl.drawVoices(); }   // grey the parts you won't hear, update "All"
  };
  ctl.pickStaff = (mi, y, extend) => {
    const S = BOX[mi]?.staves || [];
    if (new Set(S.map(s => s.pi)).size < 2) { ctl.setSelParts(null); return; }   // one part: nothing to single out
    const mid = s => (s.top + s.bot) / 2, near = S.reduce((p, s) => Math.abs(y - mid(s)) < Math.abs(y - mid(p)) ? s : p);
    if (extend && !ctl.selParts) return;                  // extending a whole-score pick keeps every part
    // well above / below every staff (lyrics, the measure pill): the whole system, every part
    if (!extend && Math.abs(y - mid(near)) > (near.bot - near.top) / 2 + 1.5 * U()) { ctl.setSelParts(null); return; }
    if (!extend || ctl.partAnchor == null) ctl.partAnchor = near.pi;
    const lo = Math.min(ctl.partAnchor, near.pi), hi = Math.max(ctl.partAnchor, near.pi);
    const before = [...(ctl.selParts || [])].join();
    ctl.setSelParts(new Set(S.map(s => s.pi).filter(p => p >= lo && p <= hi)));
    if ([...ctl.selParts].join() !== before) {
      const names = [...new Set(ctl.selLines.map(k => ctl.sc.lines[k].name))].join(', ');
      toast(`Playing only ${names}. Click a note to hear every part again.`, 3000);
    }
  };
  const measureAt = e => {
    const r = $q('.sp-ov').getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    return BOX.findIndex(bx => bx && x >= bx.x && x <= bx.x + bx.w && y >= bx.y && y <= bx.y + bx.h);
  };
  let drag = null;
  $q('.sp-score').addEventListener('pointerdown', e => {
    if (e.button !== 0 || ctl.holdMode || !BOX.length) return;
    if (typeof GR !== 'undefined' && (GR.on || GR.starting || performance.now() < (GR.quietUntil || 0))) return;
    const i = measureAt(e); if (i < 0) return;
    drag = { from: e.shiftKey && ctl.anchor != null ? ctl.anchor : i, last: i, x: e.clientX, y: e.clientY };
  });
  $q('.sp-score').addEventListener('pointermove', e => {
    if (!drag || !(e.buttons & 1)) return;
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
    const i = measureAt(e); if (i < 0 || i === drag.last) return;
    drag.last = i; ctl.dragged = true; ctl.anchor = drag.from;
    ctl.selectTo(i, true);
  });
  const onWinUp = () => { drag = null; };
  window.addEventListener('pointerup', onWinUp);
  root.addEventListener('input', e => {
    const el = e.target, k = el.dataset.spk;
    if (k === 'avDelay') { setAvDelay(Number(el.value)); el.nextElementSibling.textContent = el.value + ' ms'; return; }
    if (el.dataset.spvol != null) {
      spSyncVol(+el.dataset.spvol, Number(el.value), el);
    }
  });
  // Every copy of a part's slider (the mixer can show in more than one place) and its % label stay in step.
  const spSyncVol = (i, v, from) => {
    (st.parts[i] ||= {}).vol = v;
    root.querySelectorAll(`input[data-spvol="${i}"]`).forEach(inp => { if (inp !== from) inp.value = v; });
    root.querySelectorAll(`[data-spvoln="${i}"]`).forEach(n => { n.textContent = Math.round(v * 100) + '%'; });
    onChange();
  };
  root.addEventListener('dblclick', e => { const el = e.target.closest?.('input[data-spvol]'); if (el) { el.value = 1; spSyncVol(+el.dataset.spvol, 1, el); } });
  root.addEventListener('change', e => {
    if (typeof GR !== 'undefined' && (GR.on || GR.starting)) grStop(false);
    const el = e.target, k = el.dataset.spk;
    if (k === 'from' || k === 'to') { const i = mIdx(el.value); if (k === 'from') st.loop.a = i; else st.loop.b = i; if (st.loop.a > st.loop.b) [st.loop.a, st.loop.b] = [st.loop.b, st.loop.a]; st.loop.on = true; ctl.pick = null; ctl.selNote = null; }
    else if (k === 'file') {
      if (el.value === '__add') { el.value = st.fileId; ctl.addScore(); return; }
      if (el.value === '__remove') { el.value = st.fileId; ctl.removeScore(); return; }
      ctl.switchTo(el.value); return;
    }
    else if (el.dataset.tabcls) {
      const c = S.classes.find(x => x.id === el.dataset.tabcls); if (!c) return;
      if (el.checked && !c.resources.some(r => r.scoreTab)) c.resources.push({ id: Math.random().toString(36).slice(2, 12), title: 'Scores', scoreTab: true, score: { fileId: st.fileId, name: st.name || S.files[st.fileId]?.name } });
      if (!el.checked) c.resources = c.resources.filter(r => !r.scoreTab);
      save(); if (typeof P !== 'undefined') P.stageKey = '';
      return;
    }
    else if (el.dataset.ctlbox) {
      const hid = new Set(S.settings.spHidden ?? SP_DEFAULT_HIDDEN); el.checked ? hid.delete(el.dataset.ctlbox) : hid.add(el.dataset.ctlbox);
      S.settings.spHidden = [...hid]; save(); spApplyAll(); return;
    }
    else if (k === 'solMinor') { S.settings.solMinor = el.value; save(); ctl.drawLabels(); return; }
    else if (k === 'rhythmSystem') { S.settings.rhythmSystem = el.value; save(); ctl.drawLabels(); if (typeof refreshRhythmCounts === 'function') refreshRhythmCounts(); return; }
    else if (k === 'view') { st.view = el.value; onChange(); ctl.applyView(); return; }
    else if (k === 'verse') { if (typeof GR !== 'undefined' && (GR.on || GR.starting)) grStop(false); ctl.setVerse(el.value); }
    else if (k === 'countIn') st.countIn = Number(el.value);
    else if (k === 'metronome') st.metronome = el.checked;
    else if (k === 'countEvery') st.countEvery = el.checked;
    else if (k === 'pitches') st.pitches = el.value;
    else if (k === 'speedOn') st.speed.on = el.checked;
    else if (k === 'speedStart') st.speed.start = Math.max(30, Math.min(100, Number(el.value) || 70));
    else if (k === 'speedStep') st.speed.step = Math.max(1, Math.min(25, Number(el.value) || 5));
    else if (k === 'gradeLine') { st.gradeLine = el.value === '' ? null : Number(el.value); onChange(); ctl.updateBar(); return; }
    else if (k === 'gradeVoice') { st.gradeVoice = el.value; onChange(); return; }
    else if (k === 'gradeGuide') { st.gradeGuide = el.checked; onChange(); return; }
    else if (k === 'recLine') {
      st.recLine = Number(el.value); onChange();
      const btn = $q('[data-sp="rec-menu"]'); if (btn && root.querySelector('.sp-recmenu')) ctl.openRecMenu(btn);
      return;
    }
    else if (k === 'recHeadphones') { st.recHeadphones = el.checked; onChange(); ctl.drawVoices(); return; }
    else if (k === 'recHear') {
      const i = +el.dataset.i;
      (st.recHear ||= {})[i] = el.checked;
      const li = st.recLine != null && ctl.sc?.lines[st.recLine] ? st.recLine : spGradeLine(ctl);
      st.recSelfGuide = !!st.recHear[li];
      st.recGuide = !!(ctl.sc?.lines || []).some((_, idx) => idx !== li && st.recHear[idx]);
      onChange(); return;
    }
    else if (k === 'recGuide') { st.recGuide = el.checked; onChange(); return; }
    else if (k === 'recMetro') { st.recMetro = el.checked; onChange(); return; }
    else if (k === 'recSelfGuide') { st.recSelfGuide = el.checked; onChange(); return; }
    else if (el.dataset.sppart != null) {
      const i = +el.dataset.sppart;
      (st.parts[i] ||= {}).on = el.checked;
      root.querySelectorAll(`input[data-sppart="${i}"]`).forEach(chk => { if (chk !== el) chk.checked = el.checked; });
      ctl.paint();
    }
    else if (k === 'colorParts') { st.colorParts = el.checked; ctl.paint(); }
    else return;
    onChange(); ctl.updateBar(); ctl.drawSel();
  });
  let rt = null;
  const runRelayout = () => {
    if (!root.isConnected) {
      if (SP_CACHE[ck] !== ctl) {
        clearTimeout(rt);
        ctl._ro?.disconnect();
        window.removeEventListener('resize', onSpWinResize);
        window.removeEventListener('rehearsal-resize', onSpNativeResize);
        window.removeEventListener('pointerup', onWinUp);
      }
      return;
    }
    ctl.relayout();
  };
  const scheduleRelayout = (delay = 200) => {
    clearTimeout(rt);
    if (!delay) { runRelayout(); return; }
    rt = setTimeout(runRelayout, delay);
  };
  const onSpWinResize = () => scheduleRelayout(200);
  const onSpNativeResize = () => scheduleRelayout(0);
  ctl._ro = new ResizeObserver(() => scheduleRelayout(200));
  ctl._ro.observe($q('.sp-score'));
  window.addEventListener('resize', onSpWinResize);
  window.addEventListener('rehearsal-resize', onSpNativeResize);
  // ----- empty state & drag-and-drop score loader
  const showEmptyState = (errMsg = '') => {
    root.classList.add('sp-empty');
    status('');
    const scEl = $q('.sp-score'); if (!scEl) return;
    // The top bar (with the score list) is hidden here, so offer the other saved scores in the box itself.
    const others = spLibrary().filter(x => x.id !== st.fileId);
    const pick = others.length ? `<select class="sp-empty-pick" data-spk="file" aria-label="Open a saved score"><option value="${esc(st.fileId || '')}">Open a saved score (${others.length})…</option>${others.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select>` : '';
    scEl.innerHTML = `<div class="sp-empty-drop" data-sp-drop="1">
      <h4>${errMsg ? 'Could not open this score' : 'Open a Music Score'}</h4>
      <p>${errMsg ? esc(errMsg) : (HAS_SERVER
        ? 'Drop a MusicXML (.mxl, .musicxml, .xml) or MuseScore (.mscz) file here, or choose one from your computer.'
        : 'Drop a MusicXML (.mxl, .musicxml, .xml) file here, or choose one from your computer. Using MuseScore? Export via File → Export → MusicXML (.mxl).')}</p>
      ${pick}
      <div class="sp-empty-acts">
        <button type="button" data-sp="addscore">${IC('ico:plus')} Choose score file…</button>
        <button type="button" class="sp-sample-btn" data-sp="sample">${IC('ico:music')} Try sample score (Ode to Joy)</button>
      </div>
    </div>`;
    const dz = scEl.querySelector('.sp-empty-drop');
    if (dz) {
      dz.ondragover = ev => { ev.preventDefault(); dz.classList.add('drag'); };
      dz.ondragleave = () => dz.classList.remove('drag');
      dz.ondrop = async ev => {
        ev.preventDefault(); dz.classList.remove('drag');
        const fs = [...(ev.dataTransfer?.files || [])]; if (!fs.length) return;
        let last = null, rejectedMscz = false;
        for (const f of fs) {
          if (!HAS_SERVER && /\.(mscz|mscx)$/i.test(f.name)) { rejectedMscz = true; continue; }
          if (!spIsScoreName(f.name)) continue;
          last = await storeFile(f);
        }
        if (rejectedMscz) toast('MuseScore (.mscz) files need the desktop app — export MusicXML (.mxl) from MuseScore to use in a browser.');
        save(); if (last) ctl.switchTo(last);
      };
    }
  };
  // ----- load
  (async () => {
    if (!st.fileId || !S.files[st.fileId]) {
      showEmptyState();
      return;
    }
    root.classList.remove('sp-empty');
    try {
      status('Opening the score…');
      const xml = await spGetXml(st, status);
      ctl.sc = spParse(xml);
      ctl.setSelParts(null); ctl.selNote = null;       // a staff pick or note belongs to the score it was made on
      if (!ctl.sc.measures.length) throw new Error('no measures found');
      if (typeof spSetUpVerses === 'function') spSetUpVerses(ctl, xml);
      await spLoadVocalRecs(ctl);
      status('Drawing the music…');
      await loadOnce('vendor/osmd.min.js');
      const O = window.opensheetmusicdisplay;
      ctl.osmd = new O.OpenSheetMusicDisplay($q('.sp-osmd'), { autoResize: false, backend: 'svg', drawTitle: false, drawSubtitle: false, drawComposer: false, drawLyricist: false, drawCredits: false, drawingParameters: 'compacttight', followCursor: false, renderSingleHorizontalStaffline: st.layout === 'h' });
      ctl.applyNums(); ctl.applySpacing();
      { const R = ctl.osmd.EngravingRules; if (R) { R.PageTopMargin = 1; R.TitleTopDistance = 1; R.TupletNumberLimitConsecutiveRepetitions = false; } }
      await ctl.osmd.load(xml);
      ctl.osmd.zoom = st.zoom;
      if (st.voicesOpen === undefined) st.voicesOpen = (ctl.sc.lines.length > 1 && (root.clientWidth || window.innerWidth) >= 820);
      ctl.drawChoir(); ctl.drawVoices();
      if (st.settingsOpen) { const sp = $q('.sp-settings'); sp.hidden = false; sp.innerHTML = settingsHTML(); }
      ctl.updateBar();
      ctl.applyCtl();   // controls shown unless you hide them
      if ((st.view || 'all') !== 'all') ctl.applyView(); else { ctl.lastW = 0; ctl.relayout(); }
      status('Loading the piano…');
      await spPianoReady(ctl.sc.events.map(e => e.midi));
      ctl.updateBar();
    } catch (err) {
      showEmptyState(err.message || String(err));
    }
  })();
  ctl.fillFiles(); S.settings.lastScore = st.fileId; ctl.applyCtl();
  ctl.startAt = Math.min(st.loop.a, st.loop.b) || 0;
  ctl.updateBar();
  return ctl;
}
// With a note selected (MuseScore-style): ← → step through its part, Esc clears the note / staff pick.
document.addEventListener('keydown', e => {
  const c = SP_ACTIVE;
  // like Space: only while the score is the thing last used (clicking the agenda, a PDF… hands the arrows back)
  if (e.defaultPrevented || (window.__spaceTarget && window.__spaceTarget !== 'sp')) return;
  if (!c?.sc || c.keysOff || !(c.selNote || c.selParts) || !c.root.isConnected || !c.root.getClientRects().length || e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input,textarea,select,[contenteditable="true"]')) return;
  if (document.querySelector('#bug-modal, #wn-modal, #av-cal, #sr-ws-modal, #gr-card, .modal:not([hidden])')) return;
  if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && c.selNote) c.stepNote(e.key === 'ArrowRight' ? 1 : -1);
  else if (e.key === 'Escape') { c.selNote = null; c.setSelParts(null); c.drawSel(); }
  else return;
  e.preventDefault(); e.stopImmediatePropagation();      // the app's own arrow / Esc keys don't also act
}, true);
// clicking anywhere outside the score gives ← → / Esc back to the rest of the app (agenda, PDFs, menus)
document.addEventListener('pointerdown', e => { const c = SP_ACTIVE; if (c && !c.root.contains(e.target)) c.keysOff = true; }, true);
// Space bar plays / stops the score you used last (unless you're typing).
document.addEventListener('keydown', e => {
  if (e.code !== 'Space' || e.repeat || (window.__spaceTarget && window.__spaceTarget !== 'sp') || !SP_ACTIVE || !SP_ACTIVE.root.isConnected || e.target.closest?.('input,textarea,select,[contenteditable="true"]')) return;
  if (document.querySelector('#bug-modal, #wn-modal, #av-cal, #sr-ws-modal, #gr-card, .modal:not([hidden])')) return;
  e.preventDefault(); if (document.activeElement?.tagName === 'BUTTON') document.activeElement.blur();
  if (SP_ACTIVE.playing) spStop(); else if (SP_ACTIVE.sc) spPlay(SP_ACTIVE);
});
// ---------- warm-up in the background, so the Scores tab opens fast
// A few seconds after the app opens (and when the class changes) quietly load the notation library and
// piano, read the scores this class uses, and draw this class's score tab off-screen so it's ready.
let SP_WARM_KEY = '';
async function spPrewarm() {
  try {
    if (typeof context !== 'function' || typeof S === 'undefined') return;
    const ctx = context(now()), cls = ctx.mode === 'class' ? ctx.cls : null;
    const key = (cls?.id || '') + '|' + (S.settings.lastScore || '');
    if (key === SP_WARM_KEY) return; SP_WARM_KEY = key;
    const tabs = cls ? cls.resources.filter(r => r.score) : [];
    const ids = [...new Set([...tabs.map(r => r.score.fileId), S.settings.lastScore].filter(id => id && S.files[id]))];
    if (!ids.length) return;
    await loadOnce('vendor/osmd.min.js');
    for (const id of ids.slice(0, 4)) {
      const st = tabs.find(r => r.score.fileId === id)?.score || { fileId: id, name: S.files[id]?.name };
      if (/\.(mscz|mscx)$/i.test(S.files[id].name) && !(st.xmlId && S.files[st.xmlId])) continue;   // don't start a MuseScore conversion unasked
      const xml = await spGetXml(st, () => { });
      await spPianoReady(spParse(xml).events.map(e => e.midi));
    }
    // draw the first score tab of this class off-screen, at the size the stage will show it
    const r = tabs[0], k = r && 'r' + r.id + 's';
    if (r && !SP_CACHE[k]) {
      const sc = document.querySelector('#stage-content'), w = sc?.clientWidth || 1000, h = sc?.clientHeight || 700;
      const host = document.createElement('div');
      host.className = 'score-host'; host.setAttribute('aria-hidden', 'true');
      Object.assign(host.style, { position: 'fixed', left: '-20000px', top: '0', width: w + 'px', height: h + 'px', visibility: 'hidden' });
      document.body.appendChild(host);
      mountScore(host, r.score, () => save(), k);
      setTimeout(() => { if (host.isConnected && !host.contains(SP_CACHE[k]?.root)) host.remove(); }, 60000);
    }
  } catch { }
}
setTimeout(spPrewarm, 2500);
setInterval(spPrewarm, 30000);
window.mountScore = mountScore;
window.spIsScoreName = spIsScoreName;
window.spLibrary = spLibrary;
if (typeof mountSightHosts === 'function') mountSightHosts();
