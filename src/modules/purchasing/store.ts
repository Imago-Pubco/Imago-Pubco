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
}

export const requisitions = collection<Requisition>('pur.requisitions');
export const purchaseOrders = collection<PurchaseOrder>('pur.orders');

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
