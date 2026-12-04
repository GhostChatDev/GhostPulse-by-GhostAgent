// Runs against a real Postgres from DATABASE_URL (CI provides one). Every test resets the tables.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { ready, closePool } from '../lib/db.js';
import { nextState, runDue, listMonitors, probe, FAILS_BEFORE_ALERT } from '../lib/monitor.js';
import { handle, validateMonitor } from '../lib/app.js';
import { login, validToken } from '../lib/auth.js';
import { sendAlertEmail } from '../lib/email.js';

let pool;
let app;
let base;

function listen(handler) {
  return new Promise((resolve) => {
    const s = http.createServer(handler).listen(0, '127.0.0.1', () => resolve(s));
  });
}
const urlOf = (s) => `http://127.0.0.1:${s.address().port}`;
const close = (s) => new Promise((r) => s.close(() => r()));

before(async () => {
  delete process.env.DASHBOARD_PASSWORD;
  process.env.STATUS_SLUG = 'acme';
  process.env.BUSINESS_NAME = 'Acme Clinics';
  process.env.BRAND_ACCENT = '#123456';
  pool = await ready();
  app = await listen((req, res) => handle(req, res));
  base = urlOf(app);
});
after(async () => {
  await close(app);
  await closePool();
});
beforeEach(async () => {
  await pool.query('TRUNCATE monitors, checks, alerts, owner RESTART IDENTITY CASCADE');
});

async function addMonitor(fields) {
  const { rows } = await pool.query(
    `INSERT INTO monitors (name, url, interval_sec, expected_status, keyword)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [fields.name || 'Target', fields.url, fields.interval_sec || 60, fields.expected_status || 200, fields.keyword || null],
  );
  return rows[0];
}

test('nextState: one blip does not alert; three failures alert once; success after down alerts recovery', () => {
  assert.equal(FAILS_BEFORE_ALERT, 3);
  let s = { state: 'up', consecutive_failures: 0 };
  s = nextState(s, false); assert.equal(s.alert, null); assert.equal(s.state, 'up');
  s = nextState(s, true); assert.equal(s.alert, null); assert.equal(s.consecutive_failures, 0);
  s = nextState(s, false); s = nextState(s, false);
  assert.equal(s.alert, null);
  s = nextState(s, false); assert.equal(s.alert, 'down'); assert.equal(s.state, 'down');
  s = nextState(s, false); assert.equal(s.alert, null, 'no repeat alert while still down');
  s = nextState(s, true); assert.equal(s.alert, 'recovery'); assert.equal(s.state, 'up');
});

test('probe records status code, response ms and keyword presence', async () => {
  const target = await listen((req, res) => res.end('service healthy'));
  try {
    const hit = await probe({ url: urlOf(target), expected_status: 200, keyword: 'healthy' });
    assert.equal(hit.ok, true); assert.equal(hit.status_code, 200); assert.equal(hit.keyword_found, true);
    assert.equal(typeof hit.response_ms, 'number');
    const miss = await probe({ url: urlOf(target), expected_status: 200, keyword: 'maintenance' });
    assert.equal(miss.ok, false); assert.equal(miss.keyword_found, false);
    const wrong = await probe({ url: urlOf(target), expected_status: 204, keyword: null });
    assert.equal(wrong.ok, false);
  } finally { await close(target); }
});

test('kill the target: down email after 3 failed checks, recovery email when it is back, both logged', async () => {
  const target = await listen((req, res) => res.end('ok'));
  const port = target.address().port;
  const m = await addMonitor({ url: `http://127.0.0.1:${port}/` });
  const sent = [];
  const send = async (msg) => { sent.push(msg.kind); return { ok: true, detail: 'test' }; };
  let t = Date.now();
  const tick = () => runDue({ now: new Date((t += 60_000)), send, confirmDelayMs: 1 });

  await tick();
  assert.deepEqual(sent, [], 'no alert while the target is up');
  await close(target); // target killed
  await tick(); // first failure is confirmed by two quick re-checks in the same run
  assert.deepEqual(sent, ['down']);
  const fails = await pool.query('SELECT count(*)::int AS n FROM checks WHERE monitor_id = $1 AND NOT ok', [m.id]);
  assert.equal(fails.rows[0].n, 3, 'alert only after 3 consecutive failed checks');
  await tick();
  assert.deepEqual(sent, ['down'], 'no repeat while down');

  const back = await new Promise((r) => { const s = http.createServer((q, res) => res.end('ok')).listen(port, '127.0.0.1', () => r(s)); });
  try {
    await tick();
    assert.deepEqual(sent, ['down', 'recovery']);
  } finally { await close(back); }

  const { rows } = await pool.query('SELECT kind, created_at, delivered FROM alerts WHERE monitor_id = $1 ORDER BY id', [m.id]);
  assert.deepEqual(rows.map((r) => r.kind), ['down', 'recovery']);
  assert.ok(rows.every((r) => r.created_at instanceof Date && r.delivered === true));
});

test('a monitor is not checked before its interval and paused monitors are skipped', async () => {
  const target = await listen((req, res) => res.end('ok'));
  try {
    const m = await addMonitor({ url: urlOf(target), interval_sec: 300 });
    const now = Date.now();
    assert.equal((await runDue({ now: new Date(now + 1000) })).length, 1);
    assert.equal((await runDue({ now: new Date(now + 60_000) })).length, 0, 'not due yet');
    assert.equal((await runDue({ now: new Date(now + 302_000) })).length, 1);
    await pool.query('UPDATE monitors SET paused = true WHERE id = $1', [m.id]);
    assert.equal((await runDue({ now: new Date(now + 999_000) })).length, 0, 'paused');
  } finally { await close(target); }
});

