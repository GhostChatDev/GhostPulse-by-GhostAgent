// Status page polish: the ring text fits the ring at every width, the headline is shown once,
// the three summary cards are equal, and a 30-day figure is never claimed from a few hours of data.
// Needs no database: it renders the page from plain objects.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderStatusPage } from '../lib/status-page.js';

const brand = { name: 'Example agency', slug: 'example', accent: '#0F7A57', logo: null };
const day = 86_400_000;
const iso = (msAgo) => new Date(Date.now() - msAgo).toISOString();

// 40 days of checks, all up: a real 30-day window.
const complete = { name: 'Website', state: 'up', checks30: 9000, up30: 100, avg30: 120, first_check_at: iso(40 * day) };
// A few hours of checks: not a 30-day window, so no 30-day claim.
const fresh = { name: 'Website', state: 'up', checks30: 20, up30: 100, avg30: 120, first_check_at: iso(3 * 3_600_000) };
const empty = { name: 'Website', state: 'unknown', checks30: 0, up30: null, avg30: null, first_check_at: null };

const render = (monitors, history = { days: [], incidents30: 0 }) => renderStatusPage(brand, monitors, history);

test('the ring number is sized with the viewport so 100.00% stays inside the ring', () => {
  const html = render([complete]);
  const rule = html.match(/\.ring-number\{[^}]*\}/);
  assert.ok(rule, 'no .ring-number rule');
  assert.match(rule[0], /font-size:clamp\(13px,[\d.]+vw,22px\)/, rule[0]);
});

test('"All systems operational" is written once, not under the ring as well', () => {
  const html = render([complete]);
  assert.equal((html.match(/All systems operational/g) || []).length, 1);
  assert.doesNotMatch(html, /class="ring-label"/);
});

test('Checks, Incidents and Average response are three equal cards', () => {
  const html = render([complete]);
  assert.match(html, /\.stats\{[^}]*grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
  assert.doesNotMatch(html, /stat-wide/);
  for (const label of ['Checks', 'Incidents', 'Average response']) assert.match(html, new RegExp(label));
});

test('a few hours of checks never claim a 30-day 100%', () => {
  const html = render([fresh]);
  assert.doesNotMatch(html, /100\.00%/);
  assert.match(html, /<span class="ring-number">—<\/span>/);
  assert.match(html, /<span class="ring-caption">since \d{1,2} \w{3}<\/span>/);
  assert.match(html, /<span class="service-up">since \d{1,2} \w{3}<\/span>/);
});

test('a real 30-day window keeps the percentage and says 30 days', () => {
  const html = render([complete]);
  assert.match(html, /<span class="ring-number">100\.00%<\/span>/);
  assert.match(html, /<span class="ring-caption">30 days<\/span>/);
  assert.match(html, /<span class="service-up">100\.00%<\/span>/);
});

test('no checks at all says not enough data yet', () => {
  const html = render([empty]);
  assert.match(html, /<span class="ring-caption">Not enough data yet<\/span>/);
  assert.doesNotMatch(html, /\d{1,3}\.\d{2}%/);
});

// The ring's caption repeated the headline word for word under the ring, so a visitor read it twice.
// The caption now says the window the number covers, and the headline keeps the status words once.
test('the ring caption names the window, so the headline words appear only once', () => {
  const html = render([complete]);
  assert.match(html, /<span class="ring-caption">30 days<\/span>/);
  assert.equal((html.match(/30d uptime/g) || []).length, 0, '30d uptime is still captioned');
  const words = (html.match(/all systems operational/gi) || []).length;
  assert.equal(words, 1, `the headline "All systems operational" is written ${words} times`);
});

test('a partial window captions the ring with the real start date, not a repeated status', () => {
  const html = render([fresh]);
  assert.match(html, /<span class="ring-caption">since \d{1,2} \w{3}<\/span>/);
  assert.equal((html.match(/all systems operational/gi) || []).length, 1);
});

// Three summary cards used to be "one wide card, then two": they are now one row of equal thirds.
test('the summary is a three-column grid with no wide card', () => {
  const html = render([complete]);
  const rule = html.match(/\.stats\{[^}]*\}/);
  assert.ok(rule, 'no .stats rule');
  assert.doesNotMatch(html, /stat-wide|-wide\{/, 'a card still spans extra columns');
  assert.match(html, /\.stat\{[^}]*min-width:0/, 'a card can shrink inside its column');
});
