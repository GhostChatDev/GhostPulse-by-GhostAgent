const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let monitors = [];
let editing = null;
let clients = [];
let editingClient = null;
function clientOptions() {
  const choices = [...clients];
  for (const m of monitors) {
    if (m.client_id != null && !choices.some((c) => c.id === m.client_id)) choices.push({ id: m.client_id, name: `Client #${m.client_id} (name unavailable)` });
  }
  const options = choices.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
  for (const [id, prefix] of [['fClient', '<option value="">No client</option>'], ['clientFilter', '<option value="all">All clients</option><option value="">No client</option>']]) {
    const value = $(id).value;
    $(id).innerHTML = prefix + options;
    $(id).value = [...$(id).options].some((o) => o.value === value) ? value : (id === 'clientFilter' ? 'all' : '');
  }
}
async function refreshClients() { clients = (await api('/api/clients')).clients; clientOptions(); }
async function loadClients() {
  $('clientErr').hidden = true; $('retryClients').hidden = true; $('clientEmpty').hidden = true;
  $('clientRows').textContent = 'Loading clients…';
  try {
    await refreshClients();
    $('clientEmpty').hidden = clients.length > 0;
    $('clientRows').innerHTML = clients.map((c) => `<article class="card client-row"><div><h2>${esc(c.name)}</h2><p class="muted">${esc(c.slug)} · ${c.monitor_count} monitor(s)</p>${c.contact_email ? `<p>${esc(c.contact_email)}</p>` : ''}</div><div class="actions"><button class="btn" data-client="edit" data-id="${c.id}">Edit</button><button class="btn danger" data-client="delete" data-id="${c.id}">Delete</button></div></article>`).join('');
  } catch (e) { $('clientRows').textContent = ''; $('clientErr').textContent = `Couldn't load clients: ${e.message}`; $('clientErr').hidden = false; $('retryClients').hidden = false; }
}
function openClient(c = null) {
  editingClient = c;
  $('clientTitle').textContent = c ? 'Edit client' : 'Add client';
  for (const [id, key] of [['cName','name'], ['cSlug','slug'], ['cLogo','logo_url'], ['cAccent','accent'], ['cEmail','contact_email']]) $(id).value = c?.[key] ?? '';
  $('clientFormErr').hidden = true; $('clientForm').hidden = false; $('cName').focus();
}
$('addClient').addEventListener('click', () => openClient());
$('cancelClient').addEventListener('click', () => { $('clientForm').hidden = true; editingClient = null; });
$('retryClients').addEventListener('click', loadClients);
$('clientFilter').addEventListener('change', render);
$('clientForm').addEventListener('submit', async (e) => {
  e.preventDefault(); $('saveClient').disabled = true; $('clientFormErr').hidden = true;
  const body = { name: $('cName').value, slug: $('cSlug').value, logo_url: $('cLogo').value, accent: $('cAccent').value, contact_email: $('cEmail').value };
  try {
    await api(editingClient ? `/api/clients/${editingClient.id}` : '/api/clients', { method: editingClient ? 'PATCH' : 'POST', body });
    $('clientForm').hidden = true; editingClient = null;
    $('clientNotice').textContent = `${body.name} saved`; $('clientNotice').hidden = false; await loadClients();
  } catch (err) { $('clientFormErr').textContent = err.message; $('clientFormErr').hidden = false; }
  finally { $('saveClient').disabled = false; }
});
$('clientRows').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-client]'); if (!b) return;
  const c = clients.find((x) => x.id === Number(b.dataset.id)); if (!c) return;
  if (b.dataset.client === 'edit') return openClient(c);
  if (!confirm(`Delete ${c.name}? All its monitors and history are kept and moved to “No client”.`)) return;
  b.disabled = true;
  try {
    await api(`/api/clients/${c.id}`, { method: 'DELETE' });
    if (editingClient?.id === c.id) { $('clientForm').hidden = true; editingClient = null; }
    $('clientNotice').textContent = `${c.name} deleted. Monitors are now under “No client”.`; $('clientNotice').hidden = false;
    await loadClients();
  } catch (err) { b.disabled = false; $('clientErr').textContent = err.message; $('clientErr').hidden = false; }
});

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
  if ($('statusLinkMobile')) $('statusLinkMobile').href = `/status/${b.slug}`;
}
function notice(text, kind = 'ok') {
  const n = $('notice'); n.textContent = text; n.className = `msg ${kind}`; n.hidden = false;
}
const pct = (v) => (v == null ? '–' : `${v.toFixed(2)}%`);
// The last check reads "2 min ago"; the full date stays in the hover title.
const when = (t) => {
  const ms = t ? Date.now() - new Date(t).getTime() : NaN;
  if (Number.isNaN(ms)) return 'Not yet';
  const min = Math.floor(ms / 60000);
  if (min < 1) return 'Just now';
  if (min < 60) return `${min} min ago`;
  if (min < 1440) return `${Math.floor(min / 60)} h ago`;
  return `${Math.floor(min / 1440)} d ago`;
};
// The last check reads "2 min ago"; hovering shows the full date.
const whenTitle = (t) => (t ? new Date(t).toLocaleString() : 'Not yet');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Fixed to UTC so the same check reads "since 5 Dec" on a computer set to any timezone,
// the same day the public status page shows.
const shortDate = (t) => {
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? '–' : `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
};
// A 7 d or 30 d figure is shown when the whole window of checks exists, or when real
// downtime inside a shorter window must not be hidden (then it says since when). A perfect
// 100% from a few hours of checks is never claimed: it reads "since <first check>".
const windowPct = (v, complete, firstCheckAt) => {
  if (v != null && (complete || Number(v) < 100)) return `${Number(v).toFixed(2)}%`;
  return firstCheckAt ? `since ${shortDate(firstCheckAt)}` : '–';
};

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
async function logout() { await api('/api/logout', { method: 'POST' }).catch(() => {}); show('login'); }
$('logout').addEventListener('click', logout);
$('logoutMobile').addEventListener('click', async () => { await logout(); $('logoutMobile').closest('details').open = false; });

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
    const result = await api('/api/monitors');
    monitors = result.monitors;
    render();
    // Client names enhance the list; they must not block existing monitors.
    refreshClients().then(render).catch((e) => {
      $('monErr').textContent = `Couldn't load clients: ${e.message}. Monitors are still available.`;
      $('monErr').hidden = false;
    });
  } catch (e) { $('monTable').hidden = true; $('monErr').textContent = `Couldn't load monitors: ${e.message}`; $('monErr').hidden = false; }
}
function render() {
  // Formatters repeated inside render() so the dashboard tests can run this one function alone.
  const whenTitle = (t) => (t ? new Date(t).toLocaleString() : 'Not yet');
  // UTC on purpose: the same check reads "since 5 Dec" in every timezone, as on the status page.
  const shortDate = (t) => {
    const d = new Date(t);
    return Number.isNaN(d.getTime()) ? '–'
      : `${d.getUTCDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]}`;
  };
  // A 7 d or 30 d cell only shows a percentage once that many days of real checks exist.
  const windowComplete = (t, days) => {
    const ms = t ? new Date(t).getTime() : NaN;
    return !Number.isNaN(ms) && Date.now() - ms >= days * 86_400_000;
  };
  const windowPct = (v, complete, firstCheckAt) => {
    if (v != null && (complete || Number(v) < 100)) return `${Number(v).toFixed(2)}%`;
    return firstCheckAt ? `since ${shortDate(firstCheckAt)}` : '–';
  };
  const active = monitors.filter((m) => !m.paused);
  $('sTotal').textContent = monitors.length;
  const downNow = active.filter((m) => m.state === 'down').length;
  $('statDown').textContent = downNow;
  // parentElement is the card itself; red only when a monitor is actually down.
  $('statDown').parentElement?.classList.toggle('down', downNow > 0);
  const ups = active.map((m) => m.up24).filter((v) => v != null);
  const mss = active.map((m) => m.avg24).filter((v) => v != null);
  $('sUp').textContent = ups.length ? pct(ups.reduce((a, b) => a + b, 0) / ups.length) : '–';
  $('sMs').textContent = mss.length ? `${Math.round(mss.reduce((a, b) => a + b, 0) / mss.length)} ms` : '–';
  const filter = $('clientFilter').value;
  const visible = monitors.filter((m) => filter === 'all' || String(m.client_id ?? '') === filter);
  $('monEmptyTitle').textContent = filter === 'all' ? 'No monitors yet' : 'No monitors here yet';
  $('monEmptyHelp').textContent = filter === 'all'
    ? 'Add a URL and GhostPulse will check it on its interval.'
    : filter === '' ? 'Add a monitor without a client, or choose another filter above.'
      : 'Add a monitor for this client, or choose another client above.';
  $('monEmpty').hidden = visible.length > 0;
  $('monTable').hidden = visible.length === 0;
  $('monRows').innerHTML = visible.map((m) => {
    const st = m.paused ? 'paused' : m.state;
    const label = { up: 'Up', down: 'Down', unknown: 'Waiting', paused: 'Paused' }[st] || st;
    // The 7 d / 30 d cells only show a percentage once that much real time has been checked.
    return `<tr><td><strong>${esc(m.name)}</strong><div class="url">${esc(m.url)}</div><div class="muted">Client: ${esc(m.client_id == null ? 'No client yet' : (m.client_name ?? clients.find((c) => c.id === m.client_id)?.name ?? `Client #${m.client_id} (name unavailable)`))}</div></td>
      <td data-label="Status"><span class="pill ${st}">${label}</span></td>
      <td class="num" data-label="24 h">${pct(m.up24)}</td><td class="num" data-label="7 d">${windowPct(m.up7, windowComplete(m.first_check_at, 7), m.first_check_at)}</td><td class="num" data-label="30 d">${windowPct(m.up30, windowComplete(m.first_check_at, 30), m.first_check_at)}</td>
      <td class="num" data-label="Avg ms">${m.avg24 ?? '–'}</td><td data-label="Last check"><span title="${esc(whenTitle(m.last_checked_at))}">${esc(when(m.last_checked_at))}</span>${m.last_error ? `<div class="muted">${esc(m.last_error)}</div>` : ''}</td>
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
  $('fClient').value = String(m?.client_id ?? ($('clientFilter').value === 'all' ? '' : $('clientFilter').value));
  $('formErr').hidden = true; $('monForm').hidden = false; $('fName').focus();
}
$('addBtn').addEventListener('click', () => openForm());
$('cancelBtn').addEventListener('click', () => { $('monForm').hidden = true; editing = null; });
$('monForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = { name: $('fName').value, url: $('fUrl').value, interval_sec: Number($('fInt').value), expected_status: Number($('fStatus').value), keyword: $('fKw').value, client_id: $('fClient').value ? Number($('fClient').value) : null };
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
  if (!$('tab-alerts').hidden) loadAlerts();
  else if (!$('tab-clients').hidden) { if ($('clientForm').hidden) loadClients(); }
  else if ($('monForm').hidden) loadMonitors();
}, REFRESH_MS);

boot();
