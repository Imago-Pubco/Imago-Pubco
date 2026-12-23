import { stampedComponents } from './ups.ts';
/** Costs of everything around the base model: operations, packaging and shipping. Pure: no React. */
import type { Estimate, EstimateItem, EstimatingSettings, ItemComponent, ItemOperation, ItemPackaging, ItemShipping, Material, OperationDef } from './types';
import { priceBreaks, type CostKey, type QuantityPrice } from './pricing.ts';
import { resolveSettings } from './defaults.ts';
import { itemPrepressCost } from './prepress.ts';

const fin = (n: number) => (Number.isFinite(n) ? n : 0);

/** The chosen quantity of an item (falls back to the first break for items saved before the choice existed). */
export const chosenQty = (it: EstimateItem): number => it.quantity ?? it.quantities[0] ?? 0;

/** Quantity breaks with the chosen one first (the legacy readers price the first break). */
export const chosenFirst = (it: EstimateItem): number[] => [chosenQty(it), ...it.quantities.filter((q) => q !== chosenQty(it))];

/** The items of an estimate; an estimate saved before items existed gets one built from its own spec. */
export function itemsOf(e: Estimate): EstimateItem[] {
  // Only records saved before items existed have no list at all; a new or emptied quote has an empty list and stays empty.
  if (e.items) return e.items;
  return [{
    id: `${e.id}_1`, name: e.project, spec: e.spec, quantity: e.quantities[0], quantities: e.quantities, marginPct: e.marginPct, photo: e.photo,
    dielineFileIds: e.dielineFileIds, studioNotes: e.studioNotes,
  }];
}

/** Cost of one operation for a quantity. */
export function opCost(op: ItemOperation, qty: number): number {
  if (op.costOverride !== undefined && op.costOverride >= 0) return fin(op.costOverride);
  return fin(opLabour(op, qty) + opMaterial(op, qty).cost + fin(op.miscCost ?? 0) + fin(op.transport ?? 0));
}

/** The material linked to the operation: quantity (base ÷ or × factor) and cost. */
export function opMaterial(op: ItemOperation, qty: number): { base: number; auto: number; qty: number; cost: number } {
  const base = opTotalQty(op, qty);
  const f = op.matFactor && op.matFactor > 0 ? op.matFactor : 1;
  // A flat charge (a die, a set-up) is one unit whatever the quantity; otherwise base ÷ × + factor.
  const auto = fin(op.matUnit === 'forfait' ? 1 : op.matOp === 'x' ? base * f : op.matOp === '+' ? base + f : base / f);
  const q = op.matQtyOverride !== undefined && op.matQtyOverride >= 0 ? op.matQtyOverride : auto;
  return { base, auto, qty: fin(q), cost: op.materialId || op.matUnitCost ? fin(q * fin(op.matUnitCost ?? 0)) : 0 };
}

/** Labour (or the subcontract price) of the operation: time × rate, or the quantity rules, plus its set-up. */
export function opLabour(op: ItemOperation, qty: number): number {
  const a = fin(op.amount);
  const total = opTotalQty(op, qty);
  const hours = opHours(op, qty) ?? a;
  const run = op.unit === 'hour' ? hours * op.rate : op.unit === 'unit' ? total * a * op.rate : op.unit === 'thousand' ? (total / 1000) * a * op.rate : a * op.rate;
  // A supplier's minimum charge: the work is never billed under it.
  return fin(Math.max(run + op.setup, op.minCost && op.minCost > 0 ? op.minCost : 0));
}

/** Units the operation works on: its own count (sheets…) or the quantity of the item. */
export const opUnits = (op: ItemOperation, qty: number): number =>
  op.units && op.units > 0 ? op.units : op.basis === 'sheets' && op.ups && op.ups > 0 ? Math.ceil(qty / op.ups) : qty;

/** Total quantity: (units + waste) combined with the factor by the rule (x, ÷ or +). */
export function opTotalQty(op: ItemOperation, qty: number): number {
  return op.qtyOverride !== undefined && op.qtyOverride >= 0 ? op.qtyOverride : opAutoQty(op, qty);
}

