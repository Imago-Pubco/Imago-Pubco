/**
 * Work orders: created by the server when a customer-accepted quote goes to production.
 * The production manager plans the order and delegates tasks to the team.
 * Collection `wo.orders` (the server creates rows; the browser edits them).
 */
import type { L } from '@/i18n';
import type { AccountLink } from '../estimating/types';
import type { BcOrderLink } from '../sales/opportunities';
import type { Docket } from './docket';

export type WorkOrderStatus = 'new' | 'planned' | 'in_progress' | 'hold' | 'done' | 'shipped' | 'cancelled';

/** The statuses of the board and of the status pickers. A cancelled file is set from the file's Actions menu only. */
export const WO_STATUSES: WorkOrderStatus[] = ['new', 'planned', 'in_progress', 'hold', 'done', 'shipped'];

/** Every status a production file can be in, cancelled included (lists and filters). */
export const WO_STATUSES_ALL: WorkOrderStatus[] = [...WO_STATUSES, 'cancelled'];

export const WO_STATUS_LABEL: Record<WorkOrderStatus, L> = {
  new: { fr: 'Nouveau', en: 'New' },
  planned: { fr: 'Planifié', en: 'Planned' },
  in_progress: { fr: 'En production', en: 'In production' },
  hold: { fr: 'En pause', en: 'On hold' },
  done: { fr: 'Terminé', en: 'Done' },
  shipped: { fr: 'Expédié', en: 'Shipped' },
  cancelled: { fr: 'Annulé', en: 'Cancelled' },
};

/** The planner's choice of machine for an operation. `reason`: why it is not the estimate's. */
export interface PlannedMachine {
  center: string;
  machine: string;
  by: string;
  at: string;
  reason?: string;
}

export type Department = 'prepress' | 'printing' | 'diecutting' | 'finishing' | 'assembly' | 'shipping' | 'other';

export const DEPARTMENTS: Department[] = ['prepress', 'printing', 'diecutting', 'finishing', 'assembly', 'shipping', 'other'];

export const DEPARTMENT_LABEL: Record<Department, L> = {
  prepress: { fr: 'Prépresse', en: 'Prepress' },
  printing: { fr: 'Impression', en: 'Printing' },
  diecutting: { fr: 'Découpe', en: 'Die-cutting' },
  finishing: { fr: 'Finition', en: 'Finishing' },
  assembly: { fr: 'Assemblage', en: 'Assembly' },
  shipping: { fr: 'Expédition', en: 'Shipping' },
  other: { fr: 'Autre', en: 'Other' },
};

export type TaskStatus = 'todo' | 'doing' | 'done' | 'blocked';

export const TASK_STATUSES: TaskStatus[] = ['todo', 'doing', 'done', 'blocked'];

export const TASK_STATUS_LABEL: Record<TaskStatus, L> = {
  todo: { fr: 'À faire', en: 'To do' },
  doing: { fr: 'En cours', en: 'Doing' },
  done: { fr: 'Fait', en: 'Done' },
  blocked: { fr: 'Bloqué', en: 'Blocked' },
};

export interface WorkOrderTask {
  id: string;
  title: string;
  department: Department;
  /** User id; '' = nobody yet. */
  assigneeId: string;
  status: TaskStatus;
  /** Calendar day, YYYY-MM-DD. */
  dueAt?: string;
  /** Planned hours (the planning adds them up per day and work centre). */
  hours?: number;
  notes?: string;
}

export interface WorkOrderHistoryEntry {
  at: string;
  /** User id or 'system'. */
  by: string;
  text: string;
}

/** Fields of the production file sheet (Informations de base). All optional; empty = nothing typed. */
export interface FileSheet {
  deliveryTime?: string;
  previousFile?: string;
  fileType?: string;
  proofDate?: string;
  proofTime?: string;
  approvalMethod?: string;
  overPct?: string;
  overMax?: string;
  samples?: string;
  glAccount?: string;
  /** Contact chosen for "Vendu à" and for "Facturé à". */
  contact?: string;
  billContact?: string;
}

/** What people type on one line of the purchasing form (the shop's "Formulaire d'achats pour Projet"); empty = what the estimate gives. */
export interface PurchaseLine {
  code?: string;
  supplier?: string;
  qty?: string;
  budget?: string;
  needBy?: string;
  po?: string;
  received?: string;
  /** The goods or the work came in. */
  got?: boolean;
}

/** The purchasing form of a production file: PO, certification, the lines added by hand and the typed values. */
export interface PurchaseForm {
  po?: string;
  fsc?: boolean;
  mixed?: boolean;
  recycled?: boolean;
  /** Lines added by hand (the others come from the estimate). */
  extra?: { key: string; product: string; kind?: string }[];
  lines?: Record<string, PurchaseLine>;
  /** Estimate lines taken off the form. */
  hidden?: string[];
}

