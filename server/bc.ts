/**
 * Business Central connector (API v2.0), mapped to the shapes the front end already uses.
 * READ ONLY: this file only issues GET requests. Writes to BC live in bcPush.ts alone (manual "Push to BC" buttons), and msFetch
 * refuses any non-GET call to BC that does not come through the push gateway in ms.ts.
 */
import type { BcInvoiceRow, BcSalesOrder } from '../src/modules/accounting/orders.ts';
import type { BcPurchaseOrder, BcVendor } from '../src/modules/accounting/types.ts';
import { config } from './config.ts';
import { findPublishedService, odataFind, odataListAll } from './bcCustomers.ts';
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
  /** Items: from the API, and from the Item List web service when BC_ODATA_ITEM_LIST is set. */
  genProdPostingGroup?: string;
  availableInventory?: number;
  reorderPoint?: number;
  vendorNo?: string;
  vendorName?: string;
  /** Purchase orders. */
  purchaser?: string;
  location?: string;
  postingDate?: string;
  requestedDate?: string;
  /** Total without tax (`total` is with tax). */
  amount?: number;
  /** Purchase invoices: due date and what is still to pay. */
  dueDate?: string;
  remaining?: number;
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
      blocked: !!r.blocked, inventory: n(r.inventory), genProdPostingGroup: s(r.generalProductPostingGroupCode), modifiedAt: s(r.lastModifiedDateTime),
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
    map: (r) => ({
      id: s(r.id), no: s(r.number), name: s(r.vendorOrderNumber), party: s(r.vendorName), vendorNo: s(r.vendorNumber), purchaser: s(r.purchaser),
      date: s(r.orderDate), postingDate: dateOnly(s(r.postingDate)) ?? '', requestedDate: dateOnly(s(r.requestedReceiptDate)) ?? '',
      status: releaseOf(s(r.status)) ?? s(r.status), amount: n(r.totalAmountExcludingTax), total: n(r.totalAmountIncludingTax), currency: s(r.currencyCode), modifiedAt: s(r.lastModifiedDateTime),
    }),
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
    map: (r) => ({ id: s(r.id), no: s(r.number), name: s(r.vendorInvoiceNumber), party: s(r.vendorName), vendorNo: s(r.vendorNumber), date: s(r.invoiceDate), status: s(r.status), total: n(r.totalAmountIncludingTax), amount: n(r.totalAmountExcludingTax), dueDate: s(r.dueDate), remaining: n(r.remainingAmount), currency: s(r.currencyCode), modifiedAt: s(r.lastModifiedDateTime) }),
  },
};

/* ---- item fields the API does not have: the Item List web service (page 31), read by No. ---- */

/** A field of a web-service row, whatever the case or the separators of its name (Reorder_Point, ReorderPoint, "Reorder Point"). */
export function field(row: Record<string, unknown>, ...names: string[]): unknown {
  const norm = (k: string) => k.toLowerCase().replace(/[^a-z0-9]/g, '');
  const keys = new Map(Object.keys(row).map((k) => [norm(k), k]));
  for (const n of names) {
    const k = keys.get(norm(n));
    if (k !== undefined && row[k] !== null && row[k] !== undefined && row[k] !== '') return row[k];
  }
  return undefined;
}
const numOf = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v)) ? Number(v) : undefined);

/** The Item List web service: the one named in BC_ODATA_ITEM_LIST, otherwise a published service called ItemList / Item_List / Items. */
export const ITEM_LIST_NAME = /^(item[ _-]?list|items?)$/i;
export const itemListService = async (): Promise<string | undefined> => config.bc.odataItemList || findPublishedService(ITEM_LIST_NAME);
export const ITEM_LIST_HELP =
  'Reorder point, supplier and available inventory come from the Item List web service. In Business Central, open "Web Services", add Object Type Page, Object ID 31, Service Name ItemList, tick Published. Imago then finds it by itself (or name it in BC_ODATA_ITEM_LIST).';

