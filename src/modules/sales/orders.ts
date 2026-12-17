/** Ventes → Commandes: Business Central sales orders, live and read only (needs the Imago server). */
import { API_MODE, api } from '@/data/db';
import type { OrderDetail, OrdersHistory, OrdersOverview } from './orderTypes';

const needServer = () => new Error('Disponible avec le serveur Imago (Business Central). / Available with the Imago server (Business Central).');

/** Every open order with its quantities and invoices, plus this month's invoiced orders (kept 2 minutes on the server). */
export async function getOverview(fresh = false): Promise<OrdersOverview> {
  if (!API_MODE) throw needServer();
  return api<OrdersOverview>(`/bc/sales-orders/overview${fresh ? '?fresh=1' : ''}`);
}

/** Orders invoiced over the last 1 to 5 years, rebuilt from their invoices (kept 10 minutes on the server). */
export async function getHistory(years: number, fresh = false): Promise<OrdersHistory> {
  if (!API_MODE) throw needServer();
  return api<OrdersHistory>(`/bc/sales-orders/history?years=${years}${fresh ? '&fresh=1' : ''}`);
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

