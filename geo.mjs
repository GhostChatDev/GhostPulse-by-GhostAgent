// Measures the status page: ring text vs ring box, the three summary cards, and sideways scroll.
import { chromium } from '/opt/ghost-check/node_modules/playwright-core/index.mjs';

const b = await chromium.launch();
for (const w of [320, 375, 1280]) {
  const p = await b.newPage({ viewport: { width: w, height: 900 } });
  await p.goto('file://' + process.cwd() + '/shots/out/status.html');
  const m = await p.evaluate(() => {
    const ring = document.querySelector('.ring');
    const val = document.querySelector('.ring .pct, .ring strong, .ring .val') || ring?.querySelector('*');
    const card = (n) => [...document.querySelectorAll('.stats > .stat')].map((c) => {
      const r = c.getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), text: c.textContent.trim().slice(0, 24) };
    });
    const cards = card();
    const rb = ring?.getBoundingClientRect();
    const vb = val?.getBoundingClientRect();
    const txt = val?.textContent.trim();
    return {
      ringBox: rb && { w: Math.round(rb.width), h: Math.round(rb.height) },
      valueBox: vb && { x: Math.round(vb.x), y: Math.round(vb.y), w: Math.round(vb.width) },
      value: txt,
      textWidth: val ? Math.round((() => { const c = document.createElement('canvas').getContext('2d'); const s = getComputedStyle(val); c.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`; return c.measureText(txt).width; })()) : null,
      cards,
      scrollW: document.documentElement.scrollWidth,
      docW: document.documentElement.clientWidth,
      operational: [...document.querySelectorAll('h1,h2,p,.ring-caption')].filter((n) => /All systems operational/i.test(n.textContent)).length,
    };
  });
  console.log(w, JSON.stringify(m));
  await p.close();
}
await b.close();
