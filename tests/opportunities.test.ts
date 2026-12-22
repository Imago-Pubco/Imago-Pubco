import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_EST_SETTINGS } from '../src/modules/estimating/defaults.ts';
import type { Account } from '../src/modules/sales/accounts.ts';
import {
  buildPipeline, byMonth, DEFAULT_CRM_SETTINGS, dealProblem, EMPTY_DEAL, moneyOf, moveProblem, proposeType, stageFromWork, suggestStage, totalsOf,
  type BcOrderLink, type Deal, type MoneyInput, type OrderFact, type PipelineData, type QuoteCosts, type Sight,
} from '../src/modules/sales/opportunities.ts';
import type { Quote, SalesRequest } from '../src/modules/sales/types.ts';
import type { WorkOrder } from '../src/modules/workorders/types.ts';

const T = '2026-12-01T12:00:00.000Z';
const rate = (value: number) => ({ value, date: '2026-12-01', at: T, by: 'x' });
const deal = (over: Partial<Deal> = {}): Deal => ({ id: 'r', ...EMPTY_DEAL, updatedAt: T, updatedBy: 'x', ...over });
const quote = (status: Quote['status'], total: number, over: Partial<Quote> = {}) => ({ id: 'q' + total, no: 'Q', requestId: 'r', revision: 1, status, currency: 'CAD', lines: [{ quantity: 1000, unitPrice: total / 1000, total }], ...over }) as Quote;
const costs = (id: string, cost: number): QuoteCosts => ({ id, lines: [{ quantity: 1000, revenue: 0, cost }] }) as unknown as QuoteCosts;
const link = (no: string, total: number, currency = 'CAD'): BcOrderLink => ({ no, total, currency, by: 'x', at: T });
const money = (d: Partial<MoneyInput> & { facts?: Record<string, OrderFact> } = {}) =>
  moneyOf({ stage: 'qualification', deal: undefined, quotes: [], costsOf: () => undefined, estimate: [], orders: [], factOf: (no) => d.facts?.[no], bcRead: true, settings: DEFAULT_CRM_SETTINGS, ...d });
const request = (id: string, over: Partial<SalesRequest> = {}) => ({ id, no: id, customer: id, project: '', contact: '', ownerId: 'me', stage: 'received', history: [], createdAt: T, updatedAt: T, commercialStage: 'qualification', ...over }) as SalesRequest;
const file = (id: string, requestId: string, bcOrder?: BcOrderLink) => ({ id, no: id, requestId, bcOrder }) as WorkOrder;
const data = (d: Partial<PipelineData>): PipelineData => ({ requests: [], accounts: [], quotes: [], estimates: [], workOrders: [], deals: [], quoteCosts: [], materials: [], estSettings: DEFAULT_EST_SETTINGS, settings: DEFAULT_CRM_SETTINGS, orders: new Map(), bcRead: true, ...d });
const boss: Sight = { userId: 'boss', amounts: true, costs: true, all: true };

test('typed amounts: profit, margin and weighted amounts', () => {
  const m = money({ stage: 'negotiation', deal: deal({ revenue: 100_000, cost: 70_000 }) });
  assert.deepEqual([m.source, m.revenue, m.costs?.profit, m.costs?.margin, m.probability, m.weighted, m.costs?.weightedProfit], ['typed', 100_000, 30_000, 30, 75, 75_000, 22_500]);
});

test('no margin when the revenue is zero, no profit when the cost is unknown', () => {
  assert.equal(money({ deal: deal({ revenue: 0, cost: 10 }) }).costs?.margin, null);
  const m = money({ deal: deal({ revenue: 500 }) });
  assert.equal(m.costs?.profit, null);
  assert.ok(m.warnings.includes('no_cost'));
  assert.ok(money().warnings.includes('no_amount'));
});

test('the amount comes from the accepted quote, then the quote sent, the estimate, the typed amount', () => {
  const estimate = [{ quantity: 1000, revenue: 300, cost: 200 }];
  const d = deal({ revenue: 900 });
  assert.equal(money({ deal: d }).revenue, 900);
  assert.equal(money({ deal: d, estimate }).revenue, 300);
  assert.equal(money({ deal: d, estimate, quotes: [quote('sent', 400)] }).revenue, 400);
  assert.equal(money({ deal: { ...d, useTyped: true }, estimate, quotes: [quote('sent', 400)] }).revenue, 900);
  assert.equal(money({ deal: { ...d, useTyped: true }, estimate, quotes: [quote('accepted', 450)] }).revenue, 450);
});

test('only the current quote counts, at the quantity the customer chose', () => {
  const q = quote('accepted', 100, { revision: 2, lines: [{ quantity: 1000, unitPrice: 0.1, total: 100 }, { quantity: 5000, unitPrice: 0.06, total: 300 }], response: { decision: 'accept', at: T, quantity: 5000 } });
  const m = money({ stage: 'won', quotes: [quote('superseded', 999), q] });
  assert.deepEqual(m.lines, { pipeline: 0, accepted: 300, ordered: 0, invoiced: 0 });
});

