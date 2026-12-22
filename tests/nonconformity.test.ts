import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canClose, cleanJobNo, ncCheck, nextNcNo, sameOpen } from '../src/modules/nonconformity/model.ts';

test('a report is required past the planned extra by more than 5%', () => {
  const n = { qtyIn: 1000, extraPct: 2, scrap: 60, rejects: 10 };
  assert.deepEqual(ncCheck(n), { allowance: 20, overPlan: 50, limit: 50, required: false });
  assert.equal(ncCheck({ ...n, rejects: 11 }).required, true);
});

test('order numbers are cleaned and reports numbered in sequence', () => {
  assert.equal(cleanJobNo(' 24445 '), 'C24445');
  assert.equal(cleanJobNo('c24445'), 'C24445');
  assert.equal(nextNcNo([]), 'NC-0001');
  assert.equal(nextNcNo([{ no: 'NC-0009' }, { no: 'NC-0003' }]), 'NC-0010');
});

test('an open report on the same order and step is found, a closed one is not', () => {
  const nc = (status: 'open' | 'closed') => ({ jobNo: 'C24445', step: 'Impression', status });
  assert.equal(sameOpen([nc('open')], '24445', 'Impression').length, 1);
  assert.equal(sameOpen([nc('closed')], '24445', 'Impression').length, 0);
  assert.equal(sameOpen([nc('open')], '24445', 'Découpe').length, 0);
});

test('closing needs a cause and a corrective action', () => {
  assert.equal(canClose({ cause: 'x', action: ' ' }), false);
  assert.equal(canClose({ cause: 'x', action: 'y' }), true);
});
