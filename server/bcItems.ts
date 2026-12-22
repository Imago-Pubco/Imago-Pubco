/**
 * Business Central items (Base de données → Inventaire BC), STRICTLY READ-ONLY.
 *
 * Every call goes through `bcGet()` below, which can only send a GET. Nothing in this file creates, changes or deletes data in
 * Business Central, and the Imago routes that use it are GET routes only.
 *
 * Source: API v2.0 `items` (number, name, type, category, unit, inventory, unit cost, unit price, blocked...) and `itemCategories`.
 * It uses the dedicated read-only app of the customers tab when one is configured, otherwise the main app (like the customers).
 */
import { config } from './config.ts';
import { HttpError, msFetch, type MsAuth } from './ms.ts';
import { odataListAll, searchMerged } from './bcCustomers.ts';
import { field, itemListService } from './bc.ts';
import type { BcItemCategory, BcItemFilters, BcItemRow, BcItemsPage } from '../src/modules/database/bcItemTypes.ts';

const SCOPE = 'https://api.businesscentral.dynamics.com/.default';

function auth(): MsAuth {
  const c = config.bc.customers;
  return c.clientId && c.clientSecret ? { tenantId: config.ms.tenantId, clientId: c.clientId, clientSecret: c.clientSecret } : config.ms;
}
const apiRoot = () =>
  `https://api.businesscentral.dynamics.com/v2.0/${encodeURIComponent(config.ms.tenantId)}/${encodeURIComponent(config.bc.environment)}/api/v2.0/companies(${config.bc.companyId})`;
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;

/** The only way this file talks to Business Central. GET only: there is no function here that can write. */
async function bcGet<T>(url: string): Promise<T> {
  return (await msFetch(SCOPE, url, { method: 'GET' }, auth())).json() as Promise<T>;
}

export function assertItems() {
  if (!config.bc.enabled) throw new HttpError(503, 'Business Central is not configured on the server (.env).');
}

interface RawItem {
  id: string;
  number: string;
  displayName?: string;
  displayName2?: string;
  type?: string;
  itemCategoryCode?: string;
  baseUnitOfMeasureCode?: string;
  inventory?: number;
  unitCost?: number;
  unitPrice?: number;
  blocked?: boolean;
  gtin?: string;
  generalProductPostingGroupCode?: string;
  inventoryPostingGroupCode?: string;
  lastModifiedDateTime?: string;
  [k: string]: unknown;
}

const num = (v: unknown) => (typeof v === 'number' ? v : null);
const toRow = (i: RawItem): BcItemRow => ({
  id: i.id,
  number: i.number,
  name: i.displayName ?? '',
  name2: i.displayName2 ?? '',
  type: i.type ?? '',
  category: i.itemCategoryCode ?? '',
  unit: i.baseUnitOfMeasureCode ?? '',
  // A service has no stock: show a dash, not 0.
  inventory: /service/i.test(i.type ?? '') ? null : num(i.inventory),
  unitCost: num(i.unitCost),
  unitPrice: num(i.unitPrice),
  blocked: !!i.blocked,
  gtin: i.gtin ?? '',
  genProdGroup: i.generalProductPostingGroupCode ?? '',
  invPostingGroup: i.inventoryPostingGroupCode ?? '',
  modified: i.lastModifiedDateTime ?? '',
});

const TYPES = new Set(['Inventory', 'Service', 'Non-Inventory']);

type ListExtra = Pick<BcItemRow, 'itemReference' | 'reorderPoint' | 'availableInventory' | 'parentCategory' | 'substitutesExist' | 'assemblyBom' | 'productionBomNo' | 'qtyOnProdOrder' | 'qtyOnSalesOrder' | 'routingNo'>;
const numOr = (v: unknown): number | null => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v)) ? Number(v) : null);
const text = (v: unknown) => (v === undefined || v === null ? '' : String(v));
const yes = (v: unknown) => v === true || /^(yes|oui|true)$/i.test(text(v));
let listIndex: { at: number; map: Map<string, ListExtra> } | undefined;

