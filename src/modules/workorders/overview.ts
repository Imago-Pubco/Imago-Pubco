import { daysUntilDue, isOpen, isOverdue, type WorkOrder, type WorkOrderStatus } from './types';
import { itemOfOrder, progressOf, stepsOf, type EstimateFile, type FileOp } from './fromEstimate';
import { opFlags } from './OperationsTable';

/** The stage of one line to buy (the same four stages as the purchasing follow-up). */
export type BuyStage = 'todo' | 'requested' | 'ordered' | 'received';

/** What the overview needs from a purchase line. */
export interface BuyLine {
  wo: { id: string };
  stage: BuyStage;
}

export interface FlaggedOp {
  wo: WorkOrder;
  key: string;
  label: string;
  group: string;
  wasteOver?: { real: number; planned: number };
  timeOver?: { spent: number; planned: number };
}

/** One production file still in the shop, with everything the director looks at. */
export interface OpenFile {
  wo: WorkOrder;
  /** Days to the due date (negative = late); undefined without a due date. */
  days?: number;
  late: boolean;
  pct: number;
  /** Planned hours of the whole file, hours done, hours left. */
  totalH: number;
  doneH: number;
  leftH: number;
  step: string;
  steps: { done: number; total: number };
  buy: Record<BuyStage, number>;
  buyTotal: number;
  flags: FlaggedOp[];
}

export interface Bucket {
  key: string;
  fr: string;
  en: string;
  late?: boolean;
  files: OpenFile[];
  qty: number;
}

export interface Alert {
  tone: 'bad' | 'warn' | 'info';
  to: string;
  fr: string;
  en: string;
}

export interface Overview {
  open: OpenFile[];
  late: OpenFile[];
  dueSoon: OpenFile[];
  qtyOpen: number;
  byStatus: Record<WorkOrderStatus, number>;
  hours: { total: number; done: number; left: number };
  /** Hours left by kind of operation, biggest first. */
  load: { name: string; hours: number }[];
  flagged: FlaggedOp[];
  waste: { real: number; planned: number; ops: number };
  buy: Record<BuyStage, number> & { total: number };
  buckets: Bucket[];
  alerts: Alert[];
  /** Lines of the open files that are not in the shop yet while the file is late or due within a week. */
  missing: { file: OpenFile; lines: number }[];
}

export const BUCKETS: { key: string; fr: string; en: string; from: number; to: number; late?: boolean }[] = [
  { key: 'late', fr: 'En retard', en: 'Late', from: -Infinity, to: -1, late: true },
  { key: 'w1', fr: '0–7 j', en: '0–7 d', from: 0, to: 7 },
  { key: 'w2', fr: '8–14 j', en: '8–14 d', from: 8, to: 14 },
  { key: 'w3', fr: '15–21 j', en: '15–21 d', from: 15, to: 21 },
  { key: 'w4', fr: '22–28 j', en: '22–28 d', from: 22, to: 28 },
  { key: 'later', fr: 'Plus tard', en: 'Later', from: 29, to: Infinity },
];

const r1 = (n: number) => Math.round(n * 10) / 10;

