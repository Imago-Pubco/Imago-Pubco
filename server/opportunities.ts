/**
 * Opportunities (Ventes → Pipeline): commercial stage, classification and amounts of a sales request.
 *
 *  - The commercial stage and the operational stage are independent: no route here moves the work, none in sales.ts moves
 *    the sale.
 *  - Amounts live in `crm.deals` and `crm.quoteCosts`, which the generic record API does not know: they only leave through
 *    GET /crm/opportunities, after buildPipeline has removed what the person may not see.
 *  - Business Central is only read.
 */
import type { Request, Response, Router } from 'express';
import { z } from 'zod';
import { DEFAULT_EST_SETTINGS } from '../src/modules/estimating/defaults.ts';
import { LOST_REASONS, type LostInfo } from '../src/modules/estimating/lost.ts';
import type { Estimate, EstimatingSettings, Material } from '../src/modules/estimating/types.ts';
import { resolveAccount, type Account } from '../src/modules/sales/accounts.ts';
import {
  buildPipeline, COMMERCIAL_STAGES, dealProblem, DEFAULT_CRM_SETTINGS, EMPTY_DEAL, isOpenStage, moveProblem, OPPORTUNITY_TYPES, seesAmounts,
  type CommercialEvent, type CommercialStage, type CrmSettings, type Deal, type OrderFact, type PipelineData, type QuoteCosts, type Sight,
} from '../src/modules/sales/opportunities.ts';
import type { CustomerContact } from '../src/modules/sales/customerTypes.ts';
import type { Quote, SalesRequest } from '../src/modules/sales/types.ts';
import type { WorkOrder } from '../src/modules/workorders/types.ts';
import { ACCOUNTS, usableAccount } from './accounts.ts';
import type { AuthInfo } from './auth.ts';
import { orderBook, type BookedOrder } from './bcCustomers.ts';
import { config } from './config.ts';
import * as db from './db.ts';
import { broadcast } from './events.ts';
import { createOpportunity, serial, startWork } from './sales.ts';

export const DEALS = 'crm.deals';
export const QUOTE_COSTS = 'crm.quoteCosts';
const SETTINGS = 'crm.settings';
const now = () => new Date().toISOString();
const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((v) => !Number.isNaN(Date.parse(v)));
const amount = z.number().finite().min(0).max(1e9).nullable();
const DealInput = z.object({
  currency: z.enum(['CAD', 'USD']), useTyped: z.boolean(), revenue: amount, cost: amount.optional(), recurringAmount: amount,
  recurringPerYear: z.number().int().min(1).max(366).nullable(), oneTime: amount, capital: amount,
  probability: z.number().min(0).max(100).nullable(), probabilityReason: z.string().trim().max(500), closeDate: day.or(z.literal('')),
  invoicing: z.array(z.object({ date: day, amount: z.number().finite().positive().max(1e9) })).max(60),
});
const percent = z.number().min(0).max(100);
const SettingsInput = z.object({
  rate: z.object({ value: z.number().min(0.5).max(3), date: day }).optional(),
  probabilities: z.object({ qualification: percent, proposal_prep: percent, proposal_sent: percent, negotiation: percent }).optional(),
});
const isStage = (v: unknown): v is CommercialStage => COMMERCIAL_STAGES.includes(v as CommercialStage);

export async function crmSettings(): Promise<CrmSettings> {
  const s = await db.getMeta<Partial<CrmSettings>>(SETTINGS);
  return { rates: s?.rates ?? [], probabilities: { ...DEFAULT_CRM_SETTINGS.probabilities, ...s?.probabilities } };
}

/** BC's orders, without holding the page: after 2.5 seconds the page opens with the confirmed totals, and BC goes on being read. */
async function readBook(): Promise<{ state: 'off' | 'ok' | 'reading' | 'error'; orders: BookedOrder[] }> {
  if (!config.bc.enabled) return { state: 'off', orders: [] };
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<'late'>((r) => { timer = setTimeout(() => r('late'), 2500); });
  const read = orderBook();
  read.catch(() => undefined);
  try {
    const b = await Promise.race([read, late]);
    return b === 'late' ? { state: 'reading', orders: [] } : { state: 'ok', orders: b };
  } catch (e) {
    console.error('[crm] BC orders:', e instanceof Error ? e.message : e);
    return { state: 'error', orders: [] };
  } finally {
    clearTimeout(timer);
  }
}

