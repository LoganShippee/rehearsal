'use strict';
/* Gate Singer — Deep-space canvas rendering: sky, nebula, pitch ladder,
   asteroids, harmony rings, contour guide, solfege rocket, particles & popups. */

window.gsCreateRenderer = function gsCreateRenderer(gCtx) {
  const { G, ctx, dom } = gCtx;
  const { voiceSel, keySel, scaleSel, modeSel } = dom;

  let cachedSkyH = 0;
  let cachedSkyGrad = null;
  let _ladderCacheKey = '';
  let _ladderCache = [];
  let _pathPts = [];

  function drawBackground() {
    if (cachedSkyH !== G.H || !cachedSkyGrad) {
      cachedSkyH = G.H;
      cachedSkyGrad = ctx.createLinearGradient(0, 0, 0, G.H);
      cachedSkyGrad.addColorStop(0, '#090e1f');
      cachedSkyGrad.addColorStop(0.55, '#101833');
      cachedSkyGrad.addColorStop(1, '#14203e');
    }
    ctx.fillStyle = cachedSkyGrad;
    ctx.fillRect(-16, -16, G.W + 32, G.H + 32);

    const drawNebula = (cx, cy, r, col) => {
      const ng = ctx.createRadialGradient(cx, cy, 10, cx, cy, r);
      ng.addColorStop(0, col);
      ng.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = ng;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    };
    drawNebula(G.W * 0.18, G.H * 0.28, G.W * 0.28, 'rgba(139, 92, 246, 0.14)');
    drawNebula(G.W * 0.82, G.H * 0.34, G.W * 0.30, 'rgba(20, 184, 166, 0.12)');
    drawNebula(G.W * 0.22, G.H * 0.78, G.W * 0.25, 'rgba(56, 189, 248, 0.10)');

    for (let i = 0; i < G.stars.length; i++) {
      const s = G.stars[i];
      const sx = ((s.x - G.scrollX * s.p) % G.W + G.W) % G.W;
      const sy = s.y % Math.max(1, G.H);
      const tw = 0.55 + 0.45 * Math.sin(G.t * 2.5 + i);
      ctx.fillStyle = i % 5 === 0
        ? `rgba(196, 181, 253, ${(0.75 * tw).toFixed(2)})`
        : `rgba(226, 232, 240, ${(0.55 * tw).toFixed(2)})`;
      if (i % 7 === 0) {
        const r = s.r * 3.2;
        ctx.beginPath();
        ctx.moveTo(sx, sy - r);
        ctx.quadraticCurveTo(sx, sy, sx + r, sy);
        ctx.quadraticCurveTo(sx, sy, sx, sy + r);
        ctx.quadraticCurveTo(sx, sy, sx - r, sy);
        ctx.quadraticCurveTo(sx, sy, sx, sy - r);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(sx, sy, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const minVisibleDeg = Math.floor(G.camMinDeg) - 1;
    const maxVisibleDeg = Math.ceil(G.camMaxDeg) + 1;
    const ladderNames = gCtx.namesFor(modeSel.value);
    const ladderKey = `${voiceSel.value}|${keySel.value}|${scaleSel.value}|${ladderNames}|${minVisibleDeg}|${maxVisibleDeg}`;
    if (ladderKey !== _ladderCacheKey) {
      _ladderCacheKey = ladderKey;
      _ladderCache = [];
      for (let d = maxVisibleDeg; d >= minVisibleDeg; d--) {
        const mod = ((d % 7) + 7) % 7;
        const tier = mod === 0 ? 2 : (mod === 2 || mod === 4) ? 1 : 0;
        const info = gCtx.degreeInfo(d);
        _ladderCache.push({ d, lbl: ladderNames ? info.name : info.label, tier });
      }
    }
    ctx.save();
    ctx.font = '700 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (const a of _ladderCache) {
      const y = gCtx.degreeToY(a.d);
      if (y < 8 || y > G.H - 8) continue;
      ctx.strokeStyle = a.tier === 2
        ? 'rgba(56, 189, 248, 0.18)'
        : a.tier === 1
          ? 'rgba(148, 163, 184, 0.10)'
          : 'rgba(148, 163, 184, 0.05)';
      ctx.lineWidth = a.tier === 2 ? 1.25 : 1;
      ctx.beginPath();
      ctx.moveTo(32, y);
      ctx.lineTo(G.W, y);
      ctx.stroke();
      ctx.fillStyle = a.tier === 2
        ? 'rgba(125, 211, 252, 0.56)'
        : a.tier === 1
          ? 'rgba(203, 213, 225, 0.36)'
          : 'rgba(148, 163, 184, 0.24)';
      ctx.fillText(a.lbl, 7, y);
    }
    ctx.restore();

    if (G.boostTimer > 0) {
      ctx.save();
      for (let i = 0; i < 18; i++) {
        const y = ((i * 73 + G.t * 120) % G.H);
        const x = G.W - (((G.t * 1400 + i * 197) % (G.W + 240)) - 120);
        const hue = (G.t * 280 + i * 32) % 360;
        ctx.strokeStyle = `hsla(${hue}, 95%, 72%, 0.45)`;
        ctx.lineWidth = 2 + (i % 2);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + 90 + (i % 3) * 40, y);
        ctx.stroke();
      }
      ctx.restore();
    }

    for (const ar of G.ambientRocks) {
      drawTumblingAsteroid(ar.x, ar.y, ar.shape, 0, ar.alpha);
    }

    for (const d of G.debris) {
      ctx.save();
      ctx.globalAlpha = d.alpha;
      const tailLen = Math.min(60, 14 + d.speedMul * 22);
      const tg = ctx.createLinearGradient(d.x, d.y, d.x + tailLen, d.y);
      tg.addColorStop(0, d.hue);
      tg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.strokeStyle = tg;
      ctx.lineWidth = d.type === 'streak' ? 1.8 : 1.2;
      ctx.beginPath();
      ctx.moveTo(d.x, d.y);
      ctx.lineTo(d.x + tailLen, d.y - d.vy * 0.04);
      ctx.stroke();

      ctx.translate(d.x, d.y);
      ctx.rotate(d.ang);
      if (d.type === 'panel') {
        ctx.fillStyle = '#1e3a8a';
        ctx.strokeStyle = '#7dd3fc';
        ctx.lineWidth = 1.2;
        ctx.fillRect(-d.size, -d.size * 0.45, d.size * 2, d.size * 0.9);
        ctx.strokeRect(-d.size, -d.size * 0.45, d.size * 2, d.size * 0.9);
        ctx.beginPath();
        ctx.moveTo(0, -d.size * 0.45);
        ctx.lineTo(0, d.size * 0.45);
        ctx.stroke();
      } else if (d.type === 'shard') {
        ctx.fillStyle = '#94a3b8';
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(d.size, 0);
        ctx.lineTo(-d.size * 0.6, -d.size * 0.65);
        ctx.lineTo(-d.size, d.size * 0.4);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.fillStyle = d.hue;
        ctx.beginPath();
        ctx.arc(0, 0, d.size * 0.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawTumblingAsteroid(cx, cy, shape, flashAmt = 0, alpha = 1) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(cx, cy);
    ctx.rotate(shape.ang);

    ctx.beginPath();
    shape.verts.forEach((v, i) => {
      if (i === 0) ctx.moveTo(v.x, v.y);
      else ctx.lineTo(v.x, v.y);
    });
    ctx.closePath();

    const kind = gCtx.effectiveKind(shape);
    const rg = ctx.createRadialGradient(-shape.r * 0.3, -shape.r * 0.3, shape.r * 0.1, 0, 0, shape.r * 1.12);
    if (flashAmt > 0.05) {
      rg.addColorStop(0, '#fde047');
      rg.addColorStop(0.45, '#f97316');
      rg.addColorStop(1, '#991b1b');
      ctx.shadowColor = '#fbbf24';
      ctx.shadowBlur = 22 * flashAmt;
      ctx.strokeStyle = '#fef08a';
    } else if (kind === 'crystal') {
      rg.addColorStop(0, '#c084fc');
      rg.addColorStop(0.5, '#6d28d9');
      rg.addColorStop(1, '#2e1065');
      ctx.strokeStyle = '#d8b4fe';
    } else if (kind === 'iron') {
      rg.addColorStop(0, '#9a6b52');
      rg.addColorStop(0.5, '#4c3f4c');
      rg.addColorStop(1, '#1e1b29');
      ctx.strokeStyle = '#b48a72';
    } else if (kind === 'ice') {
      rg.addColorStop(0, '#bae6fd');
      rg.addColorStop(0.5, '#38bdf8');
      rg.addColorStop(1, '#164e63');
      ctx.strokeStyle = '#e0f2fe';
    } else {
      rg.addColorStop(0, '#626d99');
      rg.addColorStop(0.55, '#3b4264');
      rg.addColorStop(1, '#1e243d');
      ctx.strokeStyle = '#7b87b8';
    }
    ctx.fillStyle = rg;
    ctx.fill();
    ctx.lineWidth = flashAmt > 0.05 ? 2.6 : 1.6;
    ctx.stroke();

    if (kind === 'crystal' && flashAmt <= 0.05) {
      ctx.strokeStyle = 'rgba(233, 213, 255, 0.38)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let i = 0; i < shape.verts.length; i += 2) {
        ctx.moveTo(0, 0);
        ctx.lineTo(shape.verts[i].x * 0.85, shape.verts[i].y * 0.85);
      }
      ctx.stroke();
    } else if (kind === 'ice' && flashAmt <= 0.05) {
      ctx.fillStyle = 'rgba(240, 249, 255, 0.35)';
      ctx.beginPath();
      ctx.ellipse(-shape.r * 0.22, -shape.r * 0.22, shape.r * 0.38, shape.r * 0.16, -0.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      for (const cr of shape.craters) {
        ctx.fillStyle = flashAmt > 0.05 ? 'rgba(127, 29, 29, 0.45)' : 'rgba(18, 22, 42, 0.52)';
        ctx.beginPath();
        ctx.arc(cr.x, cr.y, cr.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function rebuildPathCache() {
    _pathPts.length = 0;
    for (const pat of G.patterns) {
      for (const g of pat.gates) _pathPts.push({ x: g.x + g.w / 2, y: g.cy });
    }
    if (_pathPts.length > 1) _pathPts.sort((a, b) => a.x - b.x);
  }

  function globalPathYAt(x) {
    const pts = _pathPts;
    if (!pts.length) return gCtx.degreeToY(0);
    if (x <= pts[0].x) return pts[0].y;
    const last = pts.length - 1;
    if (x >= pts[last].x) return pts[last].y;
    for (let i = 0; i < last; i++) {
      if (x <= pts[i + 1].x) {
        const u = Math.max(0, Math.min(1, (x - pts[i].x) / Math.max(1, pts[i + 1].x - pts[i].x)));
        const s = u * u * (3 - 2 * u);
        return pts[i].y + (pts[i + 1].y - pts[i].y) * s;
      }
    }
    return pts[last].y;
  }

  function drawAllPatternObstacles() {
    const CFG = gCtx.CFG;
    const corridorHalf = (Number(CFG.openingH) || 104) * 0.58;
    const maxPerSide = Math.max(1, Math.min(8, Number(CFG.rockCount) || 4));
    const spreadPx = Number(CFG.rockSpread) ?? 145;
    const driftSpd = (Number(CFG.rockDriftSpeed) ?? 100) / 100;
    const driftAmp = Number(CFG.rockDriftAmp) ?? 10;
    const sizeScale = (Number(CFG.pipeW) || 64) / 64;
    const overlapFrac = Math.max(0, Math.min(1, (Number(CFG.rockOverlap) ?? 25) / 100));
    const sepFactor = 1.08 - overlapFrac * 0.86;

    const items = [];
    const hitLabels = [];

    for (const pat of G.patterns) {
      if (pat.breathRocks) {
        for (const br of pat.breathRocks) {
          if (br.x < -180 || br.x > G.W + 220) continue;
          const r = br.shape.r * sizeScale;
          const laneY = globalPathYAt(br.x);
          const ry = laneY + br.side * (corridorHalf + r * 1.08 + driftAmp + br.extraDist) + br.pushY;
          items.push({
            x: br.x, y: ry, r, side: br.side,
            shape: br.shape, flash: 0, alpha: 0.85,
            minClear: corridorHalf + r * 1.06,
          });
        }
      }
      for (const g of pat.gates) {
        const cx = g.x + g.w / 2;
        if (cx < -380 || cx > G.W + 380) continue;
        const rk = g.rock;
        const topFlash = g.hitSide === 'high' ? g.hitFlash : 0;
        const botFlash = g.hitSide === 'low' ? g.hitFlash : 0;
        const addCluster = (cluster, flash) => {
          for (let idx = 0; idx < cluster.length; idx++) {
            const c = cluster[idx];
            const filler = idx >= maxPerSide;
            if (filler && idx < 8) continue;
            const sh = c.shape;
            const r = sh.r * sizeScale;
            const rx = cx + c.dxNorm * spreadPx + Math.sin(G.t * sh.wxFreq * driftSpd + sh.phaseX) * driftAmp;
            const laneY = globalPathYAt(rx);
            const ry = laneY + c.side * (corridorHalf + r * 1.08 + driftAmp + c.extraDist) + Math.cos(G.t * sh.wyFreq * driftSpd + sh.phaseY) * driftAmp;
            if (filler && (ry < -r || ry > G.H + r)) continue;
            const entry = {
              x: rx, y: ry, r, side: c.side,
              shape: sh, flash: idx === 0 ? flash : 0, alpha: idx === 0 ? 1 : 0.88,
              minClear: corridorHalf + r * 1.06,
            };
            items.push(entry);
            if (idx === 0 && g.hitFlash > 0.05 && g.sungSyl && ((g.hitSide === 'high' && c.side < 0) || (g.hitSide === 'low' && c.side > 0))) {
              hitLabels.push({ entry, syl: g.sungSyl, alpha: Math.min(1, g.hitFlash * 1.4) });
            }
          }
        };
        addCluster(rk.topCluster, topFlash);
        addCluster(rk.botCluster, botFlash);
      }
    }

    if (sepFactor > 0.25 && items.length > 1) {
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < items.length; i++) {
          const a = items[i];
          for (let j = i + 1; j < items.length; j++) {
            const b = items[j];
            if (a.side !== b.side) continue;
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const minD = (a.r + b.r) * sepFactor;
            if (Math.abs(dx) >= minD || Math.abs(dy) >= minD) continue;
            const d = Math.hypot(dx, dy);
            if (d < minD) {
              const push = (minD - d) * 0.5;
              const nx = d > 0.01 ? dx / d : 0.7;
              const ny = d > 0.01 ? dy / d : a.side;
              a.x -= nx * push;
              b.x += nx * push;
              a.y -= ny * push;
              b.y += ny * push;
            }
          }
        }
        for (const it of items) {
          const laneY = globalPathYAt(it.x);
          if (it.side < 0 && it.y > laneY - it.minClear) it.y = laneY - it.minClear;
          if (it.side > 0 && it.y < laneY + it.minClear) it.y = laneY + it.minClear;
        }
      }
    }

    for (const it of items) {
      ctx.save();
      ctx.translate(it.x, it.y);
      ctx.scale(sizeScale, sizeScale);
      drawTumblingAsteroid(0, 0, it.shape, it.flash, it.alpha);
      ctx.restore();
    }

    for (const hl of hitLabels) {
      ctx.save();
      ctx.globalAlpha = hl.alpha;
      ctx.fillStyle = '#fef08a';
      ctx.shadowColor = '#f59e0b';
      ctx.shadowBlur = 14;
      ctx.font = '900 18px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(hl.syl, hl.entry.x, hl.entry.y);
      ctx.restore();
    }
  }

  function drawPatternContour(pat, isActive) {
    const CFG = gCtx.CFG;
    if (CFG.showContour && pat.gates.length > 1) {
      const traceContour = () => {
        ctx.beginPath();
        for (let i = 0; i < pat.gates.length; i++) {
          const g = pat.gates[i];
          const cx = g.x + g.w / 2;
          if (i === 0) ctx.moveTo(cx, g.cy);
          else {
            const prev = pat.gates[i - 1];
            const px = prev.x + prev.w / 2;
            const midX = (px + cx) / 2;
            ctx.bezierCurveTo(midX, prev.cy, midX, g.cy, cx, g.cy);
          }
        }
      };

      ctx.save();
      traceContour();
      ctx.strokeStyle = isActive ? 'rgba(56, 189, 248, 0.08)' : 'rgba(148, 163, 184, 0.03)';
      ctx.lineWidth = (Number(CFG.openingH) || 104) * 0.92;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();

      traceContour();
      ctx.strokeStyle = isActive ? 'rgba(56, 189, 248, 0.62)' : 'rgba(148, 163, 184, 0.18)';
      ctx.lineWidth = isActive ? 2.6 : 1.6;
      ctx.setLineDash([5, 7]);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawPatternGates(pat, curGate) {
    const CFG = gCtx.CFG;
    for (const g of pat.gates) {
      const isCur = curGate && g.uid === curGate.uid;
      const cx = g.x + g.w / 2;
      if (g.status === 'cleared') continue;

      const missed = g.status === 'missed';
      ctx.save();
      const ringR = Math.min(34, g.h * 0.36);
      const glowCol = missed ? '#fb7185'
        : G.boostTimer > 0 ? '#fde047'
        : g.locked ? '#34d399'
        : isCur ? '#38bdf8'
        : 'rgba(148, 163, 184, 0.45)';
      ctx.strokeStyle = glowCol;
      ctx.lineWidth = g.locked ? 3.5 : isCur ? 2.4 : 1.5;
      if (g.locked || isCur) {
        ctx.shadowColor = glowCol;
        ctx.shadowBlur = g.locked ? 18 : 10;
      }
      ctx.fillStyle = g.locked ? 'rgba(52, 211, 153, 0.18)' : isCur ? 'rgba(56, 189, 248, 0.14)' : 'rgba(13, 17, 29, 0.52)';
      ctx.beginPath();
      ctx.arc(cx, g.cy, ringR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      const showSyl = CFG.pipeLabels === 'always'
        ? true
        : CFG.pipeLabels === 'hide'
          ? (g.locked || g.status !== 'pending')
          : (pat.cueMode === 'leap' || pat.cueMode === 'names' || g.locked || g.status !== 'pending');

      ctx.save();
      const txtCol = missed ? '#fb7185' : g.locked ? '#6ee7b7' : isCur ? '#ffffff' : 'rgba(226, 232, 240, 0.85)';
      const fontPx = Math.max(11, Math.min(18, Math.round(ringR * 0.56)));
      ctx.fillStyle = txtCol;
      if (g.locked || isCur) {
        ctx.shadowColor = g.locked ? '#34d399' : '#38bdf8';
        ctx.shadowBlur = 10;
      }
      ctx.font = `900 ${fontPx}px system-ui, -apple-system, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(showSyl ? g.lbl : '?', cx, g.cy, Math.max(20, ringR * 1.75));
      ctx.restore();
    }
  }

  function drawGuideBeam(curGate) {
    if (!curGate || !curGate.locked || G.state !== 'playing') return;
    const startX = G.bird.x + 28;
    const endX = curGate.x + curGate.w / 2 - 18;
    if (endX <= startX) return;
    ctx.save();
    ctx.strokeStyle = G.boostTimer > 0 ? 'rgba(253, 224, 71, 0.8)' : 'rgba(52, 211, 153, 0.65)';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([6, 6]);
    ctx.shadowColor = G.boostTimer > 0 ? '#fde047' : '#34d399';
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.moveTo(startX, G.bird.y);
    ctx.lineTo(endX, curGate.cy);
    ctx.stroke();
    ctx.restore();
  }

  function drawBird() {
    const b = G.bird;

    ctx.save();
    if (b.invuln > 0) {
      ctx.globalAlpha = 0.55 + 0.35 * Math.sin(G.t * 24);
    }
    ctx.translate(b.x, b.y);
    ctx.rotate(b.tilt || 0);

    if (b.invuln > 0) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.65)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 30 + Math.sin(G.t * 18) * 2.5, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (G.boostTimer > 0) {
      const hue = (G.t * 360) % 360;
      const pulse = 36 + Math.sin(G.t * 22) * 5;
      const sg = ctx.createRadialGradient(0, 0, 10, 0, 0, pulse);
      sg.addColorStop(0, `hsla(${hue}, 100%, 75%, 0.55)`);
      sg.addColorStop(0.6, `hsla(${(hue + 90) % 360}, 100%, 65%, 0.25)`);
      sg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(0, 0, pulse, 0, Math.PI * 2);
      ctx.fill();
    }

    const thrust = G.boostTimer > 0 ? 1.85 : Math.max(0.28, b.flapKick * 1.15 + (G.audio.midi != null ? 0.35 : 0));
    const flicker = 0.85 + Math.sin(G.t * 48) * 0.18;
    const fLen = (18 + thrust * 24) * flicker;

    ctx.save();
    ctx.fillStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.beginPath();
    ctx.moveTo(-20, -9);
    ctx.quadraticCurveTo(-20 - fLen * 0.7, -11, -20 - fLen * 1.12, 0);
    ctx.quadraticCurveTo(-20 - fLen * 0.7, 11, -20, 9);
    ctx.closePath();
    ctx.fill();

    const fg = ctx.createLinearGradient(-20, 0, -20 - fLen, 0);
    fg.addColorStop(0, '#fef08a');
    fg.addColorStop(0.45, '#fbbf24');
    fg.addColorStop(1, 'rgba(249, 115, 22, 0.1)');
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.moveTo(-20, -6.5);
    ctx.quadraticCurveTo(-20 - fLen * 0.55, -7.5, -20 - fLen, 0);
    ctx.quadraticCurveTo(-20 - fLen * 0.55, 7.5, -20, 6.5);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(-20, -3.5);
    ctx.lineTo(-20 - fLen * 0.48, 0);
    ctx.lineTo(-20, 3.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    const finGrad = ctx.createLinearGradient(-22, -20, -4, 20);
    finGrad.addColorStop(0, '#c084fc');
    finGrad.addColorStop(1, '#6d28d9');
    ctx.fillStyle = finGrad;
    ctx.strokeStyle = '#ddd6fe';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-4, -12);
    ctx.quadraticCurveTo(-18, -22, -25, -19);
    ctx.quadraticCurveTo(-19, -11, -18, -7);
    ctx.closePath();
    ctx.fill(); ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(-4, 12);
    ctx.quadraticCurveTo(-18, 22, -25, 19);
    ctx.quadraticCurveTo(-19, 11, -18, 7);
    ctx.closePath();
    ctx.fill(); ctx.stroke();

    ctx.fillStyle = '#475569';
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(-22, -7.5, 6, 15, 2);
    ctx.fill(); ctx.stroke();

    const hullGrad = ctx.createLinearGradient(0, -15, 0, 15);
    hullGrad.addColorStop(0, '#ffffff');
    hullGrad.addColorStop(0.55, '#dbeafe');
    hullGrad.addColorStop(1, '#93c5fd');
    ctx.fillStyle = hullGrad;
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(29, 0);
    ctx.bezierCurveTo(22, -13, 2, -16, -18, -10);
    ctx.lineTo(-18, 10);
    ctx.bezierCurveTo(2, 16, 22, 13, 29, 0);
    ctx.closePath();
    ctx.fill(); ctx.stroke();

    ctx.save();
    ctx.clip();
    const noseGrad = ctx.createLinearGradient(15, -12, 29, 12);
    noseGrad.addColorStop(0, '#38bdf8');
    noseGrad.addColorStop(1, '#0284c7');
    ctx.fillStyle = noseGrad;
    ctx.fillRect(15, -18, 18, 36);
    ctx.restore();

    ctx.fillStyle = '#7c3aed';
    ctx.beginPath();
    ctx.ellipse(-17, 0, 7, 2.5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.arc(4, 0, 8.2, 0, Math.PI * 2);
    ctx.fill();
    const winGrad = ctx.createRadialGradient(6, -2, 1, 4, 0, 7);
    winGrad.addColorStop(0, '#ecfeff');
    winGrad.addColorStop(0.5, '#38bdf8');
    winGrad.addColorStop(1, '#0369a1');
    ctx.fillStyle = winGrad;
    ctx.shadowColor = b.glow > 0.1 ? '#34d399' : '#38bdf8';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(4, 0, 6.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.restore();
  }

  function drawParticlesAndPopups() {
    for (const p of G.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.life * 8);
      ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
      ctx.restore();
    }
    for (const pop of G.popups) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, pop.life / pop.maxLife);
      ctx.font = '800 17px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(9, 14, 31, 0.88)';
      const maxW = Math.max(160, G.W - 32);
      ctx.strokeText(pop.text, pop.x, pop.y, maxW);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y, maxW);
      ctx.restore();
    }
  }

  function render() {
    rebuildPathCache();
    ctx.save();
    if (G.shake > 0) {
      const mag = G.shake * 9;
      ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
    }
    drawBackground();
    const actPat = gCtx.activePattern();
    const curGate = gCtx.activeGate(actPat);
    for (const pat of G.patterns) {
      drawPatternContour(pat, pat === actPat);
    }
    drawAllPatternObstacles();
    for (const pat of G.patterns) {
      drawPatternGates(pat, pat === actPat ? curGate : null);
    }
    drawGuideBeam(curGate);
    drawBird();
    drawParticlesAndPopups();
    ctx.restore();
  }

  return { render, rebuildPathCache, globalPathYAt };
};
