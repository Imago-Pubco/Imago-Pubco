import { collection } from '@/data/db';
import { API_MODE } from '@/data/db';
import type { L } from '@/i18n';

export type ReqStatus = 'draft' | 'submitted' | 'approved' | 'rejected' | 'ordered';
export type Priority = 'low' | 'normal' | 'urgent';
export type PoStatus = 'open' | 'received' | 'cancelled';

export interface PurLine {
  id: string;
  description: string;
  qty: number;
  unit: string;
  /** Estimated unit price (requisition) or agreed unit price (purchase order). */
  unitPrice: number;
  /** Item code (our own or the supplier's): what is asked for, on the requisition and on the order. */
  code?: string;
  /** The line of the production file's purchasing form this line comes from: what keeps the two linked. */
  sourceKey?: string;
  /** Item (stock) or a ledger account such as freight; an item by default. */
  kind?: 'item' | 'account';
  /** Receipt date asked of the supplier, and the date the supplier promised. */
  requestedAt?: string;
  promisedAt?: string;
  /** The supplier's own reference for the item, the project it is bought for, the bin it goes to and its product posting group. */
  vendorRef?: string;
  projectCode?: string;
  binCode?: string;
  productCode?: string;
}

export interface Requisition {
  id: string;
  no: string;
  title: string;
  requesterId: string;
  department: string;
  neededBy: string;
  priority: Priority;
  status: ReqStatus;
  supplier: string;
  /** The production file (project) the requisition is for, and how it is named ("WO-26-0001 — project"). */
  workOrderId?: string;
  project?: string;
  lines: PurLine[];
  notes: string;
  decisionNote?: string;
  decidedBy?: string;
  poId?: string;
  createdAt: string;
  updatedAt: string;
}

/** The project of a requisition: the one chosen, else the one the title names (requisitions made from a production file). */
export const projectOf = (r: Requisition): string => r.project || (/^WO-[\w-]+ — /.test(r.title) ? r.title : '');

export interface PurchaseOrder {
  id: string;
  no: string;
  requisitionId?: string;
  supplier: string;
  status: PoStatus;
  lines: PurLine[];
  orderedAt: string;
  expectedAt: string;
  notes: string;
  createdBy: string;
  /** Number of the matching purchase order in Business Central (the official record); read-only link, nothing is written to BC. */
  bcNo?: string;
  /* ---- the order card, laid out like Business Central's (all optional: older orders do not have them) ---- */
  vendorNo?: string;
  contact?: string;
  address?: string;
  address2?: string;
  city?: string;
  province?: string;
  postal?: string;
  country?: string;
  documentDate?: string;
  postingDate?: string;
  dueDate?: string;
  vendorInvoiceNo?: string;
  vendorOrderNo?: string;
  vendorShipmentNo?: string;
  yourReference?: string;
  purchaser?: string;
  location?: string;
  currency?: string;
  /** Carrier, payment terms and the "ship to" text printed on the order (blank: Pubco's own address). */
  carrier?: string;
  terms?: string;
  shipTo?: string;
  /** Documents attached to the order (the supplier's confirmation, a quote, the signed PDF…). */
  attachments?: { id: string; name: string }[];
  /** Invoice discount, in percent of the lines. */
  discountPct?: number;
  /** Tax rate in percent (14.975 for Québec GST + QST). */
  taxPct?: number;
  /** What has arrived so far, delivery by delivery (see Réceptions). */
  receipts?: Receipt[];
  /** When the last of it arrived: what the supplier's on-time rate is measured on. */
  receivedAt?: string;
}

/** One delivery against a purchase order: what came in (and what was refused) per line. */
export interface Receipt {
  id: string;
  at: string;
  by?: string;
  note: string;
  lines: { lineId: string; qty: number; refused?: number }[];
}

/** What Imago knows about a supplier beyond Business Central: who to call, usual delay, terms. Autosaved. */
export interface SupplierProfile {
  id: string;
  name: string;
  contact: string;
  email: string;
  phone: string;
  leadDays?: number;
  terms: string;
  notes: string;
}

/** A request for quotation: the same lines sent to several suppliers, their answers side by side. */
export interface RfqQuote {
  supplier: string;
  /** Unit price offered per line (line id). */
  prices: Record<string, number>;
  leadDays?: number;
  terms: string;
  notes: string;
}
export interface Rfq {
  id: string;
  no: string;
  title: string;
  neededBy: string;
  status: 'open' | 'awarded' | 'closed';
  lines: PurLine[];
  quotes: RfqQuote[];
  awarded?: string;
  poId?: string;
  createdAt: string;
}

/** A supplier invoice, matched against the order and what was received. */
export interface SupplierInvoice {
  id: string;
  no: string;
  supplier: string;
  poId?: string;
  date: string;
  dueDate: string;
  /** Amount before taxes, as invoiced. */
  amount: number;
  status: 'new' | 'approved' | 'disputed' | 'paid';
  notes: string;
}

/** A price agreed with a supplier for an item, with quantity breaks and a validity period. */
export interface NegotiatedPrice {
  id: string;
  supplier: string;
  code: string;
  description: string;
  unit: string;
  price: number;
  breaks: { minQty: number; price: number }[];
  validFrom: string;
  validTo: string;
  notes: string;
}

export const requisitions = collection<Requisition>('pur.requisitions');
export const purchaseOrders = collection<PurchaseOrder>('pur.orders');
export const supplierProfiles = collection<SupplierProfile>('pur.suppliers');
export const rfqs = collection<Rfq>('pur.rfqs');
export const supplierInvoices = collection<SupplierInvoice>('pur.invoices');
export const negotiatedPrices = collection<NegotiatedPrice>('pur.prices');

