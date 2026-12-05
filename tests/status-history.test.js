// Runs against a real Postgres from TEST_DATABASE_URL, in its own throw-away schema (nothing else is touched).
// Proves the 90 status bars and the Incidents number come from real saved history, not the current state.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import pg from 'pg';
import { isolateClientDatabase } from './helpers/client-database.js';
import { renderStatusPage } from '../lib/status-page.js';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const skip = testDatabaseUrl ? false : 'set TEST_DATABASE_URL to run the status history database test';
const originalDatabaseUrl = process.env.DATABASE_URL;
let admin; let isolated; let pool; let server; let base; let lib;

before(async () => {
  if (skip) return;
  admin = new pg.Pool({ connectionString: testDatabaseUrl, max: 1 });
  isolated = await isolateClientDatabase(testDatabaseUrl, admin);
  process.env.DATABASE_URL = isolated.connectionString;
  delete process.env.DASHBOARD_PASSWORD;
  delete process.env.VERCEL;
  process.env.STATUS_SLUG = 'acme';
  const db = await import('../lib/db.js');
  pool = await db.ready();
  assert.match((await pool.query('SELECT current_schema() AS name')).rows[0].name, /^client_test_[a-f0-9]{32}$/);
  lib = { db, monitor: await import('../lib/monitor.js'), app: await import('../lib/app.js') };
  server = await new Promise((r) => { const s = http.createServer(lib.app.handle).listen(0, '127.0.0.1', () => r(s)); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  if (skip) return;
  await new Promise((r) => server.close(() => r()));
  await lib.db.closePool();
  await isolated.cleanup();
  await admin.end();
  process.env.DATABASE_URL = originalDatabaseUrl;
});

const now = new Date('2026-06-15T12:00:00Z');
const daysAgo = (n, hour = 10) => new Date(Date.UTC(2026, 5, 15 - n, hour));

async function monitor(name) {
  const { rows } = await pool.query(`INSERT INTO monitors (name, url, state) VALUES ($1, 'https://example.com', 'up') RETURNING id`, [name]);
  return rows[0].id;
}
async function check(id, at, ok, confirm = false) {
  await pool.query('INSERT INTO checks (monitor_id, checked_at, ok, confirm) VALUES ($1, $2, $3, $4)', [id, at, ok, confirm]);
}

test('a past failed day is red even when the monitor is up again now; no-check days are empty', { skip }, async () => {
  const id = await monitor('Website');
  await check(id, daysAgo(3), true);
  await check(id, daysAgo(2), false);
  await check(id, daysAgo(2, 11), true);
  await check(id, daysAgo(1), true);
  await check(id, daysAgo(1, 11), false, true); // a quick re-check: not a scheduled check, not counted
  await check(id, daysAgo(0), true);
  await pool.query(`INSERT INTO alerts (monitor_id, monitor_name, kind, created_at) VALUES ($1, 'Website', 'down', $2), ($1, 'Website', 'recovery', $3), ($1, 'Website', 'down', $4)`,
    [id, daysAgo(2), daysAgo(2, 11), daysAgo(45)]);

  const h = await lib.monitor.statusHistory({ now });
  assert.equal(h.days.length, 90);
  assert.equal(h.days[89].day, '2026-06-15');
  assert.equal(h.days[87].day, '2026-06-13');
  assert.deepEqual([h.days[86].failed, h.days[87].failed, h.days[88].failed, h.days[89].failed], [0, 1, 0, 0]);
  assert.equal(h.days[88].checks, 1, 'confirm re-checks are not counted');
  assert.equal(h.days[10].checks, 0);
  assert.equal(h.incidents30, 1, 'only down alerts in the last 30 days count');

  const html = renderStatusPage({ name: 'Acme', slug: 'acme', accent: '#0F7A57', logo: null },
    [{ name: 'Website', state: 'up', checks30: 4, up30: 75, avg30: 120 }], h);
  const bars = [...html.matchAll(/<span class="day (good|bad|empty)"/g)].map((m) => m[1]);
  assert.equal(bars.length, 90);
  assert.deepEqual(bars.slice(86), ['good', 'bad', 'good', 'good']);
  assert.equal(bars.filter((b) => b === 'bad').length, 1);
  assert.equal(bars.slice(0, 86).every((b) => b === 'empty'), true, 'days without checks are never shown as green');
});

test('the public status route sends real history', { skip }, async () => {
  const id = await monitor('Shop');
  await check(id, new Date(), false);
  const res = await fetch(`${base}/api/status/acme`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.history.days.length, 90);
  assert.equal(body.history.days[89].failed, 1);
  const page = await (await fetch(`${base}/status/acme`)).text();
  assert.equal((page.match(/<span class="day bad"/g) || []).length, 1);
});
