// Cloudflare Pages Advanced Mode Worker for rehearsalmusic.com
// Keeps downloads, release notes, homework portal URLs, and inquiry forms on
// a single domain (rehearsalmusic.com) so school web filters never block GitHub.

const GITHUB_OWNER = 'LoganShippee';
const GITHUB_REPO = 'rehearsal';
const GITHUB_LATEST_DL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest/download`;

const ALLOWED_DOWNLOADS = {
  'Rehearsal.zip': 'application/zip',
  'Rehearsal-Setup.exe': 'application/vnd.microsoft.portable-executable',
  'Rehearsal-Windows.zip': 'application/zip',
  'latest.json': 'application/json; charset=utf-8',
  'latest.json.sig': 'text/plain; charset=utf-8',
};

const REDIRECTS = {
  '/app': 'https://app.rehearsalmusic.com/',
  '/app/': 'https://app.rehearsalmusic.com/',
  '/demo': 'https://app.rehearsalmusic.com/',
  '/demo.html': 'https://app.rehearsalmusic.com/',
  '/hw': 'https://app.rehearsalmusic.com/hw',
  '/hw/': 'https://app.rehearsalmusic.com/hw',
  '/demo/app': 'https://app.rehearsalmusic.com/',
  '/sdpc': '/privacy-sdpc',
  '/it': '/it-whitelisting',
};

// Short links for promo videos: rehearsalmusic.com/yt lands on the homepage and counts as "yt".
const PROMO_LINKS = {
  '/yt': 'yt', '/youtube': 'yt', '/tt': 'tiktok', '/tiktok': 'tiktok',
  '/ig': 'ig', '/insta': 'ig', '/fb': 'fb', '/reddit': 'reddit',
};
const PROMO_SOURCES = new Set(Object.values(PROMO_LINKS));
// Only the site's real pages are counted. Anything else isn't: scanner bots that pose as browsers
// try thousands of made-up addresses (/wp-login.php, /.env…) and once made up most of the count.
// Those now get 404.html with a 404 status, which isn't counted either.
const COUNTED_PAGES = new Set(['/', '/download', '/pricing', '/faq', '/schools', '/homework', '/devices',
  '/contact', '/changelog', '/privacy', '/privacy-sdpc', '/it-whitelisting',
  '/daily-warmup', '/teacher-bundles', '/alto-sax-fingering-chart',
  '/bass-clarinet-fingering-chart', '/clarinet-fingering-chart', '/euphonium-fingering-chart',
  '/flute-fingering-chart', '/french-horn-fingering-chart', '/tenor-sax-fingering-chart',
  '/trombone-fingering-chart', '/trumpet-fingering-chart', '/tuba-fingering-chart',
  '/rhythm-generator', '/sight-reading-generator', '/worksheet-generator', '/metronome',
  '/online-piano', '/staff-paper', '/concert-pitch',
  '/free-tools', '/resources', '/fingering-charts', '/band-transposition-chart', '/rhythm-counting-systems',
  '/sight-reading-exercises', '/music-theory-worksheets', '/choir-warmups', '/solfege-hand-signs',
  '/music-terms-and-symbols']);
const BOT_RE =/bot|crawl|spider|slurp|preview|monitor|curl|wget|python|headless|lighthouse|facebookexternalhit|embedly/i;

// Visit counting happens here on the server, never in the page, so the site still runs no tracking
// script and sets no cookie. Only the page, the link source and the day are sent (to
// api.rehearsalmusic.com/api/visit, which needs the shared VISIT_KEY); nothing about the visitor.
function countVisit(request, env, ctx, url, res) {
  if (!env.VISIT_KEY || !ctx || url.hostname !== 'rehearsalmusic.com') return;
  if (request.method !== 'GET' || !res.ok || !(res.headers.get('Content-Type') || '').includes('text/html')) return;
  if (BOT_RE.test(request.headers.get('User-Agent') || '')) return;
  if (/prefetch|prerender/i.test(request.headers.get('Sec-Purpose') || request.headers.get('Purpose') || '')) return;
  const page = url.pathname.toLowerCase().replace(/\.html$/, '').replace(/\/index$/, '/').replace(/(.)\/+$/, '$1');
  if (!COUNTED_PAGES.has(page)) return;
  let src = (url.searchParams.get('src') || '').toLowerCase();
  if (!PROMO_SOURCES.has(src)) src = '';
  const api = env.VISIT_API || 'https://api.rehearsalmusic.com';
  ctx.waitUntil(fetch(`${api}/api/visit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Visit-Key': env.VISIT_KEY },
    body: JSON.stringify({ page, src }),
  }).catch(() => { }));
}

function jsonResponse(obj, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...extraHeaders,
    },
  });
}

