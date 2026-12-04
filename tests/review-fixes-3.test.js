// Real Postgres from DATABASE_URL. Covers: one scheduler run checks every due monitor (no 50 cap), and
// uptime counts one sample per scheduled check, so the quick confirmation re-checks don't skew it.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { ready, closePool } from '../lib/db.js';
import { runDue } from '../lib/monitor.js';

let pool;
before(async () => { pool = await ready(); });
after(async () => { await closePool(); });
beforeEach(async () => { await pool.query('DELETE FROM alerts'); await pool.query('DELETE FROM checks'); await pool.query('DELETE FROM monitors'); });

const listen = (h) => new Promise((r) => { const s = http.createServer(h).listen(0, '127.0.0.1', () => r(s)); });
const close = (s) => new Promise((r) => { s.closeAllConnections?.(); s.close(() => r()); });
const send = async () => ({ ok: true, detail: 'test' });

test('one run checks all 60 due one-minute monitors, not only 50', async () => {
  const target = await listen((q, res) => res.end('ok'));
  const url = `http://127.0.0.1:${target.address().port}/`;
  try {
    const t = Date.now();
    await pool.query(
      `INSERT INTO monitors (name, url, interval_sec, expected_status, next_check_at)
       SELECT 'M' || g, $1, 60, 200, $2::timestamptz - interval '1 second' FROM generate_series(1, 60) g`,
      [url, new Date(t)]);
    await runDue({ now: new Date(t), send, confirmDelayMs: 1 });
    const { rows } = await pool.query('SELECT count(DISTINCT monitor_id)::int AS n FROM checks');
    assert.equal(rows[0].n, 60, 'every due monitor got a check in the same run');
  } finally { await close(target); }
});

test('uptime counts each scheduled check once; confirmation re-checks are left out', async () => {
  let failing = false;
  const target = await listen((q, res) => { res.statusCode = failing ? 500 : 200; res.end('ok'); });
  try {
    const t = Date.now();
    const { rows: [m] } = await pool.query(
      `INSERT INTO monitors (name, url, interval_sec, expected_status, next_check_at)
       VALUES ('Target', $1, 300, 200, $2::timestamptz - interval '1 second') RETURNING *`,
      [`http://127.0.0.1:${target.address().port}/`, new Date(t)]);
    await runDue({ now: new Date(t), send, confirmDelayMs: 1 });
    failing = true;
    await runDue({ now: new Date(t + 300_000), send, confirmDelayMs: 1 });
    failing = false;
    await runDue({ now: new Date(t + 600_000), send, confirmDelayMs: 1 });
    await runDue({ now: new Date(t + 900_000), send, confirmDelayMs: 1 });
    const all = await pool.query('SELECT count(*)::int AS n FROM checks WHERE monitor_id = $1', [m.id]);
    assert.equal(all.rows[0].n, 6, 'the failed slot stored its two confirmation re-checks too');
    const { rows: [u] } = await pool.query('SELECT up30 FROM monitor_uptime($1, $2)', [m.id, new Date(t + 901_000)]);
    assert.equal(Number(u.up30), 75, '3 of 4 scheduled checks were up = 75%, not 3 of 6 = 50%');
  } finally { await close(target); }
});
