/**
 * The prices sent to the customer (Ventes → Envoyer la soumission). Pure, shared by the server and the browser demo.
 *
 * They must be the prices the estimate screen shows: every item, each with its prepress, operations, packaging and shipping.
 *  - one item: one line per quantity break, the chosen quantity first;
 *  - several items: each item at its chosen quantity, and a single line for the whole, since the quantities belong together.
 */
import type { QuoteItem, QuoteLine } from '../sales/types.ts';
import { chosenFirst, itemPriceBreaks, itemsOf, type ItemPrice } from './extras.ts';
import type { Estimate, EstimateItem, EstimatingSettings, Material } from './types';

const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;
const lineOf = (p: ItemPrice): QuoteLine => ({ quantity: p.quantity, unitPrice: round(p.unitPrice, 4), total: round(p.price, 2) });

export interface CustomerPrices {
  lines: QuoteLine[];
  /** Only when the quote has several items. */
  items?: QuoteItem[];
}

/** A line of the quote with what it costs; `cost` is null when a material is missing, never zero. */
export interface CostedLine { quantity: number; revenue: number; cost: number | null }

/** The customer prices with their costs: internal, never sent to the customer. */
export function costedPrices(estimate: Estimate, materials: Material[], settings: EstimatingSettings): { lines: CostedLine[]; prices: { name: string; breaks: ItemPrice[] }[] } {
  const { lines } = customerPrices(estimate, materials, settings);
  if (!lines.length) return { lines: [], prices: [] };
  const items = itemsOf(estimate);
  const materialOf = (it: EstimateItem) => materials.find((m) => m.id === it.spec.materialId);
  const known = items.every(materialOf);
  const prices = items.map((it) => ({ name: it.name, breaks: itemPriceBreaks(it, materialOf(it), settings, [...new Set(chosenFirst(it))]) }));
  const costAt = (i: number) => (prices.length === 1 ? prices[0].breaks[i].cost : prices.reduce((s, p) => s + p.breaks[0].cost, 0));
  return { lines: lines.map((l, i) => ({ quantity: l.quantity, revenue: l.total, cost: known ? round(costAt(i), 2) : null })), prices };
}

/** Customer prices only: never costs or margins. No lines when an item has no quantity to price. */
export function customerPrices(estimate: Estimate, materials: Material[], settings: EstimatingSettings): CustomerPrices {
  const priced = (it: EstimateItem) =>
    itemPriceBreaks(it, materials.find((m) => m.id === it.spec.materialId), settings, [...new Set(chosenFirst(it))]).map(lineOf);
  const items = itemsOf(estimate);
  if (items.length === 1) return { lines: priced(items[0]) };

  const rows: QuoteItem[] = [];
  for (const [i, it] of items.entries()) {
    const line = it.quantity === 0 ? undefined : priced(it)[0];
    if (!line) return { lines: [] };
    rows.push({ name: it.name.trim() || `Article ${i + 1}`, ...line });
  }
  const total = round(rows.reduce((s, r) => s + r.total, 0), 2);
  const quantity = rows[0].quantity;
  return { lines: [{ quantity, unitPrice: round(total / quantity, 4), total }], items: rows };
}
