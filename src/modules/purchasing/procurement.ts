/**
 * What the supplier-side pages compute from the purchase orders: what has arrived, how well a supplier delivers,
 * how an invoice compares with what was ordered and received, and whether a price is the one that was agreed.
 * Pure functions, no storage: the pages hand them the rows.
 */
import { API_MODE } from '@/data/db';
import {
  linesTotal, negotiatedPrices, purchaseOrders, rfqs, supplierInvoices, supplierProfiles,
  type NegotiatedPrice, type PurLine, type PurchaseOrder, type Rfq, type SupplierInvoice,
} from './store';

export const dayOf = (iso: string) => iso.slice(0, 10);
export const addDays = (iso: string, n: number) => new Date(new Date(iso).getTime() + n * 864e5).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((new Date(dayOf(b)).getTime() - new Date(dayOf(a)).getTime()) / 864e5);
export const supplierKey = (name: string) => name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'sans-nom';

/* ---------------------------- Receiving ---------------------------- */

/** Quantity of a line that has arrived and was kept (refused units do not count). */
export function receivedQty(po: PurchaseOrder, lineId: string): number {
  let q = 0;
  for (const r of po.receipts ?? []) for (const l of r.lines) if (l.lineId === lineId) q += (Number(l.qty) || 0) - (Number(l.refused) || 0);
  return q;
}
export const refusedQty = (po: PurchaseOrder, lineId: string): number =>
  (po.receipts ?? []).reduce((s, r) => s + r.lines.filter((l) => l.lineId === lineId).reduce((x, l) => x + (Number(l.refused) || 0), 0), 0);
export const remainingQty = (po: PurchaseOrder, l: PurLine) => Math.max(0, (Number(l.qty) || 0) - receivedQty(po, l.id));
export const receivedValue = (po: PurchaseOrder) => po.lines.reduce((s, l) => s + receivedQty(po, l.id) * (Number(l.unitPrice) || 0), 0);
/** Share of the order (by value) that has arrived, 0 to 100. */
export function receivedPct(po: PurchaseOrder): number {
  const tot = linesTotal(po.lines);
  if (po.status === 'received' && !(po.receipts?.length)) return 100;
  if (!tot) return po.status === 'received' ? 100 : 0;
  return Math.min(100, Math.round((receivedValue(po) / tot) * 100));
}
export const isFullyReceived = (po: PurchaseOrder) => po.lines.length > 0 && po.lines.every((l) => remainingQty(po, l) <= 0);

export type DeliveryState = 'late' | 'soon' | 'ontrack' | 'partial-late';
/** Where an open order stands against its promised date. */
export function deliveryState(po: PurchaseOrder, today: string): { state: DeliveryState; days: number } {
  const days = daysBetween(today, po.expectedAt); // negative: late
  if (days < 0) return { state: receivedPct(po) > 0 ? 'partial-late' : 'late', days };
  return { state: days <= 3 ? 'soon' : 'ontrack', days };
}

/* ---------------------------- Suppliers ---------------------------- */

export interface SupplierStats {
  name: string;
  orders: number;
  open: number;
  late: number;
  spent12m: number;
  openValue: number;
  /** Share of fully received orders that arrived on or before the promised date; undefined with none to judge. */
  onTime?: number;
  /** Average days between order and last delivery. */
  avgLead?: number;
  lastOrder?: string;
}

export function supplierStats(name: string, pos: PurchaseOrder[], today: string): SupplierStats {
  const mine = pos.filter((p) => p.supplier.trim().toLowerCase() === name.trim().toLowerCase() && p.status !== 'cancelled');
  const since = addDays(today, -365);
  const done = mine.filter((p) => p.status === 'received' && p.receivedAt);
  const onTimeN = done.filter((p) => dayOf(p.receivedAt!) <= dayOf(p.expectedAt)).length;
  const leads = done.map((p) => daysBetween(p.orderedAt, p.receivedAt!)).filter((d) => d >= 0);
  const open = mine.filter((p) => p.status === 'open');
  return {
    name,
    orders: mine.length,
    open: open.length,
    late: open.filter((p) => dayOf(p.expectedAt) < today).length,
    spent12m: mine.filter((p) => dayOf(p.orderedAt) >= since).reduce((s, p) => s + linesTotal(p.lines), 0),
    openValue: open.reduce((s, p) => s + linesTotal(p.lines) - receivedValue(p), 0),
    onTime: done.length ? Math.round((onTimeN / done.length) * 100) : undefined,
    avgLead: leads.length ? Math.round(leads.reduce((a, b) => a + b, 0) / leads.length) : undefined,
    lastOrder: mine.map((p) => p.orderedAt).sort().pop(),
  };
}

