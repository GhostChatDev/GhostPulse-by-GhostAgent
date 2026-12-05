// At 320px (iPhone SE) the dashboard must not scroll sideways. On 5 Dec 2026 the nav measured 329px there:
// the 360px rule made the tab padding wider (7px) than the 640px rule (6px), and the grid column could not shrink.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../public/dashboard.html', import.meta.url), 'utf8');

test('the single phone column may shrink below its content (no sideways scroll)', () => {
  assert.match(html, /@media \(max-width:900px\)\{\.shell\{grid-template-columns:minmax\(0,1fr\)\}/);
});

test('the 360px rule never makes the nav tabs wider than the 640px rule', () => {
  const wide = html.match(/@media \(max-width:640px\)\{[^\n]*?\.nav-tabs \.tab\{padding:\d+px (\d+)px/);
  assert.ok(wide, 'the 640px rule sets the tab padding');
  const narrow = html.match(/@media \(max-width:360px\)\{[^\n]*?\.nav-tabs \.tab\{padding-left:(\d+)px;padding-right:(\d+)px/);
  assert.ok(narrow, 'the 360px rule sets the tab side padding');
  assert.ok(Number(narrow[1]) <= Number(wide[1]) && Number(narrow[2]) <= Number(wide[1]),
    `tab side padding at 360px (${narrow[1]}/${narrow[2]}) must not exceed 640px (${wide[1]})`);
});
