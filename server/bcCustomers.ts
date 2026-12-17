/**
 * Business Central customers, STRICTLY READ-ONLY.
 *
 * Every call goes through `bcGet()` below, which can only send a GET. Nothing in this file creates, changes or deletes data in
 * Business Central, and the Imago routes that use it are GET routes only.
 *
 * What a customer card is made of, and where each part comes from:
 *   - API v2.0 `customers`            standard card fields (+ currency, payment terms, shipment and payment method)
 *   - API v2.0 `customerFinancialDetails`   balances, overdue amounts, sales to date
 *   - API v2.0 `contacts`             contacts of the customer (when the API exposes them)
 *   - OData web services (optional)   page fields that the standard API does not have: Pubco's custom fields, ship-to addresses, ...
 *                                      They need web services published in BC, named in BC_ODATA_CUSTOMER_CARD / _SHIPTO / _CONTACTS.
 *
 * Each section is read on its own and reports how it went (ok / forbidden / not found / not configured), so the screen and the
 * diagnostic can say exactly what the current connection can and cannot see.
 */
import { config } from './config.ts';
import { HttpError, msFetch, type MsAuth } from './ms.ts';
import { blockedValue, DOC_HAS_PDF, DOC_TYPES, type CustomerCard, type CustomerRow, type DocDetail, type DocRow, type DocType, type InvoiceLite, type ProbeLine, type ProbeResult, type Rec, type Section, type SectionState } from '../src/modules/sales/customerTypes.ts';

const SCOPE = 'https://api.businesscentral.dynamics.com/.default';

/** The dedicated read-only app when configured, otherwise the main app. */
function auth(): MsAuth {
  const c = config.bc.customers;
  return c.clientId && c.clientSecret ? { tenantId: config.ms.tenantId, clientId: c.clientId, clientSecret: c.clientSecret } : config.ms;
}
export const usesDedicatedApp = () => !!(config.bc.customers.clientId && config.bc.customers.clientSecret);

const base = () => `https://api.businesscentral.dynamics.com/v2.0/${encodeURIComponent(config.ms.tenantId)}/${encodeURIComponent(config.bc.environment)}`;
const apiRoot = () => `${base()}/api/v2.0/companies(${config.bc.companyId})`;
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;

/** The only way this file talks to Business Central. GET only: there is no function here that can write. */
async function bcGet<T>(url: string): Promise<T> {
  return (await msFetch(SCOPE, url, { method: 'GET' }, auth())).json() as Promise<T>;
}

export function assertCustomers() {
  if (!config.bc.enabled) throw new HttpError(503, 'Business Central is not configured on the server (.env).');
}

/* ---------- list ---------- */

interface RawCustomer {
  id: string;
  number: string;
  displayName: string;
  city?: string;
  state?: string;
  country?: string;
  phoneNumber?: string;
  email?: string;
  currencyCode?: string;
  balanceDue?: number;
  blocked?: string;
  [k: string]: unknown;
}
const toRow = (c: RawCustomer): CustomerRow => ({
  id: c.id,
  number: c.number,
  name: c.displayName,
  city: c.city ?? '',
  province: c.state ?? '',
  country: c.country ?? '',
  phone: c.phoneNumber ?? '',
  email: c.email ?? '',
  currency: c.currencyCode || config.bc.localCurrency,
  balanceDue: typeof c.balanceDue === 'number' ? c.balanceDue : null,
  blocked: blockedValue(c.blocked),
});

/**
 * Search by number (starts with) or name (contains). Business Central's filters match letter case exactly, so "royal"
 * would miss "Royal Canadian Mint": the text is tried as typed, in lower case, in upper case and with each word
 * capitalised. BC's page web services refuse "or" between two different fields ("The 'OR' operator is not supported on
 * distinct fields"), so each clause is its own request, run in parallel, and the results are merged.
 */
