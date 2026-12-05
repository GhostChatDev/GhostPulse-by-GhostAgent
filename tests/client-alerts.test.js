import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextClientState as nextState } from '../lib/monitor.js';
import { sendClientAlert, validWebhook } from '../lib/notifications.js';
import { ready, closePool } from '../lib/db.js';
import { createClient, validateClient } from '../lib/clients.js';

test('two failures mark down once; one failure never alerts; recovery alerts once', () => {
  const initial = { state: 'up', consecutive_failures: 0 };
  const first = nextState(initial, false);
  assert.equal(first.state, 'up');
  assert.equal(first.alert, null);
  assert.equal(nextState(first, true).alert, null);
  const down = nextState(first, false);
  assert.equal(down.state, 'down');
  assert.equal(down.consecutive_failures, 2);
  assert.equal(down.alert, 'down');
  assert.equal(nextState(down, false).alert, null);
  const recovered = nextState(down, true);
  assert.equal(recovered.alert, 'recovery');
  assert.equal(recovered.consecutive_failures, 0);
  assert.equal(nextState(recovered, true).alert, null);
});

test('webhook validation allows Slack and Discord, not arbitrary or redirected destinations', () => {
  assert.ok(validWebhook('https://hooks.slack.com/services/demo/route/token'));
  assert.ok(validWebhook('https://discord.com/api/webhooks/123/demo-token'));
  for (const url of ['http://hooks.slack.com/services/a/b/c', 'https://example.com/hook',
    'https://hooks.slack.com.evil.example/services/a/b/c', 'https://user:pass@hooks.slack.com/services/a/b/c']) {
    assert.equal(validWebhook(url), false);
    assert.ok(validateClient({ webhook_url: url }, true).errors.length);
  }
});

test('database: client alert destinations persist and each channel is delivered once per alert', async () => {
  const pool = await ready();
  let client;
  let monitor;
  try {
    const value = validateClient({ name: 'Example Studio', slug: `alert-test-${Date.now()}`,
      contact_email: 'alerts@example.com', webhook_url: 'https://hooks.slack.com/services/demo/route/token' });
    assert.deepEqual(value.errors, []);
    client = await createClient(pool, value.value);
    const saved = await pool.query('SELECT contact_email, webhook_url FROM clients WHERE id = $1', [client.id]);
    assert.equal(saved.rows[0].contact_email, value.value.contact_email);
    assert.equal(saved.rows[0].webhook_url, value.value.webhook_url);
    monitor = (await pool.query("INSERT INTO monitors (name, url, client_id) VALUES ('Example site', 'https://example.com', $1) RETURNING *", [client.id])).rows[0];
    const delivered = [];
    const transports = {
      email: async (msg) => { delivered.push(['email', msg.to, msg.kind]); return { ok: true, detail: 'test email' }; },
      webhook: async (url, msg) => { delivered.push(['webhook', url, msg.kind]); return { ok: true, detail: 'test webhook' }; },
    };
    for (const kind of ['down', 'recovery']) {
      const alert = (await pool.query('INSERT INTO alerts (monitor_id, monitor_name, kind) VALUES ($1,$2,$3) RETURNING id', [monitor.id, monitor.name, kind])).rows[0];
      const msg = { monitor, alertId: alert.id, kind, check: { checked_at: new Date(), status_code: kind === 'down' ? 503 : 200 } };
      assert.equal((await sendClientAlert(pool, msg, transports)).ok, true);
      assert.equal((await sendClientAlert(pool, msg, transports)).ok, true);
      const rows = await pool.query('SELECT channel FROM alert_deliveries WHERE alert_id = $1 ORDER BY channel', [alert.id]);
      assert.deepEqual(rows.rows.map((r) => r.channel), ['email', 'webhook']);
    }
    assert.deepEqual(delivered.map((r) => [r[0], r[2]]), [['email', 'down'], ['webhook', 'down'], ['email', 'recovery'], ['webhook', 'recovery']]);
    assert.ok(delivered.filter((r) => r[0] === 'email').every((r) => r[1] === client.contact_email));
    assert.ok(delivered.filter((r) => r[0] === 'webhook').every((r) => r[1] === client.webhook_url));
    await pool.query('UPDATE clients SET contact_email = NULL, webhook_url = NULL WHERE id = $1', [client.id]);
    assert.equal((await sendClientAlert(pool, { monitor, kind: 'down' }, transports)).ok, false);
    assert.equal(delivered.length, 4, 'no agency inbox fallback for assigned clients');
  } finally {
    if (monitor) await pool.query('DELETE FROM monitors WHERE id = $1', [monitor.id]);
    if (client) await pool.query('DELETE FROM clients WHERE id = $1', [client.id]);
    await closePool();
  }
});
