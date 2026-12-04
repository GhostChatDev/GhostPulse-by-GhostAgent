import { ready } from './db.js';
import { sendAlertEmail } from './email.js';

export const FAILS_BEFORE_ALERT = 3;
const TIMEOUT_MS = 10000;

// One HTTP check: status code, response time, keyword.
export async function probe(monitor, { timeoutMs = TIMEOUT_MS } = {}) {
  const start = performance.now();
  try {
    const res = await fetch(monitor.url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'user-agent': 'GhostPulse uptime monitor' },
    });
    const body = await res.text();
    const response_ms = Math.round(performance.now() - start);
    const keyword_found = monitor.keyword ? body.includes(monitor.keyword) : null;
    const statusOk = res.status === monitor.expected_status;
    const ok = statusOk && keyword_found !== false;
    let error = null;
    if (!statusOk) error = `Expected ${monitor.expected_status}, got ${res.status}`;
    else if (keyword_found === false) error = `Keyword "${monitor.keyword}" not found`;
    return { ok, status_code: res.status, response_ms, keyword_found, error };
  } catch (e) {
    const timedOut = e.name === 'TimeoutError' || e.name === 'AbortError';
    return {
      ok: false,
      status_code: null,
      response_ms: Math.round(performance.now() - start),
      keyword_found: null,
      error: timedOut ? `Timed out after ${timeoutMs} ms` : (e.cause?.code || e.message),
    };
  }
}

// Alert rule: down only after FAILS_BEFORE_ALERT failures in a row; recovery only after a confirmed down.
export function nextState(prev, ok) {
  if (ok) return { state: 'up', consecutive_failures: 0, alert: prev.state === 'down' ? 'recovery' : null };
  const failures = prev.consecutive_failures + 1;
  if (failures >= FAILS_BEFORE_ALERT && prev.state !== 'down') {
    return { state: 'down', consecutive_failures: failures, alert: 'down' };
  }
  return { state: prev.state, consecutive_failures: failures, alert: null };
}

// Claims every due monitor (so two overlapping runs never check the same one twice) and checks them.
export async function runDue({ now = new Date(), send = sendAlertEmail } = {}) {
  const pool = await ready();
  const { rows } = await pool.query(
    `UPDATE monitors SET next_check_at = $1::timestamptz + make_interval(secs => interval_sec)
     WHERE id IN (SELECT id FROM monitors WHERE NOT paused AND next_check_at <= $1
                  ORDER BY next_check_at LIMIT 50 FOR UPDATE SKIP LOCKED)
     RETURNING *`,
    [now],
  );
  return Promise.all(rows.map((m) => checkOne(pool, m, now, send)));
}

async function checkOne(pool, monitor, now, send) {
  const result = await probe(monitor);
  const check = { ...result, checked_at: now };
  const client = await pool.connect();
  let alert = null;
  try {
    await client.query('BEGIN');
    const cur = await client.query('SELECT state, consecutive_failures FROM monitors WHERE id = $1 FOR UPDATE', [monitor.id]);
    if (!cur.rows[0]) { await client.query('ROLLBACK'); return { id: monitor.id, deleted: true }; }
    const next = nextState(cur.rows[0], result.ok);
    await client.query(
      `INSERT INTO checks (monitor_id, checked_at, ok, status_code, response_ms, keyword_found, error)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [monitor.id, now, result.ok, result.status_code, result.response_ms, result.keyword_found, result.error],
    );
    await client.query(
      'UPDATE monitors SET state = $2, consecutive_failures = $3, last_checked_at = $4 WHERE id = $1',
      [monitor.id, next.state, next.consecutive_failures, now],
    );
    if (next.alert) {
      const a = await client.query(
        `INSERT INTO alerts (monitor_id, monitor_name, kind, created_at, detail) VALUES ($1, $2, $3, $4, 'Sending') RETURNING id`,
        [monitor.id, monitor.name, next.alert, now],
      );
      alert = { id: a.rows[0].id, kind: next.alert };
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  if (alert) {
    const sent = await send({ kind: alert.kind, monitor, check });
    await pool.query('UPDATE alerts SET delivered = $2, detail = $3 WHERE id = $1', [alert.id, sent.ok, sent.detail]);
  }
  return { id: monitor.id, ...result, alert: alert?.kind ?? null };
}

// Uptime % and average response time per monitor for 24h, 7d and 30d windows ending at `now`.
export async function listMonitors({ now = new Date(), includePaused = true } = {}) {
  const pool = await ready();
  const { rows } = await pool.query(
    `SELECT m.id, m.name, m.url, m.interval_sec, m.expected_status, m.keyword, m.paused, m.state,
            m.consecutive_failures, m.last_checked_at, m.created_at,
            s.up24, s.up7, s.up30, s.avg24, s.avg30, COALESCE(s.n30, 0)::int AS checks30,
            l.status_code AS last_status, l.response_ms AS last_ms, l.error AS last_error
     FROM monitors m
     LEFT JOIN LATERAL (
       SELECT
         100.0 * avg(ok::int) FILTER (WHERE checked_at > $1::timestamptz - interval '24 hours') AS up24,
         100.0 * avg(ok::int) FILTER (WHERE checked_at > $1::timestamptz - interval '7 days') AS up7,
         100.0 * avg(ok::int) AS up30,
         avg(response_ms) FILTER (WHERE status_code IS NOT NULL AND checked_at > $1::timestamptz - interval '24 hours') AS avg24,
         avg(response_ms) FILTER (WHERE status_code IS NOT NULL) AS avg30,
         count(*) AS n30
       FROM checks c WHERE c.monitor_id = m.id
         AND c.checked_at > $1::timestamptz - interval '30 days' AND c.checked_at <= $1::timestamptz
     ) s ON true
     LEFT JOIN LATERAL (
       SELECT status_code, response_ms, error FROM checks c WHERE c.monitor_id = m.id ORDER BY checked_at DESC LIMIT 1
     ) l ON true
     WHERE $2 OR NOT m.paused
     ORDER BY m.name, m.id`,
    [now, includePaused],
  );
  const pct = (v) => (v == null ? null : Math.round(Number(v) * 100) / 100);
  const ms = (v) => (v == null ? null : Math.round(Number(v)));
  return rows.map((r) => ({
    ...r,
    up24: pct(r.up24), up7: pct(r.up7), up30: pct(r.up30), avg24: ms(r.avg24), avg30: ms(r.avg30),
  }));
}
