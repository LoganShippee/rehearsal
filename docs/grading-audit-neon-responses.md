# Audio-grading audit — Neon (Gemini 4 Neon, web) responses + adjudicated findings

Purpose: paste this whole file into a building/implementation agent as context. Read `CLAUDE.md`
Standing Rules first. Nothing here is approved for implementation until the user says go.

How this was produced: free-model investigators probed `web/grade.js` / `web/music.js` with
synthetic frame streams through the real code under JavaScriptCore; independent free-model
verifiers reran them; then the findings + code excerpts were fed chunk-by-chunk to Gemini 4 Neon
on the web (work account) for an independent vetting pass. Neon had no repo access — excerpts only.

## Verification status (adjudicated, from free-model verifiers)

- **Inv1 pitch detector — CONFIRMED ( + broader scope).** Notes at/below 70 Hz return f=-1:
  `minHz=70` caps lag at floor(sr/70) (web/grade.js:8, web/music.js:33), boundary peaks rejected
  (music.js:41); even 70.0 Hz fails, 71 Hz passes. Affects Low-bass voice, Ab treble (4/5 pitches),
  F-major bass written C2, alto clef (not exempt despite UI text), and score grading (shared opts).
  Downstream: pitch credit lost, rhythm kept; legato low note can be absorbed and marked missed.
  Fix agreed in principle: minHz 40 (35 for alto extreme) or per-session derived from lowest
  expected note; watch +48% detector cost, 50/60 Hz mains hum, ~46c error at 43.7 Hz.
- **Inv2 onsets/rhythm (verify-inv2R rerun, 60 phase alignments/scenario):**
  1. Fast semitone eighths: PARTIAL — real, phase-dependent, not systematic. Collapse starts
     ~172 BPM; 13–52% of alignments broken at 180–210 BPM; author's 185/190 numbers reproduced
     exactly; det-2 collapse occurs at 200 BPM (not 180). Keep High impact, reword severity.
  2. 16ths @200 BPM: numbers VERIFIED, mechanism PARTIAL — main loss is offset search locking
     one subdivision early (tie-break), refractory distortion alone fits tolerance. Same scores.
  3. Repeated same-pitch (rhythm/clap mode): (a) rise gate VERIFIED — boundary exactly at
     70% of top (64% merges, 70% splits), pitch mode masks. (b) cadence VERIFIED narrower —
     breaks only when dip <~35 ms at 30 ms cadence (45 ms dip survives). (c) threshold-floor
     arithmetic verified but consequence REFUTED as stated (R69 does not reproduce; soft notes
     recovered by pitch onsets; collapses only for same-pitch rhythm-only, R8) — downgrade.
  4. Steady-delay aliasing VERIFIED at 120 BPM (+0.95s -> R88/P38 offset 460; -0.40s -> R100/P38).
  5. Vibrato PARTIAL/downgrade Low-Medium — spurious dets real, claimed P33 never reproduced
     (min 67, median 100); +-0.5st already edges one note in ~1/6 alignments.
  6. grTrimEarlyExp `.hz` VERIFIED with qualification — dead field (only use in web/; frames
     carry `f`), but soft step-away notes are rescued elsewhere; only same-pitch soft finals drop.
