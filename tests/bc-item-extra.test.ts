import test from 'node:test';
import assert from 'node:assert/strict';
import { field, itemExtraOf } from '../server/bc.ts';

test('field finds a web-service field whatever its spelling', () => {
  const row = { No: '1000', Reorder_Point: 50, 'Vendor No.': 'V10020', Empty: '' };
  assert.equal(field(row, 'Reorder_Point'), 50);
  assert.equal(field(row, 'ReorderPoint'), 50);
  assert.equal(field(row, 'vendor_no', 'VendorNo'), 'V10020');
  assert.equal(field(row, 'Empty'), undefined);
  assert.equal(field(row, 'Missing'), undefined);
});

test('itemExtraOf reads reorder point, supplier and group, and works the available inventory out', () => {
  const x = itemExtraOf({ No: '1000', Inventory: 120, Qty_on_Sales_Order: 20, Reorder_Point: 50, Vendor_No: 'V10020', Gen_Prod_Posting_Group: 'RAW' });
  assert.deepEqual(x, { inventory: 120, availableInventory: 100, reorderPoint: 50, vendorNo: 'V10020', genProdPostingGroup: 'RAW' });
});

test('itemExtraOf leaves out what the service does not give (no invented zero)', () => {
  const x = itemExtraOf({ No: '1000' });
  assert.equal(x.availableInventory, undefined);
  assert.equal(x.reorderPoint, undefined);
  assert.equal(x.vendorNo, undefined);
  // Inventory but no quantity on sales orders: all of it is available.
  assert.equal(itemExtraOf({ Inventory: '8' }).availableInventory, 8);
});
