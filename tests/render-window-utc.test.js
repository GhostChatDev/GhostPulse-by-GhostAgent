// render() keeps its own copies of the date helpers so the dashboard tests can run that one
// function alone (tests/agency-review*.test.js call render() with no module helpers). Those
// copies must be UTC like the ones above boot(), or the dashboard prints a different "since"
// date than the public status page on a computer set to another timezone (16:23 UTC is already
// the next day in Manila). This test runs render() in child processes with TZ set, so it fails
// on any machine, not only on one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const appPath = new URL('../public/app.js', import.meta.url).pathname;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// A first check at 16:23 UTC three days ago: still inside the 7 d window (so the cell shows the
// start date instead of a figure), and already the next day in Manila (UTC+8).
const first = new Date();
first.setUTCHours(16, 23, 0, 0);
first.setUTCDate(first.getUTCDate() - 3);
const iso = first.toISOString();
const expected = `since ${first.getUTCDate()} ${MONTHS[first.getUTCMonth()]}`;

function renderIn(tz) {
  const child = `
    const { readFileSync } = require('fs');
    const vm = require('vm');
    const source = readFileSync(${JSON.stringify(appPath)}, 'utf8');
    const render = source.slice(source.indexOf('function render() {'), source.indexOf("$('monRows').addEventListener"));
    const nodes = new Map();
    const $ = (id) => {
      const node = nodes.get(id) ?? { hidden: true, value: '' };
      nodes.set(id, node);
      return node;
    };
    $('clientFilter').value = 'all';
    const context = vm.createContext({
      $, clients: [], pct: String, esc: String, when: String,
      monitors: [{ id: 1, name: 'Example monitor', client_id: null, state: 'up',
        up24: 100, up7: 100, up30: 100, avg24: 120, last_checked_at: null,
        first_check_at: ${JSON.stringify(iso)} }],
    });
    vm.runInContext(render + '\\nrender();', context);
    process.stdout.write($('monRows').innerHTML);
  `;
  const run = spawnSync(process.execPath, ['-e', child], { env: { ...process.env, TZ: tz }, encoding: 'utf8' });
  assert.equal(run.status, 0, `${tz}: ${run.stderr}`);
  return run.stdout;
}

test('the dashboard "since" date inside render() is the same in every timezone', () => {
  assert.match(renderIn('UTC'), new RegExp(`${expected}<`), 'the UTC run did not show the start date');
  for (const tz of ['Asia/Manila', 'Pacific/Kiritimati', 'America/Los_Angeles']) {
    assert.ok(renderIn(tz).includes(expected), `render() printed a local date in ${tz}`);
  }
});
