// Real Postgres from DATABASE_URL. Covers: no stranger can claim a deployed dashboard,
// checks keep their schedule when cron runs late, and failed alert emails are retried.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { ready, closePool } from '../lib/db.js';
import { runDue, MAX_ALERT_ATTEMPTS } from '../lib/monitor.js';
import { login, passwordState } from '../lib/auth.js';

let pool;
const listen = (h) => new Promise((r) => { const s = http.createServer(h).listen(0, '127.0.0.1', () => r(s)); });
const close = (s) => new Promise((r) => s.close(() => r()));

before(async () => { delete process.env.DASHBOARD_PASSWORD; pool = await ready(); });
after(async () => { await closePool(); });
beforeEach(async () => {
  delete process.env.VERCEL;
  await pool.query('TRUNCATE monitors, checks, alerts, owner RESTART IDENTITY CASCADE');
});

async function addMonitor(url, nextAt) {
  const { rows } = await pool.query(
    `INSERT INTO monitors (name, url, interval_sec, expected_status, next_check_at)
     VALUES ('Target', $1, 60, 200, $2) RETURNING *`, [url, nextAt]);
  return rows[0];
}

test('on Vercel without DASHBOARD_PASSWORD, the first visitor cannot set the password', async () => {
  process.env.VERCEL = '1';
  try {
    assert.equal(await passwordState(), 'unconfigured');
    assert.equal(await login('stranger-password'), null);
    const { rows } = await pool.query('SELECT count(*)::int AS n FROM owner');
    assert.equal(rows[0].n, 0, 'nothing was stored');
  } finally { delete process.env.VERCEL; }
});

test('a late cron run does not push the next check a whole interval later', async () => {
  const target = await listen((q, res) => res.end('ok'));
  const slot = new Date('2026-01-01T00:00:00Z');
  const m = await addMonitor(`http://127.0.0.1:${target.address().port}/`, slot);
  try {
    await runDue({ now: new Date(slot.getTime() + 5_000), send: async () => ({ ok: true }) });
    const { rows } = await pool.query('SELECT next_check_at FROM monitors WHERE id = $1', [m.id]);
    assert.equal(rows[0].next_check_at.toISOString(), '2026-01-01T00:01:00.000Z');
    // The next minute's run, also 5 s late, checks it again instead of skipping it.
    const second = await runDue({ now: new Date(slot.getTime() + 65_000), send: async () => ({ ok: true }) });
    assert.equal(second.length, 1);
  } finally { await close(target); }
});

test('a failed down email is sent again on a later run, and stops after the attempt limit', async () => {
  const slot = new Date('2026-01-01T00:00:00Z');
  await addMonitor('http://127.0.0.1:1/', slot); // nothing listens on port 1: every check fails
  const sent = [];
  let works = false;
  const send = async (msg) => { sent.push(msg.kind); return works ? { ok: true, detail: 'sent' } : { ok: false, detail: 'Resend timed out' }; };
  let t = slot.getTime();
  const tick = () => runDue({ now: new Date((t += 60_000) - 60_000), send, confirmDelayMs: 1 });

  await tick(); // three failures (one scheduled + two re-checks): down alert, email fails
  assert.deepEqual(sent, ['down']);
  works = true;
  await tick(); // still down: no new alert, but the failed one is retried
  assert.deepEqual(sent, ['down', 'down']);
  const { rows } = await pool.query('SELECT delivered, attempts FROM alerts');
  assert.equal(rows.length, 1, 'still one alert in the log');
  assert.equal(rows[0].delivered, true);
  assert.equal(rows[0].attempts, 2);
  await tick();
  assert.equal(sent.length, 2, 'a delivered alert is not sent again');

  await pool.query(`UPDATE alerts SET delivered = false, attempts = $1`, [MAX_ALERT_ATTEMPTS]);
  await tick();
  assert.equal(sent.length, 2, 'no sends past the attempt limit');
});
