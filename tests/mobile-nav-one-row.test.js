// The dashboard nav must stay on ONE row under 640px (iPhone SE, 320px): no second grid row, no wrapping,
// and the overflow menu floats instead of pushing content into a new row.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../public/dashboard.html', import.meta.url), 'utf8');

function mediaBlock(query) {
  const start = html.indexOf(`@media (max-width:${query})`);
  assert.ok(start >= 0, `missing @media (max-width:${query})`);
  let depth = 0;
  for (let i = html.indexOf('{', start); i < html.length; i += 1) {
    if (html[i] === '{') depth += 1;
    if (html[i] === '}') { depth -= 1; if (depth === 0) return html.slice(start, i + 1); }
  }
  throw new Error('unclosed media block');
}

test('under 640px the nav is one row: no second row, no wrap', () => {
  const css = mediaBlock('640px');
  assert.doesNotMatch(css, /grid-row\s*:\s*2/, 'nothing may be placed on a second row');
  assert.doesNotMatch(css, /grid-column\s*:\s*1\s*\/\s*-1/, 'the brand may not take a full-width row of its own');
  assert.match(css, /nav\{[^}]*flex-wrap:nowrap/, 'the nav must not wrap');
  assert.match(css, /\.nav-overflow-menu\{[^}]*position:absolute/, 'the overflow menu must float, not add a row');
});

test('when the status link is hidden on small screens, the overflow menu offers it with the real address', () => {
  assert.match(mediaBlock('900px'), /#statusLink\{display:none/);
  assert.match(html, /<details class="nav-overflow">[\s\S]*?id="statusLinkMobile"[\s\S]*?Public status page[\s\S]*?<\/details>/);
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /\$\('statusLinkMobile'\)\.href = `\/status\/\$\{b\.slug\}`/);
});

test('Log out lives in the overflow menu on small screens and the three tabs stay visible', () => {
  assert.match(html, /<details class="nav-overflow">[\s\S]*?id="logoutMobile"[\s\S]*?<\/details>/);
  assert.match(mediaBlock('900px'), /\.desktop-logout\{display:none\}/);
  for (const label of ['Monitors', 'Clients', 'Alert log']) assert.ok(html.includes(`>${label}<`), `${label} tab missing`);
});
