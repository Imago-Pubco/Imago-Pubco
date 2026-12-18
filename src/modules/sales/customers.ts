/**
 * Access to the Business Central customers. READ ONLY: this file has no function that creates, changes or deletes anything.
 * With the server (API mode) the data comes live from Business Central; with `npm run dev` it is fictional demo data.
 */
import { useEffect, useState } from 'react';
import { API_MODE, api, collection } from '@/data/db';
import type { CustomerCard, CustomerRow, SalesRep, DocDetail, DocRow, DocType, InvoiceLite, ProbeResult, Rec, Section } from './customerTypes';
import type { Lead } from './leadTypes';

const PAGE = 50;

/* ---------- demo data (browser mode only) ---------- */

const ok = <T,>(data: T): Section<T> => ({ state: 'ok', data });
const DEMO: { row: CustomerRow; standard: Rec; extra: Partial<CustomerCard> }[] = [
  {
    row: { id: 'd1', number: 'C00010', name: 'Maison Élégance Cosmétiques', city: 'Montréal', province: 'QC', country: 'CA', phone: '514 555-0142', email: 'achats@elegance.example', currency: 'CAD', balanceDue: 18420.5, blocked: '', salesperson: 'JT' },
    standard: { number: 'C00010', displayName: 'Maison Élégance Cosmétiques', type: 'Company', addressLine1: '1200 rue Sherbrooke O.', city: 'Montréal', state: 'QC', country: 'CA', postalCode: 'H3G 1H5', phoneNumber: '514 555-0142', email: 'achats@elegance.example', website: 'https://elegance.example', salespersonCode: 'JT', taxRegistrationNumber: '123456789 RT0001', taxLiable: true, creditLimit: 50000, balanceDue: 18420.5, blocked: '', lastModifiedDateTime: '2026-11-18T14:02:00Z' },
    extra: {
      paymentTerms: ok({ code: 'NET30', displayName: 'Net 30 jours', dueDateCalculation: '30D', discountPercent: 0 }),
      currency: ok({ code: 'CAD', displayName: 'Dollar canadien', symbol: '$' }),
      paymentMethod: ok({ code: 'EFT', displayName: 'Virement' }),
      shipmentMethod: ok({ code: 'FOB-MTL', displayName: 'FAB Montréal' }),
      financial: ok({ balance: 18420.5, totalSalesExcludingTax: 212400, overdueAmounts: 3200, creditLimit: 50000 }),
      contacts: ok([
        { number: 'CT000112', displayName: 'Julie Tremblay', type: 'Person', email: 'julie@elegance.example', phoneNumber: '514 555-0143', jobTitle: 'Directrice des achats' },
        { number: 'CT000113', displayName: 'Marc Lavoie', type: 'Person', email: 'marc@elegance.example', phoneNumber: '514 555-0144', jobTitle: 'Contrôleur' },
      ]),
      card: ok({ No: 'C00010', Name: 'Maison Élégance Cosmétiques', Pubco_Segment: 'Cosmétiques', Pubco_Packaging_Contact: 'Julie Tremblay', Pubco_FSC_Required: true, Pubco_Annual_Volume: 480000 }),
      shipTo: ok([
        { Code: 'ENTREPOT', Name: 'Entrepôt Laval', Address: '4100 boul. Industriel', City: 'Laval', County: 'QC', Post_Code: 'H7L 4S3', Contact: 'Réception' },
        { Code: 'BOUTIQUE', Name: 'Boutique Vieux-Montréal', Address: '88 rue Saint-Paul E.', City: 'Montréal', County: 'QC', Post_Code: 'H2Y 1G6', Contact: 'Gérante' },
      ]),
    },
  },
  {
    row: { id: 'd2', number: 'C00024', name: 'Distribution Nordet', city: 'Québec', province: 'QC', country: 'CA', phone: '418 555-0110', email: 'marc@nordet.example', currency: 'CAD', balanceDue: 0, blocked: '', salesperson: 'MG' },
    standard: { number: 'C00024', displayName: 'Distribution Nordet', type: 'Company', addressLine1: '55 rue des Entrepreneurs', city: 'Québec', state: 'QC', country: 'CA', postalCode: 'G1P 4C8', phoneNumber: '418 555-0110', email: 'marc@nordet.example', salespersonCode: 'MG', taxLiable: true, creditLimit: 25000, balanceDue: 0, blocked: '', lastModifiedDateTime: '2026-10-02T09:15:00Z' },
    extra: {
      paymentTerms: ok({ code: 'NET45', displayName: 'Net 45 jours', dueDateCalculation: '45D', discountPercent: 0 }),
      currency: ok({ code: 'CAD', displayName: 'Dollar canadien', symbol: '$' }),
      financial: ok({ balance: 0, totalSalesExcludingTax: 88100, overdueAmounts: 0, creditLimit: 25000 }),
      contacts: ok([{ number: 'CT000201', displayName: 'Marc Gagnon', type: 'Person', email: 'marc@nordet.example', phoneNumber: '418 555-0111', jobTitle: 'Acheteur' }]),
      // Shows what the screen says when a section cannot be read.
      shipTo: { state: 'forbidden', http: 403, message: 'The permission set does not allow reading table "Ship-to Address" (222).' },
    },
  },
  {
    row: { id: 'd3', number: 'C00031', name: 'Great Lakes Retail Co.', city: 'Toronto', province: 'ON', country: 'CA', phone: '416 555-0188', email: 'emma@greatlakes.example', currency: 'USD', balanceDue: 6150, blocked: 'Ship', salesperson: 'JT' },
    standard: { number: 'C00031', displayName: 'Great Lakes Retail Co.', type: 'Company', addressLine1: '200 Bay Street', city: 'Toronto', state: 'ON', country: 'CA', postalCode: 'M5J 2J2', phoneNumber: '416 555-0188', email: 'emma@greatlakes.example', salespersonCode: 'JT', taxLiable: false, creditLimit: 15000, balanceDue: 6150, blocked: 'Ship', lastModifiedDateTime: '2026-09-21T16:40:00Z' },
    extra: {
      paymentTerms: ok({ code: 'NET30', displayName: 'Net 30 jours', dueDateCalculation: '30D', discountPercent: 0 }),
      currency: ok({ code: 'USD', displayName: 'Dollar américain', symbol: '$' }),
      financial: ok({ balance: 6150, totalSalesExcludingTax: 41200, overdueAmounts: 6150, creditLimit: 15000 }),
      contacts: ok([{ number: 'CT000305', displayName: 'Emma Wilson', type: 'Person', email: 'emma@greatlakes.example', phoneNumber: '416 555-0189', jobTitle: 'Buyer' }]),
    },
  },
];

