import { API_MODE, api, collection, uid } from '@/data/db';
import type { WorkOrder } from './types';

export const workOrders = collection<WorkOrder>('wo.orders');

/**
 * Save a change to one work order and, when `text` is given, append a history entry.
 * `wo` is the row the caller last saw; the history is extended from it.
 */
export function changeWorkOrder(wo: WorkOrder, patch: Partial<WorkOrder>, by: string, text?: string) {
  const now = new Date().toISOString();
  const history = text ? [...wo.history, { at: now, by, text }] : wo.history;
  return workOrders.update(wo.id, { ...patch, history, updatedAt: now });
}

/** Points a file at another estimate. `estimateId` belongs to the server, so on the real backend it goes through a route. */
export async function changeWorkOrderEstimate(wo: WorkOrder, estimate: { id: string; no: string }, by: string) {
  if (API_MODE) return api<{ ok: boolean }>(`/sales/work-orders/${encodeURIComponent(wo.id)}/estimate`, { method: 'POST', body: { estimateId: estimate.id } });
  // The ticks of the old estimate's lines mean nothing for the new one: start them over.
  return changeWorkOrder(wo, { estimateId: estimate.id, fileState: { printed: [], done: [], ordered: [] } }, by, `Estimé de référence : ${estimate.no}`);
}

export interface NewWorkOrder {
  customer: string;
  project: string;
  contact?: string;
  /** YYYY-MM-DD */
  dueDate?: string;
  quantity?: number;
  specSummary?: string;
  managerId?: string;
  representativeId?: string;
  /** The item built (one name). */
  item?: string;
  /** The customer's account, when picked from the list. */
  accountId?: string;
}

/**
 * Creates a production file by hand. The server owns the WO- number, so the real backend gives it out (POST); the
 * browser demo numbers it itself, after the highest one it holds.
 */
export async function createWorkOrder(body: NewWorkOrder, by: string): Promise<WorkOrder> {
  if (API_MODE) return api<WorkOrder>('/sales/work-orders', { method: 'POST', body });
  const rows = await workOrders.list();
  const max = rows.reduce((m, d) => Math.max(m, parseInt(String(d.no ?? '').split('-').pop() ?? '', 10) || 0), 0);
  const at = new Date().toISOString();
  return workOrders.insert({
    id: uid('wo_'),
    no: `WO-${String(new Date().getFullYear()).slice(2)}-${String(max + 1).padStart(4, '0')}`,
    requestId: '',
    quoteId: '',
    estimateId: '',
    ...(body.accountId ? { accountId: body.accountId } : {}),
    customer: body.customer.trim(),
    contact: (body.contact ?? '').trim(),
    project: body.project.trim(),
    specSummary: (body.specSummary ?? '').trim(),
    representativeId: body.representativeId ?? '',
    itemNames: body.item?.trim() ? [body.item.trim()] : [],
    quantity: body.quantity && body.quantity > 0 ? Math.round(body.quantity) : 0,
    unitPrice: 0,
    total: 0,
    dueDate: body.dueDate ?? '',
    status: 'new',
    managerId: body.managerId ?? '',
    tasks: [],
    notes: '',
    createdAt: at,
    updatedAt: at,
    history: [{ at, by: by || 'system', text: 'Créé manuellement' }],
  });
}
