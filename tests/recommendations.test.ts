import assert from 'node:assert/strict';
import { test } from 'node:test';
import { costUsd } from '../server/aiPrices.ts';
import { decide, forReader, mayPropose, recommendationKey, type Recommendation } from '../src/modules/sales/recommendations.ts';

const at = '2026-12-22T12:00:00.000Z';
const src = { kind: 'bc.invoice' as const, ids: ['F1'], readAt: at };
const rec = (over: Partial<Recommendation> = {}): Recommendation => ({
  id: 'x', key: 'reorder_due:account:a1', pillar: 'grow', rule: 'reorder_due', ruleVersion: 1, subject: { kind: 'account', id: 'a1' }, accountId: 'a1',
  ownerId: 'rep', priority: 2, confidence: 'medium', action: 'call', status: 'open', expiresAt: '2027-01-31', history: [], createdAt: at, updatedAt: at,
  evidence: [
    { code: 'days_since_order', value: 74, unit: 'days', source: src },
    { code: 'usual_order', value: 18_400, unit: 'cad', needs: 'amounts', source: src },
    { code: 'margin', value: 31, unit: 'percent', needs: 'costs', source: src },
  ],
  ...over,
});
const by = { by: 'rep', at };

test('decisions: each one needs what makes it useful later', () => {
  assert.equal(recommendationKey('reorder_due', { kind: 'account', id: 'a1' }), rec().key);
  assert.equal(decide(rec(), { ...by, to: 'dismissed', note: ' ' }), 'reason_required');
  assert.equal(decide(rec(), { ...by, to: 'converted' }), 'link_required');
  for (const until of [undefined, '2026-12-22', '2027-02-01']) assert.equal(decide(rec(), { ...by, to: 'postponed', until }), 'date_required');
  const later = decide(rec(), { ...by, to: 'postponed', until: '2027-01-10' }) as Recommendation;
  assert.deepEqual([later.status, later.postponedUntil, later.history.length], ['postponed', '2027-01-10', 1]);
  const done = decide(later, { ...by, to: 'converted', requestId: 'r9' }) as Recommendation;
  assert.deepEqual([done.status, done.resultRequestId, done.postponedUntil, done.history.length], ['converted', 'r9', undefined, 2]);
  assert.equal(decide(done, { ...by, to: 'open' }), 'invalid_move');
});

test('no duplicate, and a closed idea stays quiet for a while', () => {
  assert.ok(mayPropose([], at, 30));
  for (const status of ['open', 'accepted', 'postponed'] as const) assert.ok(!mayPropose([{ status, updatedAt: '2020-01-01T00:00:00.000Z' }], at, 30));
  assert.ok(!mayPropose([{ status: 'dismissed', updatedAt: '2026-12-01T00:00:00.000Z' }], at, 30));
  assert.ok(mayPropose([{ status: 'dismissed', updatedAt: '2026-11-01T00:00:00.000Z' }], at, 30));
});

test('a reader gets only the figures they may see, and knows some are hidden', () => {
  const read = (userId: string, amounts: boolean, costs: boolean, all: boolean, r = rec()) => forReader(r, { userId, amounts, costs, all });
  assert.deepEqual([read('rep', false, false, false).evidence.length, read('rep', true, false, false).evidence.length, read('rep', true, true, false).evidence.length], [1, 2, 3]);
  assert.equal(read('other', true, true, false).evidence.length, 1);
  assert.equal(read('boss', true, true, true).hidden, false);
  const text = rec({ text: { fr: 'x', en: 'x', needs: 'costs', callId: 'c' } });
  assert.deepEqual([read('rep', true, false, false, text).text, read('rep', true, false, false, text).hidden], [undefined, true]);
});

test('cost of a call: cached part, dated names, long prompts, unknown model', () => {
  assert.equal(costUsd('claude-opus-5-6', { input: 10_000, cached: 8000, cacheWrite: 0, output: 1000 }), 0.0296);
  assert.equal(costUsd('gpt-4.1-2025-04-14', { input: 1000, cached: 0, cacheWrite: 0, output: 1000 }), 0.01);
  assert.equal(costUsd('claude-haiku-5-5', { input: 100_000, cached: 0, cacheWrite: 0, output: 0 }), 0.01);
  assert.equal(costUsd('claude-haiku-5-5', { input: 200_000, cached: 0, cacheWrite: 0, output: 0 }), 0.1);
  for (const m of ['gemini-flash-latest', 'constructor']) assert.equal(costUsd(m, { input: 1, cached: 0, cacheWrite: 0, output: 1 }), null);
});
