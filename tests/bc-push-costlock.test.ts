// "Push to BC": when BC refuses the cost of an item that already has ledger entries, the name alone is sent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HttpError } from '../server/ms.ts';
import { isCostLocked, patchItem } from '../server/bcPush.ts';

const BC_MESSAGE = 'You cannot change Unit Cost because there are one or more ledger entries for this item. CorrelationId: 8f10427c-e3bd-4ca0-8cfa-a7d405160b95.';

test('the ledger-entries message from BC is recognised, other errors are not', () => {
  assert.equal(isCostLocked(new HttpError(400, BC_MESSAGE)), true);
  assert.equal(isCostLocked(new HttpError(400, 'Bad request', JSON.stringify({ error: { message: BC_MESSAGE } }))), true);
  assert.equal(isCostLocked(new HttpError(403, 'Forbidden')), false);
  assert.equal(isCostLocked(new Error('You cannot change Name because it is blocked')), false);
});

test('a locked cost sends the name alone and reports it', async () => {
  const calls: unknown[] = [];
  const send = async (_m: 'PATCH', _u: string, body: unknown) => {
    calls.push(body);
    if ((body as { unitCost?: number }).unitCost !== undefined) throw new HttpError(400, BC_MESSAGE);
    return {};
  };
  assert.equal(await patchItem(send, 'u', 'Mirri Silver 12pt', 1.5), true);
  assert.deepEqual(calls, [{ displayName: 'Mirri Silver 12pt', unitCost: 1.5 }, { displayName: 'Mirri Silver 12pt' }]);
});

test('a cost that BC accepts is sent once, and another error is not retried', async () => {
  const calls: unknown[] = [];
  assert.equal(await patchItem(async (_m, _u, b) => { calls.push(b); return {}; }, 'u', 'X', 2), false);
  assert.equal(calls.length, 1);
  let n = 0;
  await assert.rejects(patchItem(async () => { n++; throw new HttpError(500, 'Server error'); }, 'u', 'X', 2));
  assert.equal(n, 1);
  // No cost to send: a locked-cost message cannot be about us, so it is an error.
  await assert.rejects(patchItem(async () => { throw new HttpError(400, BC_MESSAGE); }, 'u', 'X'));
});
