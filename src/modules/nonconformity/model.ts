/**
 * The nonconformity (NC) record and its rules. No React, browser or database code: the server, the browser demo and the tests
 * all run these same functions, so a report behaves the same everywhere.
 */

export interface Tick {
  by: string;
  at: string;
}

export interface NcPhoto {
  id: string;
  name: string;
}

/** One entry of a report's trace: a correction (each value before and after) or a change of state. */
export interface NcChange extends Tick {
  event?: 'closed' | 'reopened';
  note?: string;
  fields: { field: TrackedField; from: string; to: string }[];
}

/** One line of what a lost unit cost: its material, or an operation already done on it. */
export interface LossUnit {
  label: string;
  amount: number;
}

export interface NcCosts {
  /** Lost pieces; null = calculated from `lossUnit`. */
  loss: number | null;
  /** Time and material to rework or reprint. */
  rework: number;
  /** Outside costs: rush freight, purchases… */
  other: number;
}

export interface Nonconformity {
  id: string;
  /** NC-0001; '' while the report is still to complete. */
  no: string;
  /** Business Central order (C number), or the production file's number. */
  jobNo: string;
  /** The production file, when the order is one of Imago's. */
  workOrderId?: string;
  customer?: string;
  /** The operation of the file that went over its limit. */
  opKey?: string;
  opLabel?: string;
  /** Production step where it happened. */
  step: string;
  qtyIn: number;
  /** Extra planned for the step (allowed waste), in % of the quantity received. */
  extraPct: number;
  /** The planned extra in units, when the job gives it: it wins over the percentage. */
  extraQty?: number | null;
  scrap: number;
  rejects: number;
  description: string;
  cause: string;
  action: string;
  /** Cost of the nonconformity ($): the sum of `costs`, kept so lists and totals need no calculation. */
  cost: number;
  costs?: NcCosts | null;
  /** What one lost unit had cost at that operation, kept as it was: a later change of the estimate does not rewrite the report. */
  lossUnit?: LossUnit[];
  /** Units over the plan already counted by an earlier report on the same operation. */
  counted?: number;
  /** Person who follows the report; the name is kept in case the account is removed. */
  owner?: { id: string; name: string } | null;
  /** YYYY-MM-DD, '' when none. */
  dueDate?: string;
  photos?: NcPhoto[];
  changes?: NcChange[];
  /** draft: raised by production past the limit, still to complete. */
  status: 'draft' | 'open' | 'closed';
  opened: Tick;
  closed?: Tick | null;
}

export const STEPS = ['Prépresse', 'Impression', 'Impression grand format', 'Laminage', 'Coupe', 'Découpe', 'Collage', 'Fabrication', 'Assemblage', 'Emballage', 'Sous-traitance', 'Autre'];

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const STEP_WORDS: [RegExp, string][] = [
  [/grand format/, 'Impression grand format'],
  [/impression|imprim|offset|print/, 'Impression'],
  [/lamin|cello/, 'Laminage'],
  [/decoup|die.?cut/, 'Découpe'],
  [/guillotine|\bcoupe/, 'Coupe'],
  [/fabrication/, 'Fabrication'],
  [/collage|\bcoller|glu/, 'Collage'],
  [/montage|assembl|main d.?oeuvre/, 'Assemblage'],
  [/emball|packag/, 'Emballage'],
  [/studio|plaque|prepress/, 'Prépresse'],
];
/** The report's step for an operation of a production file: its family says it best, then its name. */
export function stepOf(op: { label: string; family?: string; external?: boolean }): string {
  if (op.external) return 'Sous-traitance';
  for (const text of [op.family ?? '', op.label]) for (const [re, step] of STEP_WORDS) if (re.test(fold(text))) return step;
  return 'Autre';
}

/** Scrap + rejects against the planned extra. Beyond it by more than 5% of the quantity received, a report is required. */
export function ncCheck(n: Pick<Nonconformity, 'qtyIn' | 'extraPct' | 'extraQty' | 'scrap' | 'rejects'>) {
  const allowance = Math.round(n.extraQty ?? (n.qtyIn * n.extraPct) / 100);
  const overPlan = Math.max(0, n.scrap + n.rejects - allowance);
  const limit = Math.round(n.qtyIn * 0.05);
  return { allowance, overPlan, limit, required: overPlan > limit };
}