/** The extra columns of the BC Customer List (served by the optional OData list service). */
const LIST_EXTRA: Record<string, Partial<CustomerRow>> = {
  C00010: { responsibilityCenter: '', locationCode: 'MTL', contact: 'Julie Tremblay', overdue: 3200, sales: 212400, payments: 193979.5 },
  C00024: { responsibilityCenter: '', locationCode: 'MTL', contact: 'Marc Gagnon', overdue: 0, sales: 88100, payments: 88100 },
  C00031: { responsibilityCenter: 'ONT', locationCode: 'MTL', contact: 'Emma Wilson', overdue: 6150, sales: 41200, payments: 35050 },
};

/** Demo invoices, built so the totals match the finance block of each customer (same balance, same overdue amount, same sales). */
function demoInvoices(no: string): InvoiceLite[] {
  const add = (d: string, days: number) => {
    const x = new Date(`${d}T12:00:00`);
    x.setDate(x.getDate() + days);
    return x.toISOString().slice(0, 10);
  };
  // [invoice date, amount before tax, amount still to pay or null when paid]
  const spec: Record<string, { cur: string; days: number; tax: number; rows: [string, number, number | null][] }> = {
    C00010: {
      cur: 'CAD', days: 30, tax: 0.14975,
      rows: [
        ['2025-12-08', 11200, null], ['2026-01-14', 9800, null], ['2026-02-10', 12400, null], ['2026-02-26', 8600, null], ['2026-03-18', 14100, null], ['2026-04-09', 10900, null],
        ['2026-04-28', 13700, null], ['2026-05-20', 12200, null], ['2026-06-11', 15300, null], ['2026-06-30', 11800, null], ['2026-07-22', 16900, null], ['2026-08-13', 13400, null],
        ['2026-09-03', 14800, null], ['2026-09-24', 12600, null], ['2026-10-15', 18300, 3200], ['2026-11-12', 9600, 9220.5], ['2026-11-30', 6800, 6000],
      ],
    },
    C00024: {
      cur: 'CAD', days: 45, tax: 0.14975,
      rows: [['2026-02-05', 8200, null], ['2026-03-12', 9100, null], ['2026-04-16', 10400, null], ['2026-05-21', 7800, null], ['2026-06-25', 11200, null], ['2026-07-30', 9700, null], ['2026-09-03', 10900, null], ['2026-10-08', 12300, null], ['2026-11-05', 8500, null]],
    },
    C00031: { cur: 'USD', days: 30, tax: 0, rows: [['2026-06-04', 9800, null], ['2026-07-16', 11400, null], ['2026-08-20', 10200, null], ['2026-09-17', 9800, 6150]] },
  };
  const s = spec[no];
  if (!s) return [];
  return s.rows.map(([date, total, rest], i) => ({
    number: `FV-${no.slice(-3)}-${String(i + 1).padStart(3, '0')}`,
    invoiceDate: date,
    dueDate: add(date, s.days),
    total,
    totalIncl: Math.round(total * (1 + s.tax) * 100) / 100,
    remaining: rest ?? 0,
    status: rest ? 'Open' : 'Paid',
    currency: s.cur,
  }));
}

