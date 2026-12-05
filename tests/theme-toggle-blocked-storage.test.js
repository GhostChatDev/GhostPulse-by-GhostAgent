import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { renderStatusPage } from '../lib/status-page.js';

// Runs a page's theme script with storage that throws on every call, presses the toggle,
// and checks that the theme still switches for this visit.
function themeScript(html) {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  const found = scripts.find((s) => s.includes('data-theme-toggle'));
  assert.ok(found, 'theme script present');
  return found;
}

function runWithBlockedStorage(code) {
  const attrs = {};
  let onClick = null;
  let onReady = null;
  const button = {
    textContent: '',
    setAttribute() {},
    addEventListener(type, fn) { if (type === 'click') onClick = fn; },
  };
  const blocked = () => { throw new Error('SecurityError: storage blocked'); };
  const context = {
    window: { matchMedia: () => ({ matches: false, addEventListener() {} }) },
    localStorage: { getItem: blocked, setItem: blocked },
    document: {
      documentElement: { setAttribute(k, v) { attrs[k] = v; } },
      querySelectorAll: () => [button],
      addEventListener(type, fn) { if (type === 'DOMContentLoaded') onReady = fn; },
    },
  };
  vm.runInNewContext(code, context);
  if (onReady) onReady();
  assert.equal(attrs['data-theme'], 'light');
  assert.ok(onClick, 'toggle has a click handler');
  onClick();
  assert.equal(attrs['data-theme'], 'dark', 'first press switches to dark even with storage blocked');
  onClick();
  assert.equal(attrs['data-theme'], 'light', 'second press switches back');
}

test('dashboard theme toggle works when storage is blocked', () => {
  runWithBlockedStorage(themeScript(readFileSync(new URL('../public/dashboard.html', import.meta.url), 'utf8')));
});

test('status page theme toggle works when storage is blocked', () => {
  const html = renderStatusPage({ name: 'Example', slug: 'example', accent: null, logo: null }, [], null);
  runWithBlockedStorage(themeScript(html));
});
