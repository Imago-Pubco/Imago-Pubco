/**
 * Business Central writes: only from the "Push to BC" buttons. Off unless BC_WRITE_ENABLED=true, never from any other code path.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { diffFields } from '../server/bcDiff.ts';
import { msFetch, msFetchWrite } from '../server/ms.ts';

const BC = 'https://api.businesscentral.dynamics.com/v2.0/tenant/Production/api/v2.0/companies(1)/salesInvoices';
const read = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const serverFiles = () => readdirSync(new URL('../server/', import.meta.url)).filter((n) => n.endsWith('.ts'));

test('msFetch refuses every non-GET call to Business Central, before any sign-in', async () => {
  for (const method of ['POST', 'PATCH', 'PUT', 'DELETE', 'post', 'Patch']) {
    await assert.rejects(() => msFetch('scope', BC, { method }), (e: { status?: number }) => e.status === 403, method);
  }
});

test('msFetchWrite refuses while BC_WRITE_ENABLED is not true (the default)', () => {
  assert.notEqual(process.env.BC_WRITE_ENABLED, 'true');
  assert.throws(() => msFetchWrite('scope', BC, { method: 'POST' }), (e: { status?: number }) => e.status === 403);
});

test('only bcPush.ts may call msFetchWrite', () => {
  for (const name of serverFiles()) {
    if (name === 'ms.ts' || name === 'bcPush.ts') continue;
    assert.doesNotMatch(read(`server/${name}`), /msFetchWrite/, `${name} writes to BC`);
  }
});

test('the BC read connectors contain no write call', () => {
  for (const file of ['server/bc.ts', 'server/bcCustomers.ts', 'server/bcItems.ts']) {
    const src = read(file);
    assert.doesNotMatch(src, /method:\s*['"](POST|PATCH|PUT|DELETE)['"]/i, `${file} has a write method`);
    assert.doesNotMatch(src, /Microsoft\.NAV|createPurchaseInvoice|createSalesInvoice/, `${file} has a write action`);
  }
});

test('nothing else in server/ talks to Business Central', () => {
  for (const name of serverFiles()) {
    if (['bc.ts', 'bcCustomers.ts', 'bcItems.ts', 'bcPush.ts', 'ms.ts'].includes(name)) continue;
    const src = read(`server/${name}`);
    assert.doesNotMatch(src, /businesscentral\.dynamics\.com/, `${name} calls BC directly`);
    assert.doesNotMatch(src, /createPurchaseInvoice|createSalesInvoice/, `${name} still calls a BC write`);
  }
});

test('every push route needs the bc.push right, and applying needs an explicit confirmation', () => {
  const api = read('server/api.ts');
  const at = api.indexOf("'/bc/push/:kind/apply'");
  assert.ok(at > 0);
  const apply = api.slice(at, at + 400);
  assert.match(apply, /can\('bc\.push'\)/);
  assert.match(apply, /confirm !== true/);
  for (const route of ['candidates', 'preview']) {
    const i = api.indexOf(`'/bc/push/:kind/${route}'`);
    assert.ok(i > 0, route);
    assert.match(api.slice(i, i + 200), /can\('bc\.push'\)/, route);
  }
});

test('diffFields lists only the wanted fields that differ', () => {
  assert.deepEqual(diffFields({ displayName: 'A', unitCost: 1 }, { displayName: 'A', unitCost: 1 }), []);
  assert.deepEqual(diffFields({ displayName: 'A', unitCost: 1 }, { displayName: 'B', unitCost: 1 }, { displayName: 'Name' }), [{ field: 'Name', from: 'A', to: 'B' }]);
  assert.deepEqual(diffFields({ unitCost: 1 }, { unitCost: undefined }), [], 'an unset wish leaves BC alone');
  assert.equal(diffFields({ unitCost: 1.00001 }, { unitCost: 1 }).length, 0, 'tiny float noise is not a change');
  assert.equal(diffFields({}, { email: 'a@b.c' })[0]?.from, '—');
});
