import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { validateClient } from '../lib/clients.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('empty monitor guidance distinguishes first run, No client and a client filter', () => {
  const source = read('../public/app.js');
  const render = source.slice(source.indexOf('function render() {'), source.indexOf("$('monRows').addEventListener"));
  const nodes = new Map();
  const $ = (id) => {
    if (!nodes.has(id)) nodes.set(id, {});
    return nodes.get(id);
  };
  const context = { $, monitors: [], clients: [], pct: String, esc: String, when: String };
  $('clientFilter').value = 'all';
  vm.runInNewContext(`${render}\nrender();`, context);
  assert.equal($('monEmptyTitle').textContent, 'No monitors yet');
  assert.match($('monEmptyHelp').textContent, /URL.*interval/);
  assert.doesNotMatch($('monEmptyHelp').textContent, /this client|another client/);
  $('clientFilter').value = '';
  vm.runInNewContext('render()', context);
  assert.match($('monEmptyHelp').textContent, /without a client/);
  $('clientFilter').value = '7';
  vm.runInNewContext('render()', context);
  assert.match($('monEmptyHelp').textContent, /for this client/);
  assert.equal($('monEmpty').hidden, false);
});

test('non-Latin names explain manual slug entry; blank names give one error', () => {
  for (const name of ['中文', 'العربية', '👻']) {
    const result = validateClient({ name });
    assert.equal(result.errors.length, 1);
    assert.match(result.errors[0], /Enter a Slug.*cannot generate one automatically/);
    assert.deepEqual(validateClient({ name, slug: 'client-one' }).errors, []);
  }
  assert.deepEqual(validateClient({ name: '' }).errors, ['Name is required (up to 120 characters)']);
});

 test('missing database coverage has an unconditional failing assertion', () => {
  const source = read('./clients.test.js');
  const start = source.indexOf("test('database suite requires TEST_DATABASE_URL");
  const end = source.indexOf('\n});', start);
  let callback;
  vm.runInNewContext(source.slice(start, end + 4), {
    test: (_name, fn) => { callback = fn; }, assert,
    testDatabaseUrl: undefined, db: false, process: { env: {} },
  });
  assert.throws(callback, /Database coverage NOT RUN/);
});