const demoCard =(d: (typeof DEMO)[number]): CustomerCard => ({
  environment: 'Démonstration',
  dedicatedApp: true,
  standard: ok(d.standard),
  currency: d.extra.currency ?? ok(null),
  paymentTerms: d.extra.paymentTerms ?? ok(null),
  paymentMethod: d.extra.paymentMethod ?? ok(null),
  shipmentMethod: d.extra.shipmentMethod ?? ok(null),
  financial: d.extra.financial ?? ok(null),
  contacts: d.extra.contacts ?? ok([]),
  history: ok(
    d.row.number === 'C00010' ? { quotes: 2, orders: 3, invoices: 17, creditMemos: 1, shipments: 25 } : d.row.number === 'C00024' ? { quotes: 0, orders: 1, invoices: 9, creditMemos: 0, shipments: 12 } : { quotes: 1, orders: 0, invoices: 4, creditMemos: 0, shipments: 5 },
  ),
  invoices: ok(demoInvoices(d.row.number)),
  card: d.extra.card ?? { state: 'notConfigured', message: 'BC_ODATA_CUSTOMER_CARD' },
  shipTo: d.extra.shipTo ?? { state: 'notConfigured', message: 'BC_ODATA_SHIPTO' },
  contactsOData: { state: 'notConfigured', message: 'BC_ODATA_CONTACTS' },
});

/* ---------- dev server only: the same read-only calls, made by the local dev server with the credentials of .env.local ---------- */

let devLive: Promise<boolean> | null = null;
/** True when `npm run dev` found the Business Central credentials in `.env.local` (git-ignored): the customers are then the real ones, still read only. */
export function devBcLive(): Promise<boolean> {
  devLive ??=
    import.meta.env.DEV && !API_MODE
      ? fetch('/__dev-bc/status')
          .then((r) => (r.ok ? r.json() : { configured: false }))
          .then((j: { configured?: boolean; environment?: string }) => {
            if (j.configured) {
              IS_DEMO = false;
              BC_LIVE_ENV = j.environment || 'Production';
            }
            return !!j.configured;
          })
          .catch(() => false)
      : Promise.resolve(false);
  return devLive;
}
export async function devGet<T>(path: string): Promise<T> {
  const r = await fetch(`/__dev-bc${path}`);
  if (!r.ok) {
    const j = (await r.json().catch(() => ({}))) as { error?: string };
    throw Object.assign(new Error(j.error || `HTTP ${r.status}`), { status: r.status });
  }
  return r.json() as Promise<T>;
}

