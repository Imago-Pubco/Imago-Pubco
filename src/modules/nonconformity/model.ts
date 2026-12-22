/** The nonconformity (NC) record and its 5% rule. No React or browser code: the tests load this file. */

export interface Tick {
  by: string;
  at: string;
}

export interface Nonconformity {
  id: string;
  no: string; // NC-0001
  /** Business Central order (C number). */
  jobNo: string;
  /** Production step where it happened. */
  step: string;
  qtyIn: number;
  /** Extra planned for the step (allowed waste), in % of the quantity received. */
  extraPct: number;
  scrap: number;
  rejects: number;
  description: string;
  cause: string;
  action: string;
  /** Cost of the nonconformity ($). */
  cost: number;
  status: 'open' | 'closed';
  opened: Tick;
  closed?: Tick;
}

export const STEPS = ['Prépresse', 'Impression', 'Impression grand format', 'Laminage', 'Coupe', 'Découpe', 'Collage', 'Fabrication', 'Assemblage', 'Emballage', 'Sous-traitance', 'Autre'];

/** Scrap + rejects against the planned extra. Beyond it by more than 5% of the quantity received, a report is required. */
export function ncCheck(n: Pick<Nonconformity, 'qtyIn' | 'extraPct' | 'scrap' | 'rejects'>) {
  const allowance = Math.round((n.qtyIn * n.extraPct) / 100);
  const overPlan = Math.max(0, n.scrap + n.rejects - allowance);
  const limit = Math.round(n.qtyIn * 0.05);
  return { allowance, overPlan, limit, required: overPlan > limit };
}

/** "24445" or "c24445" → "C24445"; anything else is kept, in capitals. */
export const cleanJobNo = (s: string) => {
  const v = s.trim().toUpperCase().replace(/\s+/g, '');
  return /^\d{4,6}$/.test(v) ? `C${v}` : v;
};

export const nextNcNo = (all: { no: string }[]) =>
  `NC-${String(all.reduce((m, r) => Math.max(m, parseInt(r.no.replace(/\D/g, ''), 10) || 0), 0) + 1).padStart(4, '0')}`;

/** Open reports on the same order and step: shown before creating, so the same problem is not reported twice. */
export const sameOpen = <N extends Pick<Nonconformity, 'jobNo' | 'step' | 'status'>>(all: N[], jobNo: string, step: string) =>
  all.filter((n) => n.status === 'open' && n.jobNo === cleanJobNo(jobNo) && n.step === step);

/** A report closes only once its cause and its corrective action are written. */
export const canClose = (n: Pick<Nonconformity, 'cause' | 'action'>) => !!n.cause.trim() && !!n.action.trim();
