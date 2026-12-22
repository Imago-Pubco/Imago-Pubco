/**
 * Access to the Business Central items (inventory). READ ONLY: this file has no function that creates, changes or deletes anything.
 * With the server (API mode) the data comes live from Business Central; on the dev server it is live once `.env.local` holds the
 * credentials, otherwise it is fictional demo data.
 */
import { API_MODE, api } from '@/data/db';
import { devBcLive, devGet } from '../sales/customers';
import type { BcItemCategory, BcItemFilters, BcItemRow, BcItemsPage } from './bcItemTypes';

const PAGE = 50;

/* ---------- demo data (browser mode only) ---------- */

type Demo = Pick<BcItemRow, 'number' | 'name' | 'type' | 'category' | 'unit' | 'inventory' | 'unitCost' | 'unitPrice'> & Partial<BcItemRow>;
const D = (d: Demo): BcItemRow => ({
  id: `demo-${d.number}`,
  name2: '',
  blocked: false,
  gtin: '',
  genProdGroup: d.type === 'Service' ? 'SERVICES' : 'MATIERES',
  invPostingGroup: d.type === 'Inventory' ? 'STOCK' : '',
  modified: '2026-12-02T14:20:00Z',
  ...d,
});
const DEMO_ITEMS: BcItemRow[] = [
  D({ number: '1000', name: 'Carton SBS blanchi 18 pt — feuille 28 × 40 po', type: 'Inventory', category: 'CARTON', unit: 'FEUILLE', inventory: 18400, unitCost: 0.92, unitPrice: 1.45 }),
  D({ number: '1001', name: 'Carton SBS blanchi 24 pt — feuille 28 × 40 po', type: 'Inventory', category: 'CARTON', unit: 'FEUILLE', inventory: 6200, unitCost: 1.18, unitPrice: 1.85 }),
  D({ number: '1002', name: 'Carton recyclé CRB 20 pt — feuille 26 × 40 po', type: 'Inventory', category: 'CARTON', unit: 'FEUILLE', inventory: 0, unitCost: 0.71, unitPrice: 1.12 }),
  D({ number: '1010', name: 'Carton graphique FSC gris 2 mm', type: 'Inventory', category: 'CARTON', unit: 'FEUILLE', inventory: 940, unitCost: 3.4, unitPrice: 5.2, gtin: '0628000010101' }),
  D({ number: '1020', name: 'Microcannelure E — feuille 40 × 48 po', type: 'Inventory', category: 'ONDULE', unit: 'FEUILLE', inventory: 3150, unitCost: 0.95, unitPrice: 1.5 }),
  D({ number: '1021', name: 'Ondulé double BC 44 ECT — feuille 48 × 60 po', type: 'Inventory', category: 'ONDULE', unit: 'FEUILLE', inventory: 780, unitCost: 1.36, unitPrice: 2.1 }),
  D({ number: '2000', name: 'Encre HP Indigo ElectroInk cyan', type: 'Inventory', category: 'ENCRE', unit: 'CANETTE', inventory: 14, unitCost: 118, unitPrice: 0 }),
  D({ number: '2001', name: 'Encre HP Indigo ElectroInk magenta', type: 'Inventory', category: 'ENCRE', unit: 'CANETTE', inventory: 9, unitCost: 118, unitPrice: 0 }),
  D({ number: '2002', name: 'Vernis UV brillant — seau 20 L', type: 'Inventory', category: 'ENCRE', unit: 'SEAU', inventory: 6, unitCost: 214.5, unitPrice: 0 }),
  D({ number: '3000', name: 'Film de lamination mat 1,2 mil — rouleau 40 po × 3 000 pi', type: 'Inventory', category: 'FILM', unit: 'ROULEAU', inventory: 22, unitCost: 312, unitPrice: 0 }),
  D({ number: '3001', name: 'Film de lamination brillant 1,2 mil — rouleau 40 po × 3 000 pi', type: 'Inventory', category: 'FILM', unit: 'ROULEAU', inventory: 0, unitCost: 298, unitPrice: 0 }),
  D({ number: '3100', name: 'Feuille PET transparente 0,30 mm', type: 'Inventory', category: 'PLASTIQUE', unit: 'FEUILLE', inventory: 410, unitCost: 2.1, unitPrice: 3.4 }),
  D({ number: '4000', name: 'Colle blanche PVA — seau 18 kg', type: 'Inventory', category: 'ADHESIF', unit: 'SEAU', inventory: 31, unitCost: 64, unitPrice: 0 }),
  D({ number: '4010', name: 'Ruban adhésif double face 12 mm', type: 'Inventory', category: 'ADHESIF', unit: 'ROULEAU', inventory: 220, unitCost: 3.85, unitPrice: 0 }),
  D({ number: '5000', name: 'Palette de bois 40 × 48 po', type: 'Non-Inventory', category: 'EMBALLAGE', unit: 'UNITE', inventory: null, unitCost: 14, unitPrice: 0 }),
  D({ number: '5010', name: 'Pellicule étirable 18 po', type: 'Inventory', category: 'EMBALLAGE', unit: 'ROULEAU', inventory: 48, unitCost: 21.5, unitPrice: 0 }),
  D({ number: '6000', name: 'Matrice de découpe sur mesure', type: 'Service', category: 'SERVICES', unit: 'UNITE', inventory: null, unitCost: 0, unitPrice: 0 }),
  D({ number: '6010', name: 'Transport — livraison locale', type: 'Service', category: 'SERVICES', unit: 'UNITE', inventory: null, unitCost: 0, unitPrice: 0 }),
  D({ number: '1900', name: 'Carton SBS 16 pt (ancien format, discontinué)', type: 'Inventory', category: 'CARTON', unit: 'FEUILLE', inventory: 120, unitCost: 0.85, unitPrice: 1.3, blocked: true }),
];
/** The item list columns, made up for the demo: reorder points, what is on orders, parent category. */
const PARENT: Record<string, string> = { CARTON: 'MP', ONDULE: 'MP', ENCRE: 'MP', FILM: 'MP', PLASTIQUE: 'MP', ADHESIF: 'MP', EMBALLAGE: 'EMB', SERVICES: 'SRV' };
const withDemoColumns = (rows: BcItemRow[]): BcItemRow[] =>
  rows.map((r, i) => {
    const stocked = r.type === 'Inventory';
    const onSales = stocked && i % 3 === 0 ? Math.min(120 * ((i % 4) + 1), Math.floor((r.inventory ?? 0) / 2)) : 0;
    return {
      ...r,
      itemReference: i % 5 === 0 ? `REF-${r.number}` : '',
      reorderPoint: stocked ? (r.category === 'CARTON' || r.category === 'ONDULE' ? 2000 : 10) : 0,
      availableInventory: r.inventory == null ? null : r.inventory - onSales,
      parentCategory: PARENT[r.category] ?? '',
      substitutesExist: r.number === '1000' || r.number === '3000',
      assemblyBom: false,
      productionBomNo: r.number === '1000' ? 'BO1000' : '',
      qtyOnProdOrder: stocked && i % 4 === 1 ? 500 : 0,
      qtyOnSalesOrder: onSales,
      routingNo: r.number === '1000' ? 'ROUT-01' : '',
    };
  });

