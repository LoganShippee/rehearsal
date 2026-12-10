// The app's own sound for the reels (piano, warm-ups, score playback), recorded in the headless browser
// and lined up with the video that reels-record.mjs makes.
//
// How: before the page loads, TAP sends everything the page plays through Web Audio to the browser's own
// recorder (MediaRecorder) as well as the speakers. (An earlier version copied blocks of sound in the page
// itself, and dropped about a quarter of them while screenshots were being taken: the sound stuttered.)
//
// Timing uses the page's audio clock, not the wall clock: headless WebKit's audio falls behind real time
// while screenshots are taken (about 3.5 s of sound in 4 s), and score playheads and metronome flashes
// follow the audio clock too. So the recorder notes the audio clock at every screenshot and click, and
// times moving shots by it. The video is cut and held, so mix() lays the sound out by those moments:
// each new picture brings the sound from when it was taken, continuous where the video is, with short
// fades where it jumps. Shots that play faster than real time are left silent.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

// Runs in the page before its own scripts (addInitScript).
export const TAP = `(() => {
  const caps = []; window.__reelAudio = caps;
  const taps = new WeakMap();
  const D = AudioNode.prototype.connect, X = AudioNode.prototype.disconnect;
  // One clock for the whole page: the newest running context's time, carried on from the one before
  // (the app can close its context and open a new one, whose time starts again at 0). While no context
  // is running, it moves with the wall clock.
  let cur = null, last = { c: 0, w: performance.now() };
  function now() {
    if (cur && cur.ctx.state === 'running') { const c = cur.base + cur.ctx.currentTime * 1000; last = { c, w: performance.now() }; return c; }
    return last.c + (performance.now() - last.w);
  }
  setInterval(now, 100);
  function tap(ctx) {
    let g = taps.get(ctx); if (g) return g;
    g = ctx.createGain(); D.call(g, ctx.destination);
    const dest = ctx.createMediaStreamDestination(); D.call(g, dest);
    // The recorder leaves out stretches where nothing plays, which would pull later sound early. A tiny
    // steady signal (far too quiet to hear, recorder only) keeps it recording all the time.
    const keep = ctx.createConstantSource(); keep.offset.value = 1e-4; D.call(keep, dest); keep.start();
    const rec = new MediaRecorder(dest.stream, { mimeType: 'audio/mp4' });
    const cap = { ctx, rec, parts: [], base: now() - ctx.currentTime * 1000, c0: ctx.currentTime, wall0: performance.now() };   // the page's own timer (see collect)
    rec.ondataavailable = e => { if (e.data.size) cap.parts.push(e.data); };
    rec.start(1000);
    caps.push(cap); cur = cap; taps.set(ctx, g); return g;
  }
  // The page's sound clock (ms), or null before it has made any sound.
  window.__reelClock = () => caps.length ? now() : null;
  AudioNode.prototype.connect = function (dest, ...rest) {
    if (dest instanceof AudioDestinationNode) { D.call(this, tap(dest.context), ...rest); return dest; }
    return D.call(this, dest, ...rest);
  };
  AudioNode.prototype.disconnect = function (dest, ...rest) {
    if (dest instanceof AudioDestinationNode) { try { return X.call(this, tap(dest.context), ...rest); } catch { return; } }
    return X.call(this, dest, ...rest);
  };
})();`;

// The page's sound clock in ms (see TAP), or null before it has made a sound.
export const clock = page => page.evaluate(() => window.__reelClock ? window.__reelClock() : null);

// Stop the recorders and bring back what each one heard: [{ c0 (start, on the page's sound clock, ms), b64 }].
export const collect = page => page.evaluate(async () => {
  const caps = window.__reelAudio || [];
  if (!caps.length) return null;
  const out = [];
  for (const c of caps) {
    // (A closed context's recorder may have stopped already.)
    if (c.rec.state !== 'inactive') await Promise.race([new Promise(r => { c.rec.onstop = r; c.rec.stop(); }), new Promise(r => setTimeout(r, 3000))]);
    if (!c.parts.length) continue;
    const buf = new Uint8Array(await new Blob(c.parts).arrayBuffer());
    let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    out.push({ c0: c.base + c.c0 * 1000, wall0: c.wall0, b64: btoa(bin) });
  }
  // performance.now() runs at real speed even when a reel fakes the date (which fakes Date.now()), so
  // wall0 becomes real time by lining it up with the real clock now.
  return out.length ? out.map(o => ({ ...o, pageNow: performance.now() })) : null;
}).then(out => out && out.map(o => ({ ...o, wall0: o.wall0 + (Date.now() - o.pageNow), span: (o.pageNow - o.wall0) / 1000 })));

// Decode the recordings (macOS's afconvert) into one mono track: { p0 (ms of sample 0), sr, pcm }.
// at: which start time to line them up by: 'c0' (the page's sound clock) or 'wall0' (Date.now()).
export function decode(recs, SR = 44100, at = 'c0') {
  if (!recs || !recs.length) return null;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reel-audio-'));
  const pcms = recs.map((r, k) => {
    const m4a = path.join(dir, k + '.m4a'), wav = path.join(dir, k + '.wav');
    fs.writeFileSync(m4a, Buffer.from(r.b64, 'base64'));
    execFileSync('afconvert', ['-f', 'WAVE', '-d', `LEI16@${SR}`, '-c', '1', m4a, wav]);
    const b = fs.readFileSync(wav);
    let p = 12; while (b.toString('ascii', p, p + 4) !== 'data') p += 8 + b.readUInt32LE(p + 4);
    const n = b.readUInt32LE(p + 4) / 2, pcm = new Float32Array(n);
    for (let i = 0; i < n; i++) pcm[i] = b.readInt16LE(p + 8 + i * 2) / 32768;
    return pcm;
  });
  if (process.env.REEL_AUDIO_DEBUG) console.log('  recordings:', recs.map((r, k) => `start ${r.c0.toFixed(0)} ms, ${(pcms[k].length / SR).toFixed(2)} s of sound over ${r.span ? r.span.toFixed(2) : '?'} s`).join('; '));
  fs.rmSync(dir, { recursive: true, force: true });
  const p0 = Math.min(...recs.map(r => r[at]));
  const len = Math.max(...recs.map((r, k) => Math.round((r[at] - p0) / 1000 * SR) + pcms[k].length));
  const pcm = new Float32Array(len);
  recs.forEach((r, k) => { const o = Math.round((r[at] - p0) / 1000 * SR); pcms[k].forEach((v, i) => { pcm[o + i] += v; }); });
  return { p0, sr: SR, pcm };
}

