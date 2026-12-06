// Takes the dashboard picture at 320px and desktop from the real markup and CSS, with two
// sample rows filled in exactly the way public/app.js writes them, so items 4 and 5 are looked
// at, not guessed. Run: node dash-look.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.NODE_PATH.split(':').find((p) => p.includes('ghost-check')) + '/playwright');

let h = readFileSync('public/dashboard.html', 'utf8');
h = h.replace(/<script[\s\S]*?<\/script>/g, ''); // no app.js: the rows are filled here, by hand

const row = (name, url, client, state, up, ms, ago, full) =>
  `<tr><td><strong>${name}</strong><div class="url">${url}</div><div class="muted">Client: ${client}</div></td>` +
  `<td><span class="pill ${state}">${state}</span></td><td class="num" data-label="24h">${up}</td>` +
  `<td class="num" data-label="Avg ms">${ms}</td>` +
  `<td data-label="Last check"><span title="${full}">${ago}</span></td></tr>`;
const rows =
  row('Website', 'https://example.com/health', 'No client yet', 'up', '100.00%', 128, '2 min ago', '6 Dec 2026, 4:23:47 PM') +
  row('Patient portal', 'https://example.com/portal', 'Acme Clinics', 'up', 'since 6 Dec', 240, '2 min ago', '6 Dec 2026, 4:23:47 PM');

h = h.replace('<tbody id="monRows"></tbody>', `<tbody id="monRows">${rows}</tbody>`);
mkdirSync('shots/out', { recursive: true });
writeFileSync('shots/out/dash.html', h);

const b = await chromium.launch();
for (const [w, hgt] of [[320, 1100], [1280, 900]]) {
  const p = await b.newPage({ viewport: { width: w, height: hgt } });
  await p.goto('file://' + process.cwd() + '/shots/out/dash.html');
  await p.evaluate(() => {
    for (const id of ['setup', 'login']) document.getElementById(id)?.remove();
    for (const id of ['monTable', 'monEmpty', 'monForm']) {
      const e = document.getElementById(id);
      if (e) e.hidden = false;
    }
    // The same two lines public/app.js runs, so the card colour is the real one.
    const v = document.getElementById('statDown');
    if (v) {
      v.textContent = '0';
      v.parentElement?.classList.toggle('down', 0 > 0);
    }
    document.querySelector('.shell')?.removeAttribute('hidden');
  });
  const info = await p.evaluate(() => {
    const card = document.getElementById('statDown')?.parentElement;
    return {
      cardBg: card ? getComputedStyle(card).backgroundColor : null,
      down: document.getElementById('statDown')?.textContent,
      clients: [...document.querySelectorAll('td .muted')].map((e) => e.textContent).slice(0, 2),
      lastChecks: [...document.querySelectorAll('td[data-label="Last check"] span')].map((e) => `${e.textContent} (title: ${e.title})`),
      scrollW: document.documentElement.scrollWidth,
    };
  });
  await p.screenshot({ path: `shots/out/dash-${w}.png`, fullPage: true });
  console.log(w, JSON.stringify(info));
}
await b.close();
