const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDate = (t) => {
  const d = new Date(t);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
};

// True only when the checks for this monitor reach back a full `days` window.
function windowComplete(firstCheck, days) {
  const first = new Date(firstCheck ?? NaN).getTime();
  if (!Number.isFinite(first)) return false;
  return Date.now() - first >= days * 86_400_000;
}

// Uptime is only reported where the checks prove it: a full window, or a shorter window that
// contains a real failure (that figure is honest, and the caption says "since <date>").
// A perfect figure from a few hours of checks is never shown as a 30-day number.
const measured = (checks, up, firstCheck, days) => {
  const n = Number(checks);
  if (!Number.isFinite(n) || n <= 0) return null;
  const pct = Number(up);
  if (!Number.isFinite(pct)) return null;
  if (pct >= 100) return windowComplete(firstCheck, days) ? pct : null;
  return pct;
};
const shownPct = (m) => measured(m.checks30, m.up30, m.first_check_at, 30);
const average = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);

function historyBars(days) {
  const list = Array.isArray(days) ? days : [];
  const cells = Array.from({ length: 90 }, (_, i) => {
    const d = list[i];
    if (!d || !Number(d.checks)) return '<i class="d n" title="No checks"></i>';
    const pct = Number(d.up) / Number(d.checks) * 100;
    const kind = pct >= 99.9 ? 'ok' : pct > 0 ? 'part' : 'bad';
    return `<i class="d ${kind}" title="${shortDate(d.day)}: ${pct.toFixed(2)}%"></i>`;
  }).join('');
  return `<div class="bars">${cells}</div>`;
}
