const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let monitors = [];
let editing = null;

async function api(path, opts = {}) {
  const res = await fetch(path, { credentials: 'same-origin', headers: { 'content-type': 'application/json' }, ...opts, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/api/login') { show('login'); throw new Error('Sign in again'); }
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}
function show(view) {
  for (const v of ['loading', 'setup', 'login', 'app']) $(v).hidden = v !== view;
}
function setBrand(b) {
  document.querySelectorAll('[data-name]').forEach((n) => { n.textContent = b.name; });
  document.querySelectorAll('[data-logo]').forEach((n) => { n.innerHTML = b.logo ? `<img src="${esc(b.logo)}" alt="">` : ''; });
  document.documentElement.style.setProperty('--accent', b.accent);
  $('statusLink').href = `/status/${b.slug}`;
}
function notice(text, kind = 'ok') {
  const n = $('notice'); n.textContent = text; n.className = `msg ${kind}`; n.hidden = false;
}
const pct = (v) => (v == null ? '–' : `${v.toFixed(2)}%`);
const when = (t) => (t ? new Date(t).toLocaleString() : 'Not yet');

async function boot() {
  try {
    const s = await api('/api/session');
    setBrand(s.brand);
    if (s.setup) { $('setupMsg').textContent = `${s.setup.message}.`; show('setup'); return; }
    $('loginHint').textContent = s.password === 'setup'
      ? 'First sign-in: the password you enter now (8+ characters) becomes the dashboard password.'
      : s.password === 'unconfigured'
        ? 'Sign-in is off: set DASHBOARD_PASSWORD in the deployment settings, then reload.'
        : 'Enter the dashboard password.';
    if (s.authed) { show('app'); loadMonitors(); } else show('login');
  } catch (e) {
    show('login'); $('loginErr').textContent = `Can't reach the server: ${e.message}`; $('loginErr').hidden = false;
  }
}

$('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('loginBtn'); btn.disabled = true; btn.textContent = 'Signing in…'; $('loginErr').hidden = true;
  try {
    await api('/api/login', { method: 'POST', body: { password: $('password').value } });
    $('password').value = ''; show('app'); loadMonitors();
  } catch (err) { $('loginErr').textContent = err.message; $('loginErr').hidden = false; }
  finally { btn.disabled = false; btn.textContent = 'Sign in'; }
});
$('logout').addEventListener('click', async () => { await api('/api/logout', { method: 'POST' }).catch(() => {}); show('login'); });

document.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('[data-tab]').forEach((x) => x.removeAttribute('aria-current'));
  b.setAttribute('aria-current', 'page');
  for (const tab of ['monitors', 'clients', 'alerts']) $('tab-' + tab).hidden = b.dataset.tab !== tab;
  if (b.dataset.tab === 'alerts') loadAlerts();
  else if (b.dataset.tab === 'clients') loadClients();
  else loadMonitors();
}));

async function loadMonitors() {
  $('monErr').hidden = true;
  $('monRows').innerHTML = '<tr><td colspan="8" class="muted">Loading monitors…</td></tr>';
  $('monTable').hidden = false; $('monEmpty').hidden = true;
  try {
    monitors = (await api('/api/monitors')).monitors;
    render();
  } catch (e) { $('monTable').hidden = true; $('monErr').textContent = `Couldn't load monitors: ${e.message}`; $('monErr').hidden = false; }
}
function render() {
  const active = monitors.filter((m) => !m.paused);
  $('sTotal').textContent = monitors.length;
  $('sDown').textContent = active.filter((m) => m.state === 'down').length;
  const ups = active.map((m) => m.up24).filter((v) => v != null);
  const mss = active.map((m) => m.avg24).filter((v) => v != null);
  $('sUp').textContent = ups.length ? pct(ups.reduce((a, b) => a + b, 0) / ups.length) : '–';
  $('sMs').textContent = mss.length ? `${Math.round(mss.reduce((a, b) => a + b, 0) / mss.length)} ms` : '–';
  $('monEmpty').hidden = monitors.length > 0;
  $('monTable').hidden = monitors.length === 0;
  $('monRows').innerHTML = monitors.map((m) => {
    const st = m.paused ? 'paused' : m.state;
    const label = { up: 'Up', down: 'Down', unknown: 'Waiting', paused: 'Paused' }[st] || st;
    return `<tr><td><strong>${esc(m.name)}</strong><div class="url">${esc(m.url)}</div></td>
      <td><span class="pill ${st}">${label}</span></td>
      <td class="num">${pct(m.up24)}</td><td class="num">${pct(m.up7)}</td><td class="num">${pct(m.up30)}</td>
      <td class="num">${m.avg24 ?? '–'}</td><td>${esc(when(m.last_checked_at))}${m.last_error ? `<div class="muted">${esc(m.last_error)}</div>` : ''}</td>
      <td><div class="actions"><button class="btn" data-act="edit" data-id="${m.id}">Edit</button>
      <button class="btn" data-act="pause" data-id="${m.id}">${m.paused ? 'Resume' : 'Pause'}</button>
      <button class="btn danger" data-act="delete" data-id="${m.id}">Delete</button></div></td></tr>`;
  }).join('');
}

