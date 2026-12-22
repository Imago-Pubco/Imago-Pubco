/** The quote broken down line by line: base model, then each component with its prepress, operations and packaging, then the global operations and the shipping. Pure: no React. */
import type { EstimateItem, ItemComponent, ItemOperation, ItemPackaging } from './types';
import { compQty, opCost, opHours, opMaterial, opTotalQty, opUnits, packCost, packCount, shipCost, type ItemPrice } from './extras';
import { stampedComponents } from './ups';
import { PREPRESS_RATE, filesHoursOf, graphicsHoursOf, prepressTotals } from './prepress';

const fin = (n: number) => (Number.isFinite(n) ? n : 0);

/** Columns of the breakdown you can type in, and the operation field each one sets. */
export type EditCol = 'qty' | 'waste' | 'totalQty' | 'speed' | 'hours' | 'crew' | 'cost';
export const EDIT_FIELD: Record<EditCol, keyof ItemOperation> = { qty: 'units', waste: 'waste', totalQty: 'qtyOverride', speed: 'speed', hours: 'hoursOverride', crew: 'crew', cost: 'costOverride' };

export interface DetailRow {
  key: string;
  /** Where the row lives (component id or 'global') and which operation or prepress field it edits. */
  scope?: string;
  opId?: string;
  pp?: 'graphicsHours' | 'hours';
  can?: Partial<Record<EditCol, boolean>>;
  kind: 'line' | 'prepress' | 'op' | 'pack' | 'ship';
  label: string;
  /** Small line under the label (supplier, material, set-up…). */
  note?: string;
  /** Operation figures: units worked on, waste, total quantity, speed, hours, crew. */
  qty?: number;
  waste?: number;
  totalQty?: number;
  speed?: { value: number; unit?: string; efficiency?: number };
  hours?: number | null;
  crew?: number;
  cost: number;
  sell: number;
}

export interface DetailGroup {
  key: string;
  title: string;
  /** Component facts (quantity, ups, paper, inks…). */
  facts?: { qty?: number; share?: number; ups?: number; sets?: number; materialId?: string; process?: ItemComponent['printProcess']; inks?: string };
  rows: DetailRow[];
  cost: number;
  sell: number;
  hours: number;
}

export interface QuoteDetail {
  quantity: number;
  marginPct: number;
  groups: DetailGroup[];
  cost: number;
  margin: number;
  sell: number;
  unit: number;
  hours: number;
  /** price − Σ rows: 0 when every line of the price is shown. */
  gap: number;
}

