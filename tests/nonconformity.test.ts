import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NO_FILTER, filterRows, findingRows, ncXlsx, reportRow, type NcFilter } from '../src/modules/nonconformity/list.ts';
import { canClose, changeReport, changedDetails, checkJob, cleanJobNo, isLate, ncCheck, newReport, nextNcNo, sameOpen, stepOf, type JobOp, type NcAct, type NcPatch, type Nonconformity } from '../src/modules/nonconformity/model.ts';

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

test('a correction keeps each value before and after, and nothing else', () => {
  const n = { jobNo: 'C24445', step: 'Impression', qtyIn: 1000, extraPct: 2, scrap: 60, rejects: 10, description: 'x' };
  assert.deepEqual(changedDetails(n, { ...n, owner: null, dueDate: '', photos: [] }), []);
  assert.deepEqual(changedDetails(n, { ...n, scrap: 50, owner: { id: 'u1', name: 'Ana' }, photos: [{ id: 'p', name: 'a.jpg' }] }), [
    { field: 'scrap', from: '60', to: '50' },
    { field: 'owner', from: '', to: 'Ana' },
    { field: 'photos', from: '0', to: '1' },
  ]);
});

test('a report is late the day after its due date, only while open', () => {
  assert.equal(isLate({ status: 'open', dueDate: '2026-12-23' }, '2026-12-23'), false);
  assert.equal(isLate({ status: 'open', dueDate: '2026-12-22' }, '2026-12-23'), true);
  assert.equal(isLate({ status: 'closed', dueDate: '2026-12-22' }, '2026-12-23'), false);
  assert.equal(isLate({ status: 'open' }, '2026-12-23'), false);
});

/* ---------- from production ---------- */

const job = { id: 'wo_1', no: 'WO-26-0001', customer: 'Acme', bcOrder: { no: 'C24445' } };
const op = (rejects: number): JobOp => ({ opKey: 'op1', opLabel: 'Impression 4c', step: 'Impression', qtyIn: 1030, extraQty: 30, rejects });
const at = '2026-12-23T15:00:00.000Z';
const run = (all: Nonconformity[], n: number) => checkJob(all, job, op(n), 'Ana', at);

test('waste past the 5% limit raises one report, already filled in with the job', () => {
  assert.equal(run([], 82).report, null); // 52 over plan, limit 52
  const { save } = run([], 83);
  assert.ok(save);
  assert.deepEqual([save.status, save.no, save.jobNo, save.workOrderId, save.customer, save.step, save.qtyIn, save.rejects], ['draft', '', 'C24445', 'wo_1', 'Acme', 'Impression', 1030, 83]);
  const again = run([save], 90);
  assert.equal(again.save?.id, save.id);
  assert.equal(again.save?.rejects, 90);
});

test('a typing mistake withdraws the report; one already opened keeps the trace instead', () => {
  const draft = run([], 830).save!;
  assert.equal(run([draft], 8).removeId, draft.id);
  const opened = changeReport([draft], [job], draft, { description: 'x' }, 'complete', '', 'Bob', at);
  assert.deepEqual([opened.no, opened.status, opened.opened.by], ['NC-0001', 'open', 'Bob']);
  const after = run([opened], 8);
  assert.equal(after.removeId, undefined);
  assert.deepEqual(after.save?.changes?.at(-1)?.fields, [{ field: 'rejects', from: '830', to: '8' }]);
});

test('a closed report covers its waste; more waste raises another one, never over an existing id', () => {
  const draft = run([], 100).save!;
  const closed = { ...draft, no: 'NC-0001', status: 'closed' as const };
  assert.equal(run([closed], 100).report, null);
  assert.equal(run([closed], 90).report, null);
  const second = run([closed], 150).save!;
  assert.notEqual(second.id, closed.id);
  // The first one was deleted: the next id must not fall on the second.
  assert.notEqual(run([{ ...second, status: 'closed' }], 400).save?.id, second.id);
});

test('closing, reopening with a reason, correcting', () => {
  const d = { jobNo: '24445', step: 'Impression', qtyIn: 1000, extraPct: 3, scrap: 60, rejects: 40, description: 'x' };
  const n = newReport([], [job], 'n1', d, 'Ana', at);
  assert.deepEqual([n.no, n.workOrderId, n.customer], ['NC-0001', 'wo_1', 'Acme']);
  const change = (cur: Nonconformity, patch: NcPatch, act?: NcAct, note = '') => changeReport([cur], [job], cur, patch, act, note, 'Bob', at);
  assert.throws(() => change(n, {}, 'close'), /Cause/);
  const c = change(n, { cause: 'a', action: 'b' }, 'close');
  assert.equal(c.closed?.by, 'Bob');
  assert.throws(() => change(c, { scrap: 1 }), /fermée/);
  assert.throws(() => change(c, {}, 'reopen', ' '), /pourquoi/);
  const r = change(c, {}, 'reopen', 'came back');
  assert.deepEqual([r.status, r.closed, r.changes?.at(-1)?.note], ['open', null, 'came back']);
  assert.throws(() => change(r, { description: ' ' }), /requises/);
  assert.equal(change(r, { jobNo: 'C99999' }).workOrderId, '');
});

test('operations map to the steps of the report', () => {
  assert.equal(stepOf({ label: 'HP Indigo', family: 'Impression' }), 'Impression');
  assert.equal(stepOf({ label: 'x', family: 'Découpage' }), 'Découpe');
  assert.equal(stepOf({ label: 'x', family: 'GUILLOTINE' }), 'Coupe');
  assert.equal(stepOf({ label: 'x', family: 'Lamination à froid' }), 'Laminage');
  assert.equal(stepOf({ label: 'Impression', external: true }), 'Sous-traitance');
  assert.equal(stepOf({ label: 'Contrôle' }), 'Autre');
});

test('the list joins audit findings, filters and exports', () => {
  const n = newReport([], [job], 'n1', { jobNo: 'C24445', step: 'Découpe', qtyIn: 1000, extraPct: 3, scrap: 60, rejects: 40, description: 'Décalage', dueDate: '2026-12-20' }, 'Ana', at);
  const audits = [{ id: 'a1', frameworkId: 'f', kind: 'internal' as const, title: 'ISO', date: '2026-12-01', auditor: '', status: 'done' as const, notes: '', findings: [
    { id: 'f1', title: 'Procédure absente', severity: 'major' as const, ownerId: 'u1', closed: false },
    { id: 'f2', title: 'Remarque', severity: 'observation' as const, ownerId: 'u1', closed: false },
  ] }];
  const rows = [reportRow(n), ...findingRows(audits, () => 'Ana')];
  const ids = (f: Partial<NcFilter>) => filterRows(rows, { ...NO_FILTER, ...f }, '2026-12-23').map((r) => r.id);
  assert.deepEqual(ids({}), ['n1', 'a1:f1']);
  assert.deepEqual(ids({ view: 'late' }), ['n1']);
  assert.deepEqual(ids({ text: 'decalage acme' }), ['n1']);
  assert.deepEqual(ids({ source: 'audit' }), ['a1:f1']);
  assert.deepEqual(ids({ to: '2026-12-10' }), ['a1:f1']);
  assert.ok(ncXlsx(rows).length > 1000);
});