function caseVariants(s: string): string[] {
  const title = s.toLowerCase().replace(/(^|[\s\-'’.(])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase());
  return [...new Set([s, s.toLowerCase(), s.toUpperCase(), title])];
}
const searchClauses = (s: string, field: string, numberField: string) =>
  caseVariants(s).flatMap((v) => [`startswith(${numberField},${lit(v)})`, `contains(${field},${lit(v)})`]);

/** Runs one request per clause, then merges: no duplicates, ordered by number, then the page asked for. */
async function searchMerged<T>(s: string, field: string, numberField: string, skip: number, top: number, get: (filter: string, top: number) => Promise<T[]>, key: (r: T) => string): Promise<{ rows: T[]; hasMore: boolean }> {
  const want = Math.min(skip + top + 1, 1000);
  const lists = await Promise.all(searchClauses(s, field, numberField).map((c) => get(c, want)));
  const byKey = new Map<string, T>();
  for (const r of lists.flat()) if (!byKey.has(key(r))) byKey.set(key(r), r);
  const all = [...byKey.values()].sort((a, b) => key(a).localeCompare(key(b), undefined, { numeric: true }));
  return { rows: all.slice(skip, skip + top), hasMore: all.length > skip + top };
}

export async function listCustomers(q: string, skip: number, top: number): Promise<{ rows: CustomerRow[]; hasMore: boolean }> {
  assertCustomers();
  const svc = config.bc.customers.odataList;
  if (svc) {
    // Same columns as the Customer List page in BC.
    const s = q.trim();
    const root = `${await odataRoot()}/${encodeURIComponent(svc)}`;
    const page = s
      ? await searchMerged<Rec>(s, 'Name', 'No', skip, top, async (filter, n) => (await bcGet<{ value: Rec[] }>(`${root}?$orderby=No&$top=${n}&$filter=${encodeURIComponent(filter)}`)).value, (c) => String(c.No ?? ''))
      : await (async () => { const v = (await bcGet<{ value: Rec[] }>(`${root}?$orderby=No&$top=${top + 1}&$skip=${skip}`)).value; return { rows: v.slice(0, top), hasMore: v.length > top }; })();
    const num = (v: unknown) => (typeof v === 'number' ? v : null);
    const text = (v: unknown) => (typeof v === 'string' ? v : '');
    const rows = page.rows.map((c): CustomerRow => ({
      id: text(c.No), number: text(c.No), name: text(c.Name), city: text(c.City), province: text(c.County), country: text(c.Country_Region_Code),
      phone: text(c.Phone_No), email: text(c.E_Mail), currency: text(c.Currency_Code) || config.bc.localCurrency, blocked: blockedValue(c.Blocked),
      balanceDue: num(c.Balance_LCY), responsibilityCenter: text(c.Responsibility_Center), locationCode: text(c.Location_Code), contact: text(c.Contact),
      overdue: num(c.Balance_Due_LCY), sales: num(c.Sales_LCY), payments: num(c.Payments_LCY),
    }));
    return { rows, hasMore: page.hasMore };
  }
  const s = q.trim();
  if (s) {
    const page = await searchMerged<RawCustomer>(s, 'displayName', 'number', skip, top, async (filter, n) => (await bcGet<{ value: RawCustomer[] }>(`${apiRoot()}/customers?$orderby=number&$top=${n}&$filter=${encodeURIComponent(filter)}`)).value, (c) => c.number);
    return { rows: page.rows.map(toRow), hasMore: page.hasMore };
  }
  const r = await bcGet<{ value: RawCustomer[] }>(`${apiRoot()}/customers?$orderby=number&$top=${top + 1}&$skip=${skip}`);
  return { rows: r.value.slice(0, top).map(toRow), hasMore: r.value.length > top };
}

/* ---------- card ---------- */

/** Runs one read; a refusal never breaks the other sections. */
async function section<T>(fn: () => Promise<T>): Promise<Section<T>> {
  try {
    return { state: 'ok', data: await fn() };
  } catch (e) {
    if (e instanceof HttpError) {
      const state: SectionState = e.status === 401 || e.status === 403 ? 'forbidden' : e.status === 404 ? 'notFound' : 'error';
      return { state, http: e.status, message: e.message };
    }
    return { state: 'error', message: e instanceof Error ? e.message : String(e) };
  }
}
const notConfigured = (what: string): Section<never> => ({ state: 'notConfigured', message: what });

/** OData V4 web service of a company page. Needs the company *name*, found once from its id. */
let companyName: string | undefined;
async function odataRoot() {
  if (!companyName) {
    const r = await bcGet<{ value: { id: string; name: string }[] }>(`${base()}/api/v2.0/companies`);
    companyName = r.value.find((c) => c.id.toLowerCase() === config.bc.companyId.toLowerCase())?.name;
    if (!companyName) throw new HttpError(404, 'Company not found for BC_COMPANY_ID');
  }
  return `${base()}/ODataV4/Company('${encodeURIComponent(companyName).replace(/'/g, "''")}')`;
}
async function odataList(service: string, filter: string): Promise<Rec[]> {
  const url = `${await odataRoot()}/${encodeURIComponent(service)}?$filter=${encodeURIComponent(filter)}`;
  return (await bcGet<{ value: Rec[] }>(url)).value;
}

/** Every row of a published web service, following the paging links. GET only. */
export async function odataListAll(service: string, max = 50000): Promise<Record<string, unknown>[]> {
  assertCustomers();
  const out: Record<string, unknown>[] = [];
  let next: string | undefined = `${await odataRoot()}/${encodeURIComponent(service)}`;
  while (next && out.length < max) {
    const page: { value: Record<string, unknown>[]; '@odata.nextLink'?: string } = await bcGet(next);
    out.push(...page.value);
    next = page['@odata.nextLink'];
  }
  return out;
}

/** The rows of a published web service that match an OData filter. GET only. */
export async function odataFind(service: string, filter: string): Promise<Record<string, unknown>[]> {
  assertCustomers();
  return odataList(service, filter) as Promise<Record<string, unknown>[]>;
}

export async function getCustomer(number: string): Promise<CustomerCard | null> {
  assertCustomers();
  const std = await section(async () => {
    const r = await bcGet<{ value: Rec[] }>(`${apiRoot()}/customers?$filter=${encodeURIComponent(`number eq ${lit(number.trim())}`)}`);
    if (!r.value[0]) throw new HttpError(404, 'Customer not found');
    return r.value[0];
  });
  if (std.state === 'notFound') return null;
  const c = std.data ?? {};
  const id = String(c.id ?? '');
  const byId = (path: string, key: unknown) =>
    section(async () => {
      if (!key || key === '00000000-0000-0000-0000-000000000000') return null;
      return bcGet<Rec>(`${apiRoot()}/${path}(${String(key)})`);
    });
  const cfg = config.bc.customers;
  // Counts only (ids, capped at 500): the tiles of the BC "Sell-to Customer Sales History" panel.
  const count = async (entity: string) =>
    (await bcGet<{ value: unknown[] }>(`${apiRoot()}/${entity}?$select=id&$top=500&$filter=${encodeURIComponent(`customerNumber eq ${lit(number.trim())}`)}`)).value.length;
  const history = section(async () => {
    const [quotes, orders, invoices, creditMemos, shipments] = await Promise.all(['salesQuotes', 'salesOrders', 'salesInvoices', 'salesCreditMemos', 'salesShipments'].map(count));
    return { quotes, orders, invoices, creditMemos, shipments };
  });
  // Latest invoices, only the few fields the dashboard needs.
  const invoices = section(async (): Promise<InvoiceLite[]> => {
    const q = `$select=number,invoiceDate,dueDate,totalAmountExcludingTax,totalAmountIncludingTax,remainingAmount,status,currencyCode&$orderby=invoiceDate desc&$top=500&$filter=${encodeURIComponent(`customerNumber eq ${lit(number.trim())}`)}`;
    const r = await bcGet<{ value: Rec[] }>(`${apiRoot()}/salesInvoices?${q}`);
    const n = (v: unknown) => (typeof v === 'number' ? v : 0);
    const s = (v: unknown) => (typeof v === 'string' ? v : '');
    return r.value.map((i) => ({
      number: s(i.number), invoiceDate: s(i.invoiceDate), dueDate: s(i.dueDate), total: n(i.totalAmountExcludingTax), totalIncl: n(i.totalAmountIncludingTax),
      remaining: n(i.remainingAmount), status: s(i.status), currency: s(i.currencyCode) || config.bc.localCurrency,
    }));
  });
  const [currency, paymentTerms, paymentMethod, shipmentMethod, financial, contacts, card, shipTo, contactsOData, hist, invs] = await Promise.all([
    byId('currencies', c.currencyId),
    byId('paymentTerms', c.paymentTermsId),
    byId('paymentMethods', c.paymentMethodId),
    byId('shipmentMethods', c.shipmentMethodId),
    section(async () => (id ? bcGet<Rec>(`${apiRoot()}/customerFinancialDetails(${id})`) : null)),
    section(async () => (await bcGet<{ value: Rec[] }>(`${apiRoot()}/contacts?$filter=${encodeURIComponent(`companyNumber eq ${lit(number.trim())}`)}`)).value),
    cfg.odataCard ? section(async () => (await odataList(cfg.odataCard, `No eq ${lit(number.trim())}`))[0] ?? null) : Promise.resolve(notConfigured('BC_ODATA_CUSTOMER_CARD')),
    cfg.odataShipTo ? section(() => odataList(cfg.odataShipTo, `Customer_No eq ${lit(number.trim())}`)) : Promise.resolve(notConfigured('BC_ODATA_SHIPTO')),
    cfg.odataContacts ? section(() => odataList(cfg.odataContacts, `Company_No eq ${lit(number.trim())}`)) : Promise.resolve(notConfigured('BC_ODATA_CONTACTS')),
    history,
    invoices,
  ]);
  return {
    environment: config.bc.environment,
    dedicatedApp: usesDedicatedApp(),
    standard: std,
    currency,
    paymentTerms,
    paymentMethod,
    shipmentMethod,
    financial,
    contacts,
    history: hist,
    invoices: invs,
    card,
    shipTo,
    contactsOData,
  };
}

/* ---------- diagnostic ---------- */

/** Tries every section on one real customer and says what the connection can and cannot read. For the BC administrator. */
export async function probe(): Promise<ProbeResult> {
  assertCustomers();
  const first = await section(async () => (await bcGet<{ value: RawCustomer[] }>(`${apiRoot()}/customers?$top=1`)).value[0]);
  const lines: ProbeLine[] = [{ section: 'API v2.0 · customers', state: first.state, http: first.http, message: first.message, fields: first.data ? Object.keys(first.data).length : undefined }];
  if (!first.data) return { environment: config.bc.environment, dedicatedApp: usesDedicatedApp(), lines };
  const card = await getCustomer(first.data.number);
  if (card) {
    const add = (name: string, s: Section<unknown>) =>
      lines.push({
        section: name,
        state: s.state,
        http: s.http,
        message: s.message,
        fields: s.data && typeof s.data === 'object' ? (Array.isArray(s.data) ? (s.data[0] ? Object.keys(s.data[0] as Rec).length : 0) : Object.keys(s.data as Rec).length) : undefined,
      });
    add('API v2.0 · currencies', card.currency);
    add('API v2.0 · paymentTerms', card.paymentTerms);
    add('API v2.0 · paymentMethods', card.paymentMethod);
    add('API v2.0 · shipmentMethods', card.shipmentMethod);
    add('API v2.0 · customerFinancialDetails', card.financial);
    add('API v2.0 · contacts', card.contacts);
    add('API v2.0 · soumissions, commandes, factures, expéditions', card.history);
    add('API v2.0 · salesInvoices (tableau de bord)', card.invoices);
    add('OData · fiche client (champs personnalisés)', card.card);
    add('OData · adresses de livraison', card.shipTo);
    add('OData · contacts', card.contactsOData);
  }
  return { environment: config.bc.environment, dedicatedApp: usesDedicatedApp(), customer: `${first.data.number} — ${first.data.displayName}`, lines };
}

/* ---------- documents of one customer (the card's click-through lists), GET only ---------- */

const DOC_ENTITY: Record<DocType, { set: string; lines: string; date: string }> = {
  quotes: { set: 'salesQuotes', lines: 'salesQuoteLines', date: 'documentDate' },
  orders: { set: 'salesOrders', lines: 'salesOrderLines', date: 'orderDate' },
  invoices: { set: 'salesInvoices', lines: 'salesInvoiceLines', date: 'invoiceDate' },
  creditMemos: { set: 'salesCreditMemos', lines: 'salesCreditMemoLines', date: 'creditMemoDate' },
  shipments: { set: 'salesShipments', lines: 'salesShipmentLines', date: 'postingDate' },
};
export const isDocType = (t: string): t is DocType => (DOC_TYPES as string[]).includes(t);

const ofCustomer = (no: string) => `customerNumber eq ${lit(no.trim())}`;

/** The customer's documents of one kind, newest first (up to 500). */
export async function listDocuments(no: string, type: DocType): Promise<DocRow[]> {
  assertCustomers();
  const e = DOC_ENTITY[type];
  const r = await bcGet<{ value: Rec[] }>(`${apiRoot()}/${e.set}?$orderby=${e.date} desc&$top=500&$filter=${encodeURIComponent(ofCustomer(no))}`);
  const n = (v: unknown) => (typeof v === 'number' ? v : 0);
  const s = (v: unknown) => (typeof v === 'string' ? v : '');
  return r.value.map((d) => ({
    id: s(d.id),
    number: s(d.number),
    date: s(d[e.date]) || s(d.documentDate) || s(d.postingDate),
    dueDate: s(d.dueDate),
    total: n(d.totalAmountExcludingTax),
    totalIncl: n(d.totalAmountIncludingTax),
    remaining: typeof d.remainingAmount === 'number' ? d.remainingAmount : null,
    status: s(d.status),
    currency: s(d.currencyCode) || config.bc.localCurrency,
    externalNo: s(d.externalDocumentNumber),
  }));
}

/** One document of this customer with its lines. The customer filter makes sure nobody reads another customer's document through this card. */
export async function getDocument(no: string, type: DocType, docNo: string): Promise<DocDetail | null> {
  assertCustomers();
  const e = DOC_ENTITY[type];
  const f = encodeURIComponent(`number eq ${lit(docNo.trim())} and ${ofCustomer(no)}`);
  const r = await bcGet<{ value: Rec[] }>(`${apiRoot()}/${e.set}?$filter=${f}&$expand=${e.lines}`);
  const d = r.value[0];
  if (!d) return null;
  const { [e.lines]: lines, ...header } = d;
  return { type, id: String(d.id), number: String(d.number), header, lines: Array.isArray(lines) ? (lines as Rec[]) : [], hasPdf: DOC_HAS_PDF[type] };
}

/** The PDF Business Central produces for the document (quotes, invoices, credit memos). */
export async function getDocumentPdf(no: string, type: DocType, docNo: string): Promise<Buffer> {
  if (!DOC_HAS_PDF[type]) throw new HttpError(404, 'Business Central has no PDF for this kind of document.');
  const doc = await getDocument(no, type, docNo);
  if (!doc) throw new HttpError(404, 'Document not found for this customer.');
  const res = await msFetch(SCOPE, `${apiRoot()}/${DOC_ENTITY[type].set}(${doc.id})/pdfDocument/pdfDocumentContent`, { method: 'GET', headers: { Accept: 'application/pdf' } }, auth());
  return Buffer.from(await res.arrayBuffer());
}
