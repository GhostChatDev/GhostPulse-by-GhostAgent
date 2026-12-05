// Database tests require an explicit TEST_DATABASE_URL and use a disposable schema.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { slugify, validateClient, parseClientId } from '../lib/clients.js';
import { validateMonitor, handle } from '../lib/app.js';
import { migrationFiles } from '../lib/db.js';
import pg from 'pg';
import { isolateClientDatabase } from './helpers/client-database.js';

test('migration files run in name order, 001 then 002', () => {
  const files = migrationFiles();
  assert.deepEqual(files.slice(0, 2), ['001_init.sql', '002_clients.sql']);
});

test('client form: slug from the name, accent #RRGGBB, email, long names', () => {
  assert.equal(slugify('Café Rivière & Fils'), 'cafe-riviere-fils');
  const ok = validateClient({ name: 'Acme Dental', accent: '#0f7a57', contact_email: 'alex@example.com' });
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.value.slug, 'acme-dental');
  assert.equal(ok.value.accent, '#0F7A57');
  assert.equal(ok.value.logo_url, null);
  assert.ok(validateClient({ name: 'A', accent: 'green' }).errors.length);
  assert.ok(validateClient({ name: 'A', contact_email: 'nope' }).errors.length);
  assert.ok(validateClient({ name: 'A', logo_url: 'http://x.com/a.png' }).errors.length);
  assert.ok(validateClient({ name: '' }).errors.length);
  assert.deepEqual(validateClient({ name: 'N'.repeat(120) }).errors, []);
  assert.ok(validateClient({ name: 'N'.repeat(121) }).errors.length);
});

test('monitor form: client_id is a number or empty for "No client"', () => {
  assert.equal(parseClientId('').value, null);
  assert.equal(parseClientId(null).value, null);
  assert.equal(parseClientId('7').value, 7);
  assert.ok(parseClientId('abc').error);
  assert.equal(validateMonitor({ client_id: '' }, true).value.client_id, null);
  assert.ok(validateMonitor({ client_id: -1 }, true).errors.length);
});

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const db = Boolean(testDatabaseUrl);
let pool; let server; let base; let j; let admin; let isolated;
const originalDatabaseUrl = process.env.DATABASE_URL;

test('database suite requires TEST_DATABASE_URL, not the ordinary app connection', () => {
  assert.equal(db, Boolean(testDatabaseUrl));
  if (process.env.REQUIRE_TEST_DATABASE === '1') assert.ok(testDatabaseUrl, 'Agency checks must supply TEST_DATABASE_URL');
  assert.ok(testDatabaseUrl, 'Database coverage NOT RUN: set TEST_DATABASE_URL to run migrations, CRUD, assignment and delete tests');
});

before(async () => {
  if (!db) return;
  admin = new pg.Pool({ connectionString: testDatabaseUrl, max: 1 });
  isolated = await isolateClientDatabase(testDatabaseUrl, admin);
  process.env.DATABASE_URL = isolated.connectionString;
  const { getPool, runMigrations, ready } = await import('../lib/db.js');
  delete process.env.DASHBOARD_PASSWORD;
  delete process.env.VERCEL;
  // An older database: only 001 ran and a monitor already exists.
  const p = getPool();
  assert.match((await p.query('SELECT current_schema() AS name')).rows[0].name, /^client_test_[a-f0-9]{32}$/);
  const { readFileSync } = await import('node:fs');
  await p.query(readFileSync(new URL('../migrations/001_init.sql', import.meta.url), 'utf8'));
  await p.query(`INSERT INTO monitors (name, url) VALUES ('Old site', 'https://example.com/')`);
  await runMigrations(p);
  await runMigrations(p);
  pool = await ready();
  server = await new Promise((r) => { const s = http.createServer(handle).listen(0, '127.0.0.1', () => r(s)); });
  base = `http://127.0.0.1:${server.address().port}`;
  const lr = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: 'correct horse battery' }) });
  assert.equal(lr.status, 200);
  j = { 'content-type': 'application/json', cookie: lr.headers.get('set-cookie').split(';')[0] };
});
after(async () => {
  if (!db) return;
  try {
    if (server) await new Promise((r) => server.close(() => r()));
    const { closePool } = await import('../lib/db.js');
    await closePool();
    if (isolated) await isolated.cleanup();
  } finally {
    process.env.DATABASE_URL = originalDatabaseUrl;
    if (admin) await admin.end();
  }
});

