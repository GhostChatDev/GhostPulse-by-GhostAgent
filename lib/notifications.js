import { sendAlertEmail } from './email.js';

// Webhook credentials stay on the server. Only the two supported providers are accepted.
export function validWebhook(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && !u.username && !u.password && !u.port && !u.hash &&
      ((u.hostname === 'hooks.slack.com' && /^\/services\/[^/]+\/[^/]+\/[^/]+$/.test(u.pathname)) ||
       (['discord.com', 'discordapp.com'].includes(u.hostname) && /^\/api\/webhooks\/\d+\/[^/]+$/.test(u.pathname)));
  } catch { return false; }
}

export async function sendWebhook(url, { kind, monitor, check }) {
  const text = `${kind === 'ssl' ? 'SSL EXPIRY' : kind === 'down' ? 'DOWN' : 'RECOVERED'}: ${monitor.name}\n${monitor.url}\n${check.error || `HTTP ${check.status_code ?? 'unknown'}`}\n${new Date(check.checked_at).toISOString()}`;
  try {
    const res = await fetch(url, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(new URL(url).hostname === 'hooks.slack.com' ? { text } : { content: text, allowed_mentions: { parse: [] } }),
    });
    return { ok: res.ok, detail: res.ok ? 'Webhook sent' : `Webhook returned ${res.status}` };
  } catch { return { ok: false, detail: 'Webhook failed; check the client webhook settings' }; }
}

export async function sendClientAlert(pool, message, { email = sendAlertEmail, webhook = sendWebhook } = {}) {
  const { monitor, alertId } = message;
  const { rows } = monitor.client_id == null ? { rows: [] } : await pool.query('SELECT contact_email, webhook_url FROM clients WHERE id = $1', [monitor.client_id]);
  const client = rows[0];
  // Assigned monitors never fall back to another client's or the agency's inbox.
  const to = monitor.client_id == null ? process.env.ALERT_EMAIL : client?.contact_email;
  const jobs = [
    ...(to ? [['email', () => email({ ...message, to, idempotencyKey: alertId ? `alert-${alertId}` : undefined })]] : []),
    ...(client?.webhook_url ? [['webhook', () => webhook(client.webhook_url, message)]] : []),
  ];
  if (!jobs.length) return { ok: false, detail: 'No alert destinations configured for this client' };
  const results = [];
  for (const [channel, deliver] of jobs) {
    if (alertId) {
      const done = await pool.query('SELECT 1 FROM alert_deliveries WHERE alert_id = $1 AND channel = $2', [alertId, channel]);
      if (done.rowCount) { results.push({ ok: true, detail: `${channel} already sent` }); continue; }
    }
    const result = await deliver();
    if (result.ok && alertId) await pool.query('INSERT INTO alert_deliveries (alert_id, channel) VALUES ($1,$2) ON CONFLICT DO NOTHING', [alertId, channel]);
    results.push(result);
  }
  return { ok: results.every((r) => r.ok), detail: results.map((r) => r.detail).join('; '), rateLimited: results.some((r) => r.rateLimited) };
}
