// Dashboard look: element screenshots (no coordinates) of the stats row and the first monitor row, plus the numbers.
import { chromium } from '/opt/ghost-check/node_modules/playwright-core/index.mjs';
import { writeFileSync } from 'node:fs';

const w = Number(process.argv[2] || 320);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: w, height: 1000 } });
await p.goto('file://' + process.cwd() + '/shots/out/dash.html');
await p.evaluate(() => {
  for (const id of ['setup', 'login']) document.getElementById(id)?.remove();
  document.querySelector('.shell')?.removeAttribute('hidden');
  document.querySelectorAll('[hidden]').forEach((n) => { if (!n.closest('#setup,#login')) n.removeAttribute('hidden'); });
});
await p.waitForTimeout(300);
const out = `shots/out/dash-${w}`;
const m = await p.evaluate(() => {
  const cards = [...document.querySelectorAll('.stat')].map((c) => {
    const r = c.getBoundingClientRect();
    return {
      x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height),
      t: c.innerText.replace(/\s+/g, ' ').trim().slice(0, 34),
      bg: getComputedStyle(c).backgroundColor,
    };
  });
  const row = document.querySelector('#monRows tr');
  return {
    cards,
    row: row ? row.innerText.replace(/\s+/g, ' ').trim() : '',
    hoverTitles: row ? [...row.querySelectorAll('[title]')].map((n) => n.getAttribute('title')) : [],
    scrollW: document.documentElement.scrollWidth,
    docW: document.documentElement.clientWidth,
  };
});
console.log(w, JSON.stringify(m));
writeFileSync(`${out}-measure.json`, JSON.stringify(m, null, 1));
await p.locator('.stat').first().locator('xpath=..').screenshot({ path: `${out}-stats.png` });
console.log(w, 'stats row tabs:', JSON.stringify(m.cards.map((c) => c.t).join(' | ')));
const tr = p.locator('#monRows tr').first();
if (await tr.count()) await tr.screenshot({ path: `${out}-monrow.png` });
await b.close();
