/**
 * Opportunities: the commercial side of a sales request. Pure, shared by the server and the browser demo.
 *
 * A request carries two independent statuses: `commercialStage` (where the sale stands) and `operationalStage` (where the
 * work stands). Neither moves the other: Imago only suggests. The amounts are kept apart (`crm.deals`, same id as the
 * request), because Estimating and Production read requests and must not receive amounts.
 *
 * Money rule: one sale is an opportunity, then an accepted quote, an order and invoices. Each dollar is counted once, at
 * the furthest step it has reached (`lines`: invoiced, ordered, accepted, pipeline).
 */
import type { Estimate, EstimateItem, EstimatingSettings, Material } from '../estimating/types';
import type { ItemPrice } from '../estimating/extras.ts';
import type { LostInfo } from '../estimating/lost.ts';
import { costedPrices, type CostedLine } from '../estimating/quotePrice.ts';
import type { WorkOrder } from '../workorders/types';
import { resolveAccount, type Account } from './accounts.ts';
import type { Quote, SalesRequest } from './types.ts';

type Bi = { fr: string; en: string };

export const COMMERCIAL_STAGES = ['qualification', 'proposal_prep', 'proposal_sent', 'negotiation', 'won', 'lost'] as const;
export type CommercialStage = (typeof COMMERCIAL_STAGES)[number];
export type OpenStage = Exclude<CommercialStage, 'won' | 'lost'>;
export const OPEN_STAGES = COMMERCIAL_STAGES.slice(0, 4) as OpenStage[];
export const isOpenStage = (s: CommercialStage | null | undefined): s is OpenStage => !!s && s !== 'won' && s !== 'lost';
export const COMMERCIAL_LABEL: Record<CommercialStage, Bi> = {
  qualification: { fr: 'Qualification', en: 'Qualification' },
  proposal_prep: { fr: 'Préparation de l’offre', en: 'Preparing proposal' },
  proposal_sent: { fr: 'Offre envoyée', en: 'Proposal sent' },
  negotiation: { fr: 'Négociation', en: 'Negotiation' },
  won: { fr: 'Gagnée', en: 'Won' },
  lost: { fr: 'Perdue', en: 'Lost' },
};

export const OPPORTUNITY_TYPES = ['new_customer', 'new_product', 'repeat', 'cross_sell', 'upsell', 'renewal', 'reactivation'] as const;
export type OpportunityType = (typeof OPPORTUNITY_TYPES)[number];
export const TYPE_LABEL: Record<OpportunityType, Bi> = {
  new_customer: { fr: 'Nouveau client', en: 'New customer' },
  new_product: { fr: 'Nouveau produit', en: 'New product' },
  repeat: { fr: 'Commande répétée', en: 'Repeat business' },
  cross_sell: { fr: 'Vente croisée', en: 'Cross-selling' },
  upsell: { fr: 'Vente incitative', en: 'Upselling' },
  renewal: { fr: 'Renouvellement de contrat', en: 'Contract renewal' },
  reactivation: { fr: 'Réactivation', en: 'Customer reactivation' },
};

export interface CommercialEvent { at: string; by: string; from: CommercialStage | null; to: CommercialStage; note?: string }

export type Currency = 'CAD' | 'USD';
/** CAD for 1 USD, typed by a person with its date: Imago reads no exchange rates. */
export interface Rate { value: number; date: string; at: string; by: string }
export interface CrmSettings { /** Newest first. */ rates: Rate[]; probabilities: Record<OpenStage, number> }
export const DEFAULT_CRM_SETTINGS: CrmSettings = { rates: [], probabilities: { qualification: 10, proposal_prep: 25, proposal_sent: 50, negotiation: 75 } };

