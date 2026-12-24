// The website contact form's email: node tests/contact-form-test.mjs
import assert from 'node:assert/strict';
import { readInquiry, buildEmail } from '../tools/contact-worker/src/inquiry.js';

const make = body => {
  const q = readInquiry(body);
  const raw = buildEmail(q, { from: 'a@x.com', to: 'b@x.com', id: '1', date: new Date(0) });
  const [head, text] = raw.split('\r\n\r\n');
  return { q, head, text: Buffer.from(text, 'base64').toString('utf8') };
};
const good = { name: 'José Peña', email: 'jose@school.org', kind: 'po', school: 'Peña École 🎵 '.repeat(8), message: 'Hi\nthere ♭' };

const a = make(good);
assert.ok(a.q.valid && !a.q.bot);
assert.match(a.head, /^Reply-To: <jose@school\.org>$/m);
assert.match(a.text, /Name: José Peña/);
assert.match(a.text, /Hi\nthere ♭$/);
assert.ok(a.head.split('\r\n').every(l => l.length <= 100 && /^[\x20-\x7e]*$/.test(l)));
const subject = [...a.head.matchAll(/=\?UTF-8\?B\?([^?]+)\?=/g)].map(m => Buffer.from(m[1], 'base64').toString('utf8')).join('');
assert.equal(subject, `[Rehearsal PO] ${a.q.school}`);

// Nobody can add their own headers or recipients.
const b = make({ ...good, name: 'x\r\nBcc: c@x.com', school: 'y\r\nBcc: c@x.com', kind: 'z\r\nBcc: c@x.com' });
assert.doesNotMatch(b.head, /^Bcc/m);
for (const email of ['', 'nope', 'a@b', 'a@b.com>\r\nBcc: c@x.com', 'a@b.com,c@x.com', 'a b@c.com']) assert.equal(readInquiry({ ...good, email }).valid, false, email);
assert.equal(readInquiry({ ...good, name: ' ' }).valid, false);
assert.equal(readInquiry({ ...good, website: 'spam' }).bot, true);
assert.equal(readInquiry(null).valid, false);
assert.equal(readInquiry({ ...good, message: 'm'.repeat(9999) }).message.length, 2500);
console.log('contact form: all checks passed');
