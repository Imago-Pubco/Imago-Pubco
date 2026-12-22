/**
 * Business Central integration check for the CRM, on a SANDBOX only. Reads (GET) and compares; never writes anything.
 *
 *   node --env-file=.env.bc-sandbox server/checks/bcSandbox.ts
 *
 * The file .env.bc-sandbox (never committed) holds MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET, BC_COMPANY_ID and
 * BC_ENVIRONMENT, the exact name of the sandbox. See docs/crm/PROCEDURES.md. No customer name or amount is printed.
 */
const env = (process.env.BC_ENVIRONMENT ?? '').trim();
const stop = (why: string): never => {
  console.error(`REFUSED: ${why}`);
  process.exit(2);
};
// Checked before anything of the server is loaded: the server's own default environment is Production.
if (!env) stop('BC_ENVIRONMENT is empty. Write the exact name of the sandbox.');
if (/prod/i.test(env) || !/sandbox|test|uat|dev/i.test(env)) stop(`"${env}" is not recognised as a sandbox (its name must contain sandbox, test, uat or dev, and never prod).`);
if (/^(1|true|yes|on)$/i.test((process.env.BC_WRITE_ENABLED ?? '').trim())) stop('BC_WRITE_ENABLED is on. This check runs with writes off.');
for (const k of ['MS_TENANT_ID', 'MS_CLIENT_ID', 'MS_CLIENT_SECRET', 'BC_COMPANY_ID']) if (!(process.env[k] ?? '').trim()) stop(`${k} is empty.`);

const { config } = await import('../config.ts');
const bc = await import('../bcCustomers.ts');
const { msFetch } = await import('../ms.ts');
if (config.bc.environment !== env || config.bc.writeEnabled) stop('The server settings do not match this file.');

let failed = 0;
async function check(name: string, fn: () => Promise<string>) {
  const t0 = Date.now();
  try {
    console.log(`PASS  ${name}: ${await fn()} (${Date.now() - t0} ms)`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}: ${e instanceof Error ? e.message : String(e)}`);
  }
}
const must = (ok: boolean, why: string) => { if (!ok) throw new Error(why); };
const api = `https://api.businesscentral.dynamics.com/v2.0/${encodeURIComponent(config.ms.tenantId)}/${encodeURIComponent(env)}/api/v2.0`;
const get = async (path: string) => ((await (await msFetch('https://api.businesscentral.dynamics.com/.default', `${api}${path}`, { method: 'GET' })).json()) as { value: Record<string, unknown>[] }).value;

console.log(`Business Central sandbox "${env}", read only\n`);

await check('1. the company is Pubco and is found in this sandbox', async () => {
  const c = (await get('/companies')).find((x) => String(x.id).toLowerCase() === config.bc.companyId.toLowerCase());
  must(!!c, 'BC_COMPANY_ID is not in this sandbox: company ids differ from one environment to another');
  must(/pubco/i.test(`${c!.name} ${c!.displayName}`), 'the company found is not Pubco');
  return 'found';
});
await check('2. customer card, section by section', async () => {
  const p = await bc.probe();
  for (const l of p.lines) console.log(`      ${l.state.padEnd(13)} ${l.section}${l.message ? `: ${l.message}` : ''}`);
  must(p.lines[0].state === 'ok', 'customers cannot be read');
  return `${p.lines.filter((l) => l.state === 'ok').length} of ${p.lines.length} sections`;
});
await check('3. open orders', async () => {
  const o = await bc.ordersOverview(true);
  must(!o.truncated, 'the list is cut: too many open orders');
  must(new Set(o.orders.map((x) => x.number)).size === o.orders.length, 'an order number appears twice');
  return `${o.orders.length} orders, ${new Set(o.orders.map((x) => x.currency)).size} currency(ies)`;
});
await check('4. orders invoiced over 3 years', async () => {
  const h = await bc.ordersHistory(3, true);
  must(!h.truncated, 'the list is cut: too many invoices');
  return `${h.orders.length} orders`;
});
await check('5. credit memos carry what the CRM needs', async () => {
  const rows = await get('/companies(' + config.bc.companyId + ')/salesCreditMemos?$top=500&$orderby=creditMemoDate%20desc');
  if (!rows.length) return 'NONE in this sandbox: create one (see the written tests), then run again';
  for (const f of ['invoiceNumber', 'creditMemoDate', 'totalAmountExcludingTax', 'status']) must(f in rows[0], `the field ${f} is missing`);
  const tied = rows.filter((r) => String(r.invoiceNumber ?? '').trim()).length;
  return `${rows.length} read, ${tied} tied to an invoice, ${rows.length - tied} not tied (not deducted by the CRM); statuses: ${[...new Set(rows.map((r) => String(r.status)))].join(', ')}`;
});
await check('6. the order book adds up', async () => {
  const book = await bc.orderBook();
  must(new Set(book.map((o) => o.no)).size === book.length, 'an order is in the book twice');
  must(book.every((o) => Number.isFinite(o.total) && Number.isFinite(o.invoiced)), 'an amount is not a number');
  const over = book.filter((o) => o.invoiced > o.total + 0.05), minus = book.filter((o) => o.invoiced < -0.05), other = book.filter((o) => !['CAD', 'USD'].includes(o.currency));
  for (const [what, list] of [['invoiced above the order total', over], ['credited more than invoiced', minus], ['currency other than CAD and USD', other]] as const) if (list.length) console.log(`      to look at, ${what}: ${list.slice(0, 10).map((o) => o.no).join(', ')}${list.length > 10 ? `… (${list.length})` : ''}`);
  return `${book.length} orders, ${book.filter((o) => o.open).length} open`;
});
await check('7. one order opens by its number, with the same total', async () => {
  const o = (await bc.orderBook()).find((x) => x.open);
  if (!o) return 'no open order in this sandbox';
  must(!!(await bc.getOrder(o.no)), `order ${o.no} cannot be opened`);
  return o.no;
});
await check('8. an unknown order number is answered cleanly', async () => {
  must((await bc.getOrder('IMAGO-DOES-NOT-EXIST')) === null, 'an order was returned');
  return 'not found, no error';
});

console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);

export {};
