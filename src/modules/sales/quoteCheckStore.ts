import { API_MODE, api, collection } from '@/data/db';
import { DEFAULT_EST_SETTINGS } from '../estimating/defaults';
import { estimates, materials } from '../estimating/stores';
import type { EstimatingSettings } from '../estimating/types';
import { workOrders } from '../workorders/stores';
import { reconcileQuotes, type QuoteReport } from './quoteReconcile';
import type { Quote } from './types';

export async function quoteReport(): Promise<QuoteReport> {
  if (API_MODE) return api('/sales/quotes/reconciliation');
  const [q, e, m, w, s] = await Promise.all([collection<Quote>('sales.quotes').list(), estimates.list(), materials.list(), workOrders.list(), collection<EstimatingSettings & { id: string }>('est.settings').get('settings')]);
  return reconcileQuotes({ quotes: q, estimates: e, materials: m, workOrders: w, settings: { ...DEFAULT_EST_SETTINGS, ...(s ?? {}) } }, new Date().toISOString());
}
