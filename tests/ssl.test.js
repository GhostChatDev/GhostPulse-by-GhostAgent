import { test } from 'node:test';
import assert from 'node:assert/strict';
import { certificateWarning, runSslChecks } from '../lib/ssl.js';
import { ready, closePool } from '../lib/db.js';

test('fake certificate warns exactly 14 days before expiry', () => {
  const now = new Date('2026-06-01T00:00:00Z');
  assert.equal(certificateWarning('2026-06-15T00:00:00Z', now), true);
  assert.equal(certificateWarning('2026-06-15T00:00:01Z', now), false);
  assert.equal(certificateWarning('2026-05-31T00:00:00Z', now), true);
  assert.throws(() => certificateWarning('invalid', now));
});

test('SSL database warning is saved and repeat cron sends only once', async () => {
  const pool = await ready();
  let id;
  try {
    id = (await pool.query("INSERT INTO monitors(name,url) VALUES ('SSL sample','https://example.com') RETURNING id")).rows[0].id;
    let calls = 0;
    const options = { now: new Date('2026-06-01T00:00:00Z'), inspect: async () => new Date('2026-06-14T00:00:00Z'),
      send: async (message) => { if (message.monitor.id === id) { calls++; assert.equal(message.kind, 'ssl'); } return { ok: true }; } };
    await runSslChecks(pool, options);
    await runSslChecks(pool, options);
    assert.equal(calls, 1);
    const saved = (await pool.query('SELECT warned_expiry FROM ssl_checks WHERE monitor_id=$1', [id])).rows[0];
    assert.equal(saved.warned_expiry.toISOString(), '2026-06-14T00:00:00.000Z');
  } finally {
    if (id) await pool.query('DELETE FROM monitors WHERE id=$1', [id]);
    await closePool();
  }
});
