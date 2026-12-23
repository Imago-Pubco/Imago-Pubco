import test from 'node:test';
import assert from 'node:assert/strict';
import { changeReport, checkJob, lossOf, type Nonconformity } from '../src/modules/nonconformity/model.ts';
import { lossUnits, projectCost, type OpPlan } from '../src/modules/workorders/actualCost.ts';
import { emptyMaterial, emptyProd, type DocketProdRow } from '../src/modules/workorders/docket.ts';

/** 1 000 displays: printed (hourly, on 500 sheets), cut and glued (per piece). Board 0.90 $ a piece. */
const plan = (p: Partial<OpPlan>): OpPlan => ({ key: '', itemId: 'i', label: '', part: '', qty: 1000, units: 1000, waste: 0, run: 0, material: 0, board: 0.9, ...p });
const plans = [
  plan({ key: 'print', label: 'Print', units: 500, waste: 25, run: 0.4, perHour: 100 }),
  plan({ key: 'cut', label: 'Cut', waste: 20, run: 0.3 }),
  plan({ key: 'glue', label: 'Glue', waste: 10, run: 0.25 }),
];
const row = (key: string, budget: string, p: Partial<DocketProdRow> = {}): DocketProdRow => ({ ...emptyProd(), key, budget, ...p });
const mats = [{ ...emptyMaterial(), budget: '900' }];
const rows = (p: Record<string, Partial<DocketProdRow>> = {}) => [
  row('print', '210', { hoursAllocated: '2,1', rate: '100 $/h', ...p.print }),
  row('cut', '306', p.cut),
  row('glue', '252,50', p.glue),
];
const job = { id: 'w', no: 'WO-1', customer: 'A' };
const raise = (all: Nonconformity[], rejects: number) =>
  checkJob(all, job, { opKey: 'glue', opLabel: 'Glue', step: 'Collage', qtyIn: 1010, extraQty: 10, rejects, lossUnit: lossUnits(plans, 'glue') }, 'A', '2026-12-23T00:00:00Z').save!;

test('a lost piece costs its material and every operation already done on it', () => {
  // A glued piece took half a sheet of printing: 0.90 + 0.20 + 0.30 + 0.25.
  assert.deepEqual(lossUnits(plans, 'glue'), [{ label: 'Matériau', amount: 0.9 }, { label: 'Print', amount: 0.2 }, { label: 'Cut', amount: 0.3 }, { label: 'Glue', amount: 0.25 }]);
  // A printed sheet holds two pieces of board, and has not been cut.
  assert.deepEqual(lossUnits(plans, 'print'), [{ label: 'Matériau', amount: 1.8 }, { label: 'Print', amount: 0.4 }]);
});

test('a loss on one component does not count the others', () => {
  const p = [plan({ key: 'a', part: 'A', run: 1 }), plan({ key: 'b', part: 'B', run: 2 }), plan({ key: 'all', run: 4 })];
  assert.deepEqual(lossUnits(p, 'b').map((l) => l.amount), [0.9, 2]);
  assert.deepEqual(lossUnits(p, 'all').map((l) => l.amount), [0.9, 1, 2, 4]);
});

test('nothing recorded: every cost is the planned one, and said to be estimated', () => {
  const c = projectCost(rows(), mats, plans, []);
  assert.deepEqual([c.planned, c.actual, c.without, c.nonconformity, c.estimated], [1668.5, 1668.5, 1668.5, 0, 4]);
  assert.deepEqual(c.rows, [undefined, undefined, undefined]);
});

test('110 lost at gluing, 100 over plan: 165 $ of nonconformity, and the cost without it is the plan', () => {
  const n = raise([], 110);
  assert.equal(n.cost, 165);
  const c = projectCost(rows({ glue: { wasteReal: '110' } }), mats, plans, [n]);
  assert.deepEqual([c.actual, c.nonconformity, c.without, c.lostMaterial], [1833.5, 165, 1668.5, 90]);
});

test('real hours replace the planned ones and are not counted twice with the losses', () => {
  const n = raise([], 110);
  // 2.5 h instead of 2.1: +40 $, which already holds the 20 $ of printing lost.
  const c = projectCost(rows({ print: { hoursReal: '2:30' }, glue: { wasteReal: '110' } }), mats, plans, [n]);
  assert.equal(c.rows[0], 250);
  assert.deepEqual([c.actual, c.without], [1853.5, 1688.5]);
});

test('waste over plan but within 5% stays in the normal cost', () => {
  const c = projectCost(rows({ glue: { wasteReal: '30' } }), mats, plans, []);
  assert.deepEqual([c.actual, c.without, c.nonconformity], [1701.5, 1701.5, 0]);
});

test('typed amounts win, and material really paid already holds the lost sheets', () => {
  const n = raise([], 110);
  const c = projectCost(rows({ cut: { costReal: '400' }, glue: { wasteReal: '110' } }), [{ ...mats[0]!, costReal: '1 000' }], plans, [n]);
  assert.equal(c.lostMaterial, 0);
  assert.equal(c.rows[1], 400);
  // 230 + 400 + 277.50 + 1000
  assert.equal(c.actual, 1907.5);
});

test('rework, outside costs and a corrected loss change the cost with nonconformities, not the one without', () => {
  const draft = raise([], 110);
  const change = (n: Nonconformity, costs: { loss: number | null; rework: number; other: number }, act?: 'complete') => changeReport([n], [job], n, { costs, description: 'x' }, act, '', 'B', '2026-12-24T00:00:00Z');
  const n = change(draft, { loss: 200, rework: 50, other: 80 }, 'complete');
  assert.equal(n.cost, 330);
  const r = rows({ glue: { wasteReal: '110' } });
  const c = projectCost(r, mats, plans, [n]);
  assert.deepEqual([c.actual, c.without], [1998.5, 1668.5]);
  // Back to the calculated amount.
  assert.equal(change(n, { loss: null, rework: 0, other: 0 }).cost, 165);
});

test('a second report on the same operation only counts the new pieces', () => {
  const first = { ...raise([], 110), status: 'closed' as const };
  const second = raise([first], 160);
  assert.equal(second.counted, 100);
  assert.equal(second.cost, 82.5);
  const c = projectCost(rows({ glue: { wasteReal: '160' } }), mats, plans, [first, second]);
  assert.equal(c.without, 1668.5);
});

test('the quantities of the report move its calculated cost; an old typed cost is kept', () => {
  const n = raise([], 110);
  assert.equal(lossOf({ ...n, rejects: 60 }), 82.5);
  const old = { ...n, status: 'open' as const, no: 'NC-1', description: 'x', lossUnit: undefined, cost: 500 };
  const after = checkJob([old], job, { opKey: 'glue', opLabel: 'Glue', step: 'Collage', qtyIn: 1010, extraQty: 10, rejects: 110, lossUnit: lossUnits(plans, 'glue') }, 'A', 'x');
  assert.equal(after.save?.cost, 500);
});
