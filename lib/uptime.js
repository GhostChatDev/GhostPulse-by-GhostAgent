// Presentation-only coverage. Scheduled samples count; confirmation re-checks do not.
// The denominator is the full window, never the monitor's age.
export const WINDOWS = { 24: 86400, 7: 604800, 30: 2592000 };

export function hasCoverage(monitor, window) {
  const interval = Number(monitor.interval_sec);
  const samples = Number(monitor[`checks${window}`]);
  return Number.isFinite(interval) && interval > 0
    && Number.isFinite(samples) && samples >= 0
    && samples / (WINDOWS[window] / interval) >= 0.8;
}

export function coveredAverage(monitors, window) {
  if (!monitors.length || monitors.some((m) => !hasCoverage(m, window)
    || m[`up${window}`] == null || !Number.isFinite(Number(m[`up${window}`])))) return null;
  return monitors.reduce((sum, m) => sum + Number(m[`up${window}`]), 0) / monitors.length;
}

export async function addCoverage(pool, monitors, { now = new Date() } = {}) {
  if (!monitors.length) return [];
  const { rows } = await pool.query(
    `SELECT monitor_id,
       COUNT(*) FILTER (WHERE checked_at > $2::timestamptz - interval '24 hours')::int AS checks24,
       COUNT(*) FILTER (WHERE checked_at > $2::timestamptz - interval '7 days')::int AS checks7,
       COUNT(*)::int AS checks30
     FROM checks
     WHERE monitor_id = ANY($1::int[]) AND NOT confirm
       AND checked_at > $2::timestamptz - interval '30 days' AND checked_at <= $2::timestamptz
     GROUP BY monitor_id`,
    [monitors.map((m) => m.id), now],
  );
  const counts = new Map(rows.map((r) => [r.monitor_id, r]));
  return monitors.map((m) => {
    const sample = counts.get(m.id);
    const result = { ...m, checks24: sample?.checks24 ?? 0, checks7: sample?.checks7 ?? 0, checks30: sample?.checks30 ?? 0 };
    for (const window of Object.keys(WINDOWS)) result[`coverage${window}`] = hasCoverage(result, window);
    return result;
  });
}
