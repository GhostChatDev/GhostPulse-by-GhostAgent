// Takes the two pictures the task asks for (320px phone width and desktop) from the real
// status page HTML, and measures the ring text against the ring so "no clipping" is checked,
// not guessed. Run: node shots/status-shots.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
// The sandbox keeps Playwright outside the project (NODE_PATH); ESM needs the real path.
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.NODE_PATH.split(':').find((p) => p.includes('ghost-check')) + '/playwright');
import { renderStatusPage } from '../lib/status-page.js';

const day = 86_400_000;
const hours = 3_600_000;
const iso = (msAgo) => new Date(Date.now() - msAgo).toISOString();
const brand = { name: 'Example agency status', slug: 'example', accent: '#0F7A57', logo: null };

// One monitor checked for 40 days (a real 30-day window) and one checked for 3 hours
// (so the honesty wording is on the page too).
const monitors = [
  { name: 'Website', state: 'up', checks30: 9000, up30: 100, avg30: 120, first_check_at: iso(40 * day), last_checked_at: iso(2 * 60_000) },
  { name: 'Client portal', state: 'up', checks30: 20, up30: 100, avg30: 240, first_check_at: iso(3 * hours), last_checked_at: iso(2 * 60_000) },
];
const history = { days: [], incidents30: 0 };

mkdirSync('shots/out', { recursive: true });
writeFileSync('shots/out/status.html', renderStatusPage(brand, monitors, history));

const browser = await chromium.launch();
for (const [name, width, height] of [['status-320', 320, 900], ['status-desktop', 1280, 900]]) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  await page.goto('file://' + process.cwd() + '/shots/out/status.html');
  await page.waitForTimeout(400);
  const check = await page.evaluate(() => {
    const num = document.querySelector('.ring-number');
    const ring = document.querySelector('.ring');
    const style = num ? getComputedStyle(num) : null;
    const n = num ? num.getBoundingClientRect() : null;
    const r = ring ? ring.getBoundingClientRect() : null;
    // The ring stroke is 11px inside a 132px circle: the usable text area is ~110px wide.
    const inner = r ? r.width - 22 : 0;
    const statCards = [...document.querySelectorAll('.stat')].map((c) => Math.round(c.getBoundingClientRect().width));
    const statTops = [...document.querySelectorAll('.stat')].map((c) => Math.round(c.getBoundingClientRect().top));
    return {
      text: num?.textContent?.trim(),
      fontSize: style?.fontSize,
      textWidth: n ? Math.round(n.width) : null,
      textHeight: n ? Math.round(n.height) : null,
      ringInner: Math.round(inner),
      scaled: style?.transform || 'none',
      scrollWidth: document.documentElement.scrollWidth,
      viewport: window.innerWidth,
      operational: (document.body.textContent.match(/All systems operational/g) || []).length,
      statCardWidths: statCards,
      statTops,
    };
  });
  await page.screenshot({ path: `shots/out/${name}.png`, fullPage: true });
  console.log(name, JSON.stringify(check));
  await page.close();
}
await browser.close();