async function loadData(book: { state: string; orders: BookedOrder[] }): Promise<PipelineData> {
  const [requests, accounts, quotes, estimates, workOrders, deals, quoteCosts, materials, est, settings] = await Promise.all([
    db.listDocs<SalesRequest>('sales.requests'), db.listDocs<Account>(ACCOUNTS), db.listDocs<Quote>('sales.quotes'), db.listDocs<Estimate>('est.estimates'),
    db.listDocs<WorkOrder>('wo.orders'), db.listDocs<Deal>(DEALS), db.listDocs<QuoteCosts>(QUOTE_COSTS), db.listDocs<Material>('est.materials'),
    db.getDoc<EstimatingSettings>('est.settings', 'settings'), crmSettings(),
  ]);
  return {
    requests, accounts, quotes, estimates, workOrders, deals, quoteCosts, materials, settings, estSettings: { ...DEFAULT_EST_SETTINGS, ...(est ?? {}) },
    orders: new Map<string, OrderFact>(book.orders.map((o) => [o.no, o])), bcRead: book.state === 'ok',
  };
}

const FULL: Sight = { userId: '', amounts: true, costs: true, all: true };

/** Collection `crm.snapshots` (id = the Monday of the week): the open pipeline as it stood, never changed afterwards. Not served. */
export interface PipelineSnapshot {
  id: string;
  at: string;
  probabilities: CrmSettings['probabilities'];
  rows: { requestId: string; accountId: string | null; ownerId: string; stage: CommercialStage; type: string | null; closeDate: string; probability: number; value: number; weighted: number; profit: number | null }[];
}

/** Once a week, on the first call of the week. True when a copy was made. */
export async function snapshotPipeline(at = new Date()): Promise<boolean> {
  const monday = new Date(at);
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const id = monday.toISOString().slice(0, 10);
  if (await db.getDoc('crm.snapshots', id)) return false;
  const data = await loadData({ state: 'off', orders: [] });
  const rows = buildPipeline(data, FULL).flatMap((r) => (isOpenStage(r.commercialStage) && r.money ? [{
    requestId: r.id, accountId: r.accountId, ownerId: r.ownerId, stage: r.commercialStage, type: r.type, closeDate: r.closeDate,
    probability: r.money.probability, value: r.money.lines.pipeline, weighted: r.money.weighted, profit: r.money.costs?.valueProfit ?? null,
  }] : []));
  await db.insertDoc<PipelineSnapshot>('crm.snapshots', { id, at: at.toISOString(), probabilities: data.settings.probabilities, rows });
  return true;
}

/** Moves the sale only when it still stands where the person saw it. */
async function moveCommercial(id: string, from: CommercialStage | null, ev: CommercialEvent, extra: { lost?: LostInfo | null }): Promise<SalesRequest | undefined> {
  const r = await db.pool.query(
    `update docs set updated_at = now(), data = data || $3::jsonb || jsonb_build_object('commercialHistory',
       coalesce(nullif(data->'commercialHistory', 'null'::jsonb), '[]'::jsonb) || $4::jsonb)
     where collection = 'sales.requests' and id = $1 and data->>'commercialStage' is not distinct from $2 returning data`,
    [id, from, { commercialStage: ev.to, updatedAt: ev.at, ...extra }, JSON.stringify([ev])],
  );
  return r.rows[0]?.data as SalesRequest | undefined;
}

async function saveDeal(id: string, patch: Partial<Deal>, by: string): Promise<void> {
  const stamp = { updatedAt: now(), updatedBy: by };
  if (!(await db.updateDoc<Deal>(DEALS, id, { ...patch, ...stamp }))) await db.insertDoc<Deal>(DEALS, { ...EMPTY_DEAL, ...patch, id, ...stamp });
}

interface Helpers {
  wrap: (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: (e?: unknown) => void) => void;
  me: (req: Request) => AuthInfo;
  forbid: (res: Response) => unknown;
  audit: (userId: string, action: string, detail?: string, ip?: string) => Promise<void>;
}

