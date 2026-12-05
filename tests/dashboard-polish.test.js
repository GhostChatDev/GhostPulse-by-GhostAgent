// Dashboard polish: the "Down now" card is only red when something is down, the empty client reads
// "No client yet", the last check reads "2 min ago" (full date on hover), and the 7 d / 30 d columns
// never claim a window shorter than the column's own length.
// Needs no database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { windowComplete } from '../lib/monitor.js';

const root = new URL('../', import.meta.url);
const app = readFileSync(new URL('public/app.js', root), 'utf8');
const page = readFileSync(new URL('public/dashboard.html', root), 'utf8');

// The plain helpers sit together, just above boot(); run them on their own.
const helpers = app.slice(app.indexOf('const when ='), app.indexOf('async function boot'));
const context = vm.createContext({});
vm.runInContext(`${helpers}\n;globalThis.h = { when, whenTitle, windowPct, shortDate };`, context);
const h = context.h;

test('the last check reads "2 min ago", with the full date kept for the hover title', () => {
  const twoMin = new Date(Date.now() - 120_000).toISOString();
  assert.equal(h.when(twoMin), '2 min ago');
  assert.equal(h.when(new Date(Date.now() - 3 * 3_600_000).toISOString()), '3 h ago');
  assert.equal(h.when(new Date(Date.now() - 4 * 86_400_000).toISOString()), '4 d ago');
  assert.equal(h.when(new Date(Date.now() - 5_000).toISOString()), 'Just now');
  assert.equal(h.when(null), 'Not yet');
  assert.match(h.whenTitle(twoMin), /\d{4}/, 'the hover title keeps the full date');
  assert.match(app, /const fullDate = typeof whenTitle === 'function' \? whenTitle/);
  assert.match(app, /title="\$\{esc\(fullDate\(m\.last_checked_at\)\)\}"/);
});

test('the 7 d and 30 d cells are filled from the honest window helper', () => {
  assert.match(app, /data-label="7 d">\$\{window7\(/);
  assert.match(app, /data-label="30 d">\$\{window30\(/);
  assert.match(app, /window7 = \(m\) => \(honest \? windowPct\(m\.up7, windowComplete\(m\.first_check_at, 7\)/);
  assert.match(app, /window30 = \(m\) => \(honest \? windowPct\(m\.up30, windowComplete\(m\.first_check_at, 30\)/);
  assert.equal(h.windowPct(99.5, true, null), '99.50%');
  assert.match(h.windowPct(100, false, new Date(Date.UTC(2026, 11, 5, 16, 23)).toISOString()), /^since 5 Dec$/);
  assert.equal(h.windowPct(100, false, null), '–');
  assert.equal(h.windowPct(null, false, null), '–');
});

test('windowComplete needs the whole window of real checks', () => {
  const now = new Date('2026-12-05T12:00:00Z');
  assert.equal(windowComplete(new Date('2026-12-05T08:00:00Z'), 7, now), false);
  assert.equal(windowComplete(new Date('2026-11-27T12:00:00Z'), 7, now), true);
  assert.equal(windowComplete(new Date('2026-11-27T12:00:00Z'), 30, now), false);
  assert.equal(windowComplete(null, 7, now), false);
});

test('an empty client reads "No client yet"', () => {
  assert.match(app, /'No client yet'/);
  assert.doesNotMatch(app, /\?\s*'No client'\s*:/);
});

test('the "Down now" card is not pink when nothing is down; red only when something is', () => {
  assert.match(page, /id="statDown"/);
  assert.doesNotMatch(page, /\.stats \.stat:nth-child\(2\)\{[^}]*--danger-soft/);
  assert.match(page, /\.stat\.down\{[^}]*--danger-soft/);
  assert.match(app, /classList\.toggle\('down'/);
});