/** What the shop floor records on one operation: people, rejects, time spent (and the running timer), notes. */
export interface OpWork {
  /** Number of people, when it differs from the estimate. */
  crew?: number;
  /** Quantity rejected. */
  rejects?: number;
  /** Hours already spent (without the timer that is running). */
  spentH?: number;
  /** When the running timer was started (ISO); absent when stopped. */
  startedAt?: string;
  finishedAt?: string;
  note?: string;
  /** What Prod Floor recorded; while its state is not 'stop', its timer is the one that counts. */
  floor?: { state: string; machine: string; by: string; good: number; hours: number };
}

export interface WorkOrder {
  id: string;
  /** WO-YY-NNNN */
  no: string;
  requestId: string;
  quoteId: string;
  estimateId: string;
  /** Server-owned: the customer's permanent account (est.clients id). */
  accountId?: string | null;
  accountLink?: AccountLink | null;
  /** Server-owned: the Business Central order confirmed for this file. */
  bcOrder?: BcOrderLink | null;
  customer: string;
  contact: string;
  project: string;
  /** Plain-language summary of what is produced. */
  specSummary: string;
  /** Sales representative (user id), copied from the estimate or chosen when the file is created by hand. */
  representativeId?: string;
  /** Names of the items built (from the estimate, or typed when the file is created by hand). */
  itemNames?: string[];
  quantity: number;
  unitPrice: number;
  total: number;
  /** YYYY-MM-DD */
  dueDate: string;
  status: WorkOrderStatus;
  /** Production manager user id; '' = unassigned. */
  managerId: string;
  tasks: WorkOrderTask[];
  notes: string;
  /** Production docket (v2): the editable production file of this order; absent until it is first opened. */
  docket?: Docket;
  /** What people tick on the production file: operations printed / done and purchases ordered (keys come from the estimate). */
  fileState?: { printed: string[]; done: string[]; ordered: string[]; /** What the shop floor records on each operation's job card, by operation key. */ opWork?: Record<string, OpWork>; /** The order people gave the operations (keys); empty = the estimate's order. */ opOrder?: string[]; /** The day each operation of the estimate is planned (YYYY-MM-DD), by operation key: set from the planning calendar. */ opDates?: Record<string, string>; /** Requisitions made from this file's purchases. */ requisitionIds?: string[]; /** Pull Sheets asked for, by operation key; none for an operation not listed. */ pullSheets?: Record<string, import('./pullSheets').PullRule>; /** Machine the planner chose, by operation key; the estimate's own stays in the estimate. */ opMachines?: Record<string, PlannedMachine> };
  /** Basic information of the production file: what people type next to what the estimate gives. */
  sheet?: FileSheet;
  /** Purchasing form of the file (materials to buy, supplier, dates, purchase order, balance). */
  purchaseForm?: PurchaseForm;
  /** Production notes, added one by one (the older single `notes` text stays as the first entry). */
  notesLog?: { id: string; at: string; by: string; text: string }[];
  createdAt: string;
  updatedAt: string;
  history: WorkOrderHistoryEntry[];
}

/** Standard production steps the manager can add with one click. */
export const STANDARD_TASKS: { title: L; department: Department }[] = [
  { title: { fr: 'Approbation de la prépresse', en: 'Prepress approval' }, department: 'prepress' },
  { title: { fr: 'Plaques', en: 'Plates' }, department: 'prepress' },
  { title: { fr: 'Impression', en: 'Printing' }, department: 'printing' },
  { title: { fr: 'Découpe à l’emporte-pièce', en: 'Die-cutting' }, department: 'diecutting' },
  { title: { fr: 'Finition', en: 'Finishing' }, department: 'finishing' },
  { title: { fr: 'Collage et assemblage', en: 'Gluing and assembly' }, department: 'assembly' },
  { title: { fr: 'Contrôle qualité', en: 'Quality control' }, department: 'finishing' },
  { title: { fr: 'Emballage', en: 'Packing' }, department: 'shipping' },
  { title: { fr: 'Expédition', en: 'Shipping' }, department: 'shipping' },
];

/** Today as a calendar day (local time), YYYY-MM-DD. */
export function todayIso(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Still in the shop: neither done nor shipped. */
export function isOpen(wo: Pick<WorkOrder, 'status'>): boolean {
  return wo.status !== 'done' && wo.status !== 'shipped' && wo.status !== 'cancelled';
}

export function isOverdue(wo: WorkOrder, today = todayIso()): boolean {
  return isOpen(wo) && !!wo.dueDate && wo.dueDate < today;
}

/** Whole days from today to the due date (negative when late). */
export function daysUntilDue(wo: WorkOrder, today = todayIso()): number {
  return Math.round((Date.parse(wo.dueDate) - Date.parse(today)) / 86_400_000);
}

export function taskProgress(tasks: WorkOrderTask[]) {
  const total = tasks.length;
  const done = tasks.filter((t) => t.status === 'done').length;
  return { done, total, pct: total ? Math.round((done / total) * 100) : 0 };
}
