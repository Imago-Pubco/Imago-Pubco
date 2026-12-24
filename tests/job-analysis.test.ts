import test from 'node:test';
import assert from 'node:assert/strict';
import { analyseStep, total } from '../src/modules/prodfloor/analysis.ts';
import { placeNow, type FloorStep } from '../src/modules/prodfloor/steps.ts';
import type { Entry, TimeCard } from '../src/modules/prodfloor/model.ts';

const T0 = Date.parse('2026-12-24T08:00:00Z');
const at = (h: number) => new Date(T0 + h * 36e5).toISOString();
const step = (p: Partial<FloorStep> = {}) => ({ id: 's', wo: { id: 'w' }, key: 'o', op: { detail: {} }, planned: { center: 'Impression', machine: 'A' }, place: { center: 'Impression', machine: 'B' }, status: 'done', hours: 3, makeready: 0.5, target: 1000, allowance: 100, qtyIn: 1100, work: {}, ...p }) as unknown as FloorStep;
const card = (machine: string, events: TimeCard['events']): TimeCard => ({ id: machine, woId: 'w', opKey: 'o', userId: 'u', name: 'X', center: 'Impression', machine, crew: 1, events });
const entry = (kind: Entry['kind'], qty: number, machine: string, reason?: string): Entry => ({ id: kind + machine, woId: 'w', opKey: 'o', kind, qty, machine, reason, at: at(1), by: 'X', userId: 'u' });
const rate = (m: string) => ({ A: 100, B: 150 })[m];
const get = (s: ReturnType<typeof analyseStep>, id: string) => s.lines.find((l) => l.id === id)!;

test('time, counts and cost against the estimate, each machine at its own rate', () => {
  const cards = [card('A', [{ s: 'makeready', at: at(0) }, { s: 'run', at: at(1) }, { s: 'down', at: at(2), note: 'courroie' }, { s: 'stop', at: at(2.5) }]), card('B', [{ s: 'run', at: at(3) }, { s: 'stop', at: at(5) }])];
  const s = analyseStep(step(), cards, [entry('good', 980, 'B'), entry('waste', 150, 'A', 'print')], T0 + 9 * 36e5, rate);
  assert.deepEqual(get(s, 'hours'), { id: 'hours', est: 3, real: 4, diff: 1, bad: true });
  assert.equal(get(s, 'makeready').diff, 0.5);
  assert.deepEqual([get(s, 'good').diff, get(s, 'good').bad], [-20, true]);
  assert.deepEqual([get(s, 'waste').diff, get(s, 'waste').bad], [50, true]);
  assert.deepEqual([get(s, 'cost').est, get(s, 'cost').real], [300, 500]);
  assert.deepEqual(s.stops, [{ kind: 'down', hours: 0.5, note: 'courroie', machine: 'A' }]);
  assert.deepEqual([s.machines, s.machineChanged], [['A', 'B'], true]);
});
test('a missing figure is never shown as zero, and stays out of the totals', () => {
  const cards = [card('C', [{ s: 'run', at: at(0) }, { s: 'stop', at: at(1) }])];
  const s = analyseStep(step(), cards, [], T0, rate);
  assert.equal(get(s, 'cost').real, undefined); // no rate for C
  assert.equal(get(s, 'good').real, undefined);
  assert.equal(total([s], 'cost').missing, 1);
  assert.equal(get(analyseStep(step({ hours: 0 }), cards, [], T0, rate), 'hours').diff, undefined);
  assert.equal(analyseStep(step(), [], [], T0).lines.some((l) => l.id === 'cost'), false);
});
test('hours typed in Projet count once', () => {
  const cards = [card('A', [{ s: 'run', at: at(0) }, { s: 'stop', at: at(1) }])];
  const s = analyseStep(step({ work: { spentH: 3, floor: { hours: 1 } } } as Partial<FloorStep>), cards, [], T0, rate);
  assert.equal(get(s, 'hours').real, 3);
});
test('the latest of the planner and the shop floor decides the machine', () => {
  const est = { center: 'Impression', machine: 'A' };
  const plan = { center: 'Impression', machine: 'B', by: 'P', at: at(2) };
  const moved = (h: number) => ({ id: 's', place: { center: 'Impression', machine: 'C' }, moves: [{ from: est, to: est, reason: 'down', by: 'X', at: at(h) }] });
  assert.equal(placeNow(est, undefined, undefined).machine, 'A');
  assert.equal(placeNow(est, plan, undefined).machine, 'B');
  assert.equal(placeNow(est, plan, moved(1)).machine, 'B');
  assert.equal(placeNow(est, plan, moved(3)).machine, 'C');
});