export interface InvoicePart { date: string; amount: number }
/** Collection `crm.deals`: never served by the generic record API. */
export interface Deal {
  id: string;
  /** Currency of the typed amounts. Amounts read from an estimate or a quote are in the currency of the quote. */
  currency: Currency;
  /** Keep the typed amounts even when an estimate or a quote gives a price (until a quote is accepted). */
  useTyped: boolean;
  revenue: number | null;
  cost: number | null;
  recurringAmount: number | null;
  recurringPerYear: number | null;
  /** The part of the revenue that does not repeat. */
  oneTime: number | null;
  /** Shown beside the margin, never deducted from it. */
  capital: number | null;
  /** Replaces the probability of the stage, with a reason. */
  probability: number | null;
  probabilityReason: string;
  closeDate: string;
  closeHistory: { at: string; by: string; from: string; to: string }[];
  invoicing: InvoicePart[];
  /** The rate on the day it was won. */
  frozenRate?: Rate | null;
  updatedAt: string;
  updatedBy: string;
}
export const EMPTY_DEAL: Omit<Deal, 'id' | 'updatedAt' | 'updatedBy'> = {
  currency: 'CAD', useTyped: false, revenue: null, cost: null, recurringAmount: null, recurringPerYear: null, oneTime: null, capital: null,
  probability: null, probabilityReason: '', closeDate: '', closeHistory: [], invoicing: [],
};

/**
 * Collection `crm.quoteCosts` (id = the quote's): what the estimate cost on the day the quote was sent, for the comparison
 * with the actual cost. Kept apart from the quote, so neither the customer nor a person without the right can receive it.
 */
export interface QuoteCosts {
  id: string;
  requestId: string;
  estimateId: string;
  at: string;
  lines: CostedLine[];
  prices: { name: string; breaks: ItemPrice[] }[];
  items: EstimateItem[];
  settings: EstimatingSettings;
}

/** The BC order confirmed for a production file, with its total on that day (used when BC cannot be read). */
export interface BcOrderLink { no: string; total: number; currency: string; by: string; at: string }
/** An order as BC gives it now: `invoiced` is net of credit memos; `open` is false once BC has closed it. */
export interface OrderFact { total: number; invoiced: number; currency: string; open: boolean }

export type Warning = 'no_amount' | 'no_cost' | 'no_rate' | 'schedule' | 'order_missing' | 'order_shared' | 'order_lost' | 'bc_unread';
export type AmountSource = 'accepted' | 'quote' | 'estimate' | 'typed' | 'none';
export interface CountedLines { pipeline: number; accepted: number; ordered: number; invoiced: number }

export interface Money {
  source: AmountSource;
  currency: Currency;
  revenue: number | null;
  /** Percent, 0 to 100. */
  probability: number;
  probabilityReason: string;
  /** In CAD, each dollar once. */
  lines: CountedLines;
  value: number;
  /** Open pipeline × probability. */
  weighted: number;
  arr: number | null;
  oneTime: number | null;
  capital: number | null;
  rate: number | null;
  schedule: { month: string; amount: number; weighted: number }[];
  warnings: Warning[];
  /** Absent without the right to see costs. */
  costs?: { source: 'copy' | 'estimate' | 'typed' | 'none'; cost: number | null; profit: number | null; margin: number | null; valueProfit: number | null; weightedProfit: number | null };
  /** What was typed, for the form (without `cost` when costs are hidden). */
  deal: Deal | null;
}

export interface OpportunityRow {
  id: string;
  no: string;
  customer: string;
  project: string;
  contact: string;
  accountId: string | null;
  ownerId: string;
  createdAt: string;
  updatedAt: string;
  /** null: made before the pipeline existed; `proposedStage` says where it would go. */
  commercialStage: CommercialStage | null;
  proposedStage: CommercialStage;
  /** null: no work started yet. */
  operationalStage: SalesRequest['stage'] | null;
  stageSince: string;
  type: OpportunityType | null;
  proposedType: OpportunityType | null;
  /** A move Imago suggests; a person decides. */
  suggestion: CommercialStage | null;
  lost: LostInfo | null;
  closeDate: string;
  late: boolean;
  quoteNo: string;
  hasCostCopy: boolean;
  workOrders: { id: string; no: string; bcOrder: BcOrderLink | null }[];
  /** Absent when this person may not see the amounts of this opportunity. */
  money?: Money;
}

const cents = (n: number) => Math.round(n * 100) / 100;
const sum = (l: number[]) => l.reduce((a, b) => a + b, 0);

/** Where the quotes and the work say the sale stands. */
export function stageFromWork(r: Pick<SalesRequest, 'stage'>, quotes: Pick<Quote, 'status' | 'revision'>[]): CommercialStage {
  const last = quotes.filter((q) => q.status !== 'superseded').sort((a, b) => b.revision - a.revision)[0];
  if (r.stage === 'declined') return 'lost';
  if (r.stage === 'accepted' || r.stage === 'production' || last?.status === 'accepted') return 'won';
  if (last?.status === 'declined') return 'lost';
  if (last?.status === 'changes') return 'negotiation';
  if (r.stage === 'with_client' || last) return 'proposal_sent';
  return r.stage === 'received' ? 'qualification' : 'proposal_prep';
}

