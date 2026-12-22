import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bookOf } from '../server/bcCustomers.ts';
import type { InvoiceRef, OverviewOrder } from '../src/modules/sales/orderTypes.ts';

const inv = (number: string, total: number, status = 'Open', date = '2026-11-01') => ({ number, total, status, date }) as InvoiceRef;
const order = (number: string, total: number, invoices: InvoiceRef[], orderDate = '2026-10-01') => ({ number, total, invoices, orderDate, currency: 'CAD', customerNumber: 'C1', customerName: 'A', externalDocumentNumber: 'PO' }) as OverviewOrder;

test('an invoice seen in both readings counts once; drafts never; credit memos are deducted', () => {
  const [o] = bookOf([order('SO1', 1000, [inv('F1', 400)])], [order('SO1', 700, [inv('F1', 400), inv('F2', 300), inv('F3', 50, 'Draft')], '')], [{ invoice: 'F2', total: 100, status: 'Paid' }, { invoice: 'F1', total: 999, status: 'Draft' }, { invoice: '', total: 5, status: 'Open' }]);
  assert.deepEqual([o.total, o.invoiced, o.open], [1000, 600, true]);
});

test('an order BC has closed is what was invoiced; a cancelled invoice and its credit memo come to zero', () => {
  const [o] = bookOf([], [order('SO2', 500, [inv('F1', 500, 'Canceled')], '')], [{ invoice: 'F1', total: 500, status: 'Corrective' }]);
  assert.deepEqual([o.total, o.invoiced, o.open, o.date], [500, 0, false, '2026-11-01']);
});