/* ---------------------------- Invoices ---------------------------- */

export interface Match {
  ordered: number;
  received: number;
  invoiced: number;
  /** invoiced minus what it should be (received value once something arrived, else the order). */
  variance: number;
  /** ok: within tolerance; over: billed more than due; under: billed less; none: no order to compare with. */
  verdict: 'ok' | 'over' | 'under' | 'none';
  /** Billed while nothing has arrived yet. */
  notReceived: boolean;
}
const tolerance = (base: number) => Math.max(1, base * 0.01);

export function matchInvoice(inv: SupplierInvoice, po?: PurchaseOrder): Match {
  if (!po) return { ordered: 0, received: 0, invoiced: inv.amount, variance: 0, verdict: 'none', notReceived: false };
  const ordered = linesTotal(po.lines);
  const received = po.status === 'received' && !(po.receipts?.length) ? ordered : receivedValue(po);
  const due = received > 0 ? received : ordered;
  const variance = Math.round((inv.amount - due) * 100) / 100;
  const verdict = Math.abs(variance) <= tolerance(due) ? 'ok' : variance > 0 ? 'over' : 'under';
  return { ordered, received, invoiced: inv.amount, variance, verdict, notReceived: received <= 0 };
}

/* ---------------------------- Negotiated prices ---------------------------- */

const norm = (s: string) => s.trim().toLowerCase();

/** The agreed price for an item from a supplier at a quantity on a date, if there is one in force. */
export function agreedPrice(prices: NegotiatedPrice[], supplier: string, line: Pick<PurLine, 'code' | 'description'>, qty: number, date: string): { price: number; entry: NegotiatedPrice } | undefined {
  const d = dayOf(date);
  const hit = prices.find((p) =>
    norm(p.supplier) === norm(supplier) &&
    (!p.validFrom || p.validFrom <= d) && (!p.validTo || p.validTo >= d) &&
    ((line.code && p.code && norm(p.code) === norm(line.code)) || (!!line.description && norm(p.description) === norm(line.description))));
  if (!hit) return undefined;
  const brk = [...hit.breaks].filter((b) => qty >= b.minQty).sort((a, b) => b.minQty - a.minQty)[0];
  return { price: brk ? brk.price : hit.price, entry: hit };
}

export interface PriceGap { po: PurchaseOrder; line: PurLine; agreed: number; paid: number; extra: number }
/** Order lines priced above what was agreed with that supplier (the extra is what it costs over the order). */
export function priceGaps(pos: PurchaseOrder[], prices: NegotiatedPrice[]): PriceGap[] {
  const out: PriceGap[] = [];
  for (const po of pos) {
    if (po.status === 'cancelled') continue;
    for (const l of po.lines) {
      const a = agreedPrice(prices, po.supplier, l, Number(l.qty) || 0, po.orderedAt);
      if (a && (Number(l.unitPrice) || 0) > a.price + 0.0049) out.push({ po, line: l, agreed: a.price, paid: Number(l.unitPrice) || 0, extra: ((Number(l.unitPrice) || 0) - a.price) * (Number(l.qty) || 0) });
    }
  }
  return out.sort((a, b) => b.extra - a.extra);
}

/** RFQ: the cheapest total among the quotes, per supplier. */
export function quoteTotal(rfq: Rfq, supplier: string): number | undefined {
  const q = rfq.quotes.find((x) => x.supplier === supplier);
  if (!q) return undefined;
  if (rfq.lines.some((l) => !(q.prices[l.id] > 0))) return undefined; // incomplete answer: no total to compare
  return rfq.lines.reduce((s, l) => s + (Number(l.qty) || 0) * q.prices[l.id], 0);
}

/* ---------------------------- Demo data (browser backend only) ---------------------------- */

const SEED2 = 'imago:seed:purchasing2';
const day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const ts = (n: number) => new Date(Date.now() + n * 864e5).toISOString();
const L = (id: string, code: string, description: string, qty: number, unit: string, unitPrice: number): PurLine => ({ id, code, description, qty, unit, unitPrice });