/** The move to suggest, never a step back; null when nothing is to be suggested. */
export function suggestStage(current: CommercialStage | null | undefined, fromWork: CommercialStage): CommercialStage | null {
  if (!current || current === fromWork) return null;
  if (!isOpenStage(fromWork)) return fromWork;
  return isOpenStage(current) && COMMERCIAL_STAGES.indexOf(fromWork) > COMMERCIAL_STAGES.indexOf(current) ? fromWork : null;
}

const wonOn = (r: SalesRequest) => {
  if (r.commercialStage !== 'won' && r.stage !== 'accepted' && r.stage !== 'production') return '';
  return [...(r.commercialHistory ?? [])].reverse().find((e) => e.to === 'won')?.at ?? r.history.find((e) => e.to === 'accepted' || e.to === 'production')?.at ?? r.createdAt;
};
const YEAR = 365 * 86_400_000;
/** From the customer's history: a first sale, a repeat, or a return after 12 months. The person confirms or changes it. */
export function proposeType(r: SalesRequest, account: Account | undefined, others: SalesRequest[]): OpportunityType | null {
  if (!account) return null;
  const last = others.filter((o) => o.id !== r.id).map(wonOn).filter((d) => d && d < r.createdAt).sort().pop();
  if (!last) return account.dynamicsNo ? null : 'new_customer';
  return Date.parse(r.createdAt) - Date.parse(last) > YEAR ? 'reactivation' : 'repeat';
}

/* ---------- One opportunity's money ---------- */

export interface MoneyInput {
  stage: CommercialStage;
  deal: Deal | undefined;
  quotes: Quote[];
  costsOf: (quoteId: string) => QuoteCosts | undefined;
  /** Prices and costs of the estimate as it is now. */
  estimate: CostedLine[];
  orders: BcOrderLink[];
  /** What BC says of an order; undefined when it does not have it. */
  factOf: (no: string) => OrderFact | undefined;
  /** False when BC could not be read. */
  bcRead: boolean;
  settings: CrmSettings;
}

