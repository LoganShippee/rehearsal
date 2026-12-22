'use strict';
/* Rehearsal Scan & Fix — Review screen layout helpers.
   Self-contained helpers for flag-count labels, auto-fix disambiguation,
   popover/menu clamping, and loop-free pane resize observation. */

(function () {
  function sfNormalizeFixAction(label, lowercaseLead) {
    let text = String(label || '').trim();
    text = text.replace(/\s+to finish measure\.?$/i, '');
    if (lowercaseLead && /^(Add|Remove|Change|Fill|Merge|Mark|Shift)\b/.test(text)) {
      text = text.charAt(0).toLowerCase() + text.slice(1);
    }
    return text;
  }

  function sfGlobalStaffNumber(model, partIndex, staff) {
    const parts = model?.parts || [];
    let count = 0;
    for (let pi = 0; pi < parts.length; pi++) {
      const ns = Math.max(1, parts[pi]?.staves || 1);
      if (pi === partIndex) return count + Math.max(1, Math.min(ns, Number(staff) || 1));
      count += ns;
    }
    return Math.max(1, Number(staff) || 1);
  }

  function sfAutoFixTargetLabel(model, suggestion) {
    const pi = Number(suggestion?.partIndex) || 0;
    const part = model?.parts?.[pi] || null;
    let staff = Number(suggestion?.staff) || 0;
    if (!staff && suggestion?.entryId && typeof sfFindEntry === 'function' && model) {
      staff = Number(sfFindEntry(model, suggestion.entryId)?.entry?.staff) || 0;
    }
    if (!staff) staff = 1;
    const rawName = String(part?.name || '').trim();
    const isGeneric = !rawName || /^part\s*\d+$/i.test(rawName) || /^p\d+$/i.test(rawName);
    if (!isGeneric) {
      if ((part?.staves || 1) > 1) {
        const sub = staff === 2 ? 'Bass' : (staff === 1 ? 'Treble' : `Staff ${staff}`);
        return `${rawName} (${sub})`;
      }
      return rawName;
    }
    return `Staff ${sfGlobalStaffNumber(model, pi, staff)}`;
  }

  function sfFormatAutoFixLabels(model, suggestions) {
    if (!Array.isArray(suggestions) || !suggestions.length) return [];
    if (suggestions.length === 1) {
      const lbl = String(suggestions[0]?.label || 'Apply fix').trim();
      return [`Auto-fix: ${lbl}`];
    }
    const baseTargets = suggestions.map(s => sfAutoFixTargetLabel(model, s));
    const targetCounts = new Map();
    for (const t of baseTargets) targetCounts.set(t, (targetCounts.get(t) || 0) + 1);

    return suggestions.map((s, idx) => {
      let target = baseTargets[idx];
      if ((targetCounts.get(target) || 0) > 1 && s?.voice != null && String(s.voice).trim() !== '') {
        const sameTargetVoices = new Set(
          suggestions
            .filter((_, j) => baseTargets[j] === target)
            .map(item => String(item?.voice || '1'))
        );
        if (sameTargetVoices.size > 1) {
          target = `${target} V${String(s.voice).trim()}`;
        }
      }
      const action = sfNormalizeFixAction(s?.label || 'fix rhythm', true);
      return `${target}: ${action}`;
    });
  }

  function sfFormatFlagCountLabel(unresolvedCount, totalCount) {
    const unresolved = Math.max(0, Number(unresolvedCount) || 0);
    const total = Math.max(0, Number(totalCount) || 0);
    if (total === 0) {
      return {
        text: '0 flags',
        title: 'No flagged measures in this score'
      };
    }
    if (unresolved === 0) {
      return {
        text: `All ${total} checked`,
        title: 'All flagged measures checked — open flag details'
      };
    }
    const plural = unresolved === 1 ? '' : 's';
    return {
      text: `${unresolved} flag${plural} left`,
      title: `${unresolved} of ${total} flagged measure${total === 1 ? '' : 's'} need review — open flag details`
    };
  }

  function sfClampPopoverPosition(rootRect, anchorRect, popWidth, popHeight, pad = 8, gap = 6) {
    const rw = Math.max(0, Number(rootRect?.width) || 0);
    const rh = Math.max(0, Number(rootRect?.height) || 0);
    const rl = Number(rootRect?.left) || 0;
    const rt = Number(rootRect?.top) || 0;
    const al = Number(anchorRect?.left) || rl;
    const at = Number(anchorRect?.top) || rt;
    const ab = Number(anchorRect?.bottom) || at;
    const pw = Math.max(0, Number(popWidth) || 0);
    const ph = Math.max(0, Number(popHeight) || 0);

    const belowTop = ab - rt + gap;
    const aboveTop = at - rt - ph - gap;
    let top = belowTop;
    if (belowTop + ph > rh - pad) {
      if (aboveTop >= pad) top = aboveTop;
      else top = Math.max(pad, rh - ph - pad);
    }
    top = Math.max(pad, top);

    const rawLeft = al - rl;
    const maxLeft = Math.max(pad, rw - pw - pad);
    const left = Math.max(pad, Math.min(maxLeft, rawLeft));

    return { top: Math.round(top), left: Math.round(left) };
  }

  function sfPositionMenuPopover(menuEl, barEl) {
    if (!menuEl || !menuEl.open) return;
    const pop = menuEl.querySelector(':scope > .sf-edit-pop');
    const summary = menuEl.querySelector(':scope > summary');
    const container = barEl || menuEl.closest('.sf-bar');
    if (!pop || !summary || !container) return;
    pop.style.left = '';
    pop.style.right = 'auto';
    const barRect = container.getBoundingClientRect();
    const sumRect = summary.getBoundingClientRect();
    const popRect = pop.getBoundingClientRect();
    const pad = 6;
    const rawLeft = sumRect.left - barRect.left;
    const maxLeft = Math.max(pad, barRect.width - (popRect.width || 0) - pad);
    const left = Math.max(pad, Math.min(maxLeft, rawLeft));
    pop.style.left = `${Math.round(left)}px`;
    pop.style.right = 'auto';
  }

  function sfShouldRedrawForWidth(prevWidth, nextWidth, threshold = 4) {
    const prev = Math.round(Number(prevWidth) || 0);
    const next = Math.round(Number(nextWidth) || 0);
    if (next <= 0 || prev <= 0) return false;
    return Math.abs(next - prev) >= threshold;
  }

  function sfCreatePaneResizeWatcher(opts) {
    const origPane = opts?.origPane || null;
    const scorePane = opts?.scorePane || null;
    const threshold = Number.isFinite(opts?.threshold) ? opts.threshold : 4;
    const debounceMs = Number.isFinite(opts?.debounceMs) ? opts.debounceMs : 120;
    const isActive = typeof opts?.isActive === 'function' ? opts.isActive : () => true;
    const onOrigResize = typeof opts?.onOrigResize === 'function' ? opts.onOrigResize : () => {};
    const onScoreResize = typeof opts?.onScoreResize === 'function' ? opts.onScoreResize : () => {};

    const measureW = (el) => {
      if (!el || !el.isConnected) return 0;
      const r = el.getBoundingClientRect();
      return Math.round(r?.width || el.offsetWidth || 0);
    };

    let lastOrigW = measureW(origPane);
    let lastScoreW = measureW(scorePane);
    let origTimer = 0;
    let scoreTimer = 0;
    let disconnected = false;

    const scheduleOrig = () => {
      if (origTimer) clearTimeout(origTimer);
      origTimer = setTimeout(() => {
        origTimer = 0;
        if (!disconnected && isActive()) onOrigResize();
      }, debounceMs);
    };

    const scheduleScore = () => {
      if (scoreTimer) clearTimeout(scoreTimer);
      scoreTimer = setTimeout(() => {
        scoreTimer = 0;
        if (!disconnected && isActive()) onScoreResize();
      }, debounceMs);
    };

    let obs = null;
    if (typeof ResizeObserver === 'function') {
      obs = new ResizeObserver((entries) => {
        if (disconnected || !isActive()) return;
        for (const entry of entries) {
          const target = entry.target;
          const nextW = Math.round(entry.borderBoxSize?.[0]?.inlineSize || entry.contentRect?.width || measureW(target));
          if (target === origPane) {
            if (sfShouldRedrawForWidth(lastOrigW, nextW, threshold)) {
              lastOrigW = nextW;
              scheduleOrig();
            } else if (nextW === 0 || lastOrigW === 0) {
              lastOrigW = nextW;
            }
          } else if (target === scorePane) {
            if (sfShouldRedrawForWidth(lastScoreW, nextW, threshold)) {
              lastScoreW = nextW;
              scheduleScore();
            } else if (nextW === 0 || lastScoreW === 0) {
              lastScoreW = nextW;
            }
          }
        }
      });
      if (origPane) obs.observe(origPane);
      if (scorePane) obs.observe(scorePane);
    }

    return {
      syncNow() {
        lastOrigW = measureW(origPane);
        lastScoreW = measureW(scorePane);
      },
      disconnect() {
        disconnected = true;
        if (origTimer) { clearTimeout(origTimer); origTimer = 0; }
        if (scoreTimer) { clearTimeout(scoreTimer); scoreTimer = 0; }
        if (obs) { obs.disconnect(); obs = null; }
      }
    };
  }

  // ---- Where each beat of a bar sits on screen. points: [{ q: beat time in quarters, x }]

  // Sorted left to right, one x per beat time, always moving right.
  function sfBeatPoints(columns, startX, endX, barQ) {
    const byQ = new Map();
    for (const c of columns) {
      if (c.q < -0.01 || c.q >= barQ - 0.01) continue;
      const key = Math.round(c.q * 1000);   // the same beat, whichever part it came from
      byQ.set(key, { q: c.q, x: Math.min(byQ.get(key)?.x ?? Infinity, c.x) });
    }
    if (!byQ.has(0)) byQ.set(0, { q: 0, x: startX });
    const points = [];
    for (const { q, x } of [...byQ.values()].sort((a, b) => a.q - b.q)) {
      if (x < endX && (!points.length || x > points[points.length - 1].x)) points.push({ q, x });
    }
    points.push({ q: barQ, x: endX });
    return points;
  }

  function sfXAtBeat(points, q) {
    const i = points.findIndex(p => p.q >= q - 0.001);
    if (i < 0) return points[points.length - 1].x;
    if (i === 0 || Math.abs(points[i].q - q) < 0.002) return points[i].x;
    const a = points[i - 1], b = points[i];
    return a.x + (b.x - a.x) * (q - a.q) / (b.q - a.q);
  }

  // The beat nearest to x: one with music on it, or a multiple of step. Triplet beats are left out,
  // since an ordinary note there would leave rests that can't be written.
  function sfBeatAtX(points, x, step) {
    const barQ = points[points.length - 1].q;
    const choices = points.slice(0, -1).map(p => p.q).filter(q => Math.abs(q * 16 - Math.round(q * 16)) < 0.01);
    for (let q = 0; q < barQ - 0.01; q += step) choices.push(q);
    const far = q => Math.abs(sfXAtBeat(points, q) - x);
    return choices.reduce((best, q) => (far(q) < far(best) - 0.01 ? q : best));
  }

  window.SF_LAYOUT = {
    beatPoints: sfBeatPoints,
    xAtBeat: sfXAtBeat,
    beatAtX: sfBeatAtX,
    formatAutoFixLabels: sfFormatAutoFixLabels,
    formatFlagCountLabel: sfFormatFlagCountLabel,
    clampPopoverPosition: sfClampPopoverPosition,
    positionMenuPopover: sfPositionMenuPopover,
    shouldRedrawForWidth: sfShouldRedrawForWidth,
    createPaneResizeWatcher: sfCreatePaneResizeWatcher
  };
})();
