import test from 'node:test';
import assert from 'node:assert/strict';
import { byMachine, toOpWork, wasteText, type Entry, type TimeCard } from '../src/modules/prodfloor/model.ts';
import { byPriority, pressFor, stepsOfFile } from '../src/modules/prodfloor/steps.ts';
import type { FileItem, FileOp } from '../src/modules/workorders/fromEstimate.ts';
import type { WorkOrder } from '../src/modules/workorders/types.ts';

const T0 = Date.parse('2026-12-24T08:00:00Z');
const at = (min: number) => new Date(T0 + min * 60000).toISOString();
const card = (events: [TimeCard['events'][number]['s'], number][], p: Partial<TimeCard> = {}): TimeCard => ({ id: 'c', woId: 'w', opKey: 'o', userId: 'u', name: 'A', center: 'Impression', machine: 'HP', crew: 1, events: events.map(([s, m]) => ({ s, at: at(m) })), ...p });
const entry = (kind: Entry['kind'], qty: number, p: Partial<Entry> = {}): Entry => ({ id: 'e', woId: 'w', opKey: 'o', kind, qty, at: at(1), by: 'A', userId: 'u', ...p });
const op = (key: string, label: string, p: Partial<FileOp> = {}): FileOp => ({ key, label, group: 'Globale', external: false, hours: 2, detail: { family: '', unit: 'hour', units: 500, waste: 25, total: 525 }, ...p });
const wo = (p: Partial<WorkOrder> = {}) => ({ id: 'w', no: 'WO-1', createdAt: '2027-01-04T09:00:00Z', status: 'planned', dueDate: '2027-01-10', tasks: [], history: [], ...p }) as unknown as WorkOrder;
const item = { qty: 1000, plans: [] } as unknown as FileItem;
const read = (w: WorkOrder, ops: FileOp[], machine = '') => stepsOfFile(w, item, ops, () => machine, new Map());

test('the job card in Projet gets worked time only, and time typed there is kept', () => {
  const c = card([['makeready', 0], ['run', 30], ['lunch', 90], ['run', 120]]);
  const live = toOpWork({ spentH: 1 }, [c], [entry('good', 200), entry('waste', 12, { reason: 'makeready' })], T0 + 150 * 60000);
  assert.equal(live.spentH, 1 + 2); // 90 min before lunch, 30 after
  assert.equal(live.startedAt, at(150));
  assert.equal(live.rejects, 12);
  assert.equal(live.floor!.good, 200);
  // Written again ten minutes later: the hour typed in Projet is still counted once.
  const again = toOpWork(live, [c], [], T0 + 210 * 60000);
  assert.equal(again.spentH, 1 + 3);
  const stopped = toOpWork(live, [card([['run', 0], ['lunch', 60]])], [], T0 + 90 * 60000);
  assert.equal(stopped.startedAt, undefined);
});

test('a file becomes steps in the right area, held by the prepress checks', () => {
  const steps = read(wo(), [op('a', 'Impression HP Indigo'), op('b', 'Découpe platine'), op('c', 'Collage'), op('x', 'Vernis UV', { external: true }), op('i:base:labor', 'Main-d’œuvre', { detail: undefined })], '');
  assert.deepEqual(steps.map((s) => [s.key, s.place.center]), [['a', 'Impression'], ['b', 'Découpe'], ['c', 'Collage']]);
  assert.deepEqual(steps[0].held.map((c) => c.id), ['pdf', 'color', 'pps']);
  assert.deepEqual(steps[1].before, ['Impression HP Indigo']);
  assert.deepEqual([steps[0].qtyIn, steps[0].target, steps[0].allowance], [525, 500, 25]);
});

test('an estimate with only its base price still gives steps', () => {
  assert.equal(read(wo(), [op('i:base:print', 'Impression', { detail: undefined })]).length, 1);
});

test('priorities: running, then planned day, then delivery', () => {
  const day = (d: string) => wo({ no: d, fileState: { printed: [], done: [], ordered: [], opDates: { a: d } } });
  const running = wo({ no: 'run', fileState: { printed: [], done: [], ordered: [], opWork: { a: { spentH: 1 } } } });
  const list = [wo({ no: 'none' }), day('2027-01-05'), day('2027-01-04'), running].flatMap((w) => read(w, [op('a', 'Impression')]));
  assert.deepEqual(list.sort(byPriority).map((s) => s.wo.no), ['run', '2027-01-04', '2027-01-05', 'none']);
});

test('each machine keeps its own hours', () => {
  const m = byMachine([card([['run', 0], ['stop', 60]]), card([['run', 60], ['stop', 90]], { machine: 'Canon' })], [], T0 + 200 * 60000);
  assert.deepEqual(m.map((x) => [x.machine, x.time.machine]), [['HP', 1], ['Canon', 0.5]]);
});

test('the nonconformity report starts from the operator’s own waste entries', () => {
  const list = [entry('good', 500), entry('waste', 200, { reason: 'material', note: 'Feuilles collées' }), entry('waste', 10)];
  const lines = wasteText(list, 'fr').split('\n');
  assert.equal(lines.length, 2);
  assert.match(lines[0], / : 200 — Feuilles collées$/);
  assert.equal(lines[1], 'Rebut : 10');
});

test('a printing step takes the press picked in the estimate', () => {
  const presses = new Map([['p1', 'HP INDIGO 4C'], ['p2', 'Canon C710']]);
  const comps = [{ name: 'Boîte', pressId: 'p1' }, { name: 'Insert', pressId: 'p2' }];
  assert.equal(pressFor({ label: 'Impression', group: 'Insert' }, comps, presses), 'Canon C710');
  assert.equal(pressFor({ label: 'Impression', group: 'Globale' }, comps, presses), ''); // two presses: not guessed
  assert.equal(pressFor({ label: 'Impression', group: 'Globale' }, [comps[0]], presses), 'HP INDIGO 4C');
  assert.equal(pressFor({ label: 'Découpe platine', group: 'Boîte' }, comps, presses), '');
  assert.equal(pressFor({ label: 'Impression Canon C710', group: 'Globale' }, [], presses), 'Canon C710'); // named by the step
  assert.equal(pressFor({ label: 'Impression', group: 'Globale' }, [], presses), '');
});