export function moneyOf(d: MoneyInput): Money {
  const { deal, stage, settings } = d;
  const warnings: Warning[] = [];
  const live = d.quotes.filter((q) => q.status !== 'superseded').sort((a, b) => b.revision - a.revision);
  const accepted = live.find((q) => q.status === 'accepted');
  const sent = live.find((q) => q.status !== 'declined') ?? live[0];

  let source: AmountSource = 'none';
  let costSource: NonNullable<Money['costs']>['source'] = 'none';
  let currency: Currency = deal?.currency ?? 'CAD';
  let revenue: number | null = null;
  let cost: number | null = null;
  const typed = deal?.revenue ?? null;
  const fromQuote = accepted ?? (deal?.useTyped && typed !== null ? undefined : sent);
  if (fromQuote) {
    const line = fromQuote.lines.find((l) => l.quantity === fromQuote.response?.quantity) ?? fromQuote.lines[0];
    if (line) {
      source = accepted ? 'accepted' : 'quote';
      currency = fromQuote.currency === 'USD' ? 'USD' : 'CAD';
      revenue = line.total;
      const copy = d.costsOf(fromQuote.id)?.lines.find((l) => l.quantity === line.quantity);
      // Quotes sent before costs were kept: the estimate's cost today, only when it still gives the price sent.
      const now = d.estimate.find((l) => l.quantity === line.quantity && Math.abs(l.revenue - line.total) < 0.02);
      cost = (copy ?? now)?.cost ?? null;
      costSource = cost === null ? 'none' : copy ? 'copy' : 'estimate';
    }
  } else if (typed === null || !deal?.useTyped) {
    const line = d.estimate[0];
    if (line && line.revenue > 0) {
      source = 'estimate';
      currency = 'CAD';
      revenue = line.revenue;
      cost = line.cost;
      costSource = cost === null ? 'none' : 'estimate';
    }
  }
  if (source === 'none' && typed !== null) {
    source = 'typed';
    currency = deal!.currency;
    revenue = typed;
    cost = deal!.cost;
    costSource = cost === null ? 'none' : 'typed';
  }

  const rate = deal?.frozenRate?.value ?? settings.rates[0]?.value ?? null;
  const toCad = (n: number, c: string): number | null => (c === 'USD' ? (rate ? cents(n * rate) : null) : cents(n));
  const need = (n: number, c: string) => {
    const v = toCad(n, c);
    if (v === null && !warnings.includes('no_rate')) warnings.push('no_rate');
    return v ?? 0;
  };

  const lines: CountedLines = { pipeline: 0, accepted: 0, ordered: 0, invoiced: 0 };
  if (d.orders.length) {
    for (const o of d.orders) {
      const f = d.factOf(o.no);
      if (!f) {
        lines.ordered += need(o.total, o.currency);
        const w = d.bcRead ? 'order_missing' : 'bc_unread';
        if (!warnings.includes(w)) warnings.push(w);
        continue;
      }
      lines.invoiced += need(f.invoiced, f.currency);
      if (f.open) lines.ordered += need(Math.max(0, f.total - f.invoiced), f.currency);
    }
    if (stage === 'lost') warnings.push('order_lost');
  } else if (stage !== 'lost' && revenue !== null) {
    lines[accepted || stage === 'won' ? 'accepted' : 'pipeline'] = need(revenue, currency);
  }
  for (const k of Object.keys(lines) as (keyof CountedLines)[]) lines[k] = cents(lines[k]);
  if (revenue === null && stage !== 'lost') warnings.push('no_amount');
  if (cost === null && revenue !== null) warnings.push('no_cost');

  const probability = isOpenStage(stage) ? deal?.probability ?? settings.probabilities[stage] : stage === 'won' ? 100 : 0;
  const value = cents(sum(Object.values(lines)));
  const weighted = cents((lines.pipeline * probability) / 100);

  // Expected invoicing: what is already invoiced uses up the earliest dates; an undated rest stays visible.
  const parts = [...(deal?.invoicing ?? [])].sort((a, b) => a.date.localeCompare(b.date)).map((p) => ({ month: p.date.slice(0, 7), cad: toCad(p.amount, currency) ?? 0 }));
  if (parts.length && revenue !== null && Math.abs(sum(deal!.invoicing.map((p) => p.amount)) - revenue) > 0.01) warnings.push('schedule');
  let left = cents(value - lines.invoiced);
  let skip = Math.max(0, sum(parts.map((p) => p.cad)) - left);
  const factor = lines.pipeline ? probability / 100 : 1;
  const schedule: Money['schedule'] = [];
  const push = (month: string, amount: number) => amount > 0.005 && schedule.push({ month, amount: cents(amount), weighted: cents(amount * factor) });
  for (const p of parts) {
    const used = Math.min(skip, p.cad);
    skip -= used;
    const take = Math.min(left, p.cad - used);
    left -= take;
    push(p.month, take);
  }
  push('', left);

  const profit = revenue !== null && cost !== null ? cents(revenue - cost) : null;
  const ratio = profit !== null && revenue ? profit / revenue : null;
  const recurring = deal?.recurringAmount && deal.recurringPerYear ? deal.recurringAmount * deal.recurringPerYear : null;
  return {
    source, currency, revenue, probability, probabilityReason: deal?.probability != null ? deal.probabilityReason : '', lines, value, weighted,
    arr: recurring === null ? null : toCad(recurring, deal!.currency),
    // Without anything recurring, all of it is one-time.
    oneTime: deal?.oneTime != null ? toCad(deal.oneTime, deal.currency) : recurring === null && revenue !== null ? toCad(revenue, currency) : null,
    capital: deal?.capital != null ? toCad(deal.capital, deal.currency) : null,
    rate, schedule, warnings,
    costs: { source: costSource, cost, profit, margin: ratio === null ? null : Math.round(ratio * 1000) / 10, valueProfit: ratio === null ? null : cents(value * ratio), weightedProfit: ratio === null ? null : cents(weighted * ratio) },
    deal: deal ?? null,
  };
}

/* ---------- Every opportunity ---------- */

export interface PipelineData {
  requests: SalesRequest[];
  accounts: Account[];
  quotes: Quote[];
  estimates: Estimate[];
  workOrders: WorkOrder[];
  deals: Deal[];
  quoteCosts: QuoteCosts[];
  materials: Material[];
  estSettings: EstimatingSettings;
  settings: CrmSettings;
  orders: Map<string, OrderFact>;
  bcRead: boolean;
}
export interface Sight {
  userId: string;
  /** Amounts of one's own opportunities. */
  amounts: boolean;
  costs: boolean;
  /** Amounts of everybody's. */
  all: boolean;
}
/** Whether a person may see (and so change) the amounts of an opportunity. */
export const seesAmounts = (s: Sight, ownerId: string) => s.amounts && (s.all || ownerId === s.userId);