export interface ItemExtra {
  inventory?: number;
  availableInventory?: number;
  reorderPoint?: number;
  vendorNo?: string;
  genProdPostingGroup?: string;
}
/** What the web service adds to an item. Available = inventory minus the quantity already on sales orders (the list has no other figure). */
export function itemExtraOf(row: Record<string, unknown>): ItemExtra {
  const inventory = numOf(field(row, 'Inventory'));
  const onSales = numOf(field(row, 'Qty_on_Sales_Order', 'QtyOnSalesOrder'));
  const vendor = field(row, 'Vendor_No', 'VendorNo');
  const group = field(row, 'Gen_Prod_Posting_Group', 'GenProdPostingGroup');
  return {
    inventory,
    availableInventory: inventory === undefined ? undefined : inventory - (onSales ?? 0),
    reorderPoint: numOf(field(row, 'Reorder_Point', 'ReorderPoint')),
    vendorNo: vendor === undefined ? undefined : String(vendor),
    genProdPostingGroup: group === undefined ? undefined : String(group),
  };
}

let vendorNames: { at: number; map: Map<string, string> } | undefined;
/** Vendor number -> name, kept ten minutes (a few thousand vendors at most). */
async function vendorNameMap(): Promise<Map<string, string>> {
  if (vendorNames && Date.now() - vendorNames.at < 10 * 60_000) return vendorNames.map;
  const rows = await getAll<Raw>(`${company()}/vendors?$select=number,displayName`, 50000);
  vendorNames = { at: Date.now(), map: new Map(rows.map((v) => [s(v.number), s(v.displayName)])) };
  return vendorNames.map;
}

