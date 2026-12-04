// Resend's default limit is 2 requests a second, so sends are spaced at least SEND_GAP_MS apart,
// even when many monitors go down at once.
export const SEND_GAP_MS = 550;
let slot = 0;
function nextSlot() {
  const now = Date.now();
  slot = Math.max(slot, now);
  const wait = slot - now;
  slot += SEND_GAP_MS;
  return wait > 0 ? new Promise((r) => setTimeout(r, wait)) : Promise.resolve();
}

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
    let res;
    let body = '';
    for (let tries = 0; tries < 3; tries++) {
      await nextSlot();
      res = await fetch(`${base}/emails`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to: to.split(',').map((s) => s.trim()).filter(Boolean), subject, text }),
        signal: AbortSignal.timeout(10000),
      });
      body = (await res.text()).slice(0, 200);
      if (res.status !== 429) break;
      const wait = Math.min(Number(res.headers.get('retry-after')) * 1000 || SEND_GAP_MS * 2, 5000);
      await new Promise((r) => setTimeout(r, wait));
    }
    if (res.ok) return { ok: true, detail: `Sent via Resend ${body}` };
    return { ok: false, detail: `Resend ${res.status}: ${body}`, rateLimited: res.status === 429 };
  } catch (error) {
    return { ok: false, detail: `Resend request failed: ${error.message}` };
  }
}