const group = <T,>(rows: T[], key: (x: T) => string | null | undefined) => {
  const m = new Map<string, T[]>();
  for (const x of rows) { const k = key(x); if (k) m.set(k, [...(m.get(k) ?? []), x]); }
  return m;
};

export function buildPipeline(d: PipelineData, sight: Sight, today = new Date().toISOString().slice(0, 10)): OpportunityRow[] {
  const accounts = new Map(d.accounts.map((a) => [a.id, a]));
  const deals = new Map(d.deals.map((x) => [x.id, x]));
  const costs = new Map(d.quoteCosts.map((x) => [x.id, x]));
  const estimates = new Map(d.estimates.map((e) => [e.id, e]));
  const quotesBy = group(d.quotes, (q) => q.requestId);
  const filesBy = group(d.workOrders, (w) => w.requestId);
  const accountOf = (r: SalesRequest) => resolveAccount(accounts, r.accountId);
  const requestsBy = group(d.requests, (r) => accountOf(r)?.id);
  const countedOrders = new Set<string>();

  return d.requests.map((r): OpportunityRow => {
    const quotes = quotesBy.get(r.id) ?? [];
    const files = filesBy.get(r.id) ?? [];
    const deal = deals.get(r.id);
    const account = accountOf(r);
    const stage = r.commercialStage ?? null;
    const proposedStage = stageFromWork(r, quotes);
    const last = quotes.filter((q) => q.status !== 'superseded').sort((a, b) => b.revision - a.revision)[0];
    const row: OpportunityRow = {
      id: r.id, no: r.no, customer: r.customer, project: r.project, contact: r.contact, accountId: account?.id ?? null, ownerId: r.ownerId ?? '',
      createdAt: r.createdAt, updatedAt: r.updatedAt, commercialStage: stage, proposedStage,
      operationalStage: r.operationalStage === undefined ? r.stage : r.operationalStage,
      stageSince: r.commercialHistory?.[r.commercialHistory.length - 1]?.at ?? r.createdAt,
      type: r.opportunityType ?? null,
      proposedType: r.opportunityType ? null : proposeType(r, account, requestsBy.get(account?.id ?? '') ?? []),
      suggestion: suggestStage(stage, proposedStage), lost: r.lost ?? null,
      closeDate: deal?.closeDate ?? '', late: isOpenStage(stage) && !!deal?.closeDate && deal.closeDate < today,
      quoteNo: last?.no ?? '', hasCostCopy: !!last && costs.has(last.id),
      workOrders: files.map((w) => ({ id: w.id, no: w.no, bcOrder: w.bcOrder ?? null })),
    };
    // An order counts for the first opportunity it is confirmed on, whoever is looking.
    const links = [...new Map(files.flatMap((w) => (w.bcOrder ? [[w.bcOrder.no, w.bcOrder] as const] : []))).values()];
    const mine = links.filter((o) => !countedOrders.has(o.no));
    mine.forEach((o) => countedOrders.add(o.no));
    if (!seesAmounts(sight, row.ownerId)) {
      row.workOrders = row.workOrders.map((w) => (w.bcOrder ? { ...w, bcOrder: { ...w.bcOrder, total: 0 } } : w));
      return row;
    }
    const est = estimates.get(r.estimateId ?? '');
    const money = moneyOf({
      stage: stage ?? proposedStage, deal, quotes, costsOf: (id) => costs.get(id),
      estimate: est ? costedPrices(est, d.materials, d.estSettings).lines : [],
      orders: mine, factOf: (no) => d.orders.get(no), bcRead: d.bcRead, settings: d.settings,
    });
    if (links.length && !mine.length) Object.assign(money, { lines: { pipeline: 0, accepted: 0, ordered: 0, invoiced: 0 }, value: 0, weighted: 0, schedule: [] });
    if (links.length > mine.length) money.warnings.push('order_shared');
    if (!sight.costs) {
      delete money.costs;
      money.warnings = money.warnings.filter((w) => w !== 'no_cost');
      if (money.deal) money.deal = { ...money.deal, cost: null };
    }
    row.money = money;
    return row;
  });
}

