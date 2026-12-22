/** Opportunities in the browser: the server's routes (server/opportunities.ts), or the same rules on this browser's data in the demo. */
import { useCallback, useEffect, useState } from 'react';
import { API_MODE, api, collection, useCollection } from '@/data/db';
import { useAuth } from '@/auth/AuthContext';
import { DEFAULT_EST_SETTINGS } from '../estimating/defaults';
import type { LostInfo } from '../estimating/lost';
import { estClients, estimates, materials } from '../estimating/stores';
import type { EstimatingSettings } from '../estimating/types';
import { workOrders } from '../workorders/stores';
import { localCreateOpportunity, localStartWork } from './localServer';
import {
  buildPipeline, dealProblem, DEFAULT_CRM_SETTINGS, EMPTY_DEAL, moveProblem,
  type CommercialStage, type CrmSettings, type Deal, type OpenStage, type OpportunityRow, type OpportunityType, type PipelineData, type QuoteCosts, type Sight,
} from './opportunities';
import { friendlyError, salesRequests } from './stores';
import type { Quote, SalesRequest } from './types';

export interface PipelineView {
  rows: OpportunityRow[];
  settings: CrmSettings;
  sight: Sight;
  bc: 'off' | 'ok' | 'reading' | 'error';
  /** Open BC orders confirmed on no production file: shown apart, never added. */
  unlinked?: { count: number; cad: number; noRate: number };
}
export interface CandidateOrder { no: string; date: string; customerPo: string; total: number; currency: string; open: boolean; takenBy: string }
export interface NewOpportunity { customer: string; accountId?: string; project: string; contact: string; email: string; description: string; type: OpportunityType }

const quotes = collection<Quote>('sales.quotes');
const deals = collection<Deal>('crm.deals');
const quoteCosts = collection<QuoteCosts>('crm.quoteCosts');
const estSettings = collection<EstimatingSettings & { id: string }>('est.settings');
const KEY = 'imago:crmSettings';
const enc = encodeURIComponent;
const now = () => new Date().toISOString();
const friendly = <T,>(p: Promise<T>): Promise<T> => p.catch((e) => Promise.reject(friendlyError(e)));
const refuse = (code: string) => { if (code) throw new Error(code); };

const localSettings = (): CrmSettings => ({ ...DEFAULT_CRM_SETTINGS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<CrmSettings>) });
async function localData(): Promise<PipelineData> {
  const [r, a, q, e, w, d, c, m, s] = await Promise.all([salesRequests.list(), estClients.list(), quotes.list(), estimates.list(), workOrders.list(), deals.list(), quoteCosts.list(), materials.list(), estSettings.list()]);
  return { requests: r, accounts: a, quotes: q, estimates: e, workOrders: w, deals: d, quoteCosts: c, materials: m, estSettings: { ...DEFAULT_EST_SETTINGS, ...(s.find((x) => x.id === 'settings') ?? {}) }, settings: localSettings(), orders: new Map(), bcRead: false };
}
async function localSaveDeal(id: string, patch: Partial<Deal>, by: string) {
  const stamp = { updatedAt: now(), updatedBy: by };
  if (await deals.get(id)) await deals.update(id, { ...patch, ...stamp });
  else await deals.insert({ ...EMPTY_DEAL, ...patch, id, ...stamp });
}
const touch = (id: string, patch: Partial<SalesRequest> = {}) => salesRequests.update(id, { ...patch, updatedAt: now() });

/** Every opportunity, read again whenever a request or a production file changes. */
export function useOpportunities() {
  const { user, can } = useAuth();
  const { rows: requests } = useCollection(salesRequests);
  const { rows: files } = useCollection(workOrders);
  const [view, setView] = useState<PipelineView>();
  const [err, setErr] = useState('');
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  const userId = user?.id ?? '';
  const amounts = can('sales.amounts.view');
  const costs = can('sales.costs.view');
  const all = can('sales.forecast.all');
  useEffect(() => {
    let live = true;
    let again: number | undefined;
    const sight: Sight = { userId, amounts, costs, all };
    const read = async (): Promise<PipelineView> => {
      if (API_MODE) return api<PipelineView>('/crm/opportunities');
      const d = await localData();
      return { rows: buildPipeline(d, sight), settings: d.settings, sight, bc: 'off' };
    };
    // One change often touches several records: read once they have settled.
    const wait = window.setTimeout(() => {
      read().then(
        (v) => {
          if (!live) return;
          setView(v);
          setErr('');
          if (v.bc === 'reading') again = window.setTimeout(reload, 8000);
        },
        (e) => live && setErr(friendlyError(e).message),
      );
    }, 60);
    return () => { live = false; window.clearTimeout(wait); window.clearTimeout(again); };
  }, [requests, files, tick, userId, amounts, costs, all, reload]);
  return { view, err, reload };
}

