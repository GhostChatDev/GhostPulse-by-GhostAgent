import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasCoverage, coveredAverage } from '../lib/uptime.js';

test('coverage uses the whole window and requires at least 80 percent of scheduled samples', () => {
  assert.equal(hasCoverage({ interval_sec: 300, checks24: 1 }, 24), false);
  assert.equal(hasCoverage({ interval_sec: 300, checks24: 230 }, 24), false);
  assert.equal(hasCoverage({ interval_sec: 300, checks24: 231 }, 24), true);
  assert.equal(hasCoverage({ interval_sec: 300, checks30: 231 }, 30), false);
  assert.equal(coveredAverage([{ interval_sec: 300, checks24: 288, up24: 99 }, { interval_sec: 300, checks24: 1, up24: 100 }], 24), null);
  assert.equal(coveredAverage([{ interval_sec: 300, checks24: 288, up24: 99 }], 24), 99);
});
