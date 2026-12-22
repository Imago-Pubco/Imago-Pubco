import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_EST_SETTINGS as S } from '../src/modules/estimating/defaults.ts';
import { customerPrices } from '../src/modules/estimating/quotePrice.ts';
import type { Estimate, EstimateItem, Material, PackagingSpec } from '../src/modules/estimating/types.ts';
import { checkQuote, formerLines, reconcileQuotes, reportCsv } from '../src/modules/sales/quoteReconcile.ts';
import type { Quote } from '../src/modules/sales/types.ts';

const mats = [{ id: 'm1', name: 'SBS', costPerM2: 1 }] as unknown as Material[];
const spec: PackagingSpec = { type: 'folding', style: 'STE', lengthMm: 80, widthMm: 50, heightMm: 150, materialId: 'm1', printProcess: 'offset', colorsOutside: 4, colorsInside: 0, finishes: [], options: [], newDie: true, notes: '' };
const item = (id: string, over: Partial<EstimateItem> = {}): EstimateItem => ({ id, name: id, spec, quantity: 1000, quantities: [1000, 5000], marginPct: 30, components: [], operations: [], packaging: [], shipping: { pickup: false, shipments: [] }, ...over });
const estimate = (over: Partial<Estimate> = {}): Estimate => ({ id: 'e1', project: 'P', spec, quantities: [1000, 5000], marginPct: 30, ...over }) as Estimate;
const quote = (over: Partial<Quote>): Quote => ({ id: 'q1', no: 'Q-26-0001-R1', requestId: 'r1', estimateId: 'e1', status: 'sent', customer: 'C', project: 'P', currency: 'CAD', sentAt: '2026-10-01T00:00:00Z', lines: [], ...over }) as Quote;
const twoItems = estimate({ items: [item('A', { shipping: { pickup: false, shipments: [{ id: 's', cost: 500 }] } as unknown as EstimateItem['shipping'] }), item('B')] });

test('a former quote of one plain item is correct', () => {
  const e = estimate({ items: [item('A')] });
  const r = checkQuote(quote({ lines: formerLines(e, mats, S) }), e, mats, S);
  assert.equal(r.verdict, 'match');
  assert.equal(r.difference, 0);
});

test('a former quote of several items is certainly short, by exactly what was left out', () => {
  const lines = formerLines(twoItems, mats, S);
  const r = checkQuote(quote({ lines }), twoItems, mats, S, { no: 'WO-1', total: lines[0].total });
  const full = customerPrices(twoItems, mats, S).lines[0].total;
  assert.equal(r.verdict, 'short');
  assert.equal(r.fullTotal, full);
  assert.equal(r.difference, Math.round((full - lines[0].total) * 100) / 100);
  assert.ok(r.difference! > 500);
  assert.equal(r.workOrderNo, 'WO-1');
});

test('a quote made with the corrected calculation is correct', () => {
  assert.equal(checkQuote(quote(customerPrices(twoItems, mats, S)), twoItems, mats, S).verdict, 'match');
});

test('an estimate that moved since gives an indication, never a certain difference', () => {
  const lines = formerLines(twoItems, mats, S);
  assert.equal(checkQuote(quote({ lines }), { ...twoItems, marginPct: 45 }, mats, S).verdict, 'changed');
});

test('the accepted quantity is the one compared', () => {
  const e = estimate({ items: [item('A')] });
  const lines = formerLines(e, mats, S);
  const r = checkQuote(quote({ lines, status: 'accepted', response: { decision: 'accept', at: '', quantity: 5000 } }), e, mats, S);
  assert.equal(r.quantity, 5000);
  assert.equal(r.sentTotal, lines[1].total);
});

test('missing estimate or quantity is said, not guessed', () => {
  assert.equal(checkQuote(quote({ lines: [{ quantity: 1, unitPrice: 1, total: 1 }] }), undefined, mats, S).verdict, 'no_estimate');
  assert.equal(checkQuote(quote({}), estimate({ items: [item('A'), item('B', { quantity: 0 })] }), mats, S).verdict, 'incomplete');
});

test('the report leaves the data as it was, and does not count a replaced quote in the total', () => {
  const lines = formerLines(twoItems, mats, S);
  const data = { quotes: [quote({ lines }), quote({ id: 'q2', lines, status: 'accepted' }), quote({ id: 'q3', lines, status: 'superseded' })], estimates: [twoItems], materials: mats, settings: S, workOrders: [] };
  const before = JSON.stringify(data);
  const r = reconcileQuotes(data, '2026-12-22T00:00:00Z');
  assert.equal(JSON.stringify(data), before);
  assert.equal(r.counts.short, 3);
  assert.equal(r.shortTotal, Math.round(r.acceptedShortTotal * 200) / 100);
});

test('the export cannot carry a formula typed by a customer', () => {
  const r = reconcileQuotes({ quotes: [quote({ customer: '=HYPERLINK("x")', lines: formerLines(twoItems, mats, S) })], estimates: [twoItems], materials: mats, settings: S, workOrders: [] }, '');
  assert.match(reportCsv(r, ['a'], (v) => v, (s) => s), /"'=HYPERLINK\(""x""\)"/);
});
