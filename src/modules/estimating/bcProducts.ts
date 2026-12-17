/** Packaging products that come from Business Central items. Pure: no React, no network. Same rules as the materials. */
import type { BcItemLite, MaterialSource } from './bcMaterials';
import type { ProductDef } from './types';

export function productSource(p: ProductDef): MaterialSource {
  if (!p.bcNo || !p.bc) return 'portal';
  return p.description !== p.bc.description || p.unitCost !== p.bc.unitCost ? 'modified' : 'bc';
}

export function restoreProduct(p: ProductDef): ProductDef {
  return p.bc ? { ...p, description: p.bc.description, unitCost: p.bc.unitCost } : p;
}

export function productSyncCategories(list: ProductDef[]): string[] {
  return [...new Set(list.filter((p) => p.bcNo && p.bc).map((p) => p.bcCategory ?? ''))];
}

export interface ProductImportResult {
  products: ProductDef[];
  added: number;
  updated: number;
  keptEdits: number;
}

/** Portal-only products are never touched; an unedited BC product follows BC; an edited one keeps the portal values. */
export function mergeBcProducts(existing: ProductDef[], items: BcItemLite[], now: string, newId: () => string): ProductImportResult {
  const byNo = new Map(existing.filter((p) => p.bcNo).map((p) => [p.bcNo as string, p]));
  const out = [...existing];
  let added = 0, updated = 0, keptEdits = 0;
  for (const it of items) {
    if (it.blocked) continue;
    const cur = byNo.get(it.no);
    const ref = { description: it.name, unitCost: it.unitCost, syncedAt: now };
    if (!cur) {
      out.push({ id: newId(), code: it.no, category: it.category ?? '', description: it.name, unitCost: it.unitCost, bcNo: it.no, bcCategory: it.category ?? '', bc: ref });
      added++;
      continue;
    }
    const i = out.findIndex((p) => p.id === cur.id);
    if (productSource(cur) === 'modified') {
      out[i] = { ...cur, bc: ref };
      keptEdits++;
    } else {
      if (cur.bc?.description !== it.name || cur.bc.unitCost !== it.unitCost) updated++;
      out[i] = { ...cur, description: it.name, unitCost: it.unitCost, bc: ref };
    }
  }
  return { products: out, added, updated, keptEdits };
}
