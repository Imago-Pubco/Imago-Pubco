import test from 'node:test';
import assert from 'node:assert/strict';
import { pullRule, pullStatus, pullsFor, readRule } from '../src/modules/workorders/pullSheets.ts';

test('a number in all stops the checks; without one they go on for the whole run', () => {
  assert.equal(pullsFor({ every: 75, count: 3 }, 1350), 3);
  assert.equal(pullsFor({ every: 10 }, 1300), 130);
  assert.equal(pullsFor({ every: 75, count: 20 }, 1350), 18); // no room for 20
});
test('the operator is told the next one, and when one is late', () => {
  const r = { every: 75, count: 20 };
  assert.deepEqual(pullStatus(r, 5000, 200, 2), { total: 20, late: 0, next: 225 });
  assert.equal(pullStatus(r, 5000, 300, 2).late, 2);
  assert.deepEqual(pullStatus(r, 5000, 4000, 20), { total: 20, late: 0, next: undefined });
});
test('the docket decides; no interval means no Pull Sheet', () => {
  assert.equal(pullRule(undefined), undefined);
  assert.deepEqual(pullRule({ every: 75, count: 3 }), { every: 75, count: 3 });
  assert.equal(readRule('', '3'), undefined);
  assert.equal(readRule('0', '3'), undefined);
  assert.deepEqual(readRule('10', ''), { every: 10 });
});
