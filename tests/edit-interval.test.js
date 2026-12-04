// Real Postgres from DATABASE_URL. Editing a monitor's interval (or URL) must reschedule it now,
// not leave it waiting for the old, longer interval.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { ready, closePool } from '../lib/db.js';
import { handle } from '../lib/app.js';

let pool; let server; let base;

before(async () => {
  delete process.env.DASHBOARD_PASSWORD;
  delete process.env.VERCEL;
  pool = await ready();
  await pool.query('TRUNCATE monitors, checks, alerts, owner RESTART IDENTITY CASCADE');
  server = await new Promise((r) => { const s = http.createServer(handle).listen(0, '127.0.0.1', () => r(s)); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { await new Promise((r) => server.close(() => r())); await closePool(); });

test('shortening the interval makes the monitor due now, not after the old interval', async () => {
  const lr = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: 'correct horse battery' }) });
  assert.equal(lr.status, 200);
  const j = { 'content-type': 'application/json', cookie: lr.headers.get('set-cookie').split(';')[0] };
  const { rows } = await pool.query(
    `INSERT INTO monitors (name, url, interval_sec, expected_status, next_check_at)
     VALUES ('Daily', 'https://example.com/', 86400, 200, now() + interval '23 hours') RETURNING id`);
  const id = rows[0].id;

  const p = await fetch(`${base}/api/monitors/${id}`, { method: 'PATCH', headers: j, body: JSON.stringify({ interval_sec: 60 }) });
  assert.equal(p.status, 200);
  const { rows: after1 } = await pool.query('SELECT interval_sec, next_check_at <= now() AS due FROM monitors WHERE id = $1', [id]);
  assert.equal(after1[0].interval_sec, 60);
  assert.equal(after1[0].due, true, 'monitor is due now after shortening the interval');

  // Renaming alone does not move the schedule.
  await pool.query(`UPDATE monitors SET next_check_at = now() + interval '30 seconds' WHERE id = $1`, [id]);
  await fetch(`${base}/api/monitors/${id}`, { method: 'PATCH', headers: j, body: JSON.stringify({ name: 'Renamed' }) });
  const { rows: after2 } = await pool.query('SELECT next_check_at > now() AS later FROM monitors WHERE id = $1', [id]);
  assert.equal(after2[0].later, true);
});
