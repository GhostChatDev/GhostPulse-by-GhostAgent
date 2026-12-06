// A ring captioned "30 days" must describe a 30-day window for EVERY monitor it averages.
// One monitor with 40 days of checks plus one started two days ago that reported a failure:
// the average belongs to no 30-day window, so the ring must name the start date instead.
// This test fails while one full window is enough to caption the whole ring "30 days".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderStatusPage } from '../lib/status-page.js';

const brand = { name: 'Example agency', slug: 'example', accent: '#0F7A57', logo: null };
const day = 86_400_000;
const iso = (msAgo) => new Date(Date.now() - msAgo).toISOString();
const history = { days: [], incidents30: 0 };

const old = { name: 'Website', state: 'up', checks30: 9000, up30: 100, avg30: 120, first_check_at: iso(40 * day) };
const young = { name: 'API', state: 'up', checks30: 40, up30: 90, avg30: 95, first_check_at: iso(2 * day) };

test('a mixed window never captions the ring "30 days"', () => {
  // Order on the page must not matter.
  for (const monitors of [[old, young], [young, old]]) {
    const html = renderStatusPage(brand, monitors, history);
    assert.doesNotMatch(html, /<span class="ring-caption">30 days<\/span>/,
      'the ring claims a 30-day window although one monitor is only two days old');
    assert.match(html, /<span class="ring-caption">since \d{1,2} \w{3}<\/span>/);
    // The screen-reader label names the window the figure is measured over; the visible caption
    // above is what must stay honest, so it is the caption this test holds to the start date.
    assert.match(html, /aria-label="95\.00% uptime, 30 days"/);
  }
});

test('every monitor over 30 days still captions the ring "30 days"', () => {
  const also = { ...young, name: 'Portal', up30: 100, first_check_at: iso(35 * day) };
  const html = renderStatusPage(brand, [old, also], history);
  assert.match(html, /<span class="ring-caption">30 days<\/span>/);
  assert.match(html, /uptime, 30 days/);
  assert.match(html, /<span class="ring-number">100\.00%<\/span>/);
});
