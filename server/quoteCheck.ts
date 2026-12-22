/** Ventes → Vérification des prix: the quotes already sent, against the full price of their estimate. Reads only. */
import type { Request, Response, Router } from 'express';
import { DEFAULT_EST_SETTINGS } from '../src/modules/estimating/defaults.ts';
import type { Estimate, EstimatingSettings, Material } from '../src/modules/estimating/types.ts';
import { reconcileQuotes } from '../src/modules/sales/quoteReconcile.ts';
import type { Quote } from '../src/modules/sales/types.ts';
import type { WorkOrder } from '../src/modules/workorders/types.ts';
import type { AuthInfo } from './auth.ts';
import * as db from './db.ts';

interface Helpers {
  wrap: (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: (e?: unknown) => void) => void;
  me: (req: Request) => AuthInfo;
  forbid: (res: Response) => unknown;
}

export function registerQuoteCheckRoutes(r: Router, { wrap, me, forbid }: Helpers) {
  /** The transaction itself refuses any write. */
  r.get('/sales/quotes/reconciliation', wrap(async (req, res) => {
    if (!me(req).can('sales.settings')) return forbid(res);
    const c = await db.pool.connect();
    try {
      await c.query('begin transaction isolation level repeatable read read only');
      const list = async <T>(col: string) => (await c.query('select data from docs where collection = $1 order by seq', [col])).rows.map((x) => x.data as T);
      const settings = (await list<EstimatingSettings & { id: string }>('est.settings')).find((s) => s.id === 'settings');
      res.json(reconcileQuotes({
        quotes: await list<Quote>('sales.quotes'),
        estimates: await list<Estimate>('est.estimates'),
        materials: await list<Material>('est.materials'),
        workOrders: await list<WorkOrder>('wo.orders'),
        settings: { ...DEFAULT_EST_SETTINGS, ...(settings ?? {}) },
      }, new Date().toISOString()));
    } finally {
      await c.query('rollback').catch(() => undefined);
      c.release();
    }
  }));
}