const call = (path, method = 'GET', body) => fetch(`${base}${path}`, { method, headers: j, body: body ? JSON.stringify(body) : undefined })
  .then(async (r) => ({ status: r.status, body: await r.json() }));

test('migrations run twice without error and the old monitor survives with no client', { skip: !db && 'no DATABASE_URL' }, async () => {
  const { rows } = await pool.query(`SELECT name, client_id FROM monitors`);
  assert.deepEqual(rows, [{ name: 'Old site', client_id: null }]);
  const list = await call('/api/monitors');
  assert.equal(list.status, 200);
  assert.equal(list.body.monitors[0].client_id, null);
  assert.equal(list.body.monitors[0].client_name, null);
});

test('client CRUD: add, list, edit, duplicate slug refused', { skip: !db && 'no DATABASE_URL' }, async () => {
  assert.deepEqual((await call('/api/clients')).body.clients, []);
  const a = await call('/api/clients', 'POST', { name: 'Acme Dental', accent: '#123ABC', contact_email: 'alex@example.com' });
  assert.equal(a.status, 201);
  assert.equal(a.body.client.slug, 'acme-dental');
  const dup = await call('/api/clients', 'POST', { name: 'Acme Dental' });
  assert.equal(dup.status, 409);
  const bad = await call('/api/clients', 'POST', { name: 'X', accent: 'red' });
  assert.equal(bad.status, 400);
  const e = await call(`/api/clients/${a.body.client.id}`, 'PATCH', { name: 'Acme Dental Group' });
  assert.equal(e.status, 200);
  assert.equal(e.body.client.name, 'Acme Dental Group');
  assert.equal(e.body.client.slug, 'acme-dental');
  const list = (await call('/api/clients')).body.clients;
  assert.equal(list.length, 1);
  assert.equal(list[0].monitor_count, 0);
  assert.equal((await call('/api/clients/99999', 'PATCH', { name: 'Z' })).status, 404);
  assert.equal((await call('/api/clients/99999', 'DELETE')).status, 404);
});

test('monitors can be assigned to a client, moved, and set back to no client', { skip: !db && 'no DATABASE_URL' }, async () => {
  const c = (await call('/api/clients', 'POST', { name: 'Blue Bakery' })).body.client;
  const m = await call('/api/monitors', 'POST', { name: 'Bakery shop', url: 'https://example.org/', client_id: c.id });
  assert.equal(m.status, 201);
  assert.equal(m.body.monitor.client_id, c.id);
  const list = (await call('/api/monitors')).body.monitors.find((x) => x.id === m.body.monitor.id);
  assert.equal(list.client_name, 'Blue Bakery');
  assert.equal((await call('/api/monitors', 'POST', { name: 'X', url: 'https://example.org/', client_id: 99999 })).status, 400);
  const none = await call(`/api/monitors/${m.body.monitor.id}`, 'PATCH', { client_id: null });
  assert.equal(none.body.monitor.client_id, null);
  const back = await call(`/api/monitors/${m.body.monitor.id}`, 'PATCH', { client_id: c.id });
  assert.equal(back.body.monitor.client_id, c.id);
});

test('deleting a client keeps its monitors and moves them to no client', { skip: !db && 'no DATABASE_URL' }, async () => {
  const c = (await call('/api/clients', 'POST', { name: 'Gone Co' })).body.client;
  const ids = [];
  for (const n of ['Gone one', 'Gone two']) ids.push((await call('/api/monitors', 'POST', { name: n, url: 'https://example.net/', client_id: c.id })).body.monitor.id);
  const d = await call(`/api/clients/${c.id}`, 'DELETE');
  assert.equal(d.status, 200);
  assert.equal(d.body.moved, 2);
  const { rows } = await pool.query('SELECT id, client_id FROM monitors WHERE id = ANY($1) ORDER BY id', [ids]);
  assert.deepEqual(rows, ids.map((id) => ({ id, client_id: null })));
  assert.equal((await call('/api/clients')).body.clients.some((x) => x.id === c.id), false);
});
