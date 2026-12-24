/** The steps the shop floor works on, read from a production file of Projet and its estimate. Pure: no React, no storage. */
import { areaOf, isCoating } from './areas.ts';
import { stepId, type Place, type StepState } from './model.ts';
import { missingFor, type CheckState } from '../workorders/prepressGate.ts';
import { pullRule, type PullRule } from '../workorders/pullSheets.ts';
import type { FileItem, FileOp } from '../workorders/fromEstimate';
import type { OpWork, PlannedMachine, WorkOrder } from '../workorders/types';

export interface FloorStep {
  id: string;
  wo: WorkOrder;
  item: FileItem;
  op: FileOp;
  key: string;
  /** Where it is done now, and where the estimate put it. */
  place: Place;
  planned: Place;
  /** The planner's choice, when one was made. */
  plan?: PlannedMachine;
  status: 'waiting' | 'running' | 'done';
  /** Day set in Projet's planning. */
  day: string;
  due: string;
  hours: number;
  unit: 'sheets' | 'pieces';
  /** To receive (waste included), good to produce, waste allowed. */
  qtyIn: number;
  target: number;
  allowance: number;
  /** Pieces on a sheet, when the step counts sheets. */
  ups?: number;
  perHour?: number;
  makeready?: number;
  work: OpWork;
  /** Prepress checks still missing. */
  held: CheckState[];
  before: string[];
  next: string[];
  state?: StepState;
  /** Pull Sheets the docket asks for. */
  pull?: PullRule;
}

const LIVE = ['new', 'planned', 'in_progress', 'hold'];
export const isLive = (wo: WorkOrder) => LIVE.includes(wo.status);

/**
 * The press picked in the estimate, for a printing step with no machine of its own: its component's, or the item's when
 * every component prints on the same one.
 */
export function pressFor(op: Pick<FileOp, 'label' | 'group'>, components: { name: string; pressId?: string }[], presses: Map<string, string>): string {
  if (!areaOf(op).startsWith('Impression') || isCoating(op.label)) return '';
  const own = components.find((c) => c.name === op.group);
  const ids = new Set((own ? [own] : components).map((c) => c.pressId).filter(Boolean));
  if (ids.size === 1) return presses.get([...ids][0]!) ?? '';
  // No press picked: the step's own name may say it ("Impression HP Indigo"); the longest name is the most precise.
  const label = op.label.toLowerCase();
  return [...presses.values()].filter((n) => n && label.includes(n.toLowerCase())).sort((x, y) => y.length - x.length)[0] ?? '';
}

/** Where a step is done: the latest of the planner's choice and the shop floor's change, else the estimate's machine. */
export function placeNow(planned: Place, plan: PlannedMachine | undefined, state: StepState | undefined): Place {
  const moved = state?.moves?.filter((m) => !m.refused).at(-1)?.at ?? '';
  if (state?.place && (!plan || moved > plan.at)) return state.place;
  return plan ? { center: plan.center, machine: plan.machine } : planned;
}

/** `ops`: in the order of the file. `machineOf`: machine of an operation ('' when none). */
export function stepsOfFile(wo: WorkOrder, item: FileItem, ops: FileOp[], machineOf: (op: FileOp) => string, states: Map<string, StepState>): FloorStep[] {
  // The base price's own lines (Impression, Main-d'œuvre…) stand for operations only while the estimate has none.
  const own = ops.filter((o) => !o.key.includes(':base:') && !/^pr[ée]presse/i.test(o.label));
  const list = own.length ? ops.filter((o) => !o.key.includes(':base:')) : ops;
  const done = wo.fileState?.done ?? [];
  const isGlobal = (o: FileOp) => !o.group || o.group === 'Globale';
  const before = list.map((o, i) => {
    const earlier = list.slice(0, i);
    const same = earlier.filter((x) => x.group === o.group).at(-1);
    if (same || !isGlobal(o)) return same ? [same] : [];
    // The first operation of the whole item waits for the last one of every component.
    return [...new Map(earlier.map((x) => [x.group, x])).values()];
  });
  return list.flatMap((op, i) => {
    if (op.external) return [];
    const id = stepId(wo.id, op.key);
    const state = states.get(id);
    const machine = machineOf(op);
    const planned: Place = { center: areaOf(op, machine), machine };
    const plan = wo.fileState?.opMachines?.[op.key];
    const place = placeNow(planned, plan, state);
    const work = wo.fileState?.opWork?.[op.key] ?? {};
    const isDone = done.includes(op.key);
    const d = op.detail;
    const sheets = d?.basis === 'sheets' || d?.speedUnit === 'sheet';
    const perHour = d?.speed && (d.speedUnit === 'unit' || d.speedUnit === 'sheet' || !d.speedUnit) ? d.speed * ((d.efficiency ?? 100) / 100) : undefined;
    return [{
      id, wo, item, op, key: op.key,
      place, planned, plan,
      status: isDone ? 'done' as const : work.startedAt || (work.spentH ?? 0) > 0 || work.floor ? 'running' as const : 'waiting' as const,
      day: wo.fileState?.opDates?.[op.key] ?? '', due: wo.dueDate ?? '',
      hours: op.hours ?? 0,
      unit: sheets ? 'sheets' as const : 'pieces' as const,
      qtyIn: d?.total ?? item.qty, target: d ? Math.max(0, d.total - d.waste) : item.qty, allowance: d?.waste ?? 0,
      ups: sheets ? d?.ups : undefined, perHour, makeready: d?.makeReadyMin ? d.makeReadyMin / 60 : undefined,
      work, held: missingFor(wo.docket, op, work, isDone),
      before: before[i].filter((x) => !done.includes(x.key)).map((x) => x.label),
      next: list.filter((_, k) => before[k].includes(op)).map((x) => x.label),
      state,
      pull: pullRule(wo.fileState?.pullSheets?.[op.key]),
    }];
  });
}

/** Running first, then the planned day, then the delivery date; steps not planned come last. */
export function byPriority(a: FloorStep, b: FloorStep): number {
  const run = (x: FloorStep) => (x.status === 'running' ? 0 : 1);
  return run(a) - run(b) || (a.day || '9999').localeCompare(b.day || '9999') || (a.due || '9999').localeCompare(b.due || '9999') || a.wo.no.localeCompare(b.wo.no);
}