let seeding: Promise<void> | null = null;
/** Demo data for the new pages (browser backend only); runs once even when several pages ask at the same moment. */
export function ensureProcurementSeeded(): Promise<void> {
  if (API_MODE || localStorage.getItem(SEED2) === '1') return Promise.resolve();
  seeding ??= seedProcurement();
  return seeding;
}

async function seedProcurement() {
  const pos: PurchaseOrder[] = [
    { id: 'po3', no: 'PO-26-0003', supplier: 'Cascades Papiers', status: 'open', lines: [L('a', '1000', 'Carton SBS blanchi 18 pt — feuille 28 × 40 po', 12000, 'feuille', 0.97), L('b', '1001', 'Carton SBS blanchi 24 pt — feuille 28 × 40 po', 4000, 'feuille', 1.18)], orderedAt: ts(-16), expectedAt: day(-6), notes: 'Pour les boîtes rigides de janvier.', createdBy: '' },
    { id: 'po4', no: 'PO-26-0004', supplier: 'Adhésifs Laval', status: 'open', lines: [L('a', '4000', 'Colle blanche PVA — seau 18 kg', 24, 'seau', 64), L('b', '4010', 'Ruban adhésif double face 12 mm', 300, 'rouleau', 3.85)], orderedAt: ts(-9), expectedAt: day(2), notes: '', createdBy: '', receipts: [{ id: 'r1', at: ts(-3), note: 'Première palette.', lines: [{ lineId: 'a', qty: 24 }, { lineId: 'b', qty: 100 }] }] },
    { id: 'po5', no: 'PO-26-0005', supplier: 'Encres et Vernis du Nord', status: 'open', lines: [L('a', '2000', 'Encre HP Indigo ElectroInk cyan', 6, 'canette', 118), L('b', '2001', 'Encre HP Indigo ElectroInk magenta', 6, 'canette', 118)], orderedAt: ts(-4), expectedAt: day(1), notes: '', createdBy: '' },
    { id: 'po6', no: 'PO-26-0006', supplier: 'Cascades Papiers', status: 'received', lines: [L('a', '1000', 'Carton SBS blanchi 18 pt — feuille 28 × 40 po', 10000, 'feuille', 0.92)], orderedAt: ts(-60), expectedAt: day(-48), notes: '', createdBy: '', receivedAt: ts(-49), receipts: [{ id: 'r1', at: ts(-49), note: '', lines: [{ lineId: 'a', qty: 10000 }] }] },
    { id: 'po7', no: 'PO-26-0007', supplier: 'Emballages Rive-Sud', status: 'received', lines: [L('a', '1020', 'Microcannelure E — feuille 40 × 48 po', 3000, 'feuille', 0.95)], orderedAt: ts(-45), expectedAt: day(-35), notes: '', createdBy: '', receivedAt: ts(-31), receipts: [{ id: 'r1', at: ts(-31), note: 'Livré 4 jours en retard.', lines: [{ lineId: 'a', qty: 3000 }] }] },
    { id: 'po8', no: 'PO-26-0008', supplier: 'Adhésifs Laval', status: 'received', lines: [L('a', '3000', 'Film de lamination mat 1,2 mil — rouleau', 10, 'rouleau', 312)], orderedAt: ts(-38), expectedAt: day(-28), notes: '', createdBy: '', receivedAt: ts(-29), receipts: [{ id: 'r1', at: ts(-29), note: '', lines: [{ lineId: 'a', qty: 10 }] }] },
    { id: 'po9', no: 'PO-26-0009', supplier: 'Encres et Vernis du Nord', status: 'received', lines: [L('a', '2002', 'Vernis UV brillant — seau 20 L', 4, 'seau', 214.5)], orderedAt: ts(-25), expectedAt: day(-15), notes: '', createdBy: '', receivedAt: ts(-16), receipts: [{ id: 'r1', at: ts(-16), note: '', lines: [{ lineId: 'a', qty: 4 }] }] },
  ];
  const have = new Set((await purchaseOrders.list()).map((p) => p.id));
  for (const p of pos) if (!have.has(p.id)) await purchaseOrders.insert(p);
  // The two original orders get the data the new pages measure on.
  await purchaseOrders.update('po2', { receivedAt: ts(-13), receipts: [{ id: 'r1', at: ts(-13), note: '', lines: [{ lineId: 'a', qty: 4000 }] }] }).catch(() => undefined);

  await supplierProfiles.replaceAll([
    { id: 'cascades-papiers', name: 'Cascades Papiers', contact: 'Marie Tessier', email: 'm.tessier@cascades.example', phone: '514 555 0142', leadDays: 10, terms: 'Net 30', notes: 'Commande minimum : 1 palette.' },
    { id: 'adhesifs-laval', name: 'Adhésifs Laval', contact: 'Éric Gagnon', email: 'ventes@adhesifs-laval.example', phone: '450 555 0178', leadDays: 7, terms: 'Net 45', notes: '' },
    { id: 'encres-et-vernis-du-nord', name: 'Encres et Vernis du Nord', contact: 'Sophie Roy', email: 'sroy@encresnord.example', phone: '418 555 0199', leadDays: 8, terms: 'Net 30', notes: 'Livraison gratuite à partir de 1 000 $.' },
  ]);

  await rfqs.replaceAll([
    {
      id: 'rfq1', no: 'RFQ-26-0001', title: 'Carton 24 pt — commande de janvier', neededBy: day(20), status: 'open', createdAt: ts(-4),
      lines: [L('a', '1001', 'Carton SBS blanchi 24 pt — feuille 28 × 40 po', 8000, 'feuille', 0), L('b', '1010', 'Carton graphique FSC gris 2 mm', 600, 'feuille', 0)],
      quotes: [
        { supplier: 'Cascades Papiers', prices: { a: 1.14, b: 3.4 }, leadDays: 10, terms: 'Net 30', notes: '' },
        { supplier: 'Emballages Rive-Sud', prices: { a: 1.09, b: 3.55 }, leadDays: 14, terms: 'Net 30', notes: 'Prix valide 15 jours.' },
        { supplier: 'Atelier Matrices Québec', prices: { a: 1.21 }, leadDays: 6, terms: 'Net 15', notes: 'Pas de 2 mm en stock.' },
      ],
    },
  ]);

  await supplierInvoices.replaceAll([
    { id: 'inv1', no: 'CP-88231', supplier: 'Cascades Papiers', poId: 'po6', date: day(-47), dueDate: day(-17), amount: 9200, status: 'paid', notes: '' },
    { id: 'inv2', no: 'AL-3304', supplier: 'Adhésifs Laval', poId: 'po4', date: day(-2), dueDate: day(43), amount: 2691, status: 'new', notes: '' },
    { id: 'inv3', no: 'ERS-1190', supplier: 'Emballages Rive-Sud', poId: 'po7', date: day(-30), dueDate: day(0), amount: 3075, status: 'new', notes: '' },
    { id: 'inv4', no: 'EVN-5520', supplier: 'Encres et Vernis du Nord', poId: 'po5', date: day(-1), dueDate: day(29), amount: 1416, status: 'new', notes: '' },
    { id: 'inv5', no: 'AL-3190', supplier: 'Adhésifs Laval', poId: 'po8', date: day(-28), dueDate: day(17), amount: 3120, status: 'approved', notes: '' },
  ]);

  await negotiatedPrices.replaceAll([
    { id: 'np1', supplier: 'Cascades Papiers', code: '1000', description: 'Carton SBS blanchi 18 pt — feuille 28 × 40 po', unit: 'feuille', price: 0.92, breaks: [{ minQty: 20000, price: 0.88 }], validFrom: day(-120), validTo: day(240), notes: 'Entente annuelle 2026.' },
    { id: 'np2', supplier: 'Cascades Papiers', code: '1001', description: 'Carton SBS blanchi 24 pt — feuille 28 × 40 po', unit: 'feuille', price: 1.18, breaks: [{ minQty: 10000, price: 1.12 }], validFrom: day(-120), validTo: day(240), notes: '' },
    { id: 'np3', supplier: 'Adhésifs Laval', code: '4000', description: 'Colle blanche PVA — seau 18 kg', unit: 'seau', price: 64, breaks: [{ minQty: 48, price: 61 }], validFrom: day(-90), validTo: day(25), notes: 'Se termine bientôt : à renégocier.' },
    { id: 'np4', supplier: 'Encres et Vernis du Nord', code: '2000', description: 'Encre HP Indigo ElectroInk cyan', unit: 'canette', price: 115, breaks: [], validFrom: day(-60), validTo: day(300), notes: '' },
  ]);
  localStorage.setItem(SEED2, '1');
}
