// Takes the two pictures this task asks for (320px and desktop) from the real status page
// and the real dashboard, and measures the ring text vs the ring so the fix is proven, not guessed.
// No database here: the real page code is rendered with sample monitors, and the dashboard's
// /api answers are stubbed with the same shape the live server sends.
import { createRequire } from 'module';
const require = createRequire('/opt/ghost-check/');
const { chromium } = require('playwright');
import { createServer } from 'http';
import { readFile } from 'fs/promises';
import { mkdir } from 'fs/promises';
import { renderStatusPage } from '../lib/status-page.js';

const day = 86_400_000;
const iso = (msAgo) => new Date(Date.now() - msAgo).toISOString();

const brand = { name: 'Example agency', slug: 'agency', accent: '#0E8F88', logo: null };
// One monitor with a full 30 days of checks, one started a few hours ago: both cases at once.
const monitors = [
  { name: 'Website', state: 'up', checks30: 8640, up30: 100, avg30: 120, first_check_at: iso(40 * day), last_checked_at: iso(2 * 60_000) },
  { name: 'API', state: 'up', checks30: 30, up30: 100, avg30: 90, first_check_at: iso(5 * 3_600_000), last_checked_at: iso(3 * 60_000) },
];
const statusHtml = renderStatusPage(brand, monitors, { days: [], incidents30: 0 });

const apiMonitors = monitors.map((m, i) => ({
  id: i + 1, name: m.name, url: `https://example.com/${m.name.toLowerCase()}`, state: m.state, paused: false,
  up24: 100, up7: null, up30: m.up30, avg24: m.avg30, client_id: null, client_name: null,
  last_checked_at: m.last_checked_at, last_error: null, first_check_at: m.first_check_at,
}));

const dashboardHtml = await readFile(new URL('../public/dashboard.html', import.meta.url), 'utf8');
const appJs = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');

const server = createServer(async (req, res) => {
  const url = req.url.split('?')[0];
  const json = (body) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  if (url === '/status/agency') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(statusHtml); }
  if (url === '/dashboard') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(dashboardHtml); }
  if (url === '/app.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(appJs); }
  if (url === '/api/session') return json({ authed: true, setup: null, password: 'set', brand });
  if (url === '/api/monitors') return json({ monitors: apiMonitors });
  if (url === '/api/clients') return json({ clients: [] });
  res.writeHead(404, { 'content-type': 'application/json' }); res.end('{}');
});
await new Promise((r) => server.listen(3111, '127.0.0.1', r));
await mkdir(new URL('./out/', import.meta.url), { recursive: true });

const out = {};
const browser = await chromium.launch();
for (const [name, vp] of [['p320', { width: 320, height: 720 }], ['desk', { width: 1280, height: 800 }]]) {
  const page = await browser.newPage({ viewport: vp });
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e.message)));
  for (const route of ['/status/agency', '/dashboard']) {
    await page.goto('http://127.0.0.1:3111' + route, { waitUntil: 'load' });
    await page.waitForTimeout(600);
    const key = name + route.replace(/\W/g, '-');
    await page.screenshot({ path: `shots/out/${key}.png`, fullPage: true });
    // Close-ups, so the ring text and the cards can be looked at, not only measured.
    for (const [part, sel] of [['ring', '.ring-wrap'], ['cards', '.stats']]) {
      const el = page.locator(sel).first();
      if (await el.count()) await el.screenshot({ path: `shots/out/${key}-${part}.png` }).catch(() => {});
    }
    out[key] = await page.evaluate(() => {
      const doc = document.documentElement;
      const ring = document.querySelector('.ring');
      const num = document.querySelector('.ring-number');
      const caps = document.querySelector('.ring-caption');
      const r = ring && ring.getBoundingClientRect();
      const n = num && num.getBoundingClientRect();
      const c = caps && caps.getBoundingClientRect();
      const inside = (box) => !!(r && box && box.left >= r.left - 0.5 && box.right <= r.right + 0.5);
      const cards = [...document.querySelectorAll('.stats .stat')].map((el) => {
        const b = el.getBoundingClientRect();
        return { w: Math.round(b.width), h: Math.round(b.height), top: Math.round(b.top) };
      });
      const downCard = document.getElementById('statDown');
      const downBg = downCard ? getComputedStyle(downCard.closest('.stat')).backgroundColor : null;
      const downColor = downCard ? getComputedStyle(downCard).color : null;
      const numStyle = num ? getComputedStyle(num) : null;
      return {
        hScroll: doc.scrollWidth - doc.clientWidth,
        headlineCount: (document.body.innerText.match(/All systems operational/g) || []).length,
        ring: r && { w: Math.round(r.width), h: Math.round(r.height) },
        ringNumber: n && { w: Math.round(n.width), h: Math.round(n.height), text: num.textContent, font: numStyle.fontSize },
        ringNumberInsideRing: inside(n),
        ringCaptionInsideRing: inside(c),
        ringNumberClipped: num ? num.scrollWidth > num.clientWidth + 1 : null,
        cards,
        cardsInOneRow: cards.length ? cards.every((x) => x.top === cards[0].top) : null,
        cardWidthsEqual: cards.length ? Math.max(...cards.map((x) => x.w)) - Math.min(...cards.map((x) => x.w)) <= 1 : null,
        downCardBg: downBg,
        downCardColor: downColor,
        downCardHasDownClass: downCard ? downCard.closest('.stat').classList.contains('down') : null,
      };
    });
    out[key].errors = errs;
    out[key].text = (await page.evaluate(() => document.body.innerText)).replace(/\n+/g, ' | ').slice(0, 600);
  }
  await page.close();
}
await browser.close();
server.close();
console.log(JSON.stringify(out, null, 1));
