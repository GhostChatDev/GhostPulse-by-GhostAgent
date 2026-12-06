// Dashboard honesty, two cases:
// 1. A 7 d / 30 d cell hides real downtime: a three-day-old monitor that was down for hours
//    must show its real figure (92.00%) instead of only "since 2 Dec", matching the public
//    status page, which shows any figure under 100%.
// 2. The "since 5 Dec" date is fixed in UTC, so the same check reads the same on a computer
//    set to any timezone (16:23 UTC is already 6 Dec in Manila). The test runs the dashboard's
//    own helpers in child processes with TZ set, so it fails on any machine, not only on one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const appPath = new URL('public/app.js', root);
const app = readFileSync(appPath, 'utf8');

// The plain helpers sit together, just above boot(); run them on their own.
const helperSource = () => app.slice(app.indexOf('const when ='), app.indexOf('async function boot'));

const context = vm.createContext({});
vm.runInContext(`${helperSource()}\n;globalThis.h = { windowPct, shortDate };`, context);
const h = context.h;

test('a partial window with real downtime shows the figure, not only a start date', () => {
  const started = new Date('2026-12-02T09:00:00Z').toISOString();
  assert.equal(h.windowPct(92, false, started), '92.00%', 'real downtime inside the window was hidden');
  assert.equal(h.windowPct(99.5, false, started), '99.50%');
  // A perfect figure still waits for the whole window.
  assert.equal(h.windowPct(100, false, started), 'since 2 Dec');
});

test('the "since" date is the same in every timezone', () => {
  const started = '2026-12-05T16:23:00Z';
  const child = `
    const { readFileSync } = require('fs');
    const vm = require('vm');
    const app = readFileSync(${JSON.stringify(appPath.pathname)}, 'utf8');
    const src = app.slice(app.indexOf('const when ='), app.indexOf('async function boot'));
    const ctx = vm.createContext({});
    vm.runInContext(src + ';globalThis.out = windowPct(100, false, ${JSON.stringify(started)});', ctx);
    process.stdout.write(ctx.out);
  `;
  for (const tz of ['UTC', 'Asia/Manila', 'Pacific/Kiritimati', 'America/Los_Angeles']) {
    const run = spawnSync(process.execPath, ['-e', child], { env: { ...process.env, TZ: tz }, encoding: 'utf8' });
    assert.equal(run.status, 0, `${tz}: ${run.stderr}`);
    assert.equal(run.stdout, 'since 5 Dec', `wrong date in ${tz}`);
  }
});
