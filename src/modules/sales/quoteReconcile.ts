/**
 * Historical quotes, compared with their estimate (read only: nothing here writes).
 *
 * Until December 2026 a quote was priced from the first item only, without its prepress, operations, packaging and shipping.
 * For each quote already sent, this says what the customer was given and what the estimate comes to in full.
 *
 * An estimate, a material or a rate may have changed since the quote was sent. So the old calculation is run again on today's
 * data: when it gives exactly the prices that were sent, nothing changed and the difference is certain; otherwise the
 * difference is only an indication, and the quote is listed as "changed".
 */
import { customerPrices } from '../estimating/quotePrice.ts';
import { itemsOf } from '../estimating/extras.ts';
import { priceBreaks } from '../estimating/pricing.ts';
import type { Estimate, EstimatingSettings, Material } from '../estimating/types.ts';
import type { Quote, QuoteLine } from './types.ts';

export type QuoteVerdict =
  /** The price sent is the full price. */
  | 'match'
  /** Certain: the price sent is below the full price. */
  | 'short'
  /** Certain: the price sent is above the full price. */
  | 'over'
  /** The estimate or its rates changed since: the difference is an indication only. */
  | 'changed'
  /** An item has no quantity: there is no full price to compare with. */
  | 'incomplete'
  | 'no_estimate';

export interface QuoteCheck {
  quoteId: string;
  no: string;
  requestId: string;
  sentAt: string;
  customer: string;
  project: string;
  status: Quote['status'];
  currency: string;
  /** Items on the estimate today. */
  items: number;
  quantity: number;
  sentTotal: number;
  fullTotal: number | null;
  /** Full price less price sent: positive = the customer was asked for less than the full price. */
  difference: number | null;
  verdict: QuoteVerdict;
  /** The production file made from it, with the total it carries. */
  workOrderNo?: string;
  workOrderTotal?: number;
}

const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;
const same = (a: number, b: number) => Math.abs(a - b) < 0.01;
const sameLines = (a: QuoteLine[], b: QuoteLine[]) =>
  a.length === b.length && a.every((x) => b.some((y) => y.quantity === x.quantity && same(x.total, y.total)));

/** The calculation used before the correction, kept only to recognise the quotes made with it. */
export function formerLines(e: Estimate, materials: Material[], settings: EstimatingSettings): QuoteLine[] {
  return priceBreaks(e.spec, e.quantities ?? [], e.marginPct, materials.find((m) => m.id === e.spec.materialId), settings)
    .map((p) => ({ quantity: p.quantity, unitPrice: round(p.unitPrice, 4), total: round(p.price, 2) }));
}

export function checkQuote(q: Quote, estimate: Estimate | undefined, materials: Material[], settings: EstimatingSettings, wo?: { no: string; total: number }): QuoteCheck {
  const items = estimate ? itemsOf(estimate) : [];
  const several = items.length > 1;
  // What counts is the quantity the customer accepted; before an answer, the quantity chosen on the estimate.
  const wanted = q.response?.quantity ?? items[0]?.quantity;
  const line = q.lines.find((l) => l.quantity === wanted) ?? q.lines[0] ?? { quantity: 0, unitPrice: 0, total: 0 };
  const base = {
    quoteId: q.id, no: q.no, requestId: q.requestId, sentAt: q.sentAt, customer: q.customer, project: q.project, status: q.status,
    currency: q.currency, items: items.length, quantity: line.quantity, sentTotal: line.total,
    ...(wo ? { workOrderNo: wo.no, workOrderTotal: wo.total } : {}),
  };
  if (!estimate) return { ...base, fullTotal: null, difference: null, verdict: 'no_estimate' };

  const now = customerPrices(estimate, materials, settings);
  const full = several ? now.lines[0] : now.lines.find((l) => l.quantity === line.quantity);
  if (!full) return { ...base, fullTotal: null, difference: null, verdict: now.lines.length ? 'changed' : 'incomplete' };

  const difference = round(full.total - line.total, 2);
  const result = { ...base, fullTotal: full.total, difference };
  if (sameLines(q.lines, now.lines)) return { ...result, verdict: 'match' };
  // The old prices come out the same on today's data, so the estimate has not moved since.
  if (!q.items && sameLines(q.lines, formerLines(estimate, materials, settings))) {
    return { ...result, verdict: same(difference, 0) ? 'match' : difference > 0 ? 'short' : 'over' };
  }
  return { ...result, verdict: 'changed' };
}

export interface QuoteReport {
  generatedAt: string;
  rows: QuoteCheck[];
  counts: Record<QuoteVerdict, number>;
  /** Certain differences only, on quotes not replaced by a later one. */
  shortTotal: number;
  acceptedShortTotal: number;
}

export function reconcileQuotes(
  data: { quotes: Quote[]; estimates: Estimate[]; materials: Material[]; settings: EstimatingSettings; workOrders: { quoteId?: string; no: string; total: number }[] },
  at: string,
): QuoteReport {
  const estimates = new Map(data.estimates.map((e) => [e.id, e]));
  const files = new Map(data.workOrders.filter((w) => w.quoteId).map((w) => [w.quoteId!, w]));
  const rows = data.quotes
    .map((q) => checkQuote(q, estimates.get(q.estimateId), data.materials, data.settings, files.get(q.id)))
    .sort((a, b) => b.sentAt.localeCompare(a.sentAt));
  const counts: QuoteReport['counts'] = { match: 0, short: 0, over: 0, changed: 0, incomplete: 0, no_estimate: 0 };
  for (const r of rows) counts[r.verdict]++;
  const sum = (list: QuoteCheck[]) => round(list.reduce((s, r) => s + (r.difference ?? 0), 0), 2);
  const short = rows.filter((r) => r.verdict === 'short' && r.status !== 'superseded');
  return { generatedAt: at, rows, counts, shortTotal: sum(short), acceptedShortTotal: sum(short.filter((r) => r.status === 'accepted')) };
}

/** Text typed by a customer may start with = + - @, which Excel would run as a formula. */
const cell = (v: unknown) => {
  const raw = v == null ? '' : String(v);
  const s = typeof v === 'string' && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function reportCsv(report: QuoteReport, heads: string[], label: (v: QuoteVerdict) => string, status: (s: Quote['status']) => string): string {
  const num = (n: number | null | undefined) => (n == null ? '' : String(n).replace('.', ','));
  const lines = report.rows.map((r) => [
    r.no, r.sentAt.slice(0, 10), r.customer, r.project, status(r.status), r.items, r.quantity, num(r.sentTotal), num(r.fullTotal), num(r.difference), r.currency, label(r.verdict), r.workOrderNo ?? '', num(r.workOrderTotal),
  ]);
  // A numeric cell may be negative: it is written by us, so it keeps its sign.
  return '\ufeff' + [heads, ...lines].map((l, i) => l.map((v, c) => (i && [7, 8, 9, 13].includes(c) ? String(v) : cell(v))).join(';')).join('\r\n');
}