/** Everything the production overview shows, computed from the work orders, their estimates and the purchase lines. */
export function buildOverview(wos: WorkOrder[], fileOf: (wo: WorkOrder) => EstimateFile | null, buyLines: BuyLine[], today: string): Overview {
  const byStatus = { new: 0, planned: 0, in_progress: 0, hold: 0, done: 0, shipped: 0, cancelled: 0 } as Record<WorkOrderStatus, number>;
  for (const wo of wos) byStatus[wo.status]++;

  const buysOf = new Map<string, Record<BuyStage, number>>();
  for (const l of buyLines) {
    const m = buysOf.get(l.wo.id) ?? { todo: 0, requested: 0, ordered: 0, received: 0 };
    m[l.stage]++;
    buysOf.set(l.wo.id, m);
  }

  const loadMap = new Map<string, number>();
  const flagged: FlaggedOp[] = [];
  const waste = { real: 0, planned: 0, ops: 0 };
  const open: OpenFile[] = [];

  for (const wo of wos.filter(isOpen)) {
    const file = fileOf(wo);
    const item = file ? itemOfOrder(file, wo) : undefined;
    const { steps } = stepsOf(wo, file);
    const prog = progressOf(steps);
    const work = wo.fileState?.opWork ?? {};
    const doneKeys = wo.fileState?.done ?? [];
    const flags: FlaggedOp[] = [];
    let left = 0;
    for (const o of (item?.ops ?? []) as FileOp[]) {
      const w = work[o.key];
      const f = opFlags(o, w);
      const isDone = doneKeys.includes(o.key);
      if (o.detail && w?.rejects !== undefined) {
        waste.real += w.rejects;
        waste.planned += o.detail.waste;
        waste.ops++;
      }
      if (f.waste || f.time) {
        flags.push({
          wo,
          key: o.key,
          label: o.label,
          group: o.group,
          wasteOver: f.waste && o.detail ? { real: w?.rejects ?? 0, planned: o.detail.waste } : undefined,
          timeOver: f.time && o.hours !== undefined ? { spent: f.spent, planned: o.hours } : undefined,
        });
      }
      if (!isDone && o.hours && o.hours > 0) {
        const remaining = Math.max(0, o.hours - f.spent);
        left += remaining;
        const name = o.external ? `${o.label}${o.supplier ? ` · ${o.supplier}` : ''}` : (o.detail?.family || o.label);
        loadMap.set(name, (loadMap.get(name) ?? 0) + remaining);
      }
    }
    flagged.push(...flags);
    const nextStep = steps.find((s) => !s.done);
    const buy = buysOf.get(wo.id) ?? { todo: 0, requested: 0, ordered: 0, received: 0 };
    open.push({
      wo,
      days: wo.dueDate ? daysUntilDue(wo, today) : undefined,
      late: isOverdue(wo, today),
      pct: prog.pct,
      totalH: prog.totalH,
      doneH: prog.doneH,
      leftH: item ? left : Math.max(0, prog.totalH - prog.doneH),
      step: nextStep?.label ?? '',
      steps: { done: prog.done, total: prog.total },
      buy,
      buyTotal: buy.todo + buy.requested + buy.ordered + buy.received,
      flags,
    });
  }
  open.sort((a, b) => (a.wo.dueDate || '9999').localeCompare(b.wo.dueDate || '9999') || a.wo.no.localeCompare(b.wo.no));

  const late = open.filter((f) => f.late);
  const dueSoon = open.filter((f) => !f.late && f.days !== undefined && f.days <= 7);
  const hours = open.reduce((s, f) => ({ total: s.total + f.totalH, done: s.done + f.doneH, left: s.left + f.leftH }), { total: 0, done: 0, left: 0 });

  const buy = { todo: 0, requested: 0, ordered: 0, received: 0, total: 0 };
  for (const f of open) {
    buy.todo += f.buy.todo;
    buy.requested += f.buy.requested;
    buy.ordered += f.buy.ordered;
    buy.received += f.buy.received;
  }
  buy.total = buy.todo + buy.requested + buy.ordered + buy.received;

  const buckets: Bucket[] = BUCKETS.map((b) => ({ key: b.key, fr: b.fr, en: b.en, late: b.late, files: [], qty: 0 }));
  for (const f of open) {
    if (f.days === undefined) continue;
    const i = BUCKETS.findIndex((b) => f.days! >= b.from && f.days! <= b.to);
    if (i >= 0) {
      buckets[i].files.push(f);
      buckets[i].qty += f.wo.quantity;
    }
  }

  const missing = [...late, ...dueSoon]
    .map((file) => ({ file, lines: file.buy.todo + file.buy.requested + file.buy.ordered }))
    .filter((x) => x.lines > 0);

  const alerts: Alert[] = [];
  if (late.length) {
    const worst = late.reduce((a, b) => ((a.days ?? 0) <= (b.days ?? 0) ? a : b));
    alerts.push({
      tone: 'bad',
      to: '#dossiers-late',
      fr: `${late.length} dossier${late.length > 1 ? 's' : ''} en retard — le plus en retard : ${worst.wo.no} (${-(worst.days ?? 0)} j)`,
      en: `${late.length} late file${late.length > 1 ? 's' : ''} — the latest: ${worst.wo.no} (${-(worst.days ?? 0)} d)`,
    });
  }
  if (missing.length) {
    const n = missing.reduce((s, x) => s + x.lines, 0);
    alerts.push({
      tone: 'bad',
      to: '/purchasing/requisitions?vue=suivi',
      fr: `${n} ligne${n > 1 ? 's' : ''} d’achat pas encore reçue${n > 1 ? 's' : ''} sur des dossiers en retard ou à livrer sous 7 jours (${missing.map((x) => x.file.wo.no).join(', ')})`,
      en: `${n} purchase line${n > 1 ? 's' : ''} not received yet on late files or files due within 7 days (${missing.map((x) => x.file.wo.no).join(', ')})`,
    });
  }
  if (flagged.length) {
    alerts.push({
      tone: 'warn',
      to: '#alertes-atelier',
      fr: `${flagged.length} opération${flagged.length > 1 ? 's' : ''} dépasse${flagged.length > 1 ? 'nt' : ''} la perte ou le temps prévu`,
      en: `${flagged.length} operation${flagged.length > 1 ? 's are' : ' is'} over the planned waste or time`,
    });
  }
  if (buy.todo > 0) {
    alerts.push({
      tone: 'warn',
      to: '/purchasing/requisitions?vue=suivi',
      fr: `${buy.todo} ligne${buy.todo > 1 ? 's' : ''} à acheter pas encore demandée${buy.todo > 1 ? 's' : ''} aux Achats`,
      en: `${buy.todo} line${buy.todo > 1 ? 's' : ''} to buy not yet requested from Purchasing`,
    });
  }
  const hold = open.filter((f) => f.wo.status === 'hold');
  if (hold.length) {
    alerts.push({ tone: 'warn', to: '#dossiers', fr: `${hold.length} dossier${hold.length > 1 ? 's' : ''} en pause (${hold.map((f) => f.wo.no).join(', ')})`, en: `${hold.length} file${hold.length > 1 ? 's' : ''} on hold (${hold.map((f) => f.wo.no).join(', ')})` });
  }
  const noManager = open.filter((f) => !f.wo.managerId);
  if (noManager.length) {
    alerts.push({ tone: 'info', to: '#dossiers', fr: `${noManager.length} dossier${noManager.length > 1 ? 's' : ''} sans chargé de projet`, en: `${noManager.length} file${noManager.length > 1 ? 's' : ''} without a project manager` });
  }

  return {
    open,
    late,
    dueSoon,
    qtyOpen: open.reduce((s, f) => s + f.wo.quantity, 0),
    byStatus,
    hours: { total: r1(hours.total), done: r1(hours.done), left: r1(hours.left) },
    load: [...loadMap.entries()].map(([name, h]) => ({ name, hours: h })).filter((x) => x.hours > 0.004).sort((a, b) => b.hours - a.hours),
    flagged,
    waste,
    buy,
    buckets,
    alerts,
    missing,
  };
}
