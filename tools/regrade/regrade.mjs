// Re-grades one Online Homework sung recording through the app's real grader (web/music.js +
// web/grade.js), so a developer can see per note what the grader heard. Read-only, local only.
// Homework uploads keep only the audio, so the grader's frames are rebuilt from it here.
// Usage: node tools/regrade/regrade.mjs <audio> <exercise.json> [stored-results.json] [--cadence 10|30] [--t0 <sec>] [--written-key]
//   --written-key (or "writtenKey": true in the exercise) grades as if a starting tone was played; "rests" in
//   the exercise ([{t, len}] in beats) turns on the singing-over-a-rest check.
//        node tools/regrade/regrade.mjs --selftest [exercise.json]
// Never commit student recordings or results; keep them outside the repo.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

// Load Playwright from the repo's existing ui-tests installation (CJS via createRequire).
const require = createRequire(import.meta.url);
const { webkit } = require('../ui-tests/node_modules/playwright');

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');

function parseArgs(argv) {
  const pos = [];
  let cadence = 30, t0 = null, selftest = false, writtenKey = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--selftest') selftest = true;
    else if (a === '--cadence') cadence = Number(argv[++i]);
    else if (a === '--t0') t0 = Number(argv[++i]);
    else if (a === '--written-key') writtenKey = true;
    else pos.push(a);
  }
  if (!Number.isFinite(cadence) || cadence <= 0) throw new Error('--cadence must be a positive number');
  if (t0 !== null && !Number.isFinite(t0)) throw new Error('--t0 must be a number in seconds');
  return { pos, cadence, t0, selftest, writtenKey };
}

// Synthesize a mono 16-bit PCM WAV in memory so --selftest exercises the full decode -> filter -> grade path.
function synthWav(ex, { attackOverrides = {}, midiOverrides = {} } = {}) {
  const sr = 48000;
  const span = Math.max(...ex.exp.map((n) => n.t + n.len)) * ex.q;
  const T0 = 0.3 + ex.countBeats * ex.beatSec;
  const totalSamples = Math.ceil((T0 + span + 0.8) * sr);
  const pcm = new Float32Array(totalSamples);

  for (let idx = 0; idx < ex.exp.length; idx++) {
    const n = ex.exp[idx];
    const midi = midiOverrides[idx] ?? n.midi;
    const attack = attackOverrides[idx] ?? 0.06;
    const dur = n.len * ex.q * 0.9; // notes ring for 90% of written length
    const rel = Math.min(0.015, dur * 0.1); // brief release prevents click transients
    const start = Math.round((T0 + n.t * ex.q) * sr);
    const lenS = Math.round(dur * sr);
    const f0 = 440 * Math.pow(2, (midi - 69) / 12);

    let phase = 0;
    for (let j = 0; j < lenS && start + j < totalSamples; j++) {
      const t = j / sr;
      const env = Math.min(1, attack > 0 ? t / attack : 1) * Math.min(1, rel > 0 ? (dur - t) / rel : 1);
      // 5.5 Hz vibrato of +/-20 cents, phase-integrated to avoid FM artifacts.
      const instF = f0 * Math.pow(2, (20 * Math.sin(2 * Math.PI * 5.5 * t)) / 1200);
      phase += (2 * Math.PI * instF) / sr;
      const wave = (Math.sin(phase) + 0.5 * Math.sin(2 * phase) + 0.25 * Math.sin(3 * phase)) / 1.75;
      pcm[start + j] += 0.3 * env * wave;
    }
  }

  const dataBytes = totalSamples * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + dataBytes, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22); buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 2, 28);
  buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < totalSamples; i++) {
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, pcm[i])) * 0x7fff), 44 + i * 2);
  }
  return buf;
}

