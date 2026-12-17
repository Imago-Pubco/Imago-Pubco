/** Imago must never write to Business Central: no write code, and a hard stop in the HTTP layer. */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { msFetch } from '../server/ms.ts';

const BC = 'https://api.businesscentral.dynamics.com/v2.0/tenant/Production/api/v2.0/companies(1)/salesInvoices';

test('msFetch refuses every non-GET call to Business Central, before any sign-in', async () => {
  for (const method of ['POST', 'PATCH', 'PUT', 'DELETE', 'post', 'Patch']) {
    await assert.rejects(() => msFetch('scope', BC, { method }), (e: { status?: number }) => e.status === 403, method);
  }
});

test('the BC connector files contain no write call', () => {
  for (const file of ['server/bc.ts', 'server/bcCustomers.ts', 'server/bcItems.ts']) {
    const src = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /method:\s*['"](POST|PATCH|PUT|DELETE)['"]/i, `${file} has a write method`);
    assert.doesNotMatch(src, /Microsoft\.NAV|createPurchaseInvoice|createSalesInvoice/, `${file} has a write action`);
  }
});

test('nothing else in server/ talks to Business Central', () => {
  const dir = new URL('../server/', import.meta.url);
  for (const name of readdirSync(dir).filter((n) => n.endsWith('.ts'))) {
    if (name === 'bc.ts' || name === 'bcCustomers.ts' || name === 'bcItems.ts' || name === 'ms.ts') continue;
    const src = readFileSync(new URL(name, dir), 'utf8');
    assert.doesNotMatch(src, /businesscentral\.dynamics\.com/, `${name} calls BC directly`);
    assert.doesNotMatch(src, /createPurchaseInvoice|createSalesInvoice/, `${name} still calls a BC write`);
  }
});