const DEMO_CATEGORIES: BcItemCategory[] = [
  { code: 'ADHESIF', name: 'Adhésifs' },
  { code: 'CARTON', name: 'Cartons' },
  { code: 'EMBALLAGE', name: 'Emballage et expédition' },
  { code: 'ENCRE', name: 'Encres et vernis' },
  { code: 'FILM', name: 'Films de lamination' },
  { code: 'ONDULE', name: 'Ondulé' },
  { code: 'PLASTIQUE', name: 'Plastiques' },
  { code: 'SERVICES', name: 'Services' },
];

const demoFilter = (q: string, f: BcItemFilters) => {
  const s = q.trim().toLowerCase();
  return withDemoColumns(DEMO_ITEMS).filter(
    (i) =>
      (!s || i.number.toLowerCase().startsWith(s) || i.name.toLowerCase().includes(s)) &&
      (!f.type || i.type === f.type) &&
      (!f.category || i.category === f.category) &&
      (!f.inStock || (i.inventory ?? 0) > 0) &&
      (!f.hideBlocked || !i.blocked),
  );
};

const qs = (q: string, skip: number, f: BcItemFilters) => {
  const p = new URLSearchParams({ q, skip: String(skip), top: String(PAGE) });
  if (f.type) p.set('type', f.type);
  if (f.category) p.set('category', f.category);
  if (f.inStock) p.set('inStock', '1');
  if (f.hideBlocked) p.set('hideBlocked', '1');
  return p.toString();
};

/* ---------- read-only access ---------- */

/** Search by number or description, with filters. `skip` pages through the results. */
export async function listBcItems(q: string, skip = 0, f: BcItemFilters = {}): Promise<BcItemsPage> {
  if (API_MODE) return api(`/bc/items?${qs(q, skip, f)}`);
  if (await devBcLive()) return devGet(`/items?${qs(q, skip, f)}`);
  const rows = demoFilter(q, f);
  return { rows: rows.slice(skip, skip + PAGE), hasMore: rows.length > skip + PAGE, listColumns: true };
}

export async function listBcItemCategories(): Promise<BcItemCategory[]> {
  if (API_MODE) return api('/bc/items/categories');
  if (await devBcLive()) return devGet('/items/categories');
  return DEMO_CATEGORIES;
}

/** Every field Business Central gives for one item. */
export async function getBcItem(number: string): Promise<Record<string, unknown> | null> {
  const notFound = (e: unknown) => (e as { status?: number }).status === 404;
  if (API_MODE) {
    try {
      return await api<Record<string, unknown>>(`/bc/items/${encodeURIComponent(number)}`);
    } catch (e) {
      if (notFound(e)) return null;
      throw e;
    }
  }
  if (await devBcLive()) {
    try {
      return await devGet<Record<string, unknown>>(`/items/${encodeURIComponent(number)}`);
    } catch (e) {
      if (notFound(e)) return null;
      throw e;
    }
  }
  const i = DEMO_ITEMS.find((x) => x.number === number);
  if (!i) return null;
  return {
    id: i.id, number: i.number, displayName: i.name, displayName2: i.name2, type: i.type, itemCategoryCode: i.category, baseUnitOfMeasureCode: i.unit,
    inventory: i.inventory ?? 0, unitCost: i.unitCost, unitPrice: i.unitPrice, priceIncludesTax: false, blocked: i.blocked, gtin: i.gtin,
    generalProductPostingGroupCode: i.genProdGroup, inventoryPostingGroupCode: i.invPostingGroup, taxGroupCode: 'TPS-TVQ', lastModifiedDateTime: i.modified,
  };
}
