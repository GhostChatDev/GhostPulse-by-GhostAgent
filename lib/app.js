import { readFileSync } from 'node:fs';
import { ready } from './db.js';
import { runDue, listMonitors, statusHistory } from './monitor.js';
import { login, passwordState, sessionCookie, isAuthed, cronAllowed } from './auth.js';
import { renderStatusPage } from './status-page.js';
import { addCoverage } from './uptime.js';
import { clientReport, renderReport, sendMonthlyReports } from './reports.js';
import { runSslChecks } from './ssl.js';
import { loadDemoData } from './onboarding.js';
import { validateClient, parseClientId, listClients, createClient, updateClient, deleteClient, clientDbError } from './clients.js';

const dashboardHtml = () => readFileSync(new URL('../public/dashboard.html', import.meta.url), 'utf8');

// Settings the app can't run without. When one is missing every screen explains it instead of a 500.
export const SETUP_MESSAGE = 'Database not set up: add DATABASE_URL in Vercel → Settings → Environment Variables';
// On Vercel (VERCEL=1) sign-in needs DASHBOARD_PASSWORD and the scheduled checks need CRON_SECRET.
const onVercel = () => Boolean(process.env.VERCEL) || process.env.REQUIRE_DASHBOARD_PASSWORD === '1';
export const missingSettings = () => ['DATABASE_URL', ...(onVercel() ? ['DASHBOARD_PASSWORD', 'CRON_SECRET'] : [])]
  .filter((k) => !process.env[k]);
export const setupMessage = (missing) => (missing.includes('DATABASE_URL') ? SETUP_MESSAGE
  : `Setup not finished: add ${missing.join(' and ')} in Vercel → Settings → Environment Variables`);
// The setup page, shown straight away by the server (no waiting for the script).
const escapeHtml = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const setupHtml = (missing = missingSettings()) => dashboardHtml()
  .replace('<div id="loading" class="login">', '<div id="loading" class="login" hidden>')
  .replace('<section id="setup" class="login" hidden>', '<section id="setup" class="login">')
  .replace(/<p id="setupMsg">[^<]*<\/p>/, `<p id="setupMsg">${escapeHtml(setupMessage(missing))}.</p>`);

export const brand = () => ({
  name: process.env.BUSINESS_NAME || 'GhostPulse',
  logo: process.env.BUSINESS_LOGO_URL || '',
  accent: /^#[0-9a-fA-F]{6}$/.test(process.env.BRAND_ACCENT || '') ? process.env.BRAND_ACCENT : '#0F7A57',
  slug: process.env.STATUS_SLUG || 'status',
});

function send(res, status, body, headers = {}) {
  const isJson = typeof body !== 'string';
  res.writeHead(status, {
    'content-type': isJson ? 'application/json; charset=utf-8' : 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    ...headers,
  });
  res.end(isJson ? JSON.stringify(body) : body);
}

async function readJson(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 100000) throw Object.assign(new Error('Body too large'), { status: 413 });
  }
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { throw Object.assign(new Error('Invalid JSON'), { status: 400 }); }
}

// Validates a monitor form. `partial` allows edits that send only some fields.
export function validateMonitor(input, partial = false) {
  const out = {};
  const errors = [];
  const has = (k) => input[k] !== undefined;
  if (!partial || has('name')) {
    const name = String(input.name ?? '').trim();
    if (!name || name.length > 100) errors.push('Name is required (up to 100 characters)');
    out.name = name;
  }
  if (!partial || has('url')) {
    let ok = false;
    try { const u = new URL(String(input.url ?? '')); ok = u.protocol === 'http:' || u.protocol === 'https:'; } catch {}
    if (!ok) errors.push('URL must start with http:// or https://');
    out.url = String(input.url ?? '').trim();
  }
  if (!partial || has('interval_sec')) {
    const n = Number(input.interval_sec ?? 300);
    if (!Number.isInteger(n) || n < 60 || n > 86400) errors.push('Interval must be between 60 and 86400 seconds');
    out.interval_sec = n;
  }
  if (!partial || has('expected_status')) {
    const n = Number(input.expected_status ?? 200);
    if (!Number.isInteger(n) || n < 100 || n > 599) errors.push('Expected status must be 100 to 599');
    out.expected_status = n;
  }
  if (!partial || has('keyword')) {
    const k = input.keyword == null ? '' : String(input.keyword).trim();
    if (k.length > 200) errors.push('Keyword is up to 200 characters');
    out.keyword = k || null;
  }
  if (has('paused')) out.paused = Boolean(input.paused);
  if (has('client_id')) {
    const c = parseClientId(input.client_id);
    if (c.error) errors.push(c.error); else out.client_id = c.value;
  }
  return { value: out, errors };
}