/* ---------- read-only access ---------- */

/** Search by number or name. `skip` pages through the results. */
/** Pubco representatives (Ventes → Clients filter); `code` is the BC salesperson code. */
export const salesReps = collection<SalesRep>('sales.reps');

/** The salesperson codes used on BC customers, with their number of customers. */
export async function customerSalespeople(): Promise<{ code: string; customers: number }[]> {
  if (API_MODE) return api('/bc/customers/salespeople');
  const m = new Map<string, number>();
  for (const d of DEMO) if (d.row.salesperson) m.set(d.row.salesperson, (m.get(d.row.salesperson) ?? 0) + 1);
  return [...m].map(([code, customers]) => ({ code, customers }));
}

export async function listCustomers(q: string, skip = 0, rep = ''): Promise<{ rows: CustomerRow[]; hasMore: boolean }> {
  const params = new URLSearchParams({ q, skip: String(skip), top: String(PAGE), ...(rep ? { rep } : {}) });
  if (API_MODE) return api(`/bc/customers?${params}`);
  if (await devBcLive()) return devGet(`/customers?${params}`);
  const s = q.trim().toLowerCase();
  const rows = DEMO.map((d) => ({ ...d.row, ...LIST_EXTRA[d.row.number] })).filter((r) => (!s || r.number.toLowerCase().startsWith(s) || r.name.toLowerCase().includes(s)) && (!rep || r.salesperson === (rep === '__none' ? '' : rep)));
  return { rows: rows.slice(skip, skip + PAGE), hasMore: rows.length > skip + PAGE };
}

type Activity = Pick<CustomerCard, 'history' | 'invoices'>;

/** Answers kept a minute in the browser: reopening a customer, or opening one prefetched on hover, is instant. */
const MEMO_MS = 60_000;
const memo = new Map<string, { at: number; p: Promise<unknown> }>();
function remember<T>(key: string, fresh: boolean, load: () => Promise<T>): Promise<T> {
  const m = memo.get(key);
  if (!fresh && m && Date.now() - m.at < MEMO_MS) return m.p as Promise<T>;
  const p = load();
  memo.set(key, { at: Date.now(), p });
  p.catch(() => { if (memo.get(key)?.p === p) memo.delete(key); });
  return p;
}

/**
 * The customer's card. On the server it comes without its sales (they are read apart, see getCustomerActivity), so it
 * shows first; elsewhere (demo, dev) it is whole.
 */
export function getCustomer(number: string, fresh = false): Promise<CustomerCard | null> {
  return remember(`card:${number.toLowerCase()}`, fresh, () => readCustomer(number, API_MODE ? '?part=base' : ''));
}

/** The customer's sales: history counts and five years of invoices (slow in BC). */
export function getCustomerActivity(number: string, fresh = false): Promise<Activity> {
  return remember(`activity:${number.toLowerCase()}`, fresh, async () => {
    if (API_MODE) return api<Activity>(`/bc/customers/${encodeURIComponent(number)}/activity${fresh ? '?fresh=1' : ''}`);
    const c = await readCustomer(number, '');
    return { history: c?.history ?? { state: 'notFound' }, invoices: c?.invoices ?? { state: 'notFound' } };
  });
}

/** Starts reading a customer (pointer over its row in the list), so the card is ready, or nearly, when it opens. */
export function prefetchCustomer(number: string) {
  getCustomer(number).catch(() => undefined);
  getCustomerActivity(number).catch(() => undefined);
}

