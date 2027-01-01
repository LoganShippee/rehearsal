// Turns what someone typed in the website's contact form into an email. Kept apart from index.js so it can be tested
// without Cloudflare.

const LIMITS = { name: 120, email: 160, kind: 40, school: 160, role: 160, platform: 80, message: 2500 };

// One line only: a line break in a name must never become an extra email header.
const oneLine = s => s.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();

export function readInquiry(body) {
  const q = {};
  for (const [key, max] of Object.entries(LIMITS)) {
    const text = String(body?.[key] || '').trim().slice(0, max);
    q[key] = key === 'message' ? text : oneLine(text);
  }
  q.kind ||= 'question';
  // The hidden "website" box is only ever filled in by bots.
  q.bot = Boolean(String(body?.website || '').trim());
  // Plain addresses only, because this goes into the Reply-To line.
  q.valid = Boolean(q.name) && /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(q.email);
  return q;
}

function base64(text) {
  let bin = '';
  for (const b of new TextEncoder().encode(text)) bin += String.fromCharCode(b);
  return btoa(bin);
}

// Accents and symbols in a subject have to be encoded, in pieces of at most 75 characters each.
function encodeSubject(text) {
  const parts = [];
  let part = '';
  for (const ch of text) {
    if (new TextEncoder().encode(part + ch).length > 42) { parts.push(part); part = ''; }
    part += ch;
  }
  if (part) parts.push(part);
  return parts.map(p => `=?UTF-8?B?${base64(p)}?=`).join('\r\n ');
}

export function buildEmail(q, { from, to, id, date }) {
  const text = [
    `Request type: ${q.kind}`,
    `Name: ${q.name}`,
    `Email: ${q.email}`,
    `School / District: ${q.school || '(not specified)'}`,
    `Ensembles / Role: ${q.role || '(not specified)'}`,
    `Primary Platform: ${q.platform || '(not specified)'}`,
    '',
    'Message:',
    q.message || '(no extra notes)',
  ].join('\n');
  return [
    `From: Rehearsal website <${from}>`,
    `To: <${to}>`,
    `Reply-To: <${q.email}>`,
    `Subject: ${encodeSubject(`[Rehearsal ${q.kind.toUpperCase()}] ${q.school || q.name}`)}`,
    `Message-ID: <${id}@rehearsalmusic.com>`,
    `Date: ${date.toUTCString().replace('GMT', '+0000')}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    base64(text).replace(/.{76}/g, '$&\r\n'),
    '',
  ].join('\r\n');
}
