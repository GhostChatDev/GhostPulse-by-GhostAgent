import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { ready, closePool } from '../lib/db.js';
import { loadDemoData } from '../lib/onboarding.js';
import { isolateClientDatabase } from './helpers/client-database.js';

test('first-run guide has three steps and an explicit demo action', () => {
  const html = readFileSync(new URL('../public/dashboard.html', import.meta.url), 'utf8');
  const guide = html.match(/<div id="firstRun"[\s\S]*?<\/ol>/)?.[0];
  assert.ok(guide);
  assert.match(guide, /Add your first monitor/);
  assert.equal((guide.match(/<li>/g) || []).length, 3);
  assert.match(html, /id="loadDemo"[^>]*>Load demo data/);
});

test('demo saves real paused records once, survives reload, and preserves existing monitors', {
  skip: !process.env.DATABASE_URL,
}, async () => {
  const original = process.env.DATABASE_URL;
  const admin = new pg.Pool({ connectionString: original });
  const isolated = await isolateClientDatabase(original, admin);
  try {
    await closePool();
    process.env.DATABASE_URL = isolated.connectionString;
    let pool = await ready();
    const results = await Promise.all([loadDemoData(pool), loadDemoData(pool)]);
    assert.equal(results.filter((r) => r.created).length, 1);
    await closePool();
    pool = await ready();
    const monitors = (await pool.query('SELECT * FROM monitors')).rows;
    assert.equal(monitors.length, 1);
    assert.equal(monitors[0].paused, true);
    assert.match(monitors[0].name, /^Demo/);
    assert.equal((await pool.query('SELECT * FROM checks')).rowCount, 0);
    assert.equal((await pool.query('SELECT * FROM alerts')).rowCount, 0);
    assert.equal((await pool.query('SELECT * FROM clients')).rowCount, 1);
    await pool.query("UPDATE monitors SET name='Existing monitor' WHERE id=$1", [monitors[0].id]);
    assert.deepEqual(await loadDemoData(pool), { created: false });
    assert.equal((await pool.query('SELECT name FROM monitors')).rows[0].name, 'Existing monitor');
  } finally {
    await closePool();
    process.env.DATABASE_URL = original;
    await isolated.cleanup();
    await admin.end();
  }
});
