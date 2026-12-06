// Takes the two pictures this task asks for (320px and desktop) from the real status page
// and the real dashboard, and measures the ring text vs the ring so the fix is proven, not guessed.
import { createRequire } from 'module';
const require = createRequire('/opt/ghost-check/');
const { chromium } = require('playwright');
import { readFile } from 'fs/promises';
import { spawn } from 'child_process';

const srv = spawn('node', ['server.js'], { env: { ...process.env, PORT: '3111' }, stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1200));

const out = {};
const browser = await chromium.launch();
for (const [name, vp] of [['p320', { width: 320, height: 720 }], ['desk', { width: 1280, height: 800 }]]) {
  const page = await browser.newPage({ viewport: vp });
  const errs = [];
  page.on('pageerror', e => errs.push(String(e.message)));
  for (const route of ['/status/agency', '/dashboard']) {
    await page.goto('http://127.0.0.1:3111' + route, { waitUntil: 'load' });
    await page.waitForTimeout(400);
    const key = name + route.replace(/\W/g, '-');
    await page.screenshot({ path: `shots/out/${key}.png`, fullPage: true });
    out[key] = await page.evaluate(() => {
      const doc = document.documentElement;
      const ring = document.querySelector('.ring, svg.ring, .donut');
      const lbl = document.querySelector('.ring-label, .ring b, .pct');
      const r = ring && ring.getBoundingClientRect();
      const l = lbl && lbl.getBoundingClientRect();
      return {
        hScroll: doc.scrollWidth - doc.clientWidth,
        headlineCount: (document.body.innerText.match(/All systems operational/g) || []).length,
        ring: r && { w: Math.round(r.width), h: Math.round(r.height) },
        ringText: l && { w: Math.round(l.width), h: Math.round(l.height) },
        textOverflowsRing: !!(r && l && (l.right > r.right + 1 || l.left < r.left - 1)),
      };
    });
    out[key].errors = errs;
    out[key].text = (await page.evaluate(() => document.body.innerText)).slice(0, 700);
  }
  await page.close();
}
await browser.close();
srv.kill();
console.log(JSON.stringify(out, null, 1));