export const REQ_STATUS: { key: ReqStatus; label: L; tone: 'neutral' | 'info' | 'ok' | 'err' | 'accent' }[] = [
  { key: 'draft', label: { fr: 'Brouillon', en: 'Draft' }, tone: 'neutral' },
  { key: 'submitted', label: { fr: 'À approuver', en: 'To approve' }, tone: 'info' },
  { key: 'approved', label: { fr: 'Approuvée', en: 'Approved' }, tone: 'ok' },
  { key: 'rejected', label: { fr: 'Refusée', en: 'Rejected' }, tone: 'err' },
  { key: 'ordered', label: { fr: 'Commandée', en: 'Ordered' }, tone: 'accent' },
];
export const PRIORITIES: { key: Priority; label: L }[] = [
  { key: 'low', label: { fr: 'Faible', en: 'Low' } },
  { key: 'normal', label: { fr: 'Normale', en: 'Normal' } },
  { key: 'urgent', label: { fr: 'Urgente', en: 'Urgent' } },
];
export const PO_STATUS: { key: PoStatus; label: L }[] = [
  { key: 'open', label: { fr: 'Ouverte', en: 'Open' } },
  { key: 'received', label: { fr: 'Reçue', en: 'Received' } },
  { key: 'cancelled', label: { fr: 'Annulée', en: 'Cancelled' } },
];
export const UNITS = ['unité', 'boîte', 'palette', 'rouleau', 'feuille', 'kg', 'L', 'heure'];

export const lineTotal = (l: PurLine) => (Number(l.qty) || 0) * (Number(l.unitPrice) || 0);
export const linesTotal = (lines: PurLine[]) => lines.reduce((s, l) => s + lineTotal(l), 0);

const yy = () => String(new Date().getFullYear()).slice(2);
const nextNo = (prefix: string, existing: string[]) => {
  const max = existing.reduce((m, n) => Math.max(m, parseInt(n.split('-').pop() ?? '0', 10) || 0), 0);
  return `${prefix}-${yy()}-${String(max + 1).padStart(4, '0')}`;
};
export async function nextReqNo() {
  return nextNo('REQ', (await requisitions.list()).map((r) => r.no));
}
export async function nextPoNo() {
  return nextNo('PO', (await purchaseOrders.list()).map((r) => r.no));
}
export async function nextRfqNo() {
  return nextNo('RFQ', (await rfqs.list()).map((r) => r.no));
}

const day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const ts = (n: number) => new Date(Date.now() + n * 864e5).toISOString();

/** Demo data for the browser backend only (the server keeps the real ones). */
const SEED_KEY = 'imago:seed:purchasing';
export async function ensurePurchasingSeeded() {
  if (API_MODE || localStorage.getItem(SEED_KEY) === '1') return;
  const L1 = (id: string, description: string, qty: number, unit: string, unitPrice: number): PurLine => ({ id, description, qty, unit, unitPrice });
  await requisitions.replaceAll([
    { id: 'rq1', no: 'REQ-26-0001', title: 'Carton SBS 18 pt — commande Aurore', requesterId: '', department: 'Production', neededBy: day(10), priority: 'urgent', status: 'submitted', supplier: 'Cascades Papiers', lines: [L1('a', 'Carton SBS 18 pt, feuilles 28 × 40 po', 6000, 'feuille', 0.62), L1('b', 'Palette et cerclage', 2, 'palette', 35)], notes: 'Pour la soumission S26-0003.', createdAt: ts(-2), updatedAt: ts(-2) },
    { id: 'rq2', no: 'REQ-26-0002', title: 'Lames de découpe (platine)', requesterId: '', department: 'Finition', neededBy: day(21), priority: 'normal', status: 'approved', supplier: 'Atelier Matrices Québec', lines: [L1('a', 'Matrice de découpe 5 × 5 × 2 po', 2, 'unité', 420)], notes: '', decisionNote: 'OK, budget confirmé.', createdAt: ts(-6), updatedAt: ts(-4) },
    { id: 'rq3', no: 'REQ-26-0003', title: 'Encre CMJN et solution de mouillage', requesterId: '', department: 'Impression', neededBy: day(30), priority: 'low', status: 'draft', supplier: '', lines: [L1('a', 'Encre process (jeu CMJN)', 4, 'boîte', 275), L1('b', 'Solution de mouillage', 40, 'L', 9.5)], notes: '', createdAt: ts(-1), updatedAt: ts(-1) },
    { id: 'rq4', no: 'REQ-26-0004', title: 'Colle PUR pour boîtes rigides', requesterId: '', department: 'Assemblage', neededBy: day(-3), priority: 'normal', status: 'rejected', supplier: 'Adhésifs Laval', lines: [L1('a', 'Colle PUR, baril 20 kg', 3, 'unité', 310)], notes: '', decisionNote: 'Voir le stock existant avant de recommander.', createdAt: ts(-9), updatedAt: ts(-7) },
  ]);
  await purchaseOrders.replaceAll([
    { id: 'po1', no: 'PO-26-0001', supplier: 'Emballages Cantin', status: 'open', lines: [L1('a', 'Boîtes RSC 12 × 9 × 8 po', 2000, 'unité', 1.18)], orderedAt: ts(-5), expectedAt: day(4), notes: 'Sous-traitance, livraison directe chez le client.', createdBy: '' },
    { id: 'po2', no: 'PO-26-0002', supplier: 'Cascades Papiers', status: 'received', lines: [L1('a', 'Carton SBS 16 pt', 4000, 'feuille', 0.55)], orderedAt: ts(-20), expectedAt: day(-12), notes: '', createdBy: '' },
  ]);
  localStorage.setItem(SEED_KEY, '1');
}