/** The columns of BC's item list (page 31), by item number, from the Item List web service. Kept five minutes. null = no web service named. */
async function itemListIndex(): Promise<Map<string, ListExtra> | null> {
  const service = await itemListService();
  if (!service) return null;
  if (listIndex && Date.now() - listIndex.at < 5 * 60_000) return listIndex.map;
  const rows = await odataListAll(service);
  const map = new Map<string, ListExtra>();
  for (const r of rows) {
    const no = field(r, 'No', 'No_');
    if (no === undefined) continue;
    const inventory = numOr(field(r, 'Inventory'));
    const onSales = numOr(field(r, 'Qty_on_Sales_Order', 'QtyOnSalesOrder'));
    const available = numOr(field(r, 'Available_Inventory', 'AvailableInventory', 'Inventory_Available'));
    map.set(String(no), {
      itemReference: text(field(r, 'Item_Reference_No', 'ItemReferenceNo', 'Item_Reference', 'Reference_No')),
      reorderPoint: numOr(field(r, 'Reorder_Point', 'ReorderPoint')),
      availableInventory: available ?? (inventory === null ? null : inventory - (onSales ?? 0)),
      parentCategory: text(field(r, 'Parent_Category', 'ParentCategory', 'Parent_Category_Code')),
      substitutesExist: yes(field(r, 'Substitutes_Exist', 'SubstitutesExist')),
      assemblyBom: yes(field(r, 'Assembly_BOM', 'AssemblyBOM')),
      productionBomNo: text(field(r, 'Production_BOM_No', 'ProductionBOMNo')),
      qtyOnProdOrder: numOr(field(r, 'Qty_on_Prod_Order', 'QtyOnProdOrder')),
      qtyOnSalesOrder: onSales,
      routingNo: text(field(r, 'Routing_No', 'RoutingNo')),
    });
  }
  listIndex = { at: Date.now(), map };
  return map;
}

/** Adds the item list columns to the rows. A failure of the web service leaves the rows as the API gives them. */
async function withListColumns(rows: BcItemRow[]): Promise<{ rows: BcItemRow[]; listColumns: boolean }> {
  try {
    const idx = await itemListIndex();
    if (!idx) return { rows, listColumns: false };
    return { rows: rows.map((r) => ({ ...r, ...(idx.get(r.number) ?? {}) })), listColumns: true };
  } catch {
    return { rows, listColumns: false };
  }
}

/**
 * Search by number (starts with) or description (contains), with optional filters. BC refuses "or" between two different
 * fields, and its filters match letter case exactly: searchMerged sends one request per field and letter case, then merges.
 */
export async function listItems(q: string, skip: number, top: number, f: BcItemFilters = {}): Promise<BcItemsPage> {
  assertItems();
  const parts: string[] = [];
  const s = q.trim();
  if (f.type && TYPES.has(f.type)) parts.push(`type eq ${lit(f.type)}`);
  if (f.category) parts.push(`itemCategoryCode eq ${lit(f.category)}`);
  if (f.inStock) parts.push('inventory gt 0');
  if (f.hideBlocked) parts.push('blocked eq false');
  const url = (filter: string[], n: number, from: number) =>
    `${apiRoot()}/items?$orderby=number&$top=${n}&$skip=${from}${filter.length ? `&$filter=${encodeURIComponent(filter.join(' and '))}` : ''}`;
  if (s) {
    const page = await searchMerged<RawItem>(s, 'displayName', 'number', skip, top, async (clause, n) => (await bcGet<{ value: RawItem[] }>(url([clause, ...parts], n, 0))).value, (i) => i.number);
    const withCols = await withListColumns(page.rows.map(toRow));
    return { rows: withCols.rows, hasMore: page.hasMore, listColumns: withCols.listColumns };
  }
  const params = ['$orderby=number', `$top=${top + 1}`, `$skip=${skip}`];
  if (parts.length) params.push(`$filter=${encodeURIComponent(parts.join(' and '))}`);
  const r = await bcGet<{ value: RawItem[] }>(`${apiRoot()}/items?${params.join('&')}`);
  const withCols = await withListColumns(r.value.slice(0, top).map(toRow));
  return { rows: withCols.rows, hasMore: r.value.length > top, listColumns: withCols.listColumns };
}

/** Every field Business Central gives for one item, as is. */
export async function getItem(no: string): Promise<Record<string, unknown> | null> {
  assertItems();
  const r = await bcGet<{ value: RawItem[] }>(`${apiRoot()}/items?$filter=${encodeURIComponent(`number eq ${lit(no)}`)}&$top=1`);
  return r.value[0] ?? null;
}

export async function listItemCategories(): Promise<BcItemCategory[]> {
  assertItems();
  const r = await bcGet<{ value: { code: string; displayName?: string }[] }>(`${apiRoot()}/itemCategories?$orderby=code&$top=500`);
  return r.value.map((c) => ({ code: c.code, name: c.displayName ?? '' }));
}
