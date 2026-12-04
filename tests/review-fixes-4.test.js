// Real Postgres from DATABASE_URL. Covers: failed alert emails are retried at the same time, so 30 slow
// retries finish in about one send's time instead of 30 in a row (which could pass the cron time limit).
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { ready, closePool } from '../lib/db.js';
import { retryAlerts } from '../lib/monitor.js';

let pool;
before(async () => { pool = await ready(); });
after(async () => { await closePool(); });
beforeEach(async () => { await pool.query('DELETE FROM alerts'); await pool.query('DELETE FROM checks'); await pool.query('DELETE FROM monitors'); });

test('30 failed down emails are retried in parallel and all get delivered', async () => {
  const now = new Date();
  await pool.query(
    `WITH m AS (
       INSERT INTO monitors (name, url, interval_sec, expected_status, next_check_at)
       SELECT 'M' || g, 'http://127.0.0.1:9/', 60, 200, $1::timestamptz + interval '1 hour'
       FROM generate_series(1, 30) g RETURNING id, name)
     INSERT INTO alerts (monitor_id, monitor_name, kind, created_at, detail, attempts, last_attempt_at)
     SELECT id, name, 'down', $1::timestamptz - interval '2 minutes', 'Resend unavailable', 1,
            $1::timestamptz - interval '2 minutes' FROM m`,
    [now]);
  const send = async () => { await new Promise((r) => setTimeout(r, 200)); return { ok: true, detail: 'sent' }; };
  const t = Date.now();
  await retryAlerts(pool, now, send);
  const took = Date.now() - t;
  assert.ok(took < 3000, `30 retries of 200 ms took ${took} ms; one after another would take 6000 ms`);
  const { rows } = await pool.query('SELECT count(*)::int AS n FROM alerts WHERE delivered');
  assert.equal(rows[0].n, 30, 'every retried alert was delivered');
});
