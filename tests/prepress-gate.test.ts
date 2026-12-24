import test from 'node:test';
import assert from 'node:assert/strict';
import { newDocket } from '../src/modules/workorders/docket.ts';
import { checksOf, kindOfOp, missingFor, setCheck } from '../src/modules/workorders/prepressGate.ts';
import type { WorkOrder } from '../src/modules/workorders/types.ts';

const wo = (docket?: WorkOrder['docket']) => ({ id: 'w', createdAt: '2027-01-04T09:00:00Z', project: 'Test', customer: 'A', dueDate: '', notes: '', docket }) as unknown as WorkOrder;
const ids = (d: WorkOrder['docket'], label: string) => missingFor(wo(d), { label }).map((c) => c.id);
const tick = (w: WorkOrder, id: string, s: 'todo' | 'done' | 'na' = 'done') => wo(setCheck(w, id, s, 'u1', '24 décembre 2026'));

test('what each operation is', () => {
  const kinds: Record<string, string> = {
    'Prépresse — infographie': 'prepress', 'Prépresse — traitement des fichiers': 'prepress', Outillage: 'tooling', 'Matrice (forme de découpe)': 'tooling',
    'Outillage et découpe': 'diecut', 'Découpe platine': 'diecut', 'Impression HP Indigo': 'print', 'Primer waterbase': 'print', Montage: 'other', 'Montage de feuille': 'other', 'Collage': 'other',
  };
  for (const [label, kind] of Object.entries(kinds)) assert.equal(kindOfOp(label), kind, label);
});

test('each check holds its own operations, and prepress is never held', () => {
  assert.deepEqual(ids(undefined, 'Impression'), ['pdf', 'color', 'pps']);
  assert.deepEqual(ids(undefined, 'Découpe'), ['dieline', 'die', 'pps']);
  assert.deepEqual(ids(undefined, 'Collage'), ['pps']);
  assert.deepEqual(ids(undefined, 'Prépresse — infographie'), []);
  let w = tick(tick(wo(), 'pdf'), 'color');
  assert.deepEqual(ids(w.docket, 'Impression'), ['pps']);
  w = tick(w, 'pps', 'na');
  assert.deepEqual(ids(w.docket, 'Impression'), []);
  assert.deepEqual(ids(w.docket, 'Découpe'), ['dieline', 'die']);
  assert.deepEqual(ids(tick(w, 'pdf', 'todo').docket, 'Impression'), ['pdf']);
});

test('a file made before the checks existed is never held', () => {
  assert.deepEqual(missingFor({ createdAt: '2026-12-24T15:00:00Z' }, { label: 'Impression' }), []);
});

test('work already started or done is not held', () => {
  assert.deepEqual(missingFor(wo(), { label: 'Impression' }, { startedAt: '2026-12-24T10:00:00Z' }), []);
  assert.deepEqual(missingFor(wo(), { label: 'Impression' }, { spentH: 1 }), []);
  assert.deepEqual(missingFor(wo(), { label: 'Impression' }, undefined, true), []);
});

test('a docket made before the die line check gets its line once, and keeps its other lines', () => {
  const old = newDocket(wo());
  old.prepStudio = old.prepStudio.filter((c) => !c.label.startsWith('Die line finale'));
  const one = tick(wo(old), 'dieline');
  assert.equal(one.docket!.prepStudio.length, old.prepStudio.length + 1);
  const two = tick(one, 'dieline', 'na');
  assert.equal(two.docket!.prepStudio.length, one.docket!.prepStudio.length);
  assert.equal(checksOf(two.docket).find((c) => c.id === 'dieline')!.state, 'na');
});