/** The computed total quantity, before any value typed over it. */
export function opAutoQty(op: ItemOperation, qty: number): number {
  const base = opUnits(op, qty) + fin(op.waste ?? 0);
  const f = op.qtyFactor ?? 1;
  const total = op.qtyOp === 'x' ? base * f : op.qtyOp === '/' ? (f > 0 ? base / f : base) : op.qtyOp === '+' ? base + f : base;
  return fin(Math.max(0, total));
}

/** Hours worked, when the operation has a speed: make-ready + total quantity ÷ (speed × efficiency). null = the hours are typed. */
export function opHours(op: ItemOperation, qty: number): number | null {
  if (op.unit === 'hour' && op.hoursOverride !== undefined && op.hoursOverride >= 0) return op.hoursOverride;
  if (op.unit !== 'hour' || !(op.speed && op.speed > 0)) return null;
  const eff = (op.efficiency && op.efficiency > 0 ? op.efficiency : 100) / 100;
  return fin((op.makeReadyMin ?? 0) / 60 + opTotalQty(op, qty) / (op.speed * eff));
}

/**
 * The hourly rates an item operation takes from its catalog operation. In the catalog `rate` is the selling rate and `costRate`
 * the shop's cost; the item's "Coûtant" is the cost, and the margin on it gives back the selling rate (cost 45, sell 90 → margin 50 %).
 * Without a cost rate (or not by the hour) the catalog rate is the cost, as before.
 */
export function opRatesFromDef(d: OperationDef): { rate: number; marginPct?: number } {
  if (d.unit === 'hour' && d.costRate && d.costRate > 0 && d.rate > d.costRate) {
    return { rate: d.costRate, marginPct: Math.round(((d.rate - d.costRate) / d.rate) * 1000) / 10 };
  }
  return { rate: d.rate };
}

/** The quantity fields an item operation copies from its catalog operation. */
export function opQtyFromDef(d: OperationDef): Partial<ItemOperation> {
  const [h, m, s] = (d.makeReady ?? '').split(':').map((x) => +x || 0);
  const mr = (h ?? 0) * 60 + (m ?? 0) + (s ?? 0) / 60;
  return {
    basis: d.basis,
    qtyOp: d.qtyOp,
    qtyFactor: d.qtyFactor,
    speed: d.speed,
    speedUnit: d.speedUnit,
    crew: d.crew,
    makeReadyMin: mr > 0 ? Math.round(mr * 100) / 100 : undefined,
    waste: d.wasteStart,
  };
}

/** Cost of one packaging line for a quantity. */
export function packCost(p: ItemPackaging, qty: number): number {
  return fin(packMaterialCost(p, qty) + packLabourCost(p));
}

/** Number of packages needed for a quantity. */
export const packCount = (p: ItemPackaging, qty: number): number => Math.ceil(qty / Math.max(1, p.perPackage));

/** Material line of a packaging: packages × cost of one package. */
export const packMaterialCost = (p: ItemPackaging, qty: number): number => fin(packCount(p, qty) * p.unitCost);

/** Labour line of a packaging: total time × hourly cost. */
export const packLabourCost = (p: ItemPackaging): number => fin(((p.labourMin ?? 0) / 60) * (p.labourRate ?? 0));

export function shipCost(s: ItemShipping | undefined): number {
  if (!s || s.pickup) return 0;
  return fin(s.shipments.reduce((sum, x) => sum + x.cost, 0));
}

export interface Extras {
  prepress: number;
  operations: number;
  packaging: number;
  shipping: number;
  total: number;
}

/** Quantity of a component for a quantity of the item: its share of the quantity (an item made of lots: 800 + 200 = 1 000) times the number of this component in one item ("Nb jeux"). */
export const compMult = (c: ItemComponent): number => (c.share ?? 1) * Math.max(1, c.sets || 1);
export const compQty = (c: ItemComponent, qty: number): number => Math.round(qty * compMult(c));