// Launch one headless WebKit page with the real browser grading scripts so multiple runs share it.
async function openGrader() {
  const browser = await webkit.launch();
  const page = await browser.newPage();
  await page.goto('about:blank');
  await page.evaluate(() => { window.S = { settings: {} }; });
  await page.addScriptTag({ path: path.join(root, 'web/music.js') });
  // GRADE_JS=/path/to/copy.js tries a changed grader without touching web/grade.js
  await page.addScriptTag({ path: process.env.GRADE_JS || path.join(root, 'web/grade.js') });

  async function run(audioBytes, ex, cadence, t0Override) {
    const b64 = audioBytes.toString('base64');
    return page.evaluate(async ({ b64, ex, cadence, t0Override }) => {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const ab = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(bytes.buffer);
      const x = ab.getChannelData(0), sr = ab.sampleRate, duration = ab.duration;

      // Match the live mic's dual 1400 Hz Q=0.7 biquad low-pass filter chain.
      const lp = (a, sr, f0, Q) => {
        const w = 2 * Math.PI * f0 / sr, al = Math.sin(w) / (2 * Q), cw = Math.cos(w), a0 = 1 + al;
        const b0 = (1 - cw) / 2 / a0, b1 = (1 - cw) / a0, b2 = b0, a1 = -2 * cw / a0, a2 = (1 - al) / a0;
        const y = new Float32Array(a.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
        for (let i = 0; i < a.length; i++) {
          const o = b0 * a[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
          x2 = x1; x1 = a[i]; y2 = y1; y1 = o; y[i] = o;
        }
        return y;
      };
      const y = lp(lp(x, sr, 1400, 0.7), sr, 1400, 0.7);

      // Simulate the live timer loop: 2048-sample AnalyserNode window, 20 ms RMS, 25 ms pitch gate.
      const GR_PITCH_GAP = 0.025;
      let pitchAt = null;
      const pitchDue = (now) => {
        if (pitchAt != null && now >= pitchAt && now - pitchAt < GR_PITCH_GAP) return false;
        pitchAt = now;
        return true;
      };

      const W = Math.min(2048, Math.round(sr * 0.02));
      const frames = [];
      for (let k = 0; ; k++) {
        const now = (k * cadence) / 1000;
        const endIdx = Math.round(now * sr);
        if (endIdx > y.length) break;
        if (endIdx < 2048) continue;
        const buf = y.slice(endIdx - 2048, endIdx); // copy so pitch detection cannot mutate y
        let s = 0;
        for (let i = buf.length - W; i < buf.length; i++) s += buf[i] * buf[i];
        const rms = Math.sqrt(s / W);
        const f = pitchDue(now) ? muDetectPitch(buf, sr, GR_MIN_RMS, GR_PITCH_OPTS).f : -1;
        frames.push({ t: now, rms, f });
      }

      const span = Math.max(...ex.exp.map((n) => n.t + n.len)) * ex.q;
      const t0A = 0.3 + ex.countBeats * ex.beatSec;
      const t0B = duration - (span + 0.8);
      const T0 = t0Override != null ? t0Override : t0A;
      const end = T0 + span + 0.8;

      const res = grAnalyze(frames, ex.exp, ex.q, T0, end, true, null, null, ex.strictness, { writtenKey: !!ex.writtenKey, rests: ex.rests || [] });
      const notes = res.notes.map((n, i) => ({
        ...n,
        expT: T0 + ex.exp[i].t * ex.q,
        writtenName: grName(n.written),
        heardName: n.match?.midi != null ? grName(n.match.midi) : '—',
      }));
      const firstWindow = frames.filter((fr) => fr.t >= T0 - 0.5 && fr.t <= T0 + 1.0);
      return { sr, duration, t0A, t0B, T0, res, notes, firstWindow };
    }, { b64, ex, cadence, t0Override });
  }

  return { run, close: () => browser.close() };
}

const fmtMs = (v) => (typeof v === 'number' ? `${v >= 0 ? '+' : ''}${Math.round(v)}ms` : '—');
const fmtCents = (v) => (typeof v === 'number' ? `${v >= 0 ? '+' : ''}${Math.round(v)}c` : '—');
const fmt4 = (v) => (typeof v === 'number' ? v.toFixed(4) : '—');
const fmtPct = (v) => (typeof v === 'number' ? `${Math.round(v)}%` : '—');

function loadStored(filePath) {
  if (!filePath) return null;
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const parsed = typeof raw.results_json === 'string' ? JSON.parse(raw.results_json) : (raw.results_json || {});
  return { rhythmPct: raw.rhythm_pct, pitchPct: raw.pitch_pct, ...parsed };
}

function printReport(out, cadence, t0Override, stored) {
  const { sr, duration, t0A, t0B, T0, res, notes, firstWindow } = out;
  const d = res.diag || {};
  const usedTag = t0Override != null ? '--t0' : 'A';

  console.log(`audio ${duration.toFixed(3)}s | sr ${sr} Hz | cadence ${cadence} ms | T0 est A=${t0A.toFixed(3)}s B=${t0B.toFixed(3)}s used=${T0.toFixed(3)}s (${usedTag})`);
  const totals = `rhythm ${fmtPct(res.rhythmPct)}  pitch ${fmtPct(res.pitchPct)}  offset ${fmtMs(res.offsetMs)}  heard ${d.heard ?? '—'}  extra ${res.extra ?? 0}${res.keyOff ? `  key off ${res.keyOff}` : ''}${res.overRests ? `  over rests ${res.overRests}` : ''}  thr/peak/floor ${fmt4(Number(d.thr))}/${fmt4(Number(d.peak))}/${fmt4(Number(d.floor))}`;
  if (stored) {
    console.log(`regrade: ${totals}`);
    console.log(`stored:  rhythm ${fmtPct(stored.rhythmPct)}  pitch ${fmtPct(stored.pitchPct)}  offset ${fmtMs(stored.offsetMs)}  extra ${stored.extra ?? '—'}`);
  } else {
    console.log(totals);
  }
  console.log('');

  notes.forEach((n, i) => {
    const heardT = n.match ? `${n.match.t.toFixed(2)}s` : '—';
    let line = `bar ${String(n.bar).padStart(2)} note ${String(n.idx).padStart(2)}  written ${n.writtenName.padEnd(4)} @${n.expT.toFixed(2)}s  ${String(n.status).padEnd(6)}  heard ${heardT.padStart(6)} ${n.heardName.padEnd(4)} ${fmtMs(n.errMs).padStart(7)} ${String(n.pitch ?? '—').padEnd(5)} ${fmtCents(n.cents).padStart(5)}`;
    if (stored?.notes?.[i]) {
      const s = stored.notes[i];
      line += `  | stored: ${String(s.status ?? '—').padEnd(6)} ${String(s.sungAs ?? '—').padEnd(4)} ${fmtMs(s.errMs).padStart(7)} ${String(s.pitch ?? '—').padEnd(5)} ${fmtCents(s.cents).padStart(5)}`;
    }
    console.log(line);
  });

  console.log('\nFirst-note check (T0 - 0.5s to T0 + 1.0s):');
  const maxRms = Math.max(d.peak || 0, ...firstWindow.map((fr) => fr.rms), 1e-6);
  for (const fr of firstWindow) {
    const relMs = Math.round((fr.t - T0) * 1000);
    const msStr = `${relMs >= 0 ? '+' : ''}${relMs}ms`.padStart(7);
    const fStr = fr.f > 0 ? `${fr.f.toFixed(1).padStart(6)} Hz` : '     –   ';
    const bar = '#'.repeat(Math.round((fr.rms / maxRms) * 24));
    console.log(`${msStr}  rms ${fr.rms.toFixed(4)}  f ${fStr}  ${bar}`);
  }
  const n1 = notes[0];
  const n1Onset = n1?.match ? `${n1.match.t.toFixed(3)}s (T0 ${fmtMs((n1.match.t - T0) * 1000)}, err ${fmtMs(n1.errMs)}, status ${n1.status})` : `missed (status ${n1?.status ?? '—'})`;
  console.log(`thr=${fmt4(d.thr)}  note 1 onset=${n1Onset}`);
}

async function runSelftest(grader, ex, cadence, t0Override) {
  const cases = [
    { name: '1. clean (expect ~100/100)', opts: {} },
    { name: '2. note 1 slow 250 ms fade-in', opts: { attackOverrides: { 0: 0.25 } } },
    { name: '3. note 10 sung 2 semitones low', opts: { midiOverrides: { 9: ex.exp[9].midi - 2 } } },
  ];
  for (const c of cases) {
    const out = await grader.run(synthWav(ex, c.opts), ex, cadence, t0Override);
    const { res, notes, T0 } = out;
    console.log(`${c.name}: rhythm ${fmtPct(res.rhythmPct)}  pitch ${fmtPct(res.pitchPct)}  offset ${fmtMs(res.offsetMs)}  heard ${res.diag?.heard ?? '—'}  extra ${res.extra ?? 0}`);
    if (c.opts.attackOverrides) {
      const n1 = notes[0];
      const late = n1.status === 'timing' || n1.status === 'missed';
      console.log(`   note 1: status=${n1.status}  flagged_late=${late}  onset=${n1.match ? fmtMs((n1.match.t - T0) * 1000) : 'missed'}  errMs=${fmtMs(n1.errMs)}`);
    }
    if (c.opts.midiOverrides) {
      const n10 = notes[9];
      console.log(`   note 10: written=${n10.writtenName}  heard=${n10.heardName}  status=${n10.status}  pitch=${n10.pitch ?? '—'}  cents=${fmtCents(n10.cents)}  wrong_pitch=${n10.status === 'pitch'}`);
    }
  }
}

async function main() {
  const { pos, cadence, t0, selftest, writtenKey } = parseArgs(process.argv.slice(2));
  if (!selftest && pos.length < 2) {
    console.error('Usage: node tools/regrade/regrade.mjs <audio> <exercise.json> [stored-results.json] [--cadence 10|30] [--t0 <sec>] [--written-key]');
    console.error('       node tools/regrade/regrade.mjs --selftest [exercise.json] [--cadence 10|30] [--t0 <sec>]');
    process.exit(1);
  }
  const grader = await openGrader();
  try {
    if (selftest) {
      const exPath = pos[0] || path.join(here, 'example-exercise.json');
      await runSelftest(grader, JSON.parse(fs.readFileSync(exPath, 'utf8')), cadence, t0);
    } else {
      const [audioPath, exPath, storedPath] = pos;
      const ex = JSON.parse(fs.readFileSync(exPath, 'utf8'));
      if (writtenKey) ex.writtenKey = true;
      const out = await grader.run(fs.readFileSync(audioPath), ex, cadence, t0);
      printReport(out, cadence, t0, loadStored(storedPath));
    }
  } finally {
    await grader.close();
  }
}

main().catch((err) => { console.error(err.message || err); process.exit(1); });