test('uptime 24h / 7d / 30d and average response time come from stored checks', async () => {
  const m = await addMonitor({ url: 'http://127.0.0.1:9/' });
  const now = new Date('2026-12-01T12:00:00Z');
  const h = 3600_000;
  const rows = [
    [1, true, 100], [2, false, null], // inside 24h: 50%, avg 100
    [48, true, 300], [72, true, 300], // inside 7d
    [24 * 20, false, 500],            // inside 30d only
    [24 * 40, false, 999],            // outside 30d: ignored
  ];
  for (const [hoursAgo, ok, ms] of rows) {
    await pool.query('INSERT INTO checks (monitor_id, checked_at, ok, status_code, response_ms) VALUES ($1,$2,$3,$4,$5)',
      [m.id, new Date(now - hoursAgo * h), ok, ms == null ? null : 200, ms]);
  }
  const [r] = await listMonitors({ now });
  assert.equal(r.up24, 50);
  assert.equal(r.up7, 75);
  assert.equal(r.up30, 60);
  assert.equal(r.avg24, 100);
  assert.equal(r.avg30, 300);
  assert.equal(r.checks30, 5);
});

test('validateMonitor enforces URL, 1-minute minimum interval and expected status', () => {
  assert.equal(validateMonitor({ name: 'Site', url: 'https://example.com', interval_sec: 60, expected_status: 200 }).errors.length, 0);
  assert.ok(validateMonitor({ name: 'Site', url: 'ftp://example.com', interval_sec: 60 }).errors.length);
  assert.ok(validateMonitor({ name: 'Site', url: 'https://example.com', interval_sec: 30 }).errors.length);
  assert.ok(validateMonitor({ name: '', url: 'https://example.com', interval_sec: 60 }).errors.length);
});

test('one dashboard password: first one is kept, a wrong one is refused, tokens validate', async () => {
  assert.equal(await login('short'), null);
  const token = await login('correct horse battery');
  assert.ok(token && (await validToken(token)));
  assert.equal(await login('wrong password here'), null);
  assert.equal(await validToken(`${Date.now() + 1000}.forged`), false);
});

test('dashboard API needs the password; add, pause, edit and delete a monitor', async () => {
  assert.equal((await fetch(`${base}/api/monitors`)).status, 401);
  const lr = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: 'correct horse battery' }) });
  assert.equal(lr.status, 200);
  const cookie = lr.headers.get('set-cookie').split(';')[0];
  const j = { 'content-type': 'application/json', cookie };
  const add = await fetch(`${base}/api/monitors`, { method: 'POST', headers: j, body: JSON.stringify({ name: 'API', url: 'https://example.com/health', interval_sec: 120, expected_status: 200, keyword: 'ok' }) });
  assert.equal(add.status, 201);
  const { monitor } = await add.json();
  const p = await fetch(`${base}/api/monitors/${monitor.id}`, { method: 'PATCH', headers: j, body: JSON.stringify({ paused: true, name: 'API v2' }) });
  assert.equal(p.status, 200);
  const edited = (await p.json()).monitor;
  assert.equal(edited.paused, true); assert.equal(edited.name, 'API v2');
  assert.equal((await fetch(`${base}/api/monitors/${monitor.id}`, { method: 'DELETE', headers: j })).status, 200);
  assert.equal((await (await fetch(`${base}/api/monitors`, { headers: j })).json()).monitors.length, 0);
});

test('public status page loads without login and shows uptime read from the database', async () => {
  const m = await addMonitor({ name: 'Patient portal', url: 'http://127.0.0.1:9/' });
  await pool.query("UPDATE monitors SET state = 'up' WHERE id = $1", [m.id]);
  for (const ok of [true, true, true, false]) {
    await pool.query('INSERT INTO checks (monitor_id, checked_at, ok, status_code, response_ms) VALUES ($1, now() - interval \'1 hour\', $2, 200, 50)', [m.id, ok]);
  }
  const res = await fetch(`${base}/status/acme`);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /Patient portal/);
  assert.match(html, /75\.00% uptime, 30 days/);
  assert.match(html, /Acme Clinics/);
  assert.match(html, /#123456/);
  assert.equal((await fetch(`${base}/status/other`)).status, 404);
});

test('alert email goes to Resend with the API key; missing config is reported, not thrown', async () => {
  delete process.env.RESEND_API_KEY;
  assert.equal((await sendAlertEmail({ kind: 'down', monitor: { name: 'A', url: 'u' }, check: { checked_at: new Date() } })).ok, false);
  let got;
  const fake = await listen(async (req, res) => {
    let b = ''; for await (const c of req) b += c;
    got = { auth: req.headers.authorization, path: req.url, body: JSON.parse(b) };
    res.end('{"id":"x"}');
  });
  try {
    Object.assign(process.env, { RESEND_API_KEY: 'test_key', ALERT_EMAIL: 'ops@example.com', RESEND_API_URL: urlOf(fake) });
    const r = await sendAlertEmail({ kind: 'recovery', monitor: { name: 'Portal', url: 'https://example.com' }, check: { status_code: 200, response_ms: 40, checked_at: new Date() } });
    assert.equal(r.ok, true);
    assert.equal(got.path, '/emails'); assert.equal(got.auth, 'Bearer test_key');
    assert.deepEqual(got.body.to, ['ops@example.com']); assert.match(got.body.subject, /RECOVERED: Portal/);
  } finally {
    delete process.env.RESEND_API_KEY; delete process.env.RESEND_API_URL;
    await close(fake);
  }
});
