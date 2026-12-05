import tls from 'node:tls';
import { sendClientAlert } from './notifications.js';

export const SSL_WARNING_DAYS = 14;
export function certificateWarning(expires, now = new Date()) {
  const ms = new Date(expires).getTime() - now.getTime();
  if (!Number.isFinite(ms)) throw new Error('Certificate expiry date is invalid');
  return ms <= SSL_WARNING_DAYS * 86400000;
}

export function certificateExpiry(url) {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const socket = tls.connect({ host: u.hostname, port: Number(u.port || 443), servername: u.hostname, rejectUnauthorized: true });
    socket.setTimeout(10000, () => socket.destroy(new Error('SSL inspection timed out')));
    socket.once('error', reject);
    socket.once('secureConnect', () => {
      const date = socket.getPeerCertificate().valid_to;
      socket.end();
      if (!date || !Number.isFinite(new Date(date).getTime())) reject(new Error('Certificate expiry unavailable'));
      else resolve(new Date(date));
    });
  });
}

// Transaction locks disappear on disconnect. Failed sends retry on the next run;
// successful warnings are remembered per certificate, not per scheduled check.
export async function runSslChecks(pool, { now = new Date(), inspect = certificateExpiry, send } = {}) {
  send ??= (message) => sendClientAlert(pool, message);
  const { rows } = await pool.query("SELECT * FROM monitors WHERE NOT paused AND url LIKE 'https://%'");
  const results = [];
  for (const monitor of rows) {
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      const lock = await db.query('SELECT pg_try_advisory_xact_lock(73105, $1) AS acquired', [monitor.id]);
      if (!lock.rows[0].acquired) { await db.query('COMMIT'); continue; }
      const previous = (await db.query('SELECT * FROM ssl_checks WHERE monitor_id=$1', [monitor.id])).rows[0];
      if (previous && new Date(previous.checked_at).getTime() > now.getTime() - 86400000) { await db.query('COMMIT'); continue; }
      const expires = await inspect(monitor.url);
      const warned = previous?.warned_expiry && new Date(previous.warned_expiry).getTime() === expires.getTime();
      let delivered = false;
      if (certificateWarning(expires, now) && !warned) {
        const result = await send({ kind: 'ssl', monitor, check: { checked_at: now, error: `SSL certificate expires ${expires.toISOString()}. Renew it before visitors lose access.` } });
        delivered = result.ok;
        if (!result.ok) { await db.query('ROLLBACK'); results.push({ id: monitor.id, ok: false, detail: result.detail }); continue; }
      }
      await db.query(`INSERT INTO ssl_checks(monitor_id, checked_at, expires_at, warned_expiry) VALUES ($1,$2,$3,$4)
        ON CONFLICT(monitor_id) DO UPDATE SET checked_at=EXCLUDED.checked_at, expires_at=EXCLUDED.expires_at,
        warned_expiry=COALESCE(EXCLUDED.warned_expiry,ssl_checks.warned_expiry)`, [monitor.id, now, expires, delivered ? expires : null]);
      await db.query('COMMIT');
      results.push({ id: monitor.id, ok: true, expires_at: expires });
    } catch (error) {
      await db.query('ROLLBACK');
      results.push({ id: monitor.id, ok: false, detail: error.message });
    } finally { db.release(); }
  }
  return results;
}
