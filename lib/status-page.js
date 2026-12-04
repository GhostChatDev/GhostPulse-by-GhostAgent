const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function renderStatusPage(brand, monitors) {
  const down = monitors.filter((m) => m.state === 'down').length;
  const summary = !monitors.length ? 'No monitors yet'
    : down ? `${down} of ${monitors.length} services down` : 'All services up';
  const rows = monitors.map((m) => {
    const label = m.state === 'down' ? 'Down' : m.state === 'up' ? 'Up' : 'Waiting for first check';
    const up = m.up30 == null ? 'No data yet' : `${m.up30.toFixed(2)}% uptime, 30 days`;
    return `<li class="row"><span class="dot ${esc(m.state)}" aria-hidden="true"></span>
      <span class="name">${esc(m.name)}</span><span class="state">${label}</span><span class="up">${up}</span></li>`;
  }).join('');
  const logo = brand.logo ? `<img src="${esc(brand.logo)}" alt="" width="40" height="40">` : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(brand.name)} status</title>
<style>
:root{--accent:${esc(brand.accent)};--bg:#F6F8F7;--surface:#FFFFFF;--border:#DDE5E1;--text:#14231D;--muted:#55665F;--danger:#B42318;--r:12px}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:14px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:720px;margin:0 auto;padding:32px 16px}
header{display:flex;align-items:center;gap:16px;margin-bottom:24px}header img{border-radius:var(--r);object-fit:contain}
h1{font-size:20px;margin:0}.banner{background:var(--accent);color:#fff;border-radius:var(--r);padding:16px;font-size:20px;font-weight:600;margin-bottom:24px}
.banner.bad{background:var(--danger)}ul{list-style:none;margin:0;padding:0;background:var(--surface);border:1px solid var(--border);border-radius:var(--r)}
.row{display:grid;grid-template-columns:16px 1fr auto;gap:8px 16px;align-items:center;padding:16px;border-top:1px solid var(--border)}
.row:first-child{border-top:0}.dot{width:12px;height:12px;border-radius:50%;background:var(--muted)}.dot.up{background:var(--accent)}.dot.down{background:var(--danger)}
.name{font-weight:600;overflow-wrap:anywhere}.state{color:var(--muted)}.up{grid-column:2/4;color:var(--muted);font-variant-numeric:tabular-nums}
footer{color:var(--muted);margin-top:24px}
</style></head><body><main>
<header>${logo}<h1>${esc(brand.name)} status</h1></header>
<div class="banner${down ? ' bad' : ''}" role="status">${summary}</div>
${monitors.length ? `<ul>${rows}</ul>` : '<p>No services are being monitored yet.</p>'}
<footer>Uptime is measured from this service's own checks, stored in its database.</footer>
</main></body></html>`;
}
