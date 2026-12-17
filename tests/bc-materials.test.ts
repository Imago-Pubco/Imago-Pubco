import assert from 'node:assert/strict';
import { test } from 'node:test';
import { costPerM2From, materialSource, mergeBcItems, restoreFromBc } from '../src/modules/estimating/bcMaterials.ts';
import type { Material } from '../src/modules/estimating/types.ts';

const def = { category: 'carton' as const, caliper: '' };
let n = 0;
const id = () => `m${++n}`;
const T1 = '2026-01-01T00:00:00Z';
const T2 = '2026-02-01T00:00:00Z';

test('first import adds BC items, skips blocked ones, and marks them as BC', () => {
  const r = mergeBcItems([], [{ no: 'A1', name: 'SBS 18pt', unitCost: 2 }, { no: 'A2', name: 'Old', unitCost: 1, blocked: true }], def, T1, id);
  assert.equal(r.added, 1);
  assert.equal(r.materials.length, 1);
  assert.equal(materialSource(r.materials[0]), 'bc');
  assert.equal(r.materials[0].bcNo, 'A1');
});

test('portal materials are never touched and read as portal', () => {
  const portal: Material = { id: 'p', code: 'X', name: 'Mine', category: 'carton', caliper: '', costPerM2: 1 };
  const r = mergeBcItems([portal], [{ no: 'A1', name: 'SBS', unitCost: 2 }], def, T1, id);
  assert.equal(materialSource(r.materials[0]), 'portal');
  assert.deepEqual(r.materials[0], portal);
});

test('an unedited BC material follows BC; its cost per m² comes from the sheet size', () => {
  let r = mergeBcItems([], [{ no: 'A1', name: 'SBS', unitCost: 2 }], def, T1, id);
  r.materials[0] = { ...r.materials[0], sheetWidthMm: 1000, sheetHeightMm: 1000, costPerM2: 2 }; // what the edit window does
  r = mergeBcItems(r.materials, [{ no: 'A1', name: 'SBS 2', unitCost: 4 }], def, T2, id);
  assert.equal(r.updated, 1);
  assert.equal(r.materials[0].name, 'SBS 2');
  assert.equal(r.materials[0].costPerM2, 4);
  assert.equal(materialSource(r.materials[0]), 'bc');
});

test('a portal edit is flagged, survives the next import, and can be restored', () => {
  let r = mergeBcItems([], [{ no: 'A1', name: 'SBS', unitCost: 2 }], def, T1, id);
  const edited = { ...r.materials[0], name: 'SBS (my name)' };
  assert.equal(materialSource(edited), 'modified');
  r = mergeBcItems([edited], [{ no: 'A1', name: 'SBS new', unitCost: 3 }], def, T2, id);
  assert.equal(r.keptEdits, 1);
  assert.equal(r.materials[0].name, 'SBS (my name)');
  assert.equal(materialSource(r.materials[0]), 'modified');
  const back = restoreFromBc(r.materials[0]);
  assert.equal(back.name, 'SBS new');
  assert.equal(materialSource(back), 'bc');
});

test('editing the cost per m² away from the BC-derived value counts as a portal edit', () => {
  const r = mergeBcItems([], [{ no: 'A1', name: 'SBS', unitCost: 2 }], def, T1, id);
  const m = { ...r.materials[0], sheetWidthMm: 1000, sheetHeightMm: 1000, costPerM2: 2 };
  assert.equal(materialSource(m), 'bc');
  assert.equal(materialSource({ ...m, costPerM2: 5 }), 'modified');
  assert.equal(costPerM2From(2, {}), undefined);
});

test('sync re-reads the categories already imported, and new items of a category join their siblings', async () => {
  const { syncCategories } = await import('../src/modules/estimating/bcMaterials.ts');
  let r = mergeBcItems([], [{ no: 'A1', name: 'Board', unitCost: 2, category: 'CARTON' }], def, T1, id);
  r.materials[0] = { ...r.materials[0], category: 'rigid' };
  assert.deepEqual(syncCategories([...r.materials, { id: 'p', code: 'X', name: 'Mine', category: 'carton', caliper: '', costPerM2: 1 }]), ['CARTON']);
  r = mergeBcItems(r.materials, [{ no: 'A1', name: 'Board', unitCost: 2, category: 'CARTON' }, { no: 'A3', name: 'Board 2', unitCost: 3, category: 'CARTON' }], def, T2, id);
  assert.equal(r.added, 1);
  assert.equal(r.materials.find((m) => m.bcNo === 'A3')?.category, 'rigid');
});

test('typing a cost per m² on a BC row, even without a sheet size, makes it an Imago-override', () => {
  const r = mergeBcItems([], [{ no: 'A1', name: 'Paper', unitCost: 1 }], def, T1, id);
  assert.equal(materialSource(r.materials[0]), 'bc');
  const typed = { ...r.materials[0], costPerM2: 1 };
  assert.equal(materialSource(typed), 'modified');
  assert.equal(materialSource(restoreFromBc(typed)), 'bc');
});