export async function handle(req, res) {
  const url = new URL(req.url, 'http://local');
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const method = req.method;
  const secure = (req.headers['x-forwarded-proto'] || '') === 'https';
  try {
    const missing = missingSettings();
    if (path === '/' && method === 'GET') return send(res, 200, missing.length ? setupHtml() : dashboardHtml());
    if (path === '/app.js' && method === 'GET') {
      const js = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
      return send(res, 200, js, { 'content-type': 'text/javascript; charset=utf-8' });
    }
    if (path === '/api/health') return send(res, 200, { ok: true });
    if (missing.length) {
      const setup = { missing, message: setupMessage(missing) };
      if (path === '/api/session' && method === 'GET') return send(res, 200, { authed: false, setup, brand: brand() });
      if (path.startsWith('/api')) return send(res, 503, { error: setup.message, setup });
      return send(res, 503, setupHtml(missing));
    }

    const status = path.match(/^\/(?:api\/)?status\/([a-z0-9-]+)$/i);
    if (status && method === 'GET') {
      const b = brand();
      if (status[1] !== b.slug) return send(res, 404, path.startsWith('/api') ? { error: 'Not found' } : '<h1>Status page not found</h1>');
      const monitors = (await listMonitors({ includePaused: false })).map((m) => ({
        name: m.name, state: m.state, up30: m.up30, checks30: m.checks30, avg30: m.avg30, last_checked_at: m.last_checked_at,
      }));
      const history = await statusHistory();
      if (path.startsWith('/api')) return send(res, 200, { brand: b, monitors, history });
      return send(res, 200, renderStatusPage(b, monitors, history));
    }

    if (path === '/api/cron') {
      if (!cronAllowed(req) && !(await isAuthed(req))) return send(res, 401, { error: 'Unauthorized' });
      const results = await runDue();
      const pool = await ready();
      const reports = await sendMonthlyReports(pool);
      const ssl = await runSslChecks(pool);
      return send(res, 200, { checked: results.length, results, reports, ssl });
    }

    if (path === '/api/session' && method === 'GET') {
      return send(res, 200, { authed: await isAuthed(req), password: await passwordState(), brand: brand() });
    }
    if (path === '/api/login' && method === 'POST') {
      const body = await readJson(req);
      const token = await login(body.password);
      if (!token) return send(res, 401, { error: 'Wrong password. Passwords are at least 8 characters.' });
      return send(res, 200, { ok: true }, { 'set-cookie': sessionCookie(token, secure) });
    }
    if (path === '/api/logout' && method === 'POST') {
      return send(res, 200, { ok: true }, { 'set-cookie': sessionCookie(null, secure) });
    }

    if (path.startsWith('/api/')) {
      if (!(await isAuthed(req))) return send(res, 401, { error: 'Sign in first' });
      const pool = await ready();
      if (path === '/api/demo' && method === 'POST') return send(res, 200, await loadDemoData(pool));
      const reportRoute = path.match(/^\/api\/clients\/(\d+)\/report$/);
      if (reportRoute && method === 'GET') {
        const report = await clientReport(pool, Number(reportRoute[1]));
        return report ? send(res, 200, renderReport(report)) : send(res, 404, { error: 'Client not found' });
      }
      if (path === '/api/monitors' && method === 'GET') return send(res, 200, { monitors: await listMonitors() });
      if (path === '/api/monitors' && method === 'POST') {
        const { value, errors } = validateMonitor(await readJson(req));
        if (errors.length) return send(res, 400, { error: errors.join('. ') });
        const { rows } = await pool.query(
          `INSERT INTO monitors (name, url, interval_sec, expected_status, keyword, client_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
          [value.name, value.url, value.interval_sec, value.expected_status, value.keyword, value.client_id ?? null],
        ).catch((e) => { throw clientDbError(e); });
        return send(res, 201, { monitor: rows[0] });
      }
      const one = path.match(/^\/api\/monitors\/(\d+)$/);
      if (one && method === 'PATCH') {
        const { value, errors } = validateMonitor(await readJson(req), true);
        if (errors.length) return send(res, 400, { error: errors.join('. ') });
        const keys = Object.keys(value);
        if (!keys.length) return send(res, 400, { error: 'Nothing to change' });
        const sets = keys.map((k, i) => `${k} = $${i + 2}`);
        // Resuming, or changing the interval or URL, checks it straight away so the new settings apply now.
        if (value.paused === false || 'interval_sec' in value || 'url' in value) sets.push('next_check_at = now()');
        const { rows } = await pool.query(
          `UPDATE monitors SET ${sets.join(', ')} WHERE id = $1 RETURNING *`,
          [Number(one[1]), ...keys.map((k) => value[k])],
        ).catch((e) => { throw clientDbError(e); });
        return rows[0] ? send(res, 200, { monitor: rows[0] }) : send(res, 404, { error: 'Monitor not found' });
      }
      if (one && method === 'DELETE') {
        const { rowCount } = await pool.query('DELETE FROM monitors WHERE id = $1', [Number(one[1])]);
        return rowCount ? send(res, 200, { ok: true }) : send(res, 404, { error: 'Monitor not found' });
      }
      if (path === '/api/clients' && method === 'GET') return send(res, 200, { clients: await listClients(pool) });
      if (path === '/api/clients' && method === 'POST') {
        const { value, errors } = validateClient(await readJson(req));
        if (errors.length) return send(res, 400, { error: errors.join('. ') });
        return send(res, 201, { client: await createClient(pool, value) });
      }
      const oneClient = path.match(/^\/api\/clients\/(\d+)$/);
      if (oneClient && method === 'PATCH') {
        const { value, errors } = validateClient(await readJson(req), true);
        if (errors.length) return send(res, 400, { error: errors.join('. ') });
        const client = await updateClient(pool, Number(oneClient[1]), value);
        return client ? send(res, 200, { client }) : send(res, 404, { error: 'Client not found' });
      }
      if (oneClient && method === 'DELETE') {
        const moved = await deleteClient(pool, Number(oneClient[1]));
        return moved === null ? send(res, 404, { error: 'Client not found' }) : send(res, 200, { ok: true, moved });
      }
      if (path === '/api/alerts' && method === 'GET') {
        const { rows } = await pool.query('SELECT * FROM alerts ORDER BY created_at DESC, id DESC LIMIT 100');
        return send(res, 200, { alerts: rows });
      }
    }
    return send(res, 404, path.startsWith('/api') ? { error: 'Not found' } : '<h1>Not found</h1>');
  } catch (error) {
    console.error(error);
    return send(res, error.status || 500, { error: error.status ? error.message : 'Server error' });
  }
}
