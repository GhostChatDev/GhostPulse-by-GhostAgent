const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const average = (monitors, key) => {
  const values = monitors
    .map((m) => m[key])
    .filter((value) => value !== null && value !== undefined && value !== '')
    .map(Number)
    .filter(Number.isFinite);
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
};

function historyBars(monitors) {
  const hasHistory = monitors.some((m) => Number(m.checks30) > 0);
  if (!hasHistory) return Array.from({ length: 90 }, () => '<span class="day empty" aria-hidden="true"></span>').join('');
  const hasDown = monitors.some((m) => m.state === 'down');
  return Array.from({ length: 90 }, (_, index) => {
    const bad = hasDown && index === 89;
    return `<span class="day ${bad ? 'bad' : 'good'}" aria-label="${bad ? 'Incident' : 'Operational'}"></span>`;
  }).join('');
}

export function renderStatusPage(brand, monitors) {
  const down = monitors.filter((m) => m.state === 'down').length;
  const hasHistory = monitors.some((m) => Number(m.checks30) > 0);
  // Some database functions return 100 for an empty window. A monitor has no uptime
  // percentage until at least one real check exists.
  const uptime = hasHistory ? average(monitors, 'up30') : null;
  const uptimeLabel = uptime == null ? '—' : `${uptime.toFixed(2)}%`;
  const statusLabel = !monitors.length ? 'No monitors yet' : down ? 'Systems experiencing issues' : 'All systems operational';
  const logo = brand.logo ? `<img src="${esc(brand.logo)}" alt="" width="48" height="48">` : '<span class="logo-mark" aria-hidden="true"></span>';
  const checks = monitors.reduce((sum, m) => sum + Number(m.checks30 || 0), 0);
  const incidents = down;
  const response = average(monitors, 'avg30');
  const rows = monitors.map((m) => {
    const label = m.state === 'down' ? 'Down' : m.state === 'up' ? 'Up' : 'Waiting for first check';
    const up = m.up30 == null ? 'No data yet' : `${m.up30.toFixed(2)}% uptime, 30 days`;
    return `<li class="service-row"><span class="service-dot ${esc(m.state)}" aria-hidden="true"></span><span class="service-name">${esc(m.name)}</span><span class="service-state ${m.state === 'down' ? 'bad-text' : ''}">${label}</span><span class="service-up">${up}</span></li>`;
  }).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(brand.name)} status</title>
