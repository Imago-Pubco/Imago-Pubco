/** Materials that come from Business Central items. Pure: no React, no network. */
import type { Material } from './types';

/** What the BC item looked like at the last import (`unitCost` is BC's cost per unit, here per sheet). */
export interface BcItemLite {
  no: string;
  name: string;
  unitCost: number;
  blocked?: boolean;
  /** BC item category code. */
  category?: string;
}

export type MaterialSource = 'portal' | 'bc' | 'modified';

const area = (m: Pick<Material, 'sheetWidthMm' | 'sheetHeightMm'>) => ((m.sheetWidthMm ?? 0) * (m.sheetHeightMm ?? 0)) / 1_000_000;

/** BC unit cost (per sheet) → cost per m², when the sheet size is known. */
export function costPerM2From(unitCost: number, m: Pick<Material, 'sheetWidthMm' | 'sheetHeightMm'>): number | undefined {
  const a = area(m);
  return a > 0 && unitCost > 0 ? Math.round((unitCost / a) * 10_000) / 10_000 : undefined;
}

/** `bc`: unchanged since the last import · `modified` (shown as Imago-override): a BC material edited in Imago · `portal` (shown as Imago): never came from BC. */
export function materialSource(m: Material): MaterialSource {
  if (!m.bcNo || !m.bc) return 'portal';
  if (m.name !== m.bc.name) return 'modified';
  if ((m.bcUnitCost ?? 0) !== m.bc.unitCost) return 'modified';
  // The cost per m² of a BC row is derived from the BC cost and the sheet size (0 while the size is unknown): any other value is an override.
  const expected = costPerM2From(m.bcUnitCost ?? 0, m) ?? 0;
  if (Math.abs(expected - m.costPerM2) > 0.005) return 'modified';
  return 'bc';
}

/** The fields the portal can edit on a BC material and that a "restore" puts back. */
export function restoreFromBc(m: Material): Material {
  if (!m.bc) return m;
  const cost = costPerM2From(m.bc.unitCost, m);
  return { ...m, name: m.bc.name, bcUnitCost: m.bc.unitCost, costPerM2: cost ?? 0 };
}

/** The BC item categories already imported: what "Sync with BC" re-reads. */
export function syncCategories(list: Material[]): string[] {
  return [...new Set(list.filter((m) => m.bcNo && m.bc).map((m) => m.bcCategory ?? ''))];
}

export interface ImportResult {
  materials: Material[];
  added: number;
  updated: number;
  /** BC changed but the portal copy was edited: the portal values were kept and only the BC reference moved. */
  keptEdits: number;
  unchanged: number;
}

/**
 * Merges BC items into the material list. Portal-only materials are never touched. A BC material that nobody edited follows BC;
 * an edited one keeps its portal values (only the BC reference is refreshed, so the row stays flagged as modified).
 */
export function mergeBcItems(existing: Material[], items: BcItemLite[], defaults: Pick<Material, 'category' | 'caliper'>, now: string, newId: () => string): ImportResult {
  const byNo = new Map(existing.filter((m) => m.bcNo).map((m) => [m.bcNo as string, m]));
  const out = [...existing];
  let added = 0, updated = 0, keptEdits = 0, unchanged = 0;
  for (const it of items) {
    if (it.blocked) continue;
    const cur = byNo.get(it.no);
    const ref = { name: it.name, unitCost: it.unitCost, syncedAt: now };
    if (!cur) {
      // A new item of a category already imported takes the material category of its siblings.
      const sibling = out.find((m) => m.bcNo && m.bcCategory === (it.category ?? ''));
      out.push({ id: newId(), code: it.no, name: it.name, category: sibling?.category ?? defaults.category, caliper: defaults.caliper, costPerM2: 0, bcNo: it.no, bcCategory: it.category ?? '', bcUnitCost: it.unitCost, bc: ref });
      added++;
      continue;
    }
    const i = out.findIndex((m) => m.id === cur.id);
    if (materialSource(cur) === 'modified') {
      out[i] = { ...cur, bc: ref };
      keptEdits++;
    } else if (cur.bc?.name === it.name && cur.bc.unitCost === it.unitCost) {
      out[i] = { ...cur, bc: ref };
      unchanged++;
    } else {
      out[i] = { ...cur, name: it.name, bcUnitCost: it.unitCost, costPerM2: costPerM2From(it.unitCost, cur) ?? 0, bc: ref };
      updated++;
    }
  }
  return { materials: out, added, updated, keptEdits, unchanged };
}
