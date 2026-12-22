/**
 * How much history IMAGO and Business Central hold, to decide which parts of the sales intelligence can start
 * (docs/crm/AI-SALES-INTELLIGENCE.md, section 2). Reads only, and prints counts: no name, no amount.
 *
 *   node --env-file=.env server/checks/historyAudit.ts          IMAGO only
 *   node --env-file=.env server/checks/historyAudit.ts --bc     and five years of BC invoices (GET)
 */
import { pool } from '../db.ts';

const c = await pool.connect();
const show = (name: string, value: string | number) => console.log(`${name.padEnd(58)} ${value}`);
const DAY = 86_400_000;
try {
  // PostgreSQL itself refuses any writing in this transaction.
  await c.query('begin read only');
  const count = async (collection: string, where = 'true') =>
    (await c.query(`select count(*)::int as n from docs where collection = $1 and (${where})`, [collection])).rows[0].n as number;
  const period = async (collection: string, field: string) => {
    const r = (await c.query(`select min(data->>'${field}') as a, max(data->>'${field}') as b from docs where collection = $1 and data->>'${field}' <> ''`, [collection])).rows[0];
    return r.a ? `${String(r.a).slice(0, 10)} to ${String(r.b).slice(0, 10)}` : 'none';
  };

  console.log('IMAGO');
  show('Accounts', await count('est.clients', "coalesce(data->>'archived', '') <> 'true'"));
  show('  with a BC number', await count('est.clients', "coalesce(data->>'archived', '') <> 'true' and data->>'dynamicsNo' <> ''"));
  const requests = await count('sales.requests');
  show('Requests', `${requests} (${await period('sales.requests', 'createdAt')})`);
  show('  linked to an account', await count('sales.requests', "data->>'accountId' is not null"));
  const won = await count('sales.requests', "data->>'commercialStage' = 'won' or data->>'stage' in ('accepted', 'production')");
  const lost = await count('sales.requests', "data->>'commercialStage' = 'lost' or data->>'stage' = 'declined'");
  show('  won / lost', `${won} / ${lost}`);
  show('  lost with a reason', await count('sales.requests', "jsonb_typeof(data->'lost') = 'object'"));
  show('Estimates', `${await count('est.estimates')} (${await period('est.estimates', 'createdAt')})`);
  show('Quotes sent', `${await count('sales.quotes')} (${await period('sales.quotes', 'sentAt')})`);
  show('  opened by the customer', await count('sales.quotes', "data->>'viewedAt' is not null"));
  show('  accepted or declined', await count('sales.quotes', "data->>'status' in ('accepted', 'declined')"));
  show('  with a copy of the costs', await count('crm.quoteCosts'));
  show('Production files / with their BC order', `${await count('wo.orders')} / ${await count('wo.orders', "jsonb_typeof(data->'bcOrder') = 'object'")}`);
  show('HubSpot contacts copied / with a last contact date', `${await count('hubspotLeads')} / ${await count('hubspotLeads', "data->>'lastContacted' is not null")}`);
  show('Weekly copies of the pipeline', await count('crm.snapshots'));
  show('AI calls logged', await count('ai.calls'));
  show('Win model: 200 won and 200 lost needed', won >= 200 && lost >= 200 ? 'enough to try' : 'not yet');

  if (process.argv.includes('--bc')) {
    const { ordersHistory } = await import('../bcCustomers.ts');
    const h = await ordersHistory(5);
    const dates = new Map<string, number[]>();
    for (const o of h.orders) {
      const first = o.invoices.map((i) => i.date).filter(Boolean).sort()[0];
      if (o.customerNumber && first) dates.set(o.customerNumber, [...(dates.get(o.customerNumber) ?? []), Date.parse(first)]);
    }
    const all = [...dates.values()];
    const silent = (d: number[]) => (Date.now() - Math.max(...d)) / DAY;
    console.log(`\nBusiness Central (${h.environment}), invoices since ${h.since}`);
    show('Orders invoiced', `${h.orders.length}${h.truncated ? ' (limit reached: there are more)' : ''}`);
    show('Customers who bought', all.length);
    show('  4 orders or more (a rhythm can be calculated)', all.filter((d) => d.length >= 4).length);
    show('  13 orders or more (a reorder model can be checked)', all.filter((d) => d.length >= 13).length);
    show('  no invoice for 12 months or more', all.filter((d) => silent(d) >= 365).length);
    show('Reorder model: 100 customers with 13 orders needed', all.filter((d) => d.length >= 13).length >= 100 ? 'enough to try' : 'not yet');
  }
} finally {
  await c.query('rollback').catch(() => undefined);
  c.release();
  await pool.end();
}
process.exit(0);