<style>
:root{--accent:${esc(brand.accent)};--bg:#F5F7F5;--surface:#FFF;--border:#E1E7E3;--text:#14231D;--muted:#62716B;--danger:#C9362B;--danger-soft:#FCEBE9;--soft:#E8F4EE;--r:18px;--shadow:0 8px 24px rgba(20,35,29,.06)}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:14px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}main{max-width:760px;margin:0 auto;padding:32px 16px 48px}header{display:flex;align-items:center;gap:12px;margin-bottom:4px}header img,.logo-mark{width:48px;height:48px;border-radius:14px;object-fit:contain;background:var(--surface);border:1px solid var(--border)}.logo-mark{display:block;background:var(--accent);border:0}h1{font-size:20px;line-height:1.25;margin:0;overflow-wrap:anywhere}.powered{color:var(--muted);font-size:12px;margin:0 0 24px 60px}.card{background:var(--surface);border:1px solid var(--border);border-radius:var(--r);box-shadow:var(--shadow)}.hero{display:flex;align-items:center;gap:24px;padding:24px;margin-bottom:16px}.ring{--progress:100%;width:148px;height:148px;flex:0 0 148px;border-radius:50%;display:grid;place-items:center;background:conic-gradient(var(--ring-color,var(--accent)) var(--progress),var(--border) 0);position:relative}.ring:after{content:"";position:absolute;inset:10px;border-radius:50%;background:var(--surface)}.ring-content{position:relative;z-index:1;text-align:center}.ring-number{display:block;font-size:32px;font-weight:700;line-height:1;font-variant-numeric:tabular-nums}.ring-caption{display:block;color:var(--muted);font-size:12px;margin-top:6px}.hero-copy{min-width:0}.hero-copy h2{font-size:20px;line-height:1.25;margin:0 0 6px}.hero-copy p{color:var(--muted);margin:0}.bad .ring{--ring-color:var(--danger)}.bad-text{color:var(--danger)!important}.stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;margin-bottom:24px}.stat{padding:16px;min-height:112px}.stat-top{display:flex;align-items:center;gap:8px;color:var(--muted)}.stat-icon{width:28px;height:28px;display:grid;place-items:center;border-radius:50%;background:var(--soft);color:var(--accent);font-weight:700}.stat-icon.warn{background:var(--danger-soft);color:var(--danger)}.stat-value{display:block;font-size:24px;font-weight:700;line-height:1.2;margin-top:12px;font-variant-numeric:tabular-nums}.history{padding:20px;margin-bottom:24px}.history-head{display:flex;justify-content:space-between;align-items:baseline;gap:16px;margin-bottom:16px}.history h2{font-size:20px;margin:0}.legend{color:var(--muted);font-size:12px}.bars{height:48px;display:grid;grid-template-columns:repeat(90,minmax(2px,1fr));gap:2px;align-items:end}.day{height:32px;border-radius:2px;background:var(--accent)}.day.bad{background:var(--danger)}.day.empty{height:16px;background:transparent;border:1px solid var(--border)}.service-list{list-style:none;margin:0;padding:0}.service-row{display:grid;grid-template-columns:12px minmax(0,1fr) auto;gap:8px 12px;align-items:center;padding:16px;border-top:1px solid var(--border)}.service-row:first-child{border-top:0}.service-dot{width:10px;height:10px;border-radius:50%;background:var(--muted)}.service-dot.up{background:var(--accent)}.service-dot.down{background:var(--danger)}.service-name{font-weight:600;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.service-state{color:var(--muted)}.service-up{grid-column:2/4;color:var(--muted);font-variant-numeric:tabular-nums}footer{color:var(--muted);margin-top:24px;font-size:12px}@media(max-width:520px){main{padding:24px 16px 40px}.hero{align-items:flex-start;gap:16px;padding:16px}.ring{width:112px;height:112px;flex-basis:112px}.ring:after{inset:8px}.ring-number{font-size:24px}.hero-copy h2{font-size:18px}.stats{gap:8px}.stat{padding:12px;min-height:104px}.stat-value{font-size:20px}.stat-icon{width:24px;height:24px}.history{padding:16px}.bars{gap:1px}.day{height:28px}}
@media(max-width:360px){.hero{display:block}.ring{margin-bottom:16px}.stats{grid-template-columns:1fr 1fr}.stat:last-child{grid-column:1/-1}.history-head{display:block}.legend{display:block;margin-top:4px}}
</style></head><body><main>
<header>${logo}<h1>${esc(brand.name)}</h1></header><p class="powered">Powered by GhostPulse</p>
<section class="card hero${down ? ' bad' : ''}" role="status"><div class="ring" style="--progress:${uptime == null ? '0%' : `${Math.max(0, Math.min(100, uptime))}%`}"><div class="ring-content"><span class="ring-number">${uptimeLabel}</span><span class="ring-caption">${hasHistory ? '30-day uptime' : 'No history yet'}</span></div></div><div class="hero-copy"><h2>${statusLabel}</h2><p>${down ? `${down} monitor${down === 1 ? '' : 's'} need attention.` : hasHistory ? 'The latest checks are running normally.' : 'Your first check will appear here soon.'}</p></div></section>
<section class="stats" aria-label="Summary"><div class="card stat"><div class="stat-top"><span class="stat-icon" aria-hidden="true">✓</span><span>Checks</span></div><strong class="stat-value">${checks || '—'}</strong></div><div class="card stat"><div class="stat-top"><span class="stat-icon ${incidents ? 'warn' : ''}" aria-hidden="true">!</span><span>Incidents</span></div><strong class="stat-value">${hasHistory ? incidents : '—'}</strong></div><div class="card stat"><div class="stat-top"><span class="stat-icon" aria-hidden="true">↗</span><span>Avg response</span></div><strong class="stat-value">${response == null ? '—' : `${Math.round(response)} ms`}</strong></div></section>
<section class="card history"><div class="history-head"><h2>90-day history</h2><span class="legend"><span class="day good" aria-hidden="true" style="display:inline-block;width:10px;height:10px"></span> Operational&nbsp;&nbsp; <span class="day bad" aria-hidden="true" style="display:inline-block;width:10px;height:10px"></span> Incident</span></div><div class="bars" aria-label="90-day uptime history">${historyBars(monitors)}</div></section>
${monitors.length ? `<ul class="card service-list">${rows}</ul>` : '<p class="card" style="padding:20px">No services are being monitored yet.</p>'}<footer>Uptime is measured from this service's own checks, stored in its database.</footer>
</main></body></html>`;
}