export function quoteDetail(item: EstimateItem, p: ItemPrice): QuoteDetail {
  const q = p.quantity;
  const m = p.marginPct;
  const sellOf = (cost: number) => (m >= 90 ? cost : cost / (1 - m / 100));
  const groups: DetailGroup[] = [];
  const push = (g: Omit<DetailGroup, 'cost' | 'sell' | 'hours'>) => {
    if (!g.rows.length) return;
    groups.push({ ...g, cost: g.rows.reduce((s, r) => s + r.cost, 0), sell: g.rows.reduce((s, r) => s + r.sell, 0), hours: g.rows.reduce((s, r) => s + (r.hours ?? 0), 0) });
  };
  const row = (r: Omit<DetailRow, 'sell'>): DetailRow => ({ ...r, sell: sellOf(r.cost) });

  const opRow = (o: ItemOperation, qty: number, scope: string): DetailRow => {
    const mat = opMaterial(o, qty);
    const notes = [
      o.supplier,
      mat.cost > 0 ? `${o.matName ?? 'Matériel'} : ${Math.round(mat.qty * 100) / 100} × ${fin(o.matUnitCost ?? 0).toFixed(2)}` : '',
      fin(o.miscCost ?? 0) > 0 ? `${o.miscDesc || 'Divers'} : ${fin(o.miscCost ?? 0).toFixed(2)}` : '',
      fin(o.setup) > 0 ? `Mise en route : ${fin(o.setup).toFixed(2)}` : '',
      fin(o.makeReadyMin ?? 0) > 0 ? `Préparation : ${o.makeReadyMin} min` : '',
      o.replaces ? 'Remplace une étape du modèle de base' : '',
      o.costOverride !== undefined ? 'Coût fixé à la main' : '',
    ].filter(Boolean);
    const hours = opHours(o, qty) ?? (o.unit === 'hour' ? fin(o.amount) : null);
    const hourly = o.unit === 'hour';
    return row({
      key: o.id,
      scope,
      opId: o.id,
      can: { qty: true, waste: true, totalQty: true, speed: hourly, hours: hourly, crew: true, cost: true },
      kind: 'op',
      label: o.name,
      note: notes.join(' · ') || undefined,
      qty: opUnits(o, qty),
      waste: fin(o.waste ?? 0),
      totalQty: opTotalQty(o, qty),
      speed: o.speed && o.speed > 0 ? { value: o.speed, unit: o.speedUnit, efficiency: o.efficiency && o.efficiency !== 100 ? o.efficiency : undefined } : undefined,
      hours,
      crew: o.crew,
      cost: opCost(o, qty),
    });
  };
  const packRow = (pk: ItemPackaging, qty: number): DetailRow =>
    row({
      key: pk.id,
      kind: 'pack',
      label: pk.description || pk.code,
      note: `${packCount(pk, qty)} emballage(s) · ${pk.perPackage} par emballage`,
      qty,
      hours: pk.labourMin ? pk.labourMin / 60 : null,
      cost: packCost(pk, qty),
    });

  // Base model (what the product type alone costs: materials, printing, tooling… after the steps the operations replace).
  push({
    key: 'base',
    title: 'Modèle de base',
    rows: p.lines.filter((l) => l.amount > 0).map((l) => row({ key: l.key, kind: 'line', label: l.key, cost: l.amount })),
  });

  for (const c of stampedComponents(item.components)) {
    const cq = compQty(c, q);
    const pp = prepressTotals(c.prepress);
    const rows: DetailRow[] = [];
    if (graphicsHoursOf(c.prepress) > 0) rows.push(row({ key: `${c.id}:g`, scope: c.id, pp: 'graphicsHours', can: { hours: true }, kind: 'prepress', label: 'Infographie', hours: graphicsHoursOf(c.prepress), note: `${PREPRESS_RATE.cost} $/h`, cost: pp.graphics.cost }));
    if (filesHoursOf(c.prepress) > 0) rows.push(row({ key: `${c.id}:f`, scope: c.id, pp: 'hours', can: { hours: true }, kind: 'prepress', label: 'Traitement des fichiers', hours: filesHoursOf(c.prepress), note: `${PREPRESS_RATE.cost} $/h`, cost: pp.files.cost }));
    if (pp.proofs.cost > 0) rows.push(row({ key: `${c.id}:p`, kind: 'prepress', label: 'Épreuves', cost: pp.proofs.cost, note: (c.prepress.proofs ?? []).map((x) => `${x.qty} × ${x.type}`).join(', ') || undefined }));
    for (const o of c.operations) rows.push(opRow(o, cq, c.id));
    for (const pk of c.packaging) rows.push(packRow(pk, cq));
    push({
      key: c.id,
      title: c.name,
      facts: { qty: cq, share: c.share, ups: c.ups, sets: c.sets, materialId: c.materialId, process: c.printProcess, inks: c.printProcess === 'none' ? undefined : `${c.inksFront}/${c.inksBack}` },
      rows,
    });
  }

  push({ key: 'global', title: 'Opérations globales', rows: [...(item.operations ?? []).map((o) => opRow(o, q, 'global')), ...(item.packaging ?? []).map((pk) => packRow(pk, q))] });
  push({
    key: 'ship',
    title: 'Transport et livraison',
    rows: shipCost(item.shipping) > 0 ? (item.shipping?.shipments ?? []).filter((s) => s.cost > 0).map((s) => row({ key: s.id, kind: 'ship', label: s.name || s.destinationId || 'Livraison', note: s.method, cost: s.cost })) : [],
  });

  const cost = groups.reduce((s, g) => s + g.cost, 0);
  const sell = groups.reduce((s, g) => s + g.sell, 0);
  return { quantity: q, marginPct: m, groups, cost, margin: sell - cost, sell, unit: q > 0 ? sell / q : 0, hours: groups.reduce((s, g) => s + g.hours, 0), gap: p.price - sell };
}

/** Key of one edited cell: scope | operation id (or "pp" for prepress) | field. */
export const editKey = (r: DetailRow, col: EditCol): string => (r.pp ? `${r.scope}|pp|${r.pp}` : `${r.scope}|${r.opId}|${String(EDIT_FIELD[col])}`);

/** The value a cell shows. */
export function cellValue(r: DetailRow, col: EditCol): number | null {
  const v = col === 'qty' ? r.qty : col === 'waste' ? r.waste : col === 'totalQty' ? r.totalQty : col === 'speed' ? r.speed?.value : col === 'hours' ? r.hours : col === 'crew' ? r.crew : r.cost;
  return v === undefined || v === null || !Number.isFinite(v) ? null : v;
}

/** The item with the typed changes applied (nothing is changed in the item itself). */
export function applyEdits(item: EstimateItem, edits: Record<string, number>): EstimateItem {
  const keys = Object.keys(edits);
  if (!keys.length) return item;
  const by = new Map<string, Record<string, number>>();
  const pp = new Map<string, Record<string, number>>();
  for (const k of keys) {
    const [scope, id, field] = k.split('|');
    const bucket = id === 'pp' ? pp : by;
    const mk = id === 'pp' ? scope : `${scope}|${id}`;
    bucket.set(mk, { ...(bucket.get(mk) ?? {}), [field]: edits[k] });
  }
  const patchOps = (ops: ItemOperation[], scope: string) => ops.map((o) => (by.has(`${scope}|${o.id}`) ? { ...o, ...by.get(`${scope}|${o.id}`) } : o));
  return {
    ...item,
    operations: patchOps(item.operations ?? [], 'global'),
    components: (item.components ?? []).map((c) => ({ ...c, operations: patchOps(c.operations, c.id), prepress: pp.has(c.id) ? { ...c.prepress, ...pp.get(c.id) } : c.prepress })),
  };
}