function addSecurityHeaders(res) {
  const headers = new Headers(res.headers);
  if (!headers.has('X-Content-Type-Options')) headers.set('X-Content-Type-Options', 'nosniff');
  if (!headers.has('Referrer-Policy')) headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (!headers.has('X-Frame-Options')) headers.set('X-Frame-Options', 'SAMEORIGIN');
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

async function handleDownload(file, env) {
  const contentType = ALLOWED_DOWNLOADS[file];
  if (!contentType) {
    return jsonResponse({ error: 'Unknown download file' }, 404);
  }

  const isMetadata = file === 'latest.json' || file === 'latest.json.sig';
  const cacheControl = isMetadata ? 'public, max-age=300' : 'public, max-age=1800';

  if (env.RELEASES_BUCKET) {
    try {
      const obj = await env.RELEASES_BUCKET.get(`latest/${file}`);
      if (obj) {
        const headers = new Headers();
        headers.set('Content-Type', contentType);
        headers.set('Cache-Control', cacheControl);
        headers.set('X-Content-Type-Options', 'nosniff');
        if (!isMetadata) headers.set('Content-Disposition', `attachment; filename="${file}"`);
        return new Response(obj.body, { status: 200, headers });
      }
    } catch { }
  }

  const upstream = await fetch(`${GITHUB_LATEST_DL}/${encodeURIComponent(file)}`, {
    headers: { 'User-Agent': 'rehearsalmusic.com-edge' },
    cf: { cacheEverything: true, cacheTtl: isMetadata ? 300 : 1800 },
  });
  if (!upstream.ok) {
    return new Response('Release artifact temporarily unavailable.', { status: 502 });
  }

  const headers = new Headers();
  headers.set('Content-Type', contentType);
  headers.set('Cache-Control', cacheControl);
  headers.set('X-Content-Type-Options', 'nosniff');
  if (!isMetadata) {
    headers.set('Content-Disposition', `attachment; filename="${file}"`);
  }
  const len = upstream.headers.get('Content-Length');
  if (len) headers.set('Content-Length', len);
  return new Response(upstream.body, { status: 200, headers });
}

async function handleInquiry(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: 'Invalid request body.' }, 400);
  }

  // Silent honeypot success to deter bots
  if (body && String(body.website || '').trim()) {
    return jsonResponse({ ok: true });
  }

  const name = String(body?.name || '').trim().slice(0, 120);
  const email = String(body?.email || '').trim().slice(0, 160);
  const kind = String(body?.kind || 'demo').trim().slice(0, 40);
  const school = String(body?.school || '').trim().slice(0, 160);
  const role = String(body?.role || '').trim().slice(0, 160);
  const platform = String(body?.platform || '').trim().slice(0, 80);
  const message = String(body?.message || '').trim().slice(0, 2500);

  if (!name || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return jsonResponse({ ok: false, error: 'Please provide your name and a valid email address.' }, 400);
  }

  if (!env.RESEND_API_KEY) {
    return jsonResponse({
      ok: false,
      error: 'Web form email is not configured yet. Please email privacy@rehearsalmusic.com directly.',
    }, 503);
  }

  const from = env.FROM_EMAIL || 'Rehearsal <noreply@rehearsalmusic.com>';
  const to = env.INQUIRY_TO_EMAIL || 'privacy@rehearsalmusic.com';
  const subject = `[Rehearsal ${kind.toUpperCase()}] ${school || name}`;
  const text = [
    `Request type: ${kind}`,
    `Name: ${name}`,
    `Email: ${email}`,
    `School / District: ${school || '(not specified)'}`,
    `Ensembles / Role: ${role || '(not specified)'}`,
    `Primary Platform: ${platform || '(not specified)'}`,
    '',
    'Message:',
    message || '(no extra notes)',
  ].join('\n');

  const resendRes = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [to],
      reply_to: email,
      subject,
      text,
    }),
  });

  if (!resendRes.ok) {
    return jsonResponse({
      ok: false,
      error: 'Could not deliver message right now. Please email privacy@rehearsalmusic.com.',
    }, 502);
  }

  return jsonResponse({ ok: true });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;

    const promo = PROMO_LINKS[path.replace(/\/+$/, '').toLowerCase()];
    if (promo) return Response.redirect(`${url.origin}/?src=${promo}`, 302);

    if (url.hostname === 'www.rehearsalmusic.com') {
      return Response.redirect(`https://rehearsalmusic.com${path}${url.search}`, 301);
    }

    if (request.method === 'POST' && path === '/api/inquiry') {
      return handleInquiry(request, env);
    }
    if ((request.method === 'GET' || request.method === 'HEAD') && path.startsWith('/dl/')) {
      const file = decodeURIComponent(path.slice(4));
      return handleDownload(file, env);
    }

    const redir = REDIRECTS[path];
    if (redir) {
      const target = new URL(redir, url.origin);
      if (url.search && !target.search) {
        target.search = url.search;
      } else if (url.search && target.search) {
        const merged = new URLSearchParams(target.search);
        for (const [k, v] of url.searchParams.entries()) merged.set(k, v);
        target.search = `?${merged.toString()}`;
      }
      return Response.redirect(target.toString(), 302);
    }

    const res = await env.ASSETS.fetch(request);
    countVisit(request, env, ctx, url, res);
    return addSecurityHeaders(res);
  },
};
