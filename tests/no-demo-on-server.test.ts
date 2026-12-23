/**
 * The browser must never load demo data into the real server: a bulk replace of est.estimates once wiped every estimate when
 * a new browser was opened. Each demo seeder must return at once in API mode, and the server must refuse a bulk replace of
 * the collections that hold people's work.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

for (const [file, fn] of [
  ['src/modules/estimating/stores.ts', 'ensureEstimatingSeeded'],
  ['src/modules/compliance/stores.ts', 'ensureComplianceSeeded'],
  ['src/modules/sales/stores.ts', 'ensureSalesSeeded'],
] as const) {
  test(`${fn} does nothing on the real server`, () => {
    const src = read(file);
    const at = src.indexOf(`export async function ${fn}(`);
    assert.ok(at >= 0, `${fn} not found`);
    const body = src.slice(at, src.indexOf('replaceAll', at));
    assert.match(body, /if \(API_MODE\) return/, `${fn} must return first when API_MODE`);
  });
}

test('the server refuses a bulk replace of the work collections', () => {
  const src = read('server/api.ts');
  for (const c of ['est.estimates', 'wo.orders', 'pur.requisitions', 'sales.quotes']) assert.ok(src.includes(`'${c}'`), c);
  assert.match(src, /bulk_replace_refused/);
});

test('removed documents are kept in the trash', () => {
  const src = read('server/db.ts');
  assert.match(src, /insert into docs_trash[^;]*'delete'/s);
  assert.match(src, /insert into docs_trash[^;]*'replaceAll'/s);
});
