'use strict';
/* Rehearsal Online Homework — Teacher Submission Review Modal (#hw-sub-modal).
   Exposes window.HWT_REVIEW.render(ctx) for web/hw-teacher.js.
   Renders the student's take the same way the student's grade card shows it: headline,
   audio player, score/note editor, integrity flags, and live Sight Reading or Score
   Practice notation with per-note grading marks. */

(function () {
  function renderSubModal(ctx) {
    const {
      S_STATE, API, QUICK_FEEDBACK_CHIPS,
      bindModalEvents, installEscListener, getSubModalNavInfo, pickCountedAttemptIndex,
      canWrite, canDeleteOrExport, formatDateTimeShort, formatDateShort, formatDuration, inputModeLabel,
    } = ctx;

    const sm = S_STATE.subModal;
    let el = document.getElementById('hw-sub-modal');
    if (!sm.open) {
      if (el) el.remove();
      return;
    }
    if (!el) {
      el = document.createElement('div');
      el.id = 'hw-sub-modal';
      document.body.appendChild(el);
    }
    bindModalEvents(el);
    installEscListener();

    const nav = getSubModalNavInfo();
    const prevScroll = el.querySelector('.hwt-modal-body')?.scrollTop || 0;
    const saveNextKey = /Mac|iPhone|iPad/i.test(navigator.platform || '') ? '⌘Enter' : 'Ctrl+Enter';

    function renderSubModalBodyHTML() {
      const sub = sm.attempts[sm.activeIdx];
      if (!sub) return `<div class="empty">No tries found for this student.</div>`;

      const policy = sm.assignment?.gradePolicy || 'best';
      const countedIdx = pickCountedAttemptIndex(sm.attempts, policy);
      const effective = sub.effectivePct != null ? sub.effectivePct : sub.overallPct;
      const writable = canWrite();
      const online = canDeleteOrExport();
      const pctTxt = effective != null ? `${Math.round(Number(effective))}%` : '';
      const firstName = String(sm.studentName || '').trim().split(/\s+/)[0] || 'the student';

      // Kept calm on purpose: the try buttons only show when there is more than one try,
      // and rarely used things (delete recording, unsubmit) live under "More options".
      return `
        ${sm.attempts.length > 1 ? `
          <div class="hwt-attempt-tabs" title="${policy === 'last' ? 'The last try (★) is the one that goes in the gradebook' : 'The best try (★) is the one that goes in the gradebook'}">
            ${sm.attempts.map((a, i) => `
              <button type="button" class="hwt-attempt-tab ${i === sm.activeIdx ? 'on' : ''}" data-hwt="sub-attempt" data-idx="${i}">
                Try ${Number(a.attemptNum || (i + 1))}${a.effectivePct != null ? ` · ${Math.round(Number(a.effectivePct))}%` : ''}${i === countedIdx ? ' ★' : ''}
              </button>
            `).join('')}
          </div>` : ''}

        ${renderSubAudioBoxHTML(sub, online)}

        <div class="hwt-score-row">
          <div>
            ${effective != null ? `<div class="hwt-score-big">${pctTxt}</div>` : '<b>Not scored yet</b>'}
            <div class="small muted">${sub.teacherOverridePct != null ? 'Your score' : effective != null ? 'Computer’s score' : 'Listen, then type a score'}${sub.gradedAt ? ` · saved ${esc(formatDateTimeShort(sub.gradedAt))}` : ''}</div>
          </div>
          <div class="hwt-score-edit">
            <label>
              <span>${effective != null ? 'Change to' : 'Score'}</span>
              <input type="number" min="0" max="100" step="1" placeholder="${effective != null ? Math.round(Number(effective)) : ''}" value="${esc(sm.overrideInput)}" data-hwt-input="sub-override" aria-label="Score from 0 to 100" ${writable ? '' : 'disabled'}>
              <span>%</span>
            </label>
            ${sub.teacherOverridePct != null ? `<button type="button" class="hwt-linkbtn" data-hwt="sub-clear-override" ${writable && !sm.busy ? '' : 'disabled'}>Use the computer’s score</button>` : ''}
          </div>
        </div>

        <div>
          <textarea class="hwt-note-box" rows="2" placeholder="Note to ${esc(firstName)} (optional)" aria-label="Note to the student (optional)" data-hwt-input="sub-comment" ${writable ? '' : 'disabled'}>${esc(sm.commentInput)}</textarea>
          <div class="hwt-chip-row">
            ${QUICK_FEEDBACK_CHIPS.map(txt => `<button type="button" class="hwt-fb-chip" data-hwt="sub-chip" data-text="${esc(txt)}" ${writable ? '' : 'disabled'}>${esc(txt)}</button>`).join('')}
          </div>
        </div>

        ${renderSubFlagsHTML(sub)}

        <details class="hwt-more-details">
          <summary>Score details</summary>
        <div class="hwt-metrics">
          <div class="hwt-metric">
            <span>Rhythm %</span>
            <strong>${sub.rhythmPct != null ? `${Math.round(Number(sub.rhythmPct))}%` : '—'}</strong>
          </div>
          <div class="hwt-metric">
            <span>Pitch %</span>
            <strong>${sub.pitchPct != null ? `${Math.round(Number(sub.pitchPct))}%` : 'N/A'}</strong>
          </div>
          <div class="hwt-metric">
            <span>Duration</span>
            <strong>${esc(formatDuration(sub.durationSec))}</strong>
            ${sub.expectedSec ? `<small>Expected ${esc(formatDuration(sub.expectedSec))}</small>` : ''}
          </div>
          <div class="hwt-metric">
            <span>Recorded with</span>
            <strong style="font-size:13px">${esc(inputModeLabel(sub.resultsJson?.inputMode || (sm.assignment?.type === 'audio' ? 'audio' : '')))}</strong>
            <small>${esc(formatDateTimeShort(sub.submittedAt))}</small>
          </div>
        </div>
        </details>

        ${renderSubVisualFeedbackHTML(sub)}

        <details class="hwt-more-details">
          <summary>More options</summary>
          <div class="hwt-more-list">
            ${sub.audioAvailable ? `
              <div class="row">
                <span class="small muted grow">${esc(sub.audioExpiresAt
                  ? `The recording deletes itself on ${formatDateShort(sub.audioExpiresAt)}.`
                  : 'The recording deletes itself after 90 days.')}</span>
                <button type="button" class="btn small danger" data-hwt="sub-delete-audio" ${online && !sm.busy ? '' : 'disabled'}>Delete recording now</button>
              </div>` : ''}
            <div class="row">
              <span class="small muted grow">Send this try back so the student can try again.</span>
              <button type="button" class="btn small danger" data-hwt="sub-delete" ${online && !sm.busy ? '' : 'disabled'}>${sm.attempts.length > 1 ? 'Unsubmit this try' : 'Unsubmit'}</button>
            </div>
            ${sm.attempts.length > 1 ? `
              <div class="row">
                <span class="small muted grow">Clear all ${sm.attempts.length} tries and reassign from scratch.</span>
                <button type="button" class="btn small danger" data-hwt="sub-delete-all" ${online && !sm.busy ? '' : 'disabled'}>Reassign (reset all tries)</button>
              </div>` : ''}
          </div>
        </details>
      `;
    }

    // The one main button, in the dialog's footer: "Save and next student" while more students
    // are waiting, otherwise "Save". Cmd/Ctrl+Enter does the same thing.
    function renderSubSaveButtonHTML() {
      const ok = canWrite() && !sm.busy;
      const act = nav?.hasNext ? 'sub-save-next' : 'sub-save-grade';
      const label = sm.busy ? 'Saving…' : nav?.hasNext ? 'Save and next student ›' : 'Save';
      return `<button type="button" class="btn primary hwt-save-main" data-hwt="${act}" title="${esc(saveNextKey)}" ${ok ? '' : 'disabled'}>${label}</button>`;
    }

    function renderSubAudioBoxHTML(sub, online) {
      if (!sub.audioAvailable) {
        const msg = sub.audioDeletedAt
          ? `The recording was deleted on ${formatDateShort(sub.audioDeletedAt)}. The score and notes are kept.`
          : (sub.resultsJson?.inputMode === 'tap'
            ? 'No recording: the student tapped instead of singing.'
            : 'No recording (it was deleted, or it was older than 90 days).');
        return `<div class="small muted">${esc(msg)}</div>`;
      }

      return `
        <div class="hwt-audio-row">
          ${sm.audioLoading ? `<div class="small muted grow">Loading the recording…</div>` :
            sm.audioError ? `<div class="small grow" style="color:var(--hwt-danger-fg)">${esc(sm.audioError)}</div>` :
            sm.audioUrl ? `<audio controls src="${esc(sm.audioUrl)}"></audio>` :
            `<div class="small muted grow">${online ? 'Recording ready.' : 'Recordings can’t play while offline.'}</div>`}
          <button type="button" class="btn small ${sm.audioRate === 0.75 ? 'on' : ''}" data-hwt="sub-rate" aria-pressed="${sm.audioRate === 0.75}" title="Play at 3/4 speed" ${sm.audioUrl ? '' : 'disabled'}>Slower</button>
        </div>
      `;
    }

    function renderSubFlagsHTML(sub) {
      const flags = Array.isArray(sub.integrityFlags) ? sub.integrityFlags : [];
      if (!flags.length) return '';
      const infoMap = API()?.INTEGRITY_FLAG_INFO || {};
      return `
        <div class="hwt-flag-box">
          <b style="font-size:13px">Heads up <span class="muted" style="font-weight:400">(only you can see this)</span></b>
          ${flags.map(f => {
            const info = infoMap[f] || { title: f, description: 'Flagged for teacher review.' };
            return `
              <div class="hwt-flag-item">
                <b>${esc(info.title)}</b> — ${esc(info.description)}
              </div>
            `;
          }).join('')}
        </div>
      `;
    }

    function subGradeInfo(sub) {
      const rj = sub?.resultsJson || {};
      const notes = Array.isArray(rj.notes) ? rj.notes : [];
      return { rj, notes, gradePitch: rj.expectsPitch !== false && sub?.pitchPct != null, tap: rj.inputMode === 'tap' };
    }

    // how one graded note is marked on the music (same rules as grade.js)
    function subMarkOf(n) {
      const pitchBad = !!n.pitch && n.pitch !== 'ok';
      const cls = n.status === 'missed' ? 'missed' : pitchBad ? 'pitch' : n.status === 'timing' ? 'timing' : 'ok';
      const cents = n.cents != null ? Math.round(Number(n.cents)) : null;
      const lbl = n.pitch === 'wrong' ? (n.sungAs ? String(n.sungAs).replace(/-?\d+$/, '') : cents != null ? `${cents > 0 ? '+' : ''}${cents}¢` : '')
        : n.pitch === 'octave' ? (n.octave > 0 ? 'oct ↑' : n.octave < 0 ? 'oct ↓' : 'oct')
          : n.pitch === 'none' ? '?' : n.joined ? 'joined' : '';
      return { cls, tcls: n.status === 'timing' ? 'timing' : 'ok', lbl, soft: !!n.joined && !pitchBad };
    }

    function renderSubVisualFeedbackHTML(sub) {
      const { rj, notes, gradePitch, tap } = subGradeInfo(sub);
      if (!notes.length) return '';

      const asgn = S_STATE.assignments.find(a => a.id === sm.assignmentId) || sm.assignment;
      const rPct = sub.rhythmPct != null ? Math.round(Number(sub.rhythmPct)) : 0;
      const pPct = sub.pitchPct != null ? Math.round(Number(sub.pitchPct)) : null;
      const heard = rj.heard != null ? Number(rj.heard) : notes.filter(n => n.status !== 'missed').length;
      const extra = Number(rj.extra || 0);
      const bits = [`${heard} ${tap ? 'tap' : 'note'}${heard === 1 ? '' : 's'} ${tap ? 'counted' : 'heard'}`];
      if (extra > 0) bits.push(`${extra} extra`);
      if (Math.abs(rj.driftCents ?? 0) >= 25) bits.push(`went ${Math.abs(rj.driftCents)}¢ ${rj.driftCents < 0 ? 'flat' : 'sharp'} by the end`);
      const range = rj.rangeLabel ? `Graded ${rj.partName ? `${rj.partName} · ` : ''}${rj.rangeLabel}` : '';

      const isSightMel = asgn?.type === 'sight' && asgn?.config?.srState?.mode !== 'rhythm';
      const srShowOn = sm.showSolfege != null ? sm.showSolfege : true;
      const srCntOn = sm.showCounts != null ? sm.showCounts : !!asgn?.config?.srState?.showCounts;

      const word = ms => ms > 0 ? `${ms} ms late` : ms < 0 ? `${-ms} ms early` : 'on time';
      const rows = notes.map(n => {
        const st = n.status === 'wrong' ? 'pitch' : n.status;
        const cents = n.cents != null ? Math.round(Number(n.cents)) : 0;
        const where = `bar ${n.bar}, note ${n.idx}${gradePitch && n.written != null && typeof grName === 'function' ? ` (${grName(n.written)})` : ''}`;
        const status = n.joined ? '✓ joined (try it again)' : st === 'timing' ? (n.errMs < 0 ? 'early' : 'late') : ({ ok: '✓ on time', missed: tap ? 'no tap' : 'not heard', pitch: 'pitch' }[st] || st);
        const timing = n.errMs == null ? '—' : word(Math.round(Number(n.errMs)));
        const pitch = !gradePitch ? '—'
          : n.pitch === 'ok' ? (Math.abs(cents) >= 40 ? `✓ ${Math.abs(cents)}¢ ${cents < 0 ? 'flat' : 'sharp'}` : '✓')
            : n.pitch === 'none' ? 'no clear pitch'
              : n.pitch === 'octave' ? `wrong octave${n.octave ? ` (${n.octave > 0 ? 'too high' : 'too low'})` : ''}`
                : n.pitch === 'wrong' ? (n.sungAs ? `heard ${String(n.sungAs).replace(/-?\d+$/, '')} (${cents > 0 ? '+' : ''}${cents}¢)` : `${cents > 0 ? '+' : ''}${cents}¢ off`) : '—';
        return `<tr class="gr-${esc(st)}"><td>${esc(where)}</td><td>${esc(status)}</td><td>${esc(timing)}</td>${gradePitch ? `<td>${esc(pitch)}</td>` : ''}</tr>`;
      }).join('');

      return `
        <div class="hwt-visual-feedback hwt-gr-review">
          <div class="row" style="justify-content:space-between;align-items:flex-start">
            <div class="gr-head">
              <b>Rhythm ${rPct}%</b>${gradePitch && pPct != null ? ` · <b>Pitch ${pPct}%</b>` : ''}
              ${range ? `<span class="gr-sub gr-range">${esc(range)}</span>` : ''}
              <span class="gr-sub">${esc(bits.join(' · '))}</span>
            </div>
            ${asgn?.type === 'sight' ? `
              <div class="row" style="gap:10px">
                ${isSightMel ? `<label class="chk small"><input type="checkbox" data-hwt-change="sub-show-solfege" ${srShowOn ? 'checked' : ''}><span>Solfege</span></label>` : ''}
                <label class="chk small"><input type="checkbox" data-hwt-change="sub-show-counts" ${srCntOn ? 'checked' : ''}><span>Counts</span></label>
              </div>
            ` : ''}
          </div>

          <div class="gr-legend"><span class="gr-sub">On the music:</span>
            <span><i class="gr-dot ok"></i>on time</span><span><i class="gr-dot timing"></i>early / late</span><span><i class="gr-dot missed"></i>${tap ? 'no tap' : 'not heard'}</span>${gradePitch ? '<span><i class="gr-dot pitch"></i>wrong pitch</span>' : ''}<span><i class="gr-dot extra"></i>extra</span>
          </div>

          <div class="hwt-gr-music" id="hwt-sub-visual-staff"></div>

          <details class="gr-details">
            <summary>What was graded</summary>
            <table class="gr-table"><thead><tr><th>Note</th><th>Result</th><th>Timing</th>${gradePitch ? '<th>Pitch</th>' : ''}</tr></thead><tbody>${rows}</tbody></table>
          </details>
        </div>
      `;
    }

    // Sight Reading: the same marks grade.js draws (grDrawMarks). Each graded note is found by bar and
    // note number, so a take that was stopped early still lines up.
    function applyStudentMarksToSightSvg(staffEl, tl, notes, q, extraAt) {
      const svg = staffEl?.querySelector('svg');
      const geo = tl?.geo;
      if (!svg || !geo?.measures?.length) return false;
      const atk = tl.filter(e => !e.rest && !e.tiedFrom);
      const exp = typeof grExpected === 'function' ? grExpected(tl) : [];
      const at = new Map(exp.map((e, i) => [`${e.bar}:${e.idx}`, i]));
      const pairs = notes.map((n, i) => {
        const k = at.get(`${n.bar}:${n.idx}`);
        const e = k != null ? atk[k] : (notes.length === atk.length ? atk[i] : null);
        return e ? [n, e] : null;
      }).filter(Boolean);
      if (!pairs.length) return false;

      const NS = 'http://www.w3.org/2000/svg';
      const mk = (tag, a, parent) => {
        const n = document.createElementNS(NS, tag);
        for (const k in a) n.setAttribute(k, a[k]);
        parent.appendChild(n);
        return n;
      };
      const M = geo.measures;
      const last = M[M.length - 1];
      const mAt = pos => M.find(m => pos >= m.t0 - 1e-6 && pos < m.t1 - 1e-6) || (pos < M[0].t0 ? M[0] : last);
      const xAt = (m, pos) => {
        const K = m.knots || [[m.t0, m.x0 + 16]];
        let i = 0;
        while (i < K.length - 2 && pos >= K[i + 1][0]) i++;
        const a = K[i], b = K[i + 1] || a;
        const f = b[0] > a[0] ? (pos - a[0]) / (b[0] - a[0]) : 0;
        return Math.max(m.x0 - 10, Math.min(m.x1 + 10, a[1] + f * (b[1] - a[1])));
      };
      let up = 0;
      for (const m of M) {
        for (const k of (m.knots || [])) {
          if (k[2] != null) up = Math.max(up, m.y0 + 18 - k[2]);
        }
      }
      const rise = Math.min(Math.max(up, 4), 30) + 10;
      const laneY = m => m.y0 + 18 - rise;

      const g = mk('g', { class: 'gr-ov' }, svg);
      for (const m of M) {
        mk('line', { x1: m.x0 + 6, x2: m.x1 - 6, y1: laneY(m), y2: laneY(m), class: 'gr-lane' }, g);
      }

      pairs.forEach(([n, e]) => {
        const m = mAt(e.t), x = xAt(m, e.t), y = laneY(m);
        const { cls, tcls, lbl, soft } = subMarkOf(n);
        if (e.el?.classList) {
          e.el.classList.add('gr-n-' + cls);
          const bh = e.el.getAttribute?.('data-bh');
          if (bh) document.getElementById(bh)?.classList.add('gr-n-' + cls);
        }
        mk('line', { x1: x, x2: x, y1: y - 6, y2: y + 6, class: 'gr-tick' }, g);
        if (cls === 'missed') {
          mk('circle', { cx: x, cy: e.y ?? (m.y0 + m.y1) / 2, r: 11, class: 'gr-ring' }, g);
          return;
        }
        const hp = e.t + (Number(n.errMs) || 0) / 1000 / q;
        const hm = hp > m.t0 - 0.75 && hp < m.t1 + 0.75 ? m : mAt(hp);
        const hx = xAt(hm, hp), hy = laneY(hm);
        if (hm === m && Math.abs(hx - x) > 1.5) {
          mk('line', { x1: x, x2: hx, y1: y, y2: y, class: 'gr-off ' + tcls }, g);
        }
        mk('circle', { cx: hx, cy: hy, r: 5, class: 'gr-dot ' + tcls }, g);
        if (lbl) mk('text', { x: hx, y: hy - 9, 'text-anchor': 'middle', class: 'gr-lbl' + (soft ? ' soft' : '') }, g).textContent = lbl;
      });
      // sounds that belong to no written note
      const total = last.t1;
      for (const p of extraAt || []) {
        if (!(p > -1 && p < total + 1)) continue;
        const m = mAt(p), x = xAt(m, p), y = laneY(m);
        mk('path', { d: `M${x - 4} ${y - 4}L${x + 4} ${y + 4}M${x + 4} ${y - 4}L${x - 4} ${y + 4}`, class: 'gr-extra' }, g);
      }
      return true;
    }

    // Score assignments: the real score (downloaded once per assignment), drawn by Score Practice with
    // its own grading marks. The graded part and notes are found by bar and note number.
    async function mountSubScore(box, asgn, sub) {
      const stillHere = () => box.isConnected && sm.open && sm.attempts[sm.activeIdx]?.id === sub.id;
      if (typeof mountScore !== 'function' || typeof SP_XML === 'undefined' || typeof spExpectedNotes !== 'function') return false;
      const fid = 'hwt-review-' + asgn.id;
      if (!SP_XML[fid]) {
        box.innerHTML = '<div class="small muted">Loading the score…</div>';
        const r = await API().downloadAssignmentScore(asgn.id);
        if (!r?.ok || !r.blob) {
          if (stillHere()) box.innerHTML = `<div class="small muted">${esc(r?.error || 'Could not load the score for this assignment.')}</div>`;
          return true;
        }
        const buf = await r.blob.arrayBuffer(), head = new Uint8Array(buf, 0, 2);
        SP_XML[fid] = head[0] === 0x50 && head[1] === 0x4b ? await spMxlToXml(buf) : new TextDecoder().decode(buf);   // "PK" = zipped .mxl
      }
      if (!stillHere()) return true;
      // one settings object per assignment, so a redraw of this window re-attaches the drawn score instantly
      const store = (sm.scoreSt ||= {});
      const st = store[fid] ||= { ...JSON.parse(JSON.stringify(asgn.config?.spState || {})), fileId: fid, name: asgn.scoreFilename || 'Score', loop: undefined };
      box.innerHTML = '<div class="score-host hwt-gr-score-host"></div>';
      const host = box.firstChild;
      // Score Practice opens only files in the file list: list this one just while it opens, hidden from the library
      const listed = !!S.files[fid];
      if (!listed) S.files[fid] = { name: st.name, mime: 'application/xml', size: SP_XML[fid].length, added: Date.now(), hiddenScore: true, derived: true };
      // the drawn score is re-used between attempts, but never the last attempt's marks
      if (SP_CACHE[fid]?.host) SP_CACHE[fid].host.__grResult = null;
      const ctl = mountScore(host, st, () => { }, fid);
      host.__grResult = null;
      for (let i = 0; i < 80 && !(ctl?.sc && ctl.osmd); i++) await new Promise(r => setTimeout(r, 125));
      if (!listed) delete S.files[fid];   // never kept in the teacher's own data
      if (S.scoreSettings) delete S.scoreSettings[fid];
      if (!ctl?.sc || !ctl.osmd || !stillHere()) return true;
      // a short score doesn't need the full box
      const musicH = host.querySelector('.sp-osmd svg')?.getBoundingClientRect().height;
      if (musicH) host.style.height = `${Math.round(Math.min(440, Math.max(180, musicH + 64)))}px`;

      const { rj, notes, gradePitch } = subGradeInfo(sub);
      const runAt = all => {
        outer: for (let k = 0; k + notes.length <= all.length; k++) {
          for (let i = 0; i < notes.length; i++) if (all[k + i].bar !== notes[i].bar || all[k + i].idx !== notes[i].idx) continue outer;
          return k;
        }
        return -1;
      };
      const lines = ctl.sc.lines.map((L, i) => i);
      if (rj.lineIdx != null && ctl.sc.lines[rj.lineIdx]) lines.unshift(rj.lineIdx);
      else {
        const want = String(rj.partName || sm.studentPart || '').toLowerCase();
        if (want) lines.sort((a, b) => (String(ctl.sc.lines[b].name || '').toLowerCase().includes(want) ? 1 : 0) - (String(ctl.sc.lines[a].name || '').toLowerCase().includes(want) ? 1 : 0));
      }
      let exp = null, lineIdx = null;
      for (const li of lines) {
        const all = spExpectedNotes(ctl, li, { a: 0, b: Infinity });
        const k = runAt(all);
        if (k >= 0) { exp = all.slice(k, k + notes.length); lineIdx = li; break; }
      }
      if (!exp) { ctl.drawGradeMarks?.(); return true; }   // the music shows without marks; the table below still lists every note
      const q = Number(rj.q) || 60 / (typeof spBpmAt === 'function' ? spBpmAt(ctl.sc, 0) : 100) / ((Number(st.tempo) || 100) / 100);
      const off = notes[0].t != null ? exp[0].t - Number(notes[0].t) : null;
      const res = {
        notes: notes.map(n => ({ ...n, match: n.status === 'missed' ? null : {} })),
        q, T0: 0, offsetSec: 0, diag: { heard: rj.heard ?? 1 },
        det: off == null ? [] : (rj.extraAt || []).map(p => ({ t: (Number(p) + off) * q })),
      };
      host.__grResult = { res, gradePitch, exp, lineIdx, fileId: fid, hidden: false, hist: [] };
      ctl.drawGradeMarks?.();
      // start the view at the graded measures
      const tick = host.querySelector('.sp-grov .gr-tick'), scroller = host.querySelector('.sp-score');
      if (tick && scroller) scroller.scrollTop = Math.max(0, Number(tick.getAttribute('y1')) - 60);
      return true;
    }

    function mountModalVisualStaff() {
      const sub = sm?.attempts?.[sm.activeIdx];
      const box = document.getElementById('hwt-sub-visual-staff');
      if (!box || !sub?.resultsJson?.notes?.length) return;
      const notes = sub.resultsJson.notes;
      const asgn = S_STATE.assignments.find(a => a.id === sm.assignmentId) || sm.assignment;
      const noMusic = msg => { box.innerHTML = `<div class="small muted">${esc(msg)}</div>`; };

      if (asgn?.type === 'score') {
        mountSubScore(box, asgn, sub).then(ok => { if (!ok) noMusic('The score can’t be shown here. Every note is listed below.'); })
          .catch(() => noMusic('The score can’t be shown here. Every note is listed below.'));
        return;
      }

      box.innerHTML = '<div class="sr-staff hwt-gr-staff"></div>';
      const staffEl = box.firstChild;
      if (asgn?.type === 'sight' && asgn?.config?.srState && typeof srDraw === 'function') {
        const srCopy = JSON.parse(JSON.stringify(asgn.config.srState));
        if (srCopy.ex && Array.isArray(srCopy.ex.rhythm)) srCopy.ex.rhythm = { rhythm: srCopy.ex.rhythm };   // older saved shape
        let view = srCopy;
        if (srCopy.mode === 'build' && typeof srBuildToView === 'function' && srCopy.build?.items?.length) {
          try { view = srBuildToView(srCopy); } catch { }
        }
        if ((view.mode === 'solfege' || view.mode === 'rhythm') && view.ex?.[view.mode]) {
          const isMel = view.mode !== 'rhythm';
          view.show = isMel ? (sm.showSolfege != null ? sm.showSolfege : true) : false;
          view.showCounts = sm.showCounts != null ? sm.showCounts : !!(view[view.mode]?.showCounts ?? view.showCounts);
          if (view[view.mode]) view[view.mode].showCounts = view.showCounts;
          const prevRhySys = typeof S !== 'undefined' && S?.settings ? S.settings.rhythmSystem : undefined;
          try {
            if (typeof S !== 'undefined' && S?.settings && asgn.config?.countingSystem) {
              S.settings.rhythmSystem = asgn.config.countingSystem;
            }
            staffEl.__zoom = 1;
            const tl = srDraw(staffEl, view);
            const o = view[view.mode] || {};
            const beatQ = typeof SR_METERS !== 'undefined' && SR_METERS[o.ts]?.[1] === 'compound' ? 1.5 : 1;
            const q = Number(sub.resultsJson.q) || 60 / (Number(o.tempo) || 80) / beatQ;
            applyStudentMarksToSightSvg(staffEl, tl, notes, q, sub.resultsJson.extraAt);
            return;   // the music shows even if a note can't be placed; the table below lists every note
          } catch {
            // drawn below as a plain message
          } finally {
            if (typeof S !== 'undefined' && S?.settings && prevRhySys !== undefined) {
              S.settings.rhythmSystem = prevRhySys;
            }
          }
        }
      }
      noMusic('The music for this assignment can’t be shown here. Every note is listed below.');
    }

    el.innerHTML = `
      <div class="hwt-modal-backdrop" data-hwt="sub-backdrop">
        <div class="hwt-modal" role="dialog" aria-modal="true" aria-label="Submission Review">
          <div class="hwt-modal-head">
            <div style="min-width:0">
              <h3>${esc(sm.studentName)}${sm.studentPart ? ` · ${esc(sm.studentPart)}` : ''}${(sm.studentIsTest || sm.attempts?.[0]?.studentIsTest) ? ` <span class="hwt-test-tag">Test</span>` : ''}</h3>
              <div class="small muted">${esc(sm.assignment?.title || 'Submission Review')}</div>
            </div>
            <div class="row hwt-sub-nav">
              ${nav.list.length > 1 ? `
                <button type="button" class="iconbtn" data-hwt="sub-prev-stu" ${nav.hasPrev ? '' : 'disabled'} title="Previous student (Alt+←)" aria-label="Previous student">‹</button>
                ${nav.label ? `<span class="hwt-nav-pos">${esc(nav.label)}</span>` : ''}
                <button type="button" class="iconbtn" data-hwt="sub-next-stu" ${nav.hasNext ? '' : 'disabled'} title="Next student (Alt+→)" aria-label="Next student">›</button>` : ''}
              <button type="button" class="iconbtn" data-hwt="sub-close" title="Close (Esc)" aria-label="Close">✕</button>
            </div>
          </div>

          <div class="hwt-modal-body">
            ${sm.loading ? `<div class="empty">Loading submission details…</div>` :
              sm.error ? `<div class="hwt-banner readonly">${esc(sm.error)}</div>` :
              renderSubModalBodyHTML()}
          </div>

          <div class="hwt-modal-foot">
            <button type="button" class="btn" data-hwt="sub-close">Close</button>
            ${sm.loading || sm.error || !sm.attempts?.[sm.activeIdx] ? '' : renderSubSaveButtonHTML()}
          </div>
        </div>
      </div>
    `;

    // Keep audio playbackRate in sync if audio element rendered
    const audioEl = el.querySelector('audio');
    if (audioEl) {
      try { audioEl.playbackRate = sm.audioRate || 1; } catch { }
    }
    if (!sm.loading && !sm.error) {
      mountModalVisualStaff();
    }
    const nextModalBody = el.querySelector('.hwt-modal-body');
    if (nextModalBody && prevScroll > 0) {
      nextModalBody.scrollTop = prevScroll;
    }
  }

  window.HWT_REVIEW = { render: renderSubModal };
})();
