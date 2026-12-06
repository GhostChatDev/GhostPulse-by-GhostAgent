// Dashboard look: the real pixel boxes of the stats row and one monitor row, then a crop of each.
import { chromium } from '/opt/ghost-check/node_modules/playwright-core/index.mjs';

const w = Number(process.argv[2] || 320);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: w, height: 3000 } });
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
await p.screenshot({ path: `${out}-full.png`, fullPage: true });
const s0 = boxes.stats[0], s3 = boxes.stats.at(-1), r = boxes.row;
(await import('node:fs')).writeFileSync(`${out}-crop.txt`, [s0 && `${s0.y - 8} ${s3.y + s3.h + 8 - (s0.y - 8)} statsrow`, r && `${r.y - 4} ${r.h + 8} monrow`].filter(Boolean).join('\n'));
await b.close();