/* ---------- Report ---------- */

export interface Totals { count: number; lines: CountedLines; value: number; weighted: number; arr: number; oneTime: number; capital: number; profit: number; weightedProfit: number; /** Opportunities with a value whose cost is unknown: the profit leaves them out. */ noCost: number; /** Their value. */ noCostValue: number }
const zero = (): Totals => ({ count: 0, lines: { pipeline: 0, accepted: 0, ordered: 0, invoiced: 0 }, value: 0, weighted: 0, arr: 0, oneTime: 0, capital: 0, profit: 0, weightedProfit: 0, noCost: 0, noCostValue: 0 });

export function totalsOf(rows: OpportunityRow[]): Totals {
  const t = zero();
  for (const { money: m, commercialStage } of rows) {
    t.count++;
    if (!m || commercialStage === 'lost' && !m.value) continue;
    for (const k of Object.keys(t.lines) as (keyof CountedLines)[]) t.lines[k] = cents(t.lines[k] + m.lines[k]);
    t.value = cents(t.value + m.value);
    t.weighted = cents(t.weighted + m.weighted);
    t.arr = cents(t.arr + (m.arr ?? 0));
    t.oneTime = cents(t.oneTime + (m.oneTime ?? 0));
    t.capital = cents(t.capital + (m.capital ?? 0));
    if (m.costs?.valueProfit != null) { t.profit = cents(t.profit + m.costs.valueProfit); t.weightedProfit = cents(t.weightedProfit + (m.costs.weightedProfit ?? 0)); }
    else if (m.value) { t.noCost++; t.noCostValue = cents(t.noCostValue + m.value); }
  }
  return t;
}

export interface MonthTotals { month: string; closing: number; closingWeighted: number; invoicing: number; invoicingWeighted: number }
/** By month: the open pipeline at its expected closing, and what is left to invoice at its expected dates. '' = no date. */
export function byMonth(rows: OpportunityRow[]): MonthTotals[] {
  const m = new Map<string, MonthTotals>();
  const at = (month: string) => m.get(month) ?? (m.set(month, { month, closing: 0, closingWeighted: 0, invoicing: 0, invoicingWeighted: 0 }), m.get(month)!);
  for (const r of rows) {
    if (!r.money) continue;
    if (r.money.lines.pipeline) {
      const x = at(r.closeDate.slice(0, 7));
      x.closing = cents(x.closing + r.money.lines.pipeline);
      x.closingWeighted = cents(x.closingWeighted + r.money.weighted);
    }
    for (const s of r.money.schedule) {
      const x = at(s.month);
      x.invoicing = cents(x.invoicing + s.amount);
      x.invoicingWeighted = cents(x.invoicingWeighted + s.weighted);
    }
  }
  return [...m.values()].sort((a, b) => (a.month || '9999').localeCompare(b.month || '9999'));
}

/* ---------- Checks shared by the server and the demo ---------- */

/** Why the typed amounts are refused; '' when they are fine. `revenue` is the one the opportunity ends up with. */
export function dealProblem(d: Pick<Deal, 'probability' | 'probabilityReason' | 'oneTime' | 'recurringAmount' | 'recurringPerYear' | 'invoicing' | 'currency'>, money: Pick<Money, 'revenue' | 'currency'>): string {
  if (d.probability !== null && !d.probabilityReason.trim()) return 'probability_reason';
  if (!d.recurringAmount !== !d.recurringPerYear) return 'recurring_incomplete';
  if (d.oneTime !== null && money.revenue !== null && d.currency === money.currency && d.oneTime > money.revenue + 0.01) return 'one_time_too_high';
  if (d.invoicing.length && (money.revenue === null || Math.abs(sum(d.invoicing.map((p) => p.amount)) - money.revenue) > 0.01)) return 'schedule_total';
  return '';
}
/** Why a commercial move is refused; '' when it is fine. */
export function moveProblem(from: CommercialStage | null, to: CommercialStage, note: string, lost: { reasons?: unknown[]; other?: string } | undefined): string {
  if (from === to) return 'invalid_move';
  if (to === 'lost' && (!lost?.reasons?.length || (lost.reasons.includes('other') && !lost.other?.trim()))) return 'lost_reason';
  if ((from === 'won' || from === 'lost') && !note.trim()) return 'note_required';
  return '';
}
