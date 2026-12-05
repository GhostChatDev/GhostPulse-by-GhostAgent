import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderStatusPage } from '../lib/status-page.js';

const dashboard = readFileSync(new URL('../public/dashboard.html', import.meta.url), 'utf8');

function statusHtml() {
  return renderStatusPage({ name: 'Example', slug: 'example', accent: null, logo: null }, [], null);
}

for (const [name, html] of [['dashboard', dashboard], ['status page', null]]) {
  test(`${name}: light and dark theme, device setting and a remembered toggle`, () => {
    const page = html ?? statusHtml();
    assert.match(page, /:root\[data-theme=dark\]\{/);
    assert.match(page, /@media \(prefers-color-scheme:dark\)\{:root:not\(\[data-theme=light\]\)/);
    assert.match(page, /data-theme-toggle/);
    assert.match(page, /localStorage\.setItem\(KEY/);
    assert.match(page, /--khaki:/);
    // With no saved choice, the page must follow the device when it switches light/dark while open.
    assert.match(page, /media\.addEventListener\('change', paint\)/);
    assert.match(page, /var KEY = 'gp-theme'/);
  });
}

test('status page default accent is aqua teal', () => {
  assert.match(statusHtml(), /--accent:#0E8F88/);
});
