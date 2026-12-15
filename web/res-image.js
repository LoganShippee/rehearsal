'use strict';
/* Setup → Resources: a chart as a picture (PNG) to drag onto a slide, copy, or save, and the ink both the pictures and
   the printed pages use. The drawings' soft see-through greys look fine on screen but come out faint or blotchy on a
   school printer, so ink() turns them into solid black lines and text and one or two plain greys.
     RES_IMAGE.ink(svg)            the drawing's SVG text, made printer-friendly
     RES_IMAGE.png(svg, title)     a Promise of a PNG Blob: white paper, the title, the chart, and the "Made with" mark
     RES_IMAGE.copy(blobPromise)   puts it on the clipboard (or saves it if the browser won't), resolves to a message
     RES_IMAGE.save(blobPromise, title)  saves it as "<title>.png"
     RES_IMAGE.mark()              the "Made with rehearsalmusic.com" line for printed pages */
(() => {
  const ICON = 'icon-192.png', SITE = 'rehearsalmusic.com';
  const FONT = '-apple-system, system-ui, "Segoe UI", Helvetica, Arial, sans-serif';

  // Shaded shapes become solid greys a printer can lay down evenly: the strong ones a mid grey, the soft ones a light one,
  // and the faintest backgrounds plain white. Lines and text lose their fade so they print black.
  const shade = a => (a >= 0.35 ? '#c2c7cf' : a >= 0.12 ? '#e9ebef' : '#fff');
  function ink(svg) {
    return String(svg || '')
      .replace(/hsla\(\s*215\s*,\s*14%\s*,\s*55%\s*,\s*([\d.]+)\s*\)/g, (m, a) => shade(Number(a)))
      .replace(/rgba\(\s*255\s*,\s*255\s*,\s*255\s*,\s*[\d.]+\s*\)/g, '#fff')
      .replace(/\sopacity="([\d.]+)"/g, (m, o) => (Number(o) >= 0.4 ? '' : m));
  }

  // The drawing as an image the canvas can draw, sized by its viewBox, with its ink set to black.
  const svgImage = svg => new Promise((ok, no) => {
    const vb = /viewBox="\s*[\d.-]+\s+[\d.-]+\s+([\d.]+)\s+([\d.]+)"/.exec(svg) || [0, 600, 400];
    const w = Number(vb[1]), h = Number(vb[2]);
    const tag = svg.match(/<svg\b[^>]*>/)[0];
    let t = tag.replace(/\s(width|height|style)="[^"]*"/g, '').replace(/<svg\b/, `<svg width="${w}" height="${h}" style="color:#000"`);
    if (!/xmlns=/.test(t)) t = t.replace(/<svg\b/, '<svg xmlns="http://www.w3.org/2000/svg"');
    const img = new Image();
    img.onload = () => ok({ img, w, h }); img.onerror = no;
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.replace(tag, t));
  });
  let iconP = null;
  const icon = () => iconP || (iconP = new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = ICON; }));

  // The mark in the bottom-right corner: the app icon, then "Made with rehearsalmusic.com" with the address in bold.
  function drawMark(ctx, ic, right, base) {
    ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
    ctx.font = `600 12px ${FONT}`; const bw = ctx.measureText(SITE).width;
    ctx.font = `12px ${FONT}`; const lw = ctx.measureText('Made with ').width;
    let x = right - bw - lw - (ic ? 20 : 0);
    if (ic) { ctx.drawImage(ic, x, base - 12, 15, 15); x += 20; }
    ctx.fillStyle = '#5f6673'; ctx.fillText('Made with ', x, base);
    ctx.font = `600 12px ${FONT}`; ctx.fillStyle = '#3f4652'; ctx.fillText(SITE, x + lw, base);
  }

  async function draw(svg, title) {
    const [{ img, w, h }, ic] = await Promise.all([svgImage(ink(svg)), icon()]);
    const pad = 28, head = title ? 40 : 0, foot = 34;
    const W = w + pad * 2, H = pad + head + h + 12 + foot;
    const scale = Math.max(2, Math.min(3, 1600 / W));   // sharp on a projector, without huge files
    const c = document.createElement('canvas'); c.width = Math.round(W * scale); c.height = Math.round(H * scale);
    const ctx = c.getContext('2d'); ctx.scale(scale, scale);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    if (title) { ctx.fillStyle = '#111'; ctx.font = `700 22px ${FONT}`; ctx.textBaseline = 'alphabetic'; ctx.fillText(title, pad, pad + 22); }
    ctx.drawImage(img, pad, pad + head, w, h);
    drawMark(ctx, ic, W - 12, H - 12);
    return c;
  }
  const png = (svg, title) => draw(svg, title).then(c => new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('no picture'))), 'image/png')));

  const fileName = title => (String(title || 'chart').replace(/[\\/:*?"<>|]+/g, '').trim() || 'chart') + '.png';
  const save = (blob, title) => Promise.resolve(blob).then(b => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = fileName(title);
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    return `Saved ${a.download} to your Downloads.`;
  });
  function copy(blob, title) {
    if (navigator.clipboard && window.ClipboardItem) {
      // The clipboard item is made right away (Safari needs that), and the picture fills it when it's ready.
      return navigator.clipboard.write([new ClipboardItem({ 'image/png': Promise.resolve(blob) })])
        .then(() => 'Copied. Paste it into a slide or document (⌘V or Ctrl+V).', () => save(blob, title));
    }
    return save(blob, title);
  }

  const mark = () => `<div class="res-mark"><img src="${ICON}" alt="">Made with <b>${SITE}</b></div>`;

  window.RES_IMAGE = { ink, png, copy, save, mark, fileName };
})();
