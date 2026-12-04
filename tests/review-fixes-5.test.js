// No database needed. Covers: many alert emails sent at once stay under Resend's 2-a-second limit and all
// arrive, and a monitor expecting a 3xx checks the redirect itself instead of following it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { sendAlertEmail } from '../lib/email.js';
import { probe } from '../lib/monitor.js';

const listen = (h) => new Promise((r) => { const s = http.createServer(h).listen(0, '127.0.0.1', () => r(s)); });
const close = (s) => new Promise((r) => { s.closeAllConnections?.(); s.close(() => r()); });
const urlOf = (s) => `http://127.0.0.1:${s.address().port}`;

test('6 alert emails at once: none rate-limited, all delivered', async () => {
  const times = [];
  let limited = 0;
  // Fake Resend: 429 when a request comes less than 500 ms after the one before it.
  const fake = await listen((q, res) => {
    const now = Date.now();
    const tooSoon = times.length && now - times[times.length - 1] < 500;
    times.push(now);
    if (tooSoon) { limited++; res.statusCode = 429; res.end('rate limited'); return; }
    res.end('{"id":"x"}');
  });
  Object.assign(process.env, { RESEND_API_KEY: 'test_key', ALERT_EMAIL: 'ops@example.com', RESEND_API_URL: urlOf(fake) });
  try {
    const monitor = { name: 'Site', url: 'http://example.com' };
    const check = { status_code: null, response_ms: 1, checked_at: new Date() };
    const results = await Promise.all(Array.from({ length: 6 }, () => sendAlertEmail({ kind: 'down', monitor, check })));
    assert.equal(results.filter((r) => r.ok).length, 6, 'every email delivered');
    assert.equal(limited, 0, 'no request hit the rate limit');
  } finally {
    delete process.env.RESEND_API_KEY; delete process.env.RESEND_API_URL; delete process.env.ALERT_EMAIL;
    await close(fake);
  }
});

test('expected 301: the redirect itself is checked, not the page it points to', async () => {
  const target = await listen((q, res) => {
    if (q.url === '/old') { res.statusCode = 301; res.setHeader('location', '/new'); res.end(); return; }
    res.end('new page');
  });
  try {
    const redirect = await probe({ url: `${urlOf(target)}/old`, expected_status: 301, keyword: null });
    assert.equal(redirect.status_code, 301);
    assert.equal(redirect.ok, true, 'a working 301 counts as up');
    const followed = await probe({ url: `${urlOf(target)}/old`, expected_status: 200, keyword: 'new page' });
    assert.equal(followed.ok, true, 'expecting 200 still follows the redirect');
  } finally { await close(target); }
});
