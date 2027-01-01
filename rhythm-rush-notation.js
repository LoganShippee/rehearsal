'use strict';
/* Rhythm Rush — Live rhythm staff canvas renderer (barlines, beaming, ties,
   rests, counting syllables, crash micro-lesson highlight, and timing dots). */

window.rrCreateNotation = function rrCreateNotation(rrCtx) {
  const { notationCanvas, nCtx } = rrCtx;

  function drawNotation() {
    const { w, h } = rrCtx.prepCanvas(notationCanvas, nCtx);
    const t = rrCtx.getTheme();
    const {
      barQ, numMeasures, totalQ, phase, phaseBeat, activePortalMode,
      currentTs, events, showCounts, crashInfo, popups
    } = rrCtx.getState();

    nCtx.fillStyle = t.card;
    nCtx.fillRect(0, 0, w, h);

    const gateX = 56;
    const portalX = w - 28;
    const spanW = Math.max(160, portalX - gateX);
    const isStream = rrCtx.isStreamMode();
    const headX = Math.round(gateX + spanW * 0.22);
    const padLeft = 18;
    const padRight = 8;
    const pxPerQNote = Math.max(66, Math.min(86, spanW / 6.2));
    const streamMeasW = barQ * pxPerQNote + padLeft + padRight;
    const fixedMeasW = spanW / Math.max(1, numMeasures);
    const scrollQ = phase === 'idle' ? -0.5 : phaseBeat;

    const streamQToPx = (q) => {
      const m = Math.floor(q / barQ);
      const loc = q - m * barQ;
      return m * streamMeasW + padLeft + loc * pxPerQNote;
    };
    const scrollPx = isStream ? streamQToPx(scrollQ) : 0;

    const barlineX = (m) => isStream
      ? (headX + (m * streamMeasW - scrollPx))
      : (gateX + m * fixedMeasW);
    const bx = (q) => {
      if (isStream) return headX + (streamQToPx(q) - scrollPx);
      if (q >= totalQ - 1e-6) return gateX + spanW;
      const m = Math.max(0, Math.min(numMeasures - 1, Math.floor(q / barQ + 1e-6)));
      const loc = Math.max(0, q - m * barQ);
      const innerW = Math.max(20, fixedMeasW - padLeft - padRight);
      return gateX + m * fixedMeasW + padLeft + (loc / barQ) * innerW;
    };
    const staffY = 56;

    const hideNotation = activePortalMode === 'echo' && phase === 'live';

    const [tsNum, tsDen] = currentTs.split('/');
    nCtx.fillStyle = t.fg;
    nCtx.fillRect(10, staffY - 11, 3, 22);
    nCtx.fillRect(15, staffY - 11, 3, 22);
    nCtx.font = 'bold 15px system-ui, sans-serif';
    nCtx.textAlign = 'center';
    nCtx.fillText(tsNum, 32, staffY - 2);
    nCtx.fillText(tsDen, 32, staffY + 14);

    nCtx.strokeStyle = t.border;
    nCtx.lineWidth = 1.6;
    nCtx.beginPath();
    nCtx.moveTo(8, staffY);
    nCtx.lineTo(portalX + 4, staffY);
    nCtx.stroke();

    if (!hideNotation) {
      nCtx.save();
      if (isStream) {
        nCtx.beginPath();
        nCtx.rect(gateX - 6, 0, portalX - gateX + 18, h);
        nCtx.clip();
      }

      const mStart = isStream ? Math.max(0, Math.floor(scrollQ / barQ) - 1) : 0;
      const mEnd = isStream ? Math.ceil((scrollQ + barQ * 3) / barQ) : numMeasures;
      for (let m = mStart; m <= mEnd; m++) {
        const x = barlineX(m);
        if (isStream && (x < gateX - 8 || x > portalX + 10)) continue;
        const isFinalBar = !isStream && m === numMeasures;
        if (isFinalBar) {
          nCtx.strokeStyle = t.fg;
          nCtx.lineWidth = 1.5;
          nCtx.beginPath();
          nCtx.moveTo(x - 5, staffY - 18);
          nCtx.lineTo(x - 5, staffY + 18);
          nCtx.stroke();
          nCtx.lineWidth = 3.5;
          nCtx.beginPath();
          nCtx.moveTo(x, staffY - 18);
          nCtx.lineTo(x, staffY + 18);
          nCtx.stroke();
        } else {
          nCtx.strokeStyle = t.muted;
          nCtx.lineWidth = 1.4;
          nCtx.beginPath();
          nCtx.moveTo(x, staffY - 18);
          nCtx.lineTo(x, staffY + 18);
          nCtx.stroke();
        }
      }

      for (let i = 0; i < events.length; i++) {
        const e = events[i];
        if (e.beam === 'start') {
          let endIdx = i;
          while (endIdx + 1 < events.length && events[endIdx + 1].beam && events[endIdx + 1].beam !== 'start') {
            endIdx++;
            if (events[endIdx].beam === 'end') break;
          }
          const x1 = bx(e.beat) + 5.6;
          const x2 = bx(events[endIdx].beat) + 5.6;
          if (isStream && (x2 < gateX - 24 || x1 > portalX + 24)) continue;
          nCtx.strokeStyle = t.fg;
          nCtx.lineWidth = 3.8;
          nCtx.beginPath();
          nCtx.moveTo(x1, staffY - 30);
          nCtx.lineTo(x2, staffY - 30);
          nCtx.stroke();

          nCtx.lineWidth = 2.8;
          for (let ri = i; ri <= endIdx; ri++) {
            if (!events[ri].is16) continue;
            const rxA = bx(events[ri].beat) + 5.6;
            if (ri + 1 <= endIdx && events[ri + 1].is16) {
              const rxB = bx(events[ri + 1].beat) + 5.6;
              nCtx.beginPath();
              nCtx.moveTo(rxA, staffY - 23.5);
              nCtx.lineTo(rxB, staffY - 23.5);
              nCtx.stroke();
            } else if (!(ri - 1 >= i && events[ri - 1].is16)) {
              const stubDir = ri === endIdx ? -9 : 9;
              nCtx.beginPath();
              nCtx.moveTo(rxA, staffY - 23.5);
              nCtx.lineTo(rxA + stubDir, staffY - 23.5);
              nCtx.stroke();
            }
          }

          if (e.trip) {
            nCtx.fillStyle = t.muted;
            nCtx.font = 'bold 11px system-ui, sans-serif';
            nCtx.textAlign = 'center';
            nCtx.fillText('3', (x1 + x2) / 2, staffY - 35);
          }
        }
      }

      for (let ei = 0; ei < events.length; ei++) {
        const e = events[ei];
        const x = bx(e.beat);
        if (isStream && (x < gateX - 24 || x > portalX + 24)) continue;
        let col = t.fg;
        if (e.kind === 'tied') col = t.muted;
        else if (e.result === 'perfect') col = t.success;
        else if (e.result === 'good') col = t.warning;
        else if (e.result === 'miss') col = t.error;
        else if (phase === 'echo_listen' && e.echoFired) col = t.accent;

        if (e.isHold) {
          const hx1 = x + 2;
          const endBeat = e.beat + e.dur;
          const endsOnBar = Math.abs(endBeat - Math.round(endBeat / barQ) * barQ) < 0.02;
          const rawHx2 = endsOnBar ? (barlineX(Math.round(endBeat / barQ)) - 8) : (bx(endBeat) - 10);
          const hx2 = Math.max(hx1 + 26, rawHx2);
          nCtx.strokeStyle = t.warning;
          nCtx.lineWidth = 2.2;
          nCtx.beginPath();
          nCtx.moveTo(hx1, 15);
          nCtx.lineTo(hx2, 15);
          nCtx.stroke();
          nCtx.fillStyle = t.warning;
          nCtx.font = 'bold 10px system-ui, sans-serif';
          nCtx.textAlign = 'center';
          nCtx.fillText('HOLD', (hx1 + hx2) / 2, 11);
        }

        if (e.kind === 'note' || e.kind === 'tied') {
          const code = e.durCode || '';
          const isWhole = code === 'w' || (!e.tiedToNext && e.dur >= 3.99);
          const isOpen = isWhole || code === 'h' || code === 'hd' || (!e.tiedToNext && e.dur >= 1.99);
          nCtx.beginPath();
          nCtx.ellipse(x, staffY, isWhole ? 7.8 : 6.6, isWhole ? 5.2 : 4.6, isWhole ? 0 : -0.28, 0, Math.PI * 2);
          if (isOpen) {
            nCtx.fillStyle = t.card;
            nCtx.fill();
            nCtx.lineWidth = 2.2;
            nCtx.strokeStyle = col;
            nCtx.stroke();
          } else {
            nCtx.fillStyle = col;
            nCtx.fill();
          }

          if (e.dot) {
            nCtx.fillStyle = col;
            nCtx.beginPath();
            nCtx.arc(x + 11.5, staffY - 2, 2.3, 0, Math.PI * 2);
            nCtx.fill();
          }

          if (!isWhole) {
            nCtx.strokeStyle = col;
            nCtx.lineWidth = 2.1;
            nCtx.beginPath();
            nCtx.moveTo(x + 5.6, staffY - 1);
            nCtx.lineTo(x + 5.6, staffY - 30);
            nCtx.stroke();

            if ((code.startsWith('8') || code.startsWith('16') || (!code && e.dur < 0.7)) && !e.beam) {
              nCtx.beginPath();
              nCtx.moveTo(x + 5.6, staffY - 30);
              nCtx.quadraticCurveTo(x + 14.5, staffY - 23, x + 11.5, staffY - 13);
              nCtx.stroke();
              if (e.is16) {
                nCtx.beginPath();
                nCtx.moveTo(x + 5.6, staffY - 23);
                nCtx.quadraticCurveTo(x + 14.5, staffY - 16, x + 11.5, staffY - 6);
                nCtx.stroke();
              }
            }
          }

          if (e.tiedToNext && ei + 1 < events.length) {
            const tx2 = bx(events[ei + 1].beat);
            nCtx.strokeStyle = col;
            nCtx.lineWidth = 1.8;
            nCtx.beginPath();
            nCtx.moveTo(x + 5, staffY + 8);
            nCtx.quadraticCurveTo((x + tx2) / 2, staffY + 20, tx2 - 5, staffY + 8);
            nCtx.stroke();
          }
        } else {
          nCtx.strokeStyle = col;
          nCtx.fillStyle = col;
          if (e.dur >= 3.99) {
            nCtx.fillRect(x - 7, staffY, 14, 6);
          } else if (e.dur >= 1.99) {
            nCtx.fillRect(x - 7, staffY - 6, 14, 6);
          } else if (e.dur < 0.75) {
            nCtx.beginPath();
            nCtx.arc(x - 2.5, staffY - 5, 2.6, 0, Math.PI * 2);
            nCtx.fill();
            nCtx.lineWidth = 2;
            nCtx.beginPath();
            nCtx.moveTo(x - 1, staffY - 4);
            nCtx.quadraticCurveTo(x + 5, staffY - 4, x + 4, staffY - 7.5);
            nCtx.lineTo(x - 1.5, staffY + 11);
            nCtx.stroke();
          } else {
            nCtx.lineWidth = 2.2;
            nCtx.beginPath();
            nCtx.moveTo(x - 2.5, staffY - 12);
            nCtx.lineTo(x + 3.5, staffY - 5);
            nCtx.lineTo(x - 3.5, staffY + 1);
            nCtx.lineTo(x + 3.5, staffY + 8);
            nCtx.quadraticCurveTo(x - 2.5, staffY + 11, x + 1.5, staffY + 14);
            nCtx.stroke();
            if (e.dot) {
              nCtx.beginPath();
              nCtx.arc(x + 10, staffY - 2, 2.3, 0, Math.PI * 2);
              nCtx.fill();
            }
          }
        }

        if (showCounts && e.cnt) {
          const nextEv = ei + 1 < events.length ? events[ei + 1] : null;
          const gapPx = nextEv ? Math.abs(bx(nextEv.beat) - x) : 999;
          const cntFontSize = (gapPx < 22 || e.cnt.length >= 4 && gapPx < 34) ? 10 : gapPx < 30 ? 11 : 13;
          nCtx.fillStyle = e.kind === 'rest' ? t.muted : col;
          nCtx.font = `bold ${cntFontSize}px ui-monospace, monospace`;
          nCtx.textAlign = 'center';
          nCtx.fillText(e.cnt, x, staffY + 38);
        }

        if (phase === 'crashed' && crashInfo && crashInfo.event && crashInfo.event.id === e.id) {
          nCtx.save();
          nCtx.strokeStyle = '#ff4d6d';
          nCtx.lineWidth = 2.6;
          nCtx.beginPath();
          nCtx.arc(x, staffY, 18, 0, Math.PI * 2);
          nCtx.stroke();
          const lbl = e.cnt ? `COUNT: ${e.cnt}` : (e.kind === 'rest' ? 'REST!' : 'HERE!');
          nCtx.font = 'bold 10px system-ui, sans-serif';
          const lw = nCtx.measureText(lbl).width + 10;
          const clampedX = Math.max(gateX + lw / 2, Math.min(portalX - lw / 2, x));
          nCtx.fillStyle = '#ff4d6d';
          nCtx.fillRect(clampedX - lw / 2, 2, lw, 14);
          nCtx.fillStyle = '#ffffff';
          nCtx.textAlign = 'center';
          nCtx.fillText(lbl, clampedX, 12);
          nCtx.restore();
        }

        if (e.signedMs !== null && Number.isFinite(e.signedMs)) {
          const dx = Math.max(-10, Math.min(10, (e.signedMs / 140) * 10));
          nCtx.fillStyle = col;
          nCtx.beginPath();
          nCtx.arc(x + dx, staffY + 50, 2.6, 0, Math.PI * 2);
          nCtx.fill();
        }
      }
      nCtx.restore();
    } else {
      nCtx.strokeStyle = t.accent;
      nCtx.setLineDash([5, 4]);
      nCtx.strokeRect(gateX, 12, spanW, h - 24);
      nCtx.setLineDash([]);
      nCtx.fillStyle = t.accent;
      nCtx.font = 'bold 13px system-ui, sans-serif';
      nCtx.textAlign = 'center';
      nCtx.fillText('MEMORY ECHO — PATTERN HIDDEN! JUMP FROM EAR', gateX + spanW / 2, h / 2 + 4);
    }

    if (isStream) {
      nCtx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
      nCtx.lineWidth = 1.5;
      nCtx.beginPath();
      nCtx.moveTo(headX, staffY - 12);
      nCtx.lineTo(headX, staffY + 12);
      nCtx.stroke();
    }

    if (popups.length) {
      nCtx.font = 'bold 10px system-ui, sans-serif';
      nCtx.textAlign = 'center';
      nCtx.lineJoin = 'round';
      nCtx.lineWidth = 3;
      nCtx.strokeStyle = 'rgba(13, 17, 29, 0.9)';
      for (const p of popups) {
        const px = bx(p.beat);
        if (isStream && (px < gateX - 20 || px > portalX + 20)) continue;
        nCtx.globalAlpha = Math.max(0, Math.min(1, p.life));
        nCtx.strokeText(p.text, px, 26);
        nCtx.fillStyle = p.color;
        nCtx.fillText(p.text, px, 26);
      }
    }
    nCtx.globalAlpha = 1;
  }

  return { drawNotation };
};
