import { ready } from './db.js';
import { sendAlertEmail } from './email.js';

export const FAILS_BEFORE_ALERT = 3;
const TIMEOUT_MS = 10000;

// One HTTP check: status code, response time, keyword.
export async function probe(monitor, { timeoutMs = TIMEOUT_MS } = {}) {
  const start = performance.now();
  try {
    const res = await fetch(monitor.url, {
      // Expecting a 3xx means the redirect itself is what's monitored, so don't follow it.
      redirect: monitor.expected_status >= 300 && monitor.expected_status < 400 ? 'manual' : 'follow',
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
export async function runDue({ now = new Date(), send = sendAlertEmail, confirmDelayMs = CONFIRM_DELAY_MS } = {}) {
  const pool = await ready();
  const { rows } = await pool.query(
    // Next slot counts from the scheduled time, not from when cron arrived, so a run that lands a few
    // seconds late doesn't push the check past the next minute's run. Missed slots are skipped, not replayed.
    `UPDATE monitors SET next_check_at = next_check_at + make_interval(secs =>
       interval_sec * (floor(extract(epoch from ($1::timestamptz - next_check_at)) / interval_sec)::int + 1))
     WHERE id IN (SELECT id FROM monitors WHERE NOT paused AND next_check_at <= $1
                  ORDER BY next_check_at FOR UPDATE SKIP LOCKED)
     RETURNING *`,
    [now],
  );
  const results = await Promise.all(rows.map((m) => checkOne(pool, m, now, send, confirmDelayMs)));
  await retryAlerts(pool, now, send);
  return results;
}

export const MAX_ALERT_ATTEMPTS = 5;

// Alerts whose email failed (or whose run died before sending) are sent again on later runs, up to
// MAX_ALERT_ATTEMPTS. Only the newest alert of a monitor is retried, so a stale "down" never follows a recovery.
export async function retryAlerts(pool, now, send) {
  const { rows } = await pool.query(
    `UPDATE alerts a SET attempts = a.attempts + 1, last_attempt_at = $1
     WHERE a.id IN (
       SELECT x.id FROM alerts x
       WHERE NOT x.delivered AND x.attempts < $2 AND x.monitor_id IS NOT NULL
         AND x.last_attempt_at <= $1::timestamptz - interval '30 seconds'
         AND x.id = (SELECT max(y.id) FROM alerts y WHERE y.monitor_id = x.monitor_id)
       FOR UPDATE SKIP LOCKED)
     RETURNING a.id, a.kind, a.monitor_id, a.created_at`,
    [now, MAX_ALERT_ATTEMPTS],
  );
  // Sent at the same time, not one after another, so a big outage can't run the cron past its time limit.
  await Promise.all(rows.map(async (a) => {
    const m = await pool.query('SELECT * FROM monitors WHERE id = $1', [a.monitor_id]);
    const c = await pool.query(
      'SELECT * FROM checks WHERE monitor_id = $1 AND checked_at <= $2 ORDER BY checked_at DESC LIMIT 1',
      [a.monitor_id, a.created_at],
    );
    if (!m.rows[0]) return;
    const sent = await send({ kind: a.kind, monitor: m.rows[0], check: c.rows[0] || { checked_at: a.created_at } });
    // A rate-limited send (429) is Resend asking to wait, not a failed attempt: give the attempt back.
    await pool.query(
      `UPDATE alerts SET delivered = $2, detail = $3, attempts = attempts - CASE WHEN $4 THEN 1 ELSE 0 END WHERE id = $1`,
      [a.id, sent.ok, sent.detail, Boolean(sent.rateLimited)]);
  }));
}

// Gap between the quick re-checks that confirm a failure. Three failures in a row are still needed (no
// alert on one blip), but they happen within one run, so the down email lands within one interval.
export const CONFIRM_DELAY_MS = 5000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function checkOne(pool, monitor, now, send, confirmDelayMs = CONFIRM_DELAY_MS) {
  let at = now;
  let r = await recordOne(pool, monitor, at, send, false);
  while (r.recheck) {
    await sleep(confirmDelayMs);
    at = new Date(at.getTime() + Math.max(confirmDelayMs, 1));
    // Quick re-checks only confirm a failure; they are stored but left out of uptime (one sample per slot).
    r = await recordOne(pool, monitor, at, send, true);
  }
  return r;
}

async function recordOne(pool, monitor, now, send, isConfirm = false) {
  const result = await probe(monitor);
  const check = { ...result, checked_at: now };
  let next = null;
  const client = await pool.connect();
  let alert = null;
  try {
    await client.query('BEGIN');
    const cur = await client.query('SELECT state, consecutive_failures FROM monitors WHERE id = $1 FOR UPDATE', [monitor.id]);
    if (!cur.rows[0]) { await client.query('ROLLBACK'); return { id: monitor.id, deleted: true }; }
    next = nextState(cur.rows[0], result.ok);
    await client.query(
      `INSERT INTO checks (monitor_id, checked_at, ok, status_code, response_ms, keyword_found, error, confirm)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [monitor.id, now, result.ok, result.status_code, result.response_ms, result.keyword_found, result.error, isConfirm],
    );
    await client.query(
      'UPDATE monitors SET state = $2, consecutive_failures = $3, last_checked_at = $4 WHERE id = $1',
      [monitor.id, next.state, next.consecutive_failures, now],
    );
    if (next.alert) {
      const a = await client.query(
        `INSERT INTO alerts (monitor_id, monitor_name, kind, created_at, detail, attempts, last_attempt_at)
         VALUES ($1, $2, $3, $4, 'Sending', 1, $4) RETURNING id`,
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
  const recheck = !result.ok && next.state !== 'down' && next.consecutive_failures < FAILS_BEFORE_ALERT;
  return { id: monitor.id, ...result, alert: alert?.kind ?? null, recheck };
}

// Uptime % and average response time per monitor for 24h, 7d and 30d windows ending at `now`.
// Real per-day history for the public status page: the last 90 UTC days (oldest first), each with how many
// scheduled checks ran and how many failed, plus the number of outages (down alerts) in the last 30 days.
export async function statusHistory({ now = new Date() } = {}) {
  const pool = await ready();
  const days = await pool.query(
    `SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
            COUNT(c.id)::int AS checks,
            COUNT(c.id) FILTER (WHERE NOT c.ok)::int AS failed
     FROM generate_series((($1::timestamptz AT TIME ZONE 'UTC')::date - 89), ($1::timestamptz AT TIME ZONE 'UTC')::date, interval '1 day') AS d(day)
     LEFT JOIN checks c
       ON (c.checked_at AT TIME ZONE 'UTC')::date = d.day::date
      AND NOT c.confirm
      AND c.checked_at <= $1::timestamptz
      AND c.monitor_id IN (SELECT id FROM monitors WHERE NOT paused)
     GROUP BY d.day
     ORDER BY d.day`,
    [now],
  );
  const incidents = await pool.query(
    `SELECT COUNT(*)::int AS n FROM alerts a
     JOIN monitors m ON m.id = a.monitor_id AND NOT m.paused
     WHERE a.kind = 'down' AND a.created_at > $1::timestamptz - interval '30 days' AND a.created_at <= $1::timestamptz`,
    [now],
  );
  return { days: days.rows, incidents30: incidents.rows[0].n };
}

// True only when a monitor has been checked for the whole window. Uptime for a shorter
// window is not a 7-day or 30-day figure, so callers show "since <first check>" instead.
export function windowComplete(firstCheckAt, days, now = new Date()) {
  if (!firstCheckAt) return false;
  const first = new Date(firstCheckAt).getTime();
  if (Number.isNaN(first)) return false;
  return now.getTime() - first >= days * 86_400_000;
}

export async function listMonitors({ now = new Date(), includePaused = true } = {}) {
  const pool = await ready();
  const { rows } = await pool.query(
    `SELECT m.id, m.name, m.url, m.interval_sec, m.expected_status, m.keyword, m.paused, m.state,
            m.consecutive_failures, m.last_checked_at, m.created_at, m.client_id, cl.name AS client_name,
            s.up24, s.up7, s.up30, s.avg24, s.avg30, COALESCE(s.n30, 0)::int AS checks30, f.first_check_at,
            l.status_code AS last_status, l.response_ms AS last_ms, l.error AS last_error
     FROM monitors m
     LEFT JOIN clients cl ON cl.id = m.client_id
     LEFT JOIN LATERAL monitor_uptime(m.id, $1::timestamptz) s ON true
     LEFT JOIN LATERAL (
       SELECT min(c.checked_at) AS first_check_at FROM checks c WHERE c.monitor_id = m.id AND NOT c.confirm
     ) f ON true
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
