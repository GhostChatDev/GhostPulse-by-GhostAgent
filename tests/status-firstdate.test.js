// The public status page reads first_check_at straight from Postgres, so it is a Date object, not
// an ISO string. Two monitors with different start dates must caption the ring with the EARLIEST
// one: a plain .sort() compares Date objects as text ("Sat Dec 05..." beats "Sun Nov 01..."), so
// the caption could name the later monitor's start. This test fails on that bug.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderStatusPage } from '../lib/status-page.js';

const brand = { name: 'Example agency', slug: 'example', accent: '#0F7A57', logo: null };
const history = { days: [], incidents30: 0 };
const hours = 3_600_000;
const ago = (ms) => new Date(Date.now() - ms);

test('with Date values from the database, the caption names the earliest first check', () => {
  // Two days ago sorts BEFORE ten days ago as text ("Fri Dec 04" < "Thu Nov 26"), so a textual
  // sort picks the later monitor. Both are inside 30 days, so the caption names a start date.
  const later = { name: 'Portal', state: 'up', checks30: 10, up30: 100, avg30: 80, first_check_at: ago(2 * 24 * hours) };
  const earlier = { name: 'Website', state: 'up', checks30: 10, up30: 100, avg30: 90, first_check_at: ago(10 * 24 * hours) };
  const earliest = earlier.first_check_at;
  const expected = `${earliest.getUTCDate()} ${
    ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][earliest.getUTCMonth()]}`;

  // Order on the page must not matter: later first, then earlier.
  for (const monitors of [[later, earlier], [earlier, later]]) {
    const html = renderStatusPage(brand, monitors, history);
    assert.match(html, new RegExp(`<span class="ring-caption">since ${expected}</span>`),
      `caption should say "since ${expected}"`);
    assert.match(html, new RegExp(`<span class="service-up">since ${expected}</span>`));
  }
});

test('the same holds for ISO strings, and a monitor with no checks is ignored', () => {
  const iso = (ms) => new Date(Date.now() - ms).toISOString();
  const none = { name: 'New', state: 'unknown', checks30: 0, up30: null, avg30: null, first_check_at: null };
  // 20 and 10 days: neither monitor has a full 30-day window, so the ring names the start date.
  const a = { name: 'A', state: 'up', checks30: 5, up30: 100, avg30: 90, first_check_at: iso(20 * 24 * hours) };
  const b = { name: 'B', state: 'up', checks30: 5, up30: 100, avg30: 90, first_check_at: iso(10 * 24 * hours) };
  const html = renderStatusPage(brand, [none, b, a], history);
  const earliest = new Date(a.first_check_at);
  const label = `since ${earliest.getUTCDate()} ${
    ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][earliest.getUTCMonth()]}`;
  assert.match(html, new RegExp(`<span class="ring-caption">${label}</span>`));
});
