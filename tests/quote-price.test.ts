import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_EST_SETTINGS } from '../src/modules/estimating/defaults.ts';
import { itemChosenPrice } from '../src/modules/estimating/extras.ts';
import { priceBreaks } from '../src/modules/estimating/pricing.ts';
import { customerPrices } from '../src/modules/estimating/quotePrice.ts';
import type { Estimate, EstimateItem, Material, PackagingSpec } from '../src/modules/estimating/types.ts';

const mats = [{ id: 'm1', name: 'SBS', costPerM2: 1 }, { id: 'm2', name: 'E flute', costPerM2: 3 }] as unknown as Material[];
const spec = (materialId = 'm1'): PackagingSpec => ({
  type: 'folding', style: 'STE', lengthMm: 80, widthMm: 50, heightMm: 150, materialId,
  printProcess: 'offset', colorsOutside: 4, colorsInside: 0, finishes: [], options: [], newDie: true, notes: '',
});
const item = (id: string, over: Partial<EstimateItem> = {}): EstimateItem => ({
  id, name: id, spec: spec(), quantity: 1000, quantities: [1000, 5000], marginPct: 30, components: [], operations: [], packaging: [],
  shipping: { pickup: false, shipments: [] }, ...over,
});
const estimate = (over: Partial<Estimate>): Estimate => ({ id: 'e1', project: 'P', spec: spec(), quantities: [1000, 5000], marginPct: 30, ...over }) as Estimate;
const freight = { pickup: false, shipments: [{ id: 's', cost: 500 }] } as unknown as EstimateItem['shipping'];
const cents = (n: number) => Math.round(n * 100) / 100;
const shown = (it: EstimateItem) => cents(itemChosenPrice(it, mats.find((m) => m.id === it.spec.materialId), DEFAULT_EST_SETTINGS)!.price);

test('an estimate without items keeps its price breaks', () => {
  const e = estimate({});
  const r = customerPrices(e, mats, DEFAULT_EST_SETTINGS);
  assert.equal(r.items, undefined);
  assert.deepEqual(r.lines.map((l) => l.total), priceBreaks(e.spec, e.quantities, 30, mats[0], DEFAULT_EST_SETTINGS).map((p) => cents(p.price)));
});

test('one item: the extras are in the price, the chosen quantity comes first', () => {
  const it = item('A', { quantity: 5000, shipping: freight });
  const r = customerPrices(estimate({ items: [it] }), mats, DEFAULT_EST_SETTINGS);
  assert.deepEqual(r.lines.map((l) => l.quantity), [5000, 1000]);
  assert.equal(r.lines[0].total, shown(it));
  assert.ok(r.lines[0].total > cents(priceBreaks(it.spec, [5000], 30, mats[0], DEFAULT_EST_SETTINGS)[0].price) + 500);
});

test('several items: all are counted, each with its own material, for the total shown on the estimate', () => {
  const a = item('A', { shipping: freight });
  const b = item('B', { quantity: 2000, spec: spec('m2') });
  const r = customerPrices(estimate({ items: [a, b] }), mats, DEFAULT_EST_SETTINGS);
  assert.deepEqual(r.items!.map((x) => [x.name, x.quantity, x.total]), [['A', 1000, shown(a)], ['B', 2000, shown(b)]]);
  assert.equal(r.lines.length, 1);
  assert.equal(r.lines[0].total, cents(shown(a) + shown(b)));
});

test('an item without a quantity stops the quote instead of being left out', () => {
  assert.deepEqual(customerPrices(estimate({ items: [item('A'), item('B', { quantity: 0 })] }), mats, DEFAULT_EST_SETTINGS), { lines: [] });
});

test('costs and margins never reach the customer', () => {
  const r = customerPrices(estimate({ items: [item('A'), item('B')] }), mats, DEFAULT_EST_SETTINGS);
  assert.deepEqual(Object.keys(r.lines[0]).sort(), ['quantity', 'total', 'unitPrice']);
  assert.deepEqual(Object.keys(r.items![0]).sort(), ['name', 'quantity', 'total', 'unitPrice']);
});
