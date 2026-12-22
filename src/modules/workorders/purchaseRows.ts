/**
 * The purchasing form of a production file as data: one row per thing to buy, with what the estimate gives and what people
 * typed over it, and where each row stands in the requisitions and purchase orders. The production file and the purchasing
 * follow-up both read and write the same `purchaseForm` of the work order, so they always show the same thing.
 */
import type { PurchaseOrder, Requisition } from '@/modules/purchasing/store';
import { num } from './docket';
import type { FileBuy } from './fromEstimate';
import type { PurchaseForm, PurchaseLine } from './types';

export interface PurchaseRow {
  /** Key of the line (the estimate's, or one made by hand). */
  key: string;
  product: string;
  kind: string;
  manual: boolean;
  /** What people typed on the line (a field is undefined until typed). */
  line: PurchaseLine;
  /** What the estimate gives for it. */
  est?: FileBuy;
  code: string;
  supplier: string;
  qty: number;
  budget: number;
  got: boolean;
}

/** Every line of the form: the estimate's buys (less the ones taken off) and the lines added by hand. */
export function purchaseRows(buys: FileBuy[], form?: PurchaseForm): PurchaseRow[] {
  const hidden = new Set(form?.hidden ?? []);
  const lines = form?.lines ?? {};
  const seen = new Set<string>();
  const rows: PurchaseRow[] = [];
  const mk = (key: string, product: string, kind: string, manual: boolean, est?: FileBuy): PurchaseRow => {
    const line = lines[key] ?? {};
    return {
      key,
      product,
      kind,
      manual,
      line,
      est,
      code: line.code !== undefined ? line.code : (est?.code ?? ''),
      supplier: line.supplier !== undefined ? line.supplier : (est?.supplier ?? ''),
      qty: line.qty !== undefined ? num(line.qty) : (est?.qty ?? 0),
      budget: line.budget !== undefined ? num(line.budget) : (est?.budget ?? 0),
      got: !!line.got,
    };
  };
  for (const b of buys) {
    if (hidden.has(b.key) || seen.has(b.key)) continue;
    seen.add(b.key);
    rows.push(mk(b.key, b.product, b.kind, false, b));
  }
  for (const e of form?.extra ?? []) rows.push(mk(e.key, e.product, e.kind ?? 'other', true));
  return rows;
}

/** The requisition and the purchase order a row is in: found by the row's key, or by the product's name for older requisitions. */
export function linkOf(row: { key: string; product: string }, workOrderId: string, fileReqIds: string[], reqs: Requisition[], pos: PurchaseOrder[]): { req?: Requisition; po?: PurchaseOrder } {
  const mine = reqs.filter((r) => r.workOrderId === workOrderId || fileReqIds.includes(r.id));
  const req = mine.find((r) => r.lines.some((l) => l.sourceKey === row.key)) ?? mine.find((r) => r.lines.some((l) => !l.sourceKey && l.description === row.product));
  const po = req ? pos.find((p) => p.id === req.poId || p.requisitionId === req.id) : undefined;
  return { req, po };
}
