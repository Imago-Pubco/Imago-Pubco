/** Ventes → Commandes: Business Central sales orders, live and read only (needs the Imago server). */
import { API_MODE, api } from '@/data/db';
import type { OrderDetail, OrderRow } from './orderTypes';

const needServer = () => new Error('Disponible avec le serveur Imago (Business Central). / Available with the Imago server (Business Central).');

export async function listOrders(q: string, openOnly: boolean, skip = 0, top = 50): Promise<{ rows: OrderRow[]; hasMore: boolean }> {
  if (!API_MODE) throw needServer();
  return api(`/bc/sales-orders?q=${encodeURIComponent(q)}&open=${openOnly ? 1 : 0}&skip=${skip}&top=${top}`);
}

export async function getOrder(no: string): Promise<OrderDetail | null> {
  if (!API_MODE) throw needServer();
  try {
    return await api<OrderDetail>(`/bc/sales-orders/${encodeURIComponent(no)}`);
  } catch (e) {
    if ((e as { status?: number }).status === 404) return null;
    throw e;
  }
}

/** Shipping state from the lines: everything shipped, part of it, or nothing yet. */
export function shipState(o: { fullyShipped: boolean }, lines?: { quantity: number; shipped: number }[]): 'done' | 'partial' | 'open' {
  if (o.fullyShipped) return 'done';
  if (lines?.some((l) => l.shipped > 0)) return 'partial';
  return 'open';
}
