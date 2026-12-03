/** Costs of everything around the base model: operations, packaging and shipping. Pure: no React. */
import type { EstimateItem, EstimatingSettings, ItemOperation, ItemPackaging, ItemShipping, Material } from './types';
import { priceBreaks, type QuantityPrice } from './pricing';

const fin = (n: number) => (Number.isFinite(n) ? n : 0);

/** The chosen quantity of an item (falls back to the first break for items saved before the choice existed). */
export const chosenQty = (it: EstimateItem): number => it.quantity ?? it.quantities[0] ?? 0;

/** Cost of one operation for a quantity. */
export function opCost(op: ItemOperation, qty: number): number {
  const a = fin(op.amount);
  const run = op.unit === 'hour' ? a * op.rate : op.unit === 'unit' ? qty * a * op.rate : op.unit === 'thousand' ? (qty / 1000) * a * op.rate : a * op.rate;
  return fin(run + op.setup);
}

/** Cost of one packaging line for a quantity. */
export function packCost(p: ItemPackaging, qty: number): number {
  return fin(Math.ceil(qty / Math.max(1, p.perPackage)) * p.unitCost);
}

export function shipCost(s: ItemShipping | undefined): number {
  if (!s || s.pickup) return 0;
  return fin(s.shipments.reduce((sum, x) => sum + x.cost, 0));
}

export interface Extras {
  operations: number;
  packaging: number;
  shipping: number;
  total: number;
}

export function itemExtras(item: EstimateItem, qty: number): Extras {
  const comps = item.components ?? [];
  const ops = [...(item.operations ?? []), ...comps.flatMap((c) => c.operations)];
  const packs = [...(item.packaging ?? []), ...comps.flatMap((c) => c.packaging)];
  const operations = ops.reduce((s, o) => s + opCost(o, qty), 0);
  const packaging = packs.reduce((s, p) => s + packCost(p, qty), 0);
  const shipping = shipCost(item.shipping);
  return { operations, packaging, shipping, total: operations + packaging + shipping };
}

export interface ItemPrice extends QuantityPrice {
  extras: Extras;
}

/** The base model's prices plus the operations, packaging and shipping of the item (the margin applies to the total). */
export function itemPriceBreaks(item: EstimateItem, material: Material | undefined, settings: EstimatingSettings, quantities = item.quantities): ItemPrice[] {
  return priceBreaks(item.spec, quantities, item.marginPct, material, settings).map((p) => {
    const extras = itemExtras(item, p.quantity);
    if (!extras.total) return { ...p, extras };
    const cost = p.cost + extras.total;
    const m = p.marginPct;
    const price = m >= 90 ? cost : cost / (1 - m / 100);
    return { ...p, extras, cost, price, margin: price - cost, unitPrice: p.quantity > 0 ? price / p.quantity : 0 };
  });
}

/** Price of an item at its chosen quantity. */
export function itemChosenPrice(item: EstimateItem, material: Material | undefined, settings: EstimatingSettings): ItemPrice | undefined {
  return itemPriceBreaks(item, material, settings, [chosenQty(item)])[0];
}
