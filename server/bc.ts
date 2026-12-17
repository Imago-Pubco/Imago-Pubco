/**
 * Business Central connector (API v2.0), mapped to the shapes the front end already uses.
 * READ ONLY: this file only issues GET requests. Writes to BC live in bcPush.ts alone (manual "Push to BC" buttons), and msFetch
 * refuses any non-GET call to BC that does not come through the push gateway in ms.ts.
 */
import type { BcInvoiceRow, BcSalesOrder } from '../src/modules/accounting/orders.ts';
import type { BcPurchaseOrder, BcVendor } from '../src/modules/accounting/types.ts';
import { config } from './config.ts';
import { BC_READ_ONLY_MESSAGE, HttpError, msFetch } from './ms.ts';

const SCOPE = 'https://api.businesscentral.dynamics.com/.default';

function root() {
  const { tenantId } = config.ms;
  return `https://api.businesscentral.dynamics.com/v2.0/${encodeURIComponent(tenantId)}/${encodeURIComponent(config.bc.environment)}/api/v2.0`;
}
function company() {
  return `${root()}/companies(${config.bc.companyId})`;
}
/** OData string literal. */
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;
/** For bcPush.ts: the company URL, an OData literal and a GET. */
export const bcCompany = () => company();
export const bcLit = lit;
export const bcGet = <T>(url: string): Promise<T> => get<T>(url);

async function get<T>(url: string): Promise<T> {
  return (await msFetch(SCOPE, url)).json() as Promise<T>;
}

export function assertBc() {
  if (!config.bc.enabled) throw new HttpError(503, 'Business Central is not configured on the server (.env).');
}
/** Every action that would write to BC ends here: Imago never writes to Business Central. */
export function refuseBcWrite(): never {
  throw new HttpError(403, BC_READ_ONLY_MESSAGE);
}

/* ---------- raw BC shapes (subset) ---------- */
interface RawVendor {
  id: string;
  number: string;
  displayName: string;
  email: string;
  currencyCode: string;
}
interface RawPoLine {
  sequence: number;
  lineType: string;
  lineObjectNumber: string;
  description: string;
  unitOfMeasureCode: string;
  quantity: number;
  receivedQuantity: number;
  invoicedQuantity: number;
  directUnitCost: number;
  locationId?: string;
}
interface RawPo {
  id: string;
  number: string;
  vendorNumber: string;
  vendorName: string;
  orderDate: string;
  status: string;
  currencyCode: string;
  postingDate?: string;
  requestedReceiptDate?: string;
  purchaser?: string;
  totalAmountExcludingTax?: number;
  totalAmountIncludingTax?: number;
  shipToName?: string;
  vendorInvoiceNumber?: string;
  fullyReceived?: boolean;
  purchaseOrderLines?: RawPoLine[];
}

const currency = (code: string) => code || config.bc.localCurrency;

const mapVendor = (v: RawVendor): BcVendor => ({
  id: v.id,
  no: v.number,
  name: v.displayName,
  email: v.email ?? '',
  currency: currency(v.currencyCode),
});

/** The API's status words are not the ones BC shows: Draft is an Open document, Open is a Released one, In Review waits for approval. */
const releaseOf = (status: string): 'Open' | 'Released' | 'Pending' | undefined =>
  /draft/i.test(status) ? 'Open' : /review|pending/i.test(status) ? 'Pending' : /open|releas/i.test(status) ? 'Released' : undefined;
const dateOnly = (d?: string) => (d && !d.startsWith('0001') ? d : undefined);

/** Location id -> code, so an order can show its location code. Empty when the company has none or the call fails. */
async function locationCodes(): Promise<Map<string, string>> {
  try {
    const r = await get<{ value: { id: string; code: string }[] }>(`${company()}/locations?$top=500`);
    return new Map(r.value.map((l) => [l.id, l.code]));
  } catch {
    return new Map();
  }
}

const mapPo = (p: RawPo, locations: Map<string, string> = new Map()): BcPurchaseOrder => ({
  id: p.id,
  no: p.number,
  vendorNo: p.vendorNumber,
  vendorName: p.vendorName,
  orderDate: p.orderDate,
  status: /releas/i.test(p.status) ? 'Released' : /clos/i.test(p.status) ? 'Closed' : 'Open',
  currency: currency(p.currencyCode),
  release: releaseOf(p.status),
  bcStatus: p.status,
  postingDate: dateOnly(p.postingDate),
  requestedReceiptDate: dateOnly(p.requestedReceiptDate),
  purchaser: p.purchaser || undefined,
  locationCode: (p.purchaseOrderLines ?? []).map((l) => (l.locationId ? locations.get(l.locationId) : undefined)).find(Boolean),
  amount: p.totalAmountExcludingTax,
  amountInclTax: p.totalAmountIncludingTax,
  shipToName: p.shipToName || undefined,
  vendorInvoiceNo: p.vendorInvoiceNumber || undefined,
  fullyReceived: p.fullyReceived,
  lines: (p.purchaseOrderLines ?? [])
    .filter((l) => l.lineType === 'Item' || l.lineType === 'Account')
    .map((l) => ({
      lineNo: l.sequence,
      itemNo: l.lineObjectNumber,
      description: l.description,
      uom: l.unitOfMeasureCode,
      quantity: l.quantity,
      quantityReceived: l.receivedQuantity,
      quantityInvoiced: l.invoicedQuantity,
      directUnitCost: l.directUnitCost,
    })),
});