test('the cost kept with the quote wins over the estimate as it is today', () => {
  const quotes = [quote('sent', 400)];
  assert.equal(money({ quotes, costsOf: (id) => costs(id, 250), estimate: [{ quantity: 1000, revenue: 400, cost: 300 }] }).costs?.cost, 250);
  assert.equal(money({ quotes, estimate: [{ quantity: 1000, revenue: 400, cost: 300 }] }).costs?.cost, 300);
  // The estimate changed since: its cost no longer describes this quote.
  assert.equal(money({ quotes, estimate: [{ quantity: 1000, revenue: 450, cost: 300 }] }).costs?.cost, null);
});

test('each dollar is counted once: the example of the roadmap', () => {
  const base = { stage: 'won' as const, deal: deal({ revenue: 100_000 }), quotes: [quote('accepted', 96_000)] };
  assert.deepEqual(money(base).lines, { pipeline: 0, accepted: 96_000, ordered: 0, invoiced: 0 });
  const m = money({ ...base, orders: [link('SO1', 96_000)], facts: { SO1: { total: 96_000, invoiced: 40_000, currency: 'CAD', open: true } } });
  assert.deepEqual(m.lines, { pipeline: 0, accepted: 0, ordered: 56_000, invoiced: 40_000 });
  assert.equal(m.value, 96_000);
});

test('an order closed in BC leaves only its invoices; one BC does not know keeps its confirmed total', () => {
  const closed = money({ stage: 'won', orders: [link('A', 100)], facts: { A: { total: 100, invoiced: 95, currency: 'CAD', open: false } } });
  assert.deepEqual([closed.lines.ordered, closed.lines.invoiced], [0, 95]);
  const gone = money({ stage: 'won', orders: [link('A', 100)] });
  assert.deepEqual([gone.lines.ordered, gone.warnings.includes('order_missing')], [100, true]);
  assert.ok(money({ stage: 'won', orders: [link('A', 100)], bcRead: false }).warnings.includes('bc_unread'));
});

test('a lost opportunity counts for nothing, unless it was invoiced after all', () => {
  assert.equal(money({ stage: 'lost', deal: deal({ revenue: 500 }) }).value, 0);
  const m = money({ stage: 'lost', orders: [link('A', 100)], facts: { A: { total: 100, invoiced: 100, currency: 'CAD', open: false } } });
  assert.ok(m.value === 100 && m.warnings.includes('order_lost'));
});

test('US dollars: converted at the current rate, frozen once won, left out without a rate', () => {
  const usd = deal({ currency: 'USD', revenue: 1000, cost: 600 });
  const settings = { ...DEFAULT_CRM_SETTINGS, rates: [rate(1.4), rate(1.3)] };
  const m = money({ deal: usd, settings });
  assert.deepEqual([m.currency, m.revenue, m.lines.pipeline, m.costs?.valueProfit], ['USD', 1000, 1400, 560]);
  assert.equal(money({ stage: 'won', deal: { ...usd, frozenRate: rate(1.3) }, settings }).value, 1300);
  const none = money({ deal: usd });
  assert.ok(none.value === 0 && none.warnings.includes('no_rate'));
});

test('recurring, one-time and capital stay beside the value', () => {
  const m = money({ deal: deal({ revenue: 1000, cost: 500, recurringAmount: 200, recurringPerYear: 12, oneTime: 400, capital: 5000 }) });
  assert.deepEqual([m.arr, m.oneTime, m.capital, m.value, m.costs?.profit], [2400, 400, 5000, 1000, 500]);
  assert.equal(money({ deal: deal({ revenue: 1000 }) }).oneTime, 1000);
});

test('expected invoicing: weighted while open, then only what is left to invoice', () => {
  const d = deal({ revenue: 100, invoicing: [{ date: '2027-02-10', amount: 60 }, { date: '2027-01-10', amount: 40 }] });
  assert.deepEqual(money({ stage: 'proposal_sent', deal: d }).schedule, [{ month: '2027-01', amount: 40, weighted: 20 }, { month: '2027-02', amount: 60, weighted: 30 }]);
  const m = money({ stage: 'won', deal: d, orders: [link('A', 100)], facts: { A: { total: 100, invoiced: 50, currency: 'CAD', open: true } } });
  assert.deepEqual(m.schedule, [{ month: '2027-02', amount: 50, weighted: 50 }]);
  assert.ok(money({ deal: deal({ revenue: 120, invoicing: d.invoicing }) }).warnings.includes('schedule'));
});

