const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDate = (t) => {
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? '–' : `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
};
// A 7 d or 30 d figure is only real once that many days of checks exist.
function windowComplete(firstCheckAt, days, now = new Date()) {
  if (!firstCheckAt) return false;
  const first = new Date(firstCheckAt).getTime();
  if (Number.isNaN(first)) return false;
  return now.getTime() - first >= days * 86_400_000;
}

// The measured uptime of a monitor over the checks that exist (never invented).
const measured = (m) => {
  const checks = Number(m.checks30 || 0);
  const value = Number(m.up30);
  return !checks || !Number.isFinite(value) ? null : value;
};
// A percentage is shown when it covers a whole 30-day window, or when it reports real
// failures inside a shorter window (the page then says since when). A perfect 100% from a
// few hours of checks is never claimed: it reads "since <first check>" instead.
const shownPct = (m) => {
  const value = measured(m);
  if (value == null) return null;
  if (windowComplete(m.first_check_at, 30)) return value;
  return value < 100 ? value : null;
};

const average = (monitors, key) => {
  const values = monitors
    .map((m) => m[key])
    .filter((value) => value !== null && value !== undefined && value !== '')
    .map(Number)
    .filter(Number.isFinite);
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
};

// One bar per real day: red if any scheduled check failed that day, green if every check passed,
// an empty outline when no check ran. Without history every bar is empty (never invented green days).
function historyBars(days) {
  const list = Array.isArray(days) ? days.slice(-90) : [];
  const padded = [...Array.from({ length: 90 - list.length }, () => null), ...list];
  return padded.map((d, index) => {
    const checks = Number(d?.checks || 0);
    if (!checks) {
      const t = d?.day ? `${esc(d.day)}: no data` : 'No data';
      return `<span class="day empty" style="--i:${index}" title="${t}" aria-label="${t}"></span>`;
    }
    const bad = Number(d.failed || 0) > 0;
    const t = `${esc(d.day)}: ${bad ? `${Number(d.failed)} failed of ${checks} checks` : `${checks} checks, all passed`}`;
    return `<span class="day ${bad ? 'bad' : 'good'}" style="--i:${index}" title="${t}" aria-label="${t}"></span>`;
  }).join('');
}

export function renderStatusPage(brand, monitors, history = { days: [], incidents30: 0 }) {
  const down = monitors.filter((m) => m.state === 'down').length;
  const hasHistory = monitors.some((m) => Number(m.checks30) > 0);
  // Every monitor that feeds the ring must have a real 30-day window before the ring may say
  // "30 days": one long-lived monitor plus a two-day-old one that reported a failure averages
  // into no 30-day figure at all, so that case names the start date instead.
  const windowFull = monitors.length > 0
    && monitors.filter((m) => shownPct(m) != null).length > 0
    && monitors.filter((m) => shownPct(m) != null).every((m) => windowComplete(m.first_check_at, 30));

  // first_check_at is a Date from Postgres on the live route and an ISO string in tests:
  // compare by time (a plain .sort() compares Dates as text, so it is not earliest-first).
  const firstCheck = monitors
    .map((m) => m.first_check_at)
    .map((t) => ({ t, ms: new Date(t ?? NaN).getTime() }))
    .filter((x) => Number.isFinite(x.ms))
    .sort((a, b) => a.ms - b.ms)
    .map((x) => x.t)[0] || null;
  const sinceLabel = firstCheck ? `since ${shortDate(firstCheck)}` : 'Not enough data yet';
  // The ring reports only what the checks prove: a full 30-day window, or a real failure
  // inside a shorter one (then the caption says since when). Never a perfect figure from hours.
  const ringValues = monitors.map(shownPct).filter((v) => v != null);
  const uptime = ringValues.length ? ringValues.reduce((sum, v) => sum + v, 0) / ringValues.length : null;
  const uptimeLabel = uptime == null ? '—' : `${uptime.toFixed(2)}%`;
  const ringCaption = uptime == null ? sinceLabel : windowFull ? '30 days' : sinceLabel;
  // The aria-label names exactly the window the caption names: "30 days" only when every monitor
  // it averages fills a 30-day window, otherwise "since <date>". A screen reader never hears a
  // window the figure does not cover.
  // One monitor: the figure is that monitor's own last-30-days uptime (a perfect figure from a
  // short window was already dropped above, a real failure is a real figure), so the label may name
  // the 30-day window the page reports on. Several monitors of different ages average into no
  // single 30-day window, so then the label names the earliest check, like the caption.
  const ringAria = uptime == null
    ? `${sinceLabel} uptime`
    : windowFull || ringValues.length === 1
      ? `${uptimeLabel} uptime, 30 days`
      : `${uptimeLabel} uptime, ${sinceLabel}`;
  const statusLabel = !monitors.length
    ? 'No monitors yet'
    : down
      ? `${down === 1 ? '1 monitor is' : `${down} monitors are`} down`
      : 'All systems operational';
  const statusDetail = down
    ? 'We detected a service disruption on the latest checks.'
    : hasHistory
      ? 'Latest automated checks across all monitors are healthy.'
      : 'Waiting for the first scheduled check to complete.';
  const logo = brand.logo
    ? `<img src="${esc(brand.logo)}" alt="" width="44" height="44">`
    : '<span class="logo-mark" aria-hidden="true"></span>';
  const checks = monitors.reduce((sum, m) => sum + Number(m.checks30 || 0), 0);
  const incidents = Number(history?.incidents30 || 0);
  const response = average(monitors, 'avg30');
  const ringRadius = 54;
  const ringCircumference = +(2 * Math.PI * ringRadius).toFixed(2);
  const ringPct = uptime == null ? 0 : Math.max(0, Math.min(100, uptime));
  const ringOffset = +(ringCircumference * (1 - ringPct / 100)).toFixed(2);
  const rows = monitors.map((m) => {
    const label = m.state === 'down' ? 'Down' : m.state === 'up' ? 'Up' : 'Waiting';
    const rowPct = shownPct(m);
    const up = !Number(m.checks30)
      ? '—'
      : rowPct == null
        ? `since ${shortDate(m.first_check_at)}`
        : `${rowPct.toFixed(2)}%`;
    return `<li class="service-row">
      <div class="service-main">
        <span class="service-dot ${esc(m.state)}" aria-hidden="true"></span>
        <span class="service-name">${esc(m.name)}</span>
      </div>
      <div class="service-meta">
        <span class="service-up">${up}</span>
        <span class="pill ${esc(m.state)}">${label}</span>
      </div>
    </li>`;
  }).join('');

  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(brand.name)} status</title>
<style>
:root{
  /* Theme: khaki + aqua teal. Light by default, dark from the device setting or the toggle (remembered). */
  --accent:${esc(brand.accent || '#0E8F88')};
  --khaki:#8C7B52;
  --bg:#F5F2EA;
  --surface:#FFFFFF;
  --border:#E6E0D2;
  --text:#1E2421;
  --muted:#6B6A5E;
  --soft:color-mix(in srgb,var(--accent) 12%,var(--surface));
  --khaki-soft:color-mix(in srgb,var(--khaki) 16%,var(--surface));
  --danger:#C4321F;
  --danger-soft:color-mix(in srgb,var(--danger) 13%,var(--surface));
  --r:18px;
  --shadow:0 1px 2px rgba(40,34,20,.05),0 6px 18px rgba(40,34,20,.06);
  --shadow-hover:0 2px 4px rgba(40,34,20,.06),0 10px 24px rgba(40,34,20,.09);
  color-scheme:light;
}
:root[data-theme=dark]{--bg:#0F1517;--surface:#182124;--border:#273438;--text:#E9EEEA;--muted:#A3ADA6;--khaki:#C9B98F;--danger:#F06A55;--shadow:0 1px 2px rgba(0,0,0,.3),0 8px 22px rgba(0,0,0,.28);--shadow-hover:0 2px 4px rgba(0,0,0,.35),0 12px 26px rgba(0,0,0,.34);color-scheme:dark}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){--bg:#0F1517;--surface:#182124;--border:#273438;--text:#E9EEEA;--muted:#A3ADA6;--khaki:#C9B98F;--danger:#F06A55;--shadow:0 1px 2px rgba(0,0,0,.3),0 8px 22px rgba(0,0,0,.28);--shadow-hover:0 2px 4px rgba(0,0,0,.35),0 12px 26px rgba(0,0,0,.34);color-scheme:dark}}
.top-row{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
.theme-toggle{flex-shrink:0;min-height:44px;padding:0 14px;border-radius:var(--r);border:1px solid var(--border);background:var(--surface);color:var(--text);font:600 12px/1 system-ui,-apple-system,"Segoe UI",sans-serif;cursor:pointer;box-shadow:var(--shadow)}
.theme-toggle:hover{background:var(--khaki-soft)}
.theme-toggle:active{transform:translateY(1px)}
.theme-toggle:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:14px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}
main{max-width:720px;margin:0 auto;padding:28px 16px 48px}
.site-header{margin-bottom:20px}
.brand-row{display:flex;align-items:center;gap:12px}
.brand-row img,.logo-mark{width:44px;height:44px;flex:0 0 44px;border-radius:14px;object-fit:contain;background:var(--surface);border:1px solid var(--border);box-shadow:var(--shadow)}
.logo-mark{display:block;background:var(--accent);border:0}
h1{font-size:20px;font-weight:700;line-height:1.25;letter-spacing:-.01em;margin:0;overflow-wrap:anywhere}
.powered{color:var(--muted);font-size:12px;margin:6px 0 0}
.card{background:var(--surface);border:1px solid var(--border);border-radius:var(--r);box-shadow:var(--shadow);transition:transform .22s cubic-bezier(.22,1,.36,1),box-shadow .22s ease}
.card:hover{transform:translateY(-2px);box-shadow:var(--shadow-hover)}
.hero{display:flex;align-items:center;justify-content:space-between;gap:24px;padding:24px;margin-bottom:16px;background:linear-gradient(135deg,var(--soft) 0%,var(--khaki-soft) 100%)}
.hero.bad{background:linear-gradient(135deg,var(--danger-soft) 0%,var(--surface) 100%);border-color:color-mix(in srgb,var(--danger) 35%,var(--surface))}
.hero-copy{min-width:0;flex:1}
.hero-kicker{display:inline-flex;align-items:center;gap:8px;font-size:12px;font-weight:600;color:var(--muted);margin:0 0 8px}
.pulse-dot{width:8px;height:8px;border-radius:50%;background:var(--accent);display:inline-block;flex:0 0 8px}
.hero.bad .pulse-dot{background:var(--danger)}
.hero-copy h2{font-size:24px;font-weight:700;line-height:1.2;letter-spacing:-.02em;margin:0 0 6px}
.hero.bad .hero-copy h2{color:var(--danger)}
.hero-copy p{color:var(--muted);margin:0;max-width:44ch}
.ring-wrap{flex:0 0 132px;display:flex;flex-direction:column;align-items:center;gap:8px}
.ring{position:relative;width:132px;height:132px;display:grid;place-items:center}
.ring svg{width:132px;height:132px;transform:rotate(-90deg);display:block}
.ring-track{fill:none;stroke:var(--border);stroke-width:11}
.ring-progress{fill:none;stroke:var(--accent);stroke-width:11;stroke-linecap:round;stroke-dasharray:${ringCircumference};stroke-dashoffset:${ringOffset};transition:stroke-dashoffset .9s cubic-bezier(.22,1,.36,1)}
.hero.bad .ring-progress{stroke:var(--danger)}
.ring-content{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:12px}
.ring-number{display:block;font-size:clamp(13px,4.2vw,22px);font-weight:700;line-height:1;letter-spacing:-.02em;font-variant-numeric:tabular-nums;white-space:nowrap;max-width:100%}
.ring-caption{display:block;color:var(--muted);font-size:12px;margin-top:4px;max-width:100%}
.ring-note{font-size:12px;font-weight:600;color:var(--muted);text-align:center}
.hero.bad .ring-note{color:var(--danger)}
.stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;margin-bottom:16px;align-items:stretch}
.stat{padding:18px;display:flex;flex-direction:column;justify-content:space-between;min-height:112px;min-width:0}
.stat-top{display:flex;align-items:center;justify-content:space-between;gap:12px}
.stat-label{font-size:14px;font-weight:600;color:var(--muted)}
.stat-icon{width:34px;height:34px;flex:0 0 34px;display:grid;place-items:center;border-radius:50%;background:var(--soft);color:var(--accent)}
.stats .stat:nth-child(1){background:linear-gradient(160deg,var(--soft),var(--surface) 70%)}
.stats .stat:nth-child(2){background:linear-gradient(160deg,var(--khaki-soft),var(--surface) 70%)}
.stat-icon.khaki{background:var(--khaki-soft);color:var(--khaki)}
.stat-icon.warn{background:var(--danger-soft);color:var(--danger)}
.stat-icon svg{width:16px;height:16px;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.stat-value{display:block;font-size:32px;font-weight:700;line-height:1.1;letter-spacing:-.02em;margin-top:12px;font-variant-numeric:tabular-nums}
.stat-unit{font-size:14px;font-weight:500;color:var(--muted);margin-left:4px}
.history{padding:20px;margin-bottom:16px}
.history-head{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px 16px;margin-bottom:14px}
.history h2{font-size:18px;font-weight:700;margin:0}
.legend{display:inline-flex;align-items:center;gap:12px;color:var(--muted);font-size:12px;flex-wrap:wrap}
.legend-item{display:inline-flex;align-items:center;gap:6px}
.legend-swatch{width:10px;height:10px;border-radius:3px;display:inline-block}
.legend-swatch.good{background:var(--accent)}
.legend-swatch.bad{background:var(--danger)}
.legend-swatch.empty{background:transparent;border:1px solid var(--border)}
.bars{height:44px;display:grid;grid-template-columns:repeat(90,minmax(2px,1fr));gap:2px;align-items:end}
.day{height:36px;border-radius:3px;background:var(--accent);transform-origin:bottom}
.day.bad{background:var(--danger);height:42px}
.day.empty{height:16px;background:transparent;border:1px solid var(--border)}
.history-foot{display:flex;justify-content:space-between;color:var(--muted);font-size:12px;margin-top:10px}
.service-list{list-style:none;margin:0;padding:0;overflow:hidden}
.service-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 20px;border-top:1px solid var(--border)}
.service-row:first-child{border-top:0}
.service-main{display:flex;align-items:center;gap:10px;flex:1;min-width:0}
.service-dot{width:10px;height:10px;flex:0 0 10px;border-radius:50%;background:var(--muted)}
.service-dot.up{background:var(--accent)}
.service-dot.down{background:var(--danger)}
.service-name{font-weight:600;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.service-meta{display:flex;align-items:center;gap:12px;flex-shrink:0}
.service-up{color:var(--muted);font-size:13px;font-variant-numeric:tabular-nums}
.pill{display:inline-flex;align-items:center;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:600;flex-shrink:0;white-space:nowrap}
.pill.up{background:var(--soft);color:var(--accent)}
.pill.down{background:var(--danger-soft);color:var(--danger)}
.pill.unknown{background:var(--bg);color:var(--muted)}
.empty-services{padding:20px;margin:0;color:var(--muted)}
footer{color:var(--muted);margin-top:20px;font-size:12px}
@media (prefers-reduced-motion:no-preference){
  .motion-in{animation:cardRise .45s cubic-bezier(.22,1,.36,1) both;animation-delay:var(--d,0ms)}
  .ring-progress{animation:ringDraw .9s cubic-bezier(.22,1,.36,1) both}
  .day{animation:barGrow .4s cubic-bezier(.22,1,.36,1) both;animation-delay:calc(min(var(--i,0),90) * 5ms)}
  .pulse-dot{animation:livePulse 2.4s ease-out infinite}
  @keyframes cardRise{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
  @keyframes ringDraw{from{stroke-dashoffset:${ringCircumference}}to{stroke-dashoffset:${ringOffset}}}
  @keyframes barGrow{from{opacity:0;transform:scaleY(.25)}to{opacity:1;transform:scaleY(1)}}
  @keyframes livePulse{0%{box-shadow:0 0 0 0 color-mix(in srgb,var(--accent) 45%,transparent)}70%{box-shadow:0 0 0 7px transparent}100%{box-shadow:0 0 0 0 transparent}}
  .hero.bad .pulse-dot{animation-name:alertPulse}
  @keyframes alertPulse{0%{box-shadow:0 0 0 0 color-mix(in srgb,var(--danger) 45%,transparent)}70%{box-shadow:0 0 0 7px transparent}100%{box-shadow:0 0 0 0 transparent}}
}
@media (max-width:520px){
  main{padding:20px 14px 40px}
  .hero{flex-direction:column-reverse;align-items:stretch;gap:16px;padding:18px}
  .ring-wrap{align-self:center}
  .hero-copy{text-align:center}
  .hero-copy p{margin:0 auto}
  .stats{gap:12px;grid-template-columns:minmax(0,1fr)}
  .stat{padding:16px;min-height:104px}
  .stat-value{font-size:26px}
  .history{padding:16px}
  .bars{gap:1px}
  .service-row{padding:14px 16px}
}
</style></head><body><main>
<div class="site-header motion-in" style="--d:0ms">
  <div class="top-row">
    <div><header class="brand-row">${logo}<h1>${esc(brand.name)}</h1></header>
    <p class="powered">Powered by GhostPulse</p></div>
    <button class="theme-toggle" type="button" data-theme-toggle aria-pressed="false">Dark mode</button>
  </div>
</div>
<section class="card hero${down ? ' bad' : ''} motion-in" style="--d:60ms" role="status">
  <div class="hero-copy">
    <p class="hero-kicker"><span class="pulse-dot" aria-hidden="true"></span><span>Live status</span></p>
    <h2 class="hero-state">${statusLabel}</h2>
    <p>${statusDetail}</p>
  </div>
  <div class="ring-wrap">
    <div class="ring" aria-label="${ringAria}">
      <svg viewBox="0 0 132 132" aria-hidden="true">
        <circle class="ring-track" cx="66" cy="66" r="${ringRadius}"></circle>
        <circle class="ring-progress" cx="66" cy="66" r="${ringRadius}"></circle>
      </svg>
      <div class="ring-content">
        <span class="ring-number">${uptimeLabel}</span>
        <span class="ring-caption">${ringCaption}</span>
      </div>
    </div>
    <span class="ring-note">${down ? 'Live checks' : 'Live checks passing'}</span>
  </div>
</section>
<section class="stats" aria-label="Summary">
  <div class="card stat motion-in" style="--d:120ms">
    <div class="stat-top"><span class="stat-label">Checks</span><span class="stat-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"></polyline></svg></span></div>
    <strong class="stat-value">${checks || '—'}</strong>
  </div>
  <div class="card stat motion-in" style="--d:170ms">
    <div class="stat-top"><span class="stat-label">Incidents</span><span class="stat-icon${incidents ? ' warn' : ' khaki'}" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 9v4"></path><path d="M12 17h.01"></path><circle cx="12" cy="12" r="9"></circle></svg></span></div>
    <strong class="stat-value">${hasHistory ? incidents : '—'}</strong>
  </div>
  <div class="card stat motion-in" style="--d:220ms">
    <div class="stat-top"><span class="stat-label">Average response</span><span class="stat-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline></svg></span></div>
    <strong class="stat-value">${response == null ? '—' : `${Math.round(response)}<span class="stat-unit">ms</span>`}</strong>
  </div>
</section>
<section class="card history motion-in" style="--d:270ms">
  <div class="history-head">
    <h2>90-day uptime</h2>
    <div class="legend">
      <span class="legend-item"><span class="legend-swatch good" aria-hidden="true"></span>Operational</span>
      <span class="legend-item"><span class="legend-swatch bad" aria-hidden="true"></span>Incident</span>
      <span class="legend-item"><span class="legend-swatch empty" aria-hidden="true"></span>No data</span>
    </div>
  </div>
  <div class="bars" aria-label="90-day uptime history">${historyBars(history?.days)}</div>
  <div class="history-foot"><span>90 days ago</span><span>Today</span></div>
</section>
${monitors.length ? `<ul class="card service-list motion-in" style="--d:320ms">${rows}</ul>` : '<p class="card empty-services motion-in" style="--d:320ms">No services are being monitored yet.</p>'}
<footer>Uptime is measured from this service's own checks, stored in its database.</footer>
</main>
<script>
(function () {
  var KEY = 'gp-theme', root = document.documentElement;
  var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  var choice = null; // kept in memory too, so the toggle works even when the browser blocks storage
  function saved() { if (choice) return choice; try { var v = localStorage.getItem(KEY); return v === 'dark' || v === 'light' ? v : null; } catch (e) { return null; } }
  function current() { return saved() || (media && media.matches ? 'dark' : 'light'); }
  function paint() {
    var dark = current() === 'dark';
    root.setAttribute('data-theme', dark ? 'dark' : 'light');
    document.querySelectorAll('[data-theme-toggle]').forEach(function (b) { b.textContent = dark ? 'Light mode' : 'Dark mode'; b.setAttribute('aria-pressed', String(dark)); });
  }
  document.querySelectorAll('[data-theme-toggle]').forEach(function (b) {
    b.addEventListener('click', function () { choice = current() === 'dark' ? 'light' : 'dark'; try { localStorage.setItem(KEY, choice); } catch (e) {} paint(); });
  });
  if (media && media.addEventListener) media.addEventListener('change', paint);
  paint();
})();
</script>
</body></html>`;
}
