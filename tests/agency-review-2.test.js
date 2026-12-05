import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { validateClient } from '../lib/clients.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const source = read('../public/app.js');
const renderSource = source.slice(source.indexOf('function render() {'), source.indexOf("$('monRows').addEventListener"));
const loadSource = source.slice(source.indexOf('async function loadMonitors() {'), source.indexOf('function render() {'));
function harness(extra = {}) {
  const nodes = new Map();
  const $ = (id) => {
    if (!nodes.has(id)) nodes.set(id, {
      hidden: true, value: '',
      get options() { return [...(this.innerHTML || '').matchAll(/<option value="([^"]*)"/g)].map((m) => ({ value: m[1] })); },
    });
    return nodes.get(id);
  };
  $('clientFilter').value = 'all';
  const context = vm.createContext({ $, monitors: [], clients: [], pct: String, esc: String, when: String, ...extra });
  vm.runInContext(renderSource + '\n' + loadSource, context);
  return { $, context };
}
const monitor = { id: 1, name: 'Existing monitor', client_id: null, state: 'unknown' };

test('No client empty title matches the existing browser scenario', () => {
  const checks = JSON.parse(read('../ghost-checks.json'));
  const steps = checks.flatMap((check) => check.steps);
  const filterStep = steps.findIndex((step) => step.fill === 'Filter by client' && step.with === 'No client');
  const expected = steps[filterStep + 1].see;
  const { $, context } = harness({ monitors: [{ ...monitor, client_id: 7 }] });
  $('clientFilter').value = '';
  vm.runInContext('render()', context);
  assert.equal($('monEmpty').hidden, false);
  assert.equal($('monEmptyTitle').textContent, expected);
});

test('client failure does not hide existing monitors or call it a monitor failure', async () => {
  const { $, context } = harness({
    api: async () => ({ monitors: [monitor] }),
    refreshClients: async () => { throw new Error('Clients unavailable'); },
  });
  await vm.runInContext('loadMonitors()', context);
  await new Promise(setImmediate);
  assert.equal($('monTable').hidden, false);
  assert.match($('monRows').innerHTML, /Existing monitor/);
  assert.equal($('monErr').hidden, false);
  assert.match($('monErr').textContent, /client/i);
  assert.doesNotMatch($('monErr').textContent, /Couldn't load monitors/);
});

test('slow client loading does not delay monitor rendering', async () => {
  let finishClients;
  const { $, context } = harness({
    api: async () => ({ monitors: [monitor] }),
    refreshClients: () => new Promise((resolve) => { finishClients = resolve; }),
  });
  const loading = vm.runInContext('loadMonitors()', context);
  try {
    await new Promise(setImmediate);
    assert.match($('monRows').innerHTML, /Existing monitor/);
  } finally {
    finishClients();
    await loading;
    await new Promise(setImmediate);
  }
});

test('monitor failures still display their own error', async () => {
  const { $, context } = harness({
    api: async () => { throw new Error('Monitor service unavailable'); },
    refreshClients: async () => {},
  });
  await vm.runInContext('loadMonitors()', context);
  assert.equal($('monTable').hidden, true);
  assert.match($('monErr').textContent, /Couldn't load monitors: Monitor service unavailable/);
});

function emailOfLength(length) {
  const domain = `${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(61)}`;
  return `${'a'.repeat(length - domain.length - 1)}@${domain}`;
}
test('contact email accepts the form limit on create and edit and rejects above it', () => {
  const html = read('../public/dashboard.html');
  const limit = Number(html.match(/id="cEmail"[^>]*maxlength="(\d+)"/)[1]);
  assert.equal(limit, 254);
  for (const length of [201, limit]) {
    const email = emailOfLength(length);
    assert.equal(email.length, length);
    assert.deepEqual(validateClient({ name: 'Example client', contact_email: email }).errors, []);
    assert.deepEqual(validateClient({ contact_email: email }, true).errors, []);
  }
  assert.match(validateClient({ contact_email: emailOfLength(limit + 1) }, true).errors.join(), /Contact email/);
  assert.match(validateClient({ contact_email: 'not-an-email' }, true).errors.join(), /Contact email/);
});