type Costed = Pick<Nonconformity, 'qtyIn' | 'extraPct' | 'extraQty' | 'scrap' | 'rejects' | 'cost' | 'costs' | 'lossUnit' | 'counted'>;
const cents = (n: number) => Math.round(n * 100) / 100;
/** Units whose loss is this report's to pay: over the plan, less what an earlier report already counted. */
export const lostUnits = (n: Costed) => Math.max(0, ncCheck(n).overPlan - (n.counted ?? 0));
/** Calculated cost of the lost pieces. */
export const lossOf = (n: Costed) => cents(lostUnits(n) * (n.lossUnit ?? []).reduce((s, l) => s + l.amount, 0));
/** The three parts of the cost. A report from before they existed has its whole cost as lost pieces. */
export const costsOf = (n: Costed) => ({
  loss: n.costs ? (n.costs.loss ?? lossOf(n)) : n.lossUnit?.length ? lossOf(n) : n.cost,
  rework: n.costs?.rework ?? 0,
  other: n.costs?.other ?? 0,
});
const withCost = <T extends Costed>(n: T): T => {
  const c = costsOf(n);
  return { ...n, cost: cents(c.loss + c.rework + c.other) };
};

/** What the form fills in, at opening and when correcting. */
export type NcDetails = Pick<Nonconformity, 'jobNo' | 'step' | 'qtyIn' | 'extraPct' | 'extraQty' | 'scrap' | 'rejects' | 'description' | 'owner' | 'dueDate' | 'photos'>;
export type TrackedField = Exclude<keyof NcDetails, 'extraQty'> | 'cause' | 'action' | 'cost';
const TRACKED: TrackedField[] = ['jobNo', 'step', 'qtyIn', 'extraPct', 'scrap', 'rejects', 'description', 'owner', 'dueDate', 'photos', 'cause', 'action', 'cost'];
type Tracked = NcDetails & Partial<Pick<Nonconformity, 'cause' | 'action' | 'cost'>>;

const shown = (n: Tracked, f: TrackedField) => (f === 'owner' ? (n.owner?.name ?? '') : f === 'photos' ? String(n.photos?.length ?? 0) : String(n[f] ?? ''));
const compared = (n: Tracked, f: TrackedField) => (f === 'owner' ? (n.owner?.id ?? '') : f === 'photos' ? (n.photos ?? []).map((p) => p.id).join() : String(n[f] ?? ''));

/** The values that differ, before and after. */
export const changedDetails = (before: Tracked, after: Tracked): NcChange['fields'] =>
  TRACKED.filter((f) => compared(before, f) !== compared(after, f)).map((f) => ({ field: f, from: shown(before, f), to: shown(after, f) }));

/** Open and past its due date. `today` is the local day, YYYY-MM-DD. */
export const isLate = (n: Pick<Nonconformity, 'status' | 'dueDate'>, today: string) => n.status === 'open' && !!n.dueDate && n.dueDate < today;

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

export const isReady = (n: Pick<NcDetails, 'jobNo' | 'step' | 'description'>) => !!n.jobNo.trim() && !!n.step && !!n.description.trim();

/* ---------- link with the production files ---------- */

/** What a report needs from a production file. */
export interface JobRef {
  id: string;
  no: string;
  customer: string;
  bcOrder?: { no: string } | null;
}
export const jobNoOf = (w: JobRef) => cleanJobNo(w.bcOrder?.no || w.no);
const jobLink = (jobs: JobRef[], jobNo: string): Pick<Nonconformity, 'workOrderId' | 'customer'> => {
  const w = jobs.find((j) => cleanJobNo(j.no) === jobNo || (!!j.bcOrder?.no && cleanJobNo(j.bcOrder.no) === jobNo));
  return { workOrderId: w?.id ?? '', customer: w?.customer ?? '' };
};

/** What production recorded on one operation. */
export interface JobOp {
  opKey: string;
  opLabel: string;
  step: string;
  /** Quantity received by the operation, the planned waste included. */
  qtyIn: number;
  extraQty: number;
  /** Waste really made. */
  rejects: number;
  /** What one lost unit has cost at this operation. */
  lossUnit?: LossUnit[];
}

export interface JobCheck {
  /** The report concerned, once `save` or `removeId` is applied. */
  report: Nonconformity | null;
  save?: Nonconformity;
  removeId?: string;
}

/**
 * After a waste is recorded on a job: past the limit a report "to complete" is raised; it is withdrawn when the figure goes back
 * under (a typing mistake); an open report follows the figure and keeps the trace.
 */
