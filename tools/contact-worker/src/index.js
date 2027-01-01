// The website's contact form (POST rehearsalmusic.com/api/inquiry). Emails the owner through Cloudflare Email Routing, so
// there is no mail key to keep. It can only send to the one address in wrangler.toml. Nothing is stored or logged.
import { EmailMessage } from 'cloudflare:email';
import { readInquiry, buildEmail } from './inquiry.js';

const FALLBACK = 'Please email privacy@rehearsalmusic.com directly.';

const reply = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
});

export default {
  async fetch(request, env) {
    if (request.method !== 'POST') return reply({ ok: false, error: 'Not found.' }, 404);

    let body;
    try {
      body = await request.json();
    } catch {
      return reply({ ok: false, error: 'Invalid request body.' }, 400);
    }
    const q = readInquiry(body);
    if (q.bot) return reply({ ok: true });
    if (!q.valid) return reply({ ok: false, error: 'Please provide your name and a valid email address.' }, 400);

    const { success } = await env.LIMIT.limit({ key: request.headers.get('CF-Connecting-IP') || 'unknown' });
    if (!success) return reply({ ok: false, error: `Too many messages at once. ${FALLBACK}` }, 429);

    try {
      const raw = buildEmail(q, { from: env.FROM, to: env.TO, id: crypto.randomUUID(), date: new Date() });
      await env.MAIL.send(new EmailMessage(env.FROM, env.TO, raw));
    } catch (e) {
      console.error('contact form email failed', e?.code || e?.name || 'error');
      return reply({ ok: false, error: `Could not deliver your message right now. ${FALLBACK}` }, 502);
    }
    return reply({ ok: true });
  },
};
