// Checks the app and README only describe what GhostPulse really does, and that
// .env.example lists every variable the code reads. Needs no database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');

const shownFiles = ['README.md', 'package.json', 'scripts/pages.js',
  ...readdirSync(new URL('public/', root)).map((f) => `public/${f}`)];

const banned = [
  /clinical/i, /hospital/i, /patient/i, /hipaa/i, /soc\s?2/i, /complian/i,
  /saved on this device/i, /sign in with anything/i, /browser-only/i, /browser mvp/i,
];

test('no medical, compliance or old demo wording in the app or README', () => {
  for (const file of shownFiles) {
    const text = read(file);
    for (const re of banned) {
      const m = text.match(re);
      assert.equal(m, null, `${file} still contains "${m && m[0]}"`);
    }
  }
});

test('sign-in uses the new positioning and example email', () => {
  const html = read('public/dashboard.html');
  assert.match(html, /Uptime monitoring for small teams/);
  assert.match(html, /you@company\.com/);
  assert.match(read('README.md'), /Uptime monitoring for small teams/);
});

function envVarsInCode() {
  const files = ['server.js'];
  for (const dir of ['lib', 'api']) {
    for (const f of readdirSync(new URL(`${dir}/`, root))) if (f.endsWith('.js')) files.push(`${dir}/${f}`);
  }
  const names = new Set();
  for (const f of files) for (const m of read(f).matchAll(/process\.env\.([A-Z0-9_]+)/g)) names.add(m[1]);
  return [...names].sort();
}

test('.env.example lists every variable the code reads, with a note and no real value', () => {
  assert.ok(existsSync(new URL('.env.example', root)), '.env.example is missing');
  const lines = read('.env.example').split('\n');
  const vars = envVarsInCode();
  assert.ok(vars.length >= 5, 'found too few variables in the code');
  for (const name of vars) {
    const i = lines.findIndex((l) => l.startsWith(`${name}=`));
    assert.notEqual(i, -1, `.env.example is missing ${name}`);
    assert.match(lines[i - 1] || '', /^#\s*\S/, `${name} needs a one-line note above it`);
    const value = lines[i].slice(name.length + 1).trim();
    assert.ok(value === '' || /^YOUR_[A-Z_]+$|example\.com|^off$|^3000$/.test(value),
      `${name} looks like a real value: ${value}`);
  }
});

test('README has a 3-step "Deploy on Vercel" section', () => {
  const readme = read('README.md');
  const start = readme.indexOf('## Deploy on Vercel');
  assert.notEqual(start, -1, 'no "## Deploy on Vercel" heading');
  const rest = readme.slice(start + 3);
  const section = rest.slice(0, rest.search(/\n## /) === -1 ? undefined : rest.search(/\n## /));
  const steps = section.match(/^\d\. /gm) || [];
  assert.equal(steps.length, 3, `expected 3 numbered steps, found ${steps.length}`);
});

test('vercel.json routes every path to the app and runs the cron', () => {
  const cfg = JSON.parse(read('vercel.json'));
  assert.ok(cfg.crons.some((c) => c.path === '/api/cron'), 'no cron for /api/cron');
  assert.ok(cfg.rewrites.some((r) => r.destination === '/api'), 'no rewrite to /api');
});
