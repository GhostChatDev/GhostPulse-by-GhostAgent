// Real Postgres from DATABASE_URL. Covers: a down email arrives within one interval of the target dying
// (three failures confirmed in the same run), one blip still sends nothing, and the dashboard refreshes itself.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { ready, closePool } from '../lib/db.js';
import { runDue } from '../lib/monitor.js';

let pool;
before(async () => { pool = await ready(); });
after(async () => { await closePool(); });
beforeEach(async () => { await pool.query('DELETE FROM alerts'); await pool.query('DELETE FROM checks'); await pool.query('DELETE FROM monitors'); });

const listen = (h) => new Promise((r) => { const s = http.createServer(h).listen(0, '127.0.0.1', () => r(s)); });
const close = (s) => new Promise((r) => { s.closeAllConnections?.(); s.close(() => r()); });

async function addMonitor(url) {
  const { rows } = await pool.query(
    `INSERT INTO monitors (name, url, interval_sec, expected_status, next_check_at)
     VALUES ('Target', $1, 300, 200, now() - interval '1 second') RETURNING *`, [url]);
  return rows[0];
}

test('killed target: down email in the first run after it dies, within one interval', async () => {
  const target = await listen((q, res) => res.end('ok'));
  const port = target.address().port;
  const m = await addMonitor(`http://127.0.0.1:${port}/`);
  const sent = [];
  const send = async (msg) => { sent.push(msg.kind); return { ok: true, detail: 'test' }; };
  const t = Date.now();
  await runDue({ now: new Date(t), send, confirmDelayMs: 1 });
  await close(target);
  await runDue({ now: new Date(t + 300_000), send, confirmDelayMs: 1 });
  assert.deepEqual(sent, ['down'], 'down email sent on the first scheduled check after the target died');
  const { rows } = await pool.query('SELECT ok FROM checks WHERE monitor_id = $1 ORDER BY checked_at', [m.id]);
  assert.deepEqual(rows.map((r) => r.ok), [true, false, false, false], 'three failed checks recorded, not one');
});

test('one blip that recovers on the re-check sends no email', async () => {
  let calls = 0;
  const target = await listen((q, res) => { calls += 1; res.statusCode = calls === 1 ? 500 : 200; res.end('ok'); });
  await addMonitor(`http://127.0.0.1:${target.address().port}/`);
  const sent = [];
  try {
    await runDue({ now: new Date(), send: async (msg) => { sent.push(msg.kind); return { ok: true }; }, confirmDelayMs: 1 });
  } finally { await close(target); }
  assert.deepEqual(sent, []);
  assert.equal(calls, 2, 'failure was re-checked once, then stopped when it passed');
});

test('dashboard reloads monitor data on a timer while open', () => {
  const src = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(src, /setInterval\([\s\S]*loadMonitors\(\)/);
  assert.match(src, /document\.hidden/);
});
