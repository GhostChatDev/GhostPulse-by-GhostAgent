// Dashboard look: the real pixel boxes of the stats row and one monitor row, then a crop of each.
import { chromium } from '/opt/ghost-check/node_modules/playwright-core/index.mjs';

const w = Number(process.argv[2] || 320);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: w, height: 900 } });
await p.goto('file://' + process.cwd() + '/shots/out/dash.html');
await p.evaluate(() => {
  for (const id of ['setup', 'login']) document.getElementById(id)?.remove();
  document.querySelector('.shell')?.removeAttribute('hidden');
  document.querySelectorAll('[hidden]').forEach((n) => { if (!n.closest('#setup,#login')) n.removeAttribute('hidden'); });
});
await p.waitForTimeout(300);
const boxes = await p.evaluate(() => {
  const box = (n) => { const r = n.getBoundingClientRect(); return { x: Math.round(r.x + scrollX), y: Math.round(r.y + scrollY), w: Math.round(r.width), h: Math.round(r.height) }; };
  const stats = [...document.querySelectorAll('.stat')].map(box);
  const row = document.querySelector('#monRows tr');
  return { stats, row: row ? box(row) : null, rowText: row ? row.innerText.replace(/\n+/g, ' | ') : '' };
});
console.log(JSON.stringify(boxes));
const out = `shots/out/dash-${w}`;
if (boxes.stats[0]) await p.screenshot({ path: `${out}-statsrow.png`, clip: { x: 0, y: boxes.stats[0].y - 8, width: w, height: Math.min(900, boxes.stats.at(-1).y + boxes.stats.at(-1).h + 8 - boxes.stats[0].y + 8) } });
if (boxes.row) await p.screenshot({ path: `${out}-monrow.png`, clip: { x: 0, y: boxes.row.y - 4, width: w, height: Math.min(700, boxes.row.h + 8) } });
await b.close();
