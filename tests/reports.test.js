import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monthWindow, summarize, clientReport, sendMonthlyReports, renderReport } from '../lib/reports.js';
import { ready, closePool } from '../lib/db.js';

test('fixed calendar sample excludes confirmations and the next month', () => {
  const window = monthWindow(new Date('2026-03-01T12:00:00Z'));
  assert.equal(window.start.toISOString(), '2026-02-01T00:00:00.000Z');
  const sample = { checked_at: '2026-02-14T00:00:00Z', ok: true, status_code: 200, response_ms: 100 };
  const summary = summarize([sample, { ...sample, ok: false, response_ms: 300 }, { ...sample, confirm: true },
    { ...sample, checked_at: window.end }], [{ kind: 'down', created_at: sample.checked_at }], window);
  assert.deepEqual(summary, { checks: 2, uptime: 50, average: 200, incidents: 1 });
  assert.equal(summarize([], [], window).uptime, null);
  assert.match(renderReport({ client: { name: '<Example>' }, month: '2026-02', ...summary }), /&lt;Example&gt;/);
});

test('database monthly report reads real samples, sends on the first and deduplicates retries', async () => {
  const pool = await ready();
  let id;
  try {
    id = (await pool.query("INSERT INTO clients(name, slug, contact_email) VALUES ('Report sample', $1, 'report@example.com') RETURNING id", [`report-${Date.now()}`])).rows[0].id;
    const monitor = (await pool.query("INSERT INTO monitors(name,url,client_id) VALUES ('Report monitor','https://example.com',$1) RETURNING id", [id])).rows[0].id;
    await pool.query("INSERT INTO checks(monitor_id,checked_at,ok,status_code,response_ms) VALUES ($1,'2026-02-14',true,200,120),($1,'2026-02-15',false,503,280)", [monitor]);
    await pool.query("INSERT INTO alerts(monitor_id,monitor_name,kind,created_at) VALUES ($1,'Report monitor','down','2026-02-15')", [monitor]);
    const now = new Date('2026-03-01T01:00:00Z');
    const r = await clientReport(pool, id, now);
    assert.equal(r.uptime, 50); assert.equal(r.average, 200); assert.equal(r.incidents, 1);
    let calls = 0;
    const send = async (msg) => { if (msg.to === 'report@example.com') calls++; return { ok: true }; };
    assert.deepEqual(await sendMonthlyReports(pool, { now: new Date('2026-03-02'), send }), []);
    await sendMonthlyReports(pool, { now, send });
    await sendMonthlyReports(pool, { now, send });
    assert.equal(calls, 1);
    assert.equal((await pool.query('SELECT body FROM monthly_reports WHERE client_id=$1', [id])).rows.length, 1);
  } finally {
    if (id) { await pool.query('DELETE FROM monitors WHERE client_id=$1', [id]); await pool.query('DELETE FROM clients WHERE id=$1', [id]); }
    await closePool();
  }
});