// Lay the recorded sound along the video. segs: the reel's segments; at: { img → { page, perf } };
// tracks: { page → decoded track }. Returns Float32 samples for the whole video, or null.
export function mix(segs, at, tracks) {
  const list = Object.values(tracks).filter(Boolean);
  if (!list.length) return null;
  const SR = list[0].sr, RING = 0.8, FADE = 0.015;
  // Anchors: where a new picture starts, the sound from when it was taken.
  const A = []; let t = 0, prev = null;
  for (const s of segs) {
    if (s.card) { A.push({ t, mute: true }); prev = null; }
    else if (s.img !== prev) {
      const a = at[s.img], mute = !a || !tracks[a.page] || (s.speed || 1) > 1.01, last = A[A.length - 1];
      // A picture whose sound carries straight on from the last one (within 80 ms) keeps that sound
      // going rather than starting it again: a jump that small isn't worth a cut.
      const carries = !mute && last && !last.mute && last.page === a.page && Math.abs(last.perf + (t - last.t) * 1000 - a.perf) < 80;
      if (!carries) A.push({ t, ...a, mute });
      prev = s.img;
    }
    t += s.dur;
  }
  A.push({ t, mute: true });
  const out = new Float32Array(Math.ceil(t * SR));
  if (process.env.REEL_AUDIO_DEBUG) {
    const live = A.filter(a => !a.mute);
    let cuts = 0, worst = 0;
    for (let i = 1; i < A.length; i++) { const a = A[i - 1], b = A[i]; if (a.mute || b.mute || a.page !== b.page) continue;
      const d = Math.abs(a.perf + (b.t - a.t) * 1000 - b.perf); worst = Math.max(worst, d); if (d >= 80) cuts++; }
    if (process.env.REEL_AUDIO_DEBUG === '2') console.log(A.map(a => `${a.t.toFixed(2)}:${a.mute ? '-' : a.page + '@' + a.perf.toFixed(0)}`).join(' '));
    console.log(`  audio: ${live.length} sounding anchors, ${cuts} cuts between neighbours, worst jump ${worst.toFixed(0)} ms`);
  }
  const joins = (a, b) => !a.mute && !b.mute && a.page === b.page && Math.abs(a.perf + (b.t - a.t) * 1000 - b.perf) < 80;
  for (let i = 0; i < A.length - 1; i++) {
    const a = A[i], nx = A[i + 1]; if (a.mute) continue;
    const trk = tracks[a.page], d = nx.t - a.t;
    const fadeIn = !(i > 0 && joins(A[i - 1], a)), cut = !joins(a, nx);
    const len = d + (nx.mute ? RING : 0);   // let the sound ring on into silence or a card
    const o0 = Math.round(a.t * SR), s0 = Math.round((a.perf - trk.p0) / 1000 * SR), n = Math.round(len * SR);
    for (let k = 0; k < n; k++) {
      const si = s0 + k, oi = o0 + k;
      if (oi >= out.length) break;
      if (si < 0 || si >= trk.pcm.length) continue;
      const tk = k / SR; let g = 1;
      if (fadeIn && tk < FADE) g = tk / FADE;
      if (nx.mute) { if (tk > d) g *= Math.max(0, 1 - (tk - d) / RING); }
      else if (cut && tk > d - FADE) g *= Math.max(0, (d - tk) / FADE);
      out[oi] += trk.pcm[si] * g;
    }
  }
  // Loud enough to hear on a phone, without clipping.
  let peak = 0; for (const v of out) peak = Math.max(peak, Math.abs(v));
  if (peak < 1e-4) return null;
  const gain = Math.min(0.89 / peak, 8);
  for (let i = 0; i < out.length; i++) out[i] *= gain;
  return { sr: SR, pcm: out };
}

// Save as AAC (.m4a) for the compositor, using macOS's own afconvert.
export function writeM4A(dir, { sr, pcm }) {
  const wav = path.join(dir, 'audio.wav'), m4a = path.join(dir, 'audio.m4a');
  // Stereo (the same sound on both sides): some players stay silent on a mono track.
  const bytes = pcm.length * 4, b = Buffer.alloc(44 + bytes);
  b.write('RIFF', 0); b.writeUInt32LE(36 + bytes, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(sr, 24);
  b.writeUInt32LE(sr * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(bytes, 40);
  for (let i = 0; i < pcm.length; i++) {
    const v = Math.round(Math.max(-1, Math.min(1, pcm[i])) * 32767);
    b.writeInt16LE(v, 44 + i * 4); b.writeInt16LE(v, 46 + i * 4);
  }
  fs.writeFileSync(wav, b);
  execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac', '-b', '160000', wav, m4a]);
  return 'audio.m4a';
}
