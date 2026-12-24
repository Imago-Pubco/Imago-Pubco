import type { WorkOrder } from './types';

/**
 * Production docket v2 (the shop's "docket de production" model): one editable sheet per work order — information,
 * preparation checklists, purchased materials, machine and labour budget, transport and sign-offs. It is stored on the
 * work order itself (`WorkOrder.docket`), so it follows the order and needs no collection of its own.
 * Numeric cells are kept as text, the way people type them ("5 h", "174,50"); `num()` reads the number out of them.
 */

export interface DocketCheck {
  label: string;
  done: boolean;
  /** Free text: the day it was done. */
  date: string;
  /** Not needed for this job: it holds nothing back. */
  na?: boolean;
  /** Who ticked it, when it was ticked on the production file. */
  by?: string;
}

export interface DocketMaterialRow {
  /** Set when the row comes from the estimate (a stable id), so a refresh keeps what people typed in the other columns. */
  key?: string;
  material: string;
  code: string;
  supplier: string;
  qty: string;
  extra: string;
  total: string;
  budget: string;
  /** What was really paid; empty = the budget. */
  costReal?: string;
  po: string;
  receipt: string;
}

export interface DocketProdRow {
  key?: string;
  operation: string;
  crew: string;
  rate: string;
  hoursAllocated: string;
  budget: string;
  hoursReal: string;
  /** Waste really made (the job card's rejected quantity). */
  wasteReal?: string;
  costReal: string;
}

export interface DocketWarnRow {
  point: string;
  why: string;
  action: string;
}

export interface Docket {
  title: string;
  client: string;
  po: string;
  delivery: string;
  bcNo: string;
  qty: string;
  spec: string;
  processes: string;
  certification: string[];
  repetition: string[];
  blanket: string[];
  prepCommercial: DocketCheck[];
  prepStudio: DocketCheck[];
  prepProduction: DocketCheck[];
  materials: DocketMaterialRow[];
  production: DocketProdRow[];
  totalHours: string;
  billing: string[];
  clientBudget: string;
  method: string[];
  address: string;
  packaging: string;
  carrier: string;
  transportNo: string;
  transportCost: string;
  realDelivery: string;
  deliverySlip: boolean;
  notes: string;
  warnings: DocketWarnRow[];
  approvals: [string, string, string];
  /** Set when the docket reads its estimate: which fields come from it (read only here) and a fingerprint to see when it changed. */
  link?: { estimateId: string; no: string; locked: string[]; sig: string };
}

export const CERTIFICATIONS = ['FSC', 'Mixte', 'Recyclé'];
export const REPETITIONS = ['Oui', 'Changement', 'Non'];
export const BLANKET = ['Oui', 'Non'];
export const BILLING = ['Inclus au prix', 'À facturer'];
export const METHODS = ['Ramassage client', 'Interne Pubco', 'Transporteur client', 'Transporteur externe'];

export const emptyMaterial = (): DocketMaterialRow => ({ material: '', code: '', supplier: '', qty: '', extra: '', total: '', budget: '', po: '', receipt: '' });
export const emptyProd = (): DocketProdRow => ({ operation: '', crew: '', rate: '', hoursAllocated: '', budget: '', hoursReal: '', costReal: '' });
export const emptyWarn = (): DocketWarnRow => ({ point: '', why: '', action: '' });

const checks = (labels: string[]): DocketCheck[] => labels.map((label) => ({ label, done: false, date: '' }));

/** Readable day for the delivery field ("28 décembre 2026"). */
export function longDay(iso: string): string {
  if (!iso) return '';
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('fr-CA', { day: 'numeric', month: 'long', year: 'numeric' });
}

/** A fresh docket for a work order: the order's own data filled in, the standard checklists ready, the rest empty. */
export function newDocket(wo: WorkOrder): Docket {
  return {
    title: wo.project || '',
    client: wo.customer || '',
    po: '',
    delivery: longDay(wo.dueDate),
    bcNo: '',
    qty: wo.quantity ? String(wo.quantity) : '',
    spec: wo.specSummary || '',
    processes: '',
    certification: [],
    repetition: [],
    blanket: [],
    prepCommercial: checks(['Liste des matières premières', 'Estimation', 'PO client reçu', 'Formulaire d’achat complété', 'Modèle client (référence)']),
    prepStudio: checks(['Die line pour prototype', 'Prototype', 'Approbation couleur', 'Présentation 3D', 'PPS approuvé', 'PDF approuvé', 'Die line finale approuvée']),
    prepProduction: checks(['Matrice : existante / nouvelle', 'Guide de production', 'Guide de tolérance qualité', '']),
    materials: [emptyMaterial(), emptyMaterial(), emptyMaterial(), emptyMaterial()],
    production: [emptyProd(), emptyProd(), emptyProd(), emptyProd()],
    totalHours: '',
    billing: [],
    clientBudget: '',
    method: [],
    address: '',
    packaging: '',
    carrier: '',
    transportNo: '',
    transportCost: '',
    realDelivery: '',
    deliverySlip: false,
    notes: wo.notes || '',
    warnings: [],
    approvals: ['', '', ''],
  };
}

/** The number typed in a cell: "174,50" → 174.5, "5 h" → 5, "1 022,50 $" → 1022.5, nothing → 0. */
export function num(s: string | undefined): number {
  const v = parseFloat(String(s ?? '').replace(/[^\d,.\-]/g, '').replace(',', '.'));
  return Number.isFinite(v) ? v : 0;
}

/** Hours typed as "1,5", "1.5", "1:30" or "1h30" → hours; empty or unreadable → none. */
export function hoursFromText(s: string): number | undefined {
  const v = s.trim().replace(',', '.');
  if (!v) return undefined;
  const m = v.match(/^(\d+)\s*[:hH]\s*(\d{1,2})?$/);
  if (m) return Number(m[1]) + Number(m[2] ?? 0) / 60;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

export function sumBy<T>(rows: T[], pick: (r: T) => string): number {
  return rows.reduce((s, r) => s + num(pick(r)), 0);
}

/** Column total as text, or nothing when no row has a number (an empty column shows no "0"). */
export function sumText<T>(rows: T[], pick: (r: T) => string): string {
  return rows.some((r) => /\d/.test(pick(r))) ? plain(sumBy(rows, pick)) : '';
}

export interface DocketTotals {
  materials: number;
  sheets: number;
  labour: number;
  total: number;
  materialsPct: number;
  labourPct: number;
  qty: number;
}

export function docketTotals(d: Docket): DocketTotals {
  const materials = sumBy(d.materials, (r) => r.budget);
  const labour = sumBy(d.production, (r) => r.budget);
  const total = materials + labour;
  return {
    materials,
    sheets: sumBy(d.materials, (r) => r.total),
    labour,
    total,
    materialsPct: total ? (materials / total) * 100 : 0,
    labourPct: total ? (labour / total) * 100 : 0,
    qty: num(d.qty),
  };
}

export function money(n: number): string {
  return `${n.toLocaleString('fr-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;
}

export function plain(n: number): string {
  return n.toLocaleString('fr-CA', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });
}