export function itemExtras(item: EstimateItem, qty: number): Extras {
  const comps = stampedComponents(item.components);
  const operations = (item.operations ?? []).reduce((s, o) => s + opCost(o, qty), 0) + comps.reduce((s, c) => s + c.operations.reduce((t, o) => t + opCost(o, compQty(c, qty)), 0), 0);
  const packaging = (item.packaging ?? []).reduce((s, p) => s + packCost(p, qty), 0) + comps.reduce((s, c) => s + c.packaging.reduce((t, p) => t + packCost(p, compQty(c, qty)), 0), 0);
  const shipping = shipCost(item.shipping);
  const prepress = itemPrepressCost(comps);
  return { prepress, operations, packaging, shipping, total: prepress + operations + packaging + shipping };
}

export interface ItemPrice extends QuantityPrice {
  extras: Extras;
}

/** The base model's prices plus the operations, packaging and shipping of the item (the margin applies to the total). */
export function itemPriceBreaks(item: EstimateItem, material: Material | undefined, settings: EstimatingSettings, quantities = item.quantities): ItemPrice[] {
  const comps = stampedComponents(item.components);
  const allOps = [...(item.operations ?? []), ...comps.flatMap((c) => c.operations)];
  // `replaces` may name several steps of the base model, separated by commas (the labour line is cut + glue + pack).
  const replaced = new Set(allOps.flatMap((o) => (o.replaces ? o.replaces.split(',') : [])));
  const rs = resolveSettings(settings) as Required<EstimatingSettings>;
  return priceBreaks(item.spec, quantities, item.marginPct, material, settings).map((p) => {
    const extras = itemExtras(item, p.quantity);
    if (!extras.total && !replaced.size) return { ...p, extras };
    let lines = p.lines;
    if (replaced.size) {
      // The operations that take the place of a step of the base model remove that step's cost; overhead and freight follow the direct costs.
      const cut: Partial<Record<CostKey, number>> = {};
      for (const k of replaced) cut[partLine(k)] = (cut[partLine(k)] ?? 0) + (p.parts[k] ?? 0);
      lines = lines.map((l) => (cut[l.key] ? { ...l, amount: Math.max(0, l.amount - (cut[l.key] ?? 0)) } : l));
      const replacingOps = (item.operations ?? []).filter((o) => o.replaces).reduce((s, o) => s + opCost(o, p.quantity), 0) + comps.reduce((s, c) => s + c.operations.filter((o) => o.replaces).reduce((t, o) => t + opCost(o, compQty(c, p.quantity)), 0), 0);
      const direct = lines.filter((l) => l.key !== 'overhead' && l.key !== 'freight').reduce((s, l) => s + l.amount, 0) + replacingOps;
      const overhead = (direct * rs.overheadPct) / 100;
      const freight = ((direct + overhead) * rs.freightPct) / 100;
      lines = lines.map((l) => (l.key === 'overhead' ? { ...l, amount: fin(overhead) } : l.key === 'freight' ? { ...l, amount: fin(freight) } : l));
    }
    const cost = lines.reduce((s, l) => s + l.amount, 0) + extras.total;
    const m = p.marginPct;
    const price = m >= 90 ? cost : cost / (1 - m / 100);
    return { ...p, lines, extras, cost, price, margin: price - cost, unitPrice: p.quantity > 0 ? price / p.quantity : 0 };
  });
}

/** Cost line of the base model a step belongs to. */
function partLine(part: string): CostKey {
  if (part === 'print') return 'print';
  if (part === 'die') return 'tooling';
  if (part === 'assemble') return 'assembly';
  if (part.startsWith('fin:')) return 'finishing';
  return 'labor';
}

/** Price of an item at its chosen quantity. */
export function itemChosenPrice(item: EstimateItem, material: Material | undefined, settings: EstimatingSettings): ItemPrice | undefined {
  return itemPriceBreaks(item, material, settings, [chosenQty(item)])[0];
}

/** Selling price that gives a margin on the selling price. */
export const sellOf = (cost: number, marginPct: number) => (marginPct >= 100 ? cost : cost / (1 - marginPct / 100));
/** Selling price of an operation, as its sheet shows it: the typed price, or labour and extras with the margin. */
export const opSell = (o: ItemOperation, qty: number) => {
  const m = o.marginPct ?? 35;
  return (o.sellOverride ?? sellOf(opLabour(o, qty), m)) + sellOf(opMaterial(o, qty).cost, m) + sellOf(o.miscCost ?? 0, m);
};