test('the two statuses are independent: the work only suggests', () => {
  assert.equal(stageFromWork({ stage: 'with_client' }, [quote('sent', 1)]), 'proposal_sent');
  assert.equal(stageFromWork({ stage: 'estimating' }, [quote('changes', 1)]), 'negotiation');
  assert.equal(stageFromWork({ stage: 'accepted' }, []), 'won');
  assert.equal(suggestStage('qualification', 'proposal_sent'), 'proposal_sent');
  assert.equal(suggestStage('negotiation', 'proposal_sent'), null);
  assert.equal(suggestStage('lost', 'proposal_sent'), null);
  assert.equal(suggestStage('proposal_sent', 'won'), 'won');
  assert.equal(suggestStage(null, 'won'), null);
});

test('classification proposed from the customer’s history', () => {
  const a = { id: 'a', name: 'A' } as Account;
  const now = request('n', { createdAt: '2026-12-01' });
  const won = (at: string) => request('w' + at, { createdAt: at, commercialStage: 'won' });
  assert.equal(proposeType(now, a, [now]), 'new_customer');
  assert.equal(proposeType(now, { ...a, dynamicsNo: 'C1' }, [now]), null);
  assert.equal(proposeType(now, a, [won('2026-09-01')]), 'repeat');
  assert.equal(proposeType(now, a, [won('2024-09-01')]), 'reactivation');
  assert.equal(proposeType(now, undefined, []), null);
});

test('one order confirmed on two opportunities is counted once', () => {
  const orders = new Map([['A', { total: 100, invoiced: 30, currency: 'CAD', open: true }]]);
  const rows = buildPipeline(data({ requests: [request('r1', { commercialStage: 'won' }), request('r2', { commercialStage: 'won' })], workOrders: [file('w1', 'r1', link('A', 100)), file('w2', 'r1', link('A', 100)), file('w3', 'r2', link('A', 100))], orders }), boss);
  assert.equal(totalsOf(rows).value, 100);
  assert.ok(rows[1].money?.warnings.includes('order_shared'));
});

test('amounts: own ones, everybody’s, costs, or nothing at all', () => {
  const d = data({ requests: [request('mine'), request('other', { ownerId: 'you' })], deals: [deal({ id: 'mine', revenue: 10, cost: 7 }), deal({ id: 'other', revenue: 20, cost: 13 })] });
  const see = (s: Partial<Sight>) => buildPipeline(d, { userId: 'me', amounts: false, costs: false, all: false, ...s });
  assert.deepEqual(see({}).map((r) => r.money), [undefined, undefined]);
  assert.deepEqual(see({ amounts: true }).map((r) => r.money?.revenue), [10, undefined]);
  const own = see({ amounts: true, all: true });
  assert.ok(!JSON.stringify(own).includes('13') && own.every((r) => !r.money?.costs));
  assert.equal(see({ amounts: true, costs: true })[0].money?.costs?.cost, 7);
});

test('report: totals and months add up; unknown costs are said', () => {
  const rows = buildPipeline(data({
    requests: [request('a'), request('b', { commercialStage: 'negotiation' }), request('c', { commercialStage: 'lost' })],
    deals: [deal({ id: 'a', revenue: 100, cost: 60, closeDate: '2027-01-15' }), deal({ id: 'b', revenue: 200, closeDate: '2027-01-20' }), deal({ id: 'c', revenue: 999, cost: 1 })],
  }), boss, '2027-01-16');
  const t = totalsOf(rows);
  assert.deepEqual([t.value, t.weighted, t.profit, t.weightedProfit, t.noCost, t.noCostValue], [300, 160, 40, 4, 1, 200]);
  assert.deepEqual(byMonth(rows), [{ month: '2027-01', closing: 300, closingWeighted: 160, invoicing: 0, invoicingWeighted: 0 }, { month: '', closing: 0, closingWeighted: 0, invoicing: 300, invoicingWeighted: 160 }]);
  assert.deepEqual(rows.map((r) => r.late), [true, false, false]);
});

test('what is refused', () => {
  const ok = { ...EMPTY_DEAL };
  const m = { revenue: 100, currency: 'CAD' as const };
  assert.equal(dealProblem(ok, m), '');
  assert.equal(dealProblem({ ...ok, probability: 60 }, m), 'probability_reason');
  assert.equal(dealProblem({ ...ok, recurringAmount: 5 }, m), 'recurring_incomplete');
  assert.equal(dealProblem({ ...ok, oneTime: 150 }, m), 'one_time_too_high');
  assert.equal(dealProblem({ ...ok, invoicing: [{ date: '2027-01-01', amount: 90 }] }, m), 'schedule_total');
  assert.equal(moveProblem('qualification', 'lost', '', undefined), 'lost_reason');
  assert.equal(moveProblem('qualification', 'lost', '', { reasons: ['other'] }), 'lost_reason');
  assert.equal(moveProblem('won', 'negotiation', '', undefined), 'note_required');
  assert.equal(moveProblem('qualification', 'won', '', undefined), '');
});
