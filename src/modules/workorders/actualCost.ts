/**
 * What a production file really costs: the real hours at the estimate's rate, plus the pieces lost beyond the planned waste.
 * Pure, shared by the docket, the production file and the tests.
 */
import { costsOf, lossOf, type LossUnit, type Nonconformity } from '../nonconformity/model.ts';
import { hoursFromText, num, type DocketMaterialRow, type DocketProdRow } from './docket.ts';

/** What the estimate says one operation costs as it runs. */
export interface OpPlan {
  key: string;
  itemId: string;
  label: string;
  /** Component the operation works on; '' for the whole item. */
  part: string;
  /** Quantity of the item, and units the operation works on (sheets, pieces…), without the waste. */
  qty: number;
  units: number;
  waste: number;
  /** Cost of running one more unit (no make-ready, no fixed charge), and of the operation's own material for it. */
  run: number;
  material: number;
  /** Hourly cost, for operations priced by the hour. */
  perHour?: number;
  /** Board used by one finished item, for what this operation works on. */
  board: number;
}

const r2 = (n: number) => (Number.isFinite(n) ? Math.round(n * 100) / 100 : 0);
/** Units of the operation in one finished item. */
const perItem = (p: OpPlan) => (p.qty > 0 && p.units > 0 ? p.units / p.qty : 1);

/** The operations a unit has gone through when it reaches `key`, that one included. `plans` are in the order of the file. */
function doneBefore(plans: OpPlan[], key: string): OpPlan[] {
  const at = plans.findIndex((p) => p.key === key);
  if (at < 0) return [];
  const op = plans[at]!;
  return plans.slice(0, at + 1).filter((p) => p.itemId === op.itemId && (p === op || !op.part || p.part === op.part));
}

/** What one unit lost at an operation has cost so far: its material and every operation already done on it. */
export function lossUnits(plans: OpPlan[], key: string): LossUnit[] {
  const op = plans.find((p) => p.key === key);
  if (!op) return [];
  const items = 1 / perItem(op);
  const r4 = (n: number) => Math.round(n * 1e4) / 1e4;
  return [
    { label: 'Matériau', amount: r4(op.board * items) },
    ...doneBefore(plans, key).map((p) => ({ label: p.label, amount: r4((p.run + p.material) * perItem(p) * items) })),
  ].filter((l) => l.amount > 0);
}

export interface ProjectCost {
  planned: number;
  /** Everything spent, nonconformities included. */
  actual: number;
  nonconformity: number;
  /** What it would have cost without them. */
  without: number;
  /** Cost of each production row, when something was recorded for it (same order as the rows). */
  rows: (number | undefined)[];
  /** Material lost beyond the planned waste. */
  lostMaterial: number;
  /** Lines with nothing recorded yet: their budget is used. */
  estimated: number;
}

export function projectCost(rows: DocketProdRow[], materials: DocketMaterialRow[], plans: OpPlan[], reports: Nonconformity[]): ProjectCost {
  const typed = (s: string | undefined) => (/\d/.test(s ?? '') ? num(s) : undefined);
  const rowOf = new Map(rows.filter((r) => r.key).map((r) => [r.key!, r]));
  /** Finished items lost beyond the plan, at each operation. */
  const lost = plans.map((p) => Math.max(0, num(rowOf.get(p.key)?.wasteReal) - p.waste) / perItem(p));
  /** Units an operation ran for nothing: those lost there or at a later step. */
  const extra = new Map<string, number>();
  plans.forEach((p, i) => {
    if (lost[i]) for (const b of doneBefore(plans, p.key)) extra.set(b.key, (extra.get(b.key) ?? 0) + lost[i]! * perItem(b));
  });

  let estimated = 0;
  let ops = 0;
  /** Rows whose time really spent is in the cost. */
  const timed = new Set<string>();
  const shown = rows.map((r) => {
    const budget = num(r.budget);
    const own = typed(r.costReal);
    if (own !== undefined) {
      ops += own;
      if (r.key) timed.add(r.key);
      return own;
    }
    const p = plans.find((x) => x.key === r.key);
    const rate = p ? p.perHour : /\/\s*h/.test(r.rate) ? num(r.rate) : undefined;
    const hours = hoursFromText(r.hoursReal) ?? typed(r.hoursReal);
    const more = (p && extra.get(p.key)) || 0;
    if (rate && hours !== undefined) {
      if (r.key) timed.add(r.key);
      // The real hours already hold the time of the lost pieces; the operation's own material does not.
      const v = r2(budget + (hours - (hoursFromText(r.hoursAllocated) ?? num(r.hoursAllocated))) * rate + more * (p?.material ?? 0));
      ops += v;
      return v;
    }
    const v = r2(budget + (p ? more * (p.run + p.material) : 0));
    ops += v;
    if (more > 0 || typed(r.wasteReal) !== undefined) return v;
    if (budget > 0) estimated++;
    return undefined;
  });

  const paid = materials.some((m) => typed(m.costReal) !== undefined);
  const mats = materials.reduce((s, m) => s + (typed(m.costReal) ?? num(m.budget)), 0);
  estimated += materials.filter((m) => num(m.budget) > 0 && typed(m.costReal) === undefined).length;
  // What was really paid for the material already holds the sheets bought to replace the lost ones.
  const lostMaterial = paid ? 0 : r2(plans.reduce((s, p, i) => s + lost[i]! * p.board, 0));

  const planned = rows.reduce((s, r) => s + num(r.budget), 0) + materials.reduce((s, m) => s + num(m.budget), 0);
  // What a report says and the docket cannot know: outside costs, a corrected amount, rework not in the hours.
  const added = reports.reduce((s, n) => {
    const c = costsOf(n);
    const inDocket = !!n.opKey && plans.some((p) => p.key === n.opKey);
    return s + c.other + (inDocket ? c.loss - lossOf(n) : c.loss) + (n.opKey && timed.has(n.opKey) ? 0 : c.rework);
  }, 0);
  const actual = r2(ops + mats + lostMaterial + added);
  const nonconformity = r2(reports.reduce((s, n) => s + n.cost, 0));
  return { planned: r2(planned), actual, nonconformity, without: r2(actual - nonconformity), rows: shown, lostMaterial, estimated };
}