/* ---------- public API ---------- */

/** Connection test: signs in and lists companies, confirming BC_COMPANY_ID exists. */
export async function testConnection() {
  const r = await get<{ value: { id: string; name: string; displayName: string }[] }>(`${root()}/companies`);
  const companies = r.value.map((c) => ({ id: c.id, name: c.displayName || c.name }));
  const match = companies.find((c) => c.id.toLowerCase() === config.bc.companyId.toLowerCase());
  return { environment: config.bc.environment, companies, companyFound: !!match, company: match?.name };
}

export async function listVendors(): Promise<BcVendor[]> {
  assertBc();
  const r = await get<{ value: RawVendor[] }>(`${company()}/vendors?$top=1000`);
  return r.value.map(mapVendor);
}

/** `emailOnly`: never fall back to the display name (a name is easy to forge, an address on the vendor card is not). */
export async function findVendor(email: string | undefined, name: string, emailOnly = false): Promise<BcVendor | undefined> {
  assertBc();
  const tryFilter = async (filter: string) =>
    (await get<{ value: RawVendor[] }>(`${company()}/vendors?$top=1&$filter=${encodeURIComponent(filter)}`)).value[0];
  const domain = email?.split('@')[1]?.toLowerCase();
  const v =
    (email && (await tryFilter(`email eq ${lit(email)}`))) ||
    (domain && (await tryFilter(`contains(email,${lit('@' + domain)})`))) ||
    (name && !emailOnly && (await tryFilter(`displayName eq ${lit(name)}`))) ||
    undefined;
  return v ? mapVendor(v) : undefined;
}

export async function listPurchaseOrders(): Promise<BcPurchaseOrder[]> {
  assertBc();
  const [r, locations] = await Promise.all([
    get<{ value: RawPo[] }>(`${company()}/purchaseOrders?$top=250&$orderby=orderDate desc&$expand=purchaseOrderLines`),
    locationCodes(),
  ]);
  return r.value.map((p) => mapPo(p, locations));
}

export async function getPurchaseOrder(no: string): Promise<BcPurchaseOrder | undefined> {
  assertBc();
  const filter = encodeURIComponent(`number eq ${lit(no.trim())}`);
  const r = await get<{ value: RawPo[] }>(`${company()}/purchaseOrders?$filter=${filter}&$expand=purchaseOrderLines`);
  return r.value[0] ? mapPo(r.value[0], await locationCodes()) : undefined;
}

/* ---------- sales side: customer orders and invoices ---------- */

interface RawSalesLine {
  sequence: number;
  lineType: string;
  lineObjectNumber: string;
  description: string;
  unitOfMeasureCode: string;
  quantity: number;
  shippedQuantity: number;
  invoicedQuantity: number;
  unitPrice: number;
}
interface RawSalesOrder {
  id: string;
  number: string;
  externalDocumentNumber: string;
  customerNumber: string;
  customerName: string;
  orderDate: string;
  status: string;
  currencyCode: string;
  salesOrderLines?: RawSalesLine[];
}

const mapSalesOrder = (o: RawSalesOrder): BcSalesOrder => ({
  id: o.id,
  no: o.number,
  externalDocNo: o.externalDocumentNumber ?? '',
  customerNo: o.customerNumber,
  customerName: o.customerName,
  orderDate: o.orderDate,
  status: o.status,
  currency: currency(o.currencyCode),
  lines: (o.salesOrderLines ?? [])
    .filter((l) => l.lineType === 'Item' || l.lineType === 'Resource' || l.lineType === 'Charge (Item)')
    .map((l) => ({
      lineNo: l.sequence,
      itemNo: l.lineObjectNumber,
      description: l.description,
      uom: l.unitOfMeasureCode,
      quantity: l.quantity,
      quantityShipped: l.shippedQuantity,
      quantityInvoiced: l.invoicedQuantity,
      unitPrice: l.unitPrice,
    })),
});