/** The card first, then its sales filled in when they arrive. `reload` > 0 reads again (after a change). */
export function useCustomerCard(no: string, reload = 0) {
  const [card, setCard] = useState<CustomerCard | null | undefined>(undefined);
  const [err, setErr] = useState('');
  useEffect(() => {
    let live = true;
    const fresh = reload > 0;
    if (!fresh) setCard(undefined);
    setErr('');
    const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
    getCustomer(no, fresh).then((c) => {
      if (!live) return;
      setCard(c);
      if (!c || (c.invoices.state !== 'loading' && c.history.state !== 'loading')) return;
      getCustomerActivity(no, fresh).then(
        (a) => live && setCard((x) => (x ? { ...x, ...a } : x)),
        (e) => live && setCard((x) => (x ? { ...x, history: { state: 'error', message: msg(e) }, invoices: { state: 'error', message: msg(e) } } : x)),
      );
    }, (e) => live && setErr(msg(e)));
    return () => { live = false; };
  }, [no, reload]);
  return { card, err };
}

async function readCustomer(number: string, query: string): Promise<CustomerCard | null> {
  if (API_MODE) {
    try {
      return await api<CustomerCard>(`/bc/customers/${encodeURIComponent(number)}${query}`);
    } catch (e) {
      if ((e as { status?: number }).status === 404) return null;
      throw e;
    }
  }
  if (await devBcLive()) {
    try {
      return await devGet<CustomerCard>(`/customers/${encodeURIComponent(number)}`);
    } catch (e) {
      if ((e as { status?: number }).status === 404) return null;
      throw e;
    }
  }
  const d = DEMO.find((x) => x.row.number.toLowerCase() === number.toLowerCase());
  return d ? demoCard(d) : null;
}

/** For the administrator: what the connection can and cannot read. */
export async function probeCustomers(): Promise<ProbeResult> {
  if (API_MODE) return api('/bc/customers/probe');
  if (await devBcLive()) return devGet('/customers/probe');
  const c = demoCard(DEMO[1]);
  return {
    environment: 'Démonstration',
    dedicatedApp: true,
    customer: 'C00024 — Distribution Nordet',
    lines: [
      { section: 'API v2.0 · customers', state: 'ok', fields: Object.keys(DEMO[1].standard).length },
      { section: 'API v2.0 · customerFinancialDetails', state: 'ok', fields: 4 },
      { section: 'API v2.0 · contacts', state: 'ok', fields: 5 },
      { section: 'OData · fiche client (champs personnalisés)', state: c.card.state, message: c.card.message },
      { section: 'OData · adresses de livraison', state: c.shipTo.state, http: c.shipTo.http, message: c.shipTo.message },
    ],
  };
}

/** True while the customers shown are the fictional ones (false on the server, and on the dev server once it holds the Business Central credentials). */
export let IS_DEMO = !API_MODE;
/** The Business Central environment the dev server reads from, once it is connected (empty otherwise). */
export let BC_LIVE_ENV = '';

/* ---------- click-through from the card: documents, HubSpot contacts (server only) ---------- */

const needServer = () => new Error('Disponible avec le serveur Imago (Business Central). / Available with the Imago server (Business Central).');
const cu = (no: string) => `/bc/customers/${encodeURIComponent(no)}`;

export async function listDocuments(no: string, type: DocType): Promise<DocRow[]> {
  if (!API_MODE) throw needServer();
  return api<DocRow[]>(`${cu(no)}/documents/${type}`);
}
export async function getDocument(no: string, type: DocType, docNo: string): Promise<DocDetail> {
  if (!API_MODE) throw needServer();
  return api<DocDetail>(`${cu(no)}/documents/${type}/${encodeURIComponent(docNo)}`);
}

export async function hubspotContactsFor(no: string, domain: string, company: string): Promise<{ imported: boolean; rows: Lead[] }> {
  if (!API_MODE) throw needServer();
  return api(`${cu(no)}/contacts/hubspot?domain=${encodeURIComponent(domain)}&company=${encodeURIComponent(company)}`);
}
