import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderStatusPage } from '../lib/status-page.js';

test('fresh monitor status page shows a dash instead of 100 percent', () => {
  const html = renderStatusPage(
    { name: 'Example', slug: 'example', accent: '#0F7A57', logo: null },
    [{ name: 'Fresh monitor', state: 'unknown', checks30: 0, up30: null, avg30: null }],
  );

  assert.match(html, /<span class="ring-number">—<\/span>/);
  assert.doesNotMatch(html, /100\.00%/);
  assert.match(html, /class="day empty"/);
});
