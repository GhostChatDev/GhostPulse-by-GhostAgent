// Without DATABASE_URL the app must explain what to set, never crash with a 500.
// Needs no database: it removes DATABASE_URL for this file only (each test file runs in its own process).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { handle } from '../lib/app.js';

const MESSAGE = 'Database not set up: add DATABASE_URL in Vercel → Settings → Environment Variables';
let base;

before(async () => {
  delete process.env.DATABASE_URL;
  const server = http.createServer(handle).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  server.unref();
  base = `http://127.0.0.1:${server.address().port}`;
});

test('/api/session explains the missing database instead of a 500', async () => {
  const res = await fetch(`${base}/api/session`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(body.setup, 'session reports setup needed');
  assert.ok(body.setup.missing.includes('DATABASE_URL'));
  assert.equal(body.setup.message, MESSAGE);
});

test('the first screen shows the "Database not set up" page', async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  const html = await res.text();
  // The setup section must be visible and the loading screen hidden, not just present in the markup.
  assert.match(html, /<section id="setup" class="login">/, 'setup section is shown');
  assert.doesNotMatch(html, /<section id="setup"[^>]*hidden/, 'setup section is not hidden');
  assert.match(html, /<div id="loading" class="login" hidden>/, 'loading screen is hidden');
  assert.match(html, /<p id="setupMsg">Database not set up/);
});

test('on Vercel with a database but no DASHBOARD_PASSWORD or CRON_SECRET, setup names the missing ones', async () => {
  const saved = { ...process.env };
  process.env.DATABASE_URL = 'postgres://unused@127.0.0.1:1/none';
  process.env.VERCEL = '1';
  delete process.env.DASHBOARD_PASSWORD; delete process.env.CRON_SECRET;
  try {
    const body = await (await fetch(`${base}/api/session`)).json();
    assert.deepEqual(body.setup.missing, ['DASHBOARD_PASSWORD', 'CRON_SECRET']);
    assert.match(body.setup.message, /DASHBOARD_PASSWORD and CRON_SECRET/);
    const html = await (await fetch(`${base}/`)).text();
    assert.match(html, /<section id="setup" class="login">/);
    assert.match(html, /<p id="setupMsg">Setup not finished: add DASHBOARD_PASSWORD and CRON_SECRET/);
  } finally { process.env = saved; }
});

test('no route answers 500 when the database is missing', async () => {
  const routes = [['GET', '/api/monitors'], ['GET', '/api/alerts'], ['POST', '/api/login'], ['GET', '/api/cron'],
    ['GET', '/status/status'], ['GET', '/api/status/status']];
  for (const [method, path] of routes) {
    const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json' }, body: method === 'POST' ? '{"password":"long-enough-1"}' : undefined });
    assert.notEqual(res.status, 500, `${method} ${path} answered 500`);
    if (path.startsWith('/api/')) {
      assert.equal(res.status, 503, `${method} ${path}`);
      assert.equal((await res.json()).error, MESSAGE);
    }
  }
});

test('the old browser-only demo is gone, so / is the real dashboard', () => {
  const ignore = existsSync(new URL('../.vercelignore', import.meta.url))
    ? readFileSync(new URL('../.vercelignore', import.meta.url), 'utf8').split('\n').map((l) => l.trim()) : [];
  assert.ok(ignore.includes('index.html') || ignore.includes('/index.html'), 'old demo index.html is still deployed to Vercel');
});