export function checkJob(all: Nonconformity[], job: JobRef, op: JobOp, by: string, at: string): JobCheck {
  const mine = all.filter((n) => n.workOrderId === job.id && n.opKey === op.opKey);
  const active = mine.find((n) => n.status !== 'closed');
  const extraPct = op.qtyIn > 0 ? Math.round((op.extraQty / op.qtyIn) * 10000) / 100 : 0;
  const figures = { qtyIn: op.qtyIn, extraPct, extraQty: op.extraQty };
  const required = op.qtyIn > 0 && ncCheck({ ...figures, scrap: 0, rejects: op.rejects }).required;
  if (active) {
    if (active.status === 'draft' && !required) return { report: null, removeId: active.id };
    // The report may split the waste between scrap and rejects: the total stays the one recorded on the job.
    const next = withCost<Nonconformity>({
      ...active,
      ...(active.status === 'draft' ? figures : {}),
      rejects: Math.max(0, op.rejects - active.scrap),
      ...(op.lossUnit?.length && (active.status === 'draft' || !active.lossUnit?.length) ? { lossUnit: op.lossUnit, ...(active.cost && !active.costs && !active.lossUnit ? { costs: { loss: active.cost, rework: 0, other: 0 } } : {}) } : {}),
    });
    const fields = changedDetails(active, next);
    if (!fields.length && next.lossUnit === active.lossUnit) return { report: active };
    if (fields.length && active.status === 'open') next.changes = [...(active.changes ?? []), { by, at, fields }];
    return { report: next, save: next };
  }
  // Already reported and closed with at least this much waste: nothing new.
  if (!required || mine.some((n) => n.scrap + n.rejects >= op.rejects)) return { report: null };
  let n = mine.length;
  while (all.some((x) => x.id === `ncj_${job.id}_${op.opKey}_${n}`)) n++;
  const draft: Nonconformity = {
    id: `ncj_${job.id}_${op.opKey}_${n}`,
    no: '', jobNo: jobNoOf(job), workOrderId: job.id, customer: job.customer, opKey: op.opKey, opLabel: op.opLabel, step: op.step,
    ...figures, scrap: 0, rejects: op.rejects, description: '', cause: '', action: '', cost: 0,
    owner: null, dueDate: '', photos: [], status: 'draft', opened: { by, at },
    lossUnit: op.lossUnit ?? [], counted: mine.reduce((m, x) => Math.max(m, ncCheck(x).overPlan), 0),
  };
  const raised = withCost(draft);
  return { report: raised, save: raised };
}

/* ---------- writing a report ---------- */

export type NcPatch = Partial<NcDetails & Pick<Nonconformity, 'cause' | 'action' | 'costs'>>;
/** What is asked with the changes: complete a raised report, close, or reopen. */
export type NcAct = 'complete' | 'close' | 'reopen';

const MISSING = 'Commande, étape et description requises. / Order, step and description required.';

export function newReport(all: Nonconformity[], jobs: JobRef[], id: string, d: NcDetails, by: string, at: string): Nonconformity {
  const jobNo = cleanJobNo(d.jobNo);
  if (!isReady({ ...d, jobNo })) throw new Error(MISSING);
  return { ...d, id, no: nextNcNo(all), jobNo, ...jobLink(jobs, jobNo), cause: '', action: '', cost: 0, status: 'open', opened: { by, at } };
}

/** The report after a change, with its trace. Throws a message for the person when the change is not allowed. */
export function changeReport(all: Nonconformity[], jobs: JobRef[], now: Nonconformity, patch: NcPatch, act: NcAct | undefined, note: string, by: string, at: string): Nonconformity {
  if (act === 'reopen') {
    if (now.status !== 'closed') throw new Error('Cette non-conformité n’est pas fermée. / This nonconformity is not closed.');
    if (!note.trim()) throw new Error('Indiquez pourquoi vous la rouvrez. / Say why you reopen it.');
    return { ...now, status: 'open', closed: null, changes: [...(now.changes ?? []), { by, at, event: 'reopened', note: note.trim(), fields: [] }] };
  }
  if (now.status === 'closed') throw new Error('Cette non-conformité est fermée. / This nonconformity is closed.');
  const next: Nonconformity = withCost({ ...now, ...patch });
  if (patch.jobNo !== undefined) {
    next.jobNo = cleanJobNo(patch.jobNo);
    if (next.jobNo !== now.jobNo) {
      Object.assign(next, jobLink(jobs, next.jobNo));
      // The operation belongs to the file the report has just left.
      if (next.workOrderId !== now.workOrderId) Object.assign(next, { opKey: '', opLabel: '', costs: costsOf(next), lossUnit: [], counted: 0 });
    }
  }
  if (now.status === 'draft') {
    if (act !== 'complete') throw new Error('Complétez d’abord cette non-conformité. / Complete this nonconformity first.');
    if (!isReady(next)) throw new Error(MISSING);
    return { ...next, no: nextNcNo(all), status: 'open', opened: { by, at } };
  }
  if (!isReady(next)) throw new Error(MISSING);
  // Writing the cause, the action or the cost for the first time is the normal course, not a correction.
  const fields = changedDetails(now, next).filter((f) => !(['cause', 'action', 'cost'].includes(f.field) && (f.from === '' || f.from === '0')));
  const trace = [...(now.changes ?? [])];
  if (fields.length) trace.push({ by, at, fields });
  if (act === 'close') {
    if (!canClose(next)) throw new Error('Cause et action corrective requises. / Cause and corrective action required.');
    trace.push({ by, at, event: 'closed', fields: [] });
    return { ...next, status: 'closed', closed: { by, at }, changes: trace };
  }
  return trace.length ? { ...next, changes: trace } : next;
}
