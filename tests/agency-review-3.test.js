import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { validateClient } from '../lib/clients.js';

const source = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const functions = source.slice(source.indexOf('async function loadMonitors() {'), source.indexOf("$('monRows').addEventListener"));
const escape = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

for (const mode of ['slow', 'failed']) {
  test(`monitor response client name is visible with a ${mode} client lookup`, async () => {
    const nodes = new Map();
    const $ = (id) => {
      if (!nodes.has(id)) nodes.set(id, { hidden: true, value: '' });
      return nodes.get(id);
    };
    $('clientFilter').value = 'all';
    const context = vm.createContext({
      $, monitors: [], clients: [], esc: escape, pct: String, when: String,
      api: async () => ({ monitors: [
        { id: 1, name: 'Assigned', client_id: 7, client_name: 'Example <Agency>', state: 'unknown' },
        { id: 2, name: 'Unassigned', client_id: null, client_name: null, state: 'unknown' },
        { id: 3, name: 'Unknown', client_id: 8, client_name: null, state: 'unknown' },
      ] }),
      refreshClients: mode === 'slow'
        ? () => new Promise(() => {})
        : async () => { throw new Error('Clients unavailable'); },
    });
    vm.runInContext(functions, context);
    await vm.runInContext('loadMonitors()', context);
    await new Promise(setImmediate);
    assert.match($('monRows').innerHTML, /Client: Example &lt;Agency&gt;/);
    assert.doesNotMatch($('monRows').innerHTML, /Client #7/);
    assert.match($('monRows').innerHTML, /Client: No client/);
    assert.match($('monRows').innerHTML, /Client #8 \(name unavailable\)/);
  });
}

test('slug-only partial edits reject empty or whitespace slugs', () => {
  for (const slug of ['', '   ', null]) {
    const { errors } = validateClient({ slug }, true);
    assert.ok(errors.some((e) => /slug/i.test(e)), `must reject ${JSON.stringify(slug)}`);
  }
});

test('omitted slugs remain untouched and blank slugs can still derive from a supplied name', () => {
  assert.deepEqual(validateClient({ contact_email: '' }, true).value, { contact_email: null });
  const generated = validateClient({ name: 'Example Agency', slug: '' }, true);
  assert.deepEqual(generated.errors, []);
  assert.equal(generated.value.slug, 'example-agency');
  assert.deepEqual(validateClient({ slug: 'example-agency' }, true).errors, []);
});
