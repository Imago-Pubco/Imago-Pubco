/** Helpers for the items of an estimate. Pure: no React. */
import { API_MODE, uid } from '@/data/db';
import { STYLES } from './catalog';
import { estDestinations, estOperations, estPresses, estProducts, projectTypes } from './stores';
import { SEED_DESTINATIONS, SEED_OPERATIONS, SEED_PRESSES, SEED_PRESSES_V2, SEED_PRODUCTS } from './catalogSeeds';
import type { Estimate, EstimateItem, OperationDef, PackagingSpec, PackagingType, ProjectType } from './types';

export const DEFAULT_PROJECT_TYPES: ProjectType[] = [
  { id: 'pt_folding', name: 'Boîte pliante', family: 'folding', description: 'Carton plat, SBS / CRB', active: true },
  { id: 'pt_corrugated', name: 'Carton ondulé', family: 'corrugated', description: 'Caisses, boîtes postales', active: true },
  { id: 'pt_rigid', name: 'Boîte rigide', family: 'rigid', description: 'Carton gris recouvert', active: true },
  { id: 'pt_slipcase', name: 'Étui (slipcase)', family: 'rigid', description: 'Étui rigide pour livre ou coffret', active: true },
  { id: 'pt_display', name: 'Présentoir', family: 'display', description: 'Comptoir, plancher, PLV', active: true },
  { id: 'pt_copacking', name: 'Co-packing', family: 'copacking', description: 'Assemblage, kits, ensachage', active: true },
];

export function blankSpec(type: PackagingType, materialId: string): PackagingSpec {
  return {
    type, style: STYLES[type][0].code, lengthMm: 80, widthMm: 50, heightMm: 150, materialId,
    printProcess: 'offset', colorsOutside: 4, colorsInside: 0, finishes: [], options: [], newDie: true, notes: '',
  };
}

export function newItem(opts: { type: PackagingType; materialId: string; marginPct: number; projectTypeId?: string; name?: string }): EstimateItem {
  return {
    id: uid('itm_'),
    name: opts.name ?? '',
    projectTypeId: opts.projectTypeId,
    spec: blankSpec(opts.type, opts.materialId),
    quantity: 1000,
    quantities: [1000, 5000, 10000],
    marginPct: opts.marginPct,
    notes: '',
    components: [],
    operations: [],
    packaging: [],
    shipping: { pickup: false, shipments: [] },
  };
}

/** The items of an estimate; an estimate saved before items existed gets one built from its own spec. */
export function itemsOf(e: Estimate): EstimateItem[] {
  if (e.items?.length) return e.items;
  return [{
    id: `${e.id}_1`, name: e.project, spec: e.spec, quantity: e.quantities[0], quantities: e.quantities, marginPct: e.marginPct, photo: e.photo,
    dielineFileIds: e.dielineFileIds, studioNotes: e.studioNotes,
  }];
}

/** A one-item view of the estimate, to feed the pricing, the plan and the report (they all read an Estimate). */
export function itemView(e: Estimate, it: EstimateItem): Estimate {
  return {
    ...e, spec: it.spec, quantities: it.quantities, marginPct: it.marginPct, photo: it.photo,
    dielineFileIds: it.dielineFileIds ?? e.dielineFileIds, studioNotes: it.studioNotes ?? e.studioNotes,
  };
}

export { chosenQty } from './extras';
import { chosenQty } from './extras';

/** Quantity breaks with the chosen one first (the legacy readers price the first break). */
const chosenFirst = (it: EstimateItem): number[] => [chosenQty(it), ...it.quantities.filter((q) => q !== chosenQty(it))];

/** Items plus the legacy mirror of the first one, numbered `<estimate no>.<n>`. */
export function withItems(e: Estimate, items: EstimateItem[]): Partial<Estimate> {
  const numbered = items.map((it, i) => ({ ...it, no: e.no ? `${e.no}.${i + 1}` : it.no }));
  const first = numbered[0];
  return first
    ? { items: numbered, spec: first.spec, quantities: chosenFirst(first), marginPct: first.marginPct, photo: first.photo }
    : { items: numbered };
}

/** Adds the standard project types the first time (an empty list would leave the item chooser with nothing). */
let seeding: Promise<void> | null = null;
export function ensureProjectTypes(): Promise<void> {
  seeding ??= (async () => {
    const rows = await projectTypes.list();
    const unique = rows.filter((p, i) => rows.findIndex((x) => x.id === p.id) === i);
    if (unique.length !== rows.length) await projectTypes.replaceAll(unique);
    if (rows.length === 0) for (const p of DEFAULT_PROJECT_TYPES) await projectTypes.insert(p);
  })().finally(() => {
    seeding = null;
  });
  return seeding;
}

/**
 * Dev only, browser backend only: when the dev server has a local dev-seed/operations.json (git-ignored, the shop's own operations),
 * the catalog is replaced by it once, and again whenever that file changes. Nothing of this reaches a build or the real server.
 */
async function devSeedOperations(): Promise<void> {
  if (!import.meta.env.DEV || API_MODE) return;
  try {
    const res = await fetch('/__dev-seed/operations.json');
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) return;
    const text = await res.text();
    // The suppliers' operations (the file only lists the shop's own work) stay from the starting catalog.
    const external = SEED_OPERATIONS.filter((o) => o.kind === 'external');
    const stamp = `${text.length}+${external.length}`;
    if (localStorage.getItem('imago:dev-seed:operations') === stamp) return;
    const rows = JSON.parse(text) as OperationDef[];
    if (!Array.isArray(rows) || rows.length === 0) return;
    await estOperations.replaceAll([...rows.filter((o) => o.kind !== 'external'), ...external]);
    localStorage.setItem('imago:dev-seed:operations', stamp);
  } catch {
    /* no local seed: keep the catalog as it is */
  }
}

let seedingCatalogs: Promise<void> | null = null;
/** Fills the production catalogs (operations, products, destinations, presses) the first time; each list is only filled while empty. */
export function ensureCatalogs(): Promise<void> {
  seedingCatalogs ??= (async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const fill = async <T extends { id: string }>(c: { list(): Promise<T[]>; insert(x: any): Promise<unknown>; replaceAll(x: T[]): Promise<unknown> }, seed: T[]) => {
      const rows = await c.list();
      const unique = rows.filter((p, i) => rows.findIndex((x) => x.id === p.id) === i);
      if (unique.length !== rows.length) await c.replaceAll(unique);
      if (rows.length === 0) for (const s of seed) await c.insert(s);
    };
    await fill(estOperations, SEED_OPERATIONS);
    await fill(estProducts, SEED_PRODUCTS);
    await fill(estDestinations, SEED_DESTINATIONS);
    await fill(estPresses, SEED_PRESSES);
    // Once: add the shop's printing equipment to a catalog that already has presses (a press deleted later stays deleted).
    if (localStorage.getItem('imago:seed:presses-v2') !== '1') {
      const have = new Set((await estPresses.list()).map((p) => p.id));
      for (const p of SEED_PRESSES_V2) if (!have.has(p.id)) await estPresses.insert(p);
      localStorage.setItem('imago:seed:presses-v2', '1');
    }
    await devSeedOperations();
  })().finally(() => {
    seedingCatalogs = null;
  });
  return seedingCatalogs;
}