/** Follows OData paging so large lists are complete. */
async function getAll<T>(url: string, max = 5000): Promise<T[]> {
  const out: T[] = [];
  let next: string | undefined = url;
  while (next && out.length < max) {
    const page: { value: T[]; '@odata.nextLink'?: string } = await get(next);
    out.push(...page.value);
    next = page['@odata.nextLink'];
  }
  return out;
}

export async function listSalesOrders(): Promise<BcSalesOrder[]> {
  assertBc();
  const rows = await getAll<RawSalesOrder>(`${company()}/salesOrders?$orderby=orderDate desc&$expand=salesOrderLines`, 1000);
  return rows.map(mapSalesOrder);
}

/** The BC sales order whose "External Document No." is the customer's PO number (or whose own number matches). */
export async function findSalesOrderByCustomerPo(poNo: string): Promise<BcSalesOrder | undefined> {
  assertBc();
  const no = poNo.trim();
  if (!no) return undefined;
  for (const field of ['externalDocumentNumber', 'number']) {
    const r = await get<{ value: RawSalesOrder[] }>(`${company()}/salesOrders?$filter=${encodeURIComponent(`${field} eq ${lit(no)}`)}&$expand=salesOrderLines`);
    if (r.value[0]) return mapSalesOrder(r.value[0]);
  }
  return undefined;
}

/* ---------- invoices kept in sync (sales and purchase) ---------- */

interface RawInvoice {
  id: string;
  number: string;
  externalDocumentNumber?: string;
  vendorInvoiceNumber?: string;
  customerNumber?: string;
  customerName?: string;
  vendorNumber?: string;
  vendorName?: string;
  invoiceDate: string;
  dueDate: string;
  status: string;
  currencyCode: string;
  totalAmountIncludingTax: number;
  remainingAmount?: number;
}

export async function listBcInvoices(): Promise<BcInvoiceRow[]> {
  assertBc();
  const at = new Date().toISOString();
  const [sales, purchase] = await Promise.all([
    getAll<RawInvoice>(`${company()}/salesInvoices?$orderby=invoiceDate desc`, 2000),
    getAll<RawInvoice>(`${company()}/purchaseInvoices?$orderby=invoiceDate desc`, 2000),
  ]);
  return [
    ...sales.map((i): BcInvoiceRow => ({
      id: i.id,
      kind: 'sales',
      no: i.number,
      externalDocNo: i.externalDocumentNumber ?? '',
      partyNo: i.customerNumber ?? '',
      partyName: i.customerName ?? '',
      invoiceDate: i.invoiceDate,
      dueDate: i.dueDate,
      status: i.status,
      currency: currency(i.currencyCode),
      total: i.totalAmountIncludingTax,
      remaining: i.remainingAmount,
      syncedAt: at,
    })),
    ...purchase.map((i): BcInvoiceRow => ({
      id: i.id,
      kind: 'purchase',
      no: i.number,
      externalDocNo: i.vendorInvoiceNumber ?? '',
      partyNo: i.vendorNumber ?? '',
      partyName: i.vendorName ?? '',
      invoiceDate: i.invoiceDate,
      dueDate: i.dueDate,
      status: i.status,
      currency: currency(i.currencyCode),
      total: i.totalAmountIncludingTax,
      remaining: i.remainingAmount,
      syncedAt: at,
    })),
  ];
}

/** The customer card's e-mail address(es) in BC, used to check who really sent a purchase order. */
export async function getCustomerEmails(no: string): Promise<string[]> {
  assertBc();
  const r = await get<{ value: { email?: string }[] }>(`${company()}/customers?$filter=${encodeURIComponent(`number eq ${lit(no)}`)}&$select=email`);
  return (r.value[0]?.email ?? '').split(/[;,]/).map((e) => e.trim().toLowerCase()).filter(Boolean);
}

/* ---------- generic read-only listings (Estimation → Business Central) ---------- */

export type BcKind = 'items' | 'customers' | 'vendors' | 'purchaseOrders' | 'salesOrders' | 'salesQuotes' | 'salesInvoices' | 'purchaseInvoices';
export const BC_KINDS: BcKind[] = ['items', 'customers', 'vendors', 'purchaseOrders', 'salesOrders', 'salesQuotes', 'salesInvoices', 'purchaseInvoices'];

/** One line of any BC list, in a shape the screens share. Only what the BC API returns: nothing is invented. */
export interface BcRow {
  id: string;
  no: string;
  name: string;
  /** Customer or vendor of a document; e-mail of a card. */
  party: string;
  date: string;
  status: string;
  total?: number;
  currency: string;
  /** Items only. */
  unitCost?: number;
  unitPrice?: number;
  unit?: string;
  category?: string;
  blocked?: boolean;
  inventory?: number;
  modifiedAt: string;
}

type Raw = Record<string, unknown>;
const s = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));
const n = (v: unknown) => (typeof v === 'number' ? v : undefined);

