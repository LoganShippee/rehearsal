// Run against a local web/ server with node tools/ui-tests/score-sections.mjs http://127.0.0.1:8936
import assert from 'node:assert/strict';
import { webkit } from 'playwright';
import { newPage, dismissModals } from './helpers.mjs';

const browser = await webkit.launch();
try {
  const { page, errors } = await newPage(browser);
  page.setDefaultTimeout(10000);
  await page.route('**/version.json', route => route.fulfill({ json: {} }));
  await page.goto(process.argv[2] + '/?demo=1', { waitUntil: 'networkidle' });
  await dismissModals(page);
  await page.evaluate(async () => {
    const file = await (await fetch('demo/ode-to-joy.musicxml')).blob();
    const fileId = await storeFile(new File([file], 'Test.musicxml'));
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;inset:0;z-index:10000;background:white';
    document.body.append(host);
    window.testCtl = mountScore(host, { fileId }, () => {}, 'sections-test');
  });
  await page.waitForFunction(() => testCtl.sc && testCtl.osmd && !testCtl.loadingVocals);
  await page.locator('[data-sp="sections"]').first().click();
  const result = await page.evaluate(async () => {
    const ctl = testCtl;
    const sc = ctl.sc;
    const take = (first, last, createdAt) => {
      const startBeat = sc.perf[first].start, endBeat = sc.perf[last].start + sc.perf[last].len;
      const rate = 16000;
      const samples = new Float32Array(Math.round(rate * spTimeBetweenQ(sc, startBeat, endBeat))).fill(.15);
      return { startBeat, endBeat, recordedBpm: spBpmAt(sc, startBeat), recordedTempoPct: 100,
        createdAt, startMeasure: first, endMeasure: last, sampleRate: rate, durationSec: samples.length / rate,
        wavBuf: spEncodeWav(samples, rate), audioBuffer: spToAudioBuffer(ac(), samples, rate) };
    };
    const { audioBuffer, ...old } = take(0, 1, 1);
    const key = spVocalKey(ctl, 0);
    await spVocalIdbDo('readwrite', store => store.put(old, key));
    await spLoadVocalRecs(ctl);
    const legacy = ctl.vocalRecs[0].takes.length;
    spSetTakes(ctl, 0, [...ctl.vocalRecs[0].takes, take(3, 4, 2), take(0, 1, 3)]);
    await SP_VOCAL_WRITES.get(key);
    const overlap = spTakeGroup([take(0, 4, 4), take(1, 2, 5)], sc);
    return [legacy, overlap.segments.map(s => s.rec.createdAt), spVocalAt(ctl, 0, sc.perf[2].start) === undefined];
  });
  assert.deepEqual(result, [1, [4, 5, 4], true]);
  await page.locator('.ss-takes-badge').click();
  assert.equal(await page.locator('.ss-takes-pop .ss-take').count(), 2);
  await page.locator('[data-section="use"]').click();
  await page.locator('.ss-clip').first().click();
  assert.deepEqual(await page.evaluate(() => [testCtl.st.loop.a, testCtl.st.loop.b]), [0, 1]);
  assert.deepEqual(await page.evaluate(async () => {
    const ctl = testCtl;
    await SP_VOCAL_WRITES.get(spVocalKey(ctl, 0));
    SP_VOCAL_MEM.clear();
    const project = await spProjectData(ctl);
    const fileId = await spRestoreProject(JSON.parse(JSON.stringify(project)));
    const restored = { sc: ctl.sc, st: { fileId, parts: {} } };
    await spLoadVocalRecs(restored);
    const group = restored.vocalRecs[0];
    return [fileId !== ctl.st.fileId, group.takes.length, group.segments.map(s => s.rec.createdAt)];
  }), [true, 3, [1, 2]]);
  await page.locator('[data-section="listen"]').click();
  await page.waitForFunction(() => testCtl.playing && testCtl.vocalNodes.length === 1);
  await page.locator('[data-section="listen"]').click();
  // Sync is required before recording, and the bar says so in plain sight (a tooltip never shows on touchscreens)
  assert.equal(await page.locator('[data-section="record"]').isDisabled(), true);
  assert.equal(await page.locator('.ss-sync-hint').isVisible(), true);
  const host = page.locator('.sp-root').first();
  const knownSync = await page.evaluate(() => {
    const rate = 48000, actual = .154, clicks = [.45, 1.28, 2.16];
    const raw = new Float32Array(rate * 3);
    for (let i = 0; i < raw.length; i++) {
      // Simulate low-frequency classroom HVAC rumble (~90 Hz)
      raw[i] = .06 * Math.sin(2 * Math.PI * 90 * i / rate);
    }
    for (const click of clicks) {
      const j = Math.round((click + actual) * rate);
      for (let i = 0; i < .022 * rate; i++) {
        raw[j + i] += .2 * Math.sin(2 * Math.PI * SP_SYNC_PITCH * i / rate) * Math.exp(-i / 400);
      }
    }
    const marks = Array.from({ length: 120 }, (_, i) => {
      const end = (i + 1) * 1024;
      return [end, end / rate + Math.sin(i) * .004];
    });
    const marksWithDrop = marks.map(([s, t], i) => [s, t + (i >= 90 ? .08 : 0)]);
    const measured = spMeasureRecordingOffset(raw, marks, rate, clicks);
    const aligned = spAlignVocal(raw, marksWithDrop, rate, .35, 1.8, measured);
    const firstAttack = aligned.findIndex(v => Math.abs(v) > .14) / rate;
    const silent = spMeasureRecordingOffset(new Float32Array(raw.length), marks, rate, clicks);
    const hum = Float32Array.from(raw, (_, i) => .1 * Math.sin(2 * Math.PI * SP_SYNC_PITCH * i / rate));
    const continuous = spMeasureRecordingOffset(hum, marks, rate, clicks);
    return { measured, firstAttack, silent, continuous };
  });
  assert.ok(Math.abs(knownSync.measured - .154) < .006, JSON.stringify(knownSync));
  assert.ok(Math.abs(knownSync.firstAttack - .1) < .008, JSON.stringify(knownSync));
  assert.equal(knownSync.silent, null);
  assert.equal(knownSync.continuous, null);
  // Audio sync popover opens cleanly; Headphones Escape cancels cleanly, and 8 Space taps compute a valid offset
  await host.locator('[data-section="sync-toggle"]').click();
  assert.equal(await page.getByRole('button', { name: 'Headphones', exact: true }).isVisible(), true);
  await page.getByRole('button', { name: 'Headphones', exact: true }).click();
  await page.locator('#av-cal').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#av-cal').waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => SP_SYNC_BUSY), false);
  const tapSync = await page.evaluate(async () => {
    const c = ac();
    const beat = 0.12, lead = 4, n = 8;
    const p = spTapSyncRecording({ beatSec: beat });
    const tStart = c.currentTime;
    const t0 = tStart + Math.min(0.6, beat * 0.9);
    const timers = [];
    for (let i = 0; i < n; i++) {
      const target = t0 + (lead + i) * beat + 0.04;
      const fire = () => {
        if (c.currentTime >= target - 0.005) {
          document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true, cancelable: true }));
        } else {
          timers.push(setTimeout(fire, Math.max(4, (target - c.currentTime) * 1000)));
        }
      };
      timers.push(setTimeout(fire, Math.max(0, (target - c.currentTime) * 1000)));
    }
    const res = await p;
    timers.forEach(clearTimeout);
    return { res, busy: SP_SYNC_BUSY };
  });
  assert.equal(tapSync.busy, false, JSON.stringify(tapSync));
  assert.ok(tapSync.res && typeof tapSync.res.offset === 'number' && tapSync.res.offset > 0, JSON.stringify(tapSync));
  assert.equal(typeof tapSync.res.tapMs, 'number', JSON.stringify(tapSync));
  assert.equal(typeof tapSync.res.micMs, 'number', JSON.stringify(tapSync));
  await page.evaluate(() => spSetRecordingOffset(''));
  // Audio sync popover calibrates, tests alignment, and commits typed offsets immediately (macOS WebKit fix)
  await page.evaluate(() => {
    const c = ac(), output = c.createMediaStreamDestination(), delay = c.createDelay();
    delay.delayTime.value = .14;
    musicOut(c).connect(delay).connect(output);
    window.grMic = async () => ({ stream: output.stream, ready: true, c });
  });
  await host.locator('[data-section="sync-toggle"]').click();
  await page.getByRole('button', { name: 'No headphones' }).click();
  const offsetControl = page.getByRole('spinbutton', { name: 'Recording offset' });
  await page.waitForFunction(() => Number(document.querySelector('[data-section=offset]')?.value) >= 125);
  const measuredMs = Number(await offsetControl.inputValue());
  assert.ok(measuredMs < 255);
  await page.getByRole('button', { name: 'Test' }).click();
  await page.getByRole('button', { name: 'Test' }).and(page.locator('button:enabled')).waitFor();
  // Typing an offset commits immediately without needing Tab (macOS WebKit fix)
  await offsetControl.fill('183');
  assert.equal(await page.evaluate(() => spRecordingOffset()), .183);
  await offsetControl.fill(String(measuredMs));
  assert.equal(await page.locator('[data-section="record"]').isDisabled(), false);
  assert.equal(await page.locator('.ss-sync-hint').isVisible(), false);

  await page.locator('[data-section="record"]').click();
  await page.locator('.sp-recmenu').waitFor();
  await page.evaluate(() => {
    const c = ac(), output = c.createMediaStreamDestination();
    const oscillator = c.createOscillator();
    const gain = c.createGain();
    gain.gain.value = .18;
    oscillator.connect(gain).connect(output);
    oscillator.start();
    window.grMic = async () => ({ stream: output.stream, ready: true, c });
  });
  await page.locator('[data-sp="recgo"][data-hp="0"]').click();
  await page.waitForFunction(() => SP_VREC.on && SP_VREC.c.currentTime > SP_VREC.T0 + .4);
  // Note-by-note live recording highlight appears during recording
  assert.ok(await page.locator('.sp-rec-live').count() > 0);
  // Top mic meter and live pitch trace are removed
  assert.equal(await page.locator('.ss-input, .ss-pitch-trace').count(), 0);
  await page.locator('[data-section="record"]').click();
  await page.waitForFunction(() => testCtl.vocalRecs[0].takes.length === 4 && !testCtl.vocalRecs[0].saving);
  assert.equal(await page.locator('.sp-rec-live').count(), 0);
  assert.deepEqual(await page.evaluate(() => {
    const rec = testCtl.vocalRecs[0].takes.at(-1);
    return [rec.startMeasure, rec.endMeasure, Math.ceil(spTakeSpan(testCtl.sc, rec).end) - 1, rec.durationSec > .15, rec.audioBuffer.getChannelData(0).some(x => Math.abs(x) > .01)];
  }), [0, 1, 0, true, true]);
  // Short redo take on 1–2 shows its own recorded span (m. 1) on the timeline.
  assert.match(await page.locator('.ss-clip .ss-clip-lbl').first().textContent(), /^1/);

  await page.locator('[data-sp="project"]').first().click();
  const download = page.waitForEvent('download');
  await page.locator('[data-section="save"]').click();
  const backup = await download;
  assert.match(backup.suggestedFilename(), /rehearsal.json$/);
  const picker = page.waitForEvent('filechooser');
  await page.locator('[data-section="open"]').click();
  await (await picker).setFiles(await backup.path());
  await page.waitForFunction(() => {
    const ctl = document.querySelector('.sp-root')?.__spCtl;
    return ctl !== testCtl && ctl?.vocalRecs[0]?.takes.length === 4;
  });
  await page.locator('[data-sp="sections"]').first().click();
  await page.locator('.ss-clip[data-a="3"]').click();
  page.once('dialog', dialog => dialog.accept());
  await page.locator('.ss-clip-box:has(.ss-clip[data-a="3"]) .ss-delete').click();
  assert.deepEqual(await page.evaluate(async () => {
    const ctl = document.querySelector('.sp-root').__spCtl;
    const key = spVocalKey(ctl, 0);
    await SP_VOCAL_WRITES.get(key);
    SP_VOCAL_MEM.delete(key);
    await spLoadVocalRecs(ctl);
    const ids = ctl.vocalRecs[0].takes.map(t => t.createdAt);
    return [ids.length, ids.includes(2)];
  }), [3, false]);
  // Verify aligned recording with 140ms delay and playhead staying inside measure 1 during capture tail
  await page.evaluate(() => {
    const c = ac(), output = c.createMediaStreamDestination(), delay = c.createDelay();
    delay.delayTime.value = .14;
    musicOut(c).connect(delay).connect(output);
    window.grMic = async () => ({ stream: output.stream, ready: true, c });
  });
  await host.locator('.ss-ruler [data-a="0"]').click();
  await host.locator('[data-section="record"]').click();
  await host.locator('[data-sp="recgo"][data-hp="0"]').click();
  await page.waitForFunction(() => SP_VREC.on && SP_VREC.T0 > 0);
  await page.evaluate(() => {
    const { c, T0, endT, ctl } = SP_VREC;
    const original = ctl.drawPlayhead;
    window.tailFrames = [];
    window.tailXs = [];
    ctl.drawPlayhead = (time, inCount, rangeEnd) => {
      original(time, inCount, rangeEnd);
      if (SP_VREC.on && spHeardTime(c) >= endT) {
        window.tailFrames.push(time - endT);
        const ph = ctl.root.querySelector('.sp-ph');
        const m = ph?.style.transform.match(/translate\(([^p]+)px/);
        if (m) window.tailXs.push(Number(m[1]));
      }
    };
    const tone = c.createOscillator(), gain = c.createGain();
    gain.gain.value = .2;
    tone.connect(gain).connect(musicOut(c));
    tone.start(T0 + .22);
    tone.stop(T0 + .29);
  });
  await page.waitForFunction(() => !SP_VREC.on && document.querySelector('.sp-root').__spCtl.vocalRecs[0].takes.length === 4);
  const recorded = await page.evaluate(() => {
    const ctl = document.querySelector('.sp-root').__spCtl;
    const take = ctl.vocalRecs[0].takes.at(-1);
    const attack = take.audioBuffer.getChannelData(0).findIndex(v => Math.abs(v) > .06) / take.sampleRate;
    const m0End = ctl.beatX(ctl.sc.perf[0].start + ctl.sc.perf[0].len, ctl.sc.perf[0].start + ctl.sc.perf[0].len).r;
    return { attack, tailFrames, tailXs, maxAllowedX: m0End.x + m0End.w };
  });
  assert.ok(Math.abs(recorded.attack - .22) < .045, JSON.stringify(recorded));
  assert.ok(recorded.tailFrames.length > 1 && recorded.tailFrames.every(t => t < 0 && t > -.001), JSON.stringify(recorded));
  assert.ok(recorded.tailXs.length > 1 && recorded.tailXs.every(x => x <= recorded.maxAllowedX), JSON.stringify(recorded));
  // Deleting all takes clears "Saved on this device" and resets part source to midi
  const afterClear = await page.evaluate(async () => {
    const ctl = document.querySelector('.sp-root').__spCtl;
    const key = spVocalKey(ctl, 0);
    while (ctl.vocalRecs[0]?.takes?.length) {
      const takes = ctl.vocalRecs[0].takes.slice();
      const [removed] = takes.splice(0, 1);
      spSetTakes(ctl, 0, takes, removed.createdAt);
      await SP_VOCAL_WRITES.get(key);
    }
    return [ctl.vocalRecs[0] === undefined, ctl.st.parts[0]?.source, ctl.root.querySelector('.sp-sections [role=status]')?.textContent];
  });
  assert.deepEqual(afterClear, [true, 'midi', '']);
  const seedTakes = async takes => page.evaluate(async ranges => {
    const ctl = document.querySelector('.sp-root').__spCtl;
    const sc = ctl.sc;
    const recordings = ranges.map(([first, last, createdAt]) => {
      const startBeat = sc.perf[first].start, endBeat = sc.perf[last].start + sc.perf[last].len;
      const rate = 16000;
      const samples = new Float32Array(Math.round(rate * spTimeBetweenQ(sc, startBeat, endBeat))).fill(.1);
      return { startBeat, endBeat, recordedBpm: spBpmAt(sc, startBeat), recordedTempoPct: 100,
        createdAt, startMeasure: first, endMeasure: last, sampleRate: rate, durationSec: samples.length / rate,
        wavBuf: spEncodeWav(samples, rate), audioBuffer: spToAudioBuffer(ac(), samples, rate) };
    });
    spSetTakes(ctl, 0, recordings);
    await SP_VOCAL_WRITES.get(spVocalKey(ctl, 0));
  }, takes);
  const takesTrack = host.locator('.ss-track');
  const trackHeight = () => takesTrack.evaluate(el => el.clientHeight);
  assert.equal(await trackHeight(), 92);
  await seedTakes([[0, 3, 100], [1, 2, 101]]);
  assert.equal(await trackHeight(), 92);
  const big = host.locator('.ss-clip-box:has(.ss-clip[data-a="0"][data-b="3"])');
  const small = host.locator('.ss-clip-box:has(.ss-clip[data-a="1"][data-b="2"])');
  const center = async locator => {
    const box = await locator.boundingBox();
    assert.ok(box);
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const checkTakes = async bigFirst => {
    assert.ok(await big.isVisible() && await small.isVisible());
    assert.equal(await host.locator('.ss-takes-badge').count(), 0);
    const spans = clip => clip.locator('.ss-clip-heard').evaluateAll(els =>
      els.map(el => [parseFloat(el.style.left), parseFloat(el.style.width)]));
    assert.deepEqual(await spans(big), bigFirst ? [[0, 100]] : [[0, 25], [75, 25]]);
    assert.deepEqual(await spans(small), bigFirst ? [] : [[0, 100]]);
    assert.deepEqual(await page.evaluate(() => {
      const ctl = document.querySelector('.sp-root').__spCtl;
      const beat = ctl.sc.perf.slice(0, 5).map(m => m.start);
      return ctl.vocalRecs[0].segments.map(s => [s.rec.createdAt, beat.indexOf(s.start), beat.indexOf(s.end)]);
    }), bigFirst ? [[100, 0, 4]] : [[100, 0, 1], [101, 1, 3], [100, 3, 4]]);
    assert.equal((await center(big)).y < (await center(small)).y, bigFirst);
  };
  const dragTake = async (clip, destination, edge) => {
    const start = await center(clip.locator('.ss-clip-grip'));
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(destination.x, destination.y, { steps: 8 });
    assert.ok(await big.isVisible() && await small.isVisible());
    assert.equal(await host.locator('.ss-lane[data-drop]').getAttribute('data-drop'), edge);
    await page.mouse.up();
    assert.equal(await host.locator('.ss-lane[data-drop]').count(), 0);
  };
  const selection = () => page.evaluate(() => {
    const { loop } = document.querySelector('.sp-root').__spCtl.st;
    return [loop.a, loop.b, loop.on];
  });
  const priorSelection = await selection();
  await checkTakes(false);
  await dragTake(big, await center(small), 'top');
  await checkTakes(true);
  await dragTake(small, await center(big), 'top');
  await checkTakes(false);
  const track = await takesTrack.boundingBox();
  await dragTake(small, { x: track.x + track.width / 2, y: track.y + track.height + 8 }, 'bottom');
  await checkTakes(true);
  await dragTake(big, await center(small), 'bottom');
  await checkTakes(false);
  assert.deepEqual(await selection(), priorSelection);
  // Verify the priority and both takes survive a reload from IndexedDB.
  await page.evaluate(async () => {
    const ctl = document.querySelector('.sp-root').__spCtl;
    const key = spVocalKey(ctl, 0);
    await SP_VOCAL_WRITES.get(key);
    SP_VOCAL_MEM.delete(key);
    await spLoadVocalRecs(ctl);
  });
  await checkTakes(false);
  await page.evaluate(async () => {
    const ctl = document.querySelector('.sp-root').__spCtl;
    for (const id of [100, 101]) {
      spSetTakes(ctl, 0, ctl.vocalRecs[0].takes.filter(rec => rec.createdAt !== id), id);
      await SP_VOCAL_WRITES.get(spVocalKey(ctl, 0));
    }
  });
  // Two overlapping active takes (1–3 and 2–4) render on 2 separate lanes.
  await seedTakes([[0, 2, 102], [1, 3, 103]]);
  const overlapLanes = await page.evaluate(async () => {
    const ctl = document.querySelector('.sp-root').__spCtl;
    await SP_VOCAL_WRITES.get(spVocalKey(ctl, 0));
    ctl.drawSections();
    const boxes = [...ctl.root.querySelectorAll('.ss-clip-box')];
    const lanesHeight = ctl.root.querySelector('.ss-lanes')?.style.height;
    const labels = boxes.map(b => b.querySelector('.ss-clip-lbl')?.textContent);
    const heardWidths = boxes.map(b => parseFloat(b.querySelector('.ss-clip-heard')?.style.width || '0'));
    spSetTakes(ctl, 0, []);
    await SP_VOCAL_WRITES.get(spVocalKey(ctl, 0));
    return { count: boxes.length, lanesHeight, labels, heardWidths };
  });
  assert.equal(overlapLanes.count, 2, JSON.stringify(overlapLanes));
  assert.equal(overlapLanes.lanesHeight, '56px', JSON.stringify(overlapLanes));
  assert.deepEqual(overlapLanes.labels, ['2–4', '1–3'], JSON.stringify(overlapLanes));
  assert.equal(overlapLanes.heardWidths[0], 100, JSON.stringify(overlapLanes));
  assert.ok(overlapLanes.heardWidths[1] > 0 && overlapLanes.heardWidths[1] < 100, JSON.stringify(overlapLanes));
  assert.equal(await trackHeight(), 92);
  await seedTakes([[0, 3, 104], [1, 2, 105], [0, 2, 106], [1, 3, 107], [2, 3, 108]]);
  assert.equal(await host.locator('.ss-lane').count(), 5);
  assert.equal(await trackHeight(), 92);
  assert.ok(await takesTrack.evaluate(el => el.scrollHeight > el.clientHeight && el.offsetWidth - el.clientWidth === 10));
  const handle = host.getByRole('separator', { name: 'Resize recording tracks' });
  const grip = await center(handle);
  const beforeResize = await selection();
  await page.mouse.move(grip.x, grip.y);
  await page.mouse.down();
  await page.mouse.move(grip.x + 25, grip.y + 28, { steps: 8 });
  await page.mouse.up();
  assert.equal(await trackHeight(), 120);
  assert.deepEqual(await selection(), beforeResize);
  await page.evaluate(() => document.querySelector('.sp-root').__spCtl.drawSections());
  assert.equal(await trackHeight(), 120);
  const scrollTop = await takesTrack.evaluate(async el => {
    el.lastElementChild.lastElementChild.scrollIntoView({ block: 'end' });
    await new Promise(requestAnimationFrame);
    return el.scrollTop;
  });
  assert.equal(scrollTop, 20);
  await dragTake(big, await center(small), 'top');
  await page.waitForFunction(top => document.querySelector('.ss-track').scrollTop === top, scrollTop);
  assert.equal(await trackHeight(), 120);
  assert.ok((await center(big)).y < (await center(small)).y);
  await handle.press('Home');
  assert.equal(await trackHeight(), 56);
  await seedTakes([]);
  // Loop label stays 'Loop'; selectTo(2, true) in Recordings turns loop on (orange), selectTo(0, false) turns it off (blue).
  const selStates = await page.evaluate(() => {
    const ctl = document.querySelector('.sp-root').__spCtl;
    const sel = ctl.root.querySelector('.sp-sel');
    const lbl = ctl.root.querySelector('.sp-looplbl');
    ctl.selectTo(0, false);
    const singleOpenOff = sel.classList.contains('off');
    const lblOpenSingle = lbl?.textContent;
    ctl.selectTo(2, true);
    const multiOpenOn = ctl.st.loop.on && !sel.classList.contains('off');
    const lblOpenMulti = lbl?.textContent;
    ctl.selectTo(0, false);
    const singleOpenResetOff = !ctl.st.loop.on && sel.classList.contains('off');
    ctl.toggleSections('');
    const closedOff = sel.classList.contains('off');
    const lblClosed = lbl?.textContent;
    ctl.toggleSections('sections');
    const lblReopen = lbl?.textContent;
    return [singleOpenOff, multiOpenOn, singleOpenResetOff, closedOff, lblOpenSingle, lblOpenMulti, lblClosed, lblReopen];
  });
  assert.deepEqual(selStates, [true, true, true, true, 'Loop', 'Loop', 'Loop', 'Loop']);
  // New scores default to Sideways ('h') layout; switching to Down ('v') auto-scrolls without hiding lyrics.
  const scrollCheck = await page.evaluate(() => {
    const ctl = document.querySelector('.sp-root').__spCtl;
    const defaultLayout = ctl.st.layout;
    ctl.st.layout = 'v';
    ctl.osmd.setOptions({ renderSingleHorizontalStaffline: false });
    ctl.lastW = 0;
    ctl.relayout();
    const scEl = ctl.root.querySelector('.sp-score');
    const sys0Top = ctl.beatX(0).r.sysTop;
    const m = ctl.sc.perf.findIndex(p => ctl.beatX(p.start).r.sysTop > sys0Top + 40);
    if (m < 0) return { defaultLayout, found: false };
    scEl.style.maxHeight = '220px';
    scEl.scrollTop = 0;
    const q = ctl.sc.perf[m].start;
    ctl.marks = [{ t: 0, q, hold: true }];
    ctl.drawPlayhead(0, false);
    const r = ctl.beatX(q).r;
    const result = {
      defaultLayout,
      found: true,
      clearTop: r.clearTop,
      clearBot: r.clearBot,
      scrollTop: scEl.scrollTop,
      clientHeight: scEl.clientHeight
    };
    scEl.style.maxHeight = '';
    return result;
  });
  assert.equal(scrollCheck.defaultLayout, 'h', JSON.stringify(scrollCheck));
  assert.equal(scrollCheck.found, true, JSON.stringify(scrollCheck));
  if (scrollCheck.clearBot - scrollCheck.clearTop > scrollCheck.clientHeight) {
    assert.ok(scrollCheck.clearTop - scrollCheck.scrollTop <= 35 && scrollCheck.clearTop >= scrollCheck.scrollTop - 35, JSON.stringify(scrollCheck));
  } else {
    assert.ok(scrollCheck.clearBot <= scrollCheck.scrollTop + scrollCheck.clientHeight, JSON.stringify(scrollCheck));
  }
  await page.evaluate(() => {
    // Extend the ruler with synthetic measures to exercise the same layout at song scale.
    const ctl = document.querySelector('.sp-root').__spCtl;
    ctl.sc.measures = Array.from({ length: 128 }, (_, i) => ({ num: i + 1 }));
    ctl.drawSections();
  });
  assert.equal(await host.locator('.ss-ruler button').count(), 8);
  await host.getByRole('combobox', { name: 'Timeline zoom' }).selectOption('16');
  await host.getByRole('button', { name: 'Next measures' }).click();
  assert.equal(await host.locator('.ss-ruler button').first().textContent(), '17');
  assert.equal(await host.locator('.ss-ruler button').count(), 8);
  assert.deepEqual(errors, []);
  console.log('Vocal sections, take track resize and scrolling, drag priority, overlap, gaps, playback, legacy storage and project restore passed.');
} finally { await browser.close(); }