- **Inv3F scoring fairness — findings received, verifier running.** Headline claims: tempo drift
  x1.10 over 16 quarters -> P44 (conflicts inv2's drift-clean claim; verifier reconciling);
  short-example (<=3 pitched) key anchoring cascades + 1-note pitch always passes; extras/rest
  violations score-free (100/100); strictness dead zones + 85->86 cliff (P94->P81); Lv0 100c
  tolerance passes a clean wrong semitone. Do not implement until verifier lands.
- **Inv4 mic pipeline — findings received, verifier running.** Claims: >=400ms stall loses
  frames forever (perfect take -> R88/P88); cue/click/neighbour bleed enters grade; `lat`
  computed then ignored (600-850ms late still 100%); mic-ready platform holes (suspected);
  replay.js poll%4 cadence mismatch; same `.hz` bug as inv2 #6 (independent corroboration).

## Reconciliation warning (Neon Paste 1, Issue #1)

Neon's Paste-1 answer lists "Critical: undeclared `i` in r1/r2 loops throws in strict mode."
That is an artifact of a transcription typo in the excerpt fed to Neon (the paste dropped `let`).
The real repo code is `for (let i = 0; ...)` at web/music.js:30-31. **Do not implement anything
for that item; it is not a repo bug.** All other Neon Paste-1 items are excerpt-faithful.

## Neon vetting — Paste 1: pitch detector (muDetectPitch)

Gemini said
1. Exact Conditions Returning f = -1 (and minHz / maxHz Boundaries)

A real sung pitch returns f = -1 under four conditions (plus a strict-mode crash):

Strict-mode crash (hidden bug): The r1/r2 loops use undeclared i (for (i = 0; ...)). In ES modules or "use strict", this throws a ReferenceError before detection runs.

RMS gate (rms < 0.0015): Very quiet singing or distant mics.

Peak/boundary rejection (mp < 2 || mp >= maxLag - 1):

minHz boundary (70 Hz): maxLag = Math.min(n, Math.floor(sr / 70)) gives 685 at 48 kHz (630 at 44.1 kHz). Because c is indexed 0..maxLag - 1 and mp >= maxLag - 1 is rejected, the largest accepted integer lag is maxLag - 2 (683 at 48 kHz → 70.28 Hz; 628 at 44.1 kHz → 70.22 Hz). A note sung right at 70.0 Hz has a period of 685.7 samples (48 kHz), so c is still rising at maxLag - 1, mp lands on maxLag - 1, and it returns f = -1.

Long-period descent: If the fundamental is low enough that c[d] decreases monotonically all the way to maxLag - 1 (period > 2·maxLag), d stops at maxLag - 1, forcing mp = maxLag - 1 → f = -1.

maxHz boundary (1100 Hz): minLag = Math.floor(sr / 1100) gives 43 at 48 kHz (40 at 44.1 kHz). If a student sings at or slightly above 1100 Hz (e.g., 1120 Hz, period 42.86 samples), d = Math.max(d, minLag) skips the true peak at lag 43/42. Instead of returning -1, it either picks the falling slope at mp = 43 (returning a distorted pitch) or locks onto the second period at 2 * T0 ≈ 86 (an octave-down error).

mv = -1 floor: If c[i] <= -1 for all i in [d, maxLag), mp stays -1 → f = -1. Conversely, for quiet signals where c[i] is negative but tiny (e.g., -1e-4), c[i] > -1 is true, so mp can select a negative trough.

Clarity gate (clarity < 0.6): Triggered by breathy vocals, room noise, fast vibrato/glides within the ~43 ms frame, or note attacks/decays that depress c[mp] relative to c[0].

2. Octave / Fifth / Harmonic Errors and octaveFix

Harmonic-rich tones & weak fundamental: Raw autocorrelation c[lag] has a built-in triangular window bias proportional to (n−lag)/n because shorter lags sum more overlapping samples. When the 2nd harmonic (2f0) or 3rd harmonic (3f0) dominates—or when a cheap laptop mic rolls off fundamentals below 150 Hz—the peak at T0/2 or T0/3 gets both higher harmonic energy and more overlap than T0. c[T0/2] or c[T0/3] beats c[T0], producing octave-up (+12 st) or twelfth-up (+19 st) errors.

Fifth errors: When harmonics 2 and 3 dominate with a weak fundamental, c has competing peaks at T0, T0/2, and T0/3; noise or vibrato can flip mp between T0/2 and T0/3 (a musical fifth apart).

Is opts.octaveFix relevant?

octaveFix searches shorter lags (mp / 2, mp / 3), meaning it only jumps up in frequency to fix octave-down errors (when mp accidentally landed on 2T0 or 3T0).

Grading leaves it disabled, so octave-down errors (e.g., from vocal fry or maxHz clipping) go uncorrected.

Enabling it as-is would worsen grading: For a normal harmonic-rich sung note where mp correctly found T0, it is common for c[T0/2] >= 0.85 * c[T0] (especially with the triangular bias). octaveFix would forcibly jump from the correct fundamental up an octave to T0/2.

3. Clarity Formula and Peak-Parabola Edge Cases

Clarity formula: clarity = (c[mp] / (n - mp)) / (c[0] / n)

Amplitude bias: None. Both c[mp] and c[0] scale with A², so amplitude cancels out.

Lag / overlap bias: Dividing by (n - mp) removes the triangular decay for stationary signals, but clarity is not bounded to ≤1.0. Because c[mp] averages over the inner overlap while c[0] averages over the full window, a signal that is louder in the middle of the frame (or fades in/out at the edges) yields clarity > 1.0. Conversely, a signal louder at the frame edges artificially lowers clarity and can cause false f = -1 rejections. At large lags (low notes), the smaller overlap n - mp also increases variance.

Peak-parabola edge cases:

Array edges: Safe. mp < 2 || mp >= maxLag - 1 guarantees mp - 1 >= 1 and mp + 1 <= maxLag - 1.

Flat peak (x1 == x2 == x3): Safe. a = 0, so a ? ... : mp returns mp without dividing by zero.

Non-peak at d (mp === d on a falling slope): If d is clamped to minLag and c is decreasing there (x1 > x2 > x3), x2 is not a local maximum.

If a > 0 (concave up), mp - bb / (2 * a) finds a parabola minimum and can jump far outside [mp - 1, mp + 1] (even negative).

If a is near zero (~1e-12) on a nearly linear slope, bb / (2 * a) explodes, returning a bogus or negative frequency.

4. Effect of the r1/r2 Trim (th = 0.2) on Quiet Singing

For quiet singing (rms ~0.005–0.03), peak sample amplitudes are typically 0.01–0.10, which are always below 0.2. Both loops break on their very first iteration (r1 = 0, r2 = n - 1), so buf.subarray(0, n - 1) simply drops 1 sample (n = 2047) and performs no trimming or zero-crossing alignment.

5. Performance and Resolution

CPU cost: The nested loop executes maxLag·n − maxLag(maxLag−1)/2 multiply-adds per frame.

At minHz = 70, n = 2047: ~1.17M ops/frame at 48 kHz (maxLag = 685) vs ~1.09M ops/frame at 44.1 kHz (maxLag = 630).

Cost scales roughly as O(n·sr/minHz) until maxLag approaches n. Lowering minHz to 40 Hz at 48 kHz (maxLag = 1200) raises this to ~1.74M ops/frame. On low-end school Chromebooks running at 30–60 fps, this can consume a noticeable share of the main-thread budget.

Frequency resolution at low notes (70 Hz) with 2048 samples:

Window duration: 42.67 ms at 48 kHz vs 46.44 ms at 44.1 kHz.

Overlapping cycles at maxLag (70 Hz, period 14.29 ms): n - maxLag = 1363 samples (1.99 cycles) at 48 kHz vs 1418 samples (2.25 cycles) at 44.1 kHz.

Lag quantization (Δf ≈ f²/sr): At 70 Hz, 1 integer lag is only 0.102 Hz (~2.5 cents) at 48 kHz and 0.111 Hz (~2.7 cents) at 44.1 kHz; parabolic interpolation makes quantization negligible here. (Quantization is actually worst at high notes: at 1100 Hz / 48 kHz, 1 lag is 25.2 Hz / ~40 cents, making accurate interpolation critical.)

The real low-note limitation at 48 kHz is having fewer than 2 full overlapping cycles, which makes the correlation peak noisy and sensitive to breath/vibrato.

6. Issue Matrix: Severity, Synthetic Tests, and Fixes

1. Undeclared i in r1/r2 loops — Critical (breaks app in strict/ESM) — Any valid sine (e.g., 440 Hz, amp 0.1, 48 kHz) in "use strict" → throws ReferenceError (expected: 440 Hz). Fix: Declare let i. Side effects: None. [AUDIT NOTE: excerpt artifact, see warning above — real code has let i at web/music.js:30-31.]
2. Harmonic-rich octave-up / fifth errors & lag bias — High (marks on-pitch students wrong by an octave) — f0 = 150 Hz (amp 0.05) + 2*f0 = 300 Hz (amp 0.15), 48 kHz → returns ~300 Hz (expected: 150 Hz). Fix: Replace raw autocorrelation with YIN (CMND) or McLeod Pitch Method (NSDF) using a first-peak threshold (e.g., pick the first local max ≥0.85×globalMax). Side effects: Slightly more code; threshold tuning needed to avoid subharmonic lock on noisy breath.
3. minHz / maxHz boundary clipping — Medium-High (bass students near 70 Hz get -1; sopranos near 1100 Hz jump down an octave) — Low: 70.0 Hz pure sine, amp 0.1, 48 kHz → returns f = -1 (expected: 70 Hz). High: 1100 Hz pure sine, amp 0.1, 48 kHz → skips lag 43 or locks ~550 Hz. Fix: Compute maxLag = Math.min(n - 1, Math.ceil(sr / minHz) + 2) so the peak at minHz has a right neighbor; enforce minHz/maxHz after interpolation on sr / T0, not by truncating the lag array tightly. Side effects: Adds ~3 lags of compute.
4. Clarity bias & mv = -1 floor — Medium (false rejections on note attacks/decays; clarity > 1) — 220 Hz sine multiplied by a Hann window (loud middle, quiet edges), amp 0.1, 48 kHz → returns clarity > 1.0. Fix: Use NSDF normalization, strictly bounding clarity to [-1, 1]. Initialize mv = 0 (or -Infinity). Side effects: Needs a running sum of squares (~2x memory accesses, still fast).
5. Unclamped parabola on non-peaks — Medium (glitches/wild Hz spikes near maxHz) — 1150 Hz sine, amp 0.1, 48 kHz → mp lands on minLag falling slope; a near 0 or >0 produces wildly wrong f. Fix: Only interpolate if x2 > x1 && x2 >= x3 (strict local peak) and a < 0; clamp the offset delta = -bb / (2 * a) to [-0.5, 0.5]. Side effects: None; prevents all runaway estimates.
6. r1/r2 fixed threshold 0.2 — Low (no-op on quiet singing, drops 1 sample) — 220 Hz sine, amp 0.02 (rms ≈ 0.014), 48 kHz → r1 = 0, r2 = 2047 (no trim). Fix: Remove the r1/r2 trim entirely—NSDF/YIN on the full 2048-sample buffer (optionally DC-removed by subtracting mean) is cleaner and preserves low-frequency window length. Side effects: None.
7. CPU cost & 2048 window at 48 kHz — Low-Medium (frame drops on Chromebooks; noisy low notes) — 70 Hz sine + white noise (SNR 10 dB), amp 0.05, 48 kHz → high pitch jitter vs 44.1 kHz. Fix: For low notes, use a 4096-sample buffer (85 ms at 48 kHz, ~6 cycles at 70 Hz) and compute autocorrelation via FFT (O(nlogn)) or move detection to an AudioWorklet. Side effects: 4096 samples doubles latency (~85 ms), so use a hop size of 512–1024 samples to keep UI updates responsive.

Neon closing suggestions: Rewrite muDetectPitch using NSDF (McLeod Pitch Method); generate a JS test suite for all 7 failure cases.

## Neon vetting — Paste 2: loudness threshold + onsets (grDetect steps 1–2)

Gemini said
1. Threshold Derivation (floor & peak * 0.5 Cap)

Assumption of 10th-percentile floor: Using sorted[Math.floor(len * 0.1)] assumes at least 10% of the recording consists of background silence/rests.

Continuous take (~7% quiet frames) + one soft phrase: The 10th percentile lands inside the soft phrase rather than the noise floor. floor becomes the soft phrase's RMS (e.g., 0.02), and floor * 2 (0.04) pushes thr above the soft phrase. The soft phrase fails e > thr (never starts an onset) and, if already active, can close prematurely if e <= thr * 0.5.

Is peak * 0.5 reachable in normal takes? Yes—whenever floor > peak * 0.25, floor * 2 exceeds peak * 0.5 and hits the cap. This happens in two common classroom cases:

Continuous singing (<10% silence) with narrow dynamic range (e.g., soft phrase 0.03, peak 0.08 → floor * 2 = 0.06 capped to 0.04).

Noisy classrooms or aggressive mic AGC where ambient noise exceeds 25% of the student's 95th-percentile voice level.

Once capped at peak * 0.5, any note quieter than half the peak cannot start, and notes below peak * 0.25 (thr * 0.5) drop out.

2. Per-Frame Smoothing & Dip Counting: 10 ms vs. 30 ms Frames

For a 40 ms consonant dip (say to 0.2 * L) between two repeated notes at level L:

At 10 ms cadence:

+-1 frame smoothing spans 30 ms (3 frames), matching the comment.

The 40 ms dip covers 4 raw frames. After 3-frame smoothing, the inner 2 frames sit at 0.2 * L and the edges at ~0.47 * L—all well below 0.7 * L. dipN reaches 2–4, so dipN >= 2 passes reliably.

At ~29–30 ms cadence (production):

+-1 frame smoothing spans ~87–90 ms (nearly 3× wider than intended).

A 40 ms dip hits only 1–2 raw frames. If it hits 1 frame, the 3-frame average is (L + 0.2L + L) / 3 = 0.733 * L, which never drops below top * 0.7 (dipN = 0).

Even if it straddles 2 frames, dipN >= 2 requires ~58–60 ms of smoothed envelope below 0.7 * L, which takes an ~80–90 ms raw dip. Result: 40 ms consonant dips smear out and fail to split.

3. Re-Attack Split Trace (e >= top * 0.7)

Assume a loud note sets top = L, followed by a 40–50 ms dip to 0.22 * L (with dipN >= 2, e > thr, and fr.t - lastOn > 0.08):

During the dip (e < 0.7 * L), dipMin = 0.22 * L and dipT are recorded, while top stays frozen at L because top += (e - top) * 0.15 only runs in the else branch when dipT === null.

Re-attack at 50% of L (0.50 * L): Still < 0.70 * L. Never enters the else branch; dipN keeps incrementing, top never adapts down, and the notes merge.

Re-attack at 64% of L (0.64 * L): Still < 0.70 * L. Same trap—stays in the if branch, top stays frozen at L, and the notes merge.

Re-attack at 76% of L (0.76 * L): Enters the else branch (0.76 * L >= 0.70 * L). All guards pass (dipT !== null, dipN >= 2, e > thr, 0.76 * L > 0.22 * 1.5 * L = 0.33 * L, fr.t - lastOn > 0.08). Splits—closes the prior note at dipT, opens the new note at fr.t, and resets top = 0.76 * L.

4. Fixed 80 ms Refractory (fr.t - lastOn > 0.08)

16th notes at 200 BPM: q = 60 / 200 = 0.30 s, so a 16th note is q / 4 = 0.075 s (75 ms). Because 0.075 <= 0.08, every second 16th note lands inside the refractory window and is dropped/merged.

Fast repeated notes generally: Any articulation faster than 12.5 notes/s (16ths above 187.5 BPM, or slightly rushed 16ths at 160–180 BPM) gets skipped, whether starting from silence or splitting on a dip.

Scaling with q: Yes—refractory should scale with the shortest expected note duration in the exercise, e.g. refr = Math.min(0.08, Math.max(0.035, minNoteDur * 0.5)) (where minNoteDur comes from q and the score's shortest rhythmic unit).

5. Hysteresis Close Condition & Legato Singing

In legato singing with no quiet gaps, e stays above thr * 0.5, so loud remains true and quietT stays null. The hysteresis close condition (fr.t - quietT > 0.05) never fires during the phrase—step 2 outputs one continuous segment spanning the entire legato phrase (closed only at the final rest or if (active) close(end)).

Notes in a legato phrase can therefore only separate here if a consonant dip triggers the re-attack split, or downstream via pitch-change segmentation using fr.f. Repeated same-pitch legato notes with shallow dips will stay merged.

6. Issue Matrix: Severity, Synthetic Tests, and Fixes

1. 10th-percentile floor & peak * 0.5 cap — High (soft phrases erased on continuous takes) — 10 s take at 29 ms cadence: 0.7 s silence (rms=0.002), 2 s soft phrase (rms=0.025), 7.3 s loud (rms=0.08). floor=0.025, thr=0.04 → 0 detections on soft phrase (expected: 1). Fix: Estimate floor from a pre-roll calibration or lower percentile (2nd–5th) of unvoiced (f === -1) frames, capped to a realistic noise ceiling. Side effects: Requires a brief silent pre-roll or reliable f === -1 during rests.
2. Per-frame smoothing (+-1) & dipN >= 2 — High (repeated notes merge at ~29 ms cadence) — 29 ms cadence, q=0.5 s (120 BPM): two 400 ms notes at rms=0.10 separated by a 40 ms dip to 0.02 → 1 merged segment (expected: 2). Fix: Replace +-1 index loop with a time-windowed average.
3. Frozen top & e >= top * 0.7 re-attack gate — High (softer second note after loud note merges) — 10 ms cadence: 300 ms at L=0.10, 45 ms dip to 0.022, 300 ms at 0.064 (or 0.050) → 1 merged segment (expected: 2). Fix: Trigger re-attack whenever e > dipMin * 1.5 && e > thr (remove the e >= top * 0.7 gate for splitting; use top * 0.7 only to enter a dip) and let top decay slowly over time (top *= exp(-dt / 0.5)) even during dips. Side effects: Slight risk of double-splitting on noisy decays; mitigate with e - dipMin > thr * 0.5.
4. Fixed 80 ms refractory — Medium (fast 16ths / ornaments dropped) — 10 ms cadence, q=0.30 s (200 BPM): four 16th notes (75 ms apart, 40 ms on / 35 ms off, rms=0.10/0.002) → 2 detections (expected: 4). Fix: Scale refractory with tempo/score: refr = Math.min(0.08, Math.max(0.035, minNoteDur * 0.5)). Side effects: Shorter refractory slightly increases double-trigger risk on breathy/shaky attacks.
5. Legato never closes on loudness alone — Medium (relies entirely on downstream pitch split; same-pitch legato merges) — 29 ms cadence, q=0.5 s: 1 s continuous rms=0.08 with pitch change at 0.5 s (440 Hz → 494 Hz) → 1 segment from step 2 (expected: 1 loudness segment, must be split downstream). Fix: Keep step 2 as a phrase/voicing segmenter, and explicitly split active segments on pitch transitions (semitone jump held >40 ms) or spectral-flux onsets for repeated same-pitch legato notes. Side effects: Vibrato/scooping requires pitch-stability hysteresis to avoid false splits.

Neon closing suggestions: Rewrite grDetect steps 1-2 with time-based smoothing and dip tracking; generate a JS test suite for all 5 segmentation failure cases.

## Independent verification — inv4 mic pipeline

The independent verifier reran the probes read-only; no repository code changed.

1. **Frames lost during a main-thread stall — VERIFIED, High.** A 400 ms gap over a note onset changed a perfect take from R100/P100 to R88/P88 with note 5 missed. A 450 ms gap overlapping two onsets produced R81/P75. The mic recording buffer exists, but the grader currently scores only the sampled frames. Rebuilding frames from the saved recording is a plausible fix sketch, but needs careful replay of the same timing and filters.
2. **Cue and room sound bleed — PARTIAL.** A simulated cue spill moved the first onset early (R94/P100, about −305 ms), but did not make its pitch wrong. Click bleed did not reproduce the claimed score change. A simulated neighboring singer flipped 40% of pitch readings and lowered pitch score (R100/P75), but not the exact reported pattern. This is a plausible classroom risk; live incidence was not measured.
3. **Measured mic latency is ignored — VERIFIED, Medium.** The measured latency does not affect scoring. A performance delayed an extra 600 ms still scored R100/P100; around +850 ms, the score fell to R88/P38 because the automatic offset search stops at +0.8 s. A fix sketch is to use measured latency to guide the search while preserving the current tolerance for ordinary device delay.
4. **Mic-ready timing — PARTIAL, field incidence unconfirmed.** Code tracing supports a possible 4.5 s wait in continuous non-zero noise, a timeout before a slow mic switch finishes, and a no-wait iOS path (including native iPad WebView under the current check). No live device test established that students are actually affected.
5. **Audio replay cadence — VERIFIED, Medium-Low test-fidelity issue.** The replay helper checks pitch about every 116 ms in one mode while the live grader checks about every 25–29 ms. One fast synthetic example scored P100 live versus P88 in replay. Replay results can differ because of the helper's sampling schedule.
6. **Trim checks the wrong pitch field — VERIFIED, narrow edge case.** The guard checks .hz while recorded frames provide .f, so it never finds a pitch there. The originally claimed example was not reproduced because another detected onset rescued it; a soft repeated same-pitch final note after a rest was dropped. Looking up the field frames actually provide is the narrow fix sketch.

## Independent verification — inv5 empirical probes

1. **Very soft correct singing loses credit — VERIFIED, Medium.** At voice RMS 0.0018, a four-note exercise scored R75/P75 and missed the first note; at 0.00201, it scored R100/P100. The sharp cutoff comes from the 0.002 loudness floor, not the smoothing. Below the separate pitch-detection floor of 0.0015, the live-style probe lost all four notes. A lower loudness floor recovered some soft notes in a scratch copy, but also produced more false detections in simulated room noise. Treat threshold changes as a proposal to test, not an approved fix.
2. **A whole-beat-late start can score perfectly — VERIFIED.** The saved fixture started about 689 ms late and still scored R100/P100. The grader aligns the whole take to maximize matching notes, so it can mistake a late entrance for recording delay.
3. **Coverage gaps — VERIFIED.** The synthetic singing suites use 120 BPM only; the seven saved fixture takes all use the same C-major scale and do not test pickup entrances. Clean quarter notes passed at 30 and 240 BPM, but 240 BPM sixteenth notes degraded: one legato scale probe was R97/P31; a detached version was R69/P38. The detail depends on pitch-reading density and articulation. The sung suites also lack clear extra-note, missing-note, and sung-on-a-rest cases that the tap suite does test.
4. **Test strength — VERIFIED.** The three synthetic grader suites print results but do not fail on score regressions; the saved-take and sight-reading suites have assertions. All five exited successfully in the verifier's run.

## Neon vetting — Paste 3: pitch-change onsets, pitch picks, joins

Gemini Neon said (response preserved from the browser):

Gemini said
1. isScoop Suppression on Legato Semitone Eighth Notes

For alternating MIDI 64, 65 (dm = 1.0 st), dm < 0.75 is false, so only the first clause fires: dt < 0.16 && dm < 1.05. With pitch readings quantized every 30 ms (0.00, 0.03, 0.06, ...) and Note 1 (64) at t = 0.000:

180 BPM (q = 0.333 s, eighth = 166.7 ms):

Note 2 (65 at 0.167 s) 
→
→ first reading 0.180 s, dt = 0.180 
→
→ passes (lastOn = 0.180).

Note 3 (64 at 0.333 s) 
→
→ first reading 0.360 s, dt = 0.180 
→
→ passes (lastOn = 0.360).

Note 4 (65 at 0.500 s) 
→
→ first reading 0.510 s, dt = 0.150 < 0.16 
→
→ suppressed (curMs still advances to 65, lastOn stays 0.360).

Note 5 (64 at 0.667 s) 
→
→ first reading 0.690 s, dt = 0.330 
→
→ passes.

190 BPM (q = 0.316 s, eighth = 157.9 ms):

Note 2 (0.158 s 
→
→ 0.180 s, dt = 0.180) passes; Note 3 (0.316 s 
→
→ 0.330 s, dt = 0.150) suppressed; Note 4 (0.474 s 
→
→ 0.480 s, dt = 0.300) passes; Note 5 (0.632 s 
→
→ 0.660 s, dt = 0.180) passes; Note 6 (0.789 s 
→
→ 0.810 s, dt = 0.150) suppressed.

200 BPM (q = 0.300 s, eighth = 150.0 ms):

Note 2 (0.150 s, dt = 0.150) suppressed (curMs advances to 65, lastOn stays 0.000).

Note 3 (0.300 s, dt = 0.300) passes (lastOn = 0.300).

Note 4 (0.450 s, dt = 0.150) suppressed.

Every even note (65) is dropped, leaving only 64 at quarter-note spacing.

Tempo-dependent luck? Yes. Because 0.16 s sits right on top of fast eighth-note spacings and readings quantize to 30 ms (0.150 vs 0.180), a 10 ms shift in student timing or frame phase flips notes between passing and disappearing. Advancing curMs on suppression compounds this: the dropped note is silently erased, and the following note sees a doubled dt (~0.30 s) and passes.

2. Depart / Run Logic (0.5 st Threshold, 2–3 Reading Run)

Fast tempos: At 30 ms cadence, run.length >= 3 requires 60–90 ms of stable pitch (and >= 2 requires 30–60 ms plus either a return with >= 0.75 st or a third pitch). A 75–100 ms 16th note with even one f = -1 frame or transition frame often produces only 1–2 valid readings and is missed.

Vibrato (±0.5 st at ~5.5 Hz): One half-cycle is ~91 ms (~3 readings at 30 ms cadence). Pure ±0.5 st centered exactly on refM barely avoids > 0.5, but any 0.05–0.1 st bias in refM (worsened by <= 0.42 gating curMs updates) pushes 2–3 consecutive readings at one extreme past 0.5 st. Once run.length hits 3, commitRun() fires; after the first cycle (dt >= 0.18 s), isScoop may not suppress it, creating phantom pitchOnly notes on vibrato peaks.

Scoops / portamento into a note: During a glide steeper than 0.5 st per 30 ms, each reading triggers |m - mid(run)| > 0.5 with run.length === 1, resetting run = [] and advancing departT whenever fr.t - departT > 0.08. The onset timestamp departT is therefore delayed into the middle/end of the glide. If the glide lasts >= 0.16 s (or spans >= 1.05 st), isScoop fails to suppress the settled target pitch, splitting one scooped note into two.

3. Pitch Picks (Trimmed Window Median)

pick trims min(0.12, 0.3 * dur) from the start and min(0.04, 0.15 * dur) from the end, falling back to [d.t, stop) if fewer than 2 readings remain.

Vibrato phase: At 5.5 Hz (182 ms period), a 0.25 s note leaves a 0.1375 s trimmed window (~0.75 cycles). Because the window is not a full cycle, mid(ms) is biased toward whichever half-cycle (peak or trough) occupies more of the window—typically up to ±0.25–0.4 st of phase-dependent error.

Short notes at fast tempo: A 150 ms eighth note leaves an 82.5 ms trimmed window (~2–3 readings at 30 ms cadence). If a single frame is f = -1, ms.length < 2 triggers the fallback to the full [d.t, stop) window, pulling in attack/release transition frames and skewing d.midi toward adjacent notes. Additionally, mid() returns s[Math.floor(s.length / 2)] (upper median on even-length arrays), adding a slight upward bias on 2- or 4-sample windows.

4. Joins (Step 2d) vs. 0.5 st Depart Threshold

Coherence / dead zone: Departing requires > 0.5 st, while wobble only merges < 0.4 st. This leaves a 0.4–0.5+ st gap: a vibrato peak or slight drift that departs by 0.52 st and re-picks to 0.45 st apart (with dt >= 0.16 and >= min(0.28, 0.35 * q)) is caught by neither scoop nor wobble and is wrongly kept as an extra note.

Real second note wrongly joined away: Any real fast legato semitone step (dm < 1.05, dt < 0.16 s)—including notes that survived commitRun() with dm = 1.06 before re-picking to 1.02—triggers scoop, which overwrites a.midi = b.midi and deletes b (erasing both Note 1's pitch and Note 2's onset).

Wobble wrongly kept: Any vibrato excursion >= 0.4 st apart occurring after the scoop window, or any wobble that happened to be split by a loudness dip (!b.pitchOnly skips 2d entirely).

5. Median-Outlier Pre-Filter (>14 st Dropped; ±0.3 s Octave Slips Folded)

Wide vocal ranges: In melodies spanning more than ~2 octaves (or with a wide leap to an extreme note >14 st from the global median), valid low or high notes are silently dropped (f = -1), causing missing-note penalties.

Wrong notes & octave leaps: A genuine wrong note >14 st away is erased rather than graded as a pitch error. Conversely, a real fast octave leap (12 st lasting < 0.3 s) is folded back by an octave (penalizing a correct note), while a student's brief octave-error crack is auto-corrected (inflating their score).

Another voice / classroom bleed: A nearby student or teacher singing in another register shifts the recording's global median, which can push the graded student's valid notes outside ±14 st (dropping them) or cause the bleed to be octave-folded directly onto the student's melody.

6. Issue Matrix: Severity, Synthetic Tests, and Fixes
Issue	Severity	Synthetic Test	Improved Fix Design & Side Effects
1. Fixed 0.16 s isScoop + curMs advance	High (drops half of fast legato semitone runs)	MIDI 64, 65, 64, 65 legato eighths at 200 BPM (q=0.30), 30 ms cadence, 0 ms offset 
→ 2 detections (64, 64), expected 4.	Make scoop window tempo-aware: dt < Math.min(0.16, 0.45 * minNoteDur) (e.g., 0.45 * q/2 for eighths), and do not advance curMs when suppressing unless it's a confirmed initial scoop into a loudness onset. Side effects: Very slow scoops at fast tempos could split into 2 notes.
2. 0.5 st depart & 3-frame run vs. vibrato / fast notes	High (phantom notes on vibrato; missed 16ths)	Sustained MIDI 69 for 1.0 s, vibrato ±0.55 st at 5.5 Hz, 30 ms cadence, q=0.5 
→ 2–4 detections, expected 1.	Track a vibrato-smoothed pitch (e.g., ~180 ms moving average or median over 1 vibrato cycle) for refM and depart detection, or raise depart threshold dynamically when pitch oscillation at 4–7 Hz is detected. Use time-based run duration (>= 45 ms) instead of fixed 3 frames. Side effects: Adds ~50–90 ms latency to legato pitch-change timestamps (compensate by back-dating departT).
3. Fixed-trim median pitch pick	Medium (vibrato phase bias; short-note contamination)	MIDI 69 for 0.25 s at 120 BPM, vibrato ±0.5 st at 5.5 Hz starting at peak phase, 30 ms cadence 
→ d.midi biased +0.25–0.35 st; 150 ms note with 1 dropped frame falls back to full window.	For notes >= 0.20 s, average over an integer number of detected vibrato cycles (or use the mean of upper/lower envelopes); use true median (s[n/2-1] + s[n/2]) / 2 for even n. For short notes (< 0.16 s), trim symmetrically by 15% and prefer the central frame(s) over full-window fallback. Side effects: Slightly more complex pitch-pick code; cycle estimation can be noisy on short notes.
4. 2d join asymmetry (<0.4 vs >0.5) & a.midi = b.midi	Medium-High (wobbles kept; real notes overwritten)	Two legato notes 64 (0.00 s) 
→ 65 (0.15 s, 200 BPM) that survived commitRun() 
→ 2d merges them into a single 65 at 0.00 s (expected: 64 then 65).	Align wobble join threshold with depart threshold (e.g., < 0.55 st when dt is short or pitch oscillates back). Only overwrite a.midi = b.midi when a was a brief scoop (b.t - a.t < Math.min(0.12, 0.35 * minNoteDur)), not a full rhythmic note. Side effects: Slightly higher chance of merging intentional microtonal/out-of-tune semitone steps sung < 0.55 st apart.
5. Global ±14 st outlier & ±0.3 s octave filter	Medium (erases wide-range notes; folds real octave leaps)	Melody centered on MIDI 64 with a 0.25 s octave leap to 76 (120 BPM, 30 ms cadence) 
→ 76 folded down to 64 (expected: 76).	Replace global median with a score-aware range ([scoreMin - 7, scoreMax + 7]) or a local sliding-window median. Only apply octave-slip correction when the jump is < 0.08 s (1–2 frames, i.e., a detector glitch) rather than 0.3 s. Side effects: Genuine detector octave errors lasting > 0.08 s will pass through unless fixed upstream in muDetectPitch.
 To take these fixes further: 
 Rewrite grDetect steps 2b-2d with tempo- and vibrato-aware logic 
 Generate a JS test suite for all 5 pitch-onset failure cases 

### Reconciliation notes for Paste 3

- The fast-semitone claim is plausible but too broad as a universal result. The independent rhythm verifier found the scoop suppression is phase-sensitive: around 172 BPM, the affected share varied with the timing of the pitch readings. Keep it as a real, alignment-dependent risk to test, not “half of all fast runs are lost.”
- Neon was asked about a median/outlier and octave-slip pre-filter, but that filter's implementation was not included in the code excerpt. Treat its filter-specific claims and suggested thresholds as **unverified** until the exact source is reviewed.
- The vibrato, trimmed-window pitch-pick, and merge-away examples in this Neon answer have not yet been independently re-run. Keep their fix sketches provisional.
- This is a troubleshooting review only. No product code was changed and no machine-learning model was trained. Today's class recordings have not been accessed or sent to Neon. The verifier used synthetic frames and the seven saved repository fixtures.


## Neon vetting — Paste 4: alignment, pitch key, scoring

Gemini Neon said (response preserved from the browser):

Gemini said
1. Offset Search (c in [-0.15, +0.80], latUsed = false)

hit = Math.max(0.05, Math.min(0.08, 0.2 * q)). For q = 0.5 s (120 BPM), hit = 0.08 s.

Steady +0.95 s performance (e.g., 4 quarter notes exp.t = 0, 1, 2, 3 at q = 0.5 s, T0 = 0, sung at det.t = 0.95, 1.45, 1.95, 2.45):

True offset 0.95 is outside [-0.15, 0.80]. At the max candidate c = 0.80, the error is 0.15 > 0.08 (0 hits).

Instead, c locks onto a beat-shifted alias: at c = 0.45 s, exp[1..3] (0.95, 1.45, 1.95) align with det[0..2] (3 hits). At c = -0.05 s, exp[2..3] align with det[0..1] (2 hits).

Winner: bestC = 0.45, heardOffset = 0.45.

Pitch scoring impact: exp[0] is 'missed', and exp[1], exp[2], exp[3] are matched to det[0], det[1], det[2] (shifted by one note). Every non-unison melody compares each sung pitch against the next written pitch, collapsing pitchPct.

If the rhythm is non-periodic so no alias hits, bestN = 0, the tie-breaker picks bestC = 0, and all notes are 'missed'.

Steady -0.40 s performance (det.t = -0.40, 0.10, 0.60, 1.10):

True offset -0.40 is below -0.15 (0.25 > 0.08 
→
→ 0 hits at -0.15).

c = +0.10 s aligns exp[0..2] (0.10, 0.60, 1.10) with det[1..3] (3 hits) and wins.

Pitch scoring impact: exp[3] is 'missed', and exp[0..2] are compared against det[1..3] (shifted forward by one note), again wrecking pitchPct.

Should pitch agreement disambiguate offsets? Yes. In pitch mode, rhythmic periodicity creates beat-shift aliases with identical or near-identical onset hit counts. Scoring candidates by onset hits plus transpose-invariant pitch-interval agreement breaks these aliases reliably.

Should the search center on lat? Yes. lat is currently dead code (latUsed = false). On Chromebooks or Bluetooth headsets, lat can easily be 0.20–0.40 s; centering the search window on lat (e.g., [lat - 0.35, lat + 0.60]) and breaking ties toward lat prevents hardware latency from pushing valid singing out of bounds.

2. Greedy Matching, Cascade Failures, and Fast-Tempo Tolerance

Cascade failures: Matching iterates in written order (i = 0..exp.length-1) with win = Math.max(tol, 0.5 * e.len * q, 0.25 * q). If a student misses exp[i] (or sings it late), exp[i] can steal exp[i+1]'s onset whenever it falls within win. That leaves exp[i+1] to steal exp[i+2]'s onset, cascading timing and pitch errors down the phrase.

"Don't steal the next note's onset" guard:
if (nextE && Math.abs(d.t - nextTarget) + 0.01 < g) skips j only if !otherForNext.

Weakness: otherForNext checks whether any unused onset lies within nextWin of nextTarget. For consecutive equal notes (e.g., eighth notes), exp[i+2]'s onset sits at distance len * q from nextTarget—often right inside nextWin (which is at least 0.25 * q, i.e., a 16th note, or 0.5 * len * q). Any extra noise onset or slightly early exp[i+2] makes otherForNext = true, disabling the guard and allowing the steal anyway.

Fast tempos / short notes vs. ~30 ms cadence:
noteTol(e) = Math.max(0.01, Math.min(spec.rhythmSec, Math.max(0.035, 0.45 * e.len * q))).
For 16th notes at 200 BPM (q = 0.30 s, len = 0.25), 0.45 * 0.25 * 0.30 = 0.03375 s, floored to 0.035 s (35 ms). At a 29–30 ms frame cadence, normal frame quantization (±15 ms) consumes nearly half of tol, so a 1-frame slip (30 ms) plus 6 ms of human jitter downgrades an on-time note to 'timing' (half credit).

3. Pitch Key Anchor, Transposition, and Drift (Step 5)

(a) First note scooped/wrong, rest correct:
best only switches away from fr[0] if bestN >= firstN + 2 && bestN >= fr.length / 2.

On a 4+ note phrase where only Note 1 is wrong (e.g., raw = [2, 0, 0, 0]), firstN = 1, bestN = 3 (3 >= 3 and 3 >= 2) 
→
→ recovers cleanly to 0.

On a 3-note phrase (raw = [2, 0, 0]), firstN = 1, bestN = 2 
→
→ 2 >= 1 + 2 is false. best stays 2 (the wrong first note), marking Note 1 'ok' and Notes 2–3 'wrong'. Same failure on a 4-note phrase with two distinct errors ([2, 0, 0, -3]).

(b) Whole take sung a semitone off:
raw = [1, 1, 1, 1] 
→
→ cls = 1, shift = 1, all r = 0 
→
→ pitchPct = 100%. This is intentional for relative-pitch grading, though it hides key-center errors if absolute pitch is expected.

(c) Gradual drift & one bad note dragging ref:
When spec.pitchLevel <= 85 and okR.length >= 3, ref = med(okR.slice(-3)).

Any note within ±spec.pitchSemitones (±0.60 st on Standard)—or even an 'octave' error whose folded class is within 0.60 st—is pushed to okR.

Drag mechanism: Suppose ref = 0 (okR = [0, 0, 0]). One borderline-flat note (-0.55 st) followed by one mildly flat note (-0.30 st) makes okR.slice(-3) = [0, -0.55, -0.30], jumping ref to -0.30. A subsequent note sung accurately at +0.35 st is now 0.65 st from ref (> 0.60) and marked 'wrong'. Conversely, consecutive +0.50 st steps let a student drift indefinitely sharp while scoring 100%.

4. Status / Scoring and Perverse Incentives

Unpenalized extra detections: extra = det.length - matched is returned for display but never reduces rhythmPct or pitchPct. Singing/tapping extra notes (or picking up a neighbor's voice) increases the odds that some onset lands within tol of each written note, artificially inflating scores.

Guided-split fabricated notes: If the omitted guided-split step splits a sustained note into extra det entries at written boundaries, it can award free 'ok' rhythm credit to a student who never articulated the note; any unconsumed splits also inflate extra.

Pitchless onsets (d.midi == null): A cough or mic tap matched within tol sets n.pitch = 'none' and n.status = 'pitch', awarding 100% rhythm credit while losing pitch credit.

5. Issue Matrix: Severity, Hand-Computed Tests, and Fixes

(All tests assume Standard strictness: rhythmSec = 0.100, pitchSemitones = 0.60, pitchLevel = 50, q = 0.50 s, T0 = 0, gradePitch = true.)

Issue	Severity	Synthetic Test (Actual vs. Expected by Hand)	Improved Fix Design & Side Effects
1. Uncentered offset search & beat aliasing	High (perfect late/early take fails pitch)	

exp: 4 quarters t=0,1,2,3, midi=60,62,64,65.




det: t=0.95,1.45,1.95,2.45, midi=60,62,64,65.




Actual: bestC=0.45, exp[0] missed, exp[1..3] match det[0..2] (raw=[-2,-2,-1], shift=-2, exp[3] off by +1 > 0.6). rhythmPct = round(100*3/4) = 75%, pitchPct = round(100*2/4) = 50%.




Expected: 100% / 100%.

	Center search on lat (e.g., [lat - 0.35, lat + 0.60]), set latUsed = true, and in pitch mode score candidate c by onsetHits + 0.5 * pitchIntervalMatches. Side effects: Slightly more compute in the offset loop (still <1 ms for typical phrases).
2. Greedy steal cascade	Medium-High (1 missed note ruins neighbors)	

exp: 3 eighths t=0,0.5,1.0 (len=0.5, tol=0.10, win=0.125), midi=60,64,67.




det: t=0.12 (64, slightly early Note 2), t=0.48 (67, slightly early Note 3), t=0.60 (noise).




Actual: exp[0] (0.00) sees det[0] (g=0.12 <= 0.125); guard checks otherForNext for exp[1] (0.25) 
→ det[1] (0.48) is outside 0.125 (0.23), wait: if det[1]=0.37 (early Note 3), otherForNext=true, so exp[0] steals det[0] ('timing', wrong pitch), exp[1] steals det[1] ('timing', wrong pitch). rhythmPct=33%, pitchPct=0%.




Expected: exp[0] missed, exp[1..2] matched (rhythmPct=67%, pitchPct=67%).

	Replace greedy matching with 1D Dynamic Programming (DTW / Needleman-Wunsch) minimizing `
3. First-note key anchor on short phrases	Medium-High (1 scooped first note fails whole phrase)	

exp: 3 quarters t=0,1,2, midi=60,62,64.




det: t=0,0.5,1.0, midi=62,62,64 (Note 1 sung +2 st sharp, Notes 2–3 exact).




Actual: raw=[2,0,0], firstN=1, bestN=2 (2 < 1+2 
→ keeps best=2). exp[0] 'ok', exp[1..2] 'wrong'. pitchPct = round(100*1/3) = 33%.




Expected: 67% (2 of 3 in tune).

	Pick the global modal cluster best without the firstN + 2 bias (break ties only by preferring fr[0] or 0). Side effects: On a 2-note phrase with 1 wrong note, tie-break still favors Note 1.
4. 3-note median ref drag	Medium (borderline note causes false 'wrong' on accurate note)	

exp: 5 quarters t=0..4, midi=60 all.




det: midi=60.0, 59.45, 59.70, 60.35, 60.0 (Notes 1–5).




Actual: shift=0. After Note 3: okR=[0, -0.55, -0.30] 
→ ref=-0.30. Note 4 (+0.35) is 0.65 > 0.60 from ref 
→ 'wrong'. pitchPct = round(100*4/5) = 80%.




Expected: 100% (all notes within ±0.60 of 0).

	Use a wider window (okR.slice(-5)), only update ref from strictly 'ok' notes (exclude 'octave'), and cap per-note ref step to ±0.15 st. Side effects: Slightly slower to forgive sudden intentional key-center shifts mid-phrase.
5. Unpenalized extra detections	Medium (spamming notes inflates score)	

exp: 4 quarters t=0,1,2,3, midi=60.




det: 8 eighths t=0,0.25,0.5,0.75,1.0,1.25,1.5,1.75, midi=60.




Actual: All 4 exp match 'ok', extra=4. rhythmPct=100%, pitchPct=100%.




Expected: Penalty for 4 extra notes (e.g., rhythmPct <= 67%).

	Compute rhythmPct as an F1-like or precision-penalized score, e.g. rhythmOk / (N + 0.5 * extra) (ignoring extra notes caused by very low-level bleed). Side effects: Noisy classrooms with mic bleed will lose points unless noise gating upstream is solid.
 To take these alignment and scoring fixes further: 
 Replace greedy matching with a 1D DP aligner in JS 
 Rewrite the offset search with lat centering and pitch disambiguation 

### Reconciliation notes for Paste 4

- **Automatic offset/alignment is a real fairness issue.** The saved 689 ms beat-late fixture is still R100/P100 because it fits inside the current search range. A +0.95 s take is a different case: the search range ends at +0.8 s, so it can choose a neighboring-beat alias or fail to align. The exact score depends on the exercise and pitch pattern; do not treat Neon's 4-note example score as universal.
- **Short-phrase key anchoring is independently verified as a real fairness issue.** A three-note C-D-E phrase sung D-D-E earned full rhythm credit but only 33% pitch credit: the first note's pitch shifted the key reference and made the two correctly sung later notes look wrong. A one-note example cannot tell whether the pitch is right, because it has no other note to compare against.
- **Neon's greedy-match example has an internal arithmetic mismatch.** In its stated example, an onset at 0.48 s is outside the next note's stated 0.125 s window around 0.25 s. The proposed failure class is plausible, but that example's claimed cascade and score should not be used as a confirmed repro.
- **Guided-split behavior was explicitly omitted from the excerpt.** Neon's statements about guided-split notes are not a source-level verification.
- **Relative-pitch transposition is by design in this excerpt.** Whether a whole melody should pass when sung in a different key is a grading-policy choice. The concern is whether short or incorrect examples can trick the key detector.
- **Extra notes do not lower the score.** The independent verifier confirmed that singing on a rest can still earn 100% rhythm and pitch, with the extra shown only as a note.
- The extra-note, short-phrase anchor, moving pitch reference, and fix suggestions now have independent checks; proposed fixes are still sketches, not approved changes.

## Independent verification — inv3F scoring fairness

The independent verifier rebuilt the synthetic probes and reran the cited suites. All six fairness findings were verified, with the qualifications below. This completes the scoring-fairness vetting.

1. **Gradual tempo drift can make the grader steal a neighboring note — high severity.** An eight-note phrase stretched by 10% stayed at 100% pitch, while a longer sixteen-note phrase at the same stretch was marked with several neighboring pitches. Both earlier reports were right for their different phrase lengths. The grader can follow a small steady tempo change, but once the end of a long phrase drifts outside its note window, a nearby note can be mistaken for the written one. A linear tempo-drift fit looks like a promising fix, but needs more listening tests.
2. **A very short phrase can set the wrong pitch reference — high severity.** With three notes, the first sung note can pull the reference key away from the right answer and make two later correct notes fail. One note by itself has no musical interval to compare, so pitch should be shown as unjudgeable rather than 100%.
3. **A late entrance can be forgiven, then hit a sharp boundary — medium severity.** A whole beat late still passed in the saved example; a little later, the score dropped as the grader began matching notes to the next beat. The cliff depends on the melody. The known 689 ms saved example still gets full credit; the boundary measured in the independent probe was about 0.87 seconds.
4. **Extra sung notes on rests are score-free — medium severity.** A student could sing through a rest and still receive full rhythm and pitch marks. The extra is visible only as a note. Penalizing it would change an approved tap-test result, so that is a grading-policy choice and needs baseline approval.
5. **Strictness settings can feel uneven — medium severity.** At a fast tempo, some short notes use nearly the same timing window at several slider levels, even though the slider wording suggests a bigger change. A small tempo drift also caused a sharp pitch-score drop between neighboring settings. The displayed tolerance should match the tolerance the grader actually uses.
6. **The exact 100-cent pitch boundary matches its label — low severity.** A note exactly 100 cents away still passes at the level labeled ±100 cents; a note one cent farther fails. This is consistent with the label, so it is a boundary detail rather than a confirmed bug.

**Fix sketches that survived the check:** let pitch help break ties when matching notes, but do not require a correct pitch to match a note; fit a steady tempo drift; improve the short-phrase key rescue while keeping the first note as the tie-break; show pitch as unavailable for a single note; and quote the actual short-note timing window. Avoid silently tightening the ±100-cent setting. Any penalty for extra notes needs an explicit grading decision and renewed baseline approval.

## Plain-language summary for a musician

Think of the grader as a rehearsal partner with three jobs: hear **which note** you sang, hear **when it started**, then compare both with the written part. These tests used made-up notes and saved sample takes, not today's class recordings.

- **The opening note can fool the grader about the key.** If a tiny tune starts on the wrong pitch, the grader can mistake that opening note for the tune's home note. On a three-note tune, that made two later, correctly sung notes look wrong. A one-note tune has no interval to check.
- **A long phrase can drift away from the beat.** The grader tries to line up the whole phrase. A short tune played a little slower can still sound right to it. In a longer tune, the end can drift so far that the grader grabs a neighboring note instead—like reading the next staff note by mistake.
- **Coming in a whole beat late can still pass.** The grader can slide the performance to make it line up. A bit later, it can suddenly match the wrong beat. This is a sharp step in the grading, not a gentle fade.
- **Singing through a rest doesn't lower the marks today.** The grader may display the extra note but still give full rhythm and pitch. The class teacher needs to decide whether that should count against the student.
- **The strictness knob doesn't always change very short notes much.** At fast tempos, the actual timing allowance can stay almost the same even as the setting moves. The words next to the knob should describe what the grader really does.
- **One pitch boundary behaves as advertised.** At the setting that allows a whole semitone of error, exactly that much error still passes; a tiny bit more does not.
- **Soft notes can disappear, and the ear can grab an overtone.** Quiet first notes may be missed; a strong extra tone can make a correct note sound like the octave above or below.
- **Fast notes and computer hiccups can blur the phrase.** The grader takes little snapshots. If a note falls between snapshots—or the screen pauses—the written note can be missed even when a person heard it.
- **The room can join in.** A cue or nearby voice can affect timing or pitch. A cue-spill timing problem was reproduced; other room-bleed cases still need real-device examples before we call them common.
- **The saved music examples are too similar.** They mostly use one C-major exercise. Add different keys and ranges, rests, pickups, repeated notes, soft starts, and fast passages before trusting the grader on every classroom tune.

The safe next step is to turn each surviving issue into a repeatable listening test, try one small fix at a time, then compare both the existing fixture takes and a broader set of permissioned local recordings. Nothing in this list authorizes a code change by itself.

## Recording use

Today's class recordings have not been accessed, copied, or sent to Neon. No machine-learning model was trained. This audit used synthetic frames and the seven saved repository fixtures only. If the class recordings are used later, use them as a local validation set and keep the audio out of external model prompts.

## Vetting status

Scoring-fairness vetting is complete. The remaining work is turning the verified concerns into carefully scoped implementation proposals and validating them against more varied, permissioned musical examples. No code changes are authorized by this audit.
