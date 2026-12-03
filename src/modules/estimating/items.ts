/** Helpers for the items of an estimate. Pure: no React. */
import { uid } from '@/data/db';
import { STYLES } from './catalog';
import { projectTypes } from './stores';
import type { Estimate, EstimateItem, PackagingSpec, PackagingType, ProjectType } from './types';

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
  };
}

/** The items of an estimate; an estimate saved before items existed gets one built from its own spec. */
export function itemsOf(e: Estimate): EstimateItem[] {
  if (e.items) return e.items;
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

/** The chosen quantity of an item (falls back to the first break for items saved before the choice existed). */
export const chosenQty = (it: EstimateItem): number => it.quantity ?? it.quantities[0] ?? 0;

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