$('monRows').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-act]'); if (!b) return;
  const m = monitors.find((x) => x.id === Number(b.dataset.id)); if (!m) return;
  try {
    if (b.dataset.act === 'edit') return openForm(m);
    b.disabled = true;
    if (b.dataset.act === 'pause') { await api(`/api/monitors/${m.id}`, { method: 'PATCH', body: { paused: !m.paused } }); notice(m.paused ? `${m.name} resumed` : `${m.name} paused`); }
    if (b.dataset.act === 'delete') {
      if (!confirm(`Delete ${m.name} and its history?`)) { b.disabled = false; return; }
      await api(`/api/monitors/${m.id}`, { method: 'DELETE' }); notice(`${m.name} deleted`);
    }
    loadMonitors();
  } catch (err) { b.disabled = false; notice(err.message, 'err'); }
});

function openForm(m = null) {
  editing = m;
  $('formTitle').textContent = m ? `Edit ${m.name}` : 'Add monitor';
  $('fName').value = m?.name ?? ''; $('fUrl').value = m?.url ?? '';
  $('fInt').value = m?.interval_sec ?? 300; $('fStatus').value = m?.expected_status ?? 200; $('fKw').value = m?.keyword ?? '';
  $('formErr').hidden = true; $('monForm').hidden = false; $('fName').focus();
}
$('addBtn').addEventListener('click', () => openForm());
$('cancelBtn').addEventListener('click', () => { $('monForm').hidden = true; editing = null; });
$('monForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = { name: $('fName').value, url: $('fUrl').value, interval_sec: Number($('fInt').value), expected_status: Number($('fStatus').value), keyword: $('fKw').value };
  const btn = $('saveBtn'); btn.disabled = true; $('formErr').hidden = true;
  try {
    if (editing) await api(`/api/monitors/${editing.id}`, { method: 'PATCH', body });
    else await api('/api/monitors', { method: 'POST', body });
    notice(editing ? `${body.name} saved` : `${body.name} added. First check within a minute.`);
    $('monForm').hidden = true; editing = null; loadMonitors();
  } catch (err) { $('formErr').textContent = err.message; $('formErr').hidden = false; }
  finally { btn.disabled = false; }
});
$('runNow').addEventListener('click', async (e) => {
  const b = e.currentTarget; b.disabled = true; b.textContent = 'Checking…';
  try { const r = await api('/api/cron', { method: 'POST' }); notice(r.checked ? `Checked ${r.checked} monitor(s)` : 'Nothing due right now: every monitor was checked within its interval'); loadMonitors(); }
  catch (err) { notice(err.message, 'err'); }
  finally { b.disabled = false; b.textContent = 'Check now'; }
});

async function loadAlerts() {
  $('alErr').hidden = true; $('alEmpty').hidden = true; $('alTable').hidden = false;
  $('alRows').innerHTML = '<tr><td colspan="4" class="muted">Loading alerts…</td></tr>';
  try {
    const { alerts } = await api('/api/alerts');
    $('alEmpty').hidden = alerts.length > 0; $('alTable').hidden = alerts.length === 0;
    $('alRows').innerHTML = alerts.map((a) => `<tr><td>${esc(when(a.created_at))}</td><td>${esc(a.monitor_name)}</td>
      <td><span class="pill ${a.kind === 'down' ? 'down' : 'up'}">${a.kind === 'down' ? 'Down' : 'Recovered'}</span></td>
      <td>${a.delivered ? 'Sent' : 'Not sent'}<div class="muted">${esc(a.detail)}</div></td></tr>`).join('');
  } catch (e) { $('alTable').hidden = true; $('alErr').textContent = `Couldn't load alerts: ${e.message}`; $('alErr').hidden = false; }
}

// Keep status and uptime current while the dashboard stays open (the server checks every minute).
const REFRESH_MS = 30000;
setInterval(() => {
  if (document.hidden || $('app').hidden) return;
  if (!$('tab-alerts').hidden) loadAlerts(); else loadMonitors();
}, REFRESH_MS);

boot();
