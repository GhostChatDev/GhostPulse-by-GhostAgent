import { sendEmail } from './email.js';

export function monthWindow(now = new Date()) {
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 1, 1));
  return { start, end, month: start.toISOString().slice(0, 7) };
}

export function summarize(checks, incidents, { start, end }) {
  const samples = checks.filter((c) => !c.confirm && new Date(c.checked_at) >= start && new Date(c.checked_at) < end);
  const responses = samples.filter((c) => c.status_code != null && c.response_ms != null);
  return {
    checks: samples.length,
    uptime: samples.length ? 100 * samples.filter((c) => c.ok).length / samples.length : null,
    average: responses.length ? Math.round(responses.reduce((n, c) => n + Number(c.response_ms), 0) / responses.length) : null,
    incidents: incidents.filter((a) => a.kind === 'down' && new Date(a.created_at) >= start && new Date(a.created_at) < end).length,
  };
}

export async function clientReport(pool, id, now = new Date()) {
  const client = (await pool.query('SELECT id, name, contact_email FROM clients WHERE id = $1', [id])).rows[0];
  if (!client) return null;
  const window = monthWindow(now);
  const checks = await pool.query(`SELECT c.* FROM checks c JOIN monitors m ON m.id = c.monitor_id
    WHERE m.client_id = $1 AND c.checked_at >= $2 AND c.checked_at < $3`, [id, window.start, window.end]);
  const alerts = await pool.query(`SELECT a.kind, a.created_at FROM alerts a JOIN monitors m ON m.id = a.monitor_id
    WHERE m.client_id = $1 AND a.created_at >= $2 AND a.created_at < $3`, [id, window.start, window.end]);
  return { client, ...window, ...summarize(checks.rows, alerts.rows, window) };
}

const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export function reportText(r) {
  return `${r.client.name} — ${r.month}\nUptime: ${r.uptime == null ? 'No data' : `${r.uptime.toFixed(2)}%`}\nIncidents: ${r.incidents}\nAverage response: ${r.average == null ? 'No data' : `${r.average} ms`}\nScheduled checks: ${r.checks}\nUTC calendar month. Uptime is the percentage of successful scheduled checks, not a guarantee of coverage. Confirmation checks excluded. Client membership is measured at report time.`;
}
export function renderReport(r) {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(r.client.name)} monthly report</title><style>body{font:14px system-ui;color:#182923;background:#fff;max-width:800px;margin:32px auto;padding:16px}h1{font-size:20px;overflow-wrap:anywhere}pre{font:inherit;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.8}button,a{display:inline-block;padding:12px;color:#0f7a57}button{background:white;border:1px solid;border-radius:8px;cursor:pointer}@media print{nav{display:none}}</style><nav><a href="/">Dashboard</a><button onclick="window.print()">Print report</button></nav><h1>Monthly client report</h1><pre>${esc(reportText(r))}</pre></html>`;
}

// A transaction lock is released automatically if the worker dies; no stuck reservation.
// The unique ledger and provider idempotency key protect overlapping cron requests.
export async function sendMonthlyReports(pool, { now = new Date(), send = sendEmail } = {}) {
  if (now.getUTCDate() !== 1) return [];
  const clients = (await pool.query('SELECT id FROM clients WHERE contact_email IS NOT NULL')).rows;
  const results = [];
  for (const { id } of clients) {
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      await db.query('SELECT pg_advisory_xact_lock(73104, $1)', [id]);
      const report = await clientReport(db, id, now);
      if (!report) { await db.query('COMMIT'); continue; }
      const done = await db.query('SELECT 1 FROM monthly_reports WHERE client_id = $1 AND month = $2', [id, report.month]);
      if (!done.rowCount) {
        const result = await send({ to: report.client.contact_email, subject: `${report.month} uptime report: ${report.client.name}`,
          text: reportText(report), idempotencyKey: `monthly-${id}-${report.month}` });
        if (result.ok) await db.query('INSERT INTO monthly_reports (client_id, month, body) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [id, report.month, reportText(report)]);
        results.push({ client_id: id, ...result });
      }
      await db.query('COMMIT');
    } catch (e) { await db.query('ROLLBACK'); throw e; }
    finally { db.release(); }
  }
  return results;
}