export function registerOpportunityRoutes(r: Router, { wrap, me, forbid, audit }: Helpers) {
  const sightOf = (a: AuthInfo): Sight => ({ userId: a.user.id, amounts: a.can('sales.amounts.view'), costs: a.can('sales.costs.view'), all: a.can('sales.forecast.all') });
  const mayEdit = (a: AuthInfo) => a.can('sales.access') && a.can('sales.opportunities.edit');
  const find = (req: Request) => db.getDoc<SalesRequest>('sales.requests', String(req.params.id));

  r.get('/crm/opportunities', wrap(async (req, res) => {
    const a = me(req);
    if (!a.can('sales.access')) return forbid(res);
    const sight = sightOf(a);
    const book = sight.amounts ? await readBook() : { state: 'off' as const, orders: [] };
    const data = await loadData(book);
    const rate = data.settings.rates[0]?.value;
    let unlinked: { count: number; cad: number; noRate: number } | undefined;
    if (book.state === 'ok' && sight.amounts && sight.all && a.can('sales.orders')) {
      const linked = new Set(data.workOrders.map((w) => w.bcOrder?.no).filter(Boolean));
      const open = book.orders.filter((o) => o.open && !linked.has(o.no));
      const known = open.filter((o) => o.currency !== 'USD' || rate);
      unlinked = { count: open.length, noRate: open.length - known.length, cad: Math.round(known.reduce((s, o) => s + Math.max(0, o.total - o.invoiced) * (o.currency === 'USD' ? rate! : 1), 0) * 100) / 100 };
    }
    res.json({ rows: buildPipeline(data, sight), settings: data.settings, sight, bc: book.state, unlinked });
  }));

  r.put('/crm/opportunities/settings', wrap(async (req, res) => {
    const a = me(req);
    if (!a.can('sales.opportunities.settings')) return forbid(res);
    const p = SettingsInput.safeParse(req.body);
    if (!p.success) return res.status(400).json({ error: 'invalid_amounts' });
    const next = await serial(async () => {
      const s = await crmSettings();
      const saved: CrmSettings = {
        rates: p.data.rate ? [{ ...p.data.rate, at: now(), by: a.user.id }, ...s.rates].slice(0, 200) : s.rates,
        probabilities: p.data.probabilities ?? s.probabilities,
      };
      await db.setMeta(SETTINGS, saved);
      return saved;
    });
    await audit(a.user.id, 'crm.opportunity.settings', JSON.stringify(p.data), req.ip ?? '');
    broadcast('sales.requests');
    res.json(next);
  }));

  /** An opportunity without any estimate yet; the work starts later (…/start), or never. */
  r.post('/crm/opportunities', wrap(async (req, res) => {
    const a = me(req);
    if (!mayEdit(a)) return forbid(res);
    const b = (req.body ?? {}) as Record<string, unknown>;
    const account = await usableAccount(b.accountId);
    const customer = str(b.customer, 300) || account?.name || '';
    const type = OPPORTUNITY_TYPES.find((t) => t === b.type);
    if (!customer || !str(b.project, 300)) return res.status(400).json({ error: 'customer_and_project_required' });
    if (!type) return res.status(400).json({ error: 'type_required' });
    const contactId = str(b.contactId, 100);
    if (contactId) {
      const c = await db.getDoc<CustomerContact>('sales.customerContacts', contactId);
      if (!account || !c || (c.accountId !== account.id && !(account.dynamicsNo && c.customerNo === account.dynamicsNo))) return res.status(400).json({ error: 'contact_other_account' });
    }
    const made = await createOpportunity({ contactId: contactId || undefined, customer, project: str(b.project, 300), contact: str(b.contact, 300), email: str(b.email, 254), description: str(b.description, 20000), ownerId: a.user.id, accountId: account?.id, type });
    await audit(a.user.id, 'crm.opportunity.create', `${made.no} ${customer}`, req.ip ?? '');
    res.status(201).json(made);
  }));

  /** The first commercial stage of the requests made before the pipeline, as confirmed on the preview. */
  r.post('/crm/opportunities/first-stage', wrap(async (req, res) => {
    const a = me(req);
    if (!a.can('sales.opportunities.settings')) return forbid(res);
    const items = (Array.isArray(req.body?.items) ? req.body.items : []) as { id?: unknown; stage?: unknown }[];
    if (!items.length || items.length > 5000 || !items.every((x) => typeof x?.id === 'string' && isStage(x.stage))) return res.status(400).json({ error: 'invalid_move' });
    let done = 0;
    for (const x of items) if (await moveCommercial(String(x.id), null, { at: now(), by: a.user.id, from: null, to: x.stage as CommercialStage, note: 'Reprise des demandes existantes' }, {})) done++;
    await audit(a.user.id, 'crm.opportunity.firstStage', `${done}`, req.ip ?? '');
    broadcast('sales.requests');
    res.json({ done });
  }));

  r.post('/crm/opportunities/:id/stage', wrap(async (req, res) => {
    const a = me(req);
    if (!mayEdit(a)) return forbid(res);
    const { from: seen, to, lost } = (req.body ?? {}) as { from?: unknown; to?: unknown; lost?: Partial<LostInfo> };
    const note = str(req.body?.note, 2000);
    if (!isStage(to)) return res.status(400).json({ error: 'invalid_move' });
    const request = await find(req);
    if (!request) return res.status(404).json({ error: 'not_found' });
    const from = request.commercialStage ?? null;
    if ((seen ?? null) !== from) return res.status(409).json({ error: 'changed_meanwhile' });
    const reasons = (Array.isArray(lost?.reasons) ? lost.reasons : []).filter((k) => LOST_REASONS.some((x) => x.key === k));
    const problem = moveProblem(from, to, note, { reasons, other: str(lost?.other) });
    if (problem) return res.status(400).json({ error: problem });
    const at = now();
    const info: LostInfo | null = to !== 'lost' ? null : {
      reasons, at, userId: a.user.id,
      ...(str(lost?.other) ? { other: str(lost?.other) } : {}), ...(str(lost?.competitor) ? { competitor: str(lost?.competitor) } : {}),
      ...(Number(lost?.competitorPrice) > 0 ? { competitorPrice: Number(lost?.competitorPrice) } : {}), ...(str(lost?.note, 2000) ? { note: str(lost?.note, 2000) } : {}),
    };
    const moved = await moveCommercial(request.id, from, { at, by: a.user.id, from, to, ...(note ? { note } : {}) }, { lost: info });
    if (!moved) return res.status(409).json({ error: 'changed_meanwhile' });
    // The rate is kept on the day it is won, and follows the market again if it is reopened.
    if (to === 'won' || from === 'won') await serial(async () => {
      const rate = to === 'won' ? (await crmSettings()).rates[0] : undefined;
      if (rate || (await db.getDoc(DEALS, request.id))) await saveDeal(request.id, { frozenRate: rate ?? null }, a.user.id);
    });
    await audit(a.user.id, 'crm.opportunity.move', `${request.no}: ${from ?? '—'} -> ${to}${note ? ' · ' + note : ''}`, req.ip ?? '');
    broadcast('sales.requests');
    res.json(moved);
  }));

  r.put('/crm/opportunities/:id/type', wrap(async (req, res) => {
    const a = me(req);
    if (!mayEdit(a)) return forbid(res);
    const type = OPPORTUNITY_TYPES.find((t) => t === req.body?.type);
    if (!type) return res.status(400).json({ error: 'type_required' });
    const saved = await db.updateDoc<SalesRequest>('sales.requests', String(req.params.id), { opportunityType: type, updatedAt: now() });
    if (!saved) return res.status(404).json({ error: 'not_found' });
    await audit(a.user.id, 'crm.opportunity.type', `${saved.no}: ${type}`, req.ip ?? '');
    broadcast('sales.requests');
    res.json(saved);
  }));

  r.put('/crm/opportunities/:id/deal', wrap(async (req, res) => {
    const a = me(req);
    const sight = sightOf(a);
    const request = await find(req);
    if (!request) return mayEdit(a) ? res.status(404).json({ error: 'not_found' }) : forbid(res);
    if (!mayEdit(a) || !seesAmounts(sight, request.ownerId ?? '')) return forbid(res);
    const p = DealInput.safeParse(req.body?.deal);
    if (!p.success) return res.status(400).json({ error: 'invalid_amounts' });
    const answer = await serial(async () => {
      const old = await db.getDoc<Deal>(DEALS, request.id);
      if ((old?.updatedAt ?? '') !== str(req.body?.seen)) return { status: 409, error: 'changed_meanwhile' };
      const input = p.data;
      const next: Deal = {
        ...EMPTY_DEAL, ...old, ...input, id: request.id, updatedAt: '', updatedBy: '',
        // A person who may not see the cost cannot change it either.
        cost: sight.costs && input.cost !== undefined ? input.cost : old?.cost ?? null,
        closeHistory: [...(old?.closeHistory ?? []), ...((old?.closeDate ?? '') !== input.closeDate ? [{ at: now(), by: a.user.id, from: old?.closeDate ?? '', to: input.closeDate }] : [])],
      };
      const data = await loadData({ state: 'off', orders: [] });
      const [row] = buildPipeline({ ...data, requests: [request], deals: [next] }, FULL);
      const problem = dealProblem(next, row.money!);
      if (problem) return { status: 400, error: problem };
      await saveDeal(request.id, next, a.user.id);
      return null;
    });
    if (answer) return res.status(answer.status).json({ error: answer.error });
    await db.updateDoc<SalesRequest>('sales.requests', request.id, { updatedAt: now() });
    // The log says who changed the amounts, not the amounts: it is read by people without the right to see them.
    await audit(a.user.id, 'crm.opportunity.amounts', request.no, req.ip ?? '');
    broadcast('sales.requests');
    res.json({ ok: true });
  }));

  /** The work begins: a first estimate is drafted, as for any request received. */
  r.post('/crm/opportunities/:id/start', wrap(async (req, res) => {
    const a = me(req);
    if (!mayEdit(a) || !a.can('sales.edit')) return forbid(res);
    const started = await startWork(String(req.params.id), a.user.id);
    if (started === 'not_found') return res.status(404).json({ error: 'not_found' });
    if (started === 'already') return res.status(409).json({ error: 'work_started' });
    await audit(a.user.id, 'crm.opportunity.start', started.no, req.ip ?? '');
    res.json(started);
  }));

  /* ---------- the BC order of a production file ---------- */

  const mayLink = (a: AuthInfo) => mayEdit(a) && a.can('sales.orders');
  /** The BC customer number behind a production file, through its account or its request's. */
  const customerOf = async (w: WorkOrder) => {
    const request = w.requestId ? await db.getDoc<SalesRequest>('sales.requests', w.requestId) : undefined;
    const accounts = new Map((await db.listDocs<Account>(ACCOUNTS)).map((x) => [x.id, x]));
    return resolveAccount(accounts, request?.accountId ?? w.accountId)?.dynamicsNo ?? '';
  };

  r.get('/crm/work-orders/:id/bc-orders', wrap(async (req, res) => {
    if (!mayLink(me(req))) return forbid(res);
    const w = await db.getDoc<WorkOrder>('wo.orders', String(req.params.id));
    if (!w) return res.status(404).json({ error: 'not_found' });
    const no = await customerOf(w);
    if (!no) return res.status(409).json({ error: 'bc_customer_first' });
    const taken = new Map((await db.listDocs<WorkOrder>('wo.orders')).filter((x) => x.bcOrder && (!w.requestId || x.requestId !== w.requestId) && x.id !== w.id).map((x) => [x.bcOrder!.no, x.no]));
    const seesTotal = me(req).can('sales.amounts.view');
    res.json((await orderBook()).filter((o) => o.customerNo === no).slice(0, 200).map(({ invoiced: _i, ...o }) => ({ ...o, total: seesTotal ? o.total : 0, takenBy: taken.get(o.no) ?? '' })));
  }));

  r.put('/crm/work-orders/:id/bc-order', wrap(async (req, res) => {
    const a = me(req);
    if (!mayLink(a)) return forbid(res);
    const no = str(req.body?.no, 40);
    const w = await db.getDoc<WorkOrder>('wo.orders', String(req.params.id));
    if (!w) return res.status(404).json({ error: 'not_found' });
    const order = no ? (await orderBook()).find((o) => o.no === no) : undefined;
    if (no && !order) return res.status(404).json({ error: 'order_not_found' });
    if (order) {
      const customer = await customerOf(w);
      if (!customer) return res.status(409).json({ error: 'bc_customer_first' });
      if (order.customerNo !== customer) return res.status(409).json({ error: 'order_other_customer' });
    }
    const error = await serial(async () => {
      // One order belongs to one opportunity, or its dollars would be counted twice.
      const other = order && (await db.listDocs<WorkOrder>('wo.orders')).find((x) => x.id !== w.id && x.bcOrder?.no === order.no && (!w.requestId || x.requestId !== w.requestId));
      if (other) return 'order_taken';
      await db.updateDoc<WorkOrder>('wo.orders', w.id, { bcOrder: order ? { no: order.no, total: order.total, currency: order.currency, by: a.user.id, at: now() } : null });
      return '';
    });
    if (error) return res.status(409).json({ error });
    await audit(a.user.id, 'crm.order.link', `${w.no}: ${order?.no ?? 'retiré'}`, req.ip ?? '');
    broadcast('wo.orders');
    res.json({ ok: true });
  }));
}
