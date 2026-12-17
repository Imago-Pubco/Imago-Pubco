import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeBcProducts, productSource, productSyncCategories, restoreProduct } from '../src/modules/estimating/bcProducts.ts';
import type { ProductDef } from '../src/modules/estimating/types.ts';

let n = 0;
const id = () => `p${++n}`;

test('products: import, flag a portal edit, keep it on the next sync, restore it', () => {
  const portal: ProductDef = { id: 'x', code: 'BOX', category: 'c', description: 'Mine', unitCost: 1 };
  let r = mergeBcProducts([portal], [{ no: 'B1', name: 'Carton 12x12', unitCost: 0.5, category: 'PACK' }, { no: 'B2', name: 'Old', unitCost: 1, blocked: true }], 'T1', id);
  assert.equal(r.added, 1);
  assert.equal(productSource(r.products[0]), 'portal');
  assert.equal(productSource(r.products[1]), 'bc');
  assert.deepEqual(productSyncCategories(r.products), ['PACK']);

  const edited = { ...r.products[1], unitCost: 0.9 };
  assert.equal(productSource(edited), 'modified');
  r = mergeBcProducts([portal, edited], [{ no: 'B1', name: 'Carton 12x12', unitCost: 0.6, category: 'PACK' }], 'T2', id);
  assert.equal(r.keptEdits, 1);
  assert.equal(r.products[1].unitCost, 0.9);
  assert.equal(restoreProduct(r.products[1]).unitCost, 0.6);

  const fresh = mergeBcProducts([portal, { ...edited, unitCost: 0.5 }], [{ no: 'B1', name: 'Carton 12x12', unitCost: 0.7, category: 'PACK' }], 'T3', id);
  assert.equal(fresh.updated, 1);
  assert.equal(fresh.products[1].unitCost, 0.7);
});