export const moveOpportunity = (row: Pick<OpportunityRow, 'id' | 'commercialStage'>, to: CommercialStage, extra: { note?: string; lost?: Omit<LostInfo, 'at' | 'userId'> } = {}, by = ''): Promise<unknown> =>
  friendly(API_MODE ? api(`/crm/opportunities/${enc(row.id)}/stage`, { method: 'POST', body: { from: row.commercialStage, to, ...extra } }) : (async () => {
    const r = await salesRequests.get(row.id);
    if (!r) throw new Error('not_found');
    const from = r.commercialStage ?? null;
    refuse(moveProblem(from, to, extra.note ?? '', extra.lost));
    const at = now();
    await touch(r.id, { commercialStage: to, commercialHistory: [...(r.commercialHistory ?? []), { at, by, from, to, ...(extra.note ? { note: extra.note } : {}) }], lost: to === 'lost' && extra.lost ? { ...extra.lost, at, userId: by } : null });
    if (to === 'won' || from === 'won') await localSaveDeal(r.id, { frozenRate: to === 'won' ? localSettings().rates[0] ?? null : null }, by);
  })());

export const setOpportunityType = (id: string, type: OpportunityType): Promise<unknown> =>
  friendly(API_MODE ? api(`/crm/opportunities/${enc(id)}/type`, { method: 'PUT', body: { type } }) : touch(id, { opportunityType: type }));

export type DealInput = Omit<Deal, 'id' | 'closeHistory' | 'frozenRate' | 'updatedAt' | 'updatedBy'>;
export const saveDeal = (id: string, deal: DealInput, seen: string, by = ''): Promise<unknown> =>
  friendly(API_MODE ? api(`/crm/opportunities/${enc(id)}/deal`, { method: 'PUT', body: { deal, seen } }) : (async () => {
    const old = await deals.get(id);
    const closeHistory = [...(old?.closeHistory ?? []), ...((old?.closeDate ?? '') !== deal.closeDate ? [{ at: now(), by, from: old?.closeDate ?? '', to: deal.closeDate }] : [])];
    const next: Deal = { ...EMPTY_DEAL, ...old, ...deal, closeHistory, id, updatedAt: '', updatedBy: '' };
    const d = await localData();
    const [row] = buildPipeline({ ...d, requests: d.requests.filter((r) => r.id === id), deals: [next] }, { userId: by, amounts: true, costs: true, all: true });
    refuse(dealProblem(next, row.money!));
    await localSaveDeal(id, next, by);
    await touch(id);
  })());

export const createOpportunity = (body: NewOpportunity, by = ''): Promise<SalesRequest> =>
  friendly(API_MODE ? api<SalesRequest>('/crm/opportunities', { method: 'POST', body }) : localCreateOpportunity(body, by));
export const startWork = (id: string, by = ''): Promise<unknown> =>
  friendly(API_MODE ? api(`/crm/opportunities/${enc(id)}/start`, { method: 'POST', body: {} }) : localStartWork(id, by));

export const setFirstStages = (items: { id: string; stage: CommercialStage }[], by = ''): Promise<{ done: number }> =>
  friendly(API_MODE ? api<{ done: number }>('/crm/opportunities/first-stage', { method: 'POST', body: { items } }) : (async () => {
    for (const x of items) await touch(x.id, { commercialStage: x.stage, commercialHistory: [{ at: now(), by, from: null, to: x.stage, note: 'Reprise des demandes existantes' }] });
    return { done: items.length };
  })());

export const saveCrmSettings = (body: { rate?: { value: number; date: string }; probabilities?: Record<OpenStage, number> }, by = ''): Promise<unknown> =>
  friendly(API_MODE ? api('/crm/opportunities/settings', { method: 'PUT', body }) : (async () => {
    const s = localSettings();
    localStorage.setItem(KEY, JSON.stringify({ rates: body.rate ? [{ ...body.rate, at: now(), by }, ...s.rates] : s.rates, probabilities: body.probabilities ?? s.probabilities }));
  })());

export const bcOrdersFor = (workOrderId: string): Promise<CandidateOrder[]> => friendly(api<CandidateOrder[]>(`/crm/work-orders/${enc(workOrderId)}/bc-orders`));
export const linkBcOrder = (workOrderId: string, no: string): Promise<unknown> => friendly(api(`/crm/work-orders/${enc(workOrderId)}/bc-order`, { method: 'PUT', body: { no } }));