const SOURCES: Record<BcKind, { path: string; order?: string; map: (r: Raw) => BcRow }> = {
  items: {
    path: 'items',
    order: 'number',
    map: (r) => ({
      id: s(r.id), no: s(r.number), name: s(r.displayName), party: '', date: '', status: r.blocked ? 'Blocked' : 'Active', currency: '',
      unitCost: n(r.unitCost), unitPrice: n(r.unitPrice), unit: s(r.baseUnitOfMeasureCode ?? r.baseUnitOfMeasure), category: s(r.itemCategoryCode),
      blocked: !!r.blocked, inventory: n(r.inventory), modifiedAt: s(r.lastModifiedDateTime),
    }),
  },
  customers: {
    path: 'customers',
    order: 'number',
    map: (r) => ({ id: s(r.id), no: s(r.number), name: s(r.displayName), party: s(r.email), date: '', status: r.blocked ? 'Blocked' : 'Active', currency: s(r.currencyCode), modifiedAt: s(r.lastModifiedDateTime) }),
  },
  vendors: {
    path: 'vendors',
    order: 'number',
    map: (r) => ({ id: s(r.id), no: s(r.number), name: s(r.displayName), party: s(r.email), date: '', status: r.blocked ? 'Blocked' : 'Active', currency: s(r.currencyCode), modifiedAt: s(r.lastModifiedDateTime) }),
  },
  purchaseOrders: {
    path: 'purchaseOrders',
    order: 'orderDate desc',
    map: (r) => ({ id: s(r.id), no: s(r.number), name: s(r.vendorOrderNumber), party: s(r.vendorName), date: s(r.orderDate), status: s(r.status), total: n(r.totalAmountIncludingTax), currency: s(r.currencyCode), modifiedAt: s(r.lastModifiedDateTime) }),
  },
  salesOrders: {
    path: 'salesOrders',
    order: 'orderDate desc',
    map: (r) => ({ id: s(r.id), no: s(r.number), name: s(r.externalDocumentNumber), party: s(r.customerName), date: s(r.orderDate), status: s(r.status), total: n(r.totalAmountIncludingTax), currency: s(r.currencyCode), modifiedAt: s(r.lastModifiedDateTime) }),
  },
  salesQuotes: {
    path: 'salesQuotes',
    map: (r) => ({ id: s(r.id), no: s(r.number), name: s(r.externalDocumentNumber), party: s(r.customerName), date: s(r.documentDate ?? r.quoteDate), status: s(r.status), total: n(r.totalAmountIncludingTax), currency: s(r.currencyCode), modifiedAt: s(r.lastModifiedDateTime) }),
  },
  salesInvoices: {
    path: 'salesInvoices',
    order: 'invoiceDate desc',
    map: (r) => ({ id: s(r.id), no: s(r.number), name: s(r.externalDocumentNumber), party: s(r.customerName), date: s(r.invoiceDate), status: s(r.status), total: n(r.totalAmountIncludingTax), currency: s(r.currencyCode), modifiedAt: s(r.lastModifiedDateTime) }),
  },
  purchaseInvoices: {
    path: 'purchaseInvoices',
    order: 'invoiceDate desc',
    map: (r) => ({ id: s(r.id), no: s(r.number), name: s(r.vendorInvoiceNumber), party: s(r.vendorName), date: s(r.invoiceDate), status: s(r.status), total: n(r.totalAmountIncludingTax), currency: s(r.currencyCode), modifiedAt: s(r.lastModifiedDateTime) }),
  },
};

/** Reads one BC list (GET only). `category` filters items by item category code. */
export async function listBcData(kind: BcKind, opts: { category?: string; max?: number } = {}): Promise<BcRow[]> {
  assertBc();
  const src = SOURCES[kind];
  const query = [
    src.order ? `$orderby=${encodeURIComponent(src.order)}` : '',
    kind === 'items' && opts.category ? `$filter=${encodeURIComponent(`itemCategoryCode eq ${lit(opts.category)}`)}` : '',
  ].filter(Boolean).join('&');
  // No $top: with one, BC stops at that many rows and sends no next link, so a list longer than it would be cut. BC pages by itself and getAll follows the links.
  const rows = await getAll<Raw>(`${company()}/${src.path}${query ? `?${query}` : ''}`, opts.max ?? 20000);
  return rows.map((r) => ({ ...src.map(r), currency: currency(s(r.currencyCode)) }));
}

export async function listItemCategories(): Promise<{ code: string; name: string }[]> {
  assertBc();
  const rows = await getAll<Raw>(`${company()}/itemCategories?$orderby=code`, 1000);
  return rows.map((r) => ({ code: s(r.code), name: s(r.displayName) }));
}
