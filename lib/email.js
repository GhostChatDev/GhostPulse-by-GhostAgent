// Sends an alert through Resend's HTTP API. Returns { ok, detail } and never throws.
export async function sendAlertEmail({ kind, monitor, check }) {
  const key = process.env.RESEND_API_KEY;
  const to = process.env.ALERT_EMAIL;
  const from = process.env.ALERT_FROM || 'GhostPulse <onboarding@resend.dev>';
  if (!key || !to) return { ok: false, detail: 'Email not configured: set RESEND_API_KEY and ALERT_EMAIL' };

  const down = kind === 'down';
  const subject = `${down ? 'DOWN' : 'RECOVERED'}: ${monitor.name}`;
  const text = [
    down
      ? `${monitor.name} failed 3 checks in a row and is marked down.`
      : `${monitor.name} is responding again.`,
    `URL: ${monitor.url}`,
    `Status code: ${check.status_code ?? 'none'}`,
    `Response time: ${check.response_ms ?? 'n/a'} ms`,
    check.error ? `Error: ${check.error}` : null,
    `Time: ${new Date(check.checked_at).toISOString()}`,
  ].filter(Boolean).join('\n');

  try {
    const base = process.env.RESEND_API_URL || 'https://api.resend.com';
    const res = await fetch(`${base}/emails`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: to.split(',').map((s) => s.trim()).filter(Boolean), subject, text }),
      signal: AbortSignal.timeout(10000),
    });
    const body = (await res.text()).slice(0, 200);
    return { ok: res.ok, detail: res.ok ? `Sent via Resend ${body}` : `Resend ${res.status}: ${body}` };
  } catch (error) {
    return { ok: false, detail: `Resend request failed: ${error.message}` };
  }
}