async function enrichItems(rows: BcRow[], notes: string[]) {
  const service = await itemListService();
  if (!service) {
    notes.push(ITEM_LIST_HELP);
    return;
  }
  try {
    const [list, vendors] = await Promise.all([odataListAll(service), vendorNameMap().catch(() => new Map<string, string>())]);
    const byNo = new Map<string, ItemExtra>();
    for (const r of list) {
      const no = field(r, 'No', 'No_');
      if (typeof no === 'string') byNo.set(no, itemExtraOf(r));
    }
    let hit = 0;
    for (const row of rows) {
      const x = byNo.get(row.no);
      if (!x) continue;
      hit++;
      row.availableInventory = x.availableInventory;
      row.reorderPoint = x.reorderPoint;
      row.vendorNo = x.vendorNo;
      row.vendorName = x.vendorNo ? vendors.get(x.vendorNo) : undefined;
      if (x.genProdPostingGroup && !row.genProdPostingGroup) row.genProdPostingGroup = x.genProdPostingGroup;
    }
    if (!hit && rows.length) notes.push(`The web service "${service}" was read but none of its rows matched an item number (field "No" expected).`);
    else if (list.length && !list.some((r) => field(r, 'Reorder_Point', 'ReorderPoint') !== undefined)) notes.push(`The web service "${service}" has no "Reorder Point" field: add it to the published page.`);
    else if (list.length && !list.some((r) => field(r, 'Vendor_No', 'VendorNo') !== undefined)) notes.push(`The web service "${service}" has no "Vendor No." field: add it to the published page.`);
  } catch (e) {
    notes.push(`The Item List web service "${service}" could not be read: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** Reads one BC list (GET only). `category` filters items by item category code. */
export async function listBcData(kind: BcKind, opts: { category?: string; max?: number } = {}): Promise<{ rows: BcRow[]; notes: string[] }> {
  assertBc();
  const src = SOURCES[kind];
  const notes: string[] = [];
  const query = [
    src.order ? `$orderby=${encodeURIComponent(src.order)}` : '',
    kind === 'items' && opts.category ? `$filter=${encodeURIComponent(`itemCategoryCode eq ${lit(opts.category)}`)}` : '',
  ].filter(Boolean).join('&');
  const url = (extra = '') => {
    const q = [query, extra].filter(Boolean).join('&');
    return `${company()}/${src.path}${q ? `?${q}` : ''}`;
  };
  // No $top: with one, BC stops at that many rows and sends no next link, so a list longer than it would be cut. BC pages by itself and getAll follows the links.
  const max = opts.max ?? 20000;
  let raw: Raw[];
  let locations = new Map<string, string>();
  if (kind === 'purchaseOrders') {
    // The location code lives on the lines of an order: read just that field of each line.
    try {
      [raw, locations] = await Promise.all([getAll<Raw>(url('$expand=purchaseOrderLines($select=locationId)'), max), locationCodes()]);
    } catch (e) {
      if (!(e instanceof HttpError) || e.status >= 500) throw e;
      raw = await getAll<Raw>(url(), max);
      notes.push('The location code could not be read from the order lines.');
    }
  } else {
    raw = await getAll<Raw>(url(), max);
  }
  const rows = raw.map((r) => {
    const row: BcRow = { ...src.map(r), currency: currency(s(r.currencyCode)) };
    if (kind === 'purchaseOrders') {
      const lines = Array.isArray(r.purchaseOrderLines) ? (r.purchaseOrderLines as Raw[]) : [];
      row.location = lines.map((l) => (l.locationId ? locations.get(s(l.locationId)) : undefined)).find(Boolean) ?? '';
    }
    return row;
  });
  if (kind === 'items') await enrichItems(rows, notes);
  return { rows, notes };
}

/* ---- one record with its lines: what opens when a row of the explorer is clicked ---- */

const LINES: Partial<Record<BcKind, string>> = {
  purchaseOrders: 'purchaseOrderLines',
  salesOrders: 'salesOrderLines',
  salesQuotes: 'salesQuoteLines',
  salesInvoices: 'salesInvoiceLines',
  purchaseInvoices: 'purchaseInvoiceLines',
};
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface BcRecord {
  record: Raw;
  lines: Raw[];
  /** Items: the row of the Item List web service, as it is. */
  extra?: Raw;
  vendorName?: string;
  /** Files attached to the document in BC (Attachments), and its general-ledger entries (Related G/L Entries). */
  attachments?: { id: string; fileName: string; extension: string; byteSize: number; createdAt: string }[];
  glEntries?: Raw[];
  notes: string[];
}

/** Every field BC gives for one record (and its lines, for a document). GET only. */
export async function getBcRecord(kind: BcKind, id: string): Promise<BcRecord | null> {
  assertBc();
  if (!GUID.test(id)) throw new HttpError(400, 'Invalid id');
  const src = SOURCES[kind];
  const linesKey = LINES[kind];
  const notes: string[] = [];
  let rec: Raw;
  try {
    rec = await get<Raw>(`${company()}/${src.path}(${id})${linesKey ? `?$expand=${linesKey}` : ''}`);
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) return null;
    throw e;
  }
  const lines = linesKey && Array.isArray(rec[linesKey]) ? (rec[linesKey] as Raw[]) : [];
  const record: Raw = {};
  for (const [k, v] of Object.entries(rec)) if (k !== linesKey && !k.startsWith('@')) record[k] = v;
  const out: BcRecord = { record, lines: lines.map((l) => Object.fromEntries(Object.entries(l).filter(([k]) => !k.startsWith('@')))), notes };
  if (kind === 'purchaseOrders' && lines.length) {
    const loc = await locationCodes();
    out.lines = out.lines.map((l) => ({ ...l, locationCode: l.locationId ? loc.get(s(l.locationId)) ?? '' : '' }));
  }
  if (kind === 'purchaseInvoices' || kind === 'purchaseOrders' || kind === 'salesInvoices' || kind === 'salesOrders' || kind === 'salesQuotes') {
    // Attachments and the posted G/L entries are separate BC entities: a part BC refuses is left empty, with a note.
    try {
      const att = await getAll<Raw>(`${company()}/attachments?$filter=${encodeURIComponent(`parentId eq ${id}`)}`, 100);
      out.attachments = att.map((a) => ({ id: s(a.id), fileName: s(a.fileName), extension: s(a.fileExtension), byteSize: n(a.byteSize) ?? 0, createdAt: s(a.lastModifiedDateTime) }));
    } catch (e) {
      notes.push(`Attachments could not be read: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (kind === 'purchaseInvoices' || kind === 'salesInvoices') {
      try {
        const gl = await getAll<Raw>(`${company()}/generalLedgerEntries?$filter=${encodeURIComponent(`documentNumber eq ${lit(s(rec.number))}`)}`, 200);
        out.glEntries = gl.map((g) => Object.fromEntries(Object.entries(g).filter(([k]) => !k.startsWith('@'))));
      } catch (e) {
        notes.push(`G/L entries could not be read: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }
  if (kind === 'items') {
    const service = await itemListService();
    if (service) {
      try {
        const found = await odataFind(service, `No eq ${lit(s(rec.number))}`);
        if (found[0]) {
          out.extra = Object.fromEntries(Object.entries(found[0]).filter(([k, v]) => !k.startsWith('@') && typeof v !== 'object'));
          const vendor = itemExtraOf(found[0]).vendorNo;
          if (vendor) out.vendorName = (await vendorNameMap().catch(() => new Map<string, string>())).get(vendor);
        }
      } catch (e) {
        notes.push(`The Item List web service "${service}" could not be read: ${e instanceof Error ? e.message : String(e)}`);
      }
    } else {
      notes.push(ITEM_LIST_HELP);
    }
  }
  return out;
}

export async function listItemCategories(): Promise<{ code: string; name: string }[]> {
  assertBc();
  const rows = await getAll<Raw>(`${company()}/itemCategories?$orderby=code`, 1000);
  return rows.map((r) => ({ code: s(r.code), name: s(r.displayName) }));
}

/* ---------- vendor dashboard (Estimation → Business Central → Fournisseurs), read only ---------- */

export interface VendorInvoiceLite {
  /** BC id of the invoice: lets the screen open it (its lines and fields). */
  id: string;
  number: string;
  vendorInvoiceNo: string;
  /** yyyy-mm-dd */
  invoiceDate: string;
  dueDate: string;
  /** Before tax and tax included, in the document currency. */
  total: number;
  totalIncl: number;
  /** What is still to be paid (0 when paid). */
  remaining: number;
  /** BC status: Draft, In Review, Open, Paid, Canceled, Corrective. */
  status: string;
  currency: string;
}
export interface VendorOrderLite {
  id: string;
  number: string;
  vendorOrderNo: string;
  orderDate: string;
  /** Requested receipt date, '' when BC has none. */
  expectedDate: string;
  /** Open, Released, Pending approval, or Closed. */
  status: string;
  fullyReceived: boolean;
  total: number;
  totalIncl: number;
  currency: string;
  purchaser: string;
}
export interface VendorCard {
  vendor: Record<string, unknown> | null;
  paymentTerms?: { code: string; name: string };
  invoices: VendorInvoiceLite[];
  orders: VendorOrderLite[];
  /** True when BC had more than we read (the latest ones are kept). */
  capped: { invoices: boolean; orders: boolean };
  notes: string[];
}
const VENDOR_DOC_MAX = 500;

/** One vendor: its card, its latest purchase invoices and purchase orders. GET only; a part BC refuses is left empty with a note. */
export async function getVendorCard(no: string): Promise<VendorCard | null> {
  assertBc();
  const f = encodeURIComponent(`vendorNumber eq ${lit(no)}`);
  const [v, inv, ord, terms] = await Promise.allSettled([
    get<{ value: Record<string, unknown>[] }>(`${company()}/vendors?$filter=${encodeURIComponent(`number eq ${lit(no)}`)}`),
    getAll<Record<string, unknown>>(`${company()}/purchaseInvoices?$filter=${f}&$orderby=invoiceDate desc`, VENDOR_DOC_MAX + 1),
    getAll<Record<string, unknown>>(`${company()}/purchaseOrders?$filter=${f}&$orderby=orderDate desc`, VENDOR_DOC_MAX + 1),
    get<{ value: Record<string, unknown>[] }>(`${company()}/paymentTerms`),
  ]);
  if (v.status === 'rejected') throw v.reason;
  const vendor = v.value.value[0];
  if (!vendor) return null;
  const notes: string[] = [];
  const day = (x: unknown) => dateOnly(s(x))?.slice(0, 10) ?? '';
  const invRows = inv.status === 'fulfilled' ? inv.value : (notes.push(`Purchase invoices: ${(inv.reason as Error).message}`), []);
  const ordRows = ord.status === 'fulfilled' ? ord.value : (notes.push(`Purchase orders: ${(ord.reason as Error).message}`), []);
  const term = terms.status === 'fulfilled' ? terms.value.value.find((t) => s(t.id) === s(vendor.paymentTermsId)) : undefined;
  return {
    vendor,
    paymentTerms: term ? { code: s(term.code), name: s(term.displayName) } : undefined,
    invoices: invRows.slice(0, VENDOR_DOC_MAX).map((i) => {
      const status = s(i.status);
      const incl = n(i.totalAmountIncludingTax) ?? 0;
      return {
        id: s(i.id),
        number: s(i.number),
        vendorInvoiceNo: s(i.vendorInvoiceNumber),
        invoiceDate: day(i.invoiceDate),
        dueDate: day(i.dueDate),
        total: n(i.totalAmountExcludingTax) ?? incl,
        totalIncl: incl,
        // Without a remaining amount from BC, an Open invoice is unpaid and anything else is not owed.
        remaining: n(i.remainingAmount) ?? (status === 'Open' ? incl : 0),
        status,
        currency: currency(s(i.currencyCode)),
      };
    }),
    orders: ordRows.slice(0, VENDOR_DOC_MAX).map((o) => ({
      id: s(o.id),
      number: s(o.number),
      vendorOrderNo: s(o.vendorOrderNumber),
      orderDate: day(o.orderDate),
      expectedDate: day(o.requestedReceiptDate),
      status: releaseOf(s(o.status)) ?? s(o.status),
      fullyReceived: o.fullyReceived === true,
      total: n(o.totalAmountExcludingTax) ?? 0,
      totalIncl: n(o.totalAmountIncludingTax) ?? 0,
      currency: currency(s(o.currencyCode)),
      purchaser: s(o.purchaser),
    })),
    capped: { invoices: invRows.length > VENDOR_DOC_MAX, orders: ordRows.length > VENDOR_DOC_MAX },
    notes,
  };
}

/** The bytes of one file attached in BC. GET only; refused when it is larger than 25 MB. */
export async function getAttachmentContent(id: string): Promise<{ bytes: Buffer; fileName: string; contentType: string } | null> {
  assertBc();
  if (!GUID.test(id)) throw new HttpError(400, 'Invalid id');
  let meta: Raw;
  try {
    meta = await get<Raw>(`${company()}/attachments(${id})`);
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) return null;
    throw e;
  }
  if ((n(meta.byteSize) ?? 0) > 25 * 1024 * 1024) throw new HttpError(413, 'This attachment is larger than 25 MB: open it in Business Central.');
  const res = await msFetch(SCOPE, `${company()}/attachments(${id})/attachmentContent`);
  const ext = s(meta.fileExtension).replace(/^\./, '').toLowerCase();
  const types: Record<string, string> = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', txt: 'text/plain', csv: 'text/csv', xml: 'application/xml' };
  return { bytes: Buffer.from(await res.arrayBuffer()), fileName: s(meta.fileName) || `attachment.${ext}`, contentType: types[ext] ?? 'application/octet-stream' };
}
